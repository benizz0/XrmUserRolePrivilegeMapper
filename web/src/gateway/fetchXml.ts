const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

export const escapeXml = (value: string): string => value.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

export interface FetchOptions {
  attributes: string[];
  /** FetchXML brut placé après les attributs. */
  body?: string;
  order: string;
}

/** `order` est obligatoire : sans tri stable, la pagination peut sauter ou répéter des lignes. */
export function fetchXml(entity: string, { attributes, body = '', order }: FetchOptions): string {
  const columns = attributes.map((a) => `<attribute name="${a}"/>`).join('');
  return `<fetch no-lock="true"><entity name="${entity}">${columns}${body}<order attribute="${order}"/></entity></fetch>`;
}

type Value = string | number;

export function isIn(attribute: string, values: readonly Value[]): string {
  const items = values.map((v) => `<value>${escapeXml(String(v))}</value>`).join('');
  return `<condition attribute="${attribute}" operator="in">${items}</condition>`;
}

export function isEqual(attribute: string, value: Value): string {
  return `<condition attribute="${attribute}" operator="eq" value="${escapeXml(String(value))}"/>`;
}

/** Toutes les conditions doivent être vraies. */
export const where = (...conditions: string[]): string => `<filter type="and">${conditions.join('')}</filter>`;

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/** Exécute `work` sur chaque élément avec au plus `limit` appels simultanés, résultats dans l'ordre. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
