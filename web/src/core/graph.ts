import { modeLimit, survivesReadOnly, type AccessEngine } from './access';
import { labels } from '../labels';
import type { EntityLink } from './entityLinks';
import {
  Depth,
  type Action,
  type Directory,
  type EntityInfo,
  type Guid,
  type Role,
  type Securable,
  type TaskPrivilege,
  type Team,
  type User,
} from './model';
import type { Filter, Survey, SurveyOptions } from './survey';

/** `privilege` : privilège sans table. Les droits sur une table sont portés par l'arête rôle -> entité. */
export type NodeKind = 'user' | 'team' | 'role' | 'entity' | 'privilege';

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  /** Identifiants représentés : plusieurs pour un groupe d'utilisateurs aux accès identiques. */
  members: string[];
  businessUnitId: Guid | null;
  /** Table de lignes : nom de la table principale, d'où viennent ses droits. */
  rightsFrom?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  /** `link` : entités à garder côte à côte. Ne dit rien d'un accès. */
  kind: 'member' | 'assigned' | 'privilege' | 'hierarchy' | 'link';
  /** kind = privilege : profondeur par action. */
  verbs: Partial<Record<Action, Depth>>;
}

export interface AccessGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  usersInScope: number;
  /** Utilisateurs de l'enquête qui n'ont aucun droit affiché sur ses entités. */
  usersWithoutAccess: User[];
}

export interface GraphOptions {
  groupIdenticalUsers: boolean;
}

export const nodeId = (kind: NodeKind, id: string): string => `${kind}:${id}`;

function admits({ mode, refs }: Filter): (id: string) => boolean {
  const chosen = new Set(refs.map((r) => r.id));
  return mode === 'exclude' ? (id) => !chosen.has(id) : (id) => chosen.size === 0 || chosen.has(id);
}

/** Seuls les éléments choisis sont retenus. */
export const restricts = ({ mode, refs }: Filter): boolean => mode === 'include' && refs.length > 0;

/** Vrai pour une personne choisie aussi : l'éditeur s'en sert pour dire que ce choix n'aura pas d'effet. */
export const leftOutAsApplication = (user: User, options: SurveyOptions): boolean =>
  user.application && !options.includeApplicationUsers;

/** Prédicats d'une enquête. Ils décident de ce qui est montré, jamais de ce qui est calculé. */
export class SurveyScope {
  readonly team: (id: Guid) => boolean;
  readonly role: (rootId: Guid) => boolean;
  readonly entity: (logicalName: string) => boolean;
  readonly privilege: (id: Guid) => boolean;
  private readonly named: (id: Guid) => boolean;
  private readonly units: Set<Guid>;

  constructor(
    directory: Directory,
    readonly survey: Survey,
  ) {
    this.team = admits(survey.filters.teams);
    this.role = admits(survey.filters.roles);
    this.entity = admits(survey.filters.entities);
    this.named = admits(survey.filters.users);
    // Seule dimension où une liste vide ne montre rien : ces privilèges sont un ajout, choisi un à un.
    const { privileges } = survey.filters;
    this.privilege = restricts(privileges) ? admits(privileges) : () => false;
    this.units = businessUnitsInScope(directory, survey);
  }

  unit(id: Guid): boolean {
    return this.units.has(id);
  }

  /** `team` dit aussi quels membres une équipe désigne : masquer les équipes ne doit pas les écarter. */
  drawsTeam(id: Guid): boolean {
    return !this.survey.options.hideTeams && this.team(id);
  }

  /** Utilisateurs possibles avant de connaître les appartenances aux équipes. */
  candidate(user: User): boolean {
    const { filters, options } = this.survey;
    if (!this.unit(user.businessUnitId)) return false;
    if (user.disabled && !options.includeDisabledUsers) return false;
    if (leftOutAsApplication(user, options)) return false;
    // Une personne non choisie peut encore venir d'une équipe choisie.
    return this.named(user.id) || (restricts(filters.users) && restricts(filters.teams));
  }

