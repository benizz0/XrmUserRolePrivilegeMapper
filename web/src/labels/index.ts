/**
 * Textes de l'interface. Un fichier par langue, nommé par son LCID comme dans Dynamics : `label.1036.ts`. En ajouter un
 * suffit, il est trouvé ici à la compilation et inclus dans la page.
 */
export type Labels = typeof import('./label.1033').default;

export interface Language {
  lcid: number;
  labels: Labels;
}

/** Langue de repli, et modèle des autres fichiers. */
export const DEFAULT_LANGUAGE = 1033;

const files = import.meta.glob<Labels>('./label.*.ts', { eager: true, import: 'default' });

export const LANGUAGES: readonly Language[] = Object.entries(files)
  .map(([path, content]) => ({ lcid: Number(/\d+/.exec(path)![0]), labels: content }))
  .sort((a, b) => a.labels.name.localeCompare(b.labels.name));

const find = (lcid: number): Language => LANGUAGES.find((l) => l.lcid === lcid)!;

let active = find(DEFAULT_LANGUAGE);

/** Textes de la langue active. À lire au moment d'afficher : une copie gardée resterait dans l'ancienne langue. */
export let labels: Labels = active.labels;

export const activeLanguage = (): number => active.lcid;

export function setLanguage(lcid: number): void {
  active = find(matchLanguage(lcid));
  labels = active.labels;
}

/** Les dix bits de poids faible d'un LCID donnent la langue, les autres la région : 3084 (Canada) et 1036 (France). */
const PRIMARY_LANGUAGE = 0x3ff;

/** Fichier à utiliser pour un LCID ou un code comme `fr-CA` : le même, sinon une autre région, sinon l'anglais. */
export function matchLanguage(wanted: number | string | null | undefined): number {
  const exact = LANGUAGES.find((l) => l.lcid === wanted || l.labels.locale === wanted);
  const related = (l: Language): boolean =>
    typeof wanted === 'number'
      ? (l.lcid & PRIMARY_LANGUAGE) === (wanted & PRIMARY_LANGUAGE)
      : l.labels.locale.split('-')[0] === wanted?.split('-')[0]?.toLowerCase();
  return (exact ?? LANGUAGES.find(related))?.lcid ?? DEFAULT_LANGUAGE;
}

/** Le mois est en lettres : 12/11 ne désigne pas le même jour des deux côtés de l'Atlantique. */
export const formatDate = (date: Date): string => date.toLocaleDateString(labels.locale, { dateStyle: 'medium' });
export const formatDateTime = (date: Date): string =>
  date.toLocaleString(labels.locale, { dateStyle: 'medium', timeStyle: 'short' });

/** Heure d'aujourd'hui, à la seconde pour voir la différence entre deux actualisations. La date s'y ajoute un autre jour. */
export const formatMoment = (date: Date): string =>
  date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(labels.locale, { timeStyle: 'medium' })
    : date.toLocaleString(labels.locale, { dateStyle: 'medium', timeStyle: 'medium' });

/** Erreur dont le texte suit la langue, même si elle change pendant que l'erreur est affichée. */
export class LabelError extends Error {
  constructor(readonly text: () => string) {
    super(text());
  }
}

export const errorText = (error: unknown): string =>
  error instanceof LabelError ? error.text() : error instanceof Error ? error.message : String(error);
