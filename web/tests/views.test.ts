import { describe, expect, it } from 'vitest';
import { hasViews, listViews, runView, viewQuery } from '../src/data/views';
import { createDemoGateway } from '../src/gateway/demoHost';
import type { DataverseGateway, Row } from '../src/gateway/types';
import { withPaging } from '../src/gateway/webApiGateway';
import { setLanguage } from '../src/labels';

const demo = createDemoGateway();
const answering = (fetchAll: DataverseGateway['fetchAll']): DataverseGateway => ({ ...demo, fetchAll });
const query = (inner: string, root = '') => viewQuery('users', `<fetch ${root}><entity name="systemuser">${inner}</entity></fetch>`);
const HEAD = '<fetch no-lock="true"><entity name="systemuser"><attribute name="systemuserid"/>';
const TAIL = '<order attribute="systemuserid"/></entity></fetch>';

describe('requête d’une vue', () => {
  it('garde les filtres, et ne demande que l’identifiant avec un tri stable', () => {
    const filter = '<filter type="or"><condition attribute="fullname" operator="like" value="A &amp; B%"/></filter>';
    expect(query(`<attribute name="fullname"/><order attribute="fullname"/>${filter}`)).toBe(HEAD + filter + TAIL);
  });

  it('garde les jointures imbriquées et leur alias, sans leurs colonnes ni leurs tris', () => {
    const joined = (extra: string) =>
      `<link-entity name="teammembership" from="systemuserid" to="systemuserid" intersect="true">${extra}` +
      `<link-entity name="team" from="teamid" to="teamid" alias="t">${extra}` +
      '<filter><condition attribute="teamid" operator="eq-userteams"/></filter></link-entity></link-entity>';
    const outer = '<filter><condition entityname="t" attribute="name" operator="not-null"/></filter>';
    expect(query(joined('<attribute name="name"/><all-attributes/><order attribute="name"/>') + outer)).toBe(
      HEAD + joined('') + outer + TAIL,
    );
  });

  it('retire ce que la pagination de fetchAll contredirait', () => {
    const bare = query('', 'version="1.0" top="50" count="10" page="2" distinct="true" returntotalrecordcount="true"');
    expect(bare).toBe(HEAD + TAIL);
    const paged = new DOMParser().parseFromString(withPaging(bare, 1, null), 'text/xml');
    expect(paged.querySelector('parsererror')).toBeNull();
  });

  it('accepte des guillemets simples et `name` ailleurs qu’en premier', () => {
    expect(viewQuery('teams', "<?xml version='1.0'?><fetch>\n<entity enableprefiltering='1' name='team'/></fetch>")).toBe(
      '<fetch no-lock="true"><entity name="team"><attribute name="teamid"/><order attribute="teamid"/></entity></fetch>',
    );
  });

  it.each(['', '<fetch><entity name="systemuser"', '<fetch/>', '<fetch><entity name="account"/></fetch>'])(
    'refuse une requête inutilisable : %s',
    (xml) => expect(() => viewQuery('users', xml)).toThrow("La requête de cette vue n'est pas utilisable."),
  );
});

describe('vues', () => {
  it('n’existent que pour les utilisateurs et les équipes', () => {
    expect(['entities', 'privileges', 'users', 'teams', 'businessUnits', 'roles'].filter(hasViews)).toEqual(['users', 'teams']);
  });

  it('sépare système et personnelles, pour la seule table de l’onglet', async () => {
    const users = await listViews(demo, 'users');
    expect(users.system.map((v) => v.name)).toEqual(['Utilisateurs actifs']);
    expect(users.personal.map((v) => v.name)).toEqual(['Équipe de Sofia Benali']);
    expect(users.warnings).toEqual([]);
    const teams = await listViews(demo, 'teams');
    expect(teams.system.map((v) => v.name)).toEqual(['Équipes de sécurité Entra ID']);
    expect(teams.personal).toEqual([]);
  });

  it('ne demande que les vues principales et actives', async () => {
    const asked: string[] = [];
    await listViews(answering(async (xml) => (asked.push(xml), [])), 'teams');
    expect(asked).toHaveLength(2);
    for (const xml of asked) {
      expect(xml).toContain('<condition attribute="returnedtypecode" operator="eq" value="9"/>');
      expect(xml).toContain('<condition attribute="querytype" operator="eq" value="0"/>');
      expect(xml).toContain('<condition attribute="statecode" operator="eq" value="0"/>');
    }
  });

  it('écarte une vue sans requête, que seul Dynamics sait calculer', async () => {
    const rows: Row[] = [
      { savedqueryid: 'a', name: 'Sans rôle', fetchxml: null },
      // Une colonne vide est absente de la réponse de la Web API.
      { savedqueryid: 'b', name: 'Filiale' },
      { savedqueryid: 'c', name: 'Toutes', fetchxml: '<fetch><entity name="systemuser"/></fetch>' },
    ];
    const gateway = answering(async (xml) => (xml.includes('"savedquery"') ? rows : []));
    const { system, warnings } = await listViews(gateway, 'users');
    expect(system.map((v) => v.name)).toEqual(['Toutes']);
    expect(warnings).toEqual([]);
  });

  it('une source illisible laisse l’autre, avec un avertissement qui suit la langue', async () => {
    const gateway = answering((xml) =>
      xml.includes('"userquery"') ? Promise.reject(new Error('Droit manquant')) : demo.fetchAll(xml),
    );
    const { system, personal, warnings } = await listViews(gateway, 'users');
    expect(system).toHaveLength(1);
    expect(personal).toEqual([]);
    expect(warnings.map((w) => w())).toEqual(['Vues personnelles illisibles : Droit manquant']);
    setLanguage(1033);
    expect(warnings.map((w) => w())).toEqual(['Personal views could not be read: Droit manquant']);
  });

  it('réunit les lignes répétées par une jointure', async () => {
    const view = { id: 'v', name: 'V', fetchXml: '<fetch><entity name="team"/></fetch>' };
    const gateway = answering(async () => [{ teamid: 'a' }, { teamid: 'b' }, { teamid: 'a' }]);
    expect(await runView(gateway, 'teams', view)).toEqual(new Set(['a', 'b']));
  });
});
