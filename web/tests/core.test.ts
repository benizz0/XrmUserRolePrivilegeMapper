// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { moveItem, type Arrangement } from '../src/core/arrangement';
import { leftOutAsApplication, SurveyScope, type AccessGraph, type GraphNode, type NodeKind } from '../src/core/graph';
import { layoutColumns, NODE_HEIGHT, NODE_WIDTH } from '../src/core/layout';
import { AccessMode, Depth, type Directory, type User } from '../src/core/model';
import { privilegeLabel } from '../src/core/privilegeLabels';
import {
  copySurvey,
  createSurvey,
  isFromEnvironment,
  parseSurvey,
  readSurvey,
  resolveSurvey,
  serializeSurvey,
  SURVEY_VERSION,
  type Catalog,
  type Ref,
} from '../src/core/survey';
import { fetchXml, isEqual, isIn, where } from '../src/gateway/fetchXml';
import { edgeDepth } from '../src/ui/labels';

describe('FetchXML', () => {
  it('trie toujours et code les valeurs venues des données', () => {
    const query = fetchXml('role', {
      attributes: ['roleid', 'name'],
      body: where(isEqual('name', `R&D "<Nord>"`), isIn('roleid', ['a', '<b>'])),
      order: 'roleid',
    });
    expect(query).toBe(
      '<fetch no-lock="true"><entity name="role"><attribute name="roleid"/><attribute name="name"/>' +
        '<filter type="and"><condition attribute="name" operator="eq" value="R&amp;D &quot;&lt;Nord&gt;&quot;"/>' +
        '<condition attribute="roleid" operator="in"><value>a</value><value>&lt;b&gt;</value></condition></filter>' +
        '<order attribute="roleid"/></entity></fetch>',
    );
  });
});

describe('noms de privilèges', () => {
  it.each([
    ['prvExportToExcel', 'Exporter vers Excel'],
    ['prvProcessMiningExportData', 'Process Mining Export Data'],
    ['prvUseAIBuilder', 'Use AI Builder'],
    ['prvdemo_Approve2Steps', 'demo Approve2 Steps'],
  ])('%s : %s', (name, label) => expect(privilegeLabel(name)).toBe(label));
});

describe('disposition', () => {
  const node = (kind: NodeKind, n: number, businessUnitId: string | null = null): GraphNode => ({
    id: `${kind}:${n}`,
    kind,
    label: `${kind} ${n}`,
    members: [],
    businessUnitId,
  });
  const graph = (nodes: GraphNode[], edges: AccessGraph['edges'] = []): AccessGraph => ({
    nodes,
    edges,
    usersInScope: 0,
    usersWithoutAccess: [],
  });
  const free: Arrangement = { rank: () => Infinity, group: () => null };
  const byUnits: Arrangement = {
    ...free,
    group: (n) => (n.businessUnitId ? { id: n.businessUnitId, label: n.businessUnitId, rank: Infinity } : null),
  };
  const many = (kind: NodeKind, count: number, unit: (n: number) => string | null = () => null) =>
    Array.from({ length: count }, (_, n) => node(kind, n, unit(n)));

  it.each([false, true])('aucun nœud ne se chevauche, même replié sur plusieurs colonnes (par division : %s)', (byUnit) => {
    const nodes = [
      ...many('user', 130, (n) => `d${n % 7}`),
      ...many('team', 12, (n) => `d${n % 3}`),
      ...many('role', 30),
      ...many('entity', 60),
      ...many('privilege', 40),
    ];
    const points = [...layoutColumns(graph(nodes), byUnit ? byUnits : free).positions.values()];
    expect(points).toHaveLength(nodes.length);
    const overlaps = points.filter((a, i) =>
      points.some((b, j) => j > i && Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT),
    );
    expect(overlaps).toEqual([]);
  });

  it('saute une famille absente sans laisser de colonne vide', () => {
    const { headers } = layoutColumns(graph([node('user', 1), node('role', 1)]), free);
    const [users, roles] = headers;
    expect(headers.map((h) => h.kind)).toEqual(['user', 'role']);
    expect(roles!.x - users!.x).toBeLessThan(2 * NODE_WIDTH);
  });

  it('rapproche les nœuds reliés pour limiter les croisements', () => {
    const edge = (source: string, target: string) => ({ id: source + target, source, target, kind: 'assigned' as const, verbs: {} });
    const { positions } = layoutColumns(
      graph([...many('user', 2), ...many('role', 2)], [edge('user:0', 'role:1'), edge('user:1', 'role:0')]),
      free,
    );
    const y = (id: string) => positions.get(id)!.y;
    expect(Math.sign(y('user:0') - y('user:1'))).toBe(Math.sign(y('role:1') - y('role:0')));
  });

  it("supporte un graphe vide", () => {
    expect(layoutColumns(graph([]), byUnits)).toEqual({ positions: new Map(), headers: [] });
  });
});

