import { describe, expect, it } from 'vitest';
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
    expect(directory.warnings.map((w) => w()).join()).toContain("l'héritage des rôles");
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
});
