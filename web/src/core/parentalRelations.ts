import { pairKey, type EntityLink } from './entityLinks';
import type { Filter, Ref } from './survey';

export type CascadeAction = 'assign' | 'delete' | 'reparent' | 'share' | 'unshare';

/** Relation un-à-plusieurs, telle que les métadonnées la décrivent. */
export interface Relationship {
  /** Table qui porte la colonne de recherche. */
  referencing: string;
  attribute: string;
  /** Table visée par la colonne. */
  referenced: string;
  /** `IsCustomRelationship` : faux pour une relation native, même portée par une table personnalisée. */
  custom: boolean;
  /** Valeurs de `CascadeType` : `NoCascade`, `Cascade`, `Active`, `UserOwned`, `RemoveLink`, `Restrict`. */
  cascade: Record<CascadeAction, string | null>;
}

/** Couple d'entités unies par au moins une relation parentale. */
export interface ParentalPair extends EntityLink {
  /** Colonnes de recherche de la liée vers la principale. */
  attributes: string[];
}

const PROPAGATED: readonly CascadeAction[] = ['assign', 'reparent', 'share', 'unshare'];

/**
 * Source : « Parental table relationships »,
 * https://learn.microsoft.com/power-apps/maker/data-platform/create-edit-entity-relationships#parental-table-relationships
 * Supprimer ne compte qu'en cascade : retirer le lien ou interdire la suppression ne propage rien.
 */
export const isParental = ({ cascade }: Relationship): boolean =>
  cascade.delete === 'Cascade' || PROPAGATED.some((action) => cascade[action] !== null && cascade[action] !== 'NoCascade');

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Trié avant de regrouper : le résultat ne dépend pas de l'ordre de lecture, qui peut changer d'un hôte à l'autre. Deux
 * entités parentales l'une de l'autre ne font qu'un couple, dans le premier sens par ordre alphabétique.
 *
 * Les relations natives s'écartent avant de regrouper : un couple ne garde que ses colonnes personnalisées, et prend leur
 * sens, qui peut être l'inverse de celui du couple complet.
 */
export function parentalPairs(
  relationships: readonly Relationship[],
  entities: ReadonlySet<string>,
  hideNative = false,
): ParentalPair[] {
  const pairs = new Map<string, ParentalPair>();
  const kept = relationships
    .filter((r) => !hideNative || r.custom)
    .filter((r) => r.referenced !== r.referencing && entities.has(r.referenced) && entities.has(r.referencing) && isParental(r))
    .map((r) => ({ main: r.referenced, linked: r.referencing, attribute: r.attribute }))
    .sort((a, b) => compare(a.main, b.main) || compare(a.linked, b.linked) || compare(a.attribute, b.attribute));
  for (const { main, linked, attribute } of kept) {
    const key = pairKey({ main, linked });
    const known = pairs.get(key);
    if (!known) pairs.set(key, { main, linked, attributes: [attribute] });
    else if (known.main === main && !known.attributes.includes(attribute)) known.attributes.push(attribute);
  }
  return [...pairs.values()];
}

/** Entités que retient l'onglet des entités. Sans choix, toutes, dans les deux modes. */
export function surveyedEntities({ mode, refs }: Filter, entities: readonly Ref[]): Ref[] {
  if (refs.length === 0) return [...entities];
  const chosen = new Set(refs.map((r) => r.id));
  return entities.filter((r) => chosen.has(r.id) === (mode === 'include'));
}
