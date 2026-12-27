import type { Directory, EntityInfo } from './model';

/** Un même texte dans plusieurs langues, par LCID. Une langue sans traduction est absente. */
export type Translations = Readonly<Record<string, string>>;

/** Langues des noms venus de l'environnement. Distinctes de celle de l'interface, qui a ses propres textes. */
export interface EnvironmentLanguages {
  /** Langues activées, celle de base comprise. Vide : illisibles, aucun choix possible. */
  enabled: readonly number[];
  /** Langue que Dataverse montre à la personne connectée. */
  own: number | null;
  /** Toujours traduite, sauf pour un élément sans nom. */
  base: number | null;
  /** null : aucun choix, les noms restent ceux que Dataverse donne à la personne. */
  chosen: number | null;
}

/** Langue affichée, à montrer comme sélectionnée. */
export const shownLanguage = ({ chosen, own, base }: EnvironmentLanguages): number | null => chosen ?? own ?? base;

/** Texte dans la langue affichée, sinon dans celle de base. */
export function translate(names: Translations, languages: EnvironmentLanguages): string | undefined {
  const wanted = shownLanguage(languages);
  return (wanted !== null && names[wanted]) || (languages.base !== null && names[languages.base]) || undefined;
}

/** Le même annuaire, entités nommées dans la langue choisie. Une langue que l'environnement n'a pas ne change rien. */
export function inLanguage(directory: Directory, lcid: number | null): Directory {
  if (lcid === null || !directory.languages.enabled.includes(lcid)) return directory;
  const languages = { ...directory.languages, chosen: lcid };
  const rename = (entity: EntityInfo): EntityInfo => ({
    ...entity,
    displayName: translate(entity.names, languages) ?? entity.logicalName,
    ...(entity.main && { main: rename(entity.main) }),
  });
  return { ...directory, languages, entities: directory.entities.map(rename) };
}

/**
 * Codes des langues de Dataverse, pour les nommer : aucune API ne donne leur nom sur toutes les versions. La région n'est
 * gardée que si elle distingue deux langues. Source : https://learn.microsoft.com/power-platform/admin/language-collations
 */
const CODES: Readonly<Record<number, string>> = {
  1025: 'ar',
  1026: 'bg',
  1027: 'ca',
  1028: 'zh-TW',
  1029: 'cs',
  1030: 'da',
  1031: 'de',
  1032: 'el',
  1033: 'en',
  1035: 'fi',
  1036: 'fr',
  1037: 'he',
  1038: 'hu',
  1040: 'it',
  1041: 'ja',
  1042: 'ko',
  1043: 'nl',
  1044: 'nb',
  1045: 'pl',
  1046: 'pt-BR',
  1048: 'ro',
  1049: 'ru',
  1050: 'hr',
  1051: 'sk',
  1053: 'sv',
  1054: 'th',
  1055: 'tr',
  1057: 'id',
  1058: 'uk',
  1060: 'sl',
  1061: 'et',
  1062: 'lv',
  1063: 'lt',
  1066: 'vi',
  1069: 'eu',
  1081: 'hi',
  1086: 'ms',
  1087: 'kk',
  1110: 'gl',
  2052: 'zh-CN',
  2070: 'pt-PT',
  2074: 'sr-Latn',
  3076: 'zh-HK',
  3082: 'es',
  3098: 'sr-Cyrl',
};

/** Nom d'une langue, écrit dans celle de `locale`. Une langue inconnue garde son LCID. */
export function languageName(lcid: number, locale: string): string {
  const code = CODES[lcid];
  return (code && new Intl.DisplayNames([locale], { type: 'language' }).of(code)) || String(lcid);
}
