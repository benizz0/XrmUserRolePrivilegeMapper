// @vitest-environment-options { "url": "https://urpm.xrmtoolbox.local/" }
import { afterEach, expect, it, vi } from 'vitest';
import { detectHost } from '../src/gateway/detectHost';

afterEach(() => vi.unstubAllGlobals());

it('page servie par le plugin : tout passe par les messages', async () => {
  const sent: { method: string; args: unknown }[] = [];
  vi.stubGlobal('chrome', {
    webview: { postMessage: (m: never) => void sent.push(m), addEventListener: vi.fn() },
  });
  const host = await detectHost();
  expect(host.kind).toBe('xrmtoolbox');
  expect(host.gateway.connect).toBeDefined();
  host.setUnsaved(true);
  void host.surveys.list();
  expect(sent.map((m) => [m.method, m.args])).toEqual([
    ['setUnsaved', { unsaved: true }],
    ['surveys.list', expect.anything()],
  ]);
});
