import type { Scope } from '../core/access';
import type { GraphEdge, NodeKind } from '../core/graph';
import { Depth, type Action, type Directory, type Verb } from '../core/model';
import { labels, setLanguage } from '../labels';

/** Change la langue des textes à venir, et celle annoncée aux lecteurs d'écran. Ne redessine rien. */
export function showLanguage(lcid: number): void {
  setLanguage(lcid);
  document.documentElement.lang = labels.locale;
  document.title = labels.app.title;
}

export const DEPTHS = [Depth.Basic, Depth.Local, Depth.Deep, Depth.Global] as const;

/** Rampe à une teinte, validée (contraste et daltonisme). La largeur d'arête double l'information. */
export const DEPTH_COLORS: Record<Depth, string> = {
  [Depth.None]: '#c2c2c2',
  [Depth.Basic]: '#84b9f3',
  [Depth.Local]: '#338ced',
  [Depth.Deep]: '#1b64be',
  [Depth.Global]: '#0e3d7e',
};

export const DEPTH_WIDTHS: Record<Depth, number> = {
  [Depth.None]: 1,
  [Depth.Basic]: 1.25,
  [Depth.Local]: 2,
  [Depth.Deep]: 3,
  [Depth.Global]: 4.5,
};

export const KIND_COLORS: Record<NodeKind, string> = {
  user: '#666666',
  team: '#00b894',
  role: '#f47230',
  entity: '#191919',
  privilege: '#b0439e',
};

/** Traits et contours qui ne sont pas une portée. Chacun a son motif : la couleur seule ne suffirait pas. */
export const MARKS = {
  hierarchy: { color: '#666666', width: 1.25, dash: [5, 4] },
  link: { color: '#191919', width: 1.5, dash: [1.5, 3] },
  rightsFrom: { color: '#191919', width: 1.5, dash: [5, 3] },
} as const;
export type Mark = keyof typeof MARKS;

/** Droits à montrer pour une arête. `verbs` vide : toutes les actions. Ce choix ne concerne que les tables. */
const shownRights = (edge: GraphEdge, verbs: readonly Verb[]): [Action, Depth][] =>
  (Object.entries(edge.verbs) as [Action, Depth][]).filter(([a]) => a === 'Hold' || verbs.length === 0 || verbs.includes(a));

/** La plus large des portées à montrer. `None` : l'arête ne donne aucune des actions choisies. */
export function edgeDepth(edge: GraphEdge, verbs: readonly Verb[]): Depth {
  return shownRights(edge, verbs).reduce<Depth>((best, [, d]) => (d > best ? d : best), Depth.None);
}

/** Une ligne par action : le trait ne montre que la portée la plus large. */
export function edgeTooltip(edge: GraphEdge, verbs: readonly Verb[]): string {
  return shownRights(edge, verbs)
    .map(([action, depth]) => labels.common.pair(labels.actions[action], labels.depths[depth]))
    .join('\n');
}

/** Une ligne par arête exportée : « Lire, Ajouter (Division) · Créer (Utilisateur) ». */
export function edgeText(edge: GraphEdge, verbs: readonly Verb[]): string {
  if (edge.verbs.Hold) return labels.depths[edge.verbs.Hold];
  const rights = shownRights(edge, verbs);
  return [...DEPTHS]
    .reverse()
    .map((depth) => [depth, rights.filter(([, d]) => d === depth).map(([a]) => labels.actions[a])] as const)
    .filter(([, names]) => names.length > 0)
    .map(([depth, names]) => `${names.join(', ')} (${labels.depths[depth]})`)
    .join(' · ');
}

export function describeScope(scope: Scope, directory: Directory, holder: string): string {
  const text = labels.details.scopes;
  switch (scope.kind) {
    case 'organization':
      return text.organization;
    case 'businessUnit':
      return text.businessUnit(directory.businessUnits.find((b) => b.id === scope.id)?.name ?? null, scope.children);
    case 'own':
      return text.own(holder);
    case 'team':
      return text.team(directory.teams.find((t) => t.id === scope.id)?.name ?? null);
  }
}
