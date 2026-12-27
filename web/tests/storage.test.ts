import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurvey, serializeSurvey } from '../src/core/survey';
import { BrowserFiles, BrowserLanguage, BrowserSurveyStore, warnBeforeUnload } from '../src/storage/browserStorage';

const ORG = 'https://demo.example/org';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('enquêtes dans le navigateur', () => {
  it('rend le texte enregistré, et le résumé attendu par la liste', async () => {
    const store = new BrowserSurveyStore(ORG);
    const survey = createSurvey('Ventes', 'Démo', ORG);
    await store.save(survey.id, serializeSurvey(survey));
    expect(await store.load(survey.id)).toBe(serializeSurvey(survey));
    expect(await store.list()).toEqual([
      { id: survey.id, name: 'Ventes', environment: 'Démo', url: ORG, organizationId: '', modifiedOn: survey.modifiedOn },
    ]);
  });

  it("ignore la casse de l'URL, et les clés des autres applications", async () => {
    const survey = createSurvey('Ventes', '', '');
    await new BrowserSurveyStore(ORG.toUpperCase()).save(survey.id, serializeSurvey(survey));
    localStorage.setItem('autre-application', '{');
    expect(await new BrowserSurveyStore(ORG).list()).toHaveLength(1);
  });

  it('une entrée abîmée ne cache pas les autres', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = new BrowserSurveyStore(ORG);
    const survey = createSurvey('Bonne', '', '');
    await store.save('abimee', '{ pas du json');
    await store.save(survey.id, serializeSurvey(survey));
    expect((await store.list()).map((s) => s.name)).toEqual(['Bonne']);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('une entrée incomplète reste listée, donc supprimable', async () => {
    const store = new BrowserSurveyStore(ORG);
    await store.save('incomplete', '{}');
    expect(await store.list()).toEqual([
      { id: 'incomplete', name: '', environment: '', url: '', organizationId: '', modifiedOn: '' },
    ]);
    await store.remove('incomplete');
    expect(await store.list()).toEqual([]);
  });

  it('enquête disparue ou stockage plein : message lisible', async () => {
    await expect(new BrowserSurveyStore(ORG).load('absente')).rejects.toThrow("n'existe plus");
    const full = { setItem: () => { throw new DOMException('quota', 'QuotaExceededError'); } } as unknown as Storage;
    await expect(new BrowserSurveyStore(ORG, full).save('a', '{}')).rejects.toThrow('Exportez');
  });
});

describe('langue dans le navigateur', () => {
  it("le choix l'emporte sur la langue de l'hôte, et n'est pas pris pour une enquête", async () => {
    expect(new BrowserLanguage().initial).toBeNull();
    expect(new BrowserLanguage(1036).initial).toBe(1036);
    await new BrowserLanguage(1036).save(1033);
    expect(new BrowserLanguage(1036).initial).toBe(1033);
    expect(await new BrowserSurveyStore(ORG).list()).toEqual([]);
  });

  it('valeur abîmée : la langue de l’hôte', () => {
    localStorage.setItem('urpm:language', 'français');
    expect(new BrowserLanguage(1036).initial).toBe(1036);
  });

  it('stockage plein : message lisible', async () => {
    const full = { getItem: () => null, setItem: () => { throw new DOMException('quota', 'QuotaExceededError'); } } as unknown as Storage;
    await expect(new BrowserLanguage(1036, full).save(1033)).rejects.toThrow("n'a pas pu être enregistrée");
  });
});

describe('fichiers du navigateur', () => {
  it('télécharge sous le nom demandé, puis libère la mémoire', async () => {
    vi.useFakeTimers();
    const blobs: Blob[] = [];
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (blobs.push(b), 'blob:1'), revokeObjectURL: revoke }));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    const image = new Blob(['x'], { type: 'image/png' });
    expect(await new BrowserFiles().exportFile('a.puml', 'é')).toBe(true);
    expect(await new BrowserFiles().exportFile('a.png', image)).toBe(true);
    expect(names).toEqual(['a.puml', 'a.png']);
    expect(blobs[0]!.type).toBe('text/plain');
    expect(blobs[1]).toBe(image);
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const choose = (act: (input: HTMLInputElement) => void) =>
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      act(this);
    });

  it('importe le contenu du fichier choisi', async () => {
    choose((input) => {
      Object.defineProperty(input, 'files', { value: [{ text: async () => '{"a":1}' }] });
      input.dispatchEvent(new Event('change'));
    });
    expect(await new BrowserFiles().importJson()).toBe('{"a":1}');
  });

  it('import annulé : null, sans attendre indéfiniment', async () => {
    choose((input) => input.dispatchEvent(new Event('cancel')));
    expect(await new BrowserFiles().importJson()).toBeNull();
  });
});

it("ne retient la fermeture de la page que s'il reste des modifications", () => {
  const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  expect(leaves()).toBe(true);
  warnBeforeUnload(true);
  expect(leaves()).toBe(false);
  warnBeforeUnload(false);
  expect(leaves()).toBe(true);
});
