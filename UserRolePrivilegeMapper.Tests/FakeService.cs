using System;
using System.Collections.Generic;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace UserRolePrivilegeMapper.Tests
{
    /// <summary>
    /// Répond avec des fonctions données par le test et garde les appels reçus.
    /// Toute écriture échoue : l'outil ne doit faire que lire.
    /// </summary>
    internal sealed class FakeService : IOrganizationService
    {
        public Func<string, EntityCollection> OnFetch { get; set; }

        public Func<OrganizationRequest, OrganizationResponse> OnExecute { get; set; }

        public List<string> Fetches { get; } = new List<string>();

        public List<OrganizationRequest> Requests { get; } = new List<OrganizationRequest>();

        public EntityCollection RetrieveMultiple(QueryBase query)
        {
            var fetchXml = ((FetchExpression)query).Query;
            Fetches.Add(fetchXml);
            return OnFetch(fetchXml);
        }

        public OrganizationResponse Execute(OrganizationRequest request)
        {
            Requests.Add(request);
            return OnExecute(request);
        }

        public Entity Retrieve(string entityName, Guid id, ColumnSet columnSet) => throw new NotSupportedException();

        public Guid Create(Entity entity) => throw new NotSupportedException();

        public void Update(Entity entity) => throw new NotSupportedException();

        public void Delete(string entityName, Guid id) => throw new NotSupportedException();

        public void Associate(
            string entityName, Guid entityId, Relationship relationship, EntityReferenceCollection relatedEntities) =>
            throw new NotSupportedException();

        public void Disassociate(
            string entityName, Guid entityId, Relationship relationship, EntityReferenceCollection relatedEntities) =>
            throw new NotSupportedException();
    }
}
