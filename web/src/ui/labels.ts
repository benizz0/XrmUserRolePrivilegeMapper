import type { ModeLimit, Scope } from '../core/access';
import type { NodeKind } from '../core/graph';
import { Depth, type Directory, type Verb } from '../core/model';
import type { Dimension } from '../core/survey';

export const VERB_LABELS: Record<Verb, string> = {
  Create: 'Créer',
  Read: 'Lire',
  Write: 'Écrire',
  Delete: 'Supprimer',
  Append: 'Ajouter',
  AppendTo: 'Ajouter à',
  Assign: 'Attribuer',
  Share: 'Partager',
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

export const KIND_LABELS: Record<NodeKind, string> = {
  user: 'Utilisateurs',
  team: 'Équipes',
  role: 'Rôles',
  entity: 'Entités',
};
export const KIND_COLORS: Record<NodeKind, string> = {
  user: '#666666',
  team: '#00b894',
  role: '#f47230',
  entity: '#191919',
};

export const DIMENSION_LABELS: Record<Dimension, string> = {
  entities: 'Entités',
  users: 'Utilisateurs',
  teams: 'Équipes',
  businessUnits: 'Divisions',
  roles: 'Rôles',
};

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
