import { describe, expect, it } from 'vitest';
import { inLanguage, languageName, shownLanguage, translate } from '../src/core/environmentLanguage';
import { loadAssignments, loadDirectory } from '../src/data/directory';
import { createDemoGateway } from '../src/gateway/demoHost';
import type { DataverseGateway, Row } from '../src/gateway/types';

describe("lecture de l'annuaire", () => {
  const demo = createDemoGateway();
  const altered = (change: (fetch: string, rows: Row[]) => Row[]): DataverseGateway => ({
    ...demo,
    fetchAll: async (fetch) => change(fetch, await demo.fetchAll(fetch)),
  });

  it("version sans colonne isinherited : l'annuaire se charge, avec un avertissement", async () => {
    const directory = await loadDirectory(
      altered((fetch, rows) => {
        if (fetch.includes('isinherited')) throw new Error('colonne inconnue');
        return rows;
      }),
    );
    expect(directory.roles.length).toBeGreaterThan(0);
    expect(directory.roles.every((r) => !r.memberInheritance)).toBe(true);
    expect(directory.warnings.map((w) => w.text()).join()).toContain("l'héritage des rôles");
  });

  it.each([
    [false, false, 'off'],
    [true, false, 'manager'],
    [true, true, 'position'],
  ])('hiérarchie active %s, par poste %s : %s', async (enabled, position, mode) => {
    const directory = await loadDirectory(
      altered((fetch, rows) =>
        fetch.includes('entity name="organization"')
          ? rows.map((r) => ({ ...r, ishierarchicalsecuritymodelenabled: enabled, usepositionhierarchy: position }))
          : rows,
      ),
    );
    expect(directory.organization.hierarchy.mode).toBe(mode);
  });

  it.each([
    ['celle de la personne', 1033, [1036, 1033], 1033],
    ['jamais réglée : celle de base', 0, [1036, 1033], 1036],
    ['désactivée depuis : celle de base', 1031, [1036, 1033], 1036],
    ['celle de base absente de la réponse', 1033, [1033], 1033],
  ])('langue des noms, %s', async (_case, uilanguageid, provisioned, shown) => {
    const gateway = altered((fetch, rows) => (fetch.includes('"usersettings"') ? rows.map((r) => ({ ...r, uilanguageid })) : rows));
    const { languages } = await loadDirectory({ ...gateway, getLanguages: async () => provisioned });
    expect(shownLanguage(languages)).toBe(shown);
    expect(languages).toMatchObject({ enabled: [1036, 1033], base: 1036, chosen: null });
  });

  it('langues illisibles : les noms restent ceux de Dataverse, avec un avertissement', async () => {
    const directory = await loadDirectory({ ...demo, getLanguages: () => Promise.reject(new Error('refusé')) });
    expect(directory.languages.enabled).toEqual([]);
    expect(directory.entities[0]!.displayName).toBe('Compte');
    expect(directory.warnings.map((w) => w.text()).join()).toContain('refusé');
    expect(inLanguage(directory, 1033)).toBe(directory);
  });

  it('actualisation sans les tables : elles sont gardées avec leur heure et leur avertissement, le reste est relu', async () => {
    const known = await loadDirectory({ ...demo, getLanguages: () => Promise.reject(new Error('refusé')) });
    known.readAt = { tables: new Date(0), access: new Date(0) };
    const unused = () => Promise.reject(new Error('lecture inutile'));
    const gateway = { ...altered((fetch, rows) => (fetch.includes('"team"') ? rows.slice(1) : rows)), getEntities: unused, getLanguages: unused };
    const read = await loadDirectory(gateway, { known, tables: false });
    expect(read.entities).toBe(known.entities);
    expect(read.privileges.map((p) => p.id)).toEqual(known.privileges.map((p) => p.id));
    expect(read.teams).toHaveLength(known.teams.length - 1);
    expect(read.warnings.map((w) => w.part)).toEqual(['languages']);
    expect(read.readAt.tables).toEqual(new Date(0));
    expect(read.readAt.access.getTime()).toBeGreaterThan(0);
  });

  it.each([
    ['privileges', '"privilege"'],
    ['positions', '"position"'],
    ['inheritance', 'isinherited'],
  ])('actualisation moins complète que l’affichage (%s) : un échec, sauf si cela manquait déjà', async (part, query) => {
    const broken = altered((fetch, rows) => {
      if (fetch.includes(query)) throw new Error('interdit');
      return rows;
    });
    const complete = await loadDirectory(demo);
    await expect(loadDirectory(broken, { known: complete, tables: true })).rejects.toThrow('interdit');
    const partial = await loadDirectory(broken);
    const again = await loadDirectory(broken, { known: partial, tables: true });
    expect(again.warnings.map((w) => w.part)).toEqual([part]);
    expect((await loadDirectory(demo, { known: partial, tables: true })).warnings).toEqual([]);
  });

  it('beaucoup d’utilisateurs : lit toute la table au lieu de multiplier les requêtes', async () => {
    const directory = await loadDirectory(demo);
    const run = async (count: number) => {
      const queries: string[] = [];
      const gateway = altered((fetch, rows) => (queries.push(fetch), rows));
      const ids = [...directory.users.map((u) => u.id), ...Array.from({ length: count }, (_, i) => `x${i}`)];
      const { userRoles } = await loadAssignments(gateway, directory, ids, directory.entities);
      return { userRoles, asked: queries.filter((q) => q.includes('"systemuserroles"')) };
    };
    const few = await run(300);
    const lots = await run(2000);
    expect(few.asked.length).toBeGreaterThan(1);
    expect(few.asked.every((q) => q.includes('operator="in"'))).toBe(true);
    expect(lots.asked).toHaveLength(1);
    expect(lots.asked[0]).not.toContain('<filter');
    expect(lots.userRoles).toHaveLength(few.userRoles.length);
  });

  it('beaucoup de privilèges : lit tous ceux des rôles, et n’en garde que les demandés', async () => {
    const directory = await loadDirectory(demo);
    const [first, second] = directory.entities;
    const run = async (count: number) => {
      const queries: string[] = [];
      const gateway = altered((fetch, rows) => (queries.push(fetch), rows));
      const extra = Array.from({ length: count }, (_, i) => ({ id: `x${i}`, verb: 'Read' as const }));
      const targets = [first!, { ...second!, privileges: [...second!.privileges, ...extra] }];
      const { rolePrivileges } = await loadAssignments(gateway, directory, directory.users.map((u) => u.id), targets);
      return { rolePrivileges, asked: queries.filter((q) => q.includes('"roleprivileges"')) };
    };
    const few = await run(300);
    const lots = await run(2000);
    expect(few.asked).toHaveLength(2);
    expect(few.asked.every((q) => q.includes('attribute="privilegeid" operator="in"'))).toBe(true);
    expect(lots.asked).toHaveLength(1);
    expect(lots.asked[0]).toContain('attribute="roleid" operator="in"');
    expect(lots.asked[0]).not.toContain('attribute="privilegeid" operator');
    expect(few.rolePrivileges.size).toBeGreaterThan(0);
    expect(lots.rolePrivileges).toEqual(few.rolePrivileges);
  });
});

