import type { FileExchange, LanguageStore, SurveyStore, SurveySummary } from '../gateway/types';
import { LabelError, labels } from '../labels';

/** Stockage interne du navigateur. L'URL de l'organisation est dans la clé : on-premises, plusieurs partagent un site. */
export class BrowserSurveyStore implements SurveyStore {
  private readonly prefix: string;

  constructor(
    organizationUrl: string,
    private readonly storage: Storage = window.localStorage,
  ) {
    this.prefix = `urpm:${organizationUrl.toLowerCase()}:`;
  }

  get location() {
    return labels.surveys.inBrowser;
  }

  list(): Promise<SurveySummary[]> {
    const summaries: SurveySummary[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (!key?.startsWith(this.prefix)) continue;
      try {
        const survey = JSON.parse(this.storage.getItem(key)!);
        summaries.push({
          // La clé fait foi : c'est elle que load et remove utilisent.
          id: key.slice(this.prefix.length),
          name: survey.name ?? '',
          environment: survey.origin?.environment ?? '',
          url: survey.origin?.url ?? '',
          organizationId: survey.origin?.organizationId ?? '',
          modifiedOn: survey.modifiedOn ?? '',
        });
      } catch (error) {
        // Une entrée illisible ne doit pas cacher les autres, comme dans SurveyFolder.cs.
        console.warn(`Enquête illisible, ignorée : ${key}`, error);
      }
    }
    return Promise.resolve(summaries);
  }

  async load(id: string): Promise<string> {
    const json = this.storage.getItem(this.prefix + id);
    if (json === null) throw new LabelError(() => labels.errors.surveyGone);
    return json;
  }

  async save(id: string, json: string): Promise<void> {
    try {
      this.storage.setItem(this.prefix + id, json);
    } catch {
      throw new LabelError(() => labels.errors.storageFull);
    }
  }

  async remove(id: string): Promise<void> {
    this.storage.removeItem(this.prefix + id);
  }
}

/** Aucune URL d'organisation ne vaut `language` : la clé ne se confond pas avec celle d'une enquête. */
const LANGUAGE_KEY = 'urpm:language';

export class BrowserLanguage implements LanguageStore {
  readonly initial: number | null;

  constructor(
    hostLanguage?: number,
    private readonly storage: Storage = window.localStorage,
  ) {
    this.initial = Number(storage.getItem(LANGUAGE_KEY)) || hostLanguage || null;
  }

  async save(lcid: number): Promise<void> {
    try {
      this.storage.setItem(LANGUAGE_KEY, String(lcid));
    } catch {
      throw new LabelError(() => labels.language.notSaved);
    }
  }
}

const confirmUnload = (event: BeforeUnloadEvent) => event.preventDefault();

export function warnBeforeUnload(unsaved: boolean): void {
  if (unsaved) window.addEventListener('beforeunload', confirmUnload);
  else window.removeEventListener('beforeunload', confirmUnload);
}

export class BrowserFiles implements FileExchange {
  exportFile(fileName: string, content: string | Blob): Promise<boolean> {
    const blob = typeof content === 'string' ? new Blob([content], { type: 'text/plain' }) : content;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return Promise.resolve(true);
  }

  importJson(): Promise<string | null> {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = () => {
        const file = input.files?.[0];
        if (file) file.text().then(resolve, reject);
        else resolve(null);
      };
      input.addEventListener('cancel', () => resolve(null));
      input.click();
    });
  }
}
