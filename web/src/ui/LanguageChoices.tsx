import { languageName, shownLanguage, type EnvironmentLanguages } from '../core/environmentLanguage';
import { labels, LANGUAGES } from '../labels';
import { Menu } from './Menu';

interface Props {
  /** Langue de l'interface. */
  language: number;
  /** Langues des noms ; null tant que l'environnement n'est pas lu. */
  names: EnvironmentLanguages | null;
  onLanguage(lcid: number): void;
  onNames(lcid: number): void;
}

/** Deux réglages indépendants : la langue de l'interface, et celle des noms venus de l'environnement. */
export function LanguageChoices({ language, names, onLanguage, onNames }: Props) {
  return (
    <Menu label={labels.language.title} icon="language" end>
      <div class="languages">
        <div class="field">
          <label for="interface-language">{labels.language.label}</label>
          <select
            id="interface-language"
            aria-describedby="interface-language-hint"
            value={language}
            onChange={(e) => onLanguage(Number(e.currentTarget.value))}
          >
            {LANGUAGES.map(({ lcid, labels: { name, locale } }) => (
              <option key={lcid} value={lcid} lang={locale}>
                {name}
              </option>
            ))}
          </select>
          <p id="interface-language-hint" class="hint">
            {labels.language.hint}
          </p>
        </div>
        {names && names.enabled.length > 1 && (
          <div class="field">
            <label for="names-language">{labels.language.names}</label>
            <select
              id="names-language"
              aria-describedby="names-language-hint"
              value={shownLanguage(names) ?? ''}
              onChange={(e) => onNames(Number(e.currentTarget.value))}
            >
              {names.enabled.map((lcid) => (
                <option key={lcid} value={lcid}>
                  {languageName(lcid, labels.locale)}
                </option>
              ))}
            </select>
            <p id="names-language-hint" class="hint">
              {labels.language.namesHint}
            </p>
          </div>
        )}
      </div>
    </Menu>
  );
}
