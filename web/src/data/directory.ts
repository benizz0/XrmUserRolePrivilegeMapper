import { depthFromMask } from '../core/access';
import type { EnvironmentLanguages } from '../core/environmentLanguage';
import { withLineTables } from '../core/lineTables';
import { privilegeLabel } from '../core/privilegeLabels';
import {
  Depth,
  MEMBER_INHERITS,
  type Assignments,
  type Directory,
  type EntityInfo,
  type Guid,
  type HierarchySettings,
  type OptionalPart,
  type Pair,
  type Role,
  type Securable,
  type TaskPrivilege,
} from '../core/model';
import { errorText, labels } from '../labels';
import { chunk, fetchXml, isEqual, isIn, mapLimit, where } from '../gateway/fetchXml';
import type { DataverseGateway, Row } from '../gateway/types';

const text = (row: Row, key: string): string => (row[key] === null || row[key] === undefined ? '' : String(row[key]));
const guid = (row: Row, key: string): Guid | null => (row[key] ? String(row[key]) : null);

/** Lit un réglage booléen d'`orgdborgsettings` ; absent = valeur par défaut documentée. */
export function readOrgSetting(xml: string, name: string, fallback: boolean): boolean {
  const match = new RegExp(`<${name}>\\s*(true|false)\\s*</${name}>`, 'i').exec(xml);
  return match ? match[1]!.toLowerCase() === 'true' : fallback;
}

/** Nouvelle lecture d'un annuaire déjà affiché. */
export interface Reread {
  /** Tel que lu, avant tout choix de langue des noms. */
  known: Directory;
  /** false : tables et langues restent celles de `known`. Leurs métadonnées sont lourdes, et changent peu. */
  tables: boolean;
}

/** Fait échouer la lecture, ou note ce qui manque. */
type Tolerate = (part: OptionalPart, error: unknown, text: () => string) => void;

export async function loadDirectory(gateway: DataverseGateway, reread?: Reread): Promise<Directory> {
  const start = new Date();
  const kept = reread && !reread.tables ? reread.known : null;
  const warnings: Directory['warnings'] = kept ? kept.warnings.filter((w) => w.part === 'languages') : [];
  // Une partie illisible passe pour vide, et une enquête ouverte y perdrait ses choix. Une lecture moins complète que celle
  // affichée est donc un échec.
  const tolerate: Tolerate = (part, error, text) => {
    if (reread && !reread.known.warnings.some((w) => w.part === part)) throw error;
    warnings.push({ part, text });
  };
  const [organizations, units, users, teams, roles, positions, entities, unbound, preferences] = await Promise.all([
    gateway.fetchAll(
      fetchXml('organization', {
        attributes: [
          'organizationid',
          'name',
          'ishierarchicalsecuritymodelenabled',
          'usepositionhierarchy',
          'maxdepthforhierarchicalsecuritymodel',
          'orgdborgsettings',
          'languagecode',
        ],
        order: 'organizationid',
      }),
    ),
    gateway.fetchAll(
      fetchXml('businessunit', { attributes: ['businessunitid', 'name', 'parentbusinessunitid'], order: 'businessunitid' }),
    ),
    gateway.fetchAll(
      fetchXml('systemuser', {
        attributes: [
          'systemuserid',
          'fullname',
          'domainname',
          'businessunitid',
          'isdisabled',
          'parentsystemuserid',
          'positionid',
          'applicationid',
          'accessmode',
        ],
        order: 'systemuserid',
      }),
    ),
    gateway.fetchAll(
      fetchXml('team', { attributes: ['teamid', 'name', 'businessunitid', 'teamtype'], order: 'teamid' }),
    ),
    loadRoles(gateway, tolerate),
    gateway
      .fetchAll(fetchXml('position', { attributes: ['positionid', 'name', 'parentpositionid'], order: 'positionid' }))
      .catch((error: unknown) => {
        tolerate('positions', error, () => labels.warnings.positions(errorText(error)));
        return [] as Row[];
      }),
    kept ? kept.entities : gateway.getEntities().then(withLineTables),
    gateway.fetchAll(UNBOUND_PRIVILEGES).catch((error: unknown) => {
      tolerate('privileges', error, () => labels.warnings.privileges(errorText(error)));
      return [] as Row[];
    }),
    kept
      ? null
      : Promise.all([gateway.getLanguages(), gateway.fetchAll(OWN_LANGUAGE)]).catch((error: unknown) => {
          tolerate('languages', error, () => labels.warnings.languages(errorText(error)));
          return null;
        }),
  ]);
  const organization = organizations[0] ?? {};
  const settings = text(organization, 'orgdborgsettings');
  return {
    organization: {
      id: text(organization, 'organizationid'),
      name: text(organization, 'name'),
      matrixOwnership: readOrgSetting(settings, 'EnableOwnershipAcrossBusinessUnits', false),
      hierarchy: readHierarchy(organization, settings),
    },
    businessUnits: units.map((r) => ({
      id: text(r, 'businessunitid'),
      name: text(r, 'name'),
      parentId: guid(r, 'parentbusinessunitid'),
    })),
    users: users.map((r) => ({
      id: text(r, 'systemuserid'),
      name: text(r, 'fullname') || text(r, 'domainname') || text(r, 'systemuserid'),
      login: text(r, 'domainname'),
      businessUnitId: text(r, 'businessunitid'),
      managerId: guid(r, 'parentsystemuserid'),
      positionId: guid(r, 'positionid'),
      disabled: r.isdisabled === true,
      application: Boolean(r.applicationid),
      accessMode: Number(r.accessmode ?? 0),
    })),
    teams: teams.map((r) => ({
      id: text(r, 'teamid'),
      name: text(r, 'name'),
      businessUnitId: text(r, 'businessunitid'),
      type: Number(r.teamtype ?? 0),
    })),
    roles,
    positions: positions.map((r) => ({
      id: text(r, 'positionid'),
      name: text(r, 'name'),
      parentId: guid(r, 'parentpositionid'),
    })),
    languages: kept ? kept.languages : readLanguages(organization, preferences),
    entities,
    privileges: readTaskPrivileges(unbound, entities),
    warnings,
    readAt: { tables: kept ? kept.readAt.tables : start, access: start },
  };
}

