import { parseForm, parseSiteMap, parseViewJoins } from '../core/customizationXml';
import type { Directory, EntityInfo, Guid } from '../core/model';
import { addPlaces, type SiteMapPlace } from '../core/survey';
import { chunk, fetchXml, isEqual, isIn, where } from '../gateway/fetchXml';
import { ComponentType, type ComponentRef, type DataverseGateway, type Row } from '../gateway/types';

export type SourceKind = 'app' | 'sitemap' | 'solution';

export interface Source {
  kind: SourceKind;
  id: Guid;
  name: string;
  detail: string;
  /** App seulement : clé sous laquelle ses composants sont rangés. */
  uniqueId?: Guid;
}

export const EVIDENCE_LABELS = {
  sitemap: 'Navigation',
  component: 'Composant inclus',
  subgrid: 'Sous-grille',
  quickView: 'Affichage rapide',
  viewJoin: 'Jointure de vue',
  lookup: 'Recherche sur formulaire',
  process: 'Flux de processus',
  dependency: 'Dépendance Dynamics',
} as const;
export type EvidenceKind = keyof typeof EVIDENCE_LABELS;

export interface Evidence {
  kind: EvidenceKind;
  /** Où la table a été trouvée : nom de vue, de formulaire… */
  from: string;
}

export interface EntitySuggestion {
  entity: EntityInfo;
  /** true : dans l'app, le sitemap ou la solution. false : atteinte par dépendance. */
  primary: boolean;
  evidence: Evidence[];
}

export interface Analysis {
  source: Source;
  entities: EntitySuggestion[];
  /** Rôles racines associés à l'app ou contenus dans la solution. */
  roleIds: Guid[];
  /** Emplacements dans la navigation ; vide sans sitemap. */
  siteMap: SiteMapPlace[];
  warnings: string[];
}

export type AnalysisProgress = (step: string, done?: number, total?: number) => void;

const text = (row: Row, key: string): string => (row[key] === null || row[key] === undefined ? '' : String(row[key]));

export async function listSources(gateway: DataverseGateway, kind: SourceKind): Promise<Source[]> {
  const rows = await gateway.fetchAll(SOURCE_QUERIES[kind]);
  const sources = rows.map((r): Source => {
    if (kind === 'app') {
      return {
        kind,
        id: text(r, 'appmoduleid'),
        name: text(r, 'name'),
        detail: text(r, 'uniquename'),
        uniqueId: text(r, 'appmoduleidunique'),
      };
    }
    if (kind === 'sitemap') {
      const name = text(r, 'sitemapname') || text(r, 'sitemapnameunique');
      return {
        kind,
        id: text(r, 'sitemapid'),
        name: name || 'Sitemap par défaut',
        detail: r.isappaware === true ? "Sitemap d'app" : 'Sitemap classique',
      };
    }
    return { kind, id: text(r, 'solutionid'), name: text(r, 'friendlyname'), detail: `${text(r, 'uniquename')} ${text(r, 'version')}` };
  });
  return sources.sort((a, b) => a.name.localeCompare(b.name));
}

const SOURCE_QUERIES: Record<SourceKind, string> = {
  app: fetchXml('appmodule', {
    attributes: ['appmoduleid', 'appmoduleidunique', 'name', 'uniquename'],
    order: 'appmoduleid',
  }),
  sitemap: fetchXml('sitemap', {
    attributes: ['sitemapid', 'sitemapname', 'sitemapnameunique', 'isappaware'],
    // Sans condition sur isappaware, Dataverse ne rend que le sitemap classique et tait ceux des apps.
    // Ne pas y ajouter « ou vide » : la condition n'est alors plus reconnue.
    body: where(isIn('isappaware', [0, 1])),
    order: 'sitemapid',
  }),
  solution: fetchXml('solution', {
    attributes: ['solutionid', 'friendlyname', 'uniquename', 'version'],
    body: where(isEqual('isvisible', 1)),
    order: 'solutionid',
  }),
};

/** Formulaires principal et création rapide ; les affichages rapides sont suivis depuis le formulaire qui les cite. */
const FORM_TYPES = [2, 7];
/** Vues publique, associée, recherche rapide, recherche. */
const VIEW_TYPES = [0, 2, 4, 64];
const FORM_COLUMNS = ['formid', 'name', 'objecttypecode', 'formxml'];
const VIEW_COLUMNS = ['savedqueryid', 'name', 'returnedtypecode', 'fetchxml'];
const PROCESS_COLUMNS = ['workflowid', 'name', 'primaryentity', 'uniquename', 'category'];
const BUSINESS_PROCESS_FLOW = 4;
/** Colonnes système présentes partout : leurs cibles n'apprennent rien sur l'app. */
const SYSTEM_LOOKUPS = new Set([
  'ownerid',
  'owninguser',
  'owningteam',
  'owningbusinessunit',
  'createdby',
  'createdonbehalfby',
  'modifiedby',
  'modifiedonbehalfby',
  'organizationid',
]);
const ID_CHUNK = 200;

