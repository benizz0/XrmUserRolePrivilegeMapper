import type { FileExchange, SurveyStore, SurveySummary } from '../gateway/types';

/** Stockage interne du navigateur. L'URL de l'organisation est dans la clé : on-premises, plusieurs partagent un site. */
export class BrowserSurveyStore implements SurveyStore {
  readonly location = 'Stockage de ce navigateur';
  private readonly prefix: string;

  constructor(
    organizationUrl: string,
    private readonly storage: Storage = window.localStorage,
  ) {
    this.prefix = `urpm:${organizationUrl.toLowerCase()}:`;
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
    if (json === null) throw new Error("Cette enquête n'existe plus dans ce navigateur.");
    return json;
  }

  async save(id: string, json: string): Promise<void> {
    try {
      this.storage.setItem(this.prefix + id, json);
    } catch {
      throw new Error("Le stockage du navigateur est plein ou bloqué. Exportez l'enquête en JSON pour la garder.");
    }
  }

  async remove(id: string): Promise<void> {
    this.storage.removeItem(this.prefix + id);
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
