// @vitest-environment node
import { expect, it } from 'vitest';
import webViewHost from '../../UserRolePrivilegeMapper/WebViewHost.cs?raw';
import assemblyInfo from '../../UserRolePrivilegeMapper/Properties/AssemblyInfo.cs?raw';
import contentTypes from '../../solution/src/[Content_Types].xml?raw';
import customizations from '../../solution/src/customizations.xml?raw';
import manifest from '../../solution/src/solution.xml?raw';
import lock from '../package-lock.json';
import { version } from '../package.json';
import detectHost from '../src/gateway/detectHost.ts?raw';

// Ces valeurs sont écrites à plusieurs endroits, dans des langages différents : rien d'autre ne les relie.
const only = (text: string, pattern: RegExp): string => {
  const found = [...text.matchAll(new RegExp(pattern, 'gm'))].map((m) => m[1]!);
  expect(found, String(pattern)).toHaveLength(1);
  return found[0]!;
};

it("le plugin et l'interface nomment le même hôte virtuel", () => {
  expect(`https://${only(detectHost, /XRMTOOLBOX_HOST = '([^']+)'/)}/`).toBe(only(webViewHost, /Origin = "([^"]+)"/));
});

it('une seule version partout', () => {
  expect(only(assemblyInfo, /^\[assembly: AssemblyVersion\("([^"]+)"/)).toBe(`${version}.0`);
  expect(only(assemblyInfo, /^\[assembly: AssemblyFileVersion\("([^"]+)"/)).toBe(`${version}.0`);
  expect(only(manifest, /<Version>([^<]+)</)).toBe(`${version}.0`);
  expect(lock.version).toBe(version);
  expect(lock.packages[''].version).toBe(version);
});

it('la solution déclare le fichier de la ressource web', () => {
  const file = only(customizations, /<FileName>\/([^<]+)</);
  expect(contentTypes).toContain(`PartName="/${file}"`);
});