export async function analyze(
  gateway: DataverseGateway,
  directory: Directory,
  source: Source,
  progress: AnalysisProgress = () => undefined,
): Promise<Analysis> {
  return new Analyzer(gateway, directory, source, progress).run();
}

class Analyzer {
  private readonly byName: Map<string, EntityInfo>;
  private readonly byMetadataId: Map<Guid, EntityInfo>;
  private readonly byTypeCode: Map<string, EntityInfo>;
  private readonly suggestions = new Map<string, EntitySuggestion>();
  private readonly forms = new Map<Guid, Row>();
  private readonly views = new Map<Guid, Row>();
  private readonly processes = new Map<Guid, Row>();
  private readonly warnings: string[] = [];
  private siteMap: SiteMapPlace[] = [];

  constructor(
    private readonly gateway: DataverseGateway,
    private readonly directory: Directory,
    private readonly source: Source,
    private readonly progress: AnalysisProgress,
  ) {
    this.byName = new Map(directory.entities.map((e) => [e.logicalName, e]));
    this.byMetadataId = new Map(directory.entities.map((e) => [e.metadataId, e]));
    this.byTypeCode = new Map(directory.entities.map((e) => [String(e.objectTypeCode), e]));
  }

  async run(): Promise<Analysis> {
    this.progress('Lecture des composants');
    const components = await this.loadComponents();
    const ids = (type: number) => components.filter((c) => c.type === type).map((c) => c.id);

    for (const id of ids(ComponentType.Entity)) this.add(this.byMetadataId.get(id), 'component', this.source.name, true);
    const siteMaps = this.source.kind === 'sitemap' ? [this.source.id] : ids(ComponentType.SiteMap);
    const dashboards = await this.readSiteMaps(siteMaps);

    this.progress('Lecture des formulaires et des vues');
    await Promise.all([
      this.loadForms([...ids(ComponentType.Form), ...dashboards]),
      this.loadViews(ids(ComponentType.View)),
      this.loadProcesses(ids(ComponentType.Process)),
    ]);
    await this.loadDefaults();
    await this.followReferences();
    this.readViews();
    this.readProcesses();
    await this.readLookups();
    await this.readDependencies(ids(ComponentType.Chart));

    return {
      source: this.source,
      entities: [...this.suggestions.values()].sort(
        (a, b) => Number(b.primary) - Number(a.primary) || a.entity.displayName.localeCompare(b.entity.displayName),
      ),
      roleIds: await this.loadRoleIds(ids(ComponentType.Role)),
      siteMap: this.siteMap,
      warnings: this.warnings,
    };
  }

  private add(entity: EntityInfo | undefined, kind: EvidenceKind, from: string, primary = false): void {
    // Sans privilège, la table n'est pas contrôlée par un rôle : rien à cartographier.
    if (!entity || entity.privileges.length === 0) return;
    let suggestion = this.suggestions.get(entity.logicalName);
    if (!suggestion) this.suggestions.set(entity.logicalName, (suggestion = { entity, primary, evidence: [] }));
    suggestion.primary ||= primary;
    if (!suggestion.evidence.some((e) => e.kind === kind && e.from === from)) suggestion.evidence.push({ kind, from });
  }

  private entityOf(nameOrCode: string): EntityInfo | undefined {
    return this.byName.get(nameOrCode.toLowerCase()) ?? this.byTypeCode.get(nameOrCode);
  }

  private async loadComponents(): Promise<ComponentRef[]> {
    if (this.source.kind === 'sitemap') return [];
    const app = this.source.kind === 'app';
    const rows = await this.gateway.fetchAll(
      fetchXml(app ? 'appmodulecomponent' : 'solutioncomponent', {
        attributes: ['objectid', 'componenttype'],
        body: where(app ? isEqual('appmoduleidunique', this.source.uniqueId!) : isEqual('solutionid', this.source.id)),
        order: app ? 'appmodulecomponentid' : 'solutioncomponentid',
      }),
    );
    return rows.map((r) => ({ id: text(r, 'objectid'), type: Number(r.componenttype) }));
  }

