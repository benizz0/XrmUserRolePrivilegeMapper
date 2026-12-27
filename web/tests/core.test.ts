// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { SurveyScope, type AccessGraph, type GraphNode, type NodeKind } from '../src/core/graph';
import { layoutColumns, NODE_HEIGHT, NODE_WIDTH } from '../src/core/layout';
import { AccessMode, Depth, type Directory, type User } from '../src/core/model';
import { privilegeLabel } from '../src/core/privilegeLabels';
import { createSurvey, parseSurvey, resolveSurvey, serializeSurvey, type Catalog, type Ref } from '../src/core/survey';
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
    const points = [...layoutColumns(graph(nodes), byUnit).positions.values()];
    expect(points).toHaveLength(nodes.length);
    const overlaps = points.filter((a, i) =>
      points.some((b, j) => j > i && Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT),
    );
    expect(overlaps).toEqual([]);
  });

  it('saute une famille absente sans laisser de colonne vide', () => {
    const { headers } = layoutColumns(graph([node('user', 1), node('role', 1)]), false);
    const [users, roles] = headers;
    expect(headers.map((h) => h.kind)).toEqual(['user', 'role']);
    expect(roles!.x - users!.x).toBeLessThan(2 * NODE_WIDTH);
  });

  it('rapproche les nœuds reliés pour limiter les croisements', () => {
    const edge = (source: string, target: string) => ({ id: source + target, source, target, kind: 'assigned' as const, verbs: {} });
    const { positions } = layoutColumns(
      graph([...many('user', 2), ...many('role', 2)], [edge('user:0', 'role:1'), edge('user:1', 'role:0')]),
      false,
    );
    const y = (id: string) => positions.get(id)!.y;
    expect(Math.sign(y('user:0') - y('user:1'))).toBe(Math.sign(y('role:1') - y('role:0')));
  });

  it("supporte un graphe vide", () => {
    expect(layoutColumns(graph([]), true)).toEqual({ positions: new Map(), headers: [] });
  });
});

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

  it("l'exclusion l'emporte sur l'inclusion", () => {
    const survey = createSurvey('t', '', '');
    survey.filters.users = { allow: [ref('a'), ref('b')], deny: [ref('b')] };
    const scope = new SurveyScope(directory, survey);
    expect([user('a'), user('b'), user('c')].filter((u) => scope.user(u, [])).map((u) => u.id)).toEqual(['a']);
  });
});

describe('enquête', () => {
  it('une version plus récente est refusée, pas lue de travers', () => {
    const future = { ...JSON.parse(serializeSurvey(createSurvey('t', '', ''))), version: 99 };
    expect(() => parseSurvey(JSON.stringify(future))).toThrow('plus récente');
  });

  it('un nom porté par deux éléments ne suffit pas à les rattacher', () => {
    const survey = createSurvey('t', '', '');
    survey.filters.roles.allow = [{ id: 'ancien', key: 'Vendeur', label: 'Vendeur' }];
    const empty: Catalog = { entities: [], privileges: [], users: [], teams: [], businessUnits: [], roles: [] };
    const role = (id: string): Ref => ({ id, key: 'vendeur', label: 'Vendeur' });
    expect(resolveSurvey(survey, { ...empty, roles: [role('1')] }).survey.filters.roles.allow).toEqual([role('1')]);
    const twice = resolveSurvey(survey, { ...empty, roles: [role('1'), role('2')] });
    expect(twice.survey.filters.roles.allow).toEqual([]);
    expect(twice.missing).toHaveLength(1);
  });
});
