import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Layout } from '../src/core/layout';
import { createSurvey, parseSurvey, serializeSurvey, type Survey } from '../src/core/survey';
import { createDemoGateway } from '../src/gateway/demoHost';
import type { DataverseGateway, Host, Row } from '../src/gateway/types';
import { LANGUAGES } from '../src/labels';
import { BrowserLanguage, BrowserSurveyStore } from '../src/storage/browserStorage';
import { App } from '../src/ui/App';

// jsdom ne dessine pas. Le dessin se vérifie à l'œil (npm run dev) ; ici, on teste tout ce qui l'entoure.
const drawn = vi.hoisted(() => ({ layout: null as Layout | null }));
vi.mock('../src/ui/GraphCanvas', () => ({
  GraphCanvas: ({ layout }: { layout: Layout }) => {
    drawn.layout = layout;
    return null;
  },
}));

let root: HTMLElement;
let host: Host;
const exported: { name: string; content: string; raw: string | Blob }[] = [];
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
      exportFile: async (name, content) => Boolean(exported.push({ name, content: String(content), raw: content })),
      importJson,
    },
    language: new BrowserLanguage(1036),
    setUnsaved: vi.fn(),
  };
});
afterEach(() => {
  render(null, root);
  root.remove();
  vi.restoreAllMocks();
});

const buttons = () => [...root.querySelectorAll('button')].filter((b) => !b.closest('[hidden]'));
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
/** Case ou bouton radio, par son libellé complet ou son début. */
const field = (label: string) =>
  vi.waitFor(() => {
    const found = [...root.querySelectorAll('label')].find((l) => l.textContent!.trim().startsWith(label))?.control;
    if (!found) throw new Error(`Champ « ${label} » absent : ${root.textContent}`);
    return found as HTMLInputElement;
  });
const check = async (label: string) => (await field(label)).click();
const sees = (text: string) => vi.waitFor(() => expect(root.textContent).toContain(text));
/** Cherche un élément du graphe par son nom, et ouvre sa fiche. */
async function find(name: string) {
  const input = await vi.waitFor(() => {
    const found = root.querySelector<HTMLInputElement>('.toolbar [role=combobox]');
    if (!found) throw new Error(`Recherche absente : ${root.textContent}`);
    return found;
  });
  input.value = name;
  input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  const option = await vi.waitFor(() => {
    const options = [...root.querySelectorAll<HTMLElement>('.toolbar [role=option]')];
    const found = options.find((o) => o.querySelector('span')!.textContent === name);
    if (!found) throw new Error(`« ${name} » absent : ${options.map((o) => o.textContent).join(', ')}`);
    return found;
  });
  option.click();
}
/** Attend un chemin d'accès qui passe par cette attribution et ce rôle. */
const comesBy = (by: string, role: string) =>
  vi.waitFor(() => {
    const routes = [...root.querySelectorAll('.route')].map((r) => [...r.children].slice(0, 2).map((step) => step.textContent));
    expect(routes).toContainEqual([by, expect.stringContaining(role)]);
  });
const start = (gateway: Partial<DataverseGateway> = {}) => {
  host.gateway = { ...host.gateway, ...gateway };
  render(<App host={host} />, root);
};
/** Organisation de l'environnement fictif : voir demoHost.ts. */
const DEMO_ORGANIZATION = '00000000-0000-4000-8000-000000000001';
const OTHER_ORGANIZATION = '00000000-0000-4000-8000-000000000002';
const store = async (configure: (survey: Survey) => void = () => undefined) => {
  const survey = createSurvey('Enquête test', 'Démo', 'https://demo.example');
  survey.origin.organizationId = DEMO_ORGANIZATION;
  configure(survey);
  await host.surveys.save(survey.id, serializeSurvey(survey));
  return survey;
};

