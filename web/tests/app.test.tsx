import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurvey, parseSurvey, serializeSurvey, type Survey } from '../src/core/survey';
import { createDemoGateway } from '../src/gateway/demoHost';
import type { DataverseGateway, Host } from '../src/gateway/types';
import { BrowserSurveyStore } from '../src/storage/browserStorage';
import { App } from '../src/ui/App';

// jsdom ne dessine pas. Le dessin se vérifie à l'œil (npm run dev) ; ici, on teste tout ce qui l'entoure.
vi.mock('../src/ui/GraphCanvas', () => ({ GraphCanvas: () => null }));

let root: HTMLElement;
let host: Host;
const exported: { name: string; content: string }[] = [];
const importJson = vi.fn<() => Promise<string | null>>();

beforeEach(() => {
  localStorage.clear();
  exported.length = 0;
  root = document.body.appendChild(document.createElement('div'));
  host = {
    kind: 'demo',
    gateway: createDemoGateway(),
    surveys: new BrowserSurveyStore('demo'),
    files: {
      exportFile: async (name, content) => Boolean(exported.push({ name, content: String(content) })),
      importJson,
    },
    setUnsaved: vi.fn(),
  };
});
afterEach(() => {
  render(null, root);
  root.remove();
  vi.restoreAllMocks();
});

const buttons = () => [...root.querySelectorAll('button')];
const named = (name: string) =>
  buttons().find((b) =>
    (b.getAttribute('aria-label') || b.title || b.textContent!).replace(/\s+/g, ' ').trim().startsWith(name),
  );

/** Attend qu'un bouton soit là et utilisable, puis clique. */
async function click(name: string) {
  const button = await vi.waitFor(() => {
    const found = named(name);
    if (!found || found.disabled) throw new Error(`Bouton « ${name} » absent ou inactif : ${root.textContent}`);
    return found;
  });
  button.click();
}
const sees = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
const start = (gateway: Partial<DataverseGateway> = {}) => {
  host.gateway = { ...host.gateway, ...gateway };
  render(<App host={host} />, root);
};
const store = async (configure: (survey: Survey) => void = () => undefined) => {
  const survey = createSurvey('Enquête test', 'Démo', '');
  configure(survey);
  await host.surveys.save(survey.id, serializeSurvey(survey));
  return survey;
};

