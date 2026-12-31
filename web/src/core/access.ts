import { checkedAction } from './lineTables';
import {
  AccessMode,
  Depth,
  type Action,
  type Assignments,
  type BusinessUnit,
  type Directory,
  type Guid,
  type Role,
  type Securable,
  type TaskPrivilege,
  type Team,
  type User,
} from './model';

export type Scope =
  | { kind: 'organization' }
  | { kind: 'businessUnit'; id: Guid; children: boolean }
  /** Enregistrements possédés par l'utilisateur (ou partagés avec lui). */
  | { kind: 'own' }
  /** Enregistrements possédés par l'équipe. */
  | { kind: 'team'; id: Guid };

export interface Grant {
  /** Copie du rôle réellement attribuée : c'est sa division qui borne la portée. */
  role: Role;
  /** null : rôle attribué directement. */
  team: Team | null;
  depth: Depth;
  scopes: Scope[];
  /** false : tout ce que ce chemin ouvre l'est déjà, strictement plus largement, par un autre. */
  effective: boolean;
}

export interface HierarchyGrant {
  report: User;
  /** 1 = subordonné direct. */
  level: number;
}

export interface Explanation {
  granted: boolean;
  depth: Depth;
  grants: Grant[];
  hierarchy: HierarchyGrant[];
}

const HIERARCHY_DIRECT_VERBS: readonly Action[] = ['Read', 'Write', 'Append', 'AppendTo'];

/** Ce que le mode d'accès d'un compte retire à ses rôles. */
export type ModeLimit = 'none' | 'readOnly' | 'noBusinessData';

export function modeLimit(user: User): ModeLimit {
  switch (user.accessMode) {
    case AccessMode.Read:
    // Non documenté : mesuré avec RetrieveUserPrivileges, seules les lectures subsistent sur les tables métier.
    case AccessMode.Support:
      return 'readOnly';
    // Microsoft ne publie pas la liste des tables retirées : le calcul ne change pas, l'interface prévient.
    case AccessMode.Administrative:
      return 'noBusinessData';
    default:
      return 'none';
  }
}

const isTask = (target: Securable): target is TaskPrivilege => 'readOnly' in target;

/** Ce droit subsiste-t-il pour un compte limité à la lecture ? */
export function survivesReadOnly(target: Securable, action: Action): boolean {
  return isTask(target) ? target.readOnly : action === 'Read';
}

export function modeAllows(user: User, target: Securable, action: Action): boolean {
  return modeLimit(user) !== 'readOnly' || survivesReadOnly(target, action);
}

export function depthFromMask(mask: number): Depth {
  if (mask & Depth.Global) return Depth.Global;
  if (mask & Depth.Deep) return Depth.Deep;
  if (mask & Depth.Local) return Depth.Local;
  if (mask & Depth.Basic) return Depth.Basic;
  return Depth.None;
}

export class BusinessUnitTree {
  private readonly parents = new Map<Guid, Guid | null>();

  constructor(units: BusinessUnit[]) {
    for (const unit of units) this.parents.set(unit.id, unit.parentId);
  }

  /** `ancestor` est `id` ou l'une de ses divisions parentes. */
  isSelfOrAncestor(ancestor: Guid, id: Guid): boolean {
    const seen = new Set<Guid>();
    for (let current: Guid | null | undefined = id; current && !seen.has(current); current = this.parents.get(current)) {
      if (current === ancestor) return true;
      seen.add(current);
    }
    return false;
  }
}

function groupBy<K, V, T>(items: Iterable<T>, key: (item: T) => K, value: (item: T) => V | undefined): Map<K, V[]> {
  const map = new Map<K, V[]>();
  for (const item of items) {
    const v = value(item);
    if (v === undefined) continue;
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(v);
    else map.set(k, [v]);
  }
  return map;
}

/** Calcule les accès sur les données complètes ; les filtres d'une enquête n'agissent que sur l'affichage. */
export class AccessEngine {
  readonly tree: BusinessUnitTree;
  readonly users: Map<Guid, User>;
  readonly teams: Map<Guid, Team>;
  readonly roles: Map<Guid, Role>;
  private readonly rolesByUser: Map<Guid, Role[]>;
  private readonly rolesByTeam: Map<Guid, Role[]>;
  private readonly teamsByUser: Map<Guid, Team[]>;
  private readonly reportsCache = new Map<Guid, HierarchyGrant[]>();
  private readonly directReports: Map<Guid, User[]>;
  private readonly childPositions: Map<Guid, Guid[]>;
  private readonly usersByPosition: Map<Guid, User[]>;

