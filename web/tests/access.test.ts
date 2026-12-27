// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AccessEngine, depthFromMask } from '../src/core/access';
import { checkedAction, rightsToCreate, withLineTables } from '../src/core/lineTables';
import {
  AccessMode,
  Depth,
  type Assignments,
  type Directory,
  type EntityInfo,
  type Role,
  type TaskPrivilege,
  type User,
} from '../src/core/model';

const account: EntityInfo = {
  logicalName: 'account',
  displayName: 'Compte',
  names: {},
  metadataId: 'm1',
  entitySetName: 'accounts',
  objectTypeCode: 1,
  organizationOwned: false,
  custom: false,
  processFlow: false,
  privileges: [
    { id: 'read', verb: 'Read' },
    { id: 'write', verb: 'Write' },
    { id: 'delete', verb: 'Delete' },
  ],
};
const product: EntityInfo = {
  ...account,
  logicalName: 'product',
  organizationOwned: true,
  privileges: [{ id: 'readproduct', verb: 'Read' }],
};
const task = (id: string, readOnly: boolean): TaskPrivilege => ({
  id,
  name: id,
  label: id,
  organizationOwned: true,
  readOnly,
  privileges: [{ id, verb: 'Hold' }],
});
const user = (id: string, businessUnitId: string, extra: Partial<User> = {}): User => ({
  id,
  name: id,
  login: id,
  businessUnitId,
  managerId: null,
  positionId: null,
  disabled: false,
  application: false,
  accessMode: AccessMode.ReadWrite,
  ...extra,
});
const role = (id: string, businessUnitId: string, extra: Partial<Role> = {}): Role => ({
  id,
  name: id,
  businessUnitId,
  rootId: id,
  memberInheritance: true,
  ...extra,
});
const directory = (extra: Partial<Directory>, organization: Partial<Directory['organization']> = {}): Directory => ({
  organization: {
    id: 'organisation',
    name: 'org',
    matrixOwnership: false,
    hierarchy: { mode: 'off', maxDepth: 3, requireParentBusinessUnit: true, includeDisabledReports: false },
    ...organization,
  },
  businessUnits: [
    { id: 'root', name: 'root', parentId: null },
    { id: 'fr', name: 'fr', parentId: 'root' },
    { id: 'paris', name: 'paris', parentId: 'fr' },
    { id: 'be', name: 'be', parentId: 'root' },
  ],
  users: [],
  teams: [],
  roles: [],
  positions: [],
  languages: { enabled: [], own: null, base: null, chosen: null },
  entities: [account, product],
  privileges: [],
  warnings: [],
  readAt: { tables: new Date(0), access: new Date(0) },
  ...extra,
});
const assignments = (
  extra: Partial<Assignments>,
  privileges: Record<string, Record<string, Depth>> = {},
): Assignments => ({
  userRoles: [],
  teamRoles: [],
  memberships: [],
  rolePrivileges: new Map(Object.entries(privileges).map(([id, p]) => [id, new Map(Object.entries(p))])),
  ...extra,
});

describe('profondeur', () => {
  it.each([
    [1, Depth.Basic],
    [2, Depth.Local],
    [4, Depth.Deep],
    [8, Depth.Global],
    [0, Depth.None],
    [16, Depth.None],
  ])('masque %i', (mask, depth) => expect(depthFromMask(mask)).toBe(depth));
});

