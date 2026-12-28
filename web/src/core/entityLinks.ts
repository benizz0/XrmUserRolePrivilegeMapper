/** Deux entités à garder côte à côte dans le graphe, par nom logique. Sans effet sur les accès. */
export interface EntityLink {
  main: string;
  linked: string;
}

/** Ce qu'une enquête change aux liens fournis. */
export interface LinkChanges {
  added: EntityLink[];
  removed: EntityLink[];
}

const PROVIDED: readonly EntityLink[] = Object.entries({
  opportunity: ['opportunityproduct', 'opportunityclose'],
  quote: ['quotedetail', 'quoteclose'],
  salesorder: ['salesorderdetail', 'orderclose'],
  invoice: ['invoicedetail'],
  incident: ['incidentresolution'],
  product: ['pricelevel', 'productpricelevel'],
}).flatMap(([main, linked]) => linked.map((l) => ({ main, linked: l })));

const same = (a: EntityLink) => (b: EntityLink) => a.main === b.main && a.linked === b.linked;
const has = (links: readonly EntityLink[], link: EntityLink) => links.some(same(link));
const without = (links: readonly EntityLink[], link: EntityLink) => links.filter((l) => !same(link)(l));

/** La même dans les deux sens : deux entités ne se lient qu'une fois. */
export const pairKey = ({ main, linked }: EntityLink): string => [main, linked].sort().join('>');

export const isProvided = (link: EntityLink): boolean => has(PROVIDED, link);

export function entityLinks({ added, removed }: LinkChanges): EntityLink[] {
  return [...PROVIDED.filter((l) => !has(removed, l)), ...added.filter((l) => !isProvided(l))];
}

/** Un lien fourni ne s'enregistre pas comme ajouté : il cesse seulement d'être retiré. */
export function addLinks({ added, removed }: LinkChanges, links: readonly EntityLink[]): LinkChanges {
  const own = links.filter((l) => !isProvided(l));
  return { added: [...added.filter((l) => !has(own, l)), ...own], removed: removed.filter((l) => !has(links, l)) };
}

export const addLink = (changes: LinkChanges, link: EntityLink): LinkChanges => addLinks(changes, [link]);

export function removeLink({ added, removed }: LinkChanges, link: EntityLink): LinkChanges {
  if (isProvided(link)) return { added, removed: [...without(removed, link), link] };
  return { added: without(added, link), removed };
}
