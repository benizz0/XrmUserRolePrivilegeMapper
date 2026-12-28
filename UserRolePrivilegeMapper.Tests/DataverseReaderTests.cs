using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Xml.Linq;
using Microsoft.Crm.Sdk.Messages;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Messages;
using Microsoft.Xrm.Sdk.Metadata;
using Microsoft.Xrm.Sdk.Metadata.Query;
using Newtonsoft.Json.Linq;
using Xunit;

namespace UserRolePrivilegeMapper.Tests
{
    /// <summary>
    /// Le contrat est web/src/gateway/types.ts : ces réponses doivent être identiques à celles de webApiGateway.ts,
    /// dont les tests sont dans web/tests/gateway.test.ts.
    /// </summary>
    public class DataverseReaderTests
    {
        private const string Fetch = "<fetch no-lock=\"true\"><entity name=\"role\"><order attribute=\"roleid\"/></entity></fetch>";

        [Fact]
        public void FetchAll_suit_la_pagination_et_transmet_le_cookie()
        {
            var service = new FakeService
            {
                OnFetch = xml => (string)XElement.Parse(xml).Attribute("page") == "1"
                    ? Page(new[] { Row("name", "A") }, "<cookie page=\"1\"><roleid last=\"{0}\" /></cookie>")
                    : Page(new[] { Row("name", "B") }),
            };

            var names = FetchAll(service).Select(row => row["name"]);

            Assert.Equal(new object[] { "A", "B" }, names);
            Assert.Equal(2, service.Fetches.Count);
            var second = XElement.Parse(service.Fetches[1]);
            Assert.Equal("2", (string)second.Attribute("page"));
            Assert.Equal("5000", (string)second.Attribute("count"));
            Assert.Equal("true", (string)second.Attribute("no-lock"));
            Assert.Equal("<cookie page=\"1\"><roleid last=\"{0}\" /></cookie>", (string)second.Attribute("paging-cookie"));
        }

        [Fact]
        public void FetchAll_decoupe_les_grosses_pages_en_messages()
        {
            var service = new FakeService
            {
                OnFetch = _ => Page(Enumerable.Range(0, 2500).Select(i => Row("n", i)).ToArray()),
            };
            var sizes = new List<int>();

            DataverseReader.FetchAll(service, Fetch, rows => sizes.Add(rows.Count));

            Assert.Equal(new[] { 1000, 1000, 500 }, sizes);
        }

        [Fact]
        public void FetchAll_sans_resultat_ne_rend_aucune_ligne()
        {
            Assert.Empty(FetchAll(new FakeService { OnFetch = _ => Page(new Entity[0]) }));
        }

        public static IEnumerable<object[]> Cells()
        {
            var id = new Guid("0A0A0A0A-0000-4000-8000-00000000000B");
            yield return new[] { new EntityReference("businessunit", id), (object)id };
            yield return new object[] { new OptionSetValue(3), 3 };
            yield return new object[] { new Money(12.5m), 12.5m };
            yield return new object[] { new BooleanManagedProperty(true), true };
            yield return new object[] { new AliasedValue("privilegeobjecttypecodes", "objecttypecode", 112), 112 };
            yield return new[] { new AliasedValue("role", "businessunitid", new EntityReference("businessunit", id)), (object)id };
            yield return new object[] { "texte", "texte" };
            yield return new object[] { false, false };
            yield return new object[] { 8, 8 };
            yield return new object[] { id, id };
        }

        [Theory]
        [MemberData(nameof(Cells))]
        public void FetchAll_reduit_chaque_valeur_a_sa_valeur_brute(object value, object expected)
        {
            var row = FetchAll(new FakeService { OnFetch = _ => Page(new[] { Row("cell", value) }) }).Single();

            Assert.Equal(expected, row["cell"]);
        }

        [Fact]
        public void Les_identifiants_arrivent_en_minuscules_dans_le_JSON()
        {
            var id = new Guid("ABCDEF00-0000-4000-8000-00000000000B");
            var row = FetchAll(new FakeService { OnFetch = _ => Page(new[] { Row("roleid", id) }) }).Single();

            Assert.Equal("abcdef00-0000-4000-8000-00000000000b", (string)JObject.FromObject(row)["roleid"]);
        }

