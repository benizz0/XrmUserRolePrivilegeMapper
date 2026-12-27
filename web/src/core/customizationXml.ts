/** Lecture des XML de personnalisation : sitemap, formulaires, vues. Fonctions pures. */

function parse(xml: string): Document | null {
  if (!xml.trim()) return null;
  const document = new DOMParser().parseFromString(xml, 'text/xml');
  return document.getElementsByTagName('parsererror').length > 0 ? null : document;
}

const cleanGuid = (value: string): string => value.replace(/[{}\s]/g, '').toLowerCase();
const isGuid = (value: string): boolean => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

function texts(document: Document, tag: string): string[] {
  return Array.from(document.getElementsByTagName(tag), (e) => (e.textContent ?? '').trim()).filter(Boolean);
}

export interface SiteMapContent {
  /** Nom logique, ou code numérique (`etc=`) dans les anciens sitemaps. */
  entities: string[];
  /** Tables citées seulement comme condition d'affichage (`<Privilege Entity="…">`). */
  required: string[];
  dashboards: string[];
}

export function parseSiteMap(xml: string): SiteMapContent {
  const entities = new Set<string>();
  const required = new Set<string>();
  const dashboards = new Set<string>();
  const document = parse(xml);
  for (const area of Array.from(document?.getElementsByTagName('SubArea') ?? [])) {
    const entity = area.getAttribute('Entity');
    if (entity) entities.add(entity.toLowerCase());
    const dashboard = cleanGuid(area.getAttribute('DefaultDashboard') ?? '');
    if (isGuid(dashboard)) dashboards.add(dashboard);
    const url = area.getAttribute('Url') ?? '';
    const query = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    const target = query.get('etn') ?? query.get('etc');
    if (target) entities.add(target.toLowerCase());
    const id = cleanGuid(query.get('id') ?? query.get('dashboardId') ?? '');
    if (/dashboard/i.test(url) && isGuid(id)) dashboards.add(id);
  }
  for (const privilege of Array.from(document?.getElementsByTagName('Privilege') ?? [])) {
    const entity = privilege.getAttribute('Entity');
    if (entity) required.add(entity.toLowerCase());
  }
  return { entities: [...entities], required: [...required], dashboards: [...dashboards] };
}

export interface FormContent {
  subgridEntities: string[];
  viewIds: string[];
  quickForms: { entity: string; id: string }[];
  /** Colonnes présentes sur le formulaire. */
  fields: string[];
}

export function parseForm(xml: string): FormContent {
  const document = parse(xml);
  if (!document) return { subgridEntities: [], viewIds: [], quickForms: [], fields: [] };
  const quickForms = new Map<string, { entity: string; id: string }>();
  const readQuickForms = (source: Document) => {
    for (const element of Array.from(source.getElementsByTagName('QuickFormId'))) {
      const id = cleanGuid(element.textContent ?? '');
      const entity = (element.getAttribute('entityname') ?? '').toLowerCase();
      if (entity && isGuid(id)) quickForms.set(`${entity}:${id}`, { entity, id });
    }
  };
  readQuickForms(document);
  // Le paramètre QuickForms contient le plus souvent son XML sous forme de texte échappé.
  for (const text of texts(document, 'QuickForms')) {
    const inner = text.startsWith('<') ? parse(text) : null;
    if (inner) readQuickForms(inner);
  }
  const views = [...texts(document, 'ViewId'), ...texts(document, 'ViewIds').flatMap((v) => v.split(','))];
  return {
    subgridEntities: [...new Set(texts(document, 'TargetEntityType').map((t) => t.toLowerCase()))],
    viewIds: [...new Set(views.map(cleanGuid).filter(isGuid))],
    quickForms: [...quickForms.values()],
    fields: [
      ...new Set(
        Array.from(document.getElementsByTagName('control'), (c) => (c.getAttribute('datafieldname') ?? '').toLowerCase()),
      ),
    ].filter(Boolean),
  };
}

/** Tables jointes par une vue, à tous les niveaux d'imbrication. */
export function parseViewJoins(fetchXml: string): string[] {
  const document = parse(fetchXml);
  const links = Array.from(document?.getElementsByTagName('link-entity') ?? []);
  return [...new Set(links.map((l) => (l.getAttribute('name') ?? '').toLowerCase()).filter(Boolean))];
}