it.each([
  [0, 2, 'bca'],
  [2, 0, 'cab'],
  [1, 1, 'abc'],
])('déplacer de %i à %i donne %s', (from, to, result) => expect(moveItem([...'abc'], from, to).join('')).toBe(result));

describe("largeur d'une arête", () => {
  const edge = (verbs: AccessGraph['edges'][number]['verbs']) => ({ id: '', source: '', target: '', kind: 'privilege' as const, verbs });

  it("suit l'action choisie, sinon la plus large", () => {
    const rights = edge({ Read: Depth.Global, Write: Depth.Basic });
    expect(edgeDepth(rights, null)).toBe(Depth.Global);
    expect(edgeDepth(rights, 'Write')).toBe(Depth.Basic);
    expect(edgeDepth(rights, 'Delete')).toBe(Depth.None);
  });

  it("un privilège divers ne dépend pas de l'action choisie", () => {
    expect(edgeDepth(edge({ Hold: Depth.Global }), 'Delete')).toBe(Depth.Global);
  });
});

describe("portée d'une enquête", () => {
  const user = (id: string, extra: Partial<User> = {}): User => ({
    id,
    name: id,
    login: id,
    businessUnitId: 'siege',
    managerId: null,
    positionId: null,
    disabled: false,
    application: false,
    accessMode: AccessMode.ReadWrite,
    ...extra,
  });
  const directory = { businessUnits: [{ id: 'siege', name: 'Siège', parentId: null }] } as unknown as Directory;
  const ref = (id: string): Ref => ({ id, key: id, label: id });

  it("les comptes désactivés et d'application ne viennent que sur demande", () => {
    const survey = createSurvey('t', '', '');
    const all = [user('actif'), user('parti', { disabled: true }), user('robot', { application: true })];
    const kept = () => all.filter((u) => new SurveyScope(directory, survey).candidate(u)).map((u) => u.id);
    expect(kept()).toEqual(['actif']);
    survey.options.includeDisabledUsers = true;
    expect(kept()).toEqual(['actif', 'parti']);
    survey.options.includeApplicationUsers = true;
    expect(kept()).toEqual(['actif', 'parti', 'robot']);
  });

  it("un utilisateur d'application se reconnaît à sa nature, pas à son nom, et le choisir ne suffit pas à le montrer", () => {
    const survey = createSurvey('t', '', '');
    const all = [user('# personne'), user('robot', { application: true })];
    survey.filters.users = { mode: 'include', order: 'auto', refs: all.map((u) => ref(u.id)) };
    const leftOut = () => all.filter((u) => leftOutAsApplication(u, survey.options)).map((u) => u.id);
    const kept = () => all.filter((u) => new SurveyScope(directory, survey).user(u, [])).map((u) => u.id);
    expect([leftOut(), kept()]).toEqual([['robot'], ['# personne']]);
    survey.options.includeApplicationUsers = true;
    expect([leftOut(), kept()]).toEqual([[], ['# personne', 'robot']]);
  });

  it.each([
    ['include', [], ['a', 'b', 'c']],
    ['exclude', [], ['a', 'b', 'c']],
    ['include', ['b'], ['b']],
    ['exclude', ['b'], ['a', 'c']],
  ] as const)('mode %s, choisis %j : il reste %j', (mode, chosen, kept) => {
    const survey = createSurvey('t', '', '');
    survey.filters.users = { mode, order: 'auto', refs: chosen.map(ref) };
    const scope = new SurveyScope(directory, survey);
    expect([user('a'), user('b'), user('c')].filter((u) => scope.user(u, [])).map((u) => u.id)).toEqual(kept);
  });

  it('chaque onglet a son mode : une équipe incluse ne ramène pas une personne exclue', () => {
    const team = (id: string) => ({ id, name: id, businessUnitId: 'siege', type: 0 });
    const survey = createSurvey('t', '', '');
    survey.filters.teams = { mode: 'include', order: 'auto', refs: [ref('t1')] };
    survey.filters.users = { mode: 'exclude', order: 'auto', refs: [ref('b')] };
    const kept = () => {
      const scope = new SurveyScope(directory, survey);
      const people = [user('a'), user('b'), user('c')];
      return people.filter((u) => scope.user(u, u.id === 'c' ? [team('t2')] : [team('t1')])).map((u) => u.id);
    };
    expect(kept()).toEqual(['a']);
    survey.filters.users.mode = 'include';
    expect(kept()).toEqual(['a', 'b']);
    survey.filters.teams.mode = 'exclude';
    expect(kept()).toEqual(['b']);
  });
});

