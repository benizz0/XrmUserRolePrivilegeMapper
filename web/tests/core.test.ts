// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { moveItem, type Arrangement } from '../src/core/arrangement';
import { leftOutAsApplication, SurveyScope, type AccessGraph, type GraphNode, type NodeKind } from '../src/core/graph';
import { DEFAULT_SPACING, layoutColumns, NODE_HEIGHT, NODE_WIDTH, SPACING_LIMITS } from '../src/core/layout';
import { AccessMode, Depth, type Directory, type User } from '../src/core/model';
import { privilegeLabel } from '../src/core/privilegeLabels';
import { namedEntries, refEntries, refText, searchNamed, searchRefs } from '../src/core/refSearch';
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
import { edgeDepth, edgeTooltip } from '../src/ui/labels';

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

describe("recherche d'un élément", () => {
  const ref = (key: string, label: string): Ref => ({ id: key, key, label });
  const refs = [ref('account', 'Compte'), ref('demo_step', 'Étape'), ref('msdyn_step', 'Étape'), ref('quote', 'Devis')];
  const found = (search: string) => searchRefs(refEntries(refs), search).map((r) => r.key);

  it.each([
    ['', ['account', 'demo_step', 'msdyn_step', 'quote']],
    ['  ', ['account', 'demo_step', 'msdyn_step', 'quote']],
    ['OMPT', ['account']],
    ['etape', ['demo_step', 'msdyn_step']],
    ['e\u0301tape', ['demo_step', 'msdyn_step']],
    ['msdyn', ['msdyn_step']],
    [' Quot ', ['quote']],
    ['inconnue', []],
  ])('« %s »', (search, expected) => expect(found(search)).toEqual(expected));

  it('retrouve un élément par le texte affiché une fois choisi', () => {
    for (const r of refs) expect(found(refText(r))).toEqual([r.key]);
  });
});