  /** Utilisateurs inclus et équipes incluses s'additionnent : une équipe désigne ses membres. */
  user(user: User, teams: Team[]): boolean {
    if (!this.candidate(user)) return false;
    const { users, teams: groups } = this.survey.filters;
    if (!restricts(groups)) return this.named(user.id);
    return (restricts(users) && this.named(user.id)) || teams.some((t) => this.team(t.id));
  }
}

function businessUnitsInScope(directory: Directory, survey: Survey): Set<Guid> {
  const filter = survey.filters.businessUnits;
  const children = new Map<Guid, Guid[]>();
  for (const unit of directory.businessUnits) {
    if (unit.parentId) children.set(unit.parentId, [...(children.get(unit.parentId) ?? []), unit.id]);
  }
  const expand = (ids: Guid[]): Set<Guid> => {
    const result = new Set<Guid>();
    const queue = [...ids];
    for (let id = queue.pop(); id; id = queue.pop()) {
      if (result.has(id)) continue;
      result.add(id);
      if (survey.options.includeChildBusinessUnits) queue.push(...(children.get(id) ?? []));
    }
    return result;
  };
  const chosen = expand(filter.refs.map((r) => r.id));
  if (restricts(filter)) return chosen;
  return new Set(directory.businessUnits.map((b) => b.id).filter((id) => !chosen.has(id)));
}

/** Ce que l'enquête étudie. */
export interface Targets {
  entities: EntityInfo[];
  privileges: TaskPrivilege[];
}

export function scopedTargets(directory: Directory, scope: SurveyScope): Targets {
  return {
    entities: directory.entities.filter((e) => e.privileges.length > 0 && scope.entity(e.logicalName)),
    privileges: directory.privileges.filter((p) => scope.privilege(p.id)),
  };
}

