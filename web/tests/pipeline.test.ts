import { beforeAll, describe, expect, it } from 'vitest';
import { AccessEngine } from '../src/core/access';
import { parseForm, parseSiteMap, parseViewJoins } from '../src/core/customizationXml';
import { arrange, type ArrangementOptions } from '../src/core/arrangement';
import { CATEGORIES, entityCategories } from '../src/core/entityCategories';
import { inLanguage } from '../src/core/environmentLanguage';
import { addLink, entityLinks, removeLink, type EntityLink } from '../src/core/entityLinks';
import {
  buildGraph,
  highlightAccess,
  highlightNode,
  linkEntities,
  scopedTargets,
  SurveyScope,
  type AccessGraph,
  type GraphNode,
  type NodeKind,
} from '../src/core/graph';
import { TEXT_FORMATS, type GraphStyle } from '../src/core/graphText';
import { layoutColumns } from '../src/core/layout';
import type { Directory, EntityInfo, Verb } from '../src/core/model';
import { buildCatalog, createSurvey, parseSurvey, resolveSurvey, serializeSurvey, type Dimension, type Survey } from '../src/core/survey';
import { analyze, listSources } from '../src/data/analysis';
import { loadAssignments, loadDirectory, readOrgSetting } from '../src/data/directory';
import { createDemoGateway, runFetch } from '../src/gateway/demoHost';
import { labels } from '../src/labels';
import { edgeText } from '../src/ui/labels';

const gateway = createDemoGateway();
let directory: Directory;
beforeAll(async () => {
  directory = await loadDirectory(gateway);
});

const pick = (dimension: Dimension, label: string) => {
  const ref = buildCatalog(directory)[dimension].find((r) => r.label.startsWith(label));
  if (!ref) throw new Error(`${dimension} ${label} absent de la démo`);
  return ref;
};