const OWN_LANGUAGE = fetchXml('usersettings', {
  attributes: ['uilanguageid'],
  body: where('<condition attribute="systemuserid" operator="eq-userid"/>'),
  order: 'systemuserid',
});

function readLanguages(organization: Row, preferences: [number[], Row[]] | null): EnvironmentLanguages {
  const base = Number(organization.languagecode) || null;
  if (!preferences) return { enabled: [], own: null, base, chosen: null };
  const [provisioned, [settings]] = preferences;
  const enabled = [...new Set(base === null ? provisioned : [base, ...provisioned])];
  // 0 : jamais réglée. Une langue désactivée depuis ne compte plus. Dataverse prend alors celle de base.
  const own = Number(settings?.uilanguageid);
  return { enabled, own: enabled.includes(own) ? own : null, base, chosen: null };
}

/**
 * Privilèges sans action sur une table. Le nom ne suffit pas à les reconnaître : `prvReadAuditSummary` a l'air d'une
 * lecture de table. Ils sont rattachés au type d'objet 0, ou ont un droit d'accès nul ; aucun des deux critères ne les
 * couvre tous.
 */
const UNBOUND_PRIVILEGES = fetchXml('privilege', {
  attributes: ['privilegeid', 'name', 'accessright', 'canbebasic', 'canbelocal', 'canbedeep'],
  body:
    '<link-entity name="privilegeobjecttypecodes" from="privilegeid" to="privilegeid" link-type="outer" alias="target"/>' +
    `<filter type="or">${isEqual('accessright', 0)}` +
    '<condition entityname="target" attribute="objecttypecode" operator="eq" value="0"/></filter>',
  order: 'privilegeid',
});
const ACCESS_RIGHT_READ = 1;

function readTaskPrivileges(rows: Row[], entities: readonly EntityInfo[]): TaskPrivilege[] {
  // Les tables de métadonnées (colonne, relation…) sont aussi au type 0 : leurs privilèges restent ceux d'une table.
  const bound = new Set(entities.flatMap((e) => e.privileges.map((p) => p.id)));
  const found = new Map<Guid, TaskPrivilege>();
  for (const row of rows) {
    const id = text(row, 'privilegeid');
    if (bound.has(id)) continue;
    const name = text(row, 'name');
    found.set(id, {
      id,
      name,
      get label() {
        return privilegeLabel(name);
      },
      organizationOwned: !row.canbebasic && !row.canbelocal && !row.canbedeep,
      // Non documenté, mesuré avec RetrieveUserPrivileges : un compte restreint garde les privilèges au droit
      // d'accès « lecture », sauf la promotion d'un administrateur.
      readOnly: Number(row.accessright) === ACCESS_RIGHT_READ && name !== 'prvPromoteToAdmin',
      privileges: [{ id, verb: 'Hold' }],
    });
  }
  return [...found.values()];
}

function readHierarchy(organization: Row, settings: string): HierarchySettings {
  const enabled = organization.ishierarchicalsecuritymodelenabled === true;
  return {
    mode: !enabled ? 'off' : organization.usepositionhierarchy === true ? 'position' : 'manager',
    maxDepth: Number(organization.maxdepthforhierarchicalsecuritymodel ?? 3),
    requireParentBusinessUnit: readOrgSetting(settings, 'ManagersMustBeInSameOrParentBusinessUnitAsReports', true),
    includeDisabledReports: readOrgSetting(settings, 'AuthorizationEnableHSMForDisabledUsers', false),
  };
}