describe('enquête', () => {
  /** Une enquête telle que la version 2 l'enregistrait. */
  const old = (filters: Record<string, { allow: Ref[]; deny: Ref[] }>) =>
    readSurvey(JSON.stringify({ ...createSurvey('t', '', ''), version: 2, filters }));
  const item = (id: string): Ref => ({ id, key: id, label: id });

  it('relit les deux listes de la version 2, sans rien signaler si un onglet n’en utilisait qu’une', () => {
    const { survey, dropped } = old({
      entities: { allow: [item('account')], deny: [] },
      roles: { allow: [], deny: [item('r')] },
      teams: { allow: [], deny: [] },
    });
    expect(survey.version).toBe(SURVEY_VERSION);
    expect(survey.filters.entities).toEqual({ mode: 'include', order: 'auto', refs: [item('account')] });
    expect(survey.filters.roles).toEqual({ mode: 'exclude', order: 'auto', refs: [item('r')] });
    expect(survey.filters.teams).toEqual({ mode: 'include', order: 'auto', refs: [] });
    expect(dropped).toEqual([]);
  });

  it('signale ce qu’un onglet mélangé de la version 2 excluait', () => {
    const { survey, dropped } = old({
      businessUnits: { allow: [item('france')], deny: [item('lyon')] },
      users: { allow: [item('a')], deny: [item('a')] },
    });
    expect(survey.filters.businessUnits).toEqual({ mode: 'include', order: 'auto', refs: [item('france')] });
    // Inclure une liste devenue vide aurait tout montré, y compris la personne exclue.
    expect(survey.filters.users).toEqual({ mode: 'exclude', order: 'auto', refs: [item('a')] });
    expect(dropped.map((d) => `${d.dimension} ${d.ref.id}`)).toEqual(['users a', 'businessUnits lyon']);
  });

  it('les privilèges divers ne s’excluent pas, même demandé par le fichier', () => {
    const survey = createSurvey('t', '', '');
    survey.filters.privileges = { mode: 'exclude', order: 'auto', refs: [item('p')] };
    expect(parseSurvey(serializeSurvey(survey)).filters.privileges).toEqual({ mode: 'include', order: 'auto', refs: [] });
  });

  it('reconnaît son environnement au GUID d’organisation, quelle que soit l’URL', () => {
    const org = '0b0b0b0b-0000-4000-8000-00000000000a';
    const url = 'https://demo.example/a';
    expect(isFromEnvironment({ url, organizationId: org }, org.toUpperCase())).toBe(true);
    expect(isFromEnvironment({ url: 'https://demo.example/b', organizationId: org }, org)).toBe(true);
    expect(isFromEnvironment({ url, organizationId: '0b0b0b0b-0000-4000-8000-00000000000b' }, org)).toBe(false);
    // Ni repli sur l'URL, ni enquête sans origine reconnue.
    expect(isFromEnvironment({ url, organizationId: '' }, org)).toBe(false);
    expect(isFromEnvironment({ url: '', organizationId: org }, org)).toBe(false);
    expect(isFromEnvironment({ url, organizationId: '' }, '')).toBe(false);
  });

  it('relit le GUID d’organisation en minuscules, et ignore ce qui n’en est pas un', () => {
    const read = (organizationId: unknown) =>
      parseSurvey(JSON.stringify({ ...createSurvey('t', '', ''), origin: { organizationId } })).origin.organizationId;
    expect(read('0B0B0B0B-0000-4000-8000-00000000000A')).toBe('0b0b0b0b-0000-4000-8000-00000000000a');
    expect(read('pas un guid')).toBe('');
    expect(read(12)).toBe('');
  });

  it('se copie vers un autre environnement sans toucher à l’originale', () => {
    const original = createSurvey('Ventes', 'Recette', 'https://demo.example/recette', 'Ventes');
    original.createdOn = original.modifiedOn = '2020-01-01T00:00:00.000Z';
    const before = serializeSurvey(original);
    const target = { environment: 'Production', url: 'https://demo.example/prod', organizationId: 'o' };
    const copy = copySurvey(original, target);
    expect(copy.id).not.toBe(original.id);
    expect(copy.name).toBe('Ventes');
    expect(copy.origin).toEqual({ ...target, source: 'Ventes', siteMap: [] });
    expect(copy.createdOn).not.toBe(original.createdOn);
    expect(serializeSurvey(original)).toBe(before);
  });

  it('une version plus récente est refusée, pas lue de travers', () => {
    const future = { ...JSON.parse(serializeSurvey(createSurvey('t', '', ''))), version: 99 };
    expect(() => parseSurvey(JSON.stringify(future))).toThrow('plus récente');
  });

  it('un nom porté par deux éléments ne suffit pas à les rattacher', () => {
    const survey = createSurvey('t', '', '');
    survey.filters.roles.refs = [{ id: 'ancien', key: 'Vendeur', label: 'Vendeur' }];
    const empty: Catalog = { entities: [], privileges: [], users: [], teams: [], businessUnits: [], roles: [] };
    const role = (id: string): Ref => ({ id, key: 'vendeur', label: 'Vendeur' });
    expect(resolveSurvey(survey, { ...empty, roles: [role('1')] }).survey.filters.roles.refs).toEqual([role('1')]);
    const twice = resolveSurvey(survey, { ...empty, roles: [role('1'), role('2')] });
    expect(twice.survey.filters.roles.refs).toEqual([]);
    expect(twice.missing).toHaveLength(1);
  });
});