        [Fact]
        public void GetEntities_ecarte_les_tables_d_intersection_et_garde_les_huit_actions()
        {
            var account = Table("account", OwnershipTypes.UserOwned);
            var french = new LocalizedLabel("Compte", 1036);
            account.DisplayName = new Label(
                french, new[] { french, new LocalizedLabel("Account", 1033), new LocalizedLabel(null, 1031) });
            account.EntitySetName = "accounts";
            Set(account, "ObjectTypeCode", 1);
            Set(account, "Privileges", new[] { Privilege(PrivilegeType.Read), Privilege(PrivilegeType.None), Privilege(PrivilegeType.AppendTo) });
            var intersect = Table("accountleads", OwnershipTypes.None);
            Set(intersect, "IsIntersect", true);

            var entity = (JObject)Json(DataverseReader.GetEntities(Metadata(account, intersect))).Single();

            Assert.Equal("account", (string)entity["logicalName"]);
            Assert.Equal("Compte", (string)entity["displayName"]);
            Assert.Equal("{\"1036\":\"Compte\",\"1033\":\"Account\"}", entity["names"].ToString(Newtonsoft.Json.Formatting.None));
            Assert.Equal("accounts", (string)entity["entitySetName"]);
            Assert.Equal(1, (int)entity["objectTypeCode"]);
            Assert.Equal(new[] { "Read", "AppendTo" }, entity["privileges"].Select(p => (string)p["verb"]));
        }

        [Fact]
        public void GetEntities_sans_libelle_ni_privilege_reste_utilisable()
        {
            var entity = (JObject)Json(DataverseReader.GetEntities(Metadata(Table("demo_visite", null)))).Single();

            Assert.Equal("demo_visite", (string)entity["displayName"]);
            Assert.Empty(entity["names"]);
            Assert.Equal("", (string)entity["entitySetName"]);
            Assert.Equal(0, (int)entity["objectTypeCode"]);
            Assert.Empty(entity["privileges"]);
        }

        [Theory]
        [InlineData(null, null, false, false)]
        [InlineData(true, false, true, false)]
        [InlineData(false, true, false, true)]
        public void GetEntities_dit_si_la_table_est_personnalisee_ou_un_flux(bool? isCustom, bool? isFlow, bool custom, bool flow)
        {
            var table = Table("t", OwnershipTypes.UserOwned);
            Set(table, "IsCustomEntity", isCustom);
            Set(table, "IsBPFEntity", isFlow);
            var service = Metadata(table);

            var entity = Json(DataverseReader.GetEntities(service)).Single();

            Assert.Equal(custom, (bool)entity["custom"]);
            Assert.Equal(flow, (bool)entity["processFlow"]);
            var asked = ((RetrieveMetadataChangesRequest)service.Requests.Single()).Query.Properties.PropertyNames;
            Assert.Contains("IsBPFEntity", asked);
        }

        [Theory]
        [InlineData(OwnershipTypes.UserOwned, false)]
        [InlineData(OwnershipTypes.TeamOwned, false)]
        [InlineData(OwnershipTypes.BusinessOwned, false)]
        [InlineData(OwnershipTypes.OrganizationOwned, true)]
        [InlineData(OwnershipTypes.None, true)]
        public void GetEntities_distingue_les_tables_d_organisation(OwnershipTypes ownership, bool expected)
        {
            var entity = Json(DataverseReader.GetEntities(Metadata(Table("t", ownership)))).Single();

            Assert.Equal(expected, (bool)entity["organizationOwned"]);
        }

        [Fact]
        public void GetLanguages_rend_les_langues_activees()
        {
            var response = new RetrieveProvisionedLanguagesResponse();
            response.Results["RetrieveProvisionedLanguages"] = new[] { 1036, 1033 };
            var service = new FakeService { OnExecute = _ => response };

            Assert.Equal("[1036,1033]", Json(DataverseReader.GetLanguages(service)).ToString(Newtonsoft.Json.Formatting.None));
            Assert.IsType<RetrieveProvisionedLanguagesRequest>(service.Requests.Single());
        }

        [Fact]
        public void GetLookups_ne_demande_que_les_tables_voulues()
        {
            var contact = Table("contact", OwnershipTypes.UserOwned);
            Set(contact, "ManyToOneRelationships", new[]
            {
                new OneToManyRelationshipMetadata { ReferencingAttribute = "parentcustomerid", ReferencedEntity = "account" },
            });
            var service = Metadata(contact);

            var lookup = Json(DataverseReader.GetLookups(service, new[] { "contact" })).Single();

            Assert.Equal("{\"entity\":\"contact\",\"attribute\":\"parentcustomerid\",\"target\":\"account\"}", lookup.ToString(Newtonsoft.Json.Formatting.None));
            var condition = ((RetrieveMetadataChangesRequest)service.Requests.Single()).Query.Criteria.Conditions.Single();
            Assert.Equal(MetadataConditionOperator.In, condition.ConditionOperator);
            Assert.Equal(new[] { "contact" }, (string[])condition.Value);
        }

