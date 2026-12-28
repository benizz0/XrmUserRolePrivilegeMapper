// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { addLinks, entityLinks, pairKey } from '../src/core/entityLinks';
import { isParental, parentalPairs, surveyedEntities, type Relationship } from '../src/core/parentalRelations';
import type { Filter } from '../src/core/survey';

const none: Relationship['cascade'] = {
  assign: 'NoCascade',
  delete: 'RemoveLink',
  reparent: 'NoCascade',
  share: 'NoCascade',
  unshare: 'NoCascade',
};
const relation = (
  referenced: string,
  referencing: string,
  attribute = 'parentid',
  cascade: Partial<Relationship['cascade']> = { delete: 'Cascade' },
): Relationship => ({ referenced, referencing, attribute, custom: false, cascade: { ...none, ...cascade } });

describe('relation parentale', () => {
  it.each(['assign', 'reparent', 'share', 'unshare'] as const)('%s : tout réglage autre qu’aucun', (action) => {
    for (const value of ['Cascade', 'Active', 'UserOwned']) {
      expect(isParental(relation('a', 'b', 'x', { [action]: value })), value).toBe(true);
    }
    for (const value of ['NoCascade', null]) {
      expect(isParental(relation('a', 'b', 'x', { [action]: value })), String(value)).toBe(false);
    }
  });

  it.each([
    ['Cascade', true],
    ['RemoveLink', false],
    ['Restrict', false],
    ['NoCascade', false],
    [null, false],
  ])('supprimer %s : %s', (value, expected) => {
    expect(isParental(relation('a', 'b', 'x', { delete: value }))).toBe(expected);
  });
});

describe('couples proposés', () => {
  const all = new Set(['account', 'contact', 'demo_visite', 'task']);

  it('la référencée est la principale ; plusieurs colonnes ne font qu’un couple', () => {
    const found = parentalPairs(
      [
        relation('account', 'demo_visite', 'demo_compteid'),
        relation('contact', 'task', 'regardingobjectid'),
        relation('account', 'demo_visite', 'demo_autreid', { share: 'Active' }),
        relation('account', 'demo_visite', 'demo_simpleid', {}),
      ],
      all,
    );
    expect(found).toEqual([
      { main: 'account', linked: 'demo_visite', attributes: ['demo_autreid', 'demo_compteid'] },
      { main: 'contact', linked: 'task', attributes: ['regardingobjectid'] },
    ]);
  });

  it('ni relation avec soi-même, ni entité que l’enquête écarte', () => {
    expect(parentalPairs([relation('account', 'account'), relation('account', 'lead'), relation('lead', 'account')], all)).toEqual([]);
  });

  it('parentales l’une de l’autre : un seul couple, le même quel que soit l’ordre de lecture', () => {
    const both = [relation('contact', 'account', 'primarycontactid'), relation('account', 'contact', 'parentcustomerid')];
    const expected = [{ main: 'account', linked: 'contact', attributes: ['parentcustomerid'] }];
    expect(parentalPairs(both, all)).toEqual(expected);
    expect(parentalPairs([...both].reverse(), all)).toEqual(expected);
  });

  describe('sans les relations natives', () => {
    const custom = (...args: Parameters<typeof relation>): Relationship => ({ ...relation(...args), custom: true });

    it('un couple seulement natif disparaît, un couple mixte ne garde que ses colonnes personnalisées', () => {
      const found = [
        relation('contact', 'task', 'regardingobjectid'),
        relation('account', 'contact', 'parentcustomerid'),
        custom('account', 'contact', 'demo_parrainid'),
        relation('account', 'demo_visite', 'ownerid'),
      ];
      expect(parentalPairs(found, all, true)).toEqual([{ main: 'account', linked: 'contact', attributes: ['demo_parrainid'] }]);
      expect(parentalPairs(found, all)).toHaveLength(3);
    });

    it('une relation personnalisée doit quand même être parentale', () => {
      expect(parentalPairs([custom('account', 'demo_visite', 'demo_simpleid', {})], all, true)).toEqual([]);
    });

    it('le couple prend le sens de sa relation personnalisée', () => {
      const both = [relation('account', 'contact', 'parentcustomerid'), custom('contact', 'account', 'demo_parrainid')];
      expect(parentalPairs(both, all)).toEqual([{ main: 'account', linked: 'contact', attributes: ['parentcustomerid'] }]);
      expect(parentalPairs(both, all, true)).toEqual([{ main: 'contact', linked: 'account', attributes: ['demo_parrainid'] }]);
    });
  });
});

describe('entités prises en compte', () => {
  const entities = ['account', 'contact', 'task'].map((id) => ({ id, key: id, label: id }));
  const kept = (mode: Filter['mode'], ...chosen: string[]) =>
    surveyedEntities({ mode, order: 'auto', refs: entities.filter((e) => chosen.includes(e.id)) }, entities).map((e) => e.id);

  it('la sélection, toutes sauf elle, ou toutes', () => {
    expect(kept('include', 'account', 'task')).toEqual(['account', 'task']);
    expect(kept('exclude', 'account')).toEqual(['contact', 'task']);
    expect(kept('include')).toEqual(['account', 'contact', 'task']);
    expect(kept('exclude')).toEqual(['account', 'contact', 'task']);
  });
});

describe('ajout groupé', () => {
  const provided = { main: 'quote', linked: 'quotedetail' };
  const own = { main: 'account', linked: 'demo_visite' };

  it('rétablit un lien fourni, ajoute les autres, sans doublon', () => {
    const before = { added: [own], removed: [provided] };
    const after = addLinks(before, [provided, own, { main: 'account', linked: 'contact' }]);
    expect(after).toEqual({ added: [own, { main: 'account', linked: 'contact' }], removed: [] });
    expect(new Set(entityLinks(after).map(pairKey)).size).toBe(entityLinks(after).length);
  });
});
