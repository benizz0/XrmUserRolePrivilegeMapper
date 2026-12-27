import { LabelError, labels } from '../labels';
import type { EntityLink, LinkChanges } from './entityLinks';
import type { Translations } from './environmentLanguage';
import type { Directory, Guid, Verb } from './model';
import { VERBS } from './model';

export const SURVEY_SCHEMA = 'user-role-privilege-mapper/survey';
/**
 * 2 : ajout des privilèges sans table. Une enquête v1 se lit telle quelle, sans aucun choisi.
 * 3, pas encore publiée : un seul mode par onglet, un ordre d'affichage, les emplacements du sitemap avec leurs titres dans
 * toutes les langues, les liens entre entités, le GUID de l'organisation d'origine et l'option qui masque les équipes.
 * Avant, chaque onglet avait deux listes, `allow` et `deny` : voir `fromLists`.
 */
export const SURVEY_VERSION = 3;

/**
 * `key` sert à retrouver l'élément dans un autre environnement, où les identifiants diffèrent :
 * login pour un utilisateur, nom pour une équipe, une division, un rôle ou un privilège, nom logique pour une entité.
 */
export interface Ref {
  id: string;
  key: string;
  label: string;
}

export type FilterMode = 'include' | 'exclude';
export type FilterOrder = 'auto' | 'manual';

/** Sans élément choisi, tout est admis dans les deux modes, sauf pour `privileges` où rien ne l'est. */
export interface Filter {
  mode: FilterMode;
  /** `manual` : le graphe suit l'ordre de `refs`. `auto` : il limite les croisements de traits. */
  order: FilterOrder;
  refs: Ref[];
}

/** Titre d'une zone ou d'un groupe. Toutes ses langues sont gardées : le choix se fait à l'affichage. */
export interface SiteMapTitle {
  names: Translations;
  /** Ce qui l'identifie quand rien n'est traduit ; vide pour un élément anonyme. */
  id: string;
}

/** Emplacement d'une entité dans la navigation d'une app. */
export interface SiteMapPlace {
  /** Nom logique : l'emplacement reste valable dans un autre environnement. */
  entity: string;
  area: SiteMapTitle;
  group: SiteMapTitle;
}

export const DIMENSIONS = ['entities', 'privileges', 'users', 'teams', 'businessUnits', 'roles'] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export interface SurveyOptions {
  verbs: Verb[];
  includeChildBusinessUnits: boolean;
  includeDisabledUsers: boolean;
  includeApplicationUsers: boolean;
  hierarchy: boolean;
  /** Ni équipes ni rôles reçus d'elles dans le graphe. Une équipe choisie désigne toujours ses membres. */
  hideTeams: boolean;
}

/** Environnement d'une enquête. Une chaîne vide : inconnu. */
export interface EnvironmentOrigin {
  /** Nom affiché. */
  environment: string;
  url: string;
  organizationId: Guid;
}

export interface Survey {
  schema: typeof SURVEY_SCHEMA;
  version: number;
  id: Guid;
  name: string;
  description: string;
  createdOn: string;
  modifiedOn: string;
  /**
   * Environnement où l'enquête a été créée, et app, sitemap ou solution d'où viennent les propositions.
   * `siteMap` suit l'ordre de la navigation, chaque entité à son premier emplacement.
   */
  origin: EnvironmentOrigin & { source: string | null; siteMap: SiteMapPlace[] };
  filters: Record<Dimension, Filter>;
  links: LinkChanges;
  options: SurveyOptions;
}

export function newGuid(): Guid {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // randomUUID n'existe pas hors HTTPS, cas courant on-premises.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const include = (refs: Ref[] = []): Filter => ({ mode: 'include', order: 'auto', refs });

function emptyFilters(): Record<Dimension, Filter> {
  return {
    entities: include(),
    privileges: include(),
    users: include(),
    teams: include(),
    businessUnits: include(),
    roles: include(),
  };
}

export function createSurvey(name: string, environment: string, url: string, source: string | null = null): Survey {
  const now = new Date().toISOString();
  return {
    schema: SURVEY_SCHEMA,
    version: SURVEY_VERSION,
    id: newGuid(),
    name,
    description: '',
    createdOn: now,
    modifiedOn: now,
    origin: { environment, url, organizationId: '', source, siteMap: [] },
    filters: emptyFilters(),
    links: { added: [], removed: [] },
    options: {
      verbs: ['Create', 'Read', 'Write', 'Delete'],
      includeChildBusinessUnits: true,
      includeDisabledUsers: false,
      includeApplicationUsers: false,
      hierarchy: true,
      hideTeams: false,
    },
  };
}

/**
 * Le GUID d'organisation fait foi : une même organisation peut avoir plusieurs URL. Une enquête à qui le GUID ou l'URL
 * manque est d'ailleurs.
 */
export function isFromEnvironment(origin: Pick<EnvironmentOrigin, 'url' | 'organizationId'>, organizationId: Guid): boolean {
  return (
    origin.url !== '' &&
    origin.organizationId !== '' &&
    origin.organizationId.toLowerCase() === organizationId.toLowerCase()
  );
}

/** Nouvelle enquête rattachée à un environnement. L'originale reste telle quelle. */
export function copySurvey(survey: Survey, target: EnvironmentOrigin): Survey {
  const now = new Date().toISOString();
  return { ...survey, id: newGuid(), createdOn: now, modifiedOn: now, origin: { ...survey.origin, ...target } };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const flag = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const FIRST_VERSION_WITH_MODE = 3;
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function parseRefs(value: unknown): Ref[] {
  if (!Array.isArray(value)) return [];
  const refs = new Map<string, Ref>();
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) continue;
    const id = item.id.toLowerCase();
    const key = text(item.key, id);
    refs.set(id, { id, key, label: text(item.label, key) });
  }
  return [...refs.values()];
}

