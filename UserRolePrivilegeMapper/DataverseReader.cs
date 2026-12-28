using System;
using System.Collections.Generic;
using System.Linq;
using System.Xml.Linq;
using Microsoft.Crm.Sdk.Messages;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Messages;
using Microsoft.Xrm.Sdk.Metadata;
using Microsoft.Xrm.Sdk.Metadata.Query;
using Microsoft.Xrm.Sdk.Query;

namespace UserRolePrivilegeMapper
{
    internal sealed class ComponentRef
    {
        public Guid id { get; set; }

        public int type { get; set; }
    }

    /// <summary>
    /// Lectures Dataverse par IOrganizationService, rendues sous la forme attendue par l'interface
    /// (voir web/src/gateway/types.ts). L'équivalent Web API est web/src/gateway/webApiGateway.ts.
    /// </summary>
    internal static class DataverseReader
    {
        private const int PageSize = 5000;

        /// <summary>Lignes par message vers la page, pour ne pas la figer sur un seul gros JSON.</summary>
        private const int RowsPerMessage = 1000;

        private const int RequestsPerBatch = 100;

        private static readonly HashSet<PrivilegeType> Verbs = new HashSet<PrivilegeType>
        {
            PrivilegeType.Create, PrivilegeType.Read, PrivilegeType.Write, PrivilegeType.Delete,
            PrivilegeType.Append, PrivilegeType.AppendTo, PrivilegeType.Assign, PrivilegeType.Share,
        };

        public static void FetchAll(
            IOrganizationService service, string fetchXml, Action<List<Dictionary<string, object>>> onRows)
        {
            var fetch = XElement.Parse(fetchXml);
            fetch.SetAttributeValue("count", PageSize);
            for (var page = 1; ; page++)
            {
                fetch.SetAttributeValue("page", page);
                var result = service.RetrieveMultiple(new FetchExpression(fetch.ToString(SaveOptions.DisableFormatting)));
                foreach (var part in Chunk(result.Entities, RowsPerMessage)) onRows(part.Select(ToRow).ToList());
                if (!result.MoreRecords) return;
                fetch.SetAttributeValue("paging-cookie", result.PagingCookie);
            }
        }

        public static object GetEntities(IOrganizationService service)
        {
            var query = new EntityQueryExpression
            {
                Properties = new MetadataPropertiesExpression(
                    "LogicalName", "DisplayName", "EntitySetName", "ObjectTypeCode", "OwnershipType",
                    "IsCustomEntity", "IsBPFEntity", "IsIntersect", "Privileges"),
            };
            return Retrieve(service, query)
                .Where(e => e.IsIntersect != true)
                .Select(e => new
                {
                    logicalName = e.LogicalName,
                    displayName = e.DisplayName?.UserLocalizedLabel?.Label ?? e.LogicalName,
                    names = (e.DisplayName?.LocalizedLabels ?? new LocalizedLabelCollection())
                        .Where(l => !string.IsNullOrEmpty(l.Label))
                        .ToDictionary(l => l.LanguageCode, l => l.Label),
                    metadataId = e.MetadataId,
                    entitySetName = e.EntitySetName ?? "",
                    objectTypeCode = e.ObjectTypeCode ?? 0,
                    organizationOwned = ((e.OwnershipType ?? OwnershipTypes.None)
                        & (OwnershipTypes.UserOwned | OwnershipTypes.TeamOwned | OwnershipTypes.BusinessOwned)) == 0,
                    custom = e.IsCustomEntity == true,
                    processFlow = e.IsBPFEntity == true,
                    privileges = (e.Privileges ?? new SecurityPrivilegeMetadata[0])
                        .Where(p => Verbs.Contains(p.PrivilegeType))
                        .Select(p => new { id = p.PrivilegeId, verb = p.PrivilegeType.ToString() })
                        .ToList(),
                })
                .ToList();
        }

        public static object GetLanguages(IOrganizationService service) =>
            ((RetrieveProvisionedLanguagesResponse)service.Execute(new RetrieveProvisionedLanguagesRequest()))
                .RetrieveProvisionedLanguages;

        public static object GetLookups(IOrganizationService service, string[] entities)
        {
            return Retrieve(service, ManyToOne(entities, "ReferencingAttribute", "ReferencedEntity"))
                .SelectMany(e => e.ManyToOneRelationships.Select(r => new
                {
                    entity = e.LogicalName,
                    attribute = r.ReferencingAttribute,
                    target = r.ReferencedEntity,
                }))
                .ToList();
        }