  private async byIds(entity: string, key: string, attributes: string[], ids: Iterable<Guid>): Promise<Row[]> {
    const unique = [...new Set(ids)];
    const pages = await Promise.all(
      chunk(unique, ID_CHUNK).map((part) =>
        this.gateway.fetchAll(fetchXml(entity, { attributes, body: where(isIn(key, part)), order: key })),
      ),
    );
    return pages.flat();
  }

  private async readSiteMaps(ids: Guid[]): Promise<Guid[]> {
    const dashboards: Guid[] = [];
    for (const row of await this.byIds('sitemap', 'sitemapid', ['sitemapid', 'sitemapname', 'sitemapxml'], ids)) {
      const content = parseSiteMap(text(row, 'sitemapxml'));
      const name = text(row, 'sitemapname') || this.source.name;
      const places = content.places.flatMap((place) => {
        const entity = this.entityOf(place.entity);
        this.add(entity, 'sitemap', name, true);
        return entity ? [{ ...place, entity: entity.logicalName }] : [];
      });
      this.siteMap = addPlaces(this.siteMap, places);
      for (const entity of content.required) this.add(this.entityOf(entity), 'sitemap', `${name} (condition d'affichage)`);
      dashboards.push(...content.dashboards);
    }
    return dashboards;
  }

  private async loadForms(ids: Iterable<Guid>): Promise<Guid[]> {
    const wanted = [...ids].filter((id) => !this.forms.has(id));
    const rows = await this.byIds('systemform', 'formid', FORM_COLUMNS, wanted);
    for (const row of rows) this.forms.set(text(row, 'formid'), row);
    return rows.map((r) => text(r, 'formid'));
  }

  private async loadViews(ids: Iterable<Guid>): Promise<void> {
    const wanted = [...ids].filter((id) => !this.views.has(id));
    const rows = await this.byIds('savedquery', 'savedqueryid', VIEW_COLUMNS, wanted);
    for (const row of rows) this.views.set(text(row, 'savedqueryid'), row);
  }

  private async loadProcesses(ids: Guid[]): Promise<void> {
    for (const row of await this.byIds('workflow', 'workflowid', PROCESS_COLUMNS, ids)) {
      if (Number(row.category) === BUSINESS_PROCESS_FLOW) this.processes.set(text(row, 'workflowid'), row);
    }
  }

  /** Une table ajoutée sans choix de formulaire ou de vue les expose tous. */
  private async loadDefaults(): Promise<void> {
    const covered = (rows: Iterable<Row>, column: string) =>
      new Set(Array.from(rows, (r) => this.entityOf(text(r, column))?.logicalName));
    const withForms = covered(this.forms.values(), 'objecttypecode');
    const withViews = covered(this.views.values(), 'returnedtypecode');
    const primary = [...this.suggestions.values()].filter((s) => s.primary).map((s) => s.entity);
    const codes = (known: Set<string | undefined>) =>
      primary.filter((e) => !known.has(e.logicalName)).map((e) => e.objectTypeCode);
    await Promise.all([
      ...chunk(codes(withForms), ID_CHUNK).map(async (part) => {
        const body = where(isIn('objecttypecode', part), isIn('type', FORM_TYPES), isEqual('formactivationstate', 1));
        const rows = await this.gateway.fetchAll(
          fetchXml('systemform', { attributes: FORM_COLUMNS, body, order: 'formid' }),
        );
        for (const row of rows) this.forms.set(text(row, 'formid'), row);
      }),
      ...chunk(codes(withViews), ID_CHUNK).map(async (part) => {
        const body = where(isIn('returnedtypecode', part), isIn('querytype', VIEW_TYPES), isEqual('statecode', 0));
        const rows = await this.gateway.fetchAll(
          fetchXml('savedquery', { attributes: VIEW_COLUMNS, body, order: 'savedqueryid' }),
        );
        for (const row of rows) this.views.set(text(row, 'savedqueryid'), row);
      }),
    ]);
  }

  /** Sous-grilles et affichages rapides ; un affichage rapide est lui-même un formulaire, donc suivi à son tour. */
  private async followReferences(): Promise<void> {
    let pending = [...this.forms.keys()];
    const viewIds = new Set<Guid>();
    while (pending.length > 0) {
      const quickForms = new Set<Guid>();
      for (const id of pending) {
        const row = this.forms.get(id)!;
        const from = this.describeForm(row);
        const content = parseForm(text(row, 'formxml'));
        for (const entity of content.subgridEntities) this.add(this.entityOf(entity), 'subgrid', from);
        for (const view of content.viewIds) viewIds.add(view);
        for (const quick of content.quickForms) {
          this.add(this.entityOf(quick.entity), 'quickView', from);
          quickForms.add(quick.id);
        }
      }
      pending = await this.loadForms(quickForms);
    }
    await this.loadViews(viewIds);
  }