describe('enquête', () => {
  it('se crée, se filtre, s’enregistre et se retrouve dans la liste', async () => {
    start();
    await click('Vide');
    await check('Compte');
    await sees("Retenus : 1, et rien d'autre.");
    await click('Privilèges divers');
    await sees("rien n'est ajouté");
    expect(root.querySelector('input[type=radio]')).toBeNull();
    await check('Exporter vers Excel');
    await vi.waitFor(() => expect(host.setUnsaved).toHaveBeenLastCalledWith(true));
    await click('Enregistrer');
    await sees('Enregistrée');
    expect(host.setUnsaved).toHaveBeenLastCalledWith(false);

    const [summary] = await host.surveys.list();
    const saved = parseSurvey(await host.surveys.load(summary!.id));
    expect(saved.filters.entities.refs.map((r) => r.key)).toEqual(['account']);
    expect(saved.filters.privileges.refs.map((r) => r.key)).toEqual(['prvExportToExcel']);
    await click('Enquêtes');
    await sees('Nouvelle enquête');
    expect(root.querySelectorAll('table.list tbody tr')).toHaveLength(1);
  });

  it('changer le mode d’un onglet garde les choix, et ne touche pas aux autres onglets', async () => {
    start();
    await click('Vide');
    await check('Compte');
    await check('Exclure les choisis');
    await sees('Tout est retenu, sauf 1.');
    expect((await field('Compte')).checked).toBe(true);
    await click('Rôles');
    await sees('Rien de choisi : tout est retenu.');
    expect((await field('Inclure seulement')).checked).toBe(true);
    expect(named('Entités')!.textContent).toBe('Entitéssauf 1');
  });

  it('l’ordre manuel se règle au clavier et à la souris, et s’enregistre', async () => {
    start();
    await click('Vide');
    for (const name of ['Compte', 'Contact', 'Devis']) await check(name);
    const select = await vi.waitFor(() => root.querySelector<HTMLSelectElement>('.picker select')!);
    select.value = 'manual';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    const order = () => [...root.querySelectorAll('.order .name')].map((n) => n.textContent);
    await vi.waitFor(() => expect(order()).toEqual(['1. Compte', '2. Contact', '3. Devis']));

    await click('Descendre Compte');
    await vi.waitFor(() => expect(order()).toEqual(['1. Contact', '2. Compte', '3. Devis']));
    await vi.waitFor(() => expect(document.activeElement).toBe(named('Descendre Compte')));
    await click('Descendre Compte');
    // En bas de la liste, ce bouton s'éteint : le focus passe à l'autre plutôt que de se perdre.
    await vi.waitFor(() => expect(document.activeElement).toBe(named('Monter Compte')));
    expect(root.querySelector('.sr[role=status]')!.textContent).toBe('Compte : place 3 sur 3');

    const rows = () => [...root.querySelectorAll('.order li')];
    vi.spyOn(Element.prototype, 'setPointerCapture').mockReturnValue(undefined);
    Element.prototype.scrollIntoView ??= () => undefined;
    // Sans mise en page dans jsdom, un pointeur au-dessus de la liste vise la première ligne.
    const pointer = (type: string) => rows()[2]!.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY: -1 }));
    pointer('pointerdown');
    await vi.waitFor(() => {
      pointer('pointermove');
      expect(rows()[0]!.getAttribute('data-drop')).toBe('before');
    });
    pointer('pointerup');
    await vi.waitFor(() => expect(order()).toEqual(['1. Compte', '2. Contact', '3. Devis']));

    await click('Descendre Contact');
    await vi.waitFor(() => expect(document.activeElement).toBe(named('Monter Contact')));
    // Cocher un élément change aussi la liste : le focus ne doit pas y retourner.
    (document.activeElement as HTMLElement).blur();
    await check('Tarif');
    await vi.waitFor(() => expect(order()).toHaveLength(4));
    expect(document.activeElement).toBe(document.body);
    await check('Tarif');
    await click('Enregistrer');
    await sees('Enregistrée');
    const [summary] = await host.surveys.list();
    const { entities } = parseSurvey(await host.surveys.load(summary!.id)).filters;
    expect([entities.order, ...entities.refs.map((r) => r.key)]).toEqual(['manual', 'account', 'quote', 'contact']);

    await check('Exclure les choisis');
    await sees("il n'y a rien à ordonner");
    expect(root.querySelector('.order')).toBeNull();
  });

  // Une enquête aussi ancienne n'a pas de GUID d'organisation : elle se copie avant de s'ouvrir.
  it('une ancienne enquête qui mélangeait les deux listes le dit à la copie', async () => {
    const survey = createSurvey('Mélangée', 'Démo', '');
    const ref = (label: string) => ({ id: label, key: label, label });
    const filters = { businessUnits: { allow: [ref('France')], deny: [ref('Lyon')] } };
    await host.surveys.save(survey.id, JSON.stringify({ ...survey, version: 2, filters }));
    start();
    await click('Copier dans cet environnement');
    await sees('Exclusions à vérifier avant d\'enregistrer : Lyon (divisions)');
    await click('Divisions');
    await sees("Retenus : 1, et rien d'autre.");
  });

  it('l’ajout depuis une app suit le mode de l’onglet', async () => {
    HTMLDialogElement.prototype.showModal ??= function () {
      this.open = true;
    };
    start();
    await click('Vide');
    await check('Exclure les choisis');
    await click('Ajouter depuis une app');
    await click('Espace Ventes');
    await sees('les entités cochées seront écartées');
    await click("Ajouter à l'enquête");
    await sees('Tout est retenu, sauf');
    expect((await field('Compte')).checked).toBe(true);
  });

  it('le regroupement par sitemap demande une enquête qui en vient', async () => {
    HTMLDialogElement.prototype.showModal ??= function () {
      this.open = true;
    };
    const option = () => root.querySelector<HTMLOptionElement>('.graph-options option[value=siteMap]')!;
    start();
    await click('Vide');
    await check('Compte');
    await click('Afficher le graphe');
    await vi.waitFor(() => expect(option().disabled).toBe(true));
    expect(option().textContent).toContain('sans app ni sitemap');

    await click('Filtres');
    await click('Ajouter depuis une app');
    await click('Espace Ventes');
    await click("Ajouter à l'enquête");
    await click('Afficher le graphe');
    await vi.waitFor(() => expect(option().disabled).toBe(false));
    const select = option().closest('select')!;
    select.value = 'siteMap';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(async () => {
      await click('Graphviz DOT');
      expect(exported[exported.length - 1]!.content).toContain('label="Ventes › Clients"');
    });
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
      s.filters.entities.refs = [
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

describe('environnements', () => {
  const foreign = (s: Survey) => {
    s.name = 'Venue de recette';
    s.origin = { ...s.origin, environment: 'Recette', url: 'https://demo.example/recette', organizationId: OTHER_ORGANIZATION };
  };
  const panel = () => root.querySelector('details.elsewhere') as HTMLDetailsElement | null;
  const saved = async (id: string) => parseSurvey(await host.surveys.load(id));

  /** Démo dont on peut changer l'organisation, comme un changement de connexion dans XrmToolBox. */
  function switchable() {
    const demo = createDemoGateway();
    let organizationId = DEMO_ORGANIZATION;
    let notify: () => void = () => undefined;
    const gateway: Partial<DataverseGateway> = {
      onConnectionChanged: (listener) => {
        notify = listener;
        return () => undefined;
      },
      fetchAll: async (xml) => {
        const rows = await demo.fetchAll(xml);
        return xml.includes('<entity name="organization">')
          ? rows.map((row) => ({ ...row, organizationid: organizationId }))
          : rows;
      },
    };
    const connectTo = (id: string) => {
      organizationId = id;
      notify();
    };
    return { gateway, connectTo };
  }

  it('range à part, dans un volet fermé, ce qui ne porte pas le GUID de cet environnement', async () => {
    await store((s) => {
      s.name = 'Autre URL';
      s.origin.url = 'https://demo.example/alias';
    });
    await store(foreign);
    await store((s) => {
      s.name = 'Sans GUID';
      s.origin.organizationId = '';
    });
    start();
    await sees('Autres environnements (2)');
    expect(panel()!.open).toBe(false);
    const names = [...panel()!.querySelectorAll('tbody th')].map((th) => th.textContent);
    expect(names.sort()).toEqual(['Sans GUID', 'Venue de recette']);
    // Seule celle d'ici s'ouvre ; les autres se copient, s'exportent ou se suppriment.
    expect(panel()!.querySelector('button.link')).toBeNull();
    expect(named('Autre URL')).toBeDefined();
    const actions = [...panel()!.querySelectorAll('tbody tr:first-child button')].map((b) => b.textContent);
    expect(actions).toEqual(['Copier dans cet environnement', 'Exporter', 'Supprimer']);
  });

  it('copie dans cet environnement, signale l’introuvable et ne touche pas à l’originale', async () => {
    const original = await store((s) => {
      foreign(s);
      s.filters.entities.refs = [{ id: 'autre_table', key: 'autre_table', label: 'Table disparue' }];
    });
    const json = await host.surveys.load(original.id);
    start();
    await click('Copier dans cet environnement');
    await sees('Table disparue (entités)');
    expect(await host.surveys.list()).toHaveLength(1);

    await click('Enregistrer');
    await vi.waitFor(async () => expect(await host.surveys.list()).toHaveLength(2));
    const copy = (await host.surveys.list()).find((s) => s.id !== original.id)!;
    expect((await saved(copy.id)).origin).toMatchObject({
      environment: 'Démo',
      url: 'https://demo.example',
      organizationId: DEMO_ORGANIZATION,
    });
    expect(await host.surveys.load(original.id)).toBe(json);
  });

  it('un JSON importé d’ailleurs devient une copie d’ici', async () => {
    const survey = createSurvey('Importée', 'Recette', 'https://demo.example/recette');
    survey.origin.organizationId = OTHER_ORGANIZATION;
    importJson.mockResolvedValue(serializeSurvey(survey));
    start();
    await click('Importer un JSON');
    await click('Enregistrer');
    await vi.waitFor(async () => expect(await host.surveys.list()).toHaveLength(1));
    const [summary] = await host.surveys.list();
    expect(summary!.id).not.toBe(survey.id);
    expect(summary).toMatchObject({ name: 'Importée', environment: 'Démo', organizationId: DEMO_ORGANIZATION });
  });

  it('sans environnement lu, rien n’est réparti ni ouvrable', async () => {
    await store(foreign);
    start({ getContext: async () => ({ connected: false, environment: '', url: '', version: '', userId: null }) });
    await sees('Venue de recette');
    expect(panel()).toBeNull();
    expect(named('Venue de recette')!.disabled).toBe(true);
    expect(named('Modifier')!.disabled).toBe(true);
  });

  it('au changement de connexion, la liste se répartit à nouveau et une enquête intacte se referme', async () => {
    await store();
    const { gateway, connectTo } = switchable();
    start(gateway);
    await click('Modifier');
    await sees('Actions étudiées');
    connectTo(OTHER_ORGANIZATION);
    await sees('Autres environnements (1)');
    expect(named('Enquêtes')).toBeUndefined();
  });

  it('au changement de connexion, une enquête modifiée continue en copie, sans écraser l’originale', async () => {
    const original = await store();
    const json = await host.surveys.load(original.id);
    const { gateway, connectTo } = switchable();
    start(gateway);
    await click('Modifier');
    await check('Compte');
    connectTo(OTHER_ORGANIZATION);
    await sees('continue dans une copie non enregistrée');
    await click('Enregistrer');
    await vi.waitFor(async () => expect(await host.surveys.list()).toHaveLength(2));
    const copy = (await host.surveys.list()).find((s) => s.id !== original.id)!;
    expect((await saved(copy.id)).filters.entities.refs.map((r) => r.id)).toEqual(['account']);
    expect(copy.organizationId).toBe(OTHER_ORGANIZATION);
    expect(await host.surveys.load(original.id)).toBe(json);
  });
});

describe('pages d’un onglet', () => {
  const name = (index: number) => `Table ${String(index).padStart(3, '0')}`;
  const names = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => name(from + i));
  /** 120 tables, donc trois pages : 50, 50 et 20. */
  const open = async () => {
    const [model] = await host.gateway.getEntities();
    const tables = names(1, 120).map((displayName, i) => {
      const logicalName = `demo_${i + 1}`;
      return { ...model!, logicalName, displayName, names: { 1036: displayName }, metadataId: logicalName };
    });
    start({ getEntities: async () => tables });
    await click('Vide');
    await sees('Page 1 sur 3 · 120 résultats');
  };
  const rows = () => [...root.querySelectorAll('.choices .name')].map((n) => n.firstChild!.textContent);
  const search = async (text: string) => {
    const input = root.querySelector<HTMLInputElement>('.picker input[type=search]')!;
    input.value = text;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };
  const status = () => root.querySelector('.picker span[role=status]')!;

  it('se parcourent au clavier, sans perdre le focus au bout, et la zone annoncée reste la même', async () => {
    await open();
    const announced = status();
    expect(rows()).toEqual(names(1, 50));
    expect(named('Page précédente')!.disabled).toBe(true);
    expect(named('Page suivante')!.closest('nav')!.getAttribute('aria-label')).toBe('Pages de la liste : Entités');

    await click('Page suivante');
    await sees('Page 2 sur 3 · 120 résultats');
    expect(rows()).toEqual(names(51, 100));
    await vi.waitFor(() => expect(document.activeElement).toBe(named('Page suivante')));
    await click('Page suivante');
    await sees('Page 3 sur 3');
    expect(rows()).toEqual(names(101, 120));
    expect(named('Page suivante')!.disabled).toBe(true);
    await vi.waitFor(() => expect(document.activeElement).toBe(named('Page précédente')));

    await search('Table 00');
    await sees('9 résultats');
    expect(named('Page suivante')).toBeUndefined();
    await search('introuvable');
    await vi.waitFor(() => expect(status().textContent).toBe('Aucun résultat.'));
    expect(status()).toBe(announced);
  });

  it('cocher garde la page, et les choix restent d’une page à l’autre', async () => {
    await open();
    await check('Table 001');
    await click('Page suivante');
    await check('Table 051');
    await sees("Retenus : 2, et rien d'autre.");
    await sees('Page 2 sur 3');
    await check('Exclure les choisis');
    await sees('Tout est retenu, sauf 2.');
    await sees('Page 2 sur 3');
    expect((await field('Table 051')).checked).toBe(true);
    await click('Page précédente');
    expect((await field('Table 001')).checked).toBe(true);
  });

  it('une recherche ou un filtre ramène à la première page', async () => {
    await open();
    await click('Page suivante');
    await sees('Page 2 sur 3');
    // Assez large pour garder plusieurs pages : une page seulement bornée resterait la deuxième.
    await search('Table');
    await sees('Page 1 sur 3');
    await click('Choisir les 120 trouvés');
    await click('Page suivante');
    await sees('Page 2 sur 3');
    await check('Choisis seulement');
    await sees('Page 1 sur 3');
  });

  it('« Choisir les N trouvés » porte sur toutes les pages', async () => {
    await open();
    await search('Table 0');
    await sees('Page 1 sur 2 · 99 résultats');
    await click('Page suivante');
    await click('Choisir les 99 trouvés');
    await sees("Retenus : 99, et rien d'autre.");
    await click('Enregistrer');
    await sees('Enregistrée');
    const [summary] = await host.surveys.list();
    const { refs } = parseSurvey(await host.surveys.load(summary!.id)).filters.entities;
    expect(refs.map((r) => r.label).sort()).toEqual(names(1, 99));
  });

  it('décocher le dernier élément de la dernière page montre la précédente', async () => {
    await open();
    await search('Table 0');
    await click('Choisir les 99 trouvés');
    await search('Table 100');
    await click('Choisir le seul trouvé');
    await search('Table 101');
    await click('Choisir le seul trouvé');
    await search('');
    await check('Choisis seulement');
    await sees('Page 1 sur 3 · 101 résultats');
    await click('Page suivante');
    await click('Page suivante');
    await vi.waitFor(() => expect(rows()).toEqual(['Table 101']));
    await check('Table 101');
    await sees('Page 2 sur 2 · 100 résultats');
    expect(rows()).toEqual(names(51, 100));
  });
});

describe('vues Dynamics', () => {
  const open = async (tab: string, gateway: Partial<DataverseGateway> = {}) => {
    start(gateway);
    await click('Vide');
    await click(tab);
  };
  const select = async () => {
    const list = (await field('Vue')) as unknown as HTMLSelectElement;
    await vi.waitFor(() => expect(list.disabled).toBe(false));
    return list;
  };
  const choose = async (name: string) => {
    const list = await select();
    list.value = [...list.options].find((o) => o.textContent === name)!.value;
    list.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const rows = () => [...root.querySelectorAll('.choices .name')].map((n) => n.firstChild!.textContent);
  const search = (text: string) => {
    const input = root.querySelector<HTMLInputElement>('.picker input[type=search]')!;
    input.value = text;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };
  /** Laisse les vues se lister, mais tient leur exécution. */
  const held = () => {
    const { fetchAll } = host.gateway;
    const calls: { resolve(): void; reject(error: Error): void }[] = [];
    const gateway: Partial<DataverseGateway> = {
      fetchAll: (xml) =>
        // Seule l'exécution d'une vue ne demande que l'identifiant.
        /<entity name="systemuser"><attribute name="systemuserid"\/><filter/.test(xml)
          ? new Promise((resolve, reject) => calls.push({ resolve: () => resolve(fetchAll(xml)), reject }))
          : fetchAll(xml),
    };
    return { gateway, calls };
  };

  it('se proposent en deux groupes, dans les seuls onglets des utilisateurs et des équipes', async () => {
    await open('Utilisateurs');
    const groups = [...(await select()).querySelectorAll('optgroup')];
    expect(groups.map((g) => [g.label, g.textContent])).toEqual([
      ['Vues système', 'Utilisateurs actifs'],
      ['Vues personnelles', 'Équipe de Sofia Benali'],
    ]);
    await click('Équipes');
    await vi.waitFor(async () => expect((await select()).textContent).toBe('Aucune vueÉquipes de sécurité Entra ID'));
    await click('Rôles');
    await vi.waitFor(() => expect(root.querySelector('.picker optgroup')).toBeNull());
  });

  it('réduit la liste, se combine avec la recherche, et se retire', async () => {
    await open('Utilisateurs');
    await sees('35 résultats');
    await choose('Équipe de Sofia Benali');
    await sees('9 dans la vue');
    expect(rows()).toEqual(Array.from({ length: 9 }, (_, i) => `Commercial Paris ${i + 1}`));
    search('paris 3');
    await vi.waitFor(() => expect(rows()).toEqual(['Commercial Paris 3']));
    await sees('9 dans la vue');
    search('');
    await choose('Aucune vue');
    await sees('35 résultats');
    expect(root.textContent).not.toContain('dans la vue');
  });

  it('« Choisir les N trouvés » prend toute la vue, pages non affichées comprises, et l’enquête n’en garde que les choix', async () => {
    const people = await host.gateway.fetchAll(
      '<fetch><entity name="systemuser"><attribute name="systemuserid"/><attribute name="fullname"/>' +
        '<attribute name="domainname"/><attribute name="businessunitid"/><attribute name="isdisabled"/></entity></fetch>',
    );
    const many = Array.from({ length: 120 }, (_, i) => ({ ...people[0]!, systemuserid: `u${i}`, fullname: `Personne ${i}` }));
    const { fetchAll } = host.gateway;
    await open('Utilisateurs', {
      fetchAll: async (xml) => (xml.includes('<entity name="systemuser">') ? (xml.includes('<filter') ? many.slice(0, 80) : many) : fetchAll(xml)),
    });
    await sees('Page 1 sur 3 · 120 résultats');
    await click('Page suivante');
    await choose('Utilisateurs actifs');
    await sees('Page 1 sur 2 · 80 résultats');
    await click('Choisir les 80 trouvés');
    await sees("Retenus : 80, et rien d'autre.");
    await click('Enregistrer');
    await sees('Enregistrée');
    const [summary] = await host.surveys.list();
    const json = await host.surveys.load(summary!.id);
    expect(parseSurvey(json).filters.users.refs).toHaveLength(80);
    expect(json).not.toContain('Utilisateurs actifs');
  });

  it('tant que la vue n’a pas répondu, ou si elle échoue, la liste entière ne passe pas pour son résultat', async () => {
    const { gateway, calls } = held();
    await open('Utilisateurs', gateway);
    await choose('Utilisateurs actifs');
    await sees('Lecture de la vue…');
    expect(rows()).toEqual([]);
    expect(named('Choisir')).toBeUndefined();
    expect(root.textContent).not.toContain('Aucun résultat.');
    calls[0]!.reject(new Error('Délai dépassé'));
    await sees('Vue illisible : Délai dépassé');
    expect(rows()).toEqual([]);
    await click('Réessayer');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    calls[1]!.resolve();
    await sees('34 dans la vue');
    expect(root.textContent).not.toContain('Vue illisible');
  });

  it('la réponse d’une vue quittée entre-temps est ignorée', async () => {
    const { gateway, calls } = held();
    await open('Utilisateurs', gateway);
    await choose('Utilisateurs actifs');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await choose('Équipe de Sofia Benali');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    calls[1]!.resolve();
    await sees('9 dans la vue');
    calls[0]!.resolve();
    await new Promise((r) => setTimeout(r, 20));
    expect(rows()).toHaveLength(9);
  });
});

describe('utilisateurs d’application', () => {
  const HIDE = 'Masquer les utilisateurs dont le nom commence par « # »';
  const HASH = '# Synchronisation';
  const open = async () => {
    start();
    await click('Vide');
    await click('Utilisateurs');
    await sees('35 résultats');
  };
  const rows = () => [...root.querySelectorAll('.choices .name')].map((n) => n.firstChild!.textContent!.trim());
  const search = (text: string) => {
    const input = root.querySelector<HTMLInputElement>('.picker input[type=search]')!;
    input.value = text;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };
  const notice = () => root.querySelector('.picker .notice')?.textContent;

  it('la case, décochée au départ et propre à cet onglet, ne masque que les noms en « # »', async () => {
    await open();
    expect((await field(HIDE)).checked).toBe(false);
    expect(rows()).toContain(HASH);
    await check(HIDE);
    await sees('34 résultats');
    expect(rows()).not.toContain(HASH);
    expect(rows()).toContain('Connecteur ERP');
    await check(HIDE);
    await sees('35 résultats');
    await click('Équipes');
    await vi.waitFor(() => expect(root.textContent).not.toContain(HIDE));
  });

  it('se combine avec la vue et la recherche, et « Choisir les N trouvés » ne prend pas les masqués', async () => {
    await open();
    const views = (await field('Vue')) as unknown as HTMLSelectElement;
    await vi.waitFor(() => expect(views.disabled).toBe(false));
    views.value = [...views.options].find((o) => o.textContent === 'Utilisateurs actifs')!.value;
    views.dispatchEvent(new Event('change', { bubbles: true }));
    await sees('Choisir les 34 trouvés');
    await check(HIDE);
    await sees('Choisir les 33 trouvés');
    search('synchro');
    await vi.waitFor(() => expect(rows()).toEqual([]));
    expect(named('Choisir')).toBeUndefined();
    search('');
    await click('Choisir les 33 trouvés');
    await sees("Retenus : 33, et rien d'autre.");
    expect(root.textContent).not.toContain('masqué');
    await check(HIDE);
    expect((await field(HASH)).checked).toBe(false);
  });

  it('masquer ramène à la première page', async () => {
    const { fetchAll } = host.gateway;
    start({
      fetchAll: async (xml) => {
        const found = await fetchAll(xml);
        if (!xml.includes('<entity name="systemuser">')) return found;
        return Array.from({ length: 120 }, (_, i) => ({ ...found[0]!, systemuserid: `u${i}`, fullname: `${i < 10 ? '# ' : ''}Compte ${i}` }));
      },
    });
    await click('Vide');
    await click('Utilisateurs');
    await click('Page suivante');
    await sees('Page 2 sur 3 · 120 résultats');
    await check(HIDE);
    await sees('Page 1 sur 3 · 110 résultats');
  });

  it('un choisi masqué reste choisi et signalé, dans les deux modes', async () => {
    await open();
    await check(HASH);
    expect(root.textContent).not.toContain('masqué');
    await check(HIDE);
    await sees('1 choisi est masqué');
    await sees("Retenus : 1, et rien d'autre.");
    await check('Exclure les choisis');
    await sees('Tout est retenu, sauf 1.');
    expect(root.textContent).toContain('1 choisi est masqué');
    await check(HIDE);
    await vi.waitFor(() => expect(root.textContent).not.toContain('masqué'));
    expect((await field(HASH)).checked).toBe(true);
  });

  it('un choisi que le graphe écarte est signalé, avec ou sans « # », sauf si l’option le montre ou s’il est exclu', async () => {
    await open();
    await check('Nadia Ferrand');
    await sees('Retenus : 1');
    expect(notice()).toBeUndefined();
    await check('Connecteur ERP');
    await vi.waitFor(() => expect(notice()).toContain("1 choisi est un utilisateur d'application, absent du graphe"));
    await check(HASH);
    await vi.waitFor(() => expect(notice()).toContain("2 choisis sont des utilisateurs d'application, absents du graphe"));
    await check('Exclure les choisis');
    await vi.waitFor(() => expect(notice()).toBeUndefined());
    await check('Inclure seulement');
    await vi.waitFor(() => expect(notice()).toBeDefined());
    await check("Utilisateurs d'application");
    await vi.waitFor(() => expect(notice()).toBeUndefined());
  });
});

describe('liens entre entités', () => {
  // Absent de jsdom, qui n'a pas de mise en page.
  beforeEach(() => void (Element.prototype.scrollIntoView ??= () => undefined));
  const type = async (label: string, value: string) => {
    const input = await field(label);
    input.value = value;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };
  const rows = () => [...root.querySelectorAll('.picker tbody tr')].map((r) => r.textContent!);
  const saved = async (id: string) => parseSurvey(await host.surveys.load(id)).links;
  const options = () => [...root.querySelectorAll<HTMLElement>('[role=option]')];
  /** Cherche dans le champ, puis clique la ligne de ce nom logique. */
  const choose = async (label: string, key: string, search = key) => {
    await type(label, search);
    const option = await vi.waitFor(() => {
      const found = options().find((o) => o.querySelector('small')!.textContent === key);
      if (!found) throw new Error(`Entité « ${key} » absente de la liste`);
      return found;
    });
    option.click();
    await vi.waitFor(() => expect(options()).toEqual([]));
  };

  it('se retirent, se remettent, s’ajoutent, et s’enregistrent par nom logique', async () => {
    const { id } = await store((s) => void (s.links.added = [{ main: 'account', linked: 'absente_ici' }]));
    start();
    await click('Modifier');
    await click('Liens entre entités');
    await vi.waitFor(() => expect(rows()).toHaveLength(2));
    await sees('Un lien ajouté vise une table absente');

    await click('Retirer le lien entre Devis et Ligne de devis');
    await vi.waitFor(() => expect(rows()[0]).toContain('Par défaut, retiré'));
    await choose('Principale', 'account', 'COMPT');
    await choose('Liée', 'demo_visite');
    expect((await field('Liée')).value).toBe('Visite commerciale (demo_visite)');
    await click('Lier');
    await vi.waitFor(() => expect(rows().join()).toContain('Visite commerciale demo_visiteAjouté'));
    expect([(await field('Principale')).value, (await field('Liée')).value]).toEqual(['Compte (account)', '']);
    await click('Enregistrer');
    await vi.waitFor(async () =>
      expect(await saved(id)).toEqual({
        added: [
          { main: 'account', linked: 'absente_ici' },
          { main: 'account', linked: 'demo_visite' },
        ],
        removed: [{ main: 'quote', linked: 'quotedetail' }],
      }),
    );

    await click('Remettre le lien entre Devis et Ligne de devis');
    await vi.waitFor(() => expect(rows().join()).not.toContain('retiré'));
    await click('Revenir aux liens par défaut');
    await vi.waitFor(() => expect(rows()).toHaveLength(2));
    await click('Enregistrer');
    await vi.waitFor(async () => expect(await saved(id)).toEqual({ added: [], removed: [] }));
  });

  it('refuse un lien inutile, et dit pourquoi', async () => {
    await store();
    start();
    await click('Modifier');
    await click('Liens entre entités');
    await choose('Principale', 'quotedetail');
    await choose('Liée', 'quote');
    await sees('déjà liées');
    expect(named('Lier')!.disabled).toBe(true);
    await choose('Liée', 'quotedetail');
    await sees('liée à elle-même');
    await type('Liée', 'inconnue');
    await sees('Choisir deux entités');
    await sees('Aucun résultat');
  });

  describe('liste de recherche', () => {
    const openTab = async (gateway: Partial<DataverseGateway> = {}) => {
      await store();
      start(gateway);
      await click('Modifier');
      await click('Liens entre entités');
      return field('Principale');
    };
    /** Rend faux si la page a gardé la touche pour elle : Entrée ne valide alors pas le formulaire. */
    const press = (input: HTMLElement, key: string) =>
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const activeKey = (input: HTMLElement) =>
      document.getElementById(input.getAttribute('aria-activedescendant') ?? '')?.querySelector('small')!.textContent;

    it('un clic montre toutes les entités, un clic ailleurs la ferme', async () => {
      const input = await openTab();
      expect(root.querySelector('.picker datalist')).toBeNull();
      expect(input.getAttribute('aria-expanded')).toBe('false');
      input.focus();
      expect(options()).toEqual([]);
      input.click();
      await vi.waitFor(() => expect(options().length).toBeGreaterThan(5));
      expect(input.getAttribute('aria-expanded')).toBe('true');
      expect(document.getElementById(input.getAttribute('aria-controls')!)!.getAttribute('role')).toBe('listbox');
      const names = options().map((o) => o.firstChild!.textContent!);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
      input.blur();
      await vi.waitFor(() => expect(options()).toEqual([]));
    });

    it('appuyer sur la liste laisse le focus au champ', async () => {
      const input = await openTab();
      input.focus();
      input.click();
      await vi.waitFor(() => expect(options()).not.toEqual([]));
      expect(options()[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))).toBe(false);
    });

    it('se parcourt au clavier, sans boucler, et Entrée choisit sans valider le formulaire', async () => {
      const input = await openTab();
      input.focus();
      press(input, 'ArrowDown');
      await vi.waitFor(() => expect(activeKey(input)).toBeTruthy());
      const keys = options().map((o) => o.querySelector('small')!.textContent);
      expect(activeKey(input)).toBe(keys[0]);
      press(input, 'ArrowDown');
      await vi.waitFor(() => expect(activeKey(input)).toBe(keys[1]));
      press(input, 'ArrowUp');
      await vi.waitFor(() => expect(activeKey(input)).toBe(keys[0]));
      press(input, 'ArrowUp');
      press(input, 'ArrowDown');
      await vi.waitFor(() => expect(activeKey(input)).toBe(keys[1]));

      await type('Principale', 'devis');
      await vi.waitFor(() => expect(activeKey(input)).toBe('quote'));
      expect(press(input, 'Enter')).toBe(false);
      await vi.waitFor(() => expect(input.value).toBe('Devis (quote)'));
      expect(options()).toEqual([]);
      // Le nom est sélectionné : reprendre la saisie le remplace.
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]);
      // Liste fermée, Entrée revient au formulaire.
      expect(press(input, 'Enter')).toBe(true);
    });

    it('Échap ferme la liste et garde la saisie', async () => {
      const input = await openTab();
      await type('Principale', 'devis');
      await vi.waitFor(() => expect(options()).not.toEqual([]));
      press(input, 'Escape');
      await vi.waitFor(() => expect(options()).toEqual([]));
      expect(input.value).toBe('devis');
    });

    it('dessine une longue liste par morceaux, et cherche dans toute la liste', async () => {
      const directory = await host.gateway.getEntities();
      const model = directory.find((e) => e.logicalName === 'account')!;
      const many = Array.from({ length: 120 }, (_, i) => ({ ...model, logicalName: `demo_t${i}`, displayName: 'Copie' }));
      const input = await openTab({ getEntities: async () => [...directory, ...many] });
      input.click();
      await vi.waitFor(() => expect(options()).toHaveLength(50));
      expect(Number(options()[0]!.getAttribute('aria-setsize'))).toBeGreaterThan(120);
      for (let i = 0; i <= 50; i++) {
        press(input, 'ArrowDown');
        const reached = () => expect(input.getAttribute('aria-activedescendant')).toMatch(new RegExp(`-${i}$`));
        await vi.waitFor(reached, { interval: 1 });
      }
      expect(options()).toHaveLength(100);
      // jsdom donne zéro à toutes les hauteurs : la fin de la liste est toujours proche.
      root.querySelector('[role=listbox]')!.dispatchEvent(new Event('scroll'));
      await vi.waitFor(() => expect(options().length).toBeGreaterThan(100));
      await choose('Principale', 'demo_t119');
      expect(input.value).toBe('Copie (demo_t119)');
    });
  });

  describe('import des relations', () => {
    const VISIT = 'Lier Compte et Visite commerciale';
    const LINES = 'Lier Devis et Ligne de devis';
    const dialog = () => root.querySelector('dialog');
    const boxes = () => [...root.querySelectorAll<HTMLInputElement>('dialog tbody input')];
    const box = (name: string) => boxes().find((b) => b.getAttribute('aria-label') === name);
    const offered = () => boxes().map((b) => b.getAttribute('aria-label')!.replace(/^Lier /, ''));
    const open = async (configure: (s: Survey) => void = () => undefined, gateway: Partial<DataverseGateway> = {}) => {
      HTMLDialogElement.prototype.showModal ??= function () {
        this.open = true;
      };
      HTMLDialogElement.prototype.close ??= function () {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      };
      const survey = await store(configure);
      start(gateway);
      await click('Modifier');
      await click('Liens entre entités');
      await click('Importer les relations');
      return survey;
    };
    const entities = (mode: 'include' | 'exclude', ...names: string[]) => (s: Survey) =>
      void (s.filters.entities = { mode, order: 'auto', refs: names.map((id) => ({ id, key: id, label: id })) });

    it('ajoute les relations cochées, rétablit un lien retiré, et l’enregistre', async () => {
      const { id } = await open((s) => void (s.links.removed = [{ main: 'quote', linked: 'quotedetail' }]));
      await vi.waitFor(() => expect(offered()).toHaveLength(9));
      expect(boxes().some((b) => b.checked)).toBe(false);
      expect(named('Ajouter 0 lien')!.disabled).toBe(true);
      expect(box(LINES)!.closest('tr')!.textContent).toContain('Par défaut, retiré');
      expect(box(VISIT)!.closest('tr')!.textContent).toContain('demo_comptefactureid, demo_compteid');

      box(VISIT)!.click();
      box(LINES)!.click();
      await click('Ajouter 2 liens');
      await vi.waitFor(() => expect(dialog()).toBeNull());
      await vi.waitFor(() => expect(rows().join()).toContain('Visite commerciale demo_visiteAjouté'));
      await click('Enregistrer');
      await vi.waitFor(async () =>
        expect(await saved(id)).toEqual({ added: [{ main: 'account', linked: 'demo_visite' }], removed: [] }),
      );

      // Au second import, les mêmes couples sont signalés et ne se cochent plus.
      await click('Importer les relations');
      await vi.waitFor(() => expect(box(VISIT)!.disabled).toBe(true));
      expect(box(VISIT)!.closest('tr')!.textContent).toContain('Déjà liées');
      expect(box(LINES)!.disabled).toBe(true);
    });

    it('un couple lié dans l’autre sens est déjà lié', async () => {
      await open((s) => void (s.links.added = [{ main: 'demo_visite', linked: 'account' }]));
      await vi.waitFor(() => expect(box(VISIT)!.disabled).toBe(true));
    });

    it.each([
      ['include', ['account', 'demo_visite', 'task'], ['Compte et Tâche', 'Compte et Visite commerciale']],
      ['exclude', ['account', 'task'], ['Devis et Ligne de devis']],
    ] as const)('suit l’onglet des entités : %s', async (mode, names, expected) => {
      await open(entities(mode, ...names));
      await vi.waitFor(() => expect(offered()).toEqual(expected));
    });

    it('« tout cocher » suit la recherche, qui ne décoche rien', async () => {
      await open();
      await vi.waitFor(() => expect(offered()).toHaveLength(9));
      const search = root.querySelector<HTMLInputElement>('dialog input[type=search]')!;
      const find = (text: string) => {
        search.value = text;
        search.dispatchEvent(new InputEvent('input', { bubbles: true }));
      };
      find('regardingobjectid');
      await vi.waitFor(() => expect(offered()).toHaveLength(6));
      await click('Tout cocher');
      await vi.waitFor(() => expect(boxes().every((b) => b.checked)).toBe(true));
      find('demo_visite');
      await vi.waitFor(() => expect(offered()).toEqual(['Compte et Visite commerciale']));
      expect(named('Ajouter 6 liens')).toBeDefined();
      find('regardingobjectid');
      await click('Tout décocher');
      await vi.waitFor(() => expect(named('Ajouter 0 lien')!.disabled).toBe(true));
    });

    describe('relations natives', () => {
      const HIDE = 'Masquer les relations natives';

      it('la case les masque sans relire, et une ligne cochée puis cachée s’ajoute quand même', async () => {
        const getRelationships = vi.fn(createDemoGateway().getRelationships);
        const { id } = await open(undefined, { getRelationships });
        await vi.waitFor(() => expect(offered()).toHaveLength(9));
        expect(((await field(HIDE)) as HTMLInputElement).checked).toBe(false);
        box('Lier Compte et Tâche')!.click();
        await check(HIDE);
        await vi.waitFor(() => expect(offered()).toEqual(['Compte et Visite commerciale']));
        expect(named('Ajouter 1 lien')).toBeDefined();
        await click('Tout cocher');
        await click('Ajouter 2 liens');
        await vi.waitFor(() => expect(dialog()).toBeNull());
        expect(getRelationships).toHaveBeenCalledTimes(1);
        await click('Enregistrer');
        await vi.waitFor(async () =>
          expect((await saved(id)).added).toEqual([
            { main: 'account', linked: 'task' },
            { main: 'account', linked: 'demo_visite' },
          ]),
        );

        await click('Importer les relations');
        await vi.waitFor(() => expect(offered()).toHaveLength(9));
        expect(((await field(HIDE)) as HTMLInputElement).checked).toBe(false);
      });

      it('un couple mixte ne nomme que ses colonnes personnalisées, et s’ajoute dans le sens affiché', async () => {
        const cascade = { assign: 'Cascade', delete: null, reparent: null, share: null, unshare: null };
        const { id } = await open(undefined, {
          getRelationships: async () => [
            { referencing: 'contact', attribute: 'parentcustomerid', referenced: 'account', custom: false, cascade },
            { referencing: 'account', attribute: 'demo_parrainid', referenced: 'contact', custom: true, cascade },
          ],
        });
        await vi.waitFor(() => expect(offered()).toEqual(['Compte et Contact']));
        box('Lier Compte et Contact')!.click();
        await check(HIDE);
        await vi.waitFor(() => expect(offered()).toEqual(['Contact et Compte']));
        const line = box('Lier Contact et Compte')!;
        expect(line.checked).toBe(true);
        expect(line.closest('tr')!.textContent).toContain('demo_parrainid');
        expect(line.closest('tr')!.textContent).not.toContain('parentcustomerid');
        await click('Ajouter 1 lien');
        await click('Enregistrer');
        await vi.waitFor(async () => expect((await saved(id)).added).toEqual([{ main: 'contact', linked: 'account' }]));
      });

      it('dit quand il n’en reste aucune, et la case reste là', async () => {
        await open(entities('include', 'account', 'task'));
        await vi.waitFor(() => expect(offered()).toEqual(['Compte et Tâche']));
        await check(HIDE);
        await sees('Aucune relation parentale personnalisée');
        expect(offered()).toEqual([]);
        await check(HIDE);
        await vi.waitFor(() => expect(offered()).toEqual(['Compte et Tâche']));
        expect(root.textContent).not.toContain('Aucune relation parentale personnalisée');
      });
    });

    it('dit quand il n’y a aucune relation', async () => {
      await open(entities('include', 'product', 'demo_region'));
      await sees('Aucune relation parentale entre les entités retenues');
    });

    it('dit quand la lecture échoue, et recommence', async () => {
      const demo = createDemoGateway();
      const getRelationships = vi.fn(demo.getRelationships).mockRejectedValueOnce(new Error('Droit manquant'));
      await open(undefined, { getRelationships });
      await sees('Droit manquant');
      await click('Réessayer');
      await vi.waitFor(() => expect(offered()).toHaveLength(9));
      expect(root.textContent).not.toContain('Droit manquant');
    });

    it('des centaines de relations se lisent page par page, dans le dialogue puis dans les liens', async () => {
      const demo = createDemoGateway();
      const model = (await demo.getEntities())[0]!;
      const extra = Array.from({ length: 120 }, (_, i) => `demo_t${String(i).padStart(3, '0')}`);
      await open(undefined, {
        getEntities: async () => [
          ...(await demo.getEntities()),
          ...extra.map((name) => ({ ...model, logicalName: name, displayName: name, names: {}, metadataId: name })),
        ],
        getRelationships: async () => {
          const cascade = { assign: 'Cascade', delete: null, reparent: null, share: null, unshare: null };
          return extra.map((referencing) => ({ referencing, attribute: 'x', referenced: 'account', custom: true, cascade }));
        },
      });
      await sees('Page 1 sur 3 · 120 résultats');
      expect(boxes()).toHaveLength(50);
      await click('Page suivante');
      await sees('Page 2 sur 3');
      await check('Masquer les relations natives');
      await sees('Page 1 sur 3 · 120 résultats');
      await click('Tout cocher');
      await click('Ajouter 120 liens');
      await vi.waitFor(() => expect(dialog()).toBeNull());
      // Les liens fournis dont les deux tables sont dans la démo s'y ajoutent.
      await vi.waitFor(() => expect(rows()).toHaveLength(50));
      await sees('Page 1 sur 3 · 122 résultats');
    });
  });
});

