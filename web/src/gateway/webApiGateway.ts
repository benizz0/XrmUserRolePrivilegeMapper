import { VERBS, type EntityInfo, type Verb } from '../core/model';
import type { Relationship } from '../core/parentalRelations';
import { escapeXml } from '../core/xml';
import { LabelError, labels } from '../labels';
import { mapLimit } from './fetchXml';
import type {
  Cell,
  ComponentRef,
  DataverseGateway,
  HostContext,
  LookupTarget,
  Progress,
  RequiredComponent,
  Row,
} from './types';

/** Partie de l'API client Xrm utilisée ici. */
export interface XrmGlobalContext {
  getClientUrl(): string;
  getVersion?(): string;
  organizationSettings?: { uniqueName?: string };
  userSettings?: { userId?: string; languageId?: number };
  // 8.2 n'a ni organizationSettings ni userSettings : les mêmes valeurs y viennent de méthodes, remplacées en 9.0.
  getOrgUniqueName?(): string;
  getUserId?(): string;
  getUserLcid?(): number;
}

const PAGE_SIZE = 5000;
const CONCURRENCY = 6;
/** Au-delà, Dataverse refuse le filtre des métadonnées (0x80044183). */
const MAX_METADATA_CONDITIONS = 100;
/** Au-delà, la requête passe par $batch : IIS et Dataverse refusent les URL trop longues. */
const MAX_URL_LENGTH = 1800;
const GUID = /^\{?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\}?$/i;

/** 9.2 et suivantes : endpoint v9.2. En dessous (on-premises) : celui de la version, à partir de 8.2. */
export function endpointVersion(version: string | undefined): string {
  const match = /^(\d+)\.(\d+)/.exec(version ?? '');
  if (!match) return 'v9.1';
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (major < 8 || (major === 8 && minor < 2)) throw new LabelError(() => labels.errors.version(version!));
  if (major === 8) return 'v8.2';
  if (major > 9 || minor >= 2) return 'v9.2';
  return minor === 1 ? 'v9.1' : 'v9.0';
}

export const normalizeGuid = (value: string): string => value.replace(/[{}]/g, '').toLowerCase();

function normalizeCell(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return GUID.test(value) ? normalizeGuid(value) : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  // Propriété gérée : { Value, CanBeChanged, ... }
  if (typeof value === 'object' && 'Value' in value) return normalizeCell((value as { Value: unknown }).Value);
  return JSON.stringify(value);
}

export function normalizeRow(raw: Record<string, unknown>): Row {
  const row: Row = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.includes('@')) continue;
    const lookup = /^_(.+)_value$/.exec(key);
    row[(lookup ? lookup[1]! : key).replace('_x002e_', '.')] = normalizeCell(value);
  }
  return row;
}

/** Le cookie arrive encodé deux fois dans un attribut XML. */
export function readPagingCookie(annotation: unknown): string | null {
  if (typeof annotation !== 'string') return null;
  const match = /pagingcookie="([^"]*)"/i.exec(annotation);
  return match ? decodeURIComponent(decodeURIComponent(match[1]!)) : null;
}

export function withPaging(fetch: string, page: number, cookie: string | null): string {
  const paging = ` count="${PAGE_SIZE}" page="${page}"${cookie ? ` paging-cookie="${escapeXml(cookie)}"` : ''}`;
  return fetch.replace(/^<fetch/, `<fetch${paging}`);
}

interface ODataError {
  error?: { message?: string };
}

export class WebApiError extends LabelError {
  constructor(
    readonly status: number,
    message: string | undefined,
  ) {
    super(() => message ?? labels.errors.http(status));
  }
}

interface LocalizedLabel {
  Label: string | null;
  LanguageCode: number;
}

interface EntityDefinition {
  LogicalName: string;
  MetadataId: string;
  EntitySetName: string | null;
  ObjectTypeCode: number | null;
  OwnershipType: string;
  IsCustomEntity: boolean;
  IsBPFEntity: boolean | null;
  IsIntersect: boolean;
  DisplayName: { UserLocalizedLabel: LocalizedLabel | null; LocalizedLabels?: LocalizedLabel[] } | null;
  Privileges: { PrivilegeId: string; PrivilegeType: string }[];
}

interface RelationshipDefinition {
  ReferencingEntity: string;
  ReferencingAttribute: string;
  ReferencedEntity: string;
  IsCustomRelationship: boolean | null;
  CascadeConfiguration: Partial<Record<'Assign' | 'Delete' | 'Reparent' | 'Share' | 'Unshare', string | null>> | null;
}