  private describeForm(row: Row): string {
    const entity = this.entityOf(text(row, 'objecttypecode'));
    return entity ? `${text(row, 'name')} (${entity.displayName})` : text(row, 'name');
  }

  private describeView(row: Row): string {
    const entity = this.entityOf(text(row, 'returnedtypecode'));
    return entity ? `${text(row, 'name')} (${entity.displayName})` : text(row, 'name');
  }

  private readViews(): void {
    for (const row of this.views.values()) {
      for (const entity of parseViewJoins(text(row, 'fetchxml'))) {
        this.add(this.entityOf(entity), 'viewJoin', this.describeView(row));
      }
    }
  }

  private readProcesses(): void {
    for (const row of this.processes.values()) {
      this.add(this.entityOf(text(row, 'primaryentity')), 'process', text(row, 'name'));
      // Un flux de processus stocke ses instances dans une table qui porte son nom unique.
      this.add(this.entityOf(text(row, 'uniquename')), 'process', `${text(row, 'name')} (instances)`);
    }
  }

  private async readLookups(): Promise<void> {
    const fields = new Map<string, Map<string, string>>();
    for (const row of this.forms.values()) {
      const entity = this.entityOf(text(row, 'objecttypecode'));
      if (!entity) continue;
      const known = fields.get(entity.logicalName) ?? new Map<string, string>();
      fields.set(entity.logicalName, known);
      for (const field of parseForm(text(row, 'formxml')).fields) {
        if (!SYSTEM_LOOKUPS.has(field) && !known.has(field)) known.set(field, this.describeForm(row));
      }
    }
    if (fields.size === 0) return;
    this.progress('Lecture des colonnes de recherche');
    for (const lookup of await this.gateway.getLookups([...fields.keys()])) {
      const from = fields.get(lookup.entity)?.get(lookup.attribute);
      if (from) this.add(this.entityOf(lookup.target), 'lookup', `${lookup.attribute}, ${from}`);
    }
  }

  /** Complète la lecture des XML par le suivi de dépendances de la plateforme. */
  private async readDependencies(chartIds: Guid[]): Promise<void> {
    const labels = new Map<Guid, string>();
    const components: ComponentRef[] = [];
    const push = (id: Guid, type: number, label: string) => {
      labels.set(id, label);
      components.push({ id, type });
    };
    for (const [id, row] of this.forms) push(id, ComponentType.Form, this.describeForm(row));
    for (const [id, row] of this.views) push(id, ComponentType.View, this.describeView(row));
    for (const [id, row] of this.processes) push(id, ComponentType.Process, text(row, 'name'));
    for (const id of chartIds) push(id, ComponentType.Chart, 'Graphique');
    if (components.length === 0) return;

    const step = 'Recherche des dépendances';
    this.progress(step, 0, components.length);
    try {
      const required = await this.gateway.getRequiredComponents(components, (done, total) =>
        this.progress(step, done, total),
      );
      for (const item of required) {
        const entity =
          item.required.type === ComponentType.Entity
            ? this.byMetadataId.get(item.required.id)
            : this.requiredOwner(item.required) ?? this.byMetadataId.get(item.requiredParentId ?? '');
        this.add(entity, 'dependency', labels.get(item.source.id) ?? '');
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.warnings.push(`Dépendances Dynamics non lues (${reason}). Les propositions viennent des formulaires et des vues.`);
    }
  }

  private requiredOwner(required: ComponentRef): EntityInfo | undefined {
    const row = required.type === ComponentType.View ? this.views.get(required.id) : this.forms.get(required.id);
    return row && this.entityOf(text(row, required.type === ComponentType.View ? 'returnedtypecode' : 'objecttypecode'));
  }

  private async loadRoleIds(solutionRoles: Guid[]): Promise<Guid[]> {
    let ids = solutionRoles;
    if (this.source.kind === 'app') {
      const rows = await this.gateway.fetchAll(
        fetchXml('appmoduleroles', {
          attributes: ['roleid'],
          body: where(isEqual('appmoduleid', this.source.id)),
          order: 'appmoduleroleid',
        }),
      );
      ids = rows.map((r) => text(r, 'roleid'));
    }
    const roots = new Map(this.directory.roles.map((r) => [r.id, r.rootId]));
    return [...new Set(ids.map((id) => roots.get(id)).filter((id): id is Guid => id !== undefined))];
  }
}