function parsePlaces(value: unknown): SiteMapPlace[] {
  if (!Array.isArray(value)) return [];
  const places = value.filter(isRecord).flatMap((p) => {
    const entity = text(p.entity).toLowerCase();
    return entity && isRecord(p.area) && isRecord(p.group)
      ? [{ entity, area: parseTitle(p.area), group: parseTitle(p.group) }]
      : [];
  });
  return addPlaces([], places);
}

function parseTitle(value: Record<string, unknown>): SiteMapTitle {
  const names = Object.entries(isRecord(value.names) ? value.names : {}).filter(
    (entry): entry is [string, string] => /^\d+$/.test(entry[0]) && typeof entry[1] === 'string' && entry[1] !== '',
  );
  return { names: Object.fromEntries(names), id: text(value.id) };
}

/** Une entité garde son premier emplacement. */
export function addPlaces(places: readonly SiteMapPlace[], more: readonly SiteMapPlace[]): SiteMapPlace[] {
  const known = new Map<string, SiteMapPlace>();
  for (const place of [...places, ...more]) if (!known.has(place.entity)) known.set(place.entity, place);
  return [...known.values()];
}

function parseLinks(value: unknown): EntityLink[] {
  if (!Array.isArray(value)) return [];
  const links = new Map<string, EntityLink>();
  for (const item of value.filter(isRecord)) {
    const link = { main: text(item.main).toLowerCase(), linked: text(item.linked).toLowerCase() };
    if (link.main && link.linked && link.main !== link.linked) links.set(`${link.main}>${link.linked}`, link);
  }
  return [...links.values()];
}

export interface FilterItem {
  dimension: Dimension;
  ref: Ref;
}

/** Enquête d'avant la version 3. Les inclusions l'emportent ; ce qui était exclu en plus n'a plus de place. */
function fromLists(allow: Ref[], deny: Ref[]): { filter: Filter; dropped: Ref[] } {
  const denied = new Set(deny.map((r) => r.id));
  const kept = allow.filter((r) => !denied.has(r.id));
  return {
    // Sans inclusion restante, le mode inclure voudrait dire « tout » et montrerait ce qui était exclu.
    filter: kept.length === 0 && deny.length > 0 ? { ...include(deny), mode: 'exclude' } : include(kept),
    dropped: allow.length > 0 ? deny : [],
  };
}

export interface ReadSurvey {
  survey: Survey;
  /** Exclusions d'une ancienne enquête qui mélangeait les deux listes dans un même onglet. */
  dropped: FilterItem[];
}

export const parseSurvey = (json: string): Survey => readSurvey(json).survey;

