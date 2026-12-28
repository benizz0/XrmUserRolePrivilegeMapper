import { describe, expect, it, vi } from 'vitest';
import { globalContextScriptUrl } from '../src/gateway/detectHost';
import { fetchXml, isIn, mapLimit, where } from '../src/gateway/fetchXml';
import { endpointVersion, normalizeRow, readPagingCookie, WebApiGateway } from '../src/gateway/webApiGateway';
import { WebViewBridge, WebViewFiles } from '../src/gateway/webViewGateway';
import { BrowserSurveyStore } from '../src/storage/browserStorage';
import { createSurvey, serializeSurvey } from '../src/core/survey';

describe('endpoint Web API', () => {
  it.each([
    ['9.2.24102.196', 'v9.2'],
    ['9.1.0.4', 'v9.1'],
    ['9.0.2.3034', 'v9.0'],
    ['8.2.27.19', 'v8.2'],
    ['10.0', 'v9.2'],
    [undefined, 'v9.1'],
  ])('%s : %s', (version, endpoint) => expect(endpointVersion(version)).toBe(endpoint));
  it.each(['8.1.0.359', '7.0.0.3543'])('refuse %s', (version) => expect(() => endpointVersion(version)).toThrow('8.2 ou plus'));
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const definitions = {
  value: [
    { LogicalName: 'team', EntitySetName: 'teams', MetadataId: 'M', OwnershipType: 'BusinessOwned', Privileges: [] },
  ],
};
const xrm = { getClientUrl: () => 'https://crm.local/org/', getVersion: () => '9.1.0.0' };
const query = fetchXml('team', { attributes: ['teamid'], order: 'teamid' });

describe('Web API', () => {
  it('8.2 : organisation et personne lues par les méthodes du contexte', async () => {
    const context = {
      getClientUrl: () => 'https://crm.local/org',
      getVersion: () => '8.2.27.19',
      getOrgUniqueName: () => 'demo',
      getUserId: () => '{B05EC7CE-5D51-DF11-97E0-00155DB232D0}',
    };
    expect(await new WebApiGateway(context, vi.fn()).getContext()).toEqual({
      connected: true,
      environment: 'demo',
      url: 'https://crm.local/org',
      version: '8.2.27.19',
      userId: 'b05ec7ce-5d51-df11-97e0-00155db232d0',
    });
  });

  it('suit la pagination et décode le cookie', async () => {
    const urls: string[] = [];
    const cookie = encodeURIComponent(encodeURIComponent('<cookie page="1"><teamid last="{A}"/></cookie>'));
    const http = vi.fn(async (url: unknown) => {
      urls.push(String(url));
      if (String(url).includes('EntityDefinitions')) return json(definitions);
      return urls.length === 2
        ? json({
            '@Microsoft.Dynamics.CRM.morerecords': true,
            '@Microsoft.Dynamics.CRM.fetchxmlpagingcookie': `<cookie pagenumber="2" pagingcookie="${cookie}" istracking="False" />`,
            value: [{ teamid: 'x' }],
          })
        : json({ value: [{ teamid: 'y' }] });
    });
    const rows = await new WebApiGateway(xrm, http as unknown as typeof fetch).fetchAll(query);
    expect(rows).toEqual([{ teamid: 'x' }, { teamid: 'y' }]);
    expect(urls[0]).toContain('https://crm.local/org/api/data/v9.1/');
    const second = decodeURIComponent(urls[2]!);
    expect(second).toContain('page="2"');
    expect(second).toContain('paging-cookie="&lt;cookie page=&quot;1&quot;&gt;');
  });

  it('passe par $batch quand l’URL est trop longue, et lit l’erreur interne', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => `id-${i}-aaaaaaaaaaaaaaaaaaaaaaaaaaaa`);
    const long = fetchXml('team', { attributes: ['teamid'], body: where(isIn('teamid', ids)), order: 'teamid' });
    const reply = (status: number, body: unknown) =>
      new Response(`--b\r\nContent-Type: application/http\r\n\r\nHTTP/1.1 ${status} X\r\n\r\n${JSON.stringify(body)}\r\n--b--`);
    let status = 200;
    const http = vi.fn(async (url: unknown, _init?: RequestInit) => {
      if (String(url).includes('EntityDefinitions')) return json(definitions);
      return status === 200 ? reply(200, { value: [{ teamid: 'z' }] }) : reply(403, { error: { message: 'Refusé' } });
    });
    const gateway = new WebApiGateway(xrm, http as unknown as typeof fetch);
    expect(await gateway.fetchAll(long)).toEqual([{ teamid: 'z' }]);
    expect(http.mock.calls[1]![0]).toBe('https://crm.local/org/api/data/v9.1/$batch');
    expect(http.mock.calls[1]![1]!.method).toBe('POST');
    status = 403;
    await expect(gateway.fetchAll(long)).rejects.toThrow('Refusé');
  });

  it('entités : sans les tables d’association, avec leur nature', async () => {
    const row = { EntitySetName: 'x', MetadataId: '{A}', ObjectTypeCode: 1, OwnershipType: 'UserOwned', DisplayName: null };
    const french = { Label: 'Compte', LanguageCode: 1036 };
    const DisplayName = {
      UserLocalizedLabel: french,
      LocalizedLabels: [french, { Label: 'Account', LanguageCode: 1033 }, { Label: null, LanguageCode: 1031 }],
    };
    const http = vi.fn(async (_url: unknown) =>
      json({
        value: [
          {
            ...row,
            LogicalName: 'demo_flux',
            IsCustomEntity: true,
            IsBPFEntity: true,
            Privileges: [
              { PrivilegeId: 'P', PrivilegeType: 'Read' },
              { PrivilegeId: 'Q', PrivilegeType: 'None' },
            ],
          },
          { ...row, DisplayName, LogicalName: 'account', IsCustomEntity: false, IsBPFEntity: null, Privileges: [] },
          { ...row, LogicalName: 'accountleads', IsIntersect: true, Privileges: [] },
        ],
      }),
    );
    const entities = await new WebApiGateway(xrm, http as unknown as typeof fetch).getEntities();
    expect(entities.map((e) => [e.logicalName, e.custom, e.processFlow])).toEqual([
      ['demo_flux', true, true],
      ['account', false, false],
    ]);
    expect(entities[0]!.privileges).toEqual([{ id: 'p', verb: 'Read' }]);
    expect(entities.map((e) => [e.displayName, e.names])).toEqual([
      ['demo_flux', {}],
      ['Compte', { 1036: 'Compte', 1033: 'Account' }],
    ]);
    expect(String(http.mock.calls[0]![0])).toContain('IsBPFEntity');
  });

  describe('relations', () => {
    const contact = {
      ReferencingEntity: 'contact',
      ReferencingAttribute: 'parentcustomerid',
      ReferencedEntity: 'account',
      IsCustomRelationship: true,
      CascadeConfiguration: { Assign: 'Cascade', Delete: 'Cascade', Merge: 'Cascade', Reparent: 'Active', Share: 'UserOwned' },
    };
    const read = async (entities: string[], value: unknown[]) => {
      const http = vi.fn(async (_url: unknown) => json({ value }));
      const found = await new WebApiGateway(xrm, http as unknown as typeof fetch).getRelationships(entities);
      return { found, urls: http.mock.calls.map(([url]) => decodeURIComponent(String(url))) };
    };

    // La même forme est vérifiée pour le C# dans DataverseReaderTests.cs.
    it('rend la cascade telle quelle, réduite aux actions utiles, et dit si la relation est personnalisée', async () => {
      const bare = { ...contact, IsCustomRelationship: null, CascadeConfiguration: null };
      const { found, urls } = await read(['contact', 'task'], [contact, bare]);
      const cascade = { assign: 'Cascade', delete: 'Cascade', reparent: 'Active', share: 'UserOwned', unshare: null };
      const unknown = { assign: null, delete: null, reparent: null, share: null, unshare: null };
      const lookup = { referencing: 'contact', attribute: 'parentcustomerid', referenced: 'account' };
      expect(found).toEqual([
        { ...lookup, custom: true, cascade },
        { ...lookup, custom: false, cascade: unknown },
      ]);
      expect(urls[0]).toContain('IsCustomRelationship');
      expect(urls).toHaveLength(1);
      expect(urls[0]).toContain("$filter=ReferencingEntity eq 'contact' or ReferencingEntity eq 'task'");
    });

    it('au-delà de cent tables, lit tout en une requête sans filtre et ne garde que les tables voulues', async () => {
      const many = ['contact', ...Array.from({ length: 100 }, (_, i) => `demo_${i}`)];
      const { found, urls } = await read(many, [contact, { ...contact, ReferencingEntity: 'lead' }]);
      expect(found.map((r) => r.referencing)).toEqual(['contact']);
      expect(urls).toHaveLength(1);
      expect(urls[0]).not.toContain('$filter');
    });

    it('sans table, ne demande rien', async () => {
      expect(await read([], [contact])).toEqual({ found: [], urls: [] });
    });
  });

  it('langues activées', async () => {
    const http = vi.fn(async (_url: unknown) => json({ RetrieveProvisionedLanguages: [1036, 1033] }));
    expect(await new WebApiGateway(xrm, http as unknown as typeof fetch).getLanguages()).toEqual([1036, 1033]);
    expect(http.mock.calls[0]![0]).toBe('https://crm.local/org/api/data/v9.1/RetrieveProvisionedLanguages()');
  });

  it('une page HTML donne une erreur lisible', async () => {
    const http = async () => new Response('<html>login</html>', { status: 401 });
    await expect(new WebApiGateway(xrm, http as unknown as typeof fetch).fetchAll(query)).rejects.toThrow('401');
  });

  it('normalise recherches, alias, propriétés gérées et GUID', () => {
    expect(
      normalizeRow({
        '@odata.etag': 'x',
        _businessunitid_value: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE',
        '_businessunitid_value@OData.Community.Display.V1.FormattedValue': 'Siège',
        r_x002e_name: 'n',
        iscustomizable: { Value: true, CanBeChanged: false },
      }),
    ).toEqual({ businessunitid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'r.name': 'n', iscustomizable: true });
    expect(readPagingCookie(undefined)).toBeNull();
  });
});

