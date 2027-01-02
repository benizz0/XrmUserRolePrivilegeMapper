import { afterEach, expect, it, vi } from 'vitest';
import { detectHost } from '../src/gateway/detectHost';
import { BrowserSurveyStore } from '../src/storage/browserStorage';

const xrm = { getClientUrl: () => 'https://demo.example/org', getVersion: () => '9.2.0.0', userSettings: { languageId: 1036 } };

afterEach(() => vi.unstubAllGlobals());

it('ressource web ouverte seule : contexte donné par ClientGlobalContext', async () => {
  vi.stubGlobal('GetGlobalContext', () => xrm);
  const host = await detectHost();
  expect(host.kind).toBe('solution');
  expect(host.surveys).toBeInstanceOf(BrowserSurveyStore);
  expect(host.language.initial).toBe(1036);
});

it('8.2 : la langue de la personne vient de getUserLcid', async () => {
  const context = { getClientUrl: () => 'https://demo.example/org', getVersion: () => '8.2.27.19', getUserLcid: () => 1036 };
  vi.stubGlobal('GetGlobalContext', () => context);
  const host = await detectHost();
  expect(host.kind).toBe('solution');
  expect(host.language.initial).toBe(1036);
});

it("ressource web dans une app : contexte pris sur la fenêtre d'accueil", async () => {
  vi.stubGlobal('parent', { Xrm: { Utility: { getGlobalContext: () => xrm } } });
  expect((await detectHost()).kind).toBe('solution');
});

it("fenêtre d'accueil d'une autre origine : pas d'erreur, on cherche plus loin", async () => {
  const foreign = {
    get Xrm() {
      throw new DOMException('refusé', 'SecurityError');
    },
  };
  vi.stubGlobal('parent', foreign);
  vi.stubGlobal('opener', { Xrm: { Utility: { getGlobalContext: () => xrm } } });
  expect((await detectHost()).kind).toBe('solution');
});

it("une WebView2 qui n'est pas la nôtre n'est pas prise pour XrmToolBox", async () => {
  vi.stubGlobal('chrome', { webview: { postMessage: vi.fn(), addEventListener: vi.fn() } });
  vi.stubGlobal('GetGlobalContext', () => xrm);
  expect((await detectHost()).kind).toBe('solution');
});

it('hors de Dynamics, le développement ouvre la démonstration', async () => {
  expect((await detectHost()).kind).toBe('demo');
});