describe('graphe', () => {
  const choose = (s: Survey) => {
    s.filters.entities.refs = [{ id: 'account', key: 'account', label: 'Compte' }];
    s.filters.privileges.refs = [{ id: '?', key: 'prvExportToExcel', label: 'Exporter vers Excel' }];
  };

  it("explique d'où vient un privilège divers", async () => {
    await store(choose);
    start();
    await click('Enquête test');
    await sees('utilisateurs retenus');
    await find('Exporter vers Excel');
    await sees('Qui le détient');
    expect(root.querySelector('.details')!.textContent).toContain('prvExportToExcel');
    await click('Claire Dumas, Détenu');
    await comesBy('Équipe Direction', 'Rôle Lecture globale');
    await comesBy('Attribution directe', 'Rôle Responsable des ventes');
  });

  it('masquer les équipes s’enregistre, et le graphe comme la fiche disent ce qui manque', async () => {
    const { id } = await store(choose);
    start();
    await click('Modifier');
    const option = await field('Ne pas afficher les équipes');
    expect(option.checked).toBe(false);
    expect(option.getAttribute('aria-describedby')).toBeNull();
    option.click();
    await vi.waitFor(() => {
      const note = document.getElementById(option.getAttribute('aria-describedby') ?? '');
      expect(note?.textContent).toBe('Les rôles hérités des équipes sont ignorés dans le graphe.');
    });
    await click('Enregistrer');
    await vi.waitFor(async () => expect(parseSurvey(await host.surveys.load(id)).options.hideTeams).toBe(true));

    await click('Afficher le graphe');
    await sees('utilisateurs retenus');
    expect(drawn.layout!.headers.map((h) => h.kind)).toEqual(['user', 'role', 'entity', 'privilege']);
    expect(root.querySelector('.status')!.textContent).toContain('Équipes masquées');
    await find('Exporter vers Excel');
    await click('Claire Dumas, Détenu');
    await comesBy('Équipe Direction', 'Rôle Lecture globale');
    await sees('Un de ces chemins est masqué dans le graphe');
    await find('Claire Dumas');
    await sees('masquées dans le graphe');
  });

  it('sans aucun rôle direct, le graphe vide rappelle que les équipes sont masquées', async () => {
    await store((s) => {
      s.options.hideTeams = true;
      s.filters.users.refs = [{ id: '?', key: 'technicien.1@demo.example', label: 'Technicien 1' }];
    });
    start();
    await click('Enquête test');
    await sees("Le seul utilisateur retenu n'a pas de droit affichable");
    await sees('Équipes masquées');
  });

  it('une table de lignes dit d’où viennent ses droits, et ce qui reste indéterminé', async () => {
    await store((s) => {
      s.filters.entities.refs = ['quote', 'quotedetail'].map((id) => ({ id, key: id, label: id }));
    });
    start();
    await click('Enquête test');
    await sees('Droits de la table principale');
    await sees('Entités liées');
    await find('Ligne de devis');
    await sees('Viennent de Devis : lire une ligne y demande « Lire », écrire « Écrire »');
    await sees('créer « Créer » + « Ajouter à ».');
    expect(root.querySelector('.details td.none')!.textContent).toBe('?');
    await sees('« ? » : demande plusieurs droits, ou règle non vérifiée');
    await click('Nadia Ferrand, Supprimer');
    await sees('Dataverse contrôle ici « Ajouter à » sur Devis.');

    await click('Fermer');
    await check('Garder proches');
    await vi.waitFor(() => expect(root.querySelector('.legend')!.textContent).not.toContain('Entités liées'));
    await click('Graphviz DOT');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    expect(exported[0]!.content).not.toContain('style=dotted');
  });

  it('une ligne qui n’a que des « ? » reste dans la fiche, sans passer pour un refus', async () => {
    await store((s) => {
      s.filters.entities.refs = ['incident', 'quotedetail'].map((id) => ({ id, key: id, label: id }));
      s.options.verbs = ['Create', 'Read'];
    });
    start();
    await click('Enquête test');
    await sees('Regrouper les accès identiques');
    await find('Support France');
    const cells = () => [...root.querySelectorAll('.details tr')].find((r) => r.textContent!.includes('Ligne de devis'))?.querySelectorAll('td');
    await vi.waitFor(() => expect([...(cells() ?? [])].map((c) => c.textContent)).toEqual(['?', '–']));
  });

  it('le projet Power BI part en zip, sans rien relire', async () => {
    await store(choose);
    const fetchAll = vi.fn(host.gateway.fetchAll);
    const context = await host.gateway.getContext();
    start({ fetchAll, getContext: async () => ({ ...context, url: 'https://demo.crm.dynamics.com' }) });
    await click('Enquête test');
    await sees('Décompresser');
    const reads = fetchAll.mock.calls.length;
    await click('Projet Power BI');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    expect(exported[0]!.name).toBe('Enquête test.zip');
    // Sans compression, les textes se lisent dans l'archive.
    const archive = new TextDecoder().decode(await (exported[0]!.raw as Blob).arrayBuffer());
    expect(archive.startsWith('PK')).toBe(true);
    expect(archive).toContain('Access.pbip');
    expect(archive).toContain('expression Environment = "demo.crm.dynamics.com"');
    expect(archive).toContain('Enquête test');
    expect(fetchAll).toHaveBeenCalledTimes(reads);
  });

  it("le projet Power BI est grisé hors de Dataverse en ligne, avec la raison", async () => {
    await store(choose);
    start();
    await click('Enquête test');
    await sees('Seulement pour un environnement en ligne');
    expect(named('Projet Power BI')!.disabled).toBe(true);
    expect(named('Image PNG')!.disabled).toBe(false);
  });

  it('la vue aérée, décochée au départ, ne change que les positions', async () => {
    await store(choose);
    const fetchAll = vi.fn(host.gateway.fetchAll);
    start({ fetchAll });
    await click('Enquête test');
    expect((await field('Vue aérée')).checked).toBe(false);
    await click('PlantUML');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    const compact = drawn.layout!;
    const reads = fetchAll.mock.calls.length;
    const topTitles = () => new Set(drawn.layout!.headers.filter((h) => h.kind !== 'privilege').map((h) => h.y)).size;
    expect(topTitles()).toBeGreaterThan(1);

    await check('Vue aérée');
    await vi.waitFor(() => expect(topTitles()).toBe(1));
    expect([...drawn.layout!.positions.keys()]).toEqual([...compact.positions.keys()]);
    await click('PlantUML');
    await vi.waitFor(() => expect(exported).toHaveLength(2));
    expect(exported[1]!.content).toBe(exported[0]!.content);
    // Ni relecture de l'environnement, ni enquête à enregistrer.
    expect(fetchAll).toHaveBeenCalledTimes(reads);
    expect(host.setUnsaved).toHaveBeenLastCalledWith(false);

    await check('Vue aérée');
    await vi.waitFor(() => expect(drawn.layout).toEqual(compact));
  });

  const panel = () => root.querySelector<HTMLElement>('.graph-options')!;
  const slide = async (label: string, value: number) => {
    const slider = await field(label);
    slider.value = String(value);
    slider.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };

  it('la barre garde la recherche, les actions et l’export ; le panneau, fermé au départ, a le reste', async () => {
    await store(choose);
    start();
    await click('Enquête test');
    await sees('utilisateurs retenus');
    const toolbar = root.querySelector('.toolbar')!;
    expect(toolbar.querySelector('[role=combobox]')).not.toBeNull();
    for (const text of ['Toutes', 'Lire', 'Exporter le graphe']) expect(toolbar.textContent).toContain(text);
    const button = named('Options du graphe')!;
    const state = () => [button.getAttribute('aria-expanded'), panel().hidden];
    expect(state()).toEqual(['false', true]);
    expect(button.getAttribute('aria-controls')).toBe(panel().id);
    for (const text of ['Par division', 'Regrouper les accès', 'Entités', 'Garder proches', 'Vue aérée']) {
      expect(panel().textContent).toContain(text);
    }
    await click('Options du graphe');
    await vi.waitFor(() => expect(state()).toEqual(['true', false]));
    await click('Options du graphe');
    await vi.waitFor(() => expect(state()).toEqual(['false', true]));

    // Fermé depuis le panneau, le focus revient au bouton qui l'a ouvert.
    for (const close of [
      () => panel().querySelector('button')!.click(),
      () => panel().querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    ]) {
      await click('Options du graphe');
      await vi.waitFor(() => expect(state()).toEqual(['true', false]));
      panel().querySelector('input')!.focus();
      close();
      await vi.waitFor(() => expect(state()).toEqual(['false', true]));
      expect(document.activeElement).toBe(button);
    }
  });

  it('la recherche propose tous les éléments, avec leur nature, et ouvre la fiche', async () => {
    await store(choose);
    start();
    await click('Enquête test');
    await sees('utilisateurs retenus');
    const input = root.querySelector<HTMLInputElement>('.toolbar [role=combobox]')!;
    const offered = () => [...root.querySelectorAll('.toolbar [role=option]')].map((o) => o.textContent!.trim());
    input.click();
    await vi.waitFor(() => expect(offered()).toContain('Claire Dumas Utilisateur'));
    expect(offered()).toContain('Exporter vers Excel Privilège divers');
    input.value = 'role';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await vi.waitFor(() => expect(offered()).toContain('Lecture globale Rôle'));
    expect(offered().every((o) => o.endsWith('Rôle'))).toBe(true);
    input.value = 'personne de ce nom';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await sees('Aucun résultat.');
    await find('Claire Dumas');
    await vi.waitFor(() => expect(root.querySelector('.details h2')!.textContent).toBe('Claire Dumas'));
    expect(input.value).toBe('');
  });

  it('les curseurs règlent la disposition, montrent leur valeur et se rétablissent', async () => {
    await store(choose);
    const fetchAll = vi.fn(host.gateway.fetchAll);
    start({ fetchAll });
    await click('Enquête test');
    await click('PlantUML');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    const usual = drawn.layout!;
    const reads = fetchAll.mock.calls.length;
    const columns = (kind: string) =>
      [...new Set([...drawn.layout!.positions].filter(([id]) => id.startsWith(`${kind}:`)).map(([, p]) => p.x))].sort((a, b) => a - b);
    const values = async () => [(await field('Espace entre')).value, (await field('Éléments en hauteur')).value];
    const [users, teams] = [columns('user'), columns('team')];
    expect(await values()).toEqual(['130', '24']);

    await slide('Espace entre', 200);
    await vi.waitFor(() => expect(columns('team')[0]).toBe(teams[0]! + 70));
    expect((await field('Espace entre')).closest('label')!.textContent).toBe('Espace entre les colonnes200');
    await click('PlantUML');
    await vi.waitFor(() => expect(exported).toHaveLength(2));
    expect(exported[1]!.content).toBe(exported[0]!.content);

    await slide('Éléments en hauteur', 5);
    await vi.waitFor(() => expect(columns('user').length).toBeGreaterThan(users.length));
    expect(await values()).toEqual(['200', '5']);

    await click('Options du graphe');
    await click('Rétablir');
    await vi.waitFor(() => expect(drawn.layout).toEqual(usual));
    expect(await values()).toEqual(['130', '24']);
    expect(fetchAll).toHaveBeenCalledTimes(reads);
    expect(host.setUnsaved).toHaveBeenLastCalledWith(false);
  });

  it('les options restent après un passage par les filtres, pas dans l’enquête ouverte ensuite', async () => {
    await store((s) => {
      choose(s);
      s.options.verbs = ['Create', 'Read'];
    });
    start();
    await click('Enquête test');
    await click('Options du graphe');
    await slide('Espace entre', 200);
    await check('Vue aérée');
    await click('Créer');
    const pressed = () => [...root.querySelectorAll('.toolbar [aria-pressed=true]')].map((b) => b.textContent);
    await vi.waitFor(() => expect(pressed()).toEqual(['Créer']));

    await click('Filtres');
    // Une action que l'enquête n'étudie plus ne peut pas rester choisie : le graphe n'aurait plus aucun trait.
    await check('Créer');
    await click('Graphe');
    expect((await field('Espace entre')).value).toBe('200');
    expect((await field('Vue aérée')).checked).toBe(true);
    expect(panel().hidden).toBe(false);
    expect(pressed()).toEqual(['Toutes']);

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await click('Enquêtes');
    await click('Enquête test');
    expect((await field('Espace entre')).value).toBe('130');
    expect((await field('Vue aérée')).checked).toBe(false);
    expect(panel().hidden).toBe(true);
  });

  it('le panneau se règle à la souris et au clavier, dans ses limites, et garde sa largeur', async () => {
    // jsdom ne met pas en page : 1000 px de large, dont 320 réservés au graphe.
    const room = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(Element.prototype, 'setPointerCapture').mockReturnValue(undefined);
    await store(choose);
    start();
    await click('Enquête test');
    await sees('utilisateurs retenus');
    expect(root.querySelector('[role=separator]')).toBeNull();
    await find('Exporter vers Excel');
    const separator = await vi.waitFor(() => root.querySelector<HTMLElement>('[role=separator]')!);
    const value = (name: string) => Number(separator.getAttribute(`aria-value${name}`));
    const width = (expected: number) => vi.waitFor(() => expect(value('now')).toBe(expected));
    const key = (name: string, init: KeyboardEventInit = {}) =>
      separator.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
    const pointer = (type: string, clientX: number) => separator.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX }));
    await vi.waitFor(() => expect([value('min'), value('now'), value('max')]).toEqual([320, 400, 680]));
    expect(root.querySelector(`#${separator.getAttribute('aria-controls')}`)).toBe(root.querySelector('.details'));

    key('ArrowLeft');
    await width(420);
    key('ArrowRight');
    await width(400);
    key('End');
    await width(680);
    key('ArrowLeft');
    key('ArrowRight', { altKey: true });
    key('Home');
    await width(320);

    pointer('pointermove', 100);
    pointer('pointerdown', 700);
    pointer('pointermove', 520);
    await width(500);
    pointer('pointermove', 0);
    await width(680);
    pointer('pointermove', 520);
    await width(500);
    pointer('pointerup', 520);
    pointer('pointermove', 100);

    await find('Compte');
    await vi.waitFor(() => expect(root.querySelector('.details h2')!.textContent).toBe('Compte'));
    expect(value('now')).toBe(500);
    await click('Fermer');
    await vi.waitFor(() => expect(root.querySelector('.details')).toBeNull());
    await find('Exporter vers Excel');
    const reopened = await vi.waitFor(() => root.querySelector('[role=separator]')!);
    expect(reopened.getAttribute('aria-valuenow')).toBe('500');

    // Une fenêtre étroite réduit le panneau, sans oublier la largeur choisie.
    room.mockReturnValue(700);
    window.dispatchEvent(new Event('resize'));
    await vi.waitFor(() => expect(reopened.getAttribute('aria-valuenow')).toBe('380'));
    room.mockReturnValue(1000);
    window.dispatchEvent(new Event('resize'));
    await vi.waitFor(() => expect(reopened.getAttribute('aria-valuenow')).toBe('500'));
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

  it('jusqu’à quatre actions, chacune a son bouton, et plusieurs se choisissent', async () => {
    await store((s) => {
      choose(s);
      s.options.verbs = ['Create', 'Read', 'Delete'];
    });
    start();
    await click('Enquête test');
    await sees('utilisateurs retenus');
    const pressed = (expected: string[]) =>
      vi.waitFor(() =>
        expect([...root.querySelectorAll('.toolbar [aria-pressed=true]')].map((b) => b.textContent)).toEqual(expected),
      );
    await pressed(['Toutes']);
    await click('Supprimer');
    await pressed(['Supprimer']);
    await click('Créer');
    await pressed(['Créer', 'Supprimer']);
    await click('Graphviz DOT');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    expect(exported[0]!.content).not.toContain('Lire');
    await click('Supprimer');
    await pressed(['Créer']);
    await click('Toutes');
    await pressed(['Toutes']);
  });

  it('au-delà, un menu les propose, les montre une fois fermé, et les exports suivent', async () => {
    await store((s) => {
      choose(s);
      s.options.verbs = ['Create', 'Read', 'Write', 'Delete', 'Assign'];
    });
    start();
    await click('Enquête test');
    const summary = await vi.waitFor(() => {
      const found = [...root.querySelectorAll<HTMLElement>('.toolbar summary')].find((s) => s.textContent!.startsWith('Action'));
      if (!found) throw new Error('Menu des actions absent');
      return found;
    });
    const menu = summary.closest('details')!;
    const shows = (text: string) => vi.waitFor(() => expect(summary.textContent).toBe(text));
    const exportDot = async () => {
      const count = exported.length;
      await click('Graphviz DOT');
      await vi.waitFor(() => expect(exported).toHaveLength(count + 1));
      return exported[count]!.content;
    };
    await shows('Action : Toutes');
    const all = await exportDot();
    expect(all).toContain('Lire');

    menu.open = true;
    await check('Supprimer');
    await shows('Action : Supprimer');
    await check('Créer');
    // Dans l'ordre de l'enquête, pas dans celui des clics.
    await shows('Action : Créer, Supprimer');
    expect(menu.open).toBe(true);
    const some = await exportDot();
    expect(some).toMatch(/Créer|Supprimer/);
    expect(some).not.toContain('Lire');
    expect(some).toContain('Exporter vers Excel');

    (await field('Créer')).focus();
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    await shows('Action : Créer, Supprimer');

    await click('Toutes');
    await shows('Action : Toutes');
    expect(await exportDot()).toBe(all);
  });

  it('sans personne dans la portée, propose de revoir les filtres', async () => {
    await store((s) => {
      choose(s);
      s.filters.users.refs = [{ id: 'x', key: 'x', label: 'x' }];
      s.filters.businessUnits.refs = [];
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

  it('prévient avant de dessiner peu d’éléments mais beaucoup de traits', async () => {
    const demo = createDemoGateway();
    const [model] = await demo.getEntities();
    const [person] = await demo.fetchAll('<fetch><entity name="systemuser"><attribute name="systemuserid"/></entity></fetch>');
    const roles = Array.from({ length: 12 }, (_, i) => `role${i}`);
    const added: Record<string, Row[]> = {
      role: roles.map((id) => ({ roleid: id, name: id, businessunitid: '', parentrootroleid: id, isinherited: 1 })),
      systemuserroles: roles.map((id) => ({ systemuserid: person!.systemuserid!, roleid: id })),
      roleprivileges: roles.map((id) => ({ roleid: id, privilegeid: model!.privileges[0]!.id, privilegedepthmask: 8 })),
    };
    await store();
    start({
      getEntities: async () => Array.from({ length: 900 }, (_, i) => ({ ...model!, logicalName: `demo_t${i}`, metadataId: `${i}` })),
      fetchAll: async (fetch) => [...(await demo.fetchAll(fetch)), ...(added[/entity name="(\w+)"/.exec(fetch)![1]!] ?? [])],
    });
    drawn.layout = null;
    await click('Enquête test');
    await sees('Il sera long à dessiner');
    const [, items, lines] = /compte (.+?) éléments.*? et (.+?) traits/.exec(root.textContent!)!.map((n) => Number(n.replace(/\D/g, '')));
    expect(items).toBeLessThan(1500);
    expect(lines).toBeGreaterThan(10_000);
    expect(drawn.layout).toBeNull();
    await click('Dessiner quand même');
    await vi.waitFor(() => expect(drawn.layout).not.toBeNull());
  });
});

describe('choix des langues', () => {
  const choices = () => root.querySelectorAll('.languages select').length;

  it('proposés sur le menu principal, jamais dans une enquête ouverte', async () => {
    await store();
    start();
    await field('Langue des noms');
    expect(choices()).toBe(2);
    await click('Modifier');
    await sees('Actions étudiées');
    expect(choices()).toBe(0);
    await click('Afficher le graphe');
    await sees('utilisateurs retenus');
    expect(choices()).toBe(0);
    await click('Enquêtes');
    await field('Langue des noms');
    expect(choices()).toBe(2);
  });

  it('rangés dans un menu, chacun avec son explication', async () => {
    await store();
    start();
    await field('Langue des noms');
    await sees('Enquête test');
    expect(root.querySelector('.languages')!.closest('details')!.querySelector('summary')!.textContent).toBe('Langues');
    const hints = [...root.querySelectorAll('.languages select')].map(
      (s) => document.getElementById(s.getAttribute('aria-describedby')!)!.textContent,
    );
    expect(hints).toEqual([expect.stringContaining("Textes de l'outil"), expect.stringContaining('titres du sitemap')]);
  });
});

describe('langue', () => {
  const pick = async (lcid: number) => {
    const select = (await field("Langue de l'interface")) as unknown as HTMLSelectElement;
    select.value = String(lcid);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  /** Textes visibles, et ceux que lisent les lecteurs d'écran ou les infobulles. */
  const shown = () => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found = new Set<string>();
    while (walker.nextNode()) found.add(walker.currentNode.textContent!.trim());
    for (const element of root.querySelectorAll('*')) {
      for (const name of ['aria-label', 'title', 'placeholder']) found.add(element.getAttribute(name) ?? '');
    }
    return found;
  };
  const strings = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : typeof value === 'object' && value ? Object.values(value).flatMap(strings) : [];
  const frenchLeft = async () => {
    const [english, french] = [1033, 1036].map((lcid) => strings(LANGUAGES.find((l) => l.lcid === lcid)!.labels));
    // Noms venus de l'environnement fictif : ils restent en français. « Français » est le nom d'une langue.
    const data = new Set([...(await host.gateway.getEntities()).map((e) => e.displayName), 'Français']);
    const visible = shown();
    return french!.filter((text) => text && !english!.includes(text) && !data.has(text) && visible.has(text));
  };

  it('une enquête ouverte après le changement est entièrement traduite', async () => {
    await store((s) => {
      s.filters.entities.refs = [
        { id: 'account', key: 'account', label: 'Compte' },
        { id: 'autre_table', key: 'autre_table', label: 'Table disparue' },
      ];
      s.filters.privileges.refs = [{ id: '?', key: 'prvExportToExcel', label: 'Exporter vers Excel' }];
    });
    start();
    await pick(1033);
    await click('Edit');
    await check('Contact');
    await sees('One item of this survey was not found in Démo and was removed: Table disparue (entities)');
    await sees('Kept: 2, and nothing else.');
    expect(named('Save')!.disabled).toBe(false);
    expect(document.documentElement.lang).toBe('en-US');
    expect(document.title).toBe('Access map');
    expect(await frenchLeft()).toEqual([]);

    for (const tab of ['Miscellaneous privileges', 'Users', 'Teams', 'Business units', 'Roles', 'Links between entities']) {
      await click(tab);
      await vi.waitFor(() => expect(root.querySelector('[role=tab][aria-selected=true]')!.textContent).toContain(tab));
      expect(await frenchLeft(), tab).toEqual([]);
    }
    await click('Show the graph');
    await sees('users kept');
    expect(await frenchLeft()).toEqual([]);
  });

  it('le graphe et ses exports suivent, privilèges divers compris', async () => {
    await store((s) => {
      s.filters.entities.refs = [{ id: 'account', key: 'account', label: 'Compte' }];
      s.filters.privileges.refs = [{ id: '?', key: 'prvExportToExcel', label: 'Exporter vers Excel' }];
    });
    start();
    await pick(1033);
    await click('Enquête test');
    await sees('users kept');
    await find('Export to Excel');
    await sees('Who holds it');
    await click('Claire Dumas, Held');
    await comesBy('Team Direction', 'Role Lecture globale (business unit');
    expect(await frenchLeft()).toEqual([]);
    await click('Graphviz DOT');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    expect(exported[0]!.content).toContain('label="Export to Excel"');
    expect(exported[0]!.content).toContain('label="Miscellaneous privileges"');
    expect(exported[0]!.content).not.toMatch(/Utilisateurs|Exporter|Organisation"/);
  });

  it('le choix est gardé pour la prochaine ouverture', async () => {
    start();
    await pick(1033);
    await sees('New survey');
    expect(new BrowserLanguage(1036).initial).toBe(1033);
  });

  it('un choix qui ne peut pas être gardé vaut quand même, et le dit', async () => {
    host.language = { initial: 1036, save: () => Promise.reject(new Error('disque plein')) };
    start();
    await sees('Nouvelle enquête');
    await pick(1033);
    await sees('disque plein');
    await sees('New survey');
  });
});

describe('langue des noms', () => {
  const pick = async (lcid: number) => {
    const select = (await field('Langue des noms')) as unknown as HTMLSelectElement;
    select.value = String(lcid);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const refs = [
    { id: 'account', key: 'account', label: 'Compte' },
    { id: 'demo_visite', key: 'demo_visite', label: 'Visite commerciale' },
    { id: 'autre_table', key: 'autre_table', label: 'Table disparue' },
  ];

  it('propose les langues activées, celle de la personne choisie, et renomme sans perdre les choix', async () => {
    const saved = await store((s) => void (s.filters.entities.refs = refs));
    start();
    const select = (await field('Langue des noms')) as unknown as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['français', 'anglais']);
    expect(select.value).toBe('1036');

    await pick(1033);
    await click('Modifier');
    expect((await field('Account')).checked).toBe(true);
    // Sans traduction : la langue de base. L'interface garde la sienne.
    expect((await field('Visite commerciale')).checked).toBe(true);
    await sees('Table disparue');
    await sees('Actions étudiées');
    expect(named('Enregistré')!.disabled).toBe(true);

    await check('Quote');
    await click('Enregistrer');
    await vi.waitFor(async () => {
      const { filters } = parseSurvey(await host.surveys.load(saved.id));
      expect(filters.entities.refs.map((r) => `${r.id} ${r.label}`)).toEqual([
        'account Account', 'demo_visite Visite commerciale', 'quote Quote',
      ]);
    });
    await click('Enquêtes');
    await pick(1036);
    await click('Modifier');
    expect((await field('Devis')).checked).toBe(true);
  });

  it('le graphe, ses groupes et ses exports suivent', async () => {
    await store((s) => {
      s.filters.entities.refs = refs.slice(0, 2);
      s.origin.siteMap = [
        { entity: 'account', area: { names: { 1033: 'Sales', 1036: 'Ventes' }, id: 'v' }, group: { names: { 1036: 'Clients' }, id: 'c' } },
      ];
    });
    start();
    await pick(1033);
    await click('Enquête test');
    await sees('utilisateurs retenus');
    const grouping = root.querySelector('.graph-options option[value=siteMap]')!.closest('select')!;
    grouping.value = 'siteMap';
    grouping.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(async () => {
      await click('Graphviz DOT');
      const { content } = exported[exported.length - 1]!;
      for (const name of ['Account', 'Visite commerciale', 'Sales › Clients', 'Utilisateurs']) expect(content).toContain(`label="${name}"`);
      expect(content).not.toContain('Compte');
    });
  });

  it.each([
    ['une seule langue', async () => [1036]],
    ['langues illisibles', () => Promise.reject(new Error('refusé'))],
  ])('%s : rien à choisir', async (_case, getLanguages) => {
    start({ getLanguages });
    await vi.waitFor(() => expect(named('Vide')!.disabled).toBe(false));
    expect(root.querySelectorAll('.languages select')).toHaveLength(1);
  });
});

describe('connexion', () => {
  const MESSAGE = 'Aucune connexion Dataverse.';

  /** Démo ouverte sans connexion, puis connectée depuis l'hôte, comme dans XrmToolBox. */
  function disconnected() {
    const demo = createDemoGateway();
    let connected = false;
    let notify: () => void = () => undefined;
    const gateway = {
      onConnectionChanged: (listener: () => void) => {
        notify = listener;
        return () => undefined;
      },
      getContext: vi.fn(async () =>
        connected ? demo.getContext() : { connected: false, environment: '', url: '', version: '', userId: null },
      ),
    };
    const connect = () => {
      connected = true;
      notify();
    };
    return { gateway, connect };
  }

  it('sans connexion, un message sans bouton, et rien ne se crée', async () => {
    start(disconnected().gateway);
    await sees(MESSAGE);
    expect(root.querySelector('[role=alert]')!.textContent).toBe(MESSAGE);
    expect(root.querySelectorAll('[role=alert] button, .topbar button')).toHaveLength(0);
    expect(named('Vide')!.disabled).toBe(true);
  });

  it('le message reste après une autre action', async () => {
    await store();
    start(disconnected().gateway);
    await sees(MESSAGE);
    await click('Exporter');
    await vi.waitFor(() => expect(exported).toHaveLength(1));
    expect(root.textContent).toContain(MESSAGE);
  });

  it('le message disparaît quand l’hôte ouvre la connexion', async () => {
    const { gateway, connect } = disconnected();
    start(gateway);
    await sees(MESSAGE);
    connect();
    await vi.waitFor(() => expect(named('Vide')!.disabled).toBe(false));
    expect(root.textContent).not.toContain(MESSAGE);
    expect(root.querySelector('.environment')!.textContent).toBe('Démo');
    expect(root.querySelectorAll('.topbar button')).toHaveLength(0);
  });

  it('une connexion ouverte mais illisible se réessaie', async () => {
    const { gateway, connect } = disconnected();
    start(gateway);
    await sees(MESSAGE);
    gateway.getContext.mockRejectedValueOnce(new Error('Service indisponible'));
    connect();
    await sees('Service indisponible');
    expect(root.textContent).not.toContain(MESSAGE);
    await click('Réessayer');
    await vi.waitFor(() => expect(named('Vide')!.disabled).toBe(false));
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

describe('actualiser', () => {
  /** Environnement qui change entre deux lectures : `change` reçoit la table demandée et ses lignes. */
  type Change = (table: string, rows: Row[], xml: string) => Row[] | Promise<Row[]>;
  let slow = false;
  const changing = () => {
    const { fetchAll } = host.gateway;
    slow = false;
    const state = { change: ((_table, rows) => rows) as Change, asked: [] as string[] };
    const gateway: Partial<DataverseGateway> = {
      fetchAll: async (xml) => {
        const table = /<entity name="(\w+)"/.exec(xml)![1]!;
        state.asked.push(table);
        // Assez lent pour que `refresh` voie la lecture en cours, même si une seule table échoue.
        if (slow) await new Promise((r) => setTimeout(r, 80));
        return state.change(table, await fetchAll(xml), xml);
      },
      getEntities: vi.fn(host.gateway.getEntities),
    };
    return { state, gateway };
  };
  const without =
    (table: string, column: string, value: string): Change =>
    (asked, rows) =>
      asked === table ? rows.filter((r) => r[column] !== value) : rows;
  const failing =
    (table: string): Change =>
    (asked, rows) =>
      asked === table ? Promise.reject(new Error('Service indisponible')) : rows;
  const button = () => buttons().find((b) => b.getAttribute('aria-label') === 'Actualiser')!;
  const reading = () => button().getAttribute('aria-disabled') === 'true';
  /** Clique, puis attend la fin de la lecture. */
  const refresh = async () => {
    await vi.waitFor(() => expect(reading()).toBe(false));
    slow = true;
    button().click();
    await vi.waitFor(() => expect(reading()).toBe(true));
    await vi.waitFor(() => expect(reading()).toBe(false));
    slow = false;
  };
  const KEPT = "Actualisation impossible, l'affichage précédent est conservé : Service indisponible";
  const onAccount = (s: Survey) => {
    s.filters.entities.refs = [{ id: 'account', key: 'account', label: 'Compte' }];
  };
  const openGraph = async (gateway: Partial<DataverseGateway>, configure = onAccount) => {
    await store(configure);
    start(gateway);
    await click('Enquête test');
    await sees('utilisateurs retenus');
  };

  it('la liste des enquêtes se relit seule, et reste affichée si la lecture échoue', async () => {
    const { state, gateway } = changing();
    await store();
    start(gateway);
    await vi.waitFor(() => expect(named('Vide')!.disabled).toBe(false));
    await sees('Dernière lecture : ');
    await store((s) => (s.name = 'Venue d’un autre onglet'));
    state.asked.length = 0;
    button().click();
    await sees('Venue d’un autre onglet');
    expect(state.asked).toEqual([]);

    const list = vi.spyOn(host.surveys, 'list').mockRejectedValueOnce(new Error('Service indisponible'));
    button().click();
    await sees(KEPT);
    expect(root.querySelectorAll('table.list tbody tr')).toHaveLength(2);
    await click('Réessayer');
    await vi.waitFor(() => expect(root.textContent).not.toContain(KEPT));
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('les filtres relisent leurs éléments, sans perdre la saisie, l’onglet ni l’enquête non enregistrée', async () => {
    const { state, gateway } = changing();
    start(gateway);
    await click('Vide');
    await check('Compte');
    await click('Rôles');
    await check('Commercial');
    const search = root.querySelector<HTMLInputElement>('.picker input[type=search]')!;
    search.value = 'comm';
    search.dispatchEvent(new InputEvent('input', { bubbles: true }));
    state.change = (table, rows) =>
      table === 'role' ? rows.map((r) => (r.name === 'Commercial' ? { ...r, name: 'Commercial terrain' } : r)) : rows;
    await refresh();
    await sees('Commercial terrain');
    expect(gateway.getEntities).toHaveBeenCalledTimes(2);
    expect((await field('Commercial terrain')).checked).toBe(true);
    expect(root.querySelector<HTMLInputElement>('.picker input[type=search]')!.value).toBe('comm');
    expect(named('Entités')!.textContent).toBe('Entités1');
    expect(named('Enregistrer')!.disabled).toBe(false);
  });

  it('un élément choisi qui a disparu est retiré et signalé, une fois pour toutes', async () => {
    const { state, gateway } = changing();
    start(gateway);
    await click('Vide');
    await click('Équipes');
    await check('Direction (Siège)');
    await check('Projet Atlas (Siège)');
    state.change = without('team', 'name', 'Direction');
    await refresh();
    await sees('introuvable dans Démo et a été retiré : Direction (Siège) (équipes)');
    await refresh();
    await sees('Direction (Siège) (équipes)');
    await sees("Retenus : 1, et rien d'autre.");
  });

  it('un échec, même partiel, garde les filtres et les choix, et se réessaie', async () => {
    const { state, gateway } = changing();
    start(gateway);
    await click('Vide');
    await click('Privilèges divers');
    await check('Exporter vers Excel');
    // À la première lecture, des privilèges illisibles ne sont qu'un avertissement.
    state.change = failing('privilege');
    await refresh();
    await sees(KEPT);
    expect((await field('Exporter vers Excel')).checked).toBe(true);
    state.change = (_table, rows) => rows;
    await click('Réessayer');
    await vi.waitFor(() => expect(root.textContent).not.toContain(KEPT));
    expect((await field('Exporter vers Excel')).checked).toBe(true);
  });

  it('la vue choisie est relue ; en échec son résultat reste, disparue elle le dit', async () => {
    const { state, gateway } = changing();
    start(gateway);
    await click('Vide');
    await click('Utilisateurs');
    const list = (await field('Vue')) as unknown as HTMLSelectElement;
    await vi.waitFor(() => expect(list.disabled).toBe(false));
    list.value = [...list.options].find((o) => o.textContent === 'Équipe de Sofia Benali')!.value;
    list.dispatchEvent(new Event('change', { bubbles: true }));
    await sees('9 dans la vue');

    const run = (xml: string) => xml.includes('"parentsystemuserid" operator');
    state.change = (_table, rows, xml) => (run(xml) ? rows.slice(0, 4) : rows);
    await refresh();
    await sees('4 dans la vue');

    state.change = (_table, rows, xml) => (run(xml) ? Promise.reject(new Error('Service indisponible')) : rows);
    await refresh();
    await sees(KEPT);
    expect(root.querySelectorAll('.choices li')).toHaveLength(4);

    // Vues illisibles : celles déjà proposées restent.
    state.change = failing('userquery');
    await refresh();
    await sees('Vues personnelles illisibles : Service indisponible');
    await sees('9 dans la vue');

    state.change = (table, rows) => (table === 'userquery' ? [] : rows);
    await refresh();
    await sees('La vue « Équipe de Sofia Benali » n\'est plus proposée.');
    await sees('35 résultats');
  });

  it('le graphe relit les droits, pas les tables, et garde l’élément choisi, la case et les options', async () => {
    const { state, gateway } = changing();
    await openGraph(gateway);
    await check('Vue aérée');
    await find('Claire Dumas');
    await click('Compte, Lire');
    await comesBy('Équipe Direction', 'Rôle Lecture globale');
    const layout = drawn.layout;
    const teams = await host.gateway.fetchAll(
      '<fetch><entity name="team"><attribute name="teamid"/><attribute name="name"/></entity></fetch>',
    );
    const direction = teams.find((t) => t.name === 'Direction')!.teamid;
    state.change = (table, rows) => (table === 'teamroles' ? rows.filter((r) => r.teamid !== direction) : rows);
    state.asked.length = 0;
    await refresh();
    await vi.waitFor(() => expect(root.querySelector('.why')!.textContent).not.toContain('Équipe Direction'));
    expect(root.querySelector('.details h2')!.textContent).toBe('Claire Dumas');
    await comesBy('Attribution directe', 'Rôle Responsable des ventes');
    expect((await field('Vue aérée')).checked).toBe(true);
    expect(drawn.layout).not.toBe(layout);
    expect(gateway.getEntities).toHaveBeenCalledTimes(1);
    // Une seule lecture des droits, et un seul annuaire.
    expect(state.asked.filter((t) => t === 'systemuserroles')).toHaveLength(1);
    expect(state.asked.filter((t) => t === 'systemuser')).toHaveLength(1);
    expect(host.setUnsaved).toHaveBeenLastCalledWith(false);
  });

  it('pendant la lecture, le graphe et la fiche restent ; un second clic ne relit rien', async () => {
    const { state, gateway } = changing();
    await openGraph(gateway);
    await find('Claire Dumas');
    await sees('Choisir une case');
    let release: () => void = () => undefined;
    state.change = (table, rows) =>
      table === 'roleprivileges' ? new Promise((resolve) => (release = () => resolve(rows))) : rows;
    state.asked.length = 0;
    button().click();
    await vi.waitFor(() => expect(state.asked).toContain('roleprivileges'));
    await sees('Lecture en cours…');
    button().click();
    await new Promise((r) => setTimeout(r, 20));
    expect(state.asked.filter((t) => t === 'systemuser')).toHaveLength(1);
    expect(root.querySelector('.details h2')!.textContent).toBe('Claire Dumas');
    expect(root.textContent).not.toContain('Lecture des rôles et des privilèges…');
    release();
    await sees('Dernière lecture : ');
  });

  it.each(['role', 'roleprivileges'])('un échec sur %s garde le graphe et son heure', async (table) => {
    // Deux lectures peuvent tomber dans la même seconde : l'heure s'affiche ici en millisecondes.
    vi.spyOn(Date.prototype, 'toLocaleTimeString').mockImplementation(function (this: Date) {
      return String(this.getTime());
    });
    const { state, gateway } = changing();
    await openGraph(gateway);
    await find('Claire Dumas');
    await sees('Choisir une case');
    const layout = drawn.layout;
    const time = () => root.querySelector('.topbar [role=status]')!.textContent;
    const before = time();
    expect(before).toMatch(/^Dernière lecture : \d+$/);
    state.change = failing(table);
    await refresh();
    await sees(KEPT);
    expect(time()).toBe(before);
    expect(drawn.layout).toBe(layout);
    expect(root.querySelector('.details h2')!.textContent).toBe('Claire Dumas');
    state.change = (_table, rows) => rows;
    await click('Réessayer');
    await vi.waitFor(() => expect(root.textContent).not.toContain(KEPT));
    await vi.waitFor(() => expect(reading()).toBe(false));
    const moment = (text: string | null) => Number(/\d+/.exec(text!)![0]);
    expect(moment(time())).toBeGreaterThan(moment(before));
  });

  it('dit si l’élément choisi n’existe plus, ou s’il n’a seulement plus d’accès', async () => {
    const { state, gateway } = changing();
    await openGraph(gateway);
    await find('Claire Dumas');
    await sees('Choisir une case');
    state.change = without('systemuser', 'fullname', 'Claire Dumas');
    await refresh();
    await sees("« Claire Dumas » n'existe plus dans l'environnement.");
    expect(root.querySelector('.details')).toBeNull();
    await click('Fermer');
    await vi.waitFor(() => expect(root.textContent).not.toContain("n'existe plus"));

    await find('Inès Garnier');
    await sees('Choisir une case');
    state.change = (table, rows) => (table === 'systemuserroles' ? [] : rows);
    await refresh();
    await sees("« Inès Garnier » existe toujours, mais n'a plus d'accès à montrer");
  });

  it('une personne choisie qui rejoint un groupe reste choisie', async () => {
    const { state, gateway } = changing();
    const people = await host.gateway.fetchAll(
      '<fetch><entity name="systemuser"><attribute name="systemuserid"/><attribute name="fullname"/></entity></fetch>',
    );
    const roles = await host.gateway.fetchAll(
      '<fetch><entity name="systemuserroles"><attribute name="systemuserid"/><attribute name="roleid"/></entity></fetch>',
    );
    const idOf = (name: string) => people.find((u) => u.fullname === name)!.systemuserid!;
    // Un rôle en propre, celui de Sofia Benali, la distingue de ses collègues.
    const { roleid } = roles.find((r) => r.systemuserid === idOf('Sofia Benali'))!;
    state.change = (table, rows) =>
      table === 'systemuserroles' ? [...rows, { systemuserid: idOf('Commercial Paris 3'), roleid: roleid! }] : rows;
    await openGraph(gateway);
    await find('Commercial Paris 3');
    await sees('Choisir une case');
    state.change = (_table, rows) => rows;
    await refresh();
    await vi.waitFor(() => expect(root.querySelector('.details h2')!.textContent).toBe('9 utilisateurs, Paris'));
    expect(root.querySelector('.details')!.textContent).toContain('Commercial Paris 3');
  });

  it('un graphe devenu vide garde le bouton, et revient avec ses options', async () => {
    const { state, gateway } = changing();
    await openGraph(gateway);
    await check('Vue aérée');
    state.change = (table, rows) => (table === 'roleprivileges' ? [] : rows);
    await refresh();
    await sees('n\'a de droit affichable');
    state.change = (_table, rows) => rows;
    await refresh();
    expect((await field('Vue aérée')).checked).toBe(true);
  });

  it('au changement de connexion, la réponse d’une actualisation en cours est ignorée', async () => {
    const { state, gateway } = changing();
    let notify: () => void = () => undefined;
    let release: () => void = () => undefined;
    start({ ...gateway, onConnectionChanged: (listener) => ((notify = listener), () => undefined) });
    await click('Vide');
    await click('Équipes');
    await sees('Direction (Siège)');
    const held: Change = (table, rows) =>
      table === 'team' ? new Promise((resolve) => (release = () => resolve([{ ...rows[0]!, name: 'Ancienne' }]))) : rows;
    state.change = held;
    button().click();
    await vi.waitFor(() => expect(state.asked.filter((t) => t === 'team')).toHaveLength(2));
    state.change = (_table, rows) => rows;
    notify();
    await vi.waitFor(() => expect(state.asked.filter((t) => t === 'team')).toHaveLength(3));
    release();
    await click('Équipes');
    await sees('Direction (Siège)');
    await new Promise((r) => setTimeout(r, 20));
    expect(root.textContent).not.toContain('Ancienne');
    expect(reading()).toBe(false);
  });
});
