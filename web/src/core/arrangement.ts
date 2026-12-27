import { labels } from '../labels';
import { CATEGORIES, entityCategories } from './entityCategories';
import { entityLinks, type EntityLink } from './entityLinks';
import { translate, type EnvironmentLanguages } from './environmentLanguage';
import type { GraphNode, NodeKind } from './graph';
import type { Directory, Guid } from './model';
import type { Dimension, Filter, SiteMapPlace, SiteMapTitle, Survey } from './survey';

/** Ensemble encadré à l'intérieur d'une colonne : une division, une catégorie d'entités. */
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

/** `category` : comme l'éditeur de rôles de Dynamics. `siteMap` : comme la navigation de l'app. */
export type EntityGrouping = 'none' | 'category' | 'siteMap';

export interface ArrangementOptions {
  byUnit: boolean;
  entities: EntityGrouping;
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
  const units = options.byUnit ? unitGroups(directory, survey) : null;
  const entities = entityGroups(directory, survey, options.entities);
  return {
    // Un groupe d'utilisateurs aux accès identiques prend la place du premier d'entre eux.
    rank: (node) => Math.min(...node.members.map((id) => ranks.get(node.kind)!.get(id) ?? Infinity)),
    group: (node) =>
      (node.kind === 'entity' ? entities?.(node.members[0]!) : units?.get(node.businessUnitId ?? '')) ?? null,
  };
}

function entityGroups(
  { entities, languages }: Directory,
  survey: Survey,
  by: EntityGrouping,
): ((logicalName: string) => Group | undefined) | null {
  if (by === 'category') {
    const categories = entityCategories(entities);
    const groups = new Map(CATEGORIES.map((c, rank) => [c, { id: `category${rank}`, label: labels.categories[c], rank }]));
    return (name) => groups.get(categories.get(name)!);
  }
  return by === 'siteMap' ? siteMapGroups(survey.origin.siteMap, entityLinks(survey.links), languages) : null;
}

/** Une langue sans traduction ni repli laisse voir un autre titre, plus parlant que l'identifiant. */
const titleIn = (languages: EnvironmentLanguages, { names, id }: SiteMapTitle): string =>
  translate(names, languages) ?? Object.values(names)[0] ?? (id || labels.graph.untitled);

/**
 * Groupe de la navigation. Une entité qui n'y est pas suit ses principales, de lien en lien, si toutes mènent au même
 * groupe. Calculé sur l'enquête et non sur le graphe : un filtre ne doit pas déplacer les entités qui restent.
 */
function siteMapGroups(
  saved: readonly SiteMapPlace[],
  links: readonly EntityLink[],
  languages: EnvironmentLanguages,
): (logicalName: string) => Group {
  const places = saved.map(({ entity, area, group }) => ({
    entity,
    area: titleIn(languages, area),
    group: titleIn(languages, group),
  }));
  const groups = new Map<string, Group>();
  const byEntity = new Map<string, Group>();
  const areas = [...new Set(places.map((p) => p.area))];
  // Une zone reste d'un seul tenant, même quand l'enquête vient de plusieurs apps.
  for (const { entity, area, group } of [...places].sort((a, b) => areas.indexOf(a.area) - areas.indexOf(b.area))) {
    const label = area === group ? area : `${area} › ${group}`;
    if (!groups.has(label)) groups.set(label, { id: `place${groups.size}`, label, rank: groups.size });
    byEntity.set(entity, groups.get(label)!);
  }
  const elsewhere: Group = { id: 'elsewhere', label: labels.graph.outsideSiteMap, rank: groups.size };
  const mains = new Map<string, string[]>();
  for (const { main, linked } of links) mains.set(linked, [...(mains.get(linked) ?? []), main]);
  return (name) => {
    const found = new Set<Group>();
    // La boucle parcourt aussi les entités ajoutées en chemin, chacune une seule fois : des liens en boucle s'arrêtent.
    const path = new Set([name]);
    for (const current of path) {
      const group = byEntity.get(current);
      if (group) found.add(group);
      else mains.get(current)?.forEach((main) => path.add(main));
    }
    return found.size === 1 ? [...found][0]! : elsewhere;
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