/** Lit une enquête venant d'un fichier : rien n'est supposé valide. */
export function readSurvey(json: string): ReadSurvey {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new LabelError(() => labels.errors.notJson);
  }
  if (!isRecord(raw) || raw.schema !== SURVEY_SCHEMA) throw new LabelError(() => labels.errors.notSurvey);
  if (typeof raw.version !== 'number' || raw.version > SURVEY_VERSION) {
    throw new LabelError(() => labels.errors.newerSurvey);
  }
  const origin = isRecord(raw.origin) ? raw.origin : {};
  const filters = isRecord(raw.filters) ? raw.filters : {};
  const options = isRecord(raw.options) ? raw.options : {};
  const links = isRecord(raw.links) ? raw.links : {};
  const base = createSurvey(text(raw.name, labels.app.importedSurvey), text(origin.environment), text(origin.url));
  const verbs = Array.isArray(options.verbs) ? VERBS.filter((v) => (options.verbs as unknown[]).includes(v)) : [];
  const parsed = emptyFilters();
  const dropped: FilterItem[] = [];
  for (const dimension of DIMENSIONS) {
    const filter = filters[dimension];
    if (!isRecord(filter)) continue;
    if (raw.version < FIRST_VERSION_WITH_MODE) {
      const old = fromLists(parseRefs(filter.allow), parseRefs(filter.deny));
      parsed[dimension] = old.filter;
      dropped.push(...old.dropped.map((ref) => ({ dimension, ref })));
    } else {
      parsed[dimension] = {
        mode: filter.mode === 'exclude' ? 'exclude' : 'include',
        order: filter.order === 'manual' ? 'manual' : 'auto',
        refs: parseRefs(filter.refs),
      };
    }
  }
  // Rien n'y est retenu sans choix : exclure n'aurait pas de sens.
  if (parsed.privileges.mode === 'exclude') parsed.privileges = include();
  const survey: Survey = {
    ...base,
    id: typeof raw.id === 'string' && GUID.test(raw.id) ? raw.id.toLowerCase() : base.id,
    description: text(raw.description),
    createdOn: text(raw.createdOn, base.createdOn),
    modifiedOn: text(raw.modifiedOn, base.modifiedOn),
    origin: {
      ...base.origin,
      organizationId:
        typeof origin.organizationId === 'string' && GUID.test(origin.organizationId)
          ? origin.organizationId.toLowerCase()
          : '',
      source: typeof origin.source === 'string' ? origin.source : null,
      siteMap: parsePlaces(origin.siteMap),
    },
    filters: parsed,
    links: { added: parseLinks(links.added), removed: parseLinks(links.removed) },
    options: {
      verbs: verbs.length > 0 ? verbs : base.options.verbs,
      includeChildBusinessUnits: flag(options.includeChildBusinessUnits, base.options.includeChildBusinessUnits),
      includeDisabledUsers: flag(options.includeDisabledUsers, base.options.includeDisabledUsers),
      includeApplicationUsers: flag(options.includeApplicationUsers, base.options.includeApplicationUsers),
      hierarchy: flag(options.hierarchy, base.options.hierarchy),
      hideTeams: flag(options.hideTeams, base.options.hideTeams),
    },
  };
  return { survey, dropped };
}

export function serializeSurvey(survey: Survey): string {
  return JSON.stringify(survey, null, 2);
}

export type Catalog = Record<Dimension, Ref[]>;

/** Éléments sélectionnables de l'environnement connecté. */
export function buildCatalog(directory: Directory): Catalog {
  const byLabel = (a: Ref, b: Ref) => a.label.localeCompare(b.label);
  const units = new Map(directory.businessUnits.map((b) => [b.id, b.name]));
  const roots = new Map<Guid, Ref>();
  for (const role of directory.roles) {
    if (role.id === role.rootId || !roots.has(role.rootId)) {
      roots.set(role.rootId, { id: role.rootId, key: role.name, label: role.name });
    }
  }
  return {
    entities: directory.entities
      .filter((e) => e.privileges.length > 0)
      .map((e) => ({ id: e.logicalName, key: e.logicalName, label: e.displayName }))
      .sort(byLabel),
    privileges: directory.privileges.map((p) => ({ id: p.id, key: p.name, label: p.label })).sort(byLabel),
    users: directory.users.map((u) => ({ id: u.id, key: u.login || u.name, label: u.name })).sort(byLabel),
    teams: directory.teams
      .map((t) => ({ id: t.id, key: t.name, label: `${t.name} (${units.get(t.businessUnitId) ?? '?'})` }))
      .sort(byLabel),
    businessUnits: directory.businessUnits.map((b) => ({ id: b.id, key: b.name, label: b.name })).sort(byLabel),
    roles: [...roots.values()].sort(byLabel),
  };
}

export interface ResolvedSurvey {
  survey: Survey;
  /** Éléments introuvables dans l'environnement connecté. */
  missing: FilterItem[];
}

const sameRef = (a: Ref, b: Ref | undefined): boolean => a.id === b?.id && a.key === b.key && a.label === b.label;

/**
 * Rattache une enquête à l'environnement connecté : par identifiant, sinon par clé si elle est unique. Si rien ne change, rend
 * la même enquête : le graphe affiché n'est pas relu pour rien.
 */
export function resolveSurvey(survey: Survey, catalog: Catalog): ResolvedSurvey {
  const missing: ResolvedSurvey['missing'] = [];
  let changed = false;
  const filters = emptyFilters();
  for (const dimension of DIMENSIONS) {
    const byId = new Map(catalog[dimension].map((r) => [r.id, r]));
    const byKey = new Map<string, Ref | null>();
    for (const ref of catalog[dimension]) {
      const key = ref.key.toLowerCase();
      byKey.set(key, byKey.has(key) ? null : ref);
    }
    const { refs, ...rest } = survey.filters[dimension];
    const present: Ref[] = [];
    for (const ref of refs) {
      const found = byId.get(ref.id) ?? byKey.get(ref.key.toLowerCase());
      if (found) present.push(found);
      else missing.push({ dimension, ref });
    }
    filters[dimension] = { ...rest, refs: present };
    changed ||= present.length !== refs.length || !present.every((ref, i) => sameRef(ref, refs[i]));
  }
  return { survey: changed ? { ...survey, filters } : survey, missing };
}
