// @vitest-environment-options { "url": "https://urpm.xrmtoolbox.local/" }
import { afterEach, expect, it, vi } from 'vitest';
import { detectHost } from '../src/gateway/detectHost';
import type { Host } from '../src/gateway/types';
import { errorText, setLanguage } from '../src/labels';

afterEach(() => vi.unstubAllGlobals());

interface Sent {
  id: number;
  method: string;
  args: unknown;
}

/** Hôte qui répond à la demande de langue, et laisse les autres appels sans réponse. */
async function open(language: { value: number } | { error: string }) {
  const sent: Sent[] = [];
  let emit: (event: { data: unknown }) => void = () => undefined;
  vi.stubGlobal('chrome', {
    webview: {
      postMessage: (m: Sent) => {
        sent.push(m);
        if (m.method !== 'language.get') return;
        const answer = 'value' in language ? { kind: 'result', ...language } : { kind: 'error', message: language.error };
        queueMicrotask(() => emit({ data: { id: m.id, ...answer } }));
      },
      addEventListener: (_type: string, listener: typeof emit) => (emit = listener),
    },
  });
  const host: Host = await detectHost();
  const last = () => sent[sent.length - 1]!;
  return { host, sent, last, emit: (data: unknown) => emit({ data }) };
}

it('page servie par le plugin : tout passe par les messages', async () => {
  const { host, sent } = await open({ value: 1033 });
  expect(host.kind).toBe('xrmtoolbox');
  expect(host.gateway.connect).toBeDefined();
  expect(host.language.initial).toBe(1033);
  host.setUnsaved(true);
  host.setUnsaved(false);
  void host.surveys.list();
  void host.language.save(1036);
  void host.gateway.getLanguages();
  expect(sent.slice(1).map((m) => [m.method, m.args])).toEqual([
    ['setUnsaved', { question: "L'enquête en cours n'est pas enregistrée. Fermer quand même ?" }],
    ['setUnsaved', { question: null }],
    ['surveys.list', expect.anything()],
    ['language.save', { lcid: 1036 }],
    ['getLanguages', {}],
  ]);
});

it("langue illisible par l'hôte : l'outil s'ouvre quand même", async () => {
  const { host } = await open({ error: 'fichier verrouillé' });
  expect(host.kind).toBe('xrmtoolbox');
  expect(host.language.initial).toBeNull();
});

it("une erreur désignée par l'hôte est rédigée ici, dans la langue du moment", async () => {
  const { host, last, emit } = await open({ value: 1036 });
  const failure = host.gateway.getEntities().catch((e: unknown) => e);
  emit({ id: last().id, kind: 'error', code: 'notConnected', message: 'interne' });
  const error = await failure;
  expect(errorText(error)).toBe('Aucune connexion Dataverse.');
  setLanguage(1033);
  expect(errorText(error)).toBe('No Dataverse connection.');
});
