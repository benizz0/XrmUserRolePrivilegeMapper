import { beforeAll, describe, expect, it } from 'vitest';
import { AccessEngine } from '../src/core/access';
import { parseForm, parseSiteMap, parseViewJoins } from '../src/core/customizationXml';
import { buildGraph, highlightAccess, highlightNode, scopedEntities, SurveyScope } from '../src/core/graph';
import type { Directory, Verb } from '../src/core/model';
import { buildCatalog, createSurvey, parseSurvey, resolveSurvey, serializeSurvey, type Survey } from '../src/core/survey';
import { analyze, listSources } from '../src/data/analysis';
import { loadAssignments, loadDirectory, readOrgSetting } from '../src/data/directory';
import { createDemoGateway, runFetch } from '../src/gateway/demoHost';

const gateway = createDemoGateway();
let directory: Directory;
beforeAll(async () => {
  directory = await loadDirectory(gateway);
});

const pick = (dimension: 'entities' | 'users' | 'teams' | 'businessUnits' | 'roles', label: string) => {
  const ref = buildCatalog(directory)[dimension].find((r) => r.label.startsWith(label));
  if (!ref) throw new Error(`${dimension} ${label} absent de la démo`);
  return ref;
};

async function graphOf(configure: (survey: Survey) => void, groupIdenticalUsers = false) {
  const survey = createSurvey('test', 'Démo', '');
  configure(survey);
  const scope = new SurveyScope(directory, survey);
  const entities = scopedEntities(directory, scope);
  const candidates = directory.users.filter((u) => scope.candidate(u)).map((u) => u.id);
  const engine = new AccessEngine(directory, await loadAssignments(gateway, directory, candidates, entities));
  const graph = buildGraph(engine, scope, entities, { groupIdenticalUsers });
  const labels = (kind: string) => graph.nodes.filter((n) => n.kind === kind).map((n) => n.label).sort();
  const id = (label: string) => graph.nodes.find((n) => n.label === label)!.id;
  return { graph, engine, labels, id };
}

