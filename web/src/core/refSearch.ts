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

export interface NamedEntry<T> {
  item: T;
  name: string;
  kind: string;
}

/** À garder d'une recherche à l'autre, comme `refEntries`. */
export const namedEntries = <T>(items: readonly T[], nameOf: (item: T) => string, kindOf: (item: T) => string): NamedEntry<T>[] =>
  items.map((item) => ({ item, name: fold(nameOf(item)), kind: fold(kindOf(item)) }));

/**
 * D'abord les noms dont un mot commence par la recherche, puis ceux qui la contiennent, puis les éléments de cette nature :
 * « rôle » montre tous les rôles. L'ordre reçu départage. Une recherche vide rend tout.
 */
export function searchNamed<T>(entries: readonly NamedEntry<T>[], search: string): T[] {
  const needle = fold(search.trim());
  const tests: ((entry: NamedEntry<T>) => boolean)[] = [
    (e) => ` ${e.name}`.includes(` ${needle}`),
    (e) => e.name.includes(needle),
    (e) => e.kind.startsWith(needle),
  ];
  const ranked = tests.map((): T[] => []);
  for (const entry of entries) ranked[tests.findIndex((test) => test(entry))]?.push(entry.item);
  return ranked.flat();
}