        /// <summary>La même forme est vérifiée pour la Web API dans web/tests/gateway.test.ts.</summary>
        [Fact]
        public void GetRelationships_rend_la_cascade_telle_quelle()
        {
            var contact = Table("contact", OwnershipTypes.UserOwned);
            Set(contact, "ManyToOneRelationships", new[]
            {
                new OneToManyRelationshipMetadata
                {
                    ReferencingAttribute = "parentcustomerid",
                    ReferencedEntity = "account",
                    IsCustomRelationship = true,
                    CascadeConfiguration = new CascadeConfiguration
                    {
                        Assign = CascadeType.Cascade, Delete = CascadeType.RemoveLink,
                        Reparent = CascadeType.Active, Share = CascadeType.UserOwned,
                    },
                },
                new OneToManyRelationshipMetadata
                {
                    ReferencingAttribute = "ownerid", ReferencedEntity = "owner", CascadeConfiguration = null,
                },
            });
            var service = Metadata(contact);
            var rows = new List<object>();

            DataverseReader.GetRelationships(service, new[] { "contact" }, rows.AddRange);

            Assert.Equal(
                new[]
                {
                    "{\"referencing\":\"contact\",\"attribute\":\"parentcustomerid\",\"referenced\":\"account\",\"custom\":true,\"cascade\":"
                        + "{\"assign\":\"Cascade\",\"delete\":\"RemoveLink\",\"reparent\":\"Active\",\"share\":\"UserOwned\",\"unshare\":null}}",
                    "{\"referencing\":\"contact\",\"attribute\":\"ownerid\",\"referenced\":\"owner\",\"custom\":false,\"cascade\":"
                        + "{\"assign\":null,\"delete\":null,\"reparent\":null,\"share\":null,\"unshare\":null}}",
                },
                Json(rows).Select(r => r.ToString(Newtonsoft.Json.Formatting.None)));
            var query = ((RetrieveMetadataChangesRequest)service.Requests.Single()).Query;
            Assert.Equal(new[] { "contact" }, (string[])query.Criteria.Conditions.Single().Value);
            Assert.Contains("CascadeConfiguration", query.RelationshipQuery.Properties.PropertyNames);
            Assert.Contains("IsCustomRelationship", query.RelationshipQuery.Properties.PropertyNames);
        }

        [Fact]
        public void GetRelationships_decoupe_les_grosses_reponses_en_messages()
        {
            var note = Table("annotation", OwnershipTypes.UserOwned);
            Set(note, "ManyToOneRelationships", Enumerable.Range(0, 2500)
                .Select(i => new OneToManyRelationshipMetadata { ReferencingAttribute = "objectid", ReferencedEntity = "t" + i })
                .ToArray());
            var sizes = new List<int>();

            DataverseReader.GetRelationships(Metadata(note), new[] { "annotation" }, rows => sizes.Add(rows.Count));

            Assert.Equal(new[] { 1000, 1000, 500 }, sizes);
        }

        [Fact]
        public void GetRelationships_sans_table_ne_demande_rien()
        {
            var service = Metadata();

            DataverseReader.GetRelationships(service, new string[0], _ => { });

            Assert.Empty(service.Requests);
        }

        [Fact]
        public void GetRequiredComponents_groupe_les_demandes_et_annonce_l_avancement()
        {
            var components = Enumerable.Range(1, 150).Select(i => new ComponentRef { id = Id(i), type = 60 }).ToList();
            var service = Batches(request => new[] { Dependency(request.ObjectId, 1, Guid.Empty) });
            var progress = new List<string>();

            var required = Json(DataverseReader.GetRequiredComponents(
                service, components, (done, total) => progress.Add(done + "/" + total)));

            Assert.Equal(new[] { 100, 50 }, service.Requests.Cast<ExecuteMultipleRequest>().Select(b => b.Requests.Count));
            Assert.Equal(new[] { "100/150", "150/150" }, progress);
            Assert.Equal(components.Select(c => c.id), required.Select(r => (Guid)r["source"]["id"]));
        }

