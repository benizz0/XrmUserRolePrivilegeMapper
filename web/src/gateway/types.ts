import type { EntityInfo, Guid } from '../core/model';
import type { Relationship } from '../core/parentalRelations';

export type Cell = string | number | boolean | null;
/**
 * Ligne normalisée, identique quel que soit l'hôte : nom logique -> valeur brute.
 * Une recherche (lookup) est réduite à son identifiant, les GUID sont en minuscules.
 */
export type Row = Record<string, Cell>;

export interface HostContext {
  connected: boolean;
  /** Nom affiché de l'environnement. */
  environment: string;
  url: string;
  version: string;
  userId: Guid | null;
}

/** Valeurs de `componenttype` utiles ici. */
export const ComponentType = {
  Entity: 1,
  Attribute: 2,
  Role: 20,
  View: 26,
  Process: 29,
  Chart: 59,
  Form: 60,
  SiteMap: 62,
} as const;

export interface ComponentRef {
  id: Guid;
  type: number;
}

export interface RequiredComponent {
  source: ComponentRef;
  required: ComponentRef;
  /** Pour une colonne : `MetadataId` de sa table. */
  requiredParentId: Guid | null;
}

export interface LookupTarget {
  entity: string;
  attribute: string;
  target: string;
}

export type Progress = (done: number, total: number) => void;

/**
 * Seul point de contact avec Dataverse. Deux implémentations :
 * Web API dans une solution, `IOrganizationService` (via WebView2) dans XrmToolBox.
 * Tout le reste de l'application ignore où elle tourne.
 */
export interface DataverseGateway {
  getContext(): Promise<HostContext>;
  /** L'hôte seul gère la connexion. Absent quand elle ne peut pas changer. */
  onConnectionChanged?(listener: () => void): () => void;
  /** Exécute un FetchXML et suit la pagination jusqu'au bout. */
  fetchAll(fetchXml: string): Promise<Row[]>;
  getEntities(): Promise<EntityInfo[]>;
  /** Langues activées dans l'environnement, en LCID. */
  getLanguages(): Promise<number[]>;
  /** Colonnes de recherche des tables données, avec leurs cibles. */
  getLookups(entities: string[]): Promise<LookupTarget[]>;
  /** Relations un-à-plusieurs portées par les tables données, avec leur comportement en cascade. */
  getRelationships(entities: string[]): Promise<Relationship[]>;
  /** Message `RetrieveRequiredComponents`, pour chaque composant donné. */
  getRequiredComponents(components: ComponentRef[], progress?: Progress): Promise<RequiredComponent[]>;
}

export interface SurveySummary {
  id: Guid;
  name: string;
  environment: string;
  /** Vide, comme `organizationId`, quand l'enquête ne le porte pas. */
  url: string;
  organizationId: string;
  modifiedOn: string;
}

export interface SurveyStore {
  /** Où les enquêtes sont conservées, pour l'afficher à l'utilisateur. */
  readonly location: string;
  list(): Promise<SurveySummary[]>;
  load(id: Guid): Promise<string>;
  save(id: Guid, json: string): Promise<void>;
  remove(id: Guid): Promise<void>;
}

export interface FileExchange {
  /** L'extension du nom donne le type de fichier. Résout à false si l'utilisateur annule. */
  exportFile(fileName: string, content: string | Blob): Promise<boolean>;
  /** Résout à null si l'utilisateur annule. */
  importJson(): Promise<string | null>;
}

/** Langue de l'interface. Un LCID, comme dans Dynamics et Windows. */
export interface LanguageStore {
  /** Choix de la personne, sinon langue que l'hôte lui connaît. null : l'hôte n'en sait rien. */
  readonly initial: number | null;
  save(lcid: number): Promise<void>;
}

export interface Host {
  kind: 'solution' | 'xrmtoolbox' | 'demo';
  gateway: DataverseGateway;
  surveys: SurveyStore;
  files: FileExchange;
  language: LanguageStore;
  /** Permet à l'hôte de prévenir avant une fermeture qui perdrait l'enquête en cours. */
  setUnsaved(unsaved: boolean): void;
}