async function graphOf(configure: (survey: Survey) => void, groupIdenticalUsers = false) {
  const survey = createSurvey('test', 'Démo', '');
  configure(survey);
  const scope = new SurveyScope(directory, survey);
  const targets = scopedTargets(directory, scope);
  const candidates = directory.users.filter((u) => scope.candidate(u)).map((u) => u.id);
  const engine = new AccessEngine(directory, await loadAssignments(gateway, directory, candidates, [...targets.entities, ...targets.privileges]));
  const graph = buildGraph(engine, scope, targets, { groupIdenticalUsers });
  const arranged = (options: Partial<ArrangementOptions>) => arrange(directory, survey, { byUnit: false, entities: 'none', ...options });
  const layout = (options: Partial<ArrangementOptions> = {}) => layoutColumns(graph, arranged(options));
  const inOrder = (kind: string, options: Partial<ArrangementOptions>) =>
    [...layout(options).positions.keys()].map((n) => graph.nodes.find((x) => x.id === n)!).filter((n) => n.kind === kind);
  /** Noms d'une famille, dans l'ordre d'affichage. */
  const shown = (kind: string, options: Partial<ArrangementOptions> = {}) => inOrder(kind, options).map((n) => n.label);
  /** Cadres d'une famille, dans l'ordre d'affichage, avec leurs éléments. */
  const frames = (kind: string, options: Partial<ArrangementOptions>) => {
    const found: Record<string, string[]> = {};
    for (const node of inOrder(kind, options)) (found[arranged(options).group(node)?.label ?? ''] ??= []).push(node.label);
    return found;
  };
  const labels = (kind: string) => graph.nodes.filter((n) => n.kind === kind).map((n) => n.label).sort();
  const id = (label: string) => graph.nodes.find((n) => n.label === label)!.id;
  return { graph, engine, labels, id, layout, shown, frames, arranged };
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

  it('une équipe incluse désigne ses membres, sauf ceux exclus', async () => {
    const { labels } = await graphOf((s) => {
      s.filters.teams.refs = [pick('teams', 'Projet Atlas')];
      s.filters.users = { mode: 'exclude', order: 'auto', refs: [pick('users', 'Hugo')] };
    });
    expect(labels('user')).toEqual(['Marc Leroy']);
    expect(labels('team')).toEqual(['Projet Atlas']);
  });

  it('division avec ou sans ses enfants', async () => {
    const france = (children: boolean) =>
      graphOf((s) => {
        s.filters.businessUnits.refs = [pick('businessUnits', 'France')];
        s.options.includeChildBusinessUnits = children;
      });
    expect((await france(false)).labels('user')).toEqual(['Marc Leroy']);
    expect((await france(true)).labels('user')).toContain('Hugo Perrin');
    expect((await france(true)).labels('user')).not.toContain('Tom Wauters');
  });

  it('exclure une division écarte aussi ses enfants', async () => {
    const { labels } = await graphOf((s) => {
      s.filters.businessUnits = { mode: 'exclude', order: 'auto', refs: [pick('businessUnits', 'France')] };
    });
    expect(labels('user')).toContain('Tom Wauters');
    expect(labels('user')).not.toContain('Marc Leroy');
    expect(labels('user')).not.toContain('Hugo Perrin');
  });

  it('regroupe les utilisateurs aux accès identiques sans changer leur nombre', async () => {
    const configure = (s: Survey) => {
      s.filters.entities.refs = [pick('entities', 'Compte')];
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
      s.filters.users.refs = [pick('users', 'Nadia'), pick('users', 'Yann')];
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

  it('masquer les équipes ne laisse que les rôles attribués directement, sans changer le calcul', async () => {
    const { graph, labels, engine, layout } = await graphOf((s) => void (s.options.hideTeams = true));
    expect(labels('team')).toEqual([]);
    expect(graph.edges.filter((e) => e.kind === 'member' || e.source.startsWith('team:'))).toEqual([]);
    expect(layout().headers.map((h) => h.kind)).toEqual(['user', 'role', 'entity']);
    expect(labels('user')).toContain('Hugo Perrin');
    // Rôle reçu seulement par une équipe, et personnes qui n'ont que des rôles d'équipe.
    expect(labels('role')).toContain('Commercial');
    expect(labels('role')).not.toContain('Projet Atlas');
    expect(labels('user')).not.toContain('Technicien 1');
    expect(graph.usersWithoutAccess.map((u) => u.name)).toContain('Technicien 1');
    const hugo = directory.users.find((u) => u.name === 'Hugo Perrin')!;
    const opportunity = directory.entities.find((e) => e.logicalName === 'opportunity')!;
    expect(engine.explainUser(hugo, opportunity, 'Read').grants.some((g) => g.team?.name === 'Projet Atlas')).toBe(true);
  });

  it('une équipe masquée désigne encore ses membres', async () => {
    const { labels } = await graphOf((s) => {
      s.options.hideTeams = true;
      s.filters.teams.refs = [pick('teams', 'Projet Atlas')];
    });
    expect(labels('user')).toEqual(['Hugo Perrin', 'Marc Leroy']);
    expect(labels('team')).toEqual([]);
  });

  it('ne regroupe pas des personnes que seules des équipes masquées distinguent', async () => {
    const survey = createSurvey('test', 'Démo', '');
    survey.options.hideTeams = true;
    const [first, second] = directory.users.filter((u) => u.name.startsWith('Commercial Paris'));
    const role = directory.roles.find((r) => r.name === 'Commercial')!;
    survey.filters.users.refs = [first!, second!].map((u) => ({ id: u.id, key: u.login, label: u.name }));
    const scope = new SurveyScope(directory, survey);
    const targets = scopedTargets(directory, scope);
    const read = await loadAssignments(gateway, directory, [first!.id, second!.id], targets.entities);
    const users = (memberships: typeof read.memberships) => {
      const userRoles = [first!, second!].map((u) => ({ from: u.id, to: role.id }));
      const engine = new AccessEngine(directory, { ...read, userRoles, memberships });
      return buildGraph(engine, scope, targets, { groupIdenticalUsers: true }).nodes.filter((n) => n.kind === 'user');
    };
    expect(users(read.memberships)).toHaveLength(1);
    expect(users(read.memberships.filter((m) => m.from !== second!.id))).toHaveLength(2);
  });

  it('les exports suivent le graphe sans équipes', async () => {
    const { graph } = await graphOf((s) => void (s.options.hideTeams = true));
    const style: GraphStyle = {
      title: 't',
      kindLabels: labels.kinds,
      kindColors: { user: '#000000', team: '#000000', role: '#000000', entity: '#000000', privilege: '#000000' },
      group: () => null,
      edge: () => ({ label: '', color: '#000000', width: 1 }),
    };
    for (const format of TEXT_FORMATS) {
      const text = format.write(graph, style);
      expect(text, format.extension).toContain('Hugo Perrin');
      expect(text, format.extension).not.toContain('Ventes Lyon');
    }
  });

  it('retire les rôles exclus de l’affichage, pas du calcul', async () => {
    const { labels, engine } = await graphOf((s) => {
      s.filters.roles = { mode: 'exclude', order: 'auto', refs: [pick('roles', 'Commercial')] };
    });
    expect(labels('role')).not.toContain('Commercial');
    const hugo = directory.users.find((u) => u.name === 'Hugo Perrin')!;
    const account = directory.entities.find((e) => e.logicalName === 'account')!;
    expect(engine.explainUser(hugo, account, 'Read').granted).toBe(true);
  });
});

describe('ordre choisi', () => {
  const manual = (s: Survey, dimension: Dimension, ...labels: string[]) => {
    s.filters[dimension] = { mode: 'include', order: 'manual', refs: labels.map((l) => pick(dimension, l)) };
  };

  it('le graphe suit les entités et les rôles dans l’ordre donné', async () => {
    for (const names of [
      ['Tarif', 'Compte', 'Devis'],
      ['Devis', 'Tarif', 'Compte'],
    ]) {
      const { shown } = await graphOf((s) => {
        manual(s, 'entities', ...names);
        manual(s, 'roles', 'Lecture globale', 'Commercial', 'Administrateur');
      });
      expect(shown('entity')).toEqual(names);
      expect(shown('role')).toEqual(['Lecture globale', 'Commercial', 'Administrateur système']);
    }
  });

  it('en ordre automatique, celui du choix ne compte pas', async () => {
    const order = async (...names: string[]) =>
      (await graphOf((s) => void (s.filters.entities.refs = names.map((n) => pick('entities', n))))).shown('entity');
    expect(await order('Tarif', 'Compte', 'Devis')).toEqual(await order('Devis', 'Tarif', 'Compte'));
  });

  it('les personnes venues d’une équipe suivent celles choisies, et le cadre de division passe avant l’ordre', async () => {
    const { shown } = await graphOf((s) => {
      manual(s, 'users', 'Tom', 'Nadia');
      s.filters.teams.refs = [pick('teams', 'Projet Atlas')];
    });
    expect(shown('user').slice(0, 2)).toEqual(['Tom Wauters', 'Nadia Ferrand']);
    expect(shown('user').slice(2).sort()).toEqual(['Hugo Perrin', 'Marc Leroy']);
  });

  it('un groupe de personnes identiques prend la place de la première', async () => {
    const { shown } = await graphOf((s) => manual(s, 'users', 'Commercial Paris 3', 'Nadia', 'Commercial Paris 1'), true);
    expect(shown('user')).toEqual(['2 utilisateurs, Paris', 'Nadia Ferrand']);
  });

  it('l’ordre des divisions range les cadres, et leurs enfants les suivent', async () => {
    const units = async (...names: string[]) => {
      const { graph, layout } = await graphOf((s) => manual(s, 'businessUnits', ...names));
      const nodes = [...layout({ byUnit: true }).positions.keys()].map((n) => graph.nodes.find((x) => x.id === n)!);
      const seen = nodes.filter((n) => n.kind === 'user').map((n) => directory.businessUnits.find((b) => b.id === n.businessUnitId)!.name);
      return [...new Set(seen)];
    };
    const [first, second, ...others] = await units('Belgique', 'France');
    expect([first, second]).toEqual(['Belgique', 'France']);
    expect(others.sort()).toEqual(['Lyon', 'Paris']);
    expect((await units('France', 'Belgique')).pop()).toBe('Belgique');
  });

  it('une division passe avant ses descendantes, même quand leurs membres viendraient en premier', () => {
    const survey = createSurvey('x', '', '');
    const parents = { root: null, france: 'root', paris: 'france', bastille: 'paris', belgique: 'root' };
    const businessUnits = Object.entries(parents).map(([id, parentId]) => ({ id, name: id, parentId }));
    const refs = ['france', 'belgique'].map((id) => ({ id, key: id, label: id }));
    survey.filters.businessUnits = { mode: 'include', order: 'manual', refs };
    const nodes = ['bastille', 'belgique', 'paris', 'france', 'root'].map(
      (unit, i): GraphNode => ({ id: unit, kind: 'user', label: `${i}`, members: [unit], businessUnitId: unit }),
    );
    const arrangement = arrange({ ...directory, businessUnits }, survey, { byUnit: true, entities: 'none' });
    const graph: AccessGraph = { nodes, edges: [], usersInScope: 0, usersWithoutAccess: [] };
    const placed = [...layoutColumns(graph, arrangement).positions].sort(([, a], [, b]) => a.y - b.y);
    expect(placed.map(([id]) => id)).toEqual(['france', 'paris', 'bastille', 'belgique', 'root']);
  });

  it('se retrouve dans un autre environnement, où les identifiants diffèrent', () => {
    const survey = createSurvey('x', '', '');
    manual(survey, 'roles', 'Projet Atlas', 'Commercial');
    const elsewhere = parseSurvey(serializeSurvey(survey).replaceAll(/"id": "0{7}4-/g, '"id": "00000099-'));
    expect(elsewhere.filters.roles.refs[0]!.id).toMatch(/^00000099/);
    expect(resolveSurvey(elsewhere, buildCatalog(directory)).survey.filters.roles).toEqual(survey.filters.roles);
  });
});

describe('groupes d’entités', () => {
  const title = (french: string) => ({ names: { 1036: french }, id: '' });
  const table = (logicalName: string, privilege: string, extra: Partial<EntityInfo> = {}) => ({
    ...directory.entities[0]!,
    logicalName,
    custom: false,
    privileges: [{ id: privilege, verb: 'Read' as const }],
    ...extra,
  });

  it('catégorie : celle de l’éditeur de rôles, sinon « Autres »', () => {
    const categories = entityCategories([
      // Avant la table de la liste : l'ordre des métadonnées n'est pas connu.
      table('task', 'activite'),
      table('activitypointer', 'activite'),
      table('demo_appel', 'activite', { custom: true }),
      table('quote', 'devis'),
      // Une table de lignes a les privilèges de sa table principale.
      table('quotedetail', 'devis'),
      table('demo_visite', 'visite', { custom: true }),
      table('leadtoopportunitysalesprocess', 'flux', { processFlow: true }),
      table('demo_flux', 'flux2', { processFlow: true, custom: true }),
      table('theme', 'theme'),
    ]);
    expect(Object.fromEntries(categories)).toEqual({
      task: 'core',
      activitypointer: 'core',
      demo_appel: 'core',
      quote: 'sales',
      quotedetail: 'sales',
      demo_visite: 'custom',
      leadtoopportunitysalesprocess: 'processFlows',
      demo_flux: 'processFlows',
      theme: 'others',
    });
  });

  it('comme dans Dynamics : les cadres suivent l’ordre de l’éditeur, l’ordre manuel vaut à l’intérieur', async () => {
    const { frames } = await graphOf((s) => {
      s.filters.entities = {
        mode: 'include',
        order: 'manual',
        refs: ['Visite', 'Incident', 'Produit', 'Devis', 'Contact', 'Compte'].map((n) => pick('entities', n)),
      };
    });
    const found = frames('entity', { entities: 'category' });
    expect(Object.entries(found)).toEqual([
      ['Enregistrements principaux', ['Contact', 'Compte']],
      ['Ventes', ['Produit', 'Devis']],
      ['Service', ['Incident']],
      ['Tables personnalisées', ['Visite commerciale']],
    ]);
    expect(CATEGORIES.map((c) => labels.categories[c]).filter((c) => c in found)).toEqual(Object.keys(found));
  });

  it('selon le sitemap : zones et groupes dans l’ordre de la navigation, le reste à part', async () => {
    const { frames } = await graphOf((s) => {
      s.filters.entities.refs = ['Compte', 'Contact', 'Devis', 'Opportunité', 'Visite'].map((n) => pick('entities', n));
      s.origin.siteMap = [
        { entity: 'quote', area: title('Ventes'), group: title('Affaires') },
        { entity: 'account', area: title('Service'), group: title('Service') },
        { entity: 'opportunity', area: title('Ventes'), group: title('Suivi') },
      ];
    });
    expect(Object.entries(frames('entity', { entities: 'siteMap' })).map(([k, v]) => [k, v.sort()])).toEqual([
      ['Ventes › Affaires', ['Devis']],
      ['Ventes › Suivi', ['Opportunité']],
      ['Service', ['Compte']],
      ['Hors du sitemap', ['Contact', 'Visite commerciale']],
    ]);
  });

  describe('selon le sitemap, une entité hors navigation suit sa principale', () => {
    const place = (entity: string, group: string) => ({ entity, area: title('Ventes'), group: title(group) });
    const navigation = [place('quote', 'Affaires'), place('opportunity', 'Affaires'), place('account', 'Clients')];
    const outside = 'Hors du sitemap';
    const link = (main: string, linked: string): EntityLink => ({ main, linked });
    /** Groupe d'une entité, quels que soient les liens fournis et ajoutés. */
    const groupIn = (added: EntityLink[], removed: EntityLink[] = [], siteMap = navigation) => {
      const survey = createSurvey('t', '', '');
      survey.origin.siteMap = siteMap;
      survey.links = { added, removed };
      const { group } = arrange(directory, survey, { byUnit: false, entities: 'siteMap' });
      return (entity: string) =>
        group({ id: entity, kind: 'entity', label: '', members: [entity], businessUnitId: null })!.label;
    };

    it('par un lien fourni ou ajouté, mais pas par un lien retiré', () => {
      expect(groupIn([])('quotedetail')).toBe('Ventes › Affaires');
      expect(groupIn([], [link('quote', 'quotedetail')])('quotedetail')).toBe(outside);
      expect(groupIn([])('demo_visite')).toBe(outside);
      expect(groupIn([link('account', 'demo_visite')])('demo_visite')).toBe('Ventes › Clients');
    });

    it('jamais l’inverse, et une entité de la navigation garde sa place', () => {
      expect(groupIn([], [], [place('quotedetail', 'Affaires')])('quote')).toBe(outside);
      expect(groupIn([link('account', 'quote')])('quote')).toBe('Ventes › Affaires');
    });

    it('avec plusieurs principales, seulement si elles sont du même groupe', () => {
      expect(groupIn([link('quote', 'task'), link('opportunity', 'task')])('task')).toBe('Ventes › Affaires');
      expect(groupIn([link('quote', 'task'), link('account', 'task')])('task')).toBe(outside);
      // Une principale qui n'a pas de groupe n'empêche pas de suivre l'autre.
      expect(groupIn([link('quote', 'task'), link('contact', 'task')])('task')).toBe('Ventes › Affaires');
    });

    it('de lien en lien, sans tourner en rond', () => {
      const chain = [link('quotedetail', 'task'), link('task', 'demo_region')];
      expect(groupIn(chain)('demo_region')).toBe('Ventes › Affaires');
      expect(groupIn([...chain, link('account', 'task')])('demo_region')).toBe(outside);
      const loop = [link('task', 'demo_region'), link('demo_region', 'task')];
      expect(groupIn(loop)('task')).toBe(outside);
      expect(groupIn([...loop, link('account', 'demo_region')])('task')).toBe('Ventes › Clients');
    });

    it('même si la principale n’est pas montrée ; à l’écran, la suit quand elle l’est', async () => {
      const framesOf = async (...names: string[]) => {
        const { graph, arranged } = await graphOf((s) => {
          s.filters.entities.refs = names.map((n) => pick('entities', n));
          s.origin.siteMap = navigation;
        });
        const arrangement = arranged({ entities: 'siteMap' });
        const { positions } = layoutColumns(linkEntities(graph, entityLinks({ added: [], removed: [] })), arrangement);
        return [...positions.keys()]
          .map((id) => graph.nodes.find((n) => n.id === id)!)
          .filter((n) => n.kind === 'entity')
          .map((n) => [n.label, arrangement.group(n)!.label]);
      };
      expect(await framesOf('Ligne de devis')).toEqual([['Ligne de devis', 'Ventes › Affaires']]);
      const shown = await framesOf('Ligne de devis', 'Opportunité', 'Contact', 'Devis');
      expect(shown[shown.length - 1]).toEqual(['Contact', outside]);
      const names = shown.map(([name]) => name);
      expect(names.indexOf('Ligne de devis')).toBe(names.indexOf('Devis') + 1);
    });
  });

  it('titres du sitemap : langue choisie, sinon celle de base, sinon une autre, sinon l’identifiant', () => {
    const survey = createSurvey('t', '', '');
    survey.origin.siteMap = [
      { entity: 'account', area: { names: { 1033: 'Sales', 1036: 'Ventes' }, id: 'a' }, group: title('Clients') },
      { entity: 'quote', area: { names: { 1031: 'Vertrieb' }, id: 'b' }, group: { names: {}, id: 'g' } },
      { entity: 'task', area: { names: {}, id: '' }, group: { names: {}, id: '' } },
    ];
    const shown = (lcid: number | null) => {
      const { group } = arrange(inLanguage(directory, lcid), survey, { byUnit: false, entities: 'siteMap' });
      return survey.origin.siteMap.map(
        ({ entity }) => group({ id: entity, kind: 'entity', label: '', members: [entity], businessUnitId: null })!.label,
      );
    };
    expect(shown(null)).toEqual(['Ventes › Clients', 'Vertrieb › g', 'Sans titre']);
    expect(shown(1033)).toEqual(['Sales › Clients', 'Vertrieb › g', 'Sans titre']);
  });

  it('les groupes d’entités ne touchent ni aux divisions ni aux privilèges divers', async () => {
    const { frames } = await graphOf((s) => void (s.filters.privileges.refs = [pick('privileges', 'Imprimer')]));
    expect(frames('privilege', { entities: 'category' })).toEqual({ '': ['Imprimer'] });
    expect(Object.keys(frames('user', { entities: 'category' }))).toEqual(['']);
    expect(Object.keys(frames('user', { byUnit: true, entities: 'category' })).sort()).toEqual([
      'Belgique', 'France', 'Lyon', 'Paris', 'Siège',
    ]);
  });
});

describe('entités liées', () => {
  const links = (...pairs: [string, string][]): EntityLink[] => pairs.map(([main, linked]) => ({ main, linked }));
  const none = { added: [], removed: [] };
  /** Ordre des entités de l'enquête une fois liées. */
  const linkedOrder = async (
    pairs: EntityLink[],
    configure: (s: Survey) => void = () => undefined,
    options: Partial<ArrangementOptions> = {},
  ) => {
    const { graph, arranged } = await graphOf(configure);
    const linked = linkEntities(graph, pairs);
    return [...layoutColumns(linked, arranged(options)).positions.keys()].filter((id) => id.startsWith('entity:')).map((id) => id.slice(7));
  };
  const follows = (order: string[], main: string, ...linked: string[]) => {
    const at = order.indexOf(main);
    expect(new Set(order.slice(at + 1, at + 1 + linked.length)), order.join(' ')).toEqual(new Set(linked));
  };

  it('une table de lignes se choisit et se montre, avec l’origine de ses droits', async () => {
    const { graph } = await graphOf((s) => void (s.filters.entities.refs = [pick('entities', 'Ligne de devis')]));
    expect(graph.nodes.filter((n) => n.kind === 'entity')).toMatchObject([{ label: 'Ligne de devis', rightsFrom: 'Devis' }]);
    const actions = graph.edges.filter((e) => e.kind === 'privilege').flatMap((e) => Object.keys(e.verbs));
    expect(new Set(actions)).toEqual(new Set(['Read', 'Write', 'Delete']));
  });

  it('se suivent dans la colonne, la principale en premier', async () => {
    follows(await linkedOrder(entityLinks(none)), 'quote', 'quotedetail');
    follows(await linkedOrder(entityLinks(none)), 'product', 'pricelevel');
    follows(await linkedOrder(links(['task', 'account'], ['task', 'quote'], ['quote', 'demo_region'])), 'task', 'account', 'quote', 'demo_region');
  });

  it('liée à plusieurs, suit la première affichée ; en boucle, aucune ne se perd', async () => {
    const order = await linkedOrder(links(['account', 'task'], ['incident', 'task']));
    const first = order.indexOf('account') < order.indexOf('incident') ? 'account' : 'incident';
    follows(order, first, 'task');
    const loop = await linkedOrder(links(['account', 'task'], ['task', 'account']));
    expect([...loop].sort()).toEqual([...order].sort());
    expect(Math.abs(loop.indexOf('account') - loop.indexOf('task'))).toBe(1);
  });

  it('le groupe et l’ordre manuel passent avant les liens', async () => {
    const pair = links(['account', 'demo_region']);
    const grouped = await linkedOrder(pair, undefined, { entities: 'category' });
    expect(grouped.indexOf('demo_region')).toBeGreaterThan(grouped.indexOf('incident'));
    const chosen = ['Région', 'Devis', 'Compte'].map((n) => pick('entities', n));
    const manual = await linkedOrder(pair, (s) => void (s.filters.entities = { mode: 'include', order: 'manual', refs: chosen }));
    expect(manual).toEqual(['demo_region', 'quote', 'account']);
  });

  it('un lien ne change aucun accès, n’ajoute aucune entité et n’est pas suivi', async () => {
    const { graph } = await graphOf((s) => void (s.filters.entities.refs = ['Devis', 'Ligne', 'Compte'].map((n) => pick('entities', n))));
    const linked = linkEntities(graph, [...entityLinks(none), ...links(['quote', 'quote'])]);
    expect(linked.nodes).toBe(graph.nodes);
    expect(linked.edges.slice(0, graph.edges.length)).toEqual(graph.edges);
    expect(linked.edges.slice(graph.edges.length)).toMatchObject([{ source: 'entity:quote', target: 'entity:quotedetail', kind: 'link' }]);
    const alone = highlightNode(graph, 'entity:quote');
    const lit = highlightNode(linked, 'entity:quote');
    expect([...lit.nodes].filter((id) => !alone.nodes.has(id))).toEqual(['entity:quotedetail']);
    expect(lit.edges.size).toBe(alone.edges.size + 1);
  });

  it('les liens fournis se retirent et se remettent ; un lien ajouté puis retiré ne laisse rien', () => {
    const [provided, own] = [{ main: 'quote', linked: 'quotedetail' }, { main: 'account', linked: 'demo_visite' }];
    const removed = removeLink(none, provided);
    expect(entityLinks(none)).toContainEqual(provided);
    expect(entityLinks(removed)).not.toContainEqual(provided);
    expect(addLink(removed, provided)).toEqual(none);
    expect(addLink(none, provided)).toEqual(none);
    expect(entityLinks(addLink(none, own))).toContainEqual(own);
    expect(addLink(addLink(none, own), own).added).toEqual([own]);
    expect(removeLink(addLink(none, own), own)).toEqual(none);
  });
});

describe('privilèges divers', () => {
  const withPrivileges = (...labels: string[]) => (s: Survey) => {
    s.filters.privileges.refs = labels.map((l) => pick('privileges', l));
  };

  it('écarte ceux des tables, et garde ceux dont le nom ressemble à une action de table', () => {
    const names = directory.privileges.map((p) => p.name);
    expect(names).toContain('prvReadAuditSummary');
    expect(names).toContain('prvPublishArticle');
    expect(names).not.toContain('prvReaddemo_region');
    expect(names).not.toContain('prvReadAccount');
    expect(pick('privileges', 'Process Mining Export Data').key).toBe('prvProcessMiningExportData');
  });

  it("n'en montre aucun sans choix, et seulement ceux choisis", async () => {
    expect((await graphOf(() => undefined)).labels('privilege')).toEqual([]);
    const { labels, graph, id } = await graphOf(withPrivileges('Exporter vers Excel', 'Afficher la synthèse'));
    expect(labels('privilege')).toEqual(["Afficher la synthèse d'audit", 'Exporter vers Excel']);
    expect(labels('entity')).toContain('Compte');
    const holders = graph.edges.filter((e) => e.target === id('Exporter vers Excel'));
    expect(holders.map((e) => e.verbs)).toEqual([{ Hold: 8 }, { Hold: 8 }, { Hold: 8 }]);
  });

  it('les place sous les entités, dans la même colonne', async () => {
    const { graph, layout } = await graphOf(withPrivileges('Exporter vers Excel', 'Imprimer'));
    const { positions, headers } = layout({ byUnit: true, entities: 'category' });
    const at = (kind: string) => graph.nodes.filter((n) => n.kind === kind).map((n) => positions.get(n.id)!);
    expect(Math.min(...at('privilege').map((p) => p.y))).toBeGreaterThan(Math.max(...at('entity').map((p) => p.y)));
    expect(at('privilege')[0]!.x).toBe(at('entity')[0]!.x);
    const header = headers.find((h) => h.kind === 'privilege')!;
    expect(header.y).toBeGreaterThan(Math.max(...at('entity').map((p) => p.y)));
    expect(header.y).toBeLessThan(Math.min(...at('privilege').map((p) => p.y)));
  });

  it("isole le chemin qui donne l'export Excel", async () => {
    const { graph, id } = await graphOf(withPrivileges('Exporter vers Excel'));
    const access = highlightAccess(graph, id('Claire Dumas'), id('Exporter vers Excel'), 'Hold');
    const names = [...access.nodes].map((n) => graph.nodes.find((x) => x.id === n)!.label).sort();
    expect(names).toEqual(['Claire Dumas', 'Direction', 'Exporter vers Excel', 'Lecture globale', 'Responsable des ventes']);
  });

  it("environnement sans accès à la liste : le reste se charge, avec un avertissement", async () => {
    const broken = {
      ...gateway,
      fetchAll: (fetch: string) =>
        fetch.includes('entity name="privilege"') ? Promise.reject(new Error('interdit')) : gateway.fetchAll(fetch),
    };
    const loaded = await loadDirectory(broken);
    expect(loaded.privileges).toEqual([]);
    expect(loaded.users.length).toBe(directory.users.length);
    expect(loaded.warnings[0]!.text()).toContain('interdit');
  });
});

describe('export texte', () => {
  const NAME = 'R&D "Nord" <b>__x__</b> \\n #1;';
  const style: GraphStyle = {
    title: 'Essai',
    kindLabels: { user: 'Utilisateurs', team: 'Équipes', role: 'Rôles', entity: 'Entités', privilege: 'Privilèges' },
    kindColors: { user: '#111111', team: '#222222', role: '#333333', entity: '#444444', privilege: '#555555' },
    group: () => null,
    edge: (edge) => ({ label: edge.kind === 'privilege' ? 'Lire' : '', color: '#123456', width: 1.75 }),
  };
  const node = (id: string, kind: NodeKind, label: string): GraphNode => ({ id, kind, label, members: [id], businessUnitId: null });
  const graph: AccessGraph = {
    nodes: [node('user:a', 'user', NAME), node('role:r', 'role', 'Rôle'), node('privilege:p', 'privilege', 'Exporter')],
    edges: [
      { id: '1', source: 'user:a', target: 'role:r', kind: 'assigned', verbs: {} },
      { id: '2', source: 'role:r', target: 'privilege:p', kind: 'privilege', verbs: { Hold: 8 } },
      { id: '3', source: 'user:a', target: 'user:a', kind: 'hierarchy', verbs: {} },
    ],
    usersInScope: 1,
    usersWithoutAccess: [],
  };
  const write = (extension: string) => TEXT_FORMATS.find((f) => f.extension === extension)!.write(graph, style);

  it('garde l’ordre reçu, que ni Graphviz ni PlantUML ne suivent sans contrainte', () => {
    const people = ['c', 'a', 'b'].map((n) => node(`user:${n}`, 'user', n));
    const ordered = { ...graph, nodes: [...people, ...graph.nodes.slice(1)], edges: [] };
    const text = (extension: string) => TEXT_FORMATS.find((f) => f.extension === extension)!.write(ordered, style);
    for (const { extension } of TEXT_FORMATS) {
      const places = ['c', 'a', 'b'].map((n) => text(extension).search(new RegExp(`["\\[>]${n}["\\]<]`)));
      expect(places, extension).toEqual([...places].sort((a, b) => a - b));
      expect(Math.min(...places), extension).toBeGreaterThan(0);
    }
    expect(text('dot')).toContain('{ rank=same; edge [style=invis]; n1 -> n2 -> n3; }');
    expect(text('puml')).toContain('title_user -[hidden]right- n1\nn1 -[hidden]right- n2\nn2 -[hidden]right- n3\n');
  });

  it('garde les cadres de l’écran, sauf pour un élément qui n’en a pas', () => {
    const entities = ['a', 'b', 'c'].map((n) => node(`entity:${n}`, 'entity', n));
    const group = (n: GraphNode) => (n.label === 'c' ? null : { id: 'v', label: 'Ventes "Nord"' });
    const text = (extension: string) =>
      TEXT_FORMATS.find((f) => f.extension === extension)!.write({ ...graph, nodes: entities, edges: [] }, { ...style, group });
    expect(text('dot')).toMatch(/subgraph cluster_entity_1 \{\s+label="Ventes \\"Nord\\"";\s+n1 .*\s+n2 .*\s+\}\s+n3 /);
    expect(text('mmd')).toMatch(/subgraph entitys_1\["Ventes #34;Nord#34;"\]\s+n1\["a"\]\s+n2\["b"\]\s+end\s+n3\["c"\]\s+end/);
    expect(text('puml')).toContain('label "<i>Ventes <U+0022>Nord<U+0022>" as title_entity_1\n');
    expect(text('puml')).toContain('title_entity -[hidden]right- title_entity_1\ntitle_entity_1 -[hidden]right- n1\n');
    const xml = new DOMParser().parseFromString(text('graphml'), 'text/xml');
    expect(Array.from(xml.querySelectorAll('node'), (n) => n.querySelector('[key=group]')?.textContent)).toEqual([
      'Ventes "Nord"',
      'Ventes "Nord"',
      undefined,
    ]);
  });

  it('distingue un lien d’un accès, et nomme la table d’où viennent les droits', () => {
    const line = { ...node('entity:l', 'entity', 'Ligne'), rightsFrom: 'Devis "A"' };
    const linked: AccessGraph = {
      ...graph,
      nodes: [node('entity:d', 'entity', 'Devis'), line],
      edges: [{ id: '1', source: 'entity:d', target: 'entity:l', kind: 'link', verbs: {} }],
    };
    const text = (extension: string) => TEXT_FORMATS.find((f) => f.extension === extension)!.write(linked, style);
    expect(text('dot')).toContain('"Ligne (droits de Devis \\"A\\")"');
    expect(text('dot')).toMatch(/n1 -> n2 \[.*style=dotted, dir=none, constraint=false\]/);
    expect(text('puml')).toContain('n1 ~[#123456]right~ n2');
    expect(text('mmd')).toContain('n1 -.- n2');
    expect(text('graphml')).toContain('<data key="link">link</data>');
  });

  it('PlantUML : balisage, directives et accents codés', () => {
    const text = write('puml');
    expect(text.startsWith('@startuml\n')).toBe(true);
    expect(text).toContain('R<U+0026>D <U+0022>Nord<U+0022> <U+003C>b<U+003E><U+005F>_x');
    expect(text).toContain('n2 -[#123456,thickness=2]-> n3 : Lire');
    expect(text).toContain('"R<U+00F4>le"');
    expect(text).toMatch(/^[\x00-\x7f]*$/);
    expect(text).toContain('n1 .[#123456]right.> n1\n');
  });

  it('Mermaid : guillemets, dièses et chevrons codés', () => {
    const text = write('mmd');
    expect(text).toContain('n1["R#38;D #34;Nord#34; #60;b#62;');
    expect(text).toContain('n2 -->|"Lire"| n3');
    expect(text).toContain('n1 -.-> n1');
  });

  it('DOT : guillemets et barres obliques échappés', () => {
    expect(write('dot')).toContain('n1 [label="R&amp;D \\"Nord\\" <b>__x__</b> \\\\n #1;"');
  });

  it('GraphML : XML valide, noms intacts, références résolues', () => {
    const xml = new DOMParser().parseFromString(write('graphml'), 'text/xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    expect(xml.querySelector('node data[key="label"]')!.textContent).toBe(NAME);
    const ids = Array.from(xml.querySelectorAll('node'), (n) => n.getAttribute('id'));
    for (const edge of xml.querySelectorAll('edge')) expect(ids).toContain(edge.getAttribute('target'));
  });

  it("libellé d'arête : actions groupées par portée, limitées aux actions choisies", () => {
    const edge = { ...graph.edges[1]!, verbs: { Create: 1, Read: 8, Append: 8 } as const };
    expect(edgeText(edge, [])).toBe('Lire, Ajouter (Organisation) · Créer (Utilisateur)');
    expect(edgeText(edge, ['Create'])).toBe('Créer (Utilisateur)');
    expect(edgeText(edge, ['Create', 'Read', 'Delete'])).toBe('Lire (Organisation) · Créer (Utilisateur)');
    expect(edgeText(graph.edges[1]!, ['Read'])).toBe('Organisation');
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
    const sales = { names: { 1033: 'Sales', 1036: 'Ventes' }, id: 'v' };
    const deals = { names: { 1036: 'Affaires' }, id: 'g' };
    expect(result.siteMap).toEqual([
      { entity: 'account', area: sales, group: { names: { 1033: 'Customers', 1036: 'Clients' }, id: 'c' } },
      { entity: 'opportunity', area: sales, group: deals },
      { entity: 'demo_visite', area: sales, group: deals },
    ]);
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
    expect(result.siteMap).toEqual([]);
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
    const untitled = { names: {}, id: '' };
    expect(
      parseSiteMap(
        `<SiteMap><Area><Group><SubArea Entity="Account"/><SubArea Url="/main.aspx?etn=lead&amp;pagetype=entitylist"/>` +
          `<SubArea Url="/_root/homepage.aspx?etc=2"/><SubArea DefaultDashboard="{${id.toUpperCase()}}"/>` +
          `<SubArea Url="https://exemple.fr"><Privilege Entity="quote" Privilege="Read"/></SubArea></Group></Area></SiteMap>`,
      ),
    ).toEqual({
      places: ['account', 'lead', '2'].map((entity) => ({ entity, area: untitled, group: untitled })),
      required: ['quote'],
      dashboards: [id],
    });
  });

  it('sitemap : titres dans toutes leurs langues, et l’identifiant ; premier emplacement seulement', () => {
    const titles = (...list: [number, string][]) =>
      `<Titles>${list.map(([lcid, title]) => `<Title LCID="${lcid}" Title="${title}"/>`).join('')}</Titles>`;
    const xml =
      `<SiteMap><Area Id="s">${titles([1033, 'Sales'], [1036, 'Ventes'])}<Group Id="g1">${titles([1033, 'Work'])}` +
      '<SubArea Entity="lead"/></Group><Group Id="g2"><SubArea Entity="account"/></Group></Area>' +
      '<Area Id="x"><Group Id="g3"><SubArea Entity="lead"/></Group></Area></SiteMap>';
    const area = { names: { 1033: 'Sales', 1036: 'Ventes' }, id: 's' };
    expect(parseSiteMap(xml).places).toEqual([
      { entity: 'lead', area, group: { names: { 1033: 'Work' }, id: 'g1' } },
      { entity: 'account', area, group: { names: {}, id: 'g2' } },
    ]);
  });

  it('XML vide ou illisible : aucun résultat, aucune erreur', () => {
    expect(parseSiteMap('')).toEqual({ places: [], required: [], dashboards: [] });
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
    survey.filters.entities.refs = [pick('entities', 'Compte')];
    survey.options.verbs = ['Read', 'Share'];
    survey.origin.siteMap = [
      { entity: 'account', area: { names: { 1033: 'Sales', 1036: 'Ventes' }, id: 'v' }, group: { names: {}, id: 'c' } },
    ];
    survey.links = { added: [{ main: 'account', linked: 'absente_ici' }], removed: [{ main: 'quote', linked: 'quotedetail' }] };
    expect(parseSurvey(serializeSurvey(survey))).toEqual(survey);
  });

  it.each([
    ['pas du json', 'JSON valide'],
    ['{"schema":"autre"}', "n'est pas une enquête"],
    ['{"schema":"user-role-privilege-mapper/survey","version":99}', 'plus récente'],
  ])('refuse %s', (json, reason) => expect(() => parseSurvey(json)).toThrow(reason));

  it("lit une enquête v1, d'avant les privilèges divers", () => {
    const survey = createSurvey('ancienne', '', '');
    survey.filters.entities.refs = [pick('entities', 'Compte')];
    const filters = { entities: { allow: survey.filters.entities.refs, deny: [] } };
    expect(parseSurvey(JSON.stringify({ ...survey, version: 1, filters }))).toEqual(survey);
  });

  it('nettoie un fichier abîmé, identifiant compris', () => {
    const survey = parseSurvey(
      '{"schema":"user-role-privilege-mapper/survey","version":1,"id":"../../x","filters":{"users":{"allow":[{"id":"A"},{"id":"a"},null,3]}},"options":{"verbs":["Hack"]},"origin":{"siteMap":[null,{"area":{},"group":{}},{"entity":"lead","area":"x","group":"y"},{"entity":"Lead","area":{"names":{"1036":"Ventes","x":"y","1033":3}},"group":{"names":[],"id":4}},{"entity":"lead","area":{},"group":{}}]},"links":{"added":[null,{"main":"a"},{"main":"a","linked":"a"},{"main":"A","linked":"b"},{"main":"a","linked":"b"}],"removed":3}}',
    );
    expect(survey.links).toEqual({ added: [{ main: 'a', linked: 'b' }], removed: [] });
    expect(survey.origin.siteMap).toEqual([
      { entity: 'lead', area: { names: { 1036: 'Ventes' }, id: '' }, group: { names: {}, id: '' } },
    ]);
    expect(survey.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(survey.filters.users.refs).toEqual([{ id: 'a', key: 'a', label: 'a' }]);
    expect(survey.options.verbs.length).toBeGreaterThan(0);
  });

  it('se rattache à un autre environnement par clé, et signale ce qui manque', () => {
    const survey = createSurvey('x', '', '');
    survey.filters.roles.refs = [{ id: 'autre-id', key: 'COMMERCIAL', label: 'Commercial' }];
    survey.filters.users = { mode: 'exclude', order: 'auto', refs: [{ id: 'inconnu', key: 'inconnu', label: 'Inconnu' }] };
    const { survey: resolved, missing } = resolveSurvey(survey, buildCatalog(directory));
    expect(resolved.filters.roles.refs).toEqual([pick('roles', 'Commercial')]);
    expect(missing).toEqual([{ dimension: 'users', ref: survey.filters.users.refs[0] }]);
  });
});

it('lit orgdborgsettings', () => {
  const xml = '<OrgSettings><EnableOwnershipAcrossBusinessUnits>true</EnableOwnershipAcrossBusinessUnits></OrgSettings>';
  expect(readOrgSetting(xml, 'EnableOwnershipAcrossBusinessUnits', false)).toBe(true);
  expect(readOrgSetting('', 'X', true)).toBe(true);
});