async function loadRoles(gateway: DataverseGateway, tolerate: Tolerate): Promise<Role[]> {
  const attributes = ['roleid', 'name', 'businessunitid', 'parentrootroleid'];
  let inheritanceKnown = true;
  let rows: Row[];
  try {
    rows = await gateway.fetchAll(fetchXml('role', { attributes: [...attributes, 'isinherited'], order: 'roleid' }));
  } catch (error) {
    // Colonne absente de certaines versions on-premises ; une autre cause échouera aussi sur la seconde requête.
    tolerate('inheritance', error, () => labels.warnings.inheritance);
    inheritanceKnown = false;
    rows = await gateway.fetchAll(fetchXml('role', { attributes, order: 'roleid' }));
  }
  return rows.map((r) => ({
    id: text(r, 'roleid'),
    name: text(r, 'name'),
    businessUnitId: text(r, 'businessunitid'),
    rootId: guid(r, 'parentrootroleid') ?? text(r, 'roleid'),
    memberInheritance: inheritanceKnown && Number(r.isinherited) === MEMBER_INHERITS,
  }));
}

/** Les listes `in` restent courtes : FetchXML et SQL limitent le nombre de valeurs. */
const ID_CHUNK = 200;
/** Au-delà, lire toute la table coûte moins cher que de multiplier les requêtes filtrées. */
const FILTER_LIMIT = 1000;

async function fetchPairs(
  gateway: DataverseGateway,
  entity: string,
  key: string,
  from: string,
  to: string,
  ids: readonly Guid[],
): Promise<Pair[]> {
  const query = (body = '') => gateway.fetchAll(fetchXml(entity, { attributes: [from, to], body, order: key }));
  const pages =
    ids.length > FILTER_LIMIT
      ? [await query()]
      : await mapLimit(chunk(ids, ID_CHUNK), 4, (part) => query(where(isIn(from, part))));
  return pages.flat().map((r) => ({ from: text(r, from), to: text(r, to) }));
}

export async function loadAssignments(
  gateway: DataverseGateway,
  directory: Directory,
  userIds: readonly Guid[],
  targets: readonly Securable[],
): Promise<Assignments> {
  const teamIds = directory.teams.map((t) => t.id);
  const [userRoles, teamRoles, memberships] = await Promise.all([
    fetchPairs(gateway, 'systemuserroles', 'systemuserroleid', 'systemuserid', 'roleid', userIds),
    fetchPairs(gateway, 'teamroles', 'teamroleid', 'teamid', 'roleid', teamIds),
    fetchPairs(gateway, 'teammembership', 'teammembershipid', 'systemuserid', 'teamid', userIds),
  ]);
  const roles = new Map(directory.roles.map((r) => [r.id, r]));
  const used = new Set<Role>();
  for (const pair of [...userRoles, ...teamRoles]) {
    const role = roles.get(pair.to);
    if (role) used.add(role);
  }
  return {
    userRoles,
    teamRoles,
    memberships,
    rolePrivileges: await loadRolePrivileges(gateway, [...used], targets),
  };
}

/**
 * Les copies d'un rôle partagent les privilèges de la racine. La racine et les copies attribuées sont
 * interrogées ensemble, pour ne pas dépendre de l'endroit où l'environnement range les lignes.
 *
 * Au-delà de `FILTER_LIMIT` privilèges, tous ceux des rôles sont lus puis triés ici. Mesuré en ligne pour 200 rôles et
 * 8 600 privilèges : 6 pages, contre 44 requêtes filtrées, que XrmToolBox ferait une par une.
 */
async function loadRolePrivileges(
  gateway: DataverseGateway,
  roles: readonly Role[],
  targets: readonly Securable[],
): Promise<Assignments['rolePrivileges']> {
  const rootOf = new Map<Guid, Guid>();
  for (const role of roles) {
    rootOf.set(role.id, role.rootId);
    rootOf.set(role.rootId, role.rootId);
  }
  const wanted = new Set(targets.flatMap((t) => t.privileges.map((p) => p.id)));
  const privilegeFilters =
    wanted.size > FILTER_LIMIT ? [[]] : chunk([...wanted], ID_CHUNK).map((ids) => [isIn('privilegeid', ids)]);
  const queries = chunk([...rootOf.keys()], ID_CHUNK).flatMap((roleIds) =>
    privilegeFilters.map((filter) =>
      fetchXml('roleprivileges', {
        attributes: ['roleid', 'privilegeid', 'privilegedepthmask'],
        body: where(isIn('roleid', roleIds), ...filter),
        order: 'roleprivilegeid',
      }),
    ),
  );
  const result: Assignments['rolePrivileges'] = new Map();
  for (const rows of await mapLimit(queries, 4, (q) => gateway.fetchAll(q))) {
    for (const row of rows) {
      const root = rootOf.get(text(row, 'roleid'));
      const id = text(row, 'privilegeid');
      const depth = depthFromMask(Number(row.privilegedepthmask));
      if (!root || !wanted.has(id) || depth === Depth.None) continue;
      const privileges = result.get(root) ?? new Map<Guid, Depth>();
      result.set(root, privileges);
      if (depth > (privileges.get(id) ?? Depth.None)) privileges.set(id, depth);
    }
  }
  return result;
}