describe('pont WebView2', () => {
  it('assemble les pages, relaie erreurs et évènements', async () => {
    const sent: { id: number; method: string }[] = [];
    let emit: (event: { data: unknown }) => void = () => undefined;
    const bridge = new WebViewBridge({
      postMessage: (m) => sent.push(m as { id: number; method: string }),
      addEventListener: (_type, listener) => (emit = listener),
    });
    const rows = bridge.call('fetchAll');
    const failure = bridge.call('getContext');
    const listener = vi.fn();
    bridge.on('connectionChanged', listener);
    emit({ data: { id: sent[1]!.id, kind: 'error', message: 'non connecté' } });
    emit({ data: { id: sent[0]!.id, kind: 'rows', rows: [{ a: 1 }] } });
    emit({ data: { id: sent[0]!.id, kind: 'rows', rows: [{ a: 2 }] } });
    emit({ data: { id: sent[0]!.id, kind: 'result', value: null } });
    emit({ data: { kind: 'event', name: 'connectionChanged' } });
    expect(await rows).toEqual([{ a: 1 }, { a: 2 }]);
    await expect(failure).rejects.toThrow('non connecté');
    expect(listener).toHaveBeenCalledOnce();
  });
});

it("envoie à l'hôte un texte tel quel et une image en base64", async () => {
  const sent: { id: number; args: unknown }[] = [];
  let emit: (event: { data: unknown }) => void = () => undefined;
  const files = new WebViewFiles(
    new WebViewBridge({
      postMessage: (m) => {
        sent.push(m as { id: number; args: unknown });
        queueMicrotask(() => emit({ data: { id: sent[sent.length - 1]!.id, kind: 'result', value: true } }));
      },
      addEventListener: (_type, listener) => (emit = listener),
    }),
  );
  expect(await files.exportFile('a.puml', 'é')).toBe(true);
  expect(await files.exportFile('a.png', new Blob([new Uint8Array([0x89, 0x50, 0xff])]))).toBe(true);
  expect(sent.map((m) => m.args)).toEqual([
    { fileName: 'a.puml', fileType: 'Fichier .puml', text: 'é' },
    { fileName: 'a.png', fileType: 'Fichier .png', base64: 'iVD/' },
  ]);
});

it('sépare les enquêtes par organisation', async () => {
  const survey = createSurvey('Ventes', 'A', '');
  const a = new BrowserSurveyStore('https://crm/orgA');
  await a.save(survey.id, serializeSurvey(survey));
  expect(await a.list()).toHaveLength(1);
  expect(await new BrowserSurveyStore('https://crm/orgB').list()).toHaveLength(0);
  await a.remove(survey.id);
  expect(await a.list()).toHaveLength(0);
});

it('trouve ClientGlobalContext en gardant organisation et jeton de version', () => {
  expect(globalContextScriptUrl('/org/%7B637%7D/WebResources/bnz_/accessmapper/index.html')).toBe(
    '/org/%7B637%7D/WebResources/ClientGlobalContext.js.aspx',
  );
  expect(globalContextScriptUrl('/index.html')).toBeNull();
});

it('limite les appels simultanés en gardant l’ordre', async () => {
  let running = 0;
  let peak = 0;
  const result = await mapLimit([3, 1, 2], 2, async (n) => {
    peak = Math.max(peak, ++running);
    await new Promise((r) => setTimeout(r, n));
    running--;
    return n * 10;
  });
  expect(result).toEqual([30, 10, 20]);
  expect(peak).toBe(2);
});