describe('rôles', () => {
  const alice = user('alice', 'paris');
  const team = { id: 'sales', name: 'sales', businessUnitId: 'be', type: 0 };

  it('sans rôle, aucun accès', () => {
    const engine = new AccessEngine(directory({ users: [alice] }), assignments({}));
    expect(engine.explainUser(alice, account, 'Read')).toEqual({ granted: false, depth: 0, grants: [], hierarchy: [] });
  });

  it('lit les privilèges sur le rôle racine, la portée sur la copie attribuée', () => {
    const copy = role('copy', 'paris', { rootId: 'base' });
    const engine = new AccessEngine(
      directory({ users: [alice], roles: [role('base', 'root'), copy] }),
      assignments({ userRoles: [{ from: 'alice', to: 'copy' }] }, { base: { read: Depth.Local } }),
    );
    const [grant] = engine.explainUser(alice, account, 'Read').grants;
    expect(grant!.scopes).toEqual([{ kind: 'businessUnit', id: 'paris', children: false }]);
  });

  it("un chemin couvert par un plus large n'est plus décisif", () => {
    const engine = new AccessEngine(
      directory({ users: [alice], teams: [team], roles: [role('small', 'be'), role('wide', 'root')] }),
      assignments(
        {
          userRoles: [{ from: 'alice', to: 'wide' }],
          teamRoles: [{ from: 'sales', to: 'small' }],
          memberships: [{ from: 'alice', to: 'sales' }],
        },
        { small: { read: Depth.Local }, wide: { read: Depth.Global } },
      ),
    );
    const { depth, grants } = engine.explainUser(alice, account, 'Read');
    expect(depth).toBe(Depth.Global);
    expect(grants.map((g) => [g.role.id, g.effective])).toEqual([
      ['wide', true],
      ['small', false],
    ]);
  });

  it('deux divisions distinctes se complètent, même à profondeurs différentes', () => {
    const engine = new AccessEngine(
      directory({ users: [alice], teams: [team], roles: [role('belgium', 'be'), role('france', 'fr')] }),
      assignments(
        {
          userRoles: [{ from: 'alice', to: 'france' }],
          teamRoles: [{ from: 'sales', to: 'belgium' }],
          memberships: [{ from: 'alice', to: 'sales' }],
        },
        { belgium: { read: Depth.Local }, france: { read: Depth.Deep } },
      ),
    );
    expect(engine.explainUser(alice, account, 'Read').grants.every((g) => g.effective)).toBe(true);
  });

  it.each([
    [true, [{ kind: 'own' }, { kind: 'team', id: 'sales' }]],
    [false, [{ kind: 'team', id: 'sales' }]],
  ])("niveau Utilisateur d'une équipe, héritage du membre = %s", (memberInheritance, scopes) => {
    const engine = new AccessEngine(
      directory({ users: [alice], teams: [team], roles: [role('r', 'be', { memberInheritance })] }),
      assignments(
        { teamRoles: [{ from: 'sales', to: 'r' }], memberships: [{ from: 'alice', to: 'sales' }] },
        { r: { read: Depth.Basic } },
      ),
    );
    expect(engine.explainUser(alice, account, 'Read').grants[0]!.scopes).toEqual(scopes);
  });

  it('en propriété matricielle, la division ne couvre pas les enregistrements possédés', () => {
    const data = { users: [alice], roles: [role('own', 'paris'), role('unit', 'paris')] };
    const links = assignments(
      {
        userRoles: [
          { from: 'alice', to: 'own' },
          { from: 'alice', to: 'unit' },
        ],
      },
      { own: { read: Depth.Basic }, unit: { read: Depth.Local } },
    );
    const own = (matrixOwnership: boolean) =>
      new AccessEngine(directory(data, { matrixOwnership }), links)
        .explainUser(alice, account, 'Read')
        .grants.find((g) => g.role.id === 'own')!.effective;
    expect(own(false)).toBe(false);
    expect(own(true)).toBe(true);
  });

  it("une table d'organisation ouvre tout ou rien", () => {
    const engine = new AccessEngine(
      directory({ users: [alice], roles: [role('r', 'paris')] }),
      assignments({ userRoles: [{ from: 'alice', to: 'r' }] }, { r: { readproduct: Depth.Global } }),
    );
    expect(engine.explainUser(alice, product, 'Read').grants[0]!.scopes).toEqual([{ kind: 'organization' }]);
  });
});

describe("mode d'accès", () => {
  const explain = (accessMode: number, verb: 'Read' | 'Write', viaTeam = false) => {
    const lea = user('lea', 'paris', { accessMode, managerId: null });
    const report = user('report', 'paris', { managerId: 'lea' });
    const engine = new AccessEngine(
      directory(
        { users: [lea, report], teams: [{ id: 't', name: 't', businessUnitId: 'paris', type: 0 }], roles: [role('r', 'paris')] },
        { hierarchy: { mode: 'manager', maxDepth: 3, requireParentBusinessUnit: true, includeDisabledReports: false } },
      ),
      assignments(
        viaTeam
          ? { teamRoles: [{ from: 't', to: 'r' }], memberships: [{ from: 'lea', to: 't' }] }
          : { userRoles: [{ from: 'lea', to: 'r' }] },
        { r: { read: Depth.Local, write: Depth.Local } },
      ),
    );
    return engine.explainUser(lea, account, verb);
  };

  it.each([AccessMode.Read, AccessMode.Support])('mode %i : lecture gardée, écriture retirée par tous les chemins', (mode) => {
    expect(explain(mode, 'Read')).toMatchObject({ granted: true, depth: Depth.Local });
    expect(explain(mode, 'Read').hierarchy).toHaveLength(1);
    for (const viaTeam of [false, true]) {
      expect(explain(mode, 'Write', viaTeam)).toEqual({ granted: false, depth: Depth.None, grants: [], hierarchy: [] });
    }
  });

  it.each([AccessMode.ReadWrite, AccessMode.Administrative, AccessMode.NonInteractive, AccessMode.DelegatedAdmin])(
    'mode %i : les rôles décident seuls',
    (mode) => expect(explain(mode, 'Write').granted).toBe(true),
  );
});

