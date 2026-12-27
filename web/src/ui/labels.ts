import type { ModeLimit, Scope } from '../core/access';
import type { GraphEdge, NodeKind } from '../core/graph';
import { Depth, type Action, type Directory, type Verb } from '../core/model';
import type { Dimension } from '../core/survey';

export const ACTION_LABELS: Record<Action, string> = {
  Create: 'Créer',
  Read: 'Lire',
  Write: 'Écrire',
  Delete: 'Supprimer',
  Append: 'Ajouter',
  AppendTo: 'Ajouter à',
  Assign: 'Attribuer',
  Share: 'Partager',
  Hold: 'Détenu',
};

/** Effet du mode d'accès, tel qu'annoncé dans la fiche d'un utilisateur. */
export const MODE_NOTES: Record<ModeLimit, string | null> = {
  none: null,
  readOnly: "Lecture seule. Dataverse retire toute autre action, même si un rôle la donne.",
  noBusinessData:
    'Administratif. Dataverse lui retire les données métier, sans publier la liste des tables : les accès affichés sont sans doute trop larges.',
};

export const DEPTH_LABELS: Record<Depth, string> = {
  [Depth.None]: 'Aucun accès',
  [Depth.Basic]: 'Utilisateur',
  [Depth.Local]: 'Division',
  [Depth.Deep]: 'Division et enfants',
  [Depth.Global]: 'Organisation',
};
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

export const KIND_LABELS: Record<NodeKind, string> = {
  user: 'Utilisateurs',
  team: 'Équipes',
  role: 'Rôles',
  entity: 'Entités',
  privilege: 'Privilèges divers',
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
  hierarchy: { label: 'Hiérarchie', color: '#666666', width: 1.25, dash: [5, 4] },
  link: { label: 'Entités liées', color: '#191919', width: 1.5, dash: [1.5, 3] },
  rightsFrom: { label: 'Droits de la table principale', color: '#191919', width: 1.5, dash: [5, 3] },
} as const;
export type Mark = keyof typeof MARKS;

export const DIMENSION_LABELS: Record<Dimension, string> = {
  entities: 'Entités',
  privileges: 'Privilèges divers',
  users: 'Utilisateurs',
  teams: 'Équipes',
  businessUnits: 'Divisions',
  roles: 'Rôles',
};

/** Profondeur à montrer pour une arête. Le choix d'une action ne concerne que les tables. */
export function edgeDepth(edge: GraphEdge, verb: Verb | null): Depth {
  if (verb && !edge.verbs.Hold) return edge.verbs[verb] ?? Depth.None;
  return Object.values(edge.verbs).reduce<Depth>((best, d) => (d > best ? d : best), Depth.None);
}

/** Une ligne par arête exportée : « Lire, Ajouter (Division) · Créer (Utilisateur) ». */
export function edgeText(edge: GraphEdge, verb: Verb | null): string {
  if (edge.verbs.Hold) return DEPTH_LABELS[edge.verbs.Hold];
  const actions = (Object.entries(edge.verbs) as [Verb, Depth][]).filter(([v]) => !verb || v === verb);
  return [...DEPTHS]
    .reverse()
    .map((depth) => [depth, actions.filter(([, d]) => d === depth).map(([v]) => ACTION_LABELS[v])] as const)
    .filter(([, names]) => names.length > 0)
    .map(([depth, names]) => `${names.join(', ')} (${DEPTH_LABELS[depth]})`)
    .join(' · ');
}

export function describeScope(scope: Scope, directory: Directory, holder: string): string {
  const unit = (id: string) => directory.businessUnits.find((b) => b.id === id)?.name ?? 'division inconnue';
  switch (scope.kind) {
    case 'organization':
      return "tous les enregistrements de l'organisation";
    case 'businessUnit':
      return `les enregistrements de la division ${unit(scope.id)}${scope.children ? ' et de ses divisions enfants' : ''}`;
    case 'own':
      return `les enregistrements de ${holder}`;
    case 'team':
      return `les enregistrements de l'équipe ${directory.teams.find((t) => t.id === scope.id)?.name ?? 'inconnue'}`;
  }
}

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
