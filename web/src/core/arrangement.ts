import type { GraphNode, NodeKind } from './graph';
import type { Directory, Guid } from './model';
import type { Dimension, Filter, Survey } from './survey';

/** Ensemble encadré à l'intérieur d'une colonne : une division, par exemple. */
export interface Group {
  id: string;
  label: string;
  /** Place parmi les groupes ; Infinity : celle de son premier élément. */
  rank: number;
}

/** Où placer les nœuds. Ne change que le dessin et les exports, jamais les accès. */
export interface Arrangement {
  /** Place choisie à la main ; Infinity : place automatique, à la suite des autres. */
  rank(node: GraphNode): number;
  group(node: GraphNode): Group | null;
}

export interface ArrangementOptions {
  byUnit: boolean;
}

const DIMENSION_OF: Record<NodeKind, Dimension> = {
  user: 'users',
  team: 'teams',
  role: 'roles',
  entity: 'entities',
  privilege: 'privileges',
};

/** En mode exclure, les éléments choisis ne sont pas dans le graphe : leur ordre n'a rien à placer. */
export const canOrder = (filter: Filter): boolean => filter.mode === 'include';

const ranksOf = (filter: Filter): Map<string, number> =>
  new Map(canOrder(filter) && filter.order === 'manual' ? filter.refs.map((r, i) => [r.id, i]) : []);

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items];
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

export function arrange(directory: Directory, survey: Survey, options: ArrangementOptions): Arrangement {
  const ranks = new Map<NodeKind, Map<string, number>>();
  for (const [kind, dimension] of Object.entries(DIMENSION_OF) as [NodeKind, Dimension][]) {
    ranks.set(kind, ranksOf(survey.filters[dimension]));
  }
  const units = unitGroups(directory, survey);
  return {
    // Un groupe d'utilisateurs aux accès identiques prend la place du premier d'entre eux.
    rank: (node) => Math.min(...node.members.map((id) => ranks.get(node.kind)!.get(id) ?? Infinity)),
    group: (node) => (options.byUnit && node.businessUnitId ? units.get(node.businessUnitId) ?? null : null),
  };
}

function unitGroups(directory: Directory, survey: Survey): Map<Guid, Group> {
  const ranks = ranksOf(survey.filters.businessUnits);
  const parents = new Map(directory.businessUnits.map((b) => [b.id, b.parentId]));
  /**
   * Une division venue avec sa parente la suit, au lieu de passer après toutes les divisions choisies. La distance qui
   * les sépare départage leurs rangs : la parente d'abord, et toutes avant la division choisie suivante.
   */
  const rank = (id: Guid): number => {
    const seen = new Set<Guid>();
    for (let current: Guid | null | undefined = id; current && !seen.has(current); current = parents.get(current)) {
      const own = ranks.get(current);
      if (own !== undefined) return own + seen.size / (parents.size + 1);
      seen.add(current);
    }
    return Infinity;
  };
  return new Map(directory.businessUnits.map((b) => [b.id, { id: b.id, label: b.name, rank: rank(b.id) }]));
}