describe('graphe', () => {
  it('montre par défaut les utilisateurs actifs, et signale ceux qui n’ont aucun accès', async () => {
    const { graph, labels } = await graphOf(() => undefined);
    expect(labels('user')).toContain('Nadia Ferrand');
    expect(labels('user')).not.toContain('Ancien Salarié');
    expect(labels('user')).not.toContain('Connecteur ERP');
    expect(graph.usersWithoutAccess.map((u) => u.name)).toEqual(['Paul Sans-Rôle']);
    expect(labels('team')).not.toContain('Invités (accès)');
  });

  it('une équipe en liste blanche désigne ses membres ; la liste noire l’emporte', async () => {
    const { labels } = await graphOf((s) => {
      s.filters.teams.allow = [pick('teams', 'Projet Atlas')];
      s.filters.users.deny = [pick('users', 'Hugo')];
    });
    expect(labels('user')).toEqual(['Marc Leroy']);
    expect(labels('team')).toEqual(['Projet Atlas']);
  });

  it('division avec ou sans ses enfants', async () => {
    const france = (children: boolean) =>
      graphOf((s) => {
        s.filters.businessUnits.allow = [pick('businessUnits', 'France')];
        s.options.includeChildBusinessUnits = children;
      });
    expect((await france(false)).labels('user')).toEqual(['Marc Leroy']);
    expect((await france(true)).labels('user')).toContain('Hugo Perrin');
    expect((await france(true)).labels('user')).not.toContain('Tom Wauters');
  });

  it('regroupe les utilisateurs aux accès identiques sans changer leur nombre', async () => {
    const configure = (s: Survey) => {
      s.filters.entities.allow = [pick('entities', 'Compte')];
    };
    const single = await graphOf(configure);
    const grouped = await graphOf(configure, true);
    const count = (g: typeof single) =>
      g.graph.nodes.filter((n) => n.kind === 'user').reduce((sum, n) => sum + n.members.length, 0);
    expect(grouped.labels('user')).toContain('9 utilisateurs, Paris');
    expect(count(grouped)).toBe(count(single));
    expect(grouped.graph.nodes.length).toBeLessThan(single.graph.nodes.length);
  });

  it("le mode d'accès Lecture retire les rôles qui n'ouvrent que l'écriture", async () => {
    const withVerbs = (verbs: Verb[]) =>
      graphOf((s) => {
        s.options.verbs = verbs;
      });
    expect((await withVerbs(['Read', 'Write'])).labels('user')).toContain('Lina Audit');
    const { labels, graph } = await withVerbs(['Write']);
    expect(labels('user')).not.toContain('Lina Audit');
    expect(graph.usersWithoutAccess.map((u) => u.name)).toContain('Lina Audit');
    expect(labels('user')).toContain('Marc Leroy');
  });

  it("ne regroupe pas deux modes d'accès différents aux mêmes rôles", async () => {
    const { graph } = await graphOf((s) => {
      s.filters.users.allow = [pick('users', 'Nadia'), pick('users', 'Yann')];
    }, true);
    expect(graph.nodes.filter((n) => n.kind === 'user')).toHaveLength(2);
  });

  it('chaque arête relie deux nœuds existants', async () => {
    for (const grouped of [true, false]) {
      const { graph } = await graphOf(() => undefined, grouped);
      const ids = new Set(graph.nodes.map((n) => n.id));
      expect(graph.edges.filter((e) => !ids.has(e.source) || !ids.has(e.target))).toEqual([]);
    }
  });

  it("isole les chemins d'un accès, et eux seuls", async () => {
    const { graph, id } = await graphOf(() => undefined);
    const hugo = id('Hugo Perrin');
    const label = (n: string) => graph.nodes.find((x) => x.id === n)!.label;
    const access = highlightAccess(graph, hugo, id('Opportunité'), 'Read');
    expect([...access.nodes].map(label).sort()).toEqual(
      ['Commercial', 'Hugo Perrin', 'Opportunité', 'Projet Atlas', 'Projet Atlas', 'Ventes Lyon'].sort(),
    );
    const deletion = highlightAccess(graph, hugo, id('Opportunité'), 'Delete');
    expect([...deletion.nodes].map(label)).not.toContain('Projet Atlas');
  });

  it('un nœud éclaire la hiérarchie sans la suivre', async () => {
    const { graph, id } = await graphOf(() => undefined);
    const marc = highlightNode(graph, id('Marc Leroy'));
    expect(marc.nodes.has(id('Sofia Benali'))).toBe(true);
    expect(marc.nodes.has(id('Ventes Paris'))).toBe(false);
  });

  it('retire les rôles exclus de l’affichage, pas du calcul', async () => {
    const { labels, engine } = await graphOf((s) => {
      s.filters.roles.deny = [pick('roles', 'Commercial')];
    });
    expect(labels('role')).not.toContain('Commercial');
    const hugo = directory.users.find((u) => u.name === 'Hugo Perrin')!;
    const account = directory.entities.find((e) => e.logicalName === 'account')!;
    expect(engine.explainUser(hugo, account, 'Read').granted).toBe(true);
  });
});

describe('analyse', () => {
  const run = async (kind: 'app' | 'sitemap' | 'solution') => {
    const [source] = await listSources(gateway, kind);
    const result = await analyze(gateway, directory, source!);
    const found = Object.fromEntries(
      result.entities.map((s) => [s.entity.logicalName, { primary: s.primary, kinds: s.evidence.map((e) => e.kind) }]),
    );
    return { result, found };
  };

  it("app : composants, navigation, puis tables atteintes par dépendance", async () => {
    const { result, found } = await run('app');
    expect(Object.keys(found).filter((n) => found[n]!.primary).sort()).toEqual(['account', 'demo_visite', 'opportunity']);
    expect(found.quote!.kinds).toContain('subgrid');
    expect(found.contact!.kinds).toEqual(expect.arrayContaining(['quickView', 'lookup']));
    expect(found.incident!.kinds).toContain('subgrid');
    expect(found.demo_region!.kinds).toContain('viewJoin');
    expect(found.salesorder!.kinds).toContain('viewJoin');
    expect(found.product!.kinds).toContain('dependency');
    expect(found.task).toBeUndefined();
    expect(result.roleIds).toHaveLength(2);
  });

  it("liste les sitemaps d'app, que Dataverse tait sans condition sur isappaware", async () => {
    expect((await listSources(gateway, 'sitemap')).map((s) => s.detail)).toContain("Sitemap d'app");
    expect(runFetch('<fetch><entity name="sitemap"><attribute name="sitemapid"/></entity></fetch>')).toEqual([]);
  });

  it('sitemap : part de la navigation', async () => {
    const { found } = await run('sitemap');
    expect(found.demo_visite!.primary).toBe(true);
    expect(found.quote!.primary).toBe(false);
  });

  it('solution : tables et rôles inclus', async () => {
    const { result, found } = await run('solution');
    expect(Object.keys(found).sort()).toEqual(['demo_region', 'demo_visite']);
    expect(result.roleIds).toHaveLength(1);
  });

  it('dépendances refusées : le reste de l’analyse est rendu, avec un avertissement', async () => {
    const [source] = await listSources(gateway, 'app');
    const broken = { ...gateway, getRequiredComponents: () => Promise.reject(new Error('interdit')) };
    const result = await analyze(broken, directory, source!);
    expect(result.entities.some((e) => e.entity.logicalName === 'quote')).toBe(true);
    expect(result.warnings[0]).toContain('interdit');
  });
});