const readTranslations = (labels: LocalizedLabel[]): Record<string, string> =>
  Object.fromEntries(labels.flatMap((l) => (l.Label ? [[l.LanguageCode, l.Label]] : [])));

export class WebApiGateway implements DataverseGateway {
  private readonly baseUrl: string;
  private entitySets: Promise<Map<string, string>> | null = null;
  private entities: Promise<EntityInfo[]> | null = null;

  constructor(
    private readonly xrm: XrmGlobalContext,
    private readonly http: typeof fetch = (...args) => window.fetch(...args),
  ) {
    this.baseUrl = `${xrm.getClientUrl().replace(/\/$/, '')}/api/data/${endpointVersion(xrm.getVersion?.())}/`;
  }

  getContext(): Promise<HostContext> {
    const userId = this.xrm.userSettings?.userId ?? this.xrm.getUserId?.();
    return Promise.resolve({
      connected: true,
      environment: this.xrm.organizationSettings?.uniqueName ?? this.xrm.getOrgUniqueName?.() ?? this.xrm.getClientUrl(),
      url: this.xrm.getClientUrl(),
      version: this.xrm.getVersion?.() ?? '',
      userId: userId ? normalizeGuid(userId) : null,
    });
  }

  async fetchAll(fetch: string): Promise<Row[]> {
    const entity = /<entity name="([^"]+)"/.exec(fetch)?.[1];
    if (!entity) throw new LabelError(() => labels.errors.noEntityInFetch);
    const set = (await this.loadEntitySets()).get(entity);
    if (!set) throw new LabelError(() => labels.errors.noTable(entity));
    const rows: Row[] = [];
    let cookie: string | null = null;
    for (let page = 1; ; page++) {
      const query = `${set}?fetchXml=${encodeURIComponent(withPaging(fetch, page, cookie))}`;
      const body: Record<string, unknown> = await this.get(query);
      for (const raw of (body.value as Record<string, unknown>[]) ?? []) rows.push(normalizeRow(raw));
      const annotation = body['@Microsoft.Dynamics.CRM.fetchxmlpagingcookie'];
      const more = body['@Microsoft.Dynamics.CRM.morerecords'] ?? annotation !== undefined;
      if (more !== true) return rows;
      cookie = readPagingCookie(annotation);
    }
  }

  getEntities(): Promise<EntityInfo[]> {
    this.entities ??= this.loadDefinitions().then((definitions) =>
      definitions
        .filter((d) => !d.IsIntersect)
        .map((d) => ({
          logicalName: d.LogicalName,
          displayName: d.DisplayName?.UserLocalizedLabel?.Label ?? d.LogicalName,
          names: readTranslations(d.DisplayName?.LocalizedLabels ?? []),
          metadataId: normalizeGuid(d.MetadataId),
          entitySetName: d.EntitySetName ?? '',
          objectTypeCode: d.ObjectTypeCode ?? 0,
          organizationOwned: !/UserOwned|TeamOwned|BusinessOwned/.test(d.OwnershipType),
          custom: d.IsCustomEntity,
          processFlow: d.IsBPFEntity === true,
          privileges: d.Privileges.filter((p) => (VERBS as readonly string[]).includes(p.PrivilegeType)).map((p) => ({
            id: normalizeGuid(p.PrivilegeId),
            verb: p.PrivilegeType as Verb,
          })),
        })),
    );
    return this.entities;
  }

  async getLanguages(): Promise<number[]> {
    return (await this.get('RetrieveProvisionedLanguages()')).RetrieveProvisionedLanguages as number[];
  }

  async getLookups(entities: string[]): Promise<LookupTarget[]> {
    const lists = await mapLimit(entities, CONCURRENCY, async (entity) => {
      const body = await this.get(
        `EntityDefinitions(LogicalName='${encodeURIComponent(entity)}')/ManyToOneRelationships` +
          '?$select=ReferencingAttribute,ReferencedEntity',
      );
      return (body.value as { ReferencingAttribute: string; ReferencedEntity: string }[]).map((r) => ({
        entity,
        attribute: r.ReferencingAttribute,
        target: r.ReferencedEntity,
      }));
    });
    return lists.flat();
  }

  async getRelationships(entities: string[]): Promise<Relationship[]> {
    if (entities.length === 0) return [];
    // Au-delà de la limite, tout l'environnement en une requête est plus rapide que des lots : 4 s contre 15 s mesurées
    // pour 28 000 relations. Dataverse refuse aussi de filtrer sur CascadeConfiguration.
    const conditions = entities.map((entity) => `ReferencingEntity eq '${entity}'`);
    const filter = entities.length <= MAX_METADATA_CONDITIONS ? `&$filter=${encodeURIComponent(conditions.join(' or '))}` : '';
    const body = await this.get(
      'RelationshipDefinitions/Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata' +
        `?$select=ReferencingEntity,ReferencingAttribute,ReferencedEntity,IsCustomRelationship,CascadeConfiguration${filter}`,
    );
    const wanted = new Set(entities);
    return (body.value as RelationshipDefinition[])
      .filter((r) => wanted.has(r.ReferencingEntity))
      .map((r) => ({
        referencing: r.ReferencingEntity,
        attribute: r.ReferencingAttribute,
        referenced: r.ReferencedEntity,
        custom: r.IsCustomRelationship === true,
        cascade: {
          assign: r.CascadeConfiguration?.Assign ?? null,
          delete: r.CascadeConfiguration?.Delete ?? null,
          reparent: r.CascadeConfiguration?.Reparent ?? null,
          share: r.CascadeConfiguration?.Share ?? null,
          unshare: r.CascadeConfiguration?.Unshare ?? null,
        },
      }));
  }

  async getRequiredComponents(components: ComponentRef[], progress?: Progress): Promise<RequiredComponent[]> {
    let done = 0;
    const lists = await mapLimit(components, CONCURRENCY, async (source) => {
      const body = await this.get(
        `RetrieveRequiredComponents(ObjectId=@id,ComponentType=@type)?@id=${source.id}&@type=${source.type}`,
      );
      progress?.(++done, components.length);
      return ((body.value as Record<string, unknown>[]) ?? []).map((raw) => {
        const row = normalizeRow(raw);
        return {
          source,
          required: { id: String(row.requiredcomponentobjectid), type: Number(row.requiredcomponenttype) },
          requiredParentId: row.requiredcomponentparentid ? String(row.requiredcomponentparentid) : null,
        };
      });
    });
    return lists.flat();
  }

  private definitions: Promise<EntityDefinition[]> | null = null;

  private loadDefinitions(): Promise<EntityDefinition[]> {
    this.definitions ??= this.get(
      'EntityDefinitions?$select=LogicalName,MetadataId,EntitySetName,ObjectTypeCode,OwnershipType,' +
        'IsCustomEntity,IsBPFEntity,IsIntersect,DisplayName,Privileges',
    ).then((body) => body.value as EntityDefinition[]);
    return this.definitions;
  }

  /** Lu dans les métadonnées : aucun nom de jeu d'entités n'est supposé, y compris pour les tables d'association. */
  private loadEntitySets(): Promise<Map<string, string>> {
    this.entitySets ??= this.loadDefinitions().then(
      (definitions) =>
        new Map(definitions.filter((d) => d.EntitySetName).map((d) => [d.LogicalName, d.EntitySetName!] as const)),
    );
    return this.entitySets;
  }

  private async get(path: string): Promise<Record<string, unknown>> {
    const url = this.baseUrl + path;
    return url.length > MAX_URL_LENGTH ? this.getThroughBatch(url) : this.getDirect(url);
  }

  private static readonly headers = {
    Accept: 'application/json',
    'OData-MaxVersion': '4.0',
    'OData-Version': '4.0',
    Prefer: 'odata.include-annotations="Microsoft.Dynamics.CRM.*"',
  };

  private async getDirect(url: string): Promise<Record<string, unknown>> {
    const response = await this.http(url, { headers: WebApiGateway.headers, credentials: 'same-origin' });
    return readBody(response.status, await response.text());
  }

  private async getThroughBatch(url: string): Promise<Record<string, unknown>> {
    const boundary = `batch_${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
    const { Accept, Prefer } = WebApiGateway.headers;
    const body = [
      `--${boundary}`,
      'Content-Type: application/http',
      'Content-Transfer-Encoding: binary',
      '',
      `GET ${url} HTTP/1.1`,
      `Accept: ${Accept}`,
      `Prefer: ${Prefer}`,
      '',
      '',
      `--${boundary}--`,
      '',
    ].join('\r\n');
    const response = await this.http(`${this.baseUrl}$batch`, {
      method: 'POST',
      headers: { ...WebApiGateway.headers, 'Content-Type': `multipart/mixed;boundary=${boundary}` },
      credentials: 'same-origin',
      body,
    });
    const text = await response.text();
    const inner = /HTTP\/1\.1 (\d{3})/.exec(text);
    if (!inner) return readBody(response.status, text);
    return readBody(Number(inner[1]), text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  }
}

function readBody(status: number, text: string): Record<string, unknown> {
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Une page HTML (session expirée, proxy) : seul le code HTTP est exploitable.
  }
  if (status >= 200 && status < 300 && body) return body;
  throw new WebApiError(status, (body as ODataError | null)?.error?.message);
}
