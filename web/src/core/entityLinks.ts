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

export const isProvided = (link: EntityLink): boolean => has(PROVIDED, link);

export function entityLinks({ added, removed }: LinkChanges): EntityLink[] {
  return [...PROVIDED.filter((l) => !has(removed, l)), ...added.filter((l) => !isProvided(l))];
}

export function addLink({ added, removed }: LinkChanges, link: EntityLink): LinkChanges {
  if (isProvided(link)) return { added, removed: without(removed, link) };
  return { added: [...without(added, link), link], removed };
}

export function removeLink({ added, removed }: LinkChanges, link: EntityLink): LinkChanges {
  if (isProvided(link)) return { added, removed: [...without(removed, link), link] };
  return { added: without(added, link), removed };
}
