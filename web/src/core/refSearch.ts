import type { Ref } from './survey';

/** Le nom logique départage deux éléments de même nom d'affichage. */
export const refText = (ref: Ref): string => `${ref.label} (${ref.key})`;

/** Sans casse ni accents. */
const fold = (text: string): string => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

export interface RefEntry {
  ref: Ref;
  folded: string;
}

/** À garder d'une recherche à l'autre : préparer des milliers de noms à chaque lettre ralentirait la frappe. */
export const refEntries = (refs: readonly Ref[]): RefEntry[] => refs.map((ref) => ({ ref, folded: fold(refText(ref)) }));

/** Éléments dont le nom d'affichage ou le nom logique contient la recherche, dans l'ordre reçu. */
export function searchRefs(entries: readonly RefEntry[], search: string): Ref[] {
  const needle = fold(search.trim());
  return entries.filter((e) => e.folded.includes(needle)).map((e) => e.ref);
}