describe('sécurité hiérarchique', () => {
  const users = [
    user('ceo', 'root'),
    user('vp', 'fr', { managerId: 'ceo' }),
    user('seller', 'paris', { managerId: 'vp' }),
    user('gone', 'paris', { managerId: 'vp', disabled: true }),
    user('outsider', 'be', { managerId: 'vp' }),
  ];
  const links = assignments(
    { userRoles: ['ceo', 'vp'].map((from) => ({ from, to: 'r' })) },
    { r: { read: Depth.Basic, write: Depth.Basic, delete: Depth.Basic } },
  );
  const engineWith = (hierarchy: Partial<Directory['organization']['hierarchy']>, extra: Partial<Directory> = {}) => {
    const base = directory({ users, roles: [role('r', 'root')], ...extra });
    base.organization.hierarchy = { ...base.organization.hierarchy, mode: 'manager', ...hierarchy };
    return new AccessEngine(base, links);
  };
  const names = (engine: AccessEngine, id: string, verb: 'Read' | 'Write' | 'Delete') =>
    engine.explainUser(engine.users.get(id)!, account, verb).hierarchy.map((h) => `${h.report.id}:${h.level}`);

  it('subordonné direct : lecture et écriture ; indirect : lecture seule', () => {
    const engine = engineWith({});
    expect(names(engine, 'ceo', 'Read')).toEqual(['vp:1', 'seller:2', 'outsider:2']);
    expect(names(engine, 'ceo', 'Write')).toEqual(['vp:1']);
    expect(names(engine, 'ceo', 'Delete')).toEqual([]);
  });

  it('respecte la profondeur, la division et les comptes désactivés', () => {
    expect(names(engineWith({ maxDepth: 1 }), 'ceo', 'Read')).toEqual(['vp:1']);
    expect(names(engineWith({}), 'vp', 'Read')).toEqual(['seller:1']);
    expect(names(engineWith({ requireParentBusinessUnit: false }), 'vp', 'Read')).toEqual(['seller:1', 'outsider:1']);
    expect(names(engineWith({ includeDisabledReports: true }), 'vp', 'Read')).toEqual(['seller:1', 'gone:1']);
  });

  it("n'ouvre rien sans le privilège, ni sur une table d'organisation", () => {
    const engine = engineWith({});
    expect(engine.explainUser(engine.users.get('seller')!, account, 'Read').hierarchy).toEqual([]);
    expect(engine.explainUser(engine.users.get('ceo')!, product, 'Read').hierarchy).toEqual([]);
  });

  it('survit à une boucle de managers', () => {
    const loop = [user('ceo', 'root', { managerId: 'vp' }), user('vp', 'root', { managerId: 'ceo' })];
    expect(names(engineWith({ maxDepth: 50 }, { users: loop }), 'ceo', 'Read')).toEqual(['vp:1']);
  });

  it('par poste, ignore la division', () => {
    const engine = engineWith(
      { mode: 'position' },
      {
        users: [user('ceo', 'be', { positionId: 'top' }), user('seller', 'paris', { positionId: 'low' })],
        positions: [
          { id: 'top', name: 'top', parentId: null },
          { id: 'low', name: 'low', parentId: 'top' },
        ],
      },
    );
    expect(names(engine, 'ceo', 'Read')).toEqual(['seller:1']);
  });
});

