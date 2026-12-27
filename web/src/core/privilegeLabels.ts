import { labels } from '../labels';

/** Dataverse ne publie que le nom technique. À défaut d'intitulé connu, il est découpé en mots. */
export function privilegeLabel(name: string): string {
  const known: Record<string, string> = labels.privileges;
  return (
    known[name] ??
    name
      .replace(/^prv/, '')
      .replace(/_/g, ' ')
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  );
}