export function buildGraph(
  engine: AccessEngine,
  scope: SurveyScope,
  { entities, privileges }: Targets,
  options: GraphOptions,
): AccessGraph {
  const { verbs, hierarchy } = scope.survey.options;
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const addEdge = (kind: GraphEdge['kind'], source: string, target: string, depths: GraphEdge['verbs'] = {}) => {
    const id = `${source}>${target}`;
    if (!edges.has(id)) edges.set(id, { id, source, target, kind, verbs: depths });
  };

  // Un nœud par rôle racine : ses copies par division partagent les mêmes privilèges.
  // La valeur dit si le rôle garde un effet pour un compte limité à la lecture.
  const usefulRoles = new Map<Guid, boolean>();
  const open = (role: Role, target: Securable, id: string, actions: readonly Action[]) => {
    const depths: GraphEdge['verbs'] = {};
    for (const action of actions) {
      const depth = engine.roleDepth(role, target, action);
      if (depth === Depth.None) continue;
      depths[action] = depth;
      usefulRoles.set(role.rootId, usefulRoles.get(role.rootId) || survivesReadOnly(target, action));
    }
    if (Object.keys(depths).length > 0) addEdge('privilege', nodeId('role', role.rootId), id, depths);
  };
  const seenRoles = new Set<Guid>();
  for (const role of engine.directory.roles) {
    if (seenRoles.has(role.rootId) || !scope.role(role.rootId)) continue;
    seenRoles.add(role.rootId);
    for (const entity of entities) open(role, entity, nodeId('entity', entity.logicalName), verbs);
    for (const privilege of privileges) open(role, privilege, nodeId('privilege', privilege.id), ['Hold']);
  }

  const teamRoles = new Map<Guid, Guid[]>();
  const openRoles = (roles: { rootId: Guid }[]) => [
    ...new Set(roles.map((r) => r.rootId).filter((id) => usefulRoles.has(id))),
  ];
  /** Un rôle qui n'ouvre que des droits retirés par le mode d'accès n'apporte rien à cette personne. */
  const usableBy = (user: User) => (rootId: Guid) => modeLimit(user) !== 'readOnly' || usefulRoles.get(rootId)!;
  const teamsOf = (user: User) =>
    engine.teamsWithRoles(user.id).filter((team) => {
      if (!scope.team(team.id)) return false;
      if (!teamRoles.has(team.id)) teamRoles.set(team.id, openRoles(engine.teamRoles(team.id)));
      return teamRoles.get(team.id)!.some(usableBy(user));
    });

  const inScope = engine.directory.users.filter((u) => scope.user(u, engine.teamsWithRoles(u.id)));
  const inScopeIds = new Set(inScope.map((u) => u.id));
  const usersWithoutAccess: User[] = [];
  const profiles = new Map<string, { users: User[]; teams: Guid[]; roles: Guid[] }>();
  const reportsOf = (user: User) =>
    hierarchy ? engine.reports(user).filter((r) => inScopeIds.has(r.report.id)).map((r) => r.report.id) : [];
  const managersOf = new Map<Guid, Guid[]>();
  for (const user of inScope) {
    for (const report of reportsOf(user)) managersOf.set(report, [...(managersOf.get(report) ?? []), user.id]);
  }
  for (const user of inScope) {
    const teams = teamsOf(user).map((t) => t.id).sort();
    const roles = openRoles(engine.directRoles(user.id)).filter(usableBy(user)).sort();
    const drawnTeams = teams.filter((id) => scope.drawsTeam(id));
    if (drawnTeams.length + roles.length === 0) {
      usersWithoutAccess.push(user);
      continue;
    }
    // La division compte : à rôle égal, elle change la portée. Le mode d'accès et la hiérarchie aussi. Les équipes comptent
    // même masquées : la fiche d'un groupe donne les accès réels de son premier membre pour tous.
    const signature = options.groupIdenticalUsers
      ? JSON.stringify([
          user.businessUnitId,
          modeLimit(user),
          teams,
          roles,
          roleUnits(engine, user),
          reportsOf(user).sort(),
          (managersOf.get(user.id) ?? []).sort(),
        ])
      : user.id;
    const profile = profiles.get(signature);
    if (profile) profile.users.push(user);
    else profiles.set(signature, { users: [user], teams: drawnTeams, roles });
  }

  const unitName = (id: Guid) => engine.directory.businessUnits.find((b) => b.id === id)?.name ?? labels.graph.unknownUnit;
  const userNodes = new Map<Guid, string>();
  for (const { users, teams, roles } of profiles.values()) {
    const first = users[0]!;
    const id = nodeId('user', first.id);
    for (const user of users) userNodes.set(user.id, id);
    nodes.set(id, {
      id,
      kind: 'user',
      label: users.length === 1 ? first.name : labels.graph.users(users.length, unitName(first.businessUnitId)),
      members: users.map((u) => u.id),
      businessUnitId: first.businessUnitId,
    });
    for (const role of roles) addEdge('assigned', id, nodeId('role', role));
    for (const team of teams) {
      addEdge('member', id, nodeId('team', team));
      for (const role of teamRoles.get(team)!) addEdge('assigned', nodeId('team', team), nodeId('role', role));
    }
  }
  for (const user of inScope) {
    const source = userNodes.get(user.id);
    if (!source) continue;
    for (const report of reportsOf(user)) {
      const target = userNodes.get(report);
      if (target && target !== source) addEdge('hierarchy', source, target);
    }
  }

  // Rôles et entités que personne n'atteint dans cette enquête : rien à expliquer, ils sont retirés.
  const reached = new Set<string>();
  for (const edge of edges.values()) if (edge.kind === 'assigned') reached.add(edge.target);
  for (const edge of [...edges.values()]) {
    if (edge.kind === 'privilege' && !reached.has(edge.source)) edges.delete(edge.id);
  }
  const used = new Set([...edges.values()].flatMap((e) => [e.source, e.target]));
  const rootNames = new Map<Guid, string>();
  for (const role of engine.directory.roles) {
    if (role.id === role.rootId || !rootNames.has(role.rootId)) rootNames.set(role.rootId, role.name);
  }
  const addNode = (kind: NodeKind, id: string, label: string, businessUnitId: Guid | null, rightsFrom?: string) => {
    const key = nodeId(kind, id);
    if (used.has(key)) nodes.set(key, { id: key, kind, label, members: [id], businessUnitId, ...(rightsFrom && { rightsFrom }) });
  };
  for (const team of engine.directory.teams) addNode('team', team.id, team.name, team.businessUnitId);
  for (const [id, name] of rootNames) addNode('role', id, name, null);
  for (const entity of entities) {
    addNode('entity', entity.logicalName, entity.displayName, null, entity.main?.displayName);
  }
  for (const privilege of privileges) addNode('privilege', privilege.id, privilege.label, null);

  return { nodes: [...nodes.values()], edges: [...edges.values()], usersInScope: inScope.length, usersWithoutAccess };
}

