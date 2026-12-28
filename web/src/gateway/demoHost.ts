import { AccessMode, VERBS, type EntityInfo, type Verb } from '../core/model';
import type { Relationship } from '../core/parentalRelations';
import { BrowserFiles, BrowserLanguage, BrowserSurveyStore, warnBeforeUnload } from '../storage/browserStorage';
import type { ComponentRef, DataverseGateway, Host, LookupTarget, RequiredComponent, Row } from './types';

/**
 * Environnement fictif pour développer et tester sans Dynamics. Exclu de la version livrée.
 * Il exécute le vrai FetchXML produit par l'application sur des tables en mémoire.
 */
const guid = (family: number, index: number): string =>
  `${family.toString(16).padStart(8, '0')}-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;

const UNITS = { siege: guid(1, 1), france: guid(1, 2), paris: guid(1, 3), lyon: guid(1, 4), belgique: guid(1, 5) };
type Unit = keyof typeof UNITS;
const UNIT_ROWS: [Unit, string, Unit | null][] = [
  ['siege', 'Siège', null],
  ['france', 'France', 'siege'],
  ['paris', 'Paris', 'france'],
  ['lyon', 'Lyon', 'france'],
  ['belgique', 'Belgique', 'siege'],
];

/** Le français est la langue de base. Comme souvent, les tables personnalisées ne sont pas traduites. */
const FRENCH = 1036;
const ENGLISH = 1033;
const ENTITIES: [logicalName: string, french: string, english: string | null, code: number, organizationOwned?: boolean][] = [
  ['account', 'Compte', 'Account', 1],
  ['contact', 'Contact', 'Contact', 2],
  ['opportunity', 'Opportunité', 'Opportunity', 3],
  ['quote', 'Devis', 'Quote', 1084],
  ['salesorder', 'Commande', 'Order', 1088],
  ['incident', 'Incident', 'Case', 112],
  ['task', 'Tâche', 'Task', 4212],
  ['product', 'Produit', 'Product', 1024, true],
  ['pricelevel', 'Tarif', 'Price List', 1022, true],
  ['demo_visite', 'Visite commerciale', null, 10001],
  ['demo_region', 'Région', null, 10002, true],
];
/** Tables de l'annuaire, absentes du catalogue de la démo. */
const DIRECTORY_CODES: Record<string, string> = { 8: 'systemuser', 9: 'team' };
const entityIndex = (name: string) => ENTITIES.findIndex((e) => e[0] === name) + 1;
const privilegeId = (entity: string, verb: Verb) => guid(6, entityIndex(entity) * 16 + VERBS.indexOf(verb));
const metadataId = (entity: string) => guid(5, entityIndex(entity));

/** Table de lignes : comme dans Dynamics, aucun privilège propre. */
const LINES: EntityInfo = {
  logicalName: 'quotedetail',
  displayName: 'Ligne de devis',
  names: { [FRENCH]: 'Ligne de devis', [ENGLISH]: 'Quote Product' },
  metadataId: guid(5, 100),
  entitySetName: 'quotedetails',
  objectTypeCode: 1085,
  organizationOwned: false,
  custom: false,
  processFlow: false,
  privileges: [],
};

const ENTITY_INFOS: EntityInfo[] = ENTITIES.map(([logicalName, french, english, objectTypeCode, organizationOwned = false]) => ({
  logicalName,
  displayName: french,
  names: { [FRENCH]: french, ...(english && { [ENGLISH]: english }) },
  metadataId: metadataId(logicalName),
  entitySetName: `${logicalName}s`,
  objectTypeCode,
  organizationOwned,
  custom: logicalName.startsWith('demo_'),
  processFlow: false,
  privileges: VERBS.filter((v) => !(organizationOwned && (v === 'Assign' || v === 'Share'))).map((verb) => ({
    id: privilegeId(logicalName, verb),
    verb,
  })),
}));

/** Privilèges sans table. `unbound` : rattaché au type d'objet 0 ; les autres ont un droit d'accès nul. */
const TASKS: [name: string, accessRight: number, unbound: boolean, anyDepth?: boolean][] = [
  ['prvExportToExcel', 1, true],
  ['prvPrint', 1, true],
  ['prvReadRecordAuditHistory', 1, true],
  ['prvReadAuditSummary', 1, true],
  ['prvDeleteAuditPartitions', 2, true],
  ['prvBulkDelete', 1, true],
  ['prvExportCustomization', 1, true],
  ['prvPromoteToAdmin', 1, true],
  ['prvPublishArticle', 0, false],
  ['prvProcessMiningExportData', 0, true],
  ['prvDisableUser', 0, false, true],
];
const taskId = (name: string) => guid(14, TASKS.findIndex((t) => t[0] === name) + 1);

const B = 1;
const L = 2;
const D = 4;
const G = 8;
type Grants = Record<string, Partial<Record<Verb, number>>>;
const crud = (c: number, r: number, w: number, d: number): Partial<Record<Verb, number>> => ({
  ...(c && { Create: c }),
  ...(r && { Read: r, Append: r, AppendTo: r }),
  ...(w && { Write: w }),
  ...(d && { Delete: d }),
});
const ROLES: { name: string; inherited: number; grants: Grants; tasks?: Record<string, number> }[] = [
  {
    name: 'Commercial',
    inherited: 1,
    grants: {
      account: crud(B, L, B, 0),
      contact: crud(B, L, B, 0),
      opportunity: crud(B, B, B, B),
      quote: crud(B, B, B, 0),
      demo_visite: crud(B, B, B, B),
      product: crud(0, G, 0, 0),
    },
    tasks: { prvPrint: G },
  },
  {
    name: 'Responsable des ventes',
    inherited: 1,
    grants: {
      account: crud(D, D, D, L),
      contact: crud(D, D, D, L),
      opportunity: crud(D, D, D, L),
      quote: crud(D, D, D, L),
      salesorder: crud(D, D, L, 0),
      demo_visite: crud(D, D, D, L),
    },
    tasks: { prvExportToExcel: G, prvPrint: G, prvBulkDelete: G, prvDeleteAuditPartitions: G, prvDisableUser: D },
  },
  {
    name: 'Technicien support',
    inherited: 1,
    grants: { incident: crud(L, L, L, 0), account: crud(0, D, 0, 0), contact: crud(0, D, B, 0), task: crud(B, L, B, B) },
  },
  {
    name: 'Lecture globale',
    inherited: 1,
    grants: Object.fromEntries(ENTITIES.map(([n]) => [n, crud(0, G, 0, 0)])),
    tasks: { prvExportToExcel: G, prvReadRecordAuditHistory: G, prvReadAuditSummary: G },
  },
  { name: 'Projet Atlas', inherited: 0, grants: { opportunity: crud(B, B, B, 0), quote: crud(B, B, 0, 0) } },
  {
    name: 'Gestion du catalogue',
    inherited: 1,
    grants: { product: crud(G, G, G, G), pricelevel: crud(G, G, G, G), demo_region: crud(G, G, G, 0) },
  },
  {
    name: 'Administrateur système',
    inherited: 1,
    grants: Object.fromEntries(ENTITIES.map(([n]) => [n, crud(G, G, G, G)])),
    tasks: Object.fromEntries(TASKS.map(([n]) => [n, G])),
  },
];
const unitList = Object.keys(UNITS) as Unit[];
const rootRole = (name: string) => guid(4, (ROLES.findIndex((r) => r.name === name) + 1) * 16);
/** Copie du rôle dans une division ; celle du siège est la racine. */
const roleIn = (name: string, unit: Unit) =>
  guid(4, (ROLES.findIndex((r) => r.name === name) + 1) * 16 + unitList.indexOf(unit));

const TEAMS: { name: string; unit: Unit; type: number; roles: string[] }[] = [
  { name: 'Ventes Paris', unit: 'paris', type: 0, roles: ['Commercial'] },
  { name: 'Ventes Lyon', unit: 'lyon', type: 0, roles: ['Commercial'] },
  { name: 'Support France', unit: 'france', type: 2, roles: ['Technicien support'] },
  { name: 'Projet Atlas', unit: 'siege', type: 2, roles: ['Projet Atlas'] },
  { name: 'Direction', unit: 'siege', type: 0, roles: ['Lecture globale'] },
  { name: 'Invités (accès)', unit: 'siege', type: 1, roles: [] },
];

interface Person {
  name: string;
  unit: Unit;
  manager?: string;
  roles?: string[];
  teams?: string[];
  disabled?: boolean;
  application?: boolean;
  mode?: number;
}
const PEOPLE: Person[] = [
  { name: 'Nadia Ferrand', unit: 'siege', roles: ['Administrateur système'] },
  { name: 'Claire Dumas', unit: 'siege', teams: ['Direction'], roles: ['Responsable des ventes'] },
  { name: 'Marc Leroy', unit: 'france', manager: 'Claire Dumas', roles: ['Responsable des ventes'], teams: ['Projet Atlas'] },
  { name: 'Sofia Benali', unit: 'paris', manager: 'Marc Leroy', roles: ['Responsable des ventes'], teams: ['Ventes Paris'] },
  { name: 'Hugo Perrin', unit: 'lyon', manager: 'Marc Leroy', roles: ['Commercial'], teams: ['Ventes Lyon', 'Projet Atlas'] },
  { name: 'Inès Garnier', unit: 'belgique', roles: ['Commercial', 'Gestion du catalogue'] },
  { name: 'Tom Wauters', unit: 'belgique', manager: 'Claire Dumas', roles: ['Commercial'] },
  { name: 'Paul Sans-Rôle', unit: 'paris' },
  { name: 'Ancien Salarié', unit: 'paris', roles: ['Commercial'], disabled: true },
  { name: 'Connecteur ERP', unit: 'siege', roles: ['Administrateur système'], application: true },
  ...Array.from({ length: 9 }, (_, i): Person => ({
    name: `Commercial Paris ${i + 1}`,
    unit: 'paris',
    manager: 'Sofia Benali',
    teams: ['Ventes Paris'],
  })),
  ...Array.from({ length: 6 }, (_, i): Person => ({ name: `Commercial Lyon ${i + 1}`, unit: 'lyon', teams: ['Ventes Lyon'] })),
  ...Array.from({ length: 7 }, (_, i): Person => ({
    name: `Technicien ${i + 1}`,
    unit: i % 2 ? 'lyon' : 'paris',
    teams: ['Support France'],
  })),
  { name: 'Lina Audit', unit: 'siege', roles: ['Responsable des ventes'], mode: AccessMode.Read },
  { name: 'Yann Exploitation', unit: 'siege', roles: ['Administrateur système'], mode: AccessMode.Administrative },
  // Avec « Connecteur ERP », les deux cas réels : un utilisateur d'application a souvent un « # », pas toujours.
  { name: '# Synchronisation', unit: 'siege', roles: ['Administrateur système'], application: true },
];
const userId = (name: string) => guid(2, PEOPLE.findIndex((p) => p.name === name) + 1);
const teamId = (name: string) => guid(3, TEAMS.findIndex((t) => t.name === name) + 1);

const APP = { id: guid(7, 1), unique: guid(7, 2) };
const SITEMAP = guid(8, 1);
const SOLUTION = guid(9, 1);
const FORMS = { account: guid(10, 1), contactQuick: guid(10, 2), opportunity: guid(10, 3) };
const VIEWS = {
  accounts: guid(11, 1),
  openQuotes: guid(11, 2),
  activeUsers: guid(11, 3),
  entraTeams: guid(11, 4),
  sofiaReports: guid(11, 5),
};

const quickForms = `&lt;QuickFormIds&gt;&lt;QuickFormId entityname="contact"&gt;${FORMS.contactQuick}&lt;/QuickFormId&gt;&lt;/QuickFormIds&gt;`;
const TABLES: Record<string, Row[]> = {
  organization: [
    {
      organizationid: guid(0, 1),
      name: 'Démo',
      ishierarchicalsecuritymodelenabled: true,
      usepositionhierarchy: false,
      maxdepthforhierarchicalsecuritymodel: 3,
      orgdborgsettings: '<OrgSettings/>',
      languagecode: FRENCH,
    },
  ],
  usersettings: [{ systemuserid: userId('Nadia Ferrand'), uilanguageid: FRENCH }],
  businessunit: UNIT_ROWS.map(([unit, name, parent]) => ({
    businessunitid: UNITS[unit],
    name,
    parentbusinessunitid: parent && UNITS[parent],
  })),
  systemuser: PEOPLE.map((p) => ({
    systemuserid: userId(p.name),
    fullname: p.name,
    domainname: `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@demo.example`,
    businessunitid: UNITS[p.unit],
    isdisabled: p.disabled ?? false,
    parentsystemuserid: p.manager ? userId(p.manager) : null,
    positionid: null,
    applicationid: p.application ? guid(12, 1) : null,
    accessmode: p.mode ?? AccessMode.ReadWrite,
  })),
  team: TEAMS.map((t) => ({ teamid: teamId(t.name), name: t.name, businessunitid: UNITS[t.unit], teamtype: t.type })),
  position: [],
  role: ROLES.flatMap((r) =>
    unitList.map((unit) => ({
      roleid: roleIn(r.name, unit),
      name: r.name,
      businessunitid: UNITS[unit],
      parentrootroleid: rootRole(r.name),
      isinherited: r.inherited,
    })),
  ),
  systemuserroles: PEOPLE.flatMap((p) =>
    (p.roles ?? []).map((r) => ({ systemuserid: userId(p.name), roleid: roleIn(r, p.unit) })),
  ),
  teamroles: TEAMS.flatMap((t) => t.roles.map((r) => ({ teamid: teamId(t.name), roleid: roleIn(r, t.unit) }))),
  teammembership: PEOPLE.flatMap((p) =>
    (p.teams ?? []).map((t) => ({ systemuserid: userId(p.name), teamid: teamId(t) })),
  ),
  privilege: [
    ...TASKS.map(([name, accessright, unbound, anyDepth = false]) => ({
      privilegeid: taskId(name),
      name,
      accessright,
      canbebasic: anyDepth,
      canbelocal: anyDepth,
      canbedeep: anyDepth,
      'target.objecttypecode': unbound ? 0 : 8,
    })),
    // Comme les tables de métadonnées : au type d'objet 0, mais lié à une table.
    { privilegeid: privilegeId('demo_region', 'Read'), name: 'prvReaddemo_region', accessright: 1, 'target.objecttypecode': 0 },
    { privilegeid: privilegeId('account', 'Read'), name: 'prvReadAccount', accessright: 1, 'target.objecttypecode': 1 },
  ],
  roleprivileges: ROLES.flatMap((r) => [
    ...Object.entries(r.grants).flatMap(([entity, verbs]) =>
      Object.entries(verbs).map(([verb, mask]) => ({
        roleid: rootRole(r.name),
        privilegeid: privilegeId(entity, verb as Verb),
        privilegedepthmask: mask as number,
      })),
    ),
    ...Object.entries(r.tasks ?? {}).map(([name, mask]) => ({
      roleid: rootRole(r.name),
      privilegeid: taskId(name),
      privilegedepthmask: mask,
    })),
  ]),
  appmodule: [{ appmoduleid: APP.id, appmoduleidunique: APP.unique, name: 'Espace Ventes', uniquename: 'demo_EspaceVentes' }],
  appmodulecomponent: [
    { appmoduleidunique: APP.unique, objectid: metadataId('account'), componenttype: 1 },
    { appmoduleidunique: APP.unique, objectid: metadataId('opportunity'), componenttype: 1 },
    { appmoduleidunique: APP.unique, objectid: SITEMAP, componenttype: 62 },
    { appmoduleidunique: APP.unique, objectid: VIEWS.accounts, componenttype: 26 },
  ],
  appmoduleroles: ['Commercial', 'Responsable des ventes'].map((r) => ({ appmoduleid: APP.id, roleid: rootRole(r) })),
  sitemap: [
    {
      sitemapid: SITEMAP,
      sitemapname: 'Espace Ventes',
      sitemapnameunique: 'demo_EspaceVentes',
      isappaware: true,
      sitemapxml:
        '<SiteMap><Area Id="v"><Titles><Title LCID="1033" Title="Sales"/><Title LCID="1036" Title="Ventes"/></Titles>' +
        '<Group Id="c"><Titles><Title LCID="1033" Title="Customers"/><Title LCID="1036" Title="Clients"/></Titles><SubArea Id="a" Entity="account"/></Group>' +
        '<Group Id="g"><Titles><Title LCID="1036" Title="Affaires"/></Titles><SubArea Id="o" Entity="opportunity"/>' +
        '<SubArea Id="r" Url="/main.aspx?pagetype=entitylist&amp;etn=demo_visite"/></Group></Area></SiteMap>',
    },
  ],
  solution: [{ solutionid: SOLUTION, friendlyname: 'Ventes – socle', uniquename: 'VentesSocle', version: '1.4.0.0', isvisible: 1 }],
  solutioncomponent: [
    { solutionid: SOLUTION, objectid: metadataId('demo_visite'), componenttype: 1 },
    { solutionid: SOLUTION, objectid: metadataId('demo_region'), componenttype: 1 },
    { solutionid: SOLUTION, objectid: rootRole('Commercial'), componenttype: 20 },
  ],
  systemform: [
    {
      formid: FORMS.account,
      name: 'Fiche compte',
      objecttypecode: 'account',
      type: 2,
      formactivationstate: 1,
      formxml:
        '<form><control id="p" datafieldname="primarycontactid"/><control id="own" datafieldname="ownerid"/>' +
        `<control id="s"><parameters><TargetEntityType>quote</TargetEntityType><ViewId>{${VIEWS.openQuotes.toUpperCase()}}</ViewId></parameters></control>` +
        `<control id="q"><parameters><QuickForms>${quickForms}</QuickForms></parameters></control></form>`,
    },
    {
      formid: FORMS.contactQuick,
      name: 'Contact résumé',
      objecttypecode: 'contact',
      type: 6,
      formactivationstate: 1,
      formxml: '<form><control><parameters><TargetEntityType>incident</TargetEntityType></parameters></control></form>',
    },
    {
      formid: FORMS.opportunity,
      name: 'Fiche opportunité',
      objecttypecode: 'opportunity',
      type: 2,
      formactivationstate: 1,
      formxml: '<form><control datafieldname="pricelevelid"/></form>',
    },
  ],
  savedquery: [
    {
      savedqueryid: VIEWS.accounts,
      name: 'Comptes actifs',
      returnedtypecode: 'account',
      querytype: 0,
      statecode: 0,
      fetchxml: '<fetch><entity name="account"><link-entity name="demo_region" from="a" to="b"/></entity></fetch>',
    },
    {
      savedqueryid: VIEWS.openQuotes,
      name: 'Devis ouverts',
      returnedtypecode: 'quote',
      querytype: 0,
      statecode: 0,
      fetchxml: '<fetch><entity name="quote"><link-entity name="salesorder" from="a" to="b"/></entity></fetch>',
    },
    {
      savedqueryid: VIEWS.activeUsers,
      name: 'Utilisateurs actifs',
      returnedtypecode: 'systemuser',
      querytype: 0,
      statecode: 0,
      fetchxml:
        '<fetch version="1.0" mapping="logical"><entity name="systemuser"><attribute name="fullname"/><order attribute="fullname"/>' +
        '<filter type="and"><condition attribute="isdisabled" operator="eq" value="0"/></filter></entity></fetch>',
    },
    {
      savedqueryid: VIEWS.entraTeams,
      name: 'Équipes de sécurité Entra ID',
      returnedtypecode: 'team',
      querytype: 0,
      statecode: 0,
      fetchxml:
        '<fetch version="1.0" mapping="logical"><entity name="team"><attribute name="name"/><order attribute="name"/>' +
        '<filter type="and"><condition attribute="teamtype" operator="eq" value="2"/></filter></entity></fetch>',
    },
  ],
  userquery: [
    {
      userqueryid: VIEWS.sofiaReports,
      name: 'Équipe de Sofia Benali',
      returnedtypecode: 'systemuser',
      querytype: 0,
      statecode: 0,
      fetchxml:
        '<fetch version="1.0" mapping="logical"><entity name="systemuser"><attribute name="fullname"/><order attribute="fullname"/>' +
        `<filter type="and"><condition attribute="parentsystemuserid" operator="eq" value="${userId('Sofia Benali')}"/></filter></entity></fetch>`,
    },
  ],
  workflow: [],
};
const LOOKUPS: LookupTarget[] = [
  { entity: 'account', attribute: 'primarycontactid', target: 'contact' },
  { entity: 'account', attribute: 'ownerid', target: 'systemuser' },
  { entity: 'opportunity', attribute: 'pricelevelid', target: 'pricelevel' },
];
const NO_CASCADE: Relationship['cascade'] = {
  assign: 'NoCascade',
  delete: 'RemoveLink',
  reparent: 'NoCascade',
  share: 'NoCascade',
  unshare: 'NoCascade',
};
const FULL_CASCADE: Relationship['cascade'] = {
  assign: 'Cascade',
  delete: 'Cascade',
  reparent: 'Cascade',
  share: 'Cascade',
  unshare: 'Cascade',
};
const relationship = (
  referenced: string,
  referencing: string,
  attribute: string,
  cascade: Partial<Relationship['cascade']> = {},
): Relationship => ({
  referencing,
  attribute,
  referenced,
  custom: attribute.startsWith('demo_'),
  cascade: { ...NO_CASCADE, ...cascade },
});
const RELATIONSHIPS: Relationship[] = [
  relationship('account', 'account', 'parentaccountid', FULL_CASCADE),
  relationship('account', 'contact', 'parentcustomerid', FULL_CASCADE),
  relationship('contact', 'account', 'primarycontactid'),
  relationship('opportunity', 'quote', 'opportunityid'),
  relationship('quote', 'quotedetail', 'quoteid', { assign: 'Cascade', delete: 'Cascade' }),
  relationship('product', 'quotedetail', 'productid', { delete: 'Restrict' }),
  ...['account', 'contact', 'opportunity', 'quote', 'salesorder', 'incident'].map((main) =>
    relationship(main, 'task', 'regardingobjectid', FULL_CASCADE),
  ),
  relationship('account', 'demo_visite', 'demo_compteid', { assign: 'UserOwned' }),
  relationship('account', 'demo_visite', 'demo_comptefactureid', { delete: 'Cascade' }),
  relationship('demo_region', 'demo_visite', 'demo_regionid', { delete: 'Restrict' }),
];
const DEPENDENCIES: RequiredComponent[] = [
  { source: { id: FORMS.opportunity, type: 60 }, required: { id: guid(13, 1), type: 2 }, requiredParentId: metadataId('product') },
  { source: { id: VIEWS.accounts, type: 26 }, required: { id: metadataId('account'), type: 1 }, requiredParentId: null },
];

/** Interprète le sous-ensemble de FetchXML que l'application produit. */
export function runFetch(fetch: string): Row[] {
  const entity = new DOMParser().parseFromString(fetch, 'text/xml').querySelector('entity');
  const table = entity && TABLES[entity.getAttribute('name') ?? ''];
  if (!entity || !table) throw new Error(`Table inconnue dans la démo : ${entity?.getAttribute('name')}`);
  const columns = Array.from(entity.querySelectorAll('attribute'), (a) => a.getAttribute('name')!);
  const raw = (value: unknown) => String(typeof value === 'boolean' ? Number(value) : value);
  const holds = (c: Element, row: Row): boolean => {
    if (c.tagName === 'filter') {
      const parts = Array.from(c.children, (part) => holds(part, row));
      return c.getAttribute('type') === 'or' ? parts.some(Boolean) : parts.every(Boolean);
    }
    // La table de démonstration n'a que les réglages de la personne connectée.
    if (c.getAttribute('operator') === 'eq-userid') return true;
    const values = c.hasAttribute('value')
      ? [c.getAttribute('value')!]
      : Array.from(c.querySelectorAll('value'), (v) => v.textContent ?? '');
    const names = values.map((v) => ENTITIES.find((e) => String(e[3]) === v)?.[0] ?? DIRECTORY_CODES[v] ?? v);
    // Une jointure de la démo est déjà faite : ses colonnes sont dans la ligne, préfixées par l'alias.
    const attribute = [c.getAttribute('entityname'), c.getAttribute('attribute')].filter(Boolean).join('.');
    return (/typecode$/.test(attribute) ? names : values).includes(raw(row[attribute]));
  };
  const filters = Array.from(entity.children).filter((c) => c.tagName === 'filter');
  // Comme Dataverse : sans condition sur isappaware, les sitemaps d'app sont tus, sauf demandés par identifiant.
  const hidesAppSiteMaps = table === TABLES.sitemap && filters.length === 0;
  return table
    .filter((row) => !(hidesAppSiteMaps && row.isappaware === true))
    .filter((row) => filters.every((f) => holds(f, row)))
    .map((row) => Object.fromEntries(columns.map((name) => [name, row[name] ?? null])));
}

export function createDemoGateway(): DataverseGateway {
  return {
    getContext: async () => ({
      connected: true,
      environment: 'Démo',
      url: 'https://demo.example',
      version: '9.2.0.0',
      userId: userId('Nadia Ferrand'),
    }),
    fetchAll: async (fetch) => runFetch(fetch),
    getEntities: async () => [...ENTITY_INFOS, LINES],
    getLanguages: async () => [FRENCH, ENGLISH],
    getLookups: async (entities) => LOOKUPS.filter((l) => entities.includes(l.entity)),
    getRelationships: async (entities) => RELATIONSHIPS.filter((r) => entities.includes(r.referencing)),
    getRequiredComponents: async (components: ComponentRef[], progress) => {
      progress?.(components.length, components.length);
      return DEPENDENCIES.filter((d) => components.some((c) => c.id === d.source.id));
    },
  };
}

export function createDemoHost(): Host {
  return {
    kind: 'demo',
    gateway: createDemoGateway(),
    surveys: new BrowserSurveyStore('demo'),
    files: new BrowserFiles(),
    language: new BrowserLanguage(),
    setUnsaved: warnBeforeUnload,
  };
}
