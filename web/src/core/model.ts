import type { EnvironmentLanguages, Translations } from './environmentLanguage';

export type Guid = string;

export const VERBS = ['Create', 'Read', 'Write', 'Delete', 'Append', 'AppendTo', 'Assign', 'Share'] as const;
export type Verb = (typeof VERBS)[number];
/** Un privilège sans table n'a pas d'action : on le détient ou non. */
export type Action = Verb | 'Hold';

/** Valeurs de `privilegedepthmask`. L'ordre numérique est aussi l'ordre de portée. */
export const Depth = { None: 0, Basic: 1, Local: 2, Deep: 4, Global: 8 } as const;
export type Depth = (typeof Depth)[keyof typeof Depth];

export interface BusinessUnit {
  id: Guid;
  name: string;
  parentId: Guid | null;
}

/** Valeurs de `systemuser.accessmode`. */
export const AccessMode = {
  ReadWrite: 0,
  Administrative: 1,
  Read: 2,
  Support: 3,
  NonInteractive: 4,
  DelegatedAdmin: 5,
} as const;

export interface User {
  id: Guid;
  name: string;
  login: string;
  businessUnitId: Guid;
  managerId: Guid | null;
  positionId: Guid | null;
  disabled: boolean;
  application: boolean;
  accessMode: number;
}

export const TeamType = { Owner: 0, Access: 1, EntraSecurity: 2, EntraOffice: 3 } as const;

export interface Team {
  id: Guid;
  name: string;
  businessUnitId: Guid;
  type: number;
}

/** Valeur de `role.isinherited` pour laquelle les membres d'une équipe reçoivent aussi le niveau Utilisateur en propre. */
export const MEMBER_INHERITS = 1;

export interface Role {
  id: Guid;
  name: string;
  businessUnitId: Guid;
  /** Rôle racine : un rôle est recopié dans chaque division, toutes les copies partagent cette racine. */
  rootId: Guid;
  /**
   * true : les membres d'une équipe reçoivent le niveau Utilisateur en propre.
   * false : le niveau Utilisateur ne vaut que pour les enregistrements de l'équipe.
   */
  memberInheritance: boolean;
}

export interface Position {
  id: Guid;
  name: string;
  parentId: Guid | null;
}

/** Ce qu'un rôle peut ouvrir : une table, ou un privilège sans table. */
export interface Securable {
  /** true : pas de propriétaire, donc accès à tout ou à rien. */
  organizationOwned: boolean;
  privileges: readonly { id: Guid; verb: Action }[];
  /** Table de lignes : `privileges` sont ceux de cette table principale. Voir `core/lineTables.ts`. */
  main?: EntityInfo;
}

export interface EntityPrivilege {
  id: Guid;
  verb: Verb;
}

export interface EntityInfo extends Securable {
  logicalName: string;
  /** Dans la langue de la personne connectée, ou dans celle choisie : voir `core/environmentLanguage.ts`. */
  displayName: string;
  /** Toutes les traductions du nom ; vide pour une table sans nom. */
  names: Translations;
  metadataId: Guid;
  entitySetName: string;
  objectTypeCode: number;
  organizationOwned: boolean;
  custom: boolean;
  /** Table des instances d'un flux de processus d'entreprise. */
  processFlow: boolean;
  privileges: EntityPrivilege[];
}

/** Privilège qui ne porte sur aucune table, comme « Exporter vers Excel ». */
export interface TaskPrivilege extends Securable {
  id: Guid;
  /** Nom technique, identique d'un environnement à l'autre. */
  name: string;
  /** Dans la langue de l'interface, qui peut changer : une copie est à refaire. */
  readonly label: string;
  /** Conservé par un compte limité à la lecture. */
  readOnly: boolean;
  privileges: readonly { id: Guid; verb: 'Hold' }[];
}

export interface HierarchySettings {
  mode: 'off' | 'manager' | 'position';
  maxDepth: number;
  /** Mode manager : la division du manager doit être celle du subordonné ou l'une de ses parentes. */
  requireParentBusinessUnit: boolean;
  includeDisabledReports: boolean;
}

export interface Organization {
  /** `organizationid` : reconnaît l'environnement même quand on y accède par une autre URL. */
  id: Guid;
  name: string;
  hierarchy: HierarchySettings;
  /** « Propriété des enregistrements entre divisions » : un utilisateur peut posséder hors de sa division. */
  matrixOwnership: boolean;
}

/** Ce qui peut manquer à l'annuaire sans l'empêcher de se charger. */
export type OptionalPart = 'inheritance' | 'positions' | 'privileges' | 'languages';

export interface DirectoryWarning {
  part: OptionalPart;
  /** Fonction : la langue peut changer pendant qu'il est affiché. */
  text(): string;
}

/** Annuaire de sécurité, lu à la connexion puis à chaque actualisation. */
export interface Directory {
  organization: Organization;
  businessUnits: BusinessUnit[];
  users: User[];
  teams: Team[];
  roles: Role[];
  positions: Position[];
  languages: EnvironmentLanguages;
  entities: EntityInfo[];
  privileges: TaskPrivilege[];
  warnings: DirectoryWarning[];
  /** Début de la dernière lecture : ce qui a changé pendant qu'elle durait a pu lui échapper. */
  readAt: {
    /** Tables et langues. Actualiser le graphe ne les relit pas. */
    tables: Date;
    /** Tout le reste. */
    access: Date;
  };
}

export interface Pair {
  from: Guid;
  to: Guid;
}

/** Affectations et privilèges nécessaires à une enquête. */
export interface Assignments {
  userRoles: Pair[];
  teamRoles: Pair[];
  memberships: Pair[];
  /** rôle racine -> privilège -> profondeur */
  rolePrivileges: Map<Guid, Map<Guid, Depth>>;
}