/** Divisions des copies de rôle attribuées directement (différentes de celle de l'utilisateur en mode matriciel). */
function roleUnits(engine: AccessEngine, user: User): string[] {
  return engine.directRoles(user.id).map((r) => `${r.rootId}@${r.businessUnitId}`).sort();
}

/** Ajoute les liens entre entités déjà montrées : un lien n'en fait apparaître aucune. */
export function linkEntities(graph: AccessGraph, links: readonly EntityLink[]): AccessGraph {
  const shown = new Set(graph.nodes.map((n) => n.id));
  const edges = links
    .map(({ main, linked }) => ({ source: nodeId('entity', main), target: nodeId('entity', linked) }))
    .filter(({ source, target }) => source !== target && shown.has(source) && shown.has(target))
    .map(({ source, target }): GraphEdge => ({ id: `${source}>${target}`, source, target, kind: 'link', verbs: {} }));
  return edges.length > 0 ? { ...graph, edges: [...graph.edges, ...edges] } : graph;
}

export interface Highlight {
  nodes: Set<string>;
  edges: Set<string>;
}

const FLOW: readonly GraphEdge['kind'][] = ['member', 'assigned', 'privilege'];

/** Tout ce qui mène à un nœud et tout ce qu'il ouvre. */
export function highlightNode(graph: AccessGraph, id: string): Highlight {
  const result: Highlight = { nodes: new Set([id]), edges: new Set() };
  for (const [from, to] of [
    ['source', 'target'],
    ['target', 'source'],
  ] as const) {
    const queue = [id];
    const seen = new Set(queue);
    for (let current = queue.pop(); current; current = queue.pop()) {
      for (const edge of graph.edges) {
        if (edge[from] !== current || !FLOW.includes(edge.kind)) continue;
        result.edges.add(edge.id);
        result.nodes.add(edge[to]);
        if (!seen.has(edge[to])) queue.push(edge[to]);
        seen.add(edge[to]);
      }
    }
  }
  // La hiérarchie ouvre les enregistrements du subordonné, pas ses rôles, et un lien entre entités n'ouvre rien : ces
  // traits sont montrés, sans être suivis.
  for (const edge of graph.edges) {
    if (FLOW.includes(edge.kind) || (edge.source !== id && edge.target !== id)) continue;
    result.edges.add(edge.id);
    result.nodes.add(edge.source).add(edge.target);
  }
  return result;
}

/** Seulement les chemins qui donnent `action` sur `targetId` à `principalId`. */
export function highlightAccess(graph: AccessGraph, principalId: string, targetId: string, action: Action): Highlight {
  const result: Highlight = { nodes: new Set([principalId, targetId]), edges: new Set() };
  const grants = new Map(
    graph.edges.filter((e) => e.kind === 'privilege' && e.target === targetId && e.verbs[action]).map((e) => [e.source, e]),
  );
  const visit = (holder: string): boolean => {
    let found = false;
    for (const edge of graph.edges) {
      if (edge.source !== holder) continue;
      const grant = edge.kind === 'assigned' ? grants.get(edge.target) : undefined;
      if (grant) result.edges.add(grant.id);
      if (grant || (edge.kind === 'member' && visit(edge.target))) {
        result.edges.add(edge.id);
        result.nodes.add(edge.target);
        found = true;
      }
    }
    return found;
  };
  visit(principalId);
  return result;
}