  constructor(
    readonly directory: Directory,
    readonly assignments: Assignments,
  ) {
    this.tree = new BusinessUnitTree(directory.businessUnits);
    this.users = new Map(directory.users.map((u) => [u.id, u]));
    this.teams = new Map(directory.teams.map((t) => [t.id, t]));
    this.roles = new Map(directory.roles.map((r) => [r.id, r]));
    this.rolesByUser = groupBy(assignments.userRoles, (p) => p.from, (p) => this.roles.get(p.to));
    this.rolesByTeam = groupBy(assignments.teamRoles, (p) => p.from, (p) => this.roles.get(p.to));
    this.teamsByUser = groupBy(assignments.memberships, (p) => p.from, (p) => this.teams.get(p.to));
    this.directReports = groupBy(directory.users.filter((u) => u.managerId), (u) => u.managerId!, (u) => u);
    this.childPositions = groupBy(directory.positions.filter((p) => p.parentId), (p) => p.parentId!, (p) => p.id);
    this.usersByPosition = groupBy(directory.users.filter((u) => u.positionId), (u) => u.positionId!, (u) => u);
  }

  directRoles(userId: Guid): Role[] {
    return this.rolesByUser.get(userId) ?? [];
  }

  teamRoles(teamId: Guid): Role[] {
    return this.rolesByTeam.get(teamId) ?? [];
  }

  /** Équipes de l'utilisateur qui portent au moins un rôle ; les autres n'ouvrent aucun droit. */
  teamsWithRoles(userId: Guid): Team[] {
    return (this.teamsByUser.get(userId) ?? []).filter((t) => this.teamRoles(t.id).length > 0);
  }

  roleDepth(role: Role, target: Securable, action: Action): Depth {
    const privileges = this.assignments.rolePrivileges.get(role.rootId);
    const checked = checkedAction(target, action);
    if (!privileges || !checked) return Depth.None;
    let best: Depth = Depth.None;
    for (const privilege of target.privileges) {
      if (privilege.verb !== checked) continue;
      const depth = privileges.get(privilege.id) ?? Depth.None;
      if (depth > best) best = depth;
    }
    return best;
  }

  explainUser(user: User, target: Securable, action: Action): Explanation {
    const grants: Grant[] = [];
    if (!modeAllows(user, target, action)) return { ...summarize(grants), hierarchy: [] };
    for (const role of this.directRoles(user.id)) this.pushGrant(grants, role, null, target, action);
    for (const team of this.teamsWithRoles(user.id)) {
      for (const role of this.teamRoles(team.id)) this.pushGrant(grants, role, team, target, action);
    }
    this.markEffective(grants, user.businessUnitId);
    return {
      ...summarize(grants),
      // Sans le privilège lui-même, la hiérarchie n'ouvre rien : le contrôle de privilège passe en premier.
      hierarchy: grants.length > 0 && !target.organizationOwned ? this.hierarchyFor(user, checkedAction(target, action)!) : [],
    };
  }

  explainTeam(team: Team, target: Securable, action: Action): Explanation {
    const grants: Grant[] = [];
    for (const role of this.teamRoles(team.id)) this.pushGrant(grants, role, team, target, action);
    this.markEffective(grants, team.businessUnitId);
    return { ...summarize(grants), hierarchy: [] };
  }

  /** Subordonnés dont `user` peut atteindre les enregistrements, tous niveaux autorisés confondus. */
  reports(user: User): HierarchyGrant[] {
    const cached = this.reportsCache.get(user.id);
    if (cached) return cached;
    const settings = this.directory.organization.hierarchy;
    let result: HierarchyGrant[] = [];
    if (settings.mode === 'manager') result = this.managerReports(user);
    if (settings.mode === 'position') result = this.positionReports(user);
    if (!settings.includeDisabledReports) result = result.filter((r) => !r.report.disabled);
    this.reportsCache.set(user.id, result);
    return result;
  }

  private hierarchyFor(user: User, action: Action): HierarchyGrant[] {
    if (!HIERARCHY_DIRECT_VERBS.includes(action)) return [];
    // Au-delà du subordonné direct, la hiérarchie ne donne que la lecture.
    return this.reports(user).filter((r) => r.level === 1 || action === 'Read');
  }