        [Fact]
        public void GetRequiredComponents_rend_la_table_parente_ou_null()
        {
            var parent = Id(9);
            var service = Batches(_ => new[] { Dependency(Id(2), 2, parent), Dependency(Id(3), 1, Guid.Empty) });

            var required = Json(DataverseReader.GetRequiredComponents(
                service, new[] { new ComponentRef { id = Id(1), type = 26 } }, (done, total) => { }));

            Assert.Equal(parent, (Guid)required[0]["requiredParentId"]);
            Assert.Equal(2, (int)required[0]["required"]["type"]);
            Assert.Equal(JTokenType.Null, required[1]["requiredParentId"].Type);
        }

        [Fact]
        public void GetRequiredComponents_remonte_l_erreur_de_Dataverse()
        {
            var service = new FakeService
            {
                OnExecute = _ => Multiple(new ExecuteMultipleResponseItem
                {
                    RequestIndex = 0, Fault = new OrganizationServiceFault { Message = "Droit manquant" },
                }),
            };

            var error = Assert.Throws<InvalidOperationException>(() => DataverseReader.GetRequiredComponents(
                service, new[] { new ComponentRef { id = Id(1), type = 60 } }, (done, total) => { }));

            Assert.Equal("Droit manquant", error.Message);
        }

        private static List<Dictionary<string, object>> FetchAll(IOrganizationService service)
        {
            var all = new List<Dictionary<string, object>>();
            DataverseReader.FetchAll(service, Fetch, all.AddRange);
            return all;
        }

        private static JArray Json(object value) => JArray.FromObject(value);

        private static Guid Id(int n) => new Guid(n, 0, 0x4000, 0x80, 0, 0, 0, 0, 0, 0, 0);

        private static Entity Row(string name, object value) => new Entity("role") { [name] = value };

        private static EntityCollection Page(Entity[] rows, string cookie = null) =>
            new EntityCollection(rows) { MoreRecords = cookie != null, PagingCookie = cookie };

        private static EntityMetadata Table(string logicalName, OwnershipTypes? ownership)
        {
            var table = new EntityMetadata { LogicalName = logicalName, MetadataId = Guid.NewGuid() };
            if (ownership != null) table.OwnershipType = ownership;
            return table;
        }

        private static SecurityPrivilegeMetadata Privilege(PrivilegeType type)
        {
            var privilege = (SecurityPrivilegeMetadata)Activator.CreateInstance(typeof(SecurityPrivilegeMetadata), true);
            Set(privilege, "PrivilegeId", Guid.NewGuid());
            Set(privilege, "PrivilegeType", type);
            return privilege;
        }

        /// <summary>Le SDK réserve ces propriétés au service : leur écriture n'est pas publique.</summary>
        private static void Set(object target, string property, object value) =>
            target.GetType().GetProperty(property, BindingFlags.Instance | BindingFlags.Public).SetValue(target, value);

        private static FakeService Metadata(params EntityMetadata[] tables)
        {
            var found = new EntityMetadataCollection();
            found.AddRange(tables);
            var response = new RetrieveMetadataChangesResponse();
            response.Results["EntityMetadata"] = found;
            return new FakeService { OnExecute = _ => response };
        }

        private static Entity Dependency(Guid id, int type, Guid parent) => new Entity("dependency")
        {
            ["requiredcomponentobjectid"] = id,
            ["requiredcomponenttype"] = new OptionSetValue(type),
            ["requiredcomponentparentid"] = parent,
        };

        private static FakeService Batches(Func<RetrieveRequiredComponentsRequest, Entity[]> answer) => new FakeService
        {
            OnExecute = batch => Multiple(((ExecuteMultipleRequest)batch).Requests.Select((request, index) =>
            {
                var response = new RetrieveRequiredComponentsResponse();
                response.Results["EntityCollection"] = new EntityCollection(answer((RetrieveRequiredComponentsRequest)request));
                return new ExecuteMultipleResponseItem { RequestIndex = index, Response = response };
            }).ToArray()),
        };

        private static ExecuteMultipleResponse Multiple(params ExecuteMultipleResponseItem[] items)
        {
            var collection = new ExecuteMultipleResponseItemCollection();
            collection.AddRange(items);
            var response = new ExecuteMultipleResponse();
            response.Results["Responses"] = collection;
            return response;
        }
    }
}
