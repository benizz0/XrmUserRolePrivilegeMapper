import type { Guid } from '../core/model';
import { fetchXml, isEqual, where } from '../gateway/fetchXml';
import type { DataverseGateway } from '../gateway/types';
import { errorText, LabelError, labels } from '../labels';

/** Vues Dynamics des utilisateurs et des équipes. Elles aident à choisir ; l'enquête n'en garde rien. */
const TABLES = {
  users: { name: 'systemuser', key: 'systemuserid', typeCode: 8 },
  teams: { name: 'team', key: 'teamid', typeCode: 9 },
} as const;
export type ViewDimension = keyof typeof TABLES;

export const hasViews = (dimension: string): dimension is ViewDimension => dimension in TABLES;

export const VIEW_KINDS = ['system', 'personal'] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];

const SOURCES = {
  system: { table: 'savedquery', key: 'savedqueryid' },
  personal: { table: 'userquery', key: 'userqueryid' },
} satisfies Record<ViewKind, { table: string; key: string }>;

export interface View {
  id: Guid;
  name: string;
  fetchXml: string;
}

export interface Views extends Record<ViewKind, View[]> {
  /** Fonctions : la langue peut changer pendant qu'ils sont affichés. */
  warnings: (() => string)[];
}

/** Vues affichées dans une liste. Les autres types (recherche rapide, vue associée…) attendent un contexte. */
const MAIN_VIEW = 0;

/**
 * Ne rejette pas : des vues système illisibles n'empêchent pas de se servir des vues personnelles, et inversement. À leur
 * place, celles de `known`, déjà affichées.
 */
export async function listViews(gateway: DataverseGateway, dimension: ViewDimension, known?: Views | null): Promise<Views> {
  const warnings: Views['warnings'] = [];
  const read = async (kind: ViewKind): Promise<View[]> => {
    const { table, key } = SOURCES[kind];
    const active = where(
      isEqual('returnedtypecode', TABLES[dimension].typeCode),
      isEqual('querytype', MAIN_VIEW),
      isEqual('statecode', 0),
    );
    const query = fetchXml(table, { attributes: [key, 'name', 'fetchxml'], body: active, order: key });
    const rows = await gateway.fetchAll(query).catch((error: unknown) => {
      warnings.push(() => labels.warnings.views[kind](errorText(error)));
      return null;
    });
    if (!rows) return known?.[kind] ?? [];
    return rows
      .map((r) => ({ id: String(r[key]), name: String(r.name ?? ''), fetchXml: String(r.fetchxml ?? '') }))
      // Sans requête, la vue est calculée par Dynamics (`queryapi`), comme « Utilisateurs sans rôles de sécurité attribués ».
      .filter((v) => v.fetchXml)
      .sort((a, b) => a.name.localeCompare(b.name));
  };
  const [system, personal] = await Promise.all([read('system'), read('personal')]);
  return { system, personal, warnings };
}

/**
 * Requête qui rend les mêmes lignes que la vue, réduites à leur identifiant. Seuls ses filtres et ses jointures sont
 * repris : `fetchAll` pose sa propre pagination, que `top`, `count` ou `page` rendraient invalide, et `distinct` ferait
 * perdre la clé dont dépend le tri.
 */
export function viewQuery(dimension: ViewDimension, viewFetchXml: string): string {
  const { name, key } = TABLES[dimension];
  const document = new DOMParser().parseFromString(viewFetchXml, 'text/xml');
  const entity = document.querySelector('fetch > entity');
  if (!entity || entity.getAttribute('name') !== name || document.querySelector('parsererror')) {
    throw new LabelError(() => labels.errors.view);
  }
  // Colonnes et tris d'une table jointe : inutiles ici, et un tri passerait avant celui de l'identifiant.
  for (const unused of entity.querySelectorAll('attribute, all-attributes, order')) unused.remove();
  const serializer = new XMLSerializer();
  const body = Array.from(entity.children)
    .filter((c) => c.tagName === 'filter' || c.tagName === 'link-entity')
    .map((c) => serializer.serializeToString(c))
    .join('');
  return fetchXml(name, { attributes: [key], body, order: key });
}

/** Identifiants rendus par la vue pour la personne connectée. Une jointure répète des lignes : l'ensemble les réunit. */
export async function runView(gateway: DataverseGateway, dimension: ViewDimension, view: View): Promise<Set<Guid>> {
  const rows = await gateway.fetchAll(viewQuery(dimension, view.fetchXml));
  return new Set(rows.map((r) => String(r[TABLES[dimension].key])));
}