describe('recherche par nom et nature', () => {
  const items = [
    ['Contrôleur', 'Utilisateur'],
    ['Lecture globale', 'Rôle'],
    ['Équipe Rôdage', 'Équipe'],
    ['Petit rôle', 'Utilisateur'],
    ['Commercial', 'Rôle'],
  ] as const;
  const entries = namedEntries(items, ([name]) => name, ([, kind]) => kind);
  const found = (search: string) => searchNamed(entries, search).map(([name]) => name);

  it('un mot qui commence ainsi passe devant un nom qui le contient, puis devant la nature', () => {
    expect(found('ro')).toEqual(['Équipe Rôdage', 'Petit rôle', 'Contrôleur', 'Lecture globale', 'Commercial']);
  });

  it('sans tenir compte des accents ni de la casse, et sans répéter un élément', () => {
    expect(found(' ROLE ')).toEqual(['Petit rôle', 'Contrôleur', 'Lecture globale', 'Commercial']);
  });

  it('une recherche vide rend tout dans l’ordre reçu, une recherche sans résultat rien', () => {
    expect(found(' ')).toEqual(items.map(([name]) => name));
    expect(found('xyz')).toEqual([]);
  });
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

  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])('aucun nœud ne se chevauche, même replié sur plusieurs colonnes (par division : %s, aérée : %s)', (byUnit, airy) => {
    const nodes = [
      ...many('user', 130, (n) => `d${n % 7}`),
      ...many('team', 12, (n) => `d${n % 3}`),
      ...many('role', 30),
      ...many('entity', 60),
      ...many('privilege', 40),
    ];
    const points = [...layoutColumns(graph(nodes), byUnit ? byUnits : free, airy).positions.values()];
    expect(points).toHaveLength(nodes.length);
    const overlaps = points.filter((a, i) =>
      points.some((b, j) => j > i && Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT),
    );
    expect(overlaps).toEqual([]);
  });

  describe('réglages', () => {
    const { columnGap, maxRows } = SPACING_LIMITS;
    const xs = (layout: ReturnType<typeof layoutColumns>, kind: NodeKind) =>
      [...new Set([...layout.positions].filter(([id]) => id.startsWith(`${kind}:`)).map(([, p]) => p.x))].sort((a, b) => a - b);

    it('les valeurs par défaut sont dans les bornes et sur un cran des curseurs', () => {
      for (const key of ['columnGap', 'maxRows'] as const) {
        const { min, max, step } = SPACING_LIMITS[key];
        expect(DEFAULT_SPACING[key]).toBeGreaterThan(min);
        expect(DEFAULT_SPACING[key]).toBeLessThan(max);
        expect((DEFAULT_SPACING[key] - min) % step).toBe(0);
      }
    });

    it('par défaut, 130 entre deux colonnes et 24 éléments en hauteur', () => {
      const layout = layoutColumns(graph([...many('user', 24), ...many('role', 25)]), free);
      expect(xs(layout, 'user')).toEqual([0]);
      expect(xs(layout, 'role')).toEqual([NODE_WIDTH + 130, 2 * NODE_WIDTH + 130 + 24]);
    });

    it.each(
      [columnGap.min, columnGap.max].flatMap((gap) =>
        [maxRows.min, maxRows.max].flatMap((rows) => [free, byUnits].map((arrangement) => [gap, rows, arrangement] as const)),
      ),
    )('aux bornes (%i, %i), les colonnes ne se chevauchent pas', (gap, rows, arrangement) => {
      const nodes = [...many('user', 130, (n) => `d${n % 7}`), ...many('team', 12, (n) => `d${n % 3}`), ...many('role', 30), ...many('entity', 60)];
      const layout = layoutColumns(graph(nodes), arrangement, false, { columnGap: gap, maxRows: rows });
      const columns = (['user', 'team', 'role', 'entity'] as const).map((kind) => xs(layout, kind));
      columns.slice(1).forEach((column, i) => expect(column[0]! - Math.max(...columns[i]!)).toBeGreaterThanOrEqual(NODE_WIDTH + gap));
      const points = [...layout.positions.values()];
      expect(new Set(points.map((p) => `${p.x} ${p.y}`)).size).toBe(nodes.length);
    });

    it("l'écart ne change que la place horizontale, le repli suit le nombre d'éléments en hauteur", () => {
      const nodes = graph([...many('user', 30), ...many('role', 12)]);
      const usual = layoutColumns(nodes, free);
      const wide = layoutColumns(nodes, free, false, { ...DEFAULT_SPACING, columnGap: 300 });
      const down = ({ positions }: typeof usual) => [...positions].map(([id, p]) => [id, p.y]);
      expect(down(wide)).toEqual(down(usual));
      expect(xs(wide, 'role')[0]! - xs(usual, 'role')[0]!).toBe(170);
      expect(xs(layoutColumns(nodes, free, false, { ...DEFAULT_SPACING, maxRows: 10 }), 'user')).toHaveLength(3);
      expect(xs(layoutColumns(nodes, free, false, { ...DEFAULT_SPACING, maxRows: 30 }), 'user')).toHaveLength(1);
    });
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
    expect(layoutColumns(graph([]), byUnits, true)).toEqual({ positions: new Map(), headers: [] });
  });

  describe('vue aérée', () => {
    const both = (nodes: GraphNode[], arrangement = free) => {
      const [compact, airy] = [false, true].map((a) => layoutColumns(graph(nodes), arrangement, a));
      const ys = (layout: typeof airy, kind: NodeKind) =>
        [...layout!.positions].filter(([id]) => id.startsWith(`${kind}:`)).map(([, p]) => p.y);
      return {
        compact: compact!,
        airy: airy!,
        before: (kind: NodeKind) => ys(compact, kind),
        after: (kind: NodeKind) => ys(airy, kind),
        header: (kind: NodeKind) => airy!.headers.find((h) => h.kind === kind)!.y,
      };
    };
    const steps = (ys: number[]) => ys.slice(1).map((y, i) => y - ys[i]!);

    it('la plus haute colonne ne bouge pas, les autres se répartissent sur sa hauteur', () => {
      const { before, after } = both([...many('user', 3), ...many('team', 1), ...many('role', 12)]);
      const roles = before('role');
      expect(after('role')).toEqual(roles);
      const row = roles[1]! - roles[0]!;
      const [top, height] = [roles[0]! - row / 2, 12 * row];
      // Un intervalle entre deux éléments, un demi-intervalle en haut et en bas.
      expect(after('user')).toEqual([1, 3, 5].map((n) => top + (n * height) / 6));
      expect(after('team')).toEqual([top + height / 2]);
    });

    it("ne change ni l'ordre ni la place horizontale", () => {
      const { compact, airy } = both([...many('user', 30, (n) => `d${n % 4}`), ...many('role', 5), ...many('entity', 60)], byUnits);
      const across = ({ positions }: typeof airy) => [...positions].map(([id, p]) => [id, p.x]);
      expect(across(airy)).toEqual(across(compact));
    });

    it('aligne les titres du haut, chacun au-dessus de son premier élément', () => {
      const { airy, after } = both([...many('user', 2), ...many('team', 5), ...many('role', 20)]);
      expect(new Set(airy.headers.map((h) => h.y)).size).toBe(1);
      for (const { kind, y } of airy.headers) expect(y).toBeLessThan(after(kind)[0]! - NODE_HEIGHT);
    });

    it("garde l'écart entre deux groupes en plus de la répartition", () => {
      const nodes = [...many('user', 4, (n) => (n < 2 ? 'a' : 'b')), ...many('role', 20)];
      const { before, after } = both(nodes, byUnits);
      const extra = (ys: number[]) => steps(ys)[1]! - steps(ys)[0]!;
      expect(extra(before('user'))).toBeGreaterThan(0);
      expect(extra(after('user'))).toBeCloseTo(extra(before('user')));
      expect(steps(after('user'))[0]).toBeGreaterThan(steps(before('user'))[0]!);
    });

    it('répartit entités et privilèges divers comme une seule colonne, le second titre près de sa famille', () => {
      const { compact, before, after, header } = both([...many('role', 24), ...many('entity', 2), ...many('privilege', 2)]);
      const [entities, privileges] = [after('entity'), after('privilege')];
      expect(steps(privileges)[0]).toBeCloseTo(steps(entities)[0]!);
      const gap = (e: number[], p: number[]) => p[0]! - e[1]! - (e[1]! - e[0]!);
      expect(gap(entities, privileges)).toBeCloseTo(gap(before('entity'), before('privilege')));
      const compactHeader = compact.headers.find((h) => h.kind === 'privilege')!.y;
      expect(privileges[0]! - header('privilege')).toBeCloseTo(before('privilege')[0]! - compactHeader);
      expect(header('privilege')).toBeGreaterThan(entities[1]! + NODE_HEIGHT);
    });

    it('une colonne repliée garde les mêmes lignes dans toutes ses sous-colonnes', () => {
      // 25 utilisateurs sur deux sous-colonnes : 13 lignes, face à 24 rôles.
      const { airy } = both([...many('user', 25), ...many('role', 24)]);
      const columns = new Map<number, number[]>();
      for (const [id, { x, y }] of airy.positions) if (id.startsWith('user:')) columns.set(x, [...(columns.get(x) ?? []), y]);
      const [first, second] = [...columns.values()];
      expect([first!.length, second!.length]).toEqual([13, 12]);
      expect(second).toEqual(first!.slice(0, 12));
    });
  });
});