describe('enquête', () => {
  it('se crée, se filtre, s’enregistre et se retrouve dans la liste', async () => {
    start();
    await click('Vide');
    await click('Inclure Compte');
    await sees('Inclusions : 1');
    await click('Privilèges divers');
    await sees("aucun, rien n'est ajouté");
    expect(named('Exclure')).toBeUndefined();
    await click('Choisir Exporter vers Excel');
    await vi.waitFor(() => expect(host.setUnsaved).toHaveBeenLastCalledWith(true));
    await click('Enregistrer');
    await sees('Enregistrée');
    expect(host.setUnsaved).toHaveBeenLastCalledWith(false);

    const [summary] = await host.surveys.list();
    const saved = parseSurvey(await host.surveys.load(summary!.id));
    expect(saved.filters.entities.allow.map((r) => r.key)).toEqual(['account']);
    expect(saved.filters.privileges.allow.map((r) => r.key)).toEqual(['prvExportToExcel']);
    await click('Enquêtes');
    await sees('Nouvelle enquête');
    expect(root.querySelectorAll('table.list tbody tr')).toHaveLength(1);
  });

  it('importer deux fois la même ne remplace pas la première', async () => {
    const survey = await store();
    importJson.mockResolvedValue(serializeSurvey(survey));
    start();
    await click('Importer un JSON');
    await sees('Enquête test (importée)');
    await click('Enregistrer');
    await vi.waitFor(async () => expect(await host.surveys.list()).toHaveLength(2));
    expect(await host.surveys.load(survey.id)).toBe(serializeSurvey(survey));
  });

  it('importer un fichier quelconque affiche une erreur et ne change rien', async () => {
    importJson.mockResolvedValue('{"a":1}');
    start();
    await click('Importer un JSON');
    await sees("n'est pas une enquête");
    expect(await host.surveys.list()).toHaveLength(0);
  });

  it('venue d’ailleurs : signale ce que cet environnement n’a pas', async () => {
    await store((s) => {
      s.filters.entities.allow = [
        { id: 'account', key: 'account', label: 'Compte' },
        { id: 'autre_table', key: 'autre_table', label: 'Table disparue' },
      ];
    });
    start();
    await click('Modifier');
    await sees('Un élément de cette enquête est introuvable');
    await sees('Table disparue (entités)');
  });

  it.each([
    [false, 1],
    [true, 0],
  ])('suppression confirmée : %s, il en reste %i', async (confirmed, left) => {
    await store();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(confirmed);
    start();
    await click('Supprimer');
    expect(ask).toHaveBeenCalledOnce();
    await vi.waitFor(async () => expect(await host.surveys.list()).toHaveLength(left));
  });

  it("retire du nom de fichier ce que Windows n'accepte pas", async () => {
    await store((s) => (s.name = 'Ventes : été / 2026 ?'));
    start();
    await click('Exporter');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    expect(exported[0]!.name).toMatch(/^Ventes[^<>:"/\\|?*]*2026\.json$/);
  });
});

describe('graphe', () => {
  const choose = (s: Survey) => {
    s.filters.entities.allow = [{ id: 'account', key: 'account', label: 'Compte' }];
    s.filters.privileges.allow = [{ id: '?', key: 'prvExportToExcel', label: 'Exporter vers Excel' }];
  };
  const find = async (text: string) => {
    const input = await vi.waitFor(() => root.querySelector<HTMLInputElement>('.toolbar input[type=search]')!);
    input.value = text;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };

  it("explique d'où vient un privilège divers", async () => {
    await store(choose);
    start();
    await click('Enquête test');
    await sees('utilisateurs retenus');
    await find('Exporter vers Excel · Privilèges divers');
    await sees('Qui le détient');
    expect(root.querySelector('.details')!.textContent).toContain('prvExportToExcel');
    await click('Claire Dumas, Détenu');
    await sees('Équipe Direction, rôle Lecture globale');
    await sees('Attribution directe, rôle Responsable des ventes');
  });

  it('exporte ce qui est affiché, sous le nom de l’enquête', async () => {
    await store(choose);
    start();
    await click('Enquête test');
    await click('PlantUML');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    expect(exported[0]!.name).toBe('Enquête test.puml');
    expect(exported[0]!.content).toMatch(/^@startuml\n[\s\S]*"Compte"[\s\S]*"Exporter vers Excel"[\s\S]*@enduml\s*$/);
  });

  it('sans personne dans la portée, propose de revoir les filtres', async () => {
    await store((s) => {
      choose(s);
      s.filters.users.allow = [{ id: 'x', key: 'x', label: 'x' }];
      s.filters.businessUnits.allow = [];
    });
    const gateway = createDemoGateway();
    start({
      fetchAll: async (fetch) => (fetch.includes('entity name="systemuserroles"') || fetch.includes('entity name="teamroles"') ? [] : gateway.fetchAll(fetch)),
    });
    await click('Enquête test');
    await sees("n'a de droit affichable");
    await click('Modifier les filtres');
    await sees('Actions étudiées');
  });
});

describe('connexion', () => {
  it('sans connexion, rien ne se crée, et le bouton appelle l’hôte', async () => {
    const connect = vi.fn(async () => undefined);
    start({
      connect,
      getContext: async () => ({ connected: false, environment: '', url: '', version: '', userId: null }),
    });
    await sees('Non connecté');
    expect(named('Vide')!.disabled).toBe(true);
    await click('Se connecter');
    expect(connect).toHaveBeenCalledOnce();
  });

  it('un échec de lecture se réessaie', async () => {
    const { getEntities } = host.gateway;
    const flaky = vi.fn(getEntities).mockRejectedValueOnce(new Error('Service indisponible'));
    start({ getEntities: flaky });
    await sees('Service indisponible');
    await click('Réessayer');
    await vi.waitFor(() => expect(named('Vide')!.disabled).toBe(false));
    expect(root.textContent).not.toContain('Service indisponible');
  });
});
