import { depthFromMask } from '../core/access';
import {
  Depth,
  type Assignments,
  type Directory,
  type EntityInfo,
  type Guid,
  type HierarchySettings,
  type Pair,
  type Role,
} from '../core/model';
import { chunk, fetchXml, isIn, mapLimit, where } from '../gateway/fetchXml';
import type { DataverseGateway, Row } from '../gateway/types';

const text = (row: Row, key: string): string => (row[key] === null || row[key] === undefined ? '' : String(row[key]));
const guid = (row: Row, key: string): Guid | null => (row[key] ? String(row[key]) : null);
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Lit un réglage booléen d'`orgdborgsettings` ; absent = valeur par défaut documentée. */
export function readOrgSetting(xml: string, name: string, fallback: boolean): boolean {
  const match = new RegExp(`<${name}>\\s*(true|false)\\s*</${name}>`, 'i').exec(xml);
  return match ? match[1]!.toLowerCase() === 'true' : fallback;
}

export async function loadDirectory(gateway: DataverseGateway): Promise<Directory> {
  const warnings: string[] = [];
  const [organizations, units, users, teams, roles, positions, entities] = await Promise.all([
    gateway.fetchAll(
      fetchXml('organization', {
        attributes: [
          'name',
          'ishierarchicalsecuritymodelenabled',
          'usepositionhierarchy',
          'maxdepthforhierarchicalsecuritymodel',
          'orgdborgsettings',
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
    loadRoles(gateway, warnings),
    gateway
      .fetchAll(fetchXml('position', { attributes: ['positionid', 'name', 'parentpositionid'], order: 'positionid' }))
      .catch((error: unknown) => {
        warnings.push(`Postes illisibles, hiérarchie par poste ignorée : ${message(error)}`);
        return [] as Row[];
      }),
    gateway.getEntities(),
  ]);
  const organization = organizations[0] ?? {};
  const settings = text(organization, 'orgdborgsettings');
  return {
    organization: {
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
    entities,
    warnings,
  };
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

async function loadRoles(gateway: DataverseGateway, warnings: string[]): Promise<Role[]> {
  const attributes = ['roleid', 'name', 'businessunitid', 'parentrootroleid'];
  let inheritanceKnown = true;
  let rows: Row[];
  try {
    rows = await gateway.fetchAll(fetchXml('role', { attributes: [...attributes, 'isinherited'], order: 'roleid' }));
  } catch {
    // Colonne absente de certaines versions on-premises ; une autre cause échouera aussi sur la seconde requête.
    inheritanceKnown = false;
    rows = await gateway.fetchAll(fetchXml('role', { attributes, order: 'roleid' }));
    warnings.push(
      "Cette version n'indique pas l'héritage des rôles d'équipe : le niveau Utilisateur reçu par une équipe est limité aux enregistrements de l'équipe.",
    );
  }
  return rows.map((r) => ({
    id: text(r, 'roleid'),
    name: text(r, 'name'),
    businessUnitId: text(r, 'businessunitid'),
    rootId: guid(r, 'parentrootroleid') ?? text(r, 'roleid'),
    memberInheritance: inheritanceKnown && Number(r.isinherited) === 1,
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
  entities: readonly EntityInfo[],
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
    rolePrivileges: await loadRolePrivileges(gateway, [...used], entities),
  };
}

/**
 * Les copies d'un rôle partagent les privilèges de la racine. La racine et les copies attribuées sont
 * interrogées ensemble, pour ne pas dépendre de l'endroit où l'environnement range les lignes.
 */
async function loadRolePrivileges(
  gateway: DataverseGateway,
  roles: readonly Role[],
  entities: readonly EntityInfo[],
): Promise<Assignments['rolePrivileges']> {
  const rootOf = new Map<Guid, Guid>();
  for (const role of roles) {
    rootOf.set(role.id, role.rootId);
    rootOf.set(role.rootId, role.rootId);
  }
  const privilegeIds = [...new Set(entities.flatMap((e) => e.privileges.map((p) => p.id)))];
  const queries = chunk([...rootOf.keys()], ID_CHUNK).flatMap((roleIds) =>
    chunk(privilegeIds, ID_CHUNK).map((ids) =>
      fetchXml('roleprivileges', {
        attributes: ['roleid', 'privilegeid', 'privilegedepthmask'],
        body: where(isIn('roleid', roleIds), isIn('privilegeid', ids)),
        order: 'roleprivilegeid',
      }),
    ),
  );
  const result: Assignments['rolePrivileges'] = new Map();
  for (const rows of await mapLimit(queries, 4, (q) => gateway.fetchAll(q))) {
    for (const row of rows) {
      const root = rootOf.get(text(row, 'roleid'));
      const depth = depthFromMask(Number(row.privilegedepthmask));
      if (!root || depth === Depth.None) continue;
      const privileges = result.get(root) ?? new Map<Guid, Depth>();
      result.set(root, privileges);
      const id = text(row, 'privilegeid');
      if (depth > (privileges.get(id) ?? Depth.None)) privileges.set(id, depth);
    }
  }
  return result;
}