it.each([
  [0, 2, 'bca'],
  [2, 0, 'cab'],
  [1, 1, 'abc'],
])('déplacer de %i à %i donne %s', (from, to, result) => expect(moveItem([...'abc'], from, to).join('')).toBe(result));

describe("largeur d'une arête", () => {
  const edge = (verbs: AccessGraph['edges'][number]['verbs']) => ({ id: '', source: '', target: '', kind: 'privilege' as const, verbs });

  it('la plus large des actions choisies, ou de toutes sans choix', () => {
    const rights = edge({ Read: Depth.Global, Write: Depth.Basic });
    expect(edgeDepth(rights, [])).toBe(Depth.Global);
    expect(edgeDepth(rights, ['Write'])).toBe(Depth.Basic);
    expect(edgeDepth(rights, ['Read', 'Write'])).toBe(Depth.Global);
    expect(edgeDepth(rights, ['Write', 'Delete'])).toBe(Depth.Basic);
    expect(edgeDepth(rights, ['Create', 'Delete'])).toBe(Depth.None);
  });

  it("l'infobulle détaille la portée des actions choisies", () => {
    const rights = edge({ Create: Depth.Local, Read: Depth.Global, Write: Depth.Basic });
    expect(edgeTooltip(rights, []).split('\n')).toHaveLength(3);
    expect(edgeTooltip(rights, ['Create', 'Write', 'Delete'])).toBe('Créer : Division\nÉcrire : Utilisateur');
  });

  it('un privilège divers ne dépend pas des actions choisies', () => {
    const held = edge({ Hold: Depth.Global });
    expect(edgeDepth(held, ['Delete'])).toBe(Depth.Global);
    expect(edgeTooltip(held, ['Delete'])).toBe('Détenu : Organisation');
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

  it('garde le choix de masquer les équipes, éteint dans une enquête qui ne le connaît pas', () => {
    const survey = createSurvey('t', '', '');
    const { hideTeams, ...before } = survey.options;
    expect(hideTeams).toBe(false);
    for (const version of [2, SURVEY_VERSION]) {
      expect(parseSurvey(JSON.stringify({ ...survey, version, options: before })).options.hideTeams).toBe(false);
    }
    survey.options.hideTeams = true;
    expect(parseSurvey(serializeSurvey(survey)).options.hideTeams).toBe(true);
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
