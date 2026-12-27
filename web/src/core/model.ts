export type Guid = string;

export const VERBS = ['Create', 'Read', 'Write', 'Delete', 'Append', 'AppendTo', 'Assign', 'Share'] as const;
export type Verb = (typeof VERBS)[number];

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

export interface EntityPrivilege {
  id: Guid;
  verb: Verb;
}

export interface EntityInfo {
  logicalName: string;
  displayName: string;
  metadataId: Guid;
  entitySetName: string;
  objectTypeCode: number;
  organizationOwned: boolean;
  custom: boolean;
  privileges: EntityPrivilege[];
}

export interface HierarchySettings {
  mode: 'off' | 'manager' | 'position';
  maxDepth: number;
  /** Mode manager : la division du manager doit être celle du subordonné ou l'une de ses parentes. */
  requireParentBusinessUnit: boolean;
  includeDisabledReports: boolean;
}

export interface Organization {
  name: string;
  hierarchy: HierarchySettings;
  /** « Propriété des enregistrements entre divisions » : un utilisateur peut posséder hors de sa division. */
  matrixOwnership: boolean;
}

/** Annuaire de sécurité, chargé une fois par connexion. */
export interface Directory {
  organization: Organization;
  businessUnits: BusinessUnit[];
  users: User[];
  teams: Team[];
  roles: Role[];
  positions: Position[];
  entities: EntityInfo[];
  warnings: string[];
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