  private managerReports(user: User): HierarchyGrant[] {
    const { maxDepth, requireParentBusinessUnit } = this.directory.organization.hierarchy;
    const result: HierarchyGrant[] = [];
    const seen = new Set<Guid>([user.id]);
    let current: User[] = [user];
    for (let level = 1; level <= maxDepth && current.length > 0; level++) {
      const next: User[] = [];
      for (const manager of current) {
        for (const report of this.directReports.get(manager.id) ?? []) {
          if (seen.has(report.id)) continue;
          seen.add(report.id);
          next.push(report);
          if (!requireParentBusinessUnit || this.tree.isSelfOrAncestor(user.businessUnitId, report.businessUnitId)) {
            result.push({ report, level });
          }
        }
      }
      current = next;
    }
    return result;
  }

  private positionReports(user: User): HierarchyGrant[] {
    if (!user.positionId) return [];
    const { maxDepth } = this.directory.organization.hierarchy;
    const result: HierarchyGrant[] = [];
    const seen = new Set<Guid>([user.positionId]);
    let current: Guid[] = [user.positionId];
    for (let level = 1; level <= maxDepth && current.length > 0; level++) {
      const next: Guid[] = [];
      for (const position of current) {
        for (const child of this.childPositions.get(position) ?? []) {
          if (seen.has(child)) continue;
          seen.add(child);
          next.push(child);
          for (const report of this.usersByPosition.get(child) ?? []) result.push({ report, level });
        }
      }
      current = next;
    }
    return result;
  }

  private pushGrant(grants: Grant[], role: Role, team: Team | null, target: Securable, action: Action): void {
    const depth = this.roleDepth(role, target, action);
    if (depth === Depth.None) return;
    grants.push({ role, team, depth, scopes: scopesOf(role, team, depth, target), effective: true });
  }

  private markEffective(grants: Grant[], holderBusinessUnitId: Guid): void {
    for (const grant of grants) {
      grant.effective = grant.scopes.some(
        (scope) =>
          !grants.some(
            (other) =>
              other !== grant &&
              other.scopes.some(
                (wider) =>
                  this.covers(wider, scope, holderBusinessUnitId) && !this.covers(scope, wider, holderBusinessUnitId),
              ),
          ),
      );
    }
  }

  private covers(wide: Scope, narrow: Scope, holderBusinessUnitId: Guid): boolean {
    if (wide.kind === 'organization') return true;
    if (narrow.kind === 'organization') return false;
    if (wide.kind === 'businessUnit') {
      if (narrow.kind === 'businessUnit') {
        if (wide.id === narrow.id) return wide.children || !narrow.children;
        return wide.children && this.tree.isSelfOrAncestor(wide.id, narrow.id);
      }
      // En propriété matricielle, un enregistrement possédé peut se trouver dans n'importe quelle division.
      if (this.directory.organization.matrixOwnership) return false;
      const owner = narrow.kind === 'own' ? holderBusinessUnitId : this.teams.get(narrow.id)?.businessUnitId;
      if (!owner) return false;
      return wide.children ? this.tree.isSelfOrAncestor(wide.id, owner) : wide.id === owner;
    }
    if (wide.kind === 'own') return narrow.kind === 'own';
    return narrow.kind === 'team' && narrow.id === wide.id;
  }
}

export function scopesOf(
  role: Pick<Role, 'businessUnitId' | 'memberInheritance'>,
  team: Pick<Team, 'id'> | null,
  depth: Depth,
  target: Pick<Securable, 'organizationOwned'>,
): Scope[] {
  // Une table sans propriétaire n'a que deux états : accès à tout, ou à rien.
  if (depth === Depth.Global || target.organizationOwned) return [{ kind: 'organization' }];
  if (depth === Depth.Deep) return [{ kind: 'businessUnit', id: role.businessUnitId, children: true }];
  if (depth === Depth.Local) return [{ kind: 'businessUnit', id: role.businessUnitId, children: false }];
  if (!team) return [{ kind: 'own' }];
  const teamScope: Scope = { kind: 'team', id: team.id };
  return role.memberInheritance ? [{ kind: 'own' }, teamScope] : [teamScope];
}

function summarize(grants: Grant[]): Pick<Explanation, 'granted' | 'depth' | 'grants'> {
  const depth = grants.reduce<Depth>((best, g) => (g.depth > best ? g.depth : best), Depth.None);
  return { granted: grants.length > 0, depth, grants: [...grants].sort((a, b) => b.depth - a.depth) };
}