describe('XML de personnalisation', () => {
  it('sitemap : attribut, URL etn, URL etc, tableau de bord, privilège', () => {
    const id = '11111111-2222-3333-4444-555555555555';
    expect(
      parseSiteMap(
        `<SiteMap><Area><Group><SubArea Entity="Account"/><SubArea Url="/main.aspx?etn=lead&amp;pagetype=entitylist"/>` +
          `<SubArea Url="/_root/homepage.aspx?etc=2"/><SubArea DefaultDashboard="{${id.toUpperCase()}}"/>` +
          `<SubArea Url="https://exemple.fr"><Privilege Entity="quote" Privilege="Read"/></SubArea></Group></Area></SiteMap>`,
      ),
    ).toEqual({ entities: ['account', 'lead', '2'], required: ['quote'], dashboards: [id] });
  });

  it('XML vide ou illisible : aucun résultat, aucune erreur', () => {
    expect(parseSiteMap('')).toEqual({ entities: [], required: [], dashboards: [] });
    expect(parseForm('<form>').subgridEntities).toEqual([]);
    expect(parseViewJoins('')).toEqual([]);
  });

  it('jointures imbriquées', () => {
    expect(
      parseViewJoins(
        '<fetch><entity name="a"><link-entity name="B"><link-entity name="c"/></link-entity></entity></fetch>',
      ),
    ).toEqual(['b', 'c']);
  });
});

describe('enquête', () => {
  it('fait l’aller-retour en JSON', () => {
    const survey = createSurvey('Ventes', 'Démo', 'https://demo.example', 'App Espace Ventes');
    survey.filters.entities.allow = [pick('entities', 'Compte')];
    survey.options.verbs = ['Read', 'Share'];
    expect(parseSurvey(serializeSurvey(survey))).toEqual(survey);
  });

  it.each([
    ['pas du json', 'JSON valide'],
    ['{"schema":"autre"}', "n'est pas une enquête"],
    ['{"schema":"user-role-privilege-mapper/survey","version":99}', 'plus récente'],
  ])('refuse %s', (json, reason) => expect(() => parseSurvey(json)).toThrow(reason));

  it('nettoie un fichier abîmé, identifiant compris', () => {
    const survey = parseSurvey(
      '{"schema":"user-role-privilege-mapper/survey","version":1,"id":"../../x","filters":{"users":{"allow":[{"id":"A"},{"id":"a"},null,3]}},"options":{"verbs":["Hack"]}}',
    );
    expect(survey.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(survey.filters.users.allow).toEqual([{ id: 'a', key: 'a', label: 'a' }]);
    expect(survey.options.verbs.length).toBeGreaterThan(0);
  });

  it('se rattache à un autre environnement par clé, et signale ce qui manque', () => {
    const survey = createSurvey('x', '', '');
    survey.filters.roles.allow = [{ id: 'autre-id', key: 'COMMERCIAL', label: 'Commercial' }];
    survey.filters.users.deny = [{ id: 'inconnu', key: 'inconnu', label: 'Inconnu' }];
    const { survey: resolved, missing } = resolveSurvey(survey, buildCatalog(directory));
    expect(resolved.filters.roles.allow).toEqual([pick('roles', 'Commercial')]);
    expect(missing).toEqual([{ dimension: 'users', list: 'deny', ref: survey.filters.users.deny[0] }]);
  });
});

it('lit orgdborgsettings', () => {
  const xml = '<OrgSettings><EnableOwnershipAcrossBusinessUnits>true</EnableOwnershipAcrossBusinessUnits></OrgSettings>';
  expect(readOrgSetting(xml, 'EnableOwnershipAcrossBusinessUnits', false)).toBe(true);
  expect(readOrgSetting('', 'X', true)).toBe(true);
});