describe('noms dans la langue choisie', () => {
  const named = async (lcid: number | null) => {
    const directory = inLanguage(await loadDirectory(createDemoGateway()), lcid);
    return (logicalName: string) => directory.entities.find((e) => e.logicalName === logicalName)!;
  };

  it('traduit, table principale comprise ; sans traduction, prend la langue de base', async () => {
    const entity = await named(1033);
    expect(entity('quote').displayName).toBe('Quote');
    expect(entity('quotedetail').displayName).toBe('Quote Product');
    expect(entity('quotedetail').main!.displayName).toBe('Quote');
    expect(entity('demo_visite').displayName).toBe('Visite commerciale');
  });

  it('sans choix, ou pour une langue non activée, garde les noms de Dataverse', async () => {
    for (const lcid of [null, 1031]) expect((await named(lcid))('quote').displayName).toBe('Devis');
  });

  it('sans aucun nom, le nom logique', async () => {
    const directory = await loadDirectory(createDemoGateway());
    const bare = { ...directory, entities: [{ ...directory.entities[0]!, names: {} }] };
    expect(inLanguage(bare, 1033).entities[0]!.displayName).toBe('account');
    expect(translate({ 1031: 'Firma' }, directory.languages)).toBeUndefined();
  });

  it('nomme les langues dans celle de l’interface ; une inconnue garde son numéro', () => {
    expect(languageName(1033, 'fr-FR')).toBe('anglais');
    expect(languageName(1036, 'en-US')).toBe('French');
    expect(languageName(9999, 'en-US')).toBe('9999');
  });
});