        /// <summary>La cascade est rendue telle quelle : l'interface décide quelle relation est parentale.</summary>
        public static void GetRelationships(
            IOrganizationService service, string[] entities, Action<IReadOnlyList<object>> onRows)
        {
            if (entities.Length == 0) return;
            var query = ManyToOne(
                entities, "ReferencingAttribute", "ReferencedEntity", "IsCustomRelationship", "CascadeConfiguration");
            var relationships = Retrieve(service, query)
                .SelectMany(e => e.ManyToOneRelationships.Select(r => (object)new
                {
                    referencing = e.LogicalName,
                    attribute = r.ReferencingAttribute,
                    referenced = r.ReferencedEntity,
                    custom = r.IsCustomRelationship == true,
                    cascade = new
                    {
                        assign = r.CascadeConfiguration?.Assign?.ToString(),
                        delete = r.CascadeConfiguration?.Delete?.ToString(),
                        reparent = r.CascadeConfiguration?.Reparent?.ToString(),
                        share = r.CascadeConfiguration?.Share?.ToString(),
                        unshare = r.CascadeConfiguration?.Unshare?.ToString(),
                    },
                }))
                .ToList();
            foreach (var part in Chunk(relationships, RowsPerMessage)) onRows(part);
        }

        public static object GetRequiredComponents(
            IOrganizationService service, IReadOnlyList<ComponentRef> components, Action<int, int> onProgress)
        {
            var required = new List<object>();
            var done = 0;
            foreach (var part in Chunk(components, RequestsPerBatch))
            {
                var batch = new ExecuteMultipleRequest
                {
                    Settings = new ExecuteMultipleSettings { ContinueOnError = false, ReturnResponses = true },
                    Requests = new OrganizationRequestCollection(),
                };
                batch.Requests.AddRange(part.Select(c =>
                    new RetrieveRequiredComponentsRequest { ObjectId = c.id, ComponentType = c.type }));
                var responses = ((ExecuteMultipleResponse)service.Execute(batch)).Responses;
                foreach (var item in responses)
                {
                    if (item.Fault != null) throw new InvalidOperationException(item.Fault.Message);
                    var source = part[item.RequestIndex];
                    var dependencies = ((RetrieveRequiredComponentsResponse)item.Response).EntityCollection.Entities;
                    required.AddRange(dependencies.Select(d => new
                    {
                        source,
                        required = new ComponentRef
                        {
                            id = d.GetAttributeValue<Guid>("requiredcomponentobjectid"),
                            type = d.GetAttributeValue<OptionSetValue>("requiredcomponenttype").Value,
                        },
                        requiredParentId = ParentId(d),
                    }));
                }

                done += part.Count;
                onProgress(done, components.Count);
            }

            return required;
        }

        /// <summary>Relations portées par les tables données, avec ces seules propriétés.</summary>
        private static EntityQueryExpression ManyToOne(string[] entities, params string[] properties)
        {
            var filter = new MetadataFilterExpression(LogicalOperator.And);
            filter.Conditions.Add(new MetadataConditionExpression("LogicalName", MetadataConditionOperator.In, entities));
            return new EntityQueryExpression
            {
                Criteria = filter,
                Properties = new MetadataPropertiesExpression("LogicalName", "ManyToOneRelationships"),
                RelationshipQuery = new RelationshipQueryExpression
                {
                    Properties = new MetadataPropertiesExpression(properties),
                },
            };
        }

        private static Guid? ParentId(Entity dependency)
        {
            var parent = dependency.GetAttributeValue<Guid?>("requiredcomponentparentid");
            return parent == Guid.Empty ? null : parent;
        }

        private static IEnumerable<EntityMetadata> Retrieve(IOrganizationService service, EntityQueryExpression query)
        {
            var request = new RetrieveMetadataChangesRequest { Query = query };
            return ((RetrieveMetadataChangesResponse)service.Execute(request)).EntityMetadata;
        }

        private static Dictionary<string, object> ToRow(Entity entity)
        {
            return entity.Attributes.ToDictionary(a => a.Key, a => ToCell(a.Value));
        }

        private static object ToCell(object value)
        {
            switch (value)
            {
                case AliasedValue aliased: return ToCell(aliased.Value);
                case EntityReference reference: return reference.Id;
                case OptionSetValue option: return option.Value;
                case Money money: return money.Value;
                case BooleanManagedProperty managed: return managed.Value;
                case null:
                case string _:
                case bool _:
                case int _:
                case long _:
                case decimal _:
                case double _:
                case Guid _:
                case DateTime _:
                    return value;
                default: return value.ToString();
            }
        }

        private static IEnumerable<List<T>> Chunk<T>(IReadOnlyList<T> items, int size)
        {
            for (var start = 0; start < items.Count; start += size)
            {
                yield return items.Skip(start).Take(size).ToList();
            }
        }
    }
}