describe('tables de lignes', () => {
  const quote: EntityInfo = {
    ...account,
    logicalName: 'quote',
    privileges: (['Create', 'Read', 'Write', 'Delete', 'AppendTo'] as const).map((verb) => ({ id: `${verb}Quote`, verb })),
  };
  const bare = (logicalName: string): EntityInfo => ({ ...account, logicalName, organizationOwned: true, privileges: [] });
  const line = withLineTables([quote, bare('quotedetail')])[1]!;
  const boss = user('boss', 'root');
  const alice = user('alice', 'paris', { managerId: 'boss' });
  const engineWith = (privileges: Record<string, Depth>) => {
    const base = directory({ users: [boss, alice], roles: [role('r', 'root')] });
    base.organization.hierarchy.mode = 'manager';
    return new AccessEngine(base, assignments({ userRoles: [{ from: 'boss', to: 'r' }] }, { r: privileges }));
  };

  it('prend les privilèges et la propriété de sa table principale, si elle est là', () => {
    expect(line).toMatchObject({ logicalName: 'quotedetail', organizationOwned: false, privileges: quote.privileges });
    expect(line.main).toBe(quote);
    expect(withLineTables([bare('quotedetail'), bare('demo_ligne')]).map((e) => e.privileges)).toEqual([[], []]);
  });

  it('lire une ligne demande de lire sa table principale, hiérarchie comprise', () => {
    const explain = (privileges: Record<string, Depth>, target: EntityInfo) =>
      engineWith(privileges).explainUser(boss, target, 'Read');
    expect(explain({ ReadQuote: Depth.Deep }, line)).toEqual(explain({ ReadQuote: Depth.Deep }, quote));
    expect(explain({ ReadQuote: Depth.Deep }, line)).toMatchObject({ depth: Depth.Deep, hierarchy: [{ level: 1 }] });
    expect(explain({ WriteQuote: Depth.Global }, line).granted).toBe(false);
  });

  it('écrire une ligne demande « Écrire » sur la principale, supprimer demande « Ajouter à »', () => {
    const depths = (privileges: Record<string, Depth>) =>
      (['Write', 'Delete'] as const).map((action) => engineWith(privileges).explainUser(boss, line, action).depth);
    expect(depths({ WriteQuote: Depth.Local, DeleteQuote: Depth.Global })).toEqual([Depth.Local, Depth.None]);
    expect(depths({ AppendToQuote: Depth.Basic })).toEqual([Depth.None, Depth.Basic]);
  });

  it('la hiérarchie suit le droit contrôlé : elle donne « Ajouter à », pas « Supprimer »', () => {
    const engine = engineWith({ AppendToQuote: Depth.Basic, DeleteQuote: Depth.Basic });
    const reports = (target: EntityInfo) => engine.explainUser(boss, target, 'Delete').hierarchy.map((h) => h.report.id);
    expect([reports(line), reports(quote)]).toEqual([['alice'], []]);
  });

  it('un compte en lecture seule ne supprime pas de ligne', () => {
    const reader = user('reader', 'root', { accessMode: AccessMode.Read });
    const engine = new AccessEngine(
      directory({ users: [reader], roles: [role('r', 'root')] }),
      assignments({ userRoles: [{ from: 'reader', to: 'r' }] }, { r: { ReadQuote: Depth.Global, AppendToQuote: Depth.Global } }),
    );
    expect((['Read', 'Delete'] as const).map((a) => engine.explainUser(reader, line, a).granted)).toEqual([true, false]);
  });

  it('ne tranche ni la création, qui demande plusieurs droits, ni ce qui n’est pas vérifié', () => {
    const all = Object.fromEntries(quote.privileges.map((p) => [p.id, Depth.Global]));
    for (const action of ['Create', 'AppendTo'] as const) {
      expect(engineWith(all).explainUser(boss, line, action).granted, action).toBe(false);
      expect([checkedAction(line, action), checkedAction(quote, action)], action).toEqual([null, action]);
    }
    expect(rightsToCreate(quote)).toEqual(['Create', 'AppendTo']);
    expect(rightsToCreate({ ...quote, logicalName: 'product' })).toEqual(['Create', 'Write', 'Append', 'AppendTo']);
  });
});

describe('privilèges sans table', () => {
  const excel = task('excel', true);
  const language = task('language', false);
  const engineFor = (accessMode: number, inherited = true) => {
    const boss = user('boss', 'root', { accessMode });
    const alice = user('alice', 'root', { managerId: 'boss' });
    const team = { id: 'team', name: 'team', businessUnitId: 'root', type: 0 };
    const engine = new AccessEngine(
      directory(
        { users: [boss, alice], teams: [team], roles: [role('r', 'root', { memberInheritance: inherited })] },
        { hierarchy: { mode: 'manager', maxDepth: 3, requireParentBusinessUnit: true, includeDisabledReports: false } },
      ),
      assignments(
        { teamRoles: [{ from: 'team', to: 'r' }], memberships: [{ from: 'boss', to: 'team' }] },
        { r: { excel: Depth.Global, language: Depth.Global } },
      ),
    );
    return { engine, boss };
  };

  it("vient d'un rôle d'équipe, vaut partout, et la hiérarchie ne l'étend pas", () => {
    const { engine, boss } = engineFor(AccessMode.ReadWrite);
    const result = engine.explainUser(boss, excel, 'Hold');
    expect(result.depth).toBe(Depth.Global);
    expect(result.grants.map((g) => [g.team?.id, g.scopes])).toEqual([['team', [{ kind: 'organization' }]]]);
    expect(result.hierarchy).toEqual([]);
  });

  it.each([AccessMode.Read, AccessMode.Support])("mode d'accès %i : seul un privilège de lecture subsiste", (mode) => {
    const { engine, boss } = engineFor(mode);
    expect(engine.explainUser(boss, excel, 'Hold').granted).toBe(true);
    expect(engine.explainUser(boss, language, 'Hold').granted).toBe(false);
  });
});
