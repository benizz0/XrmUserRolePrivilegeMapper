import { describe, expect, it } from 'vitest';
import webViewHost from '../../UserRolePrivilegeMapper/WebViewHost.cs?raw';
import assemblyInfo from '../../UserRolePrivilegeMapper/Properties/AssemblyInfo.cs?raw';
// @ts-expect-error script Node sans types
import { buildManifests as untypedBuild, zipName } from '../../scripts/build.mjs';
import config from '../../solution/solution.config.json';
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
  expect(config.version).toBe(`${version}.0`);
  expect(lock.version).toBe(version);
  expect(lock.packages[''].version).toBe(version);
});

describe('paquets de la solution', () => {
  type FileName = '[Content_Types].xml' | 'solution.xml' | 'customizations.xml';
  const buildManifests = untypedBuild as (from: typeof config, target: string, managed: boolean) => Record<FileName, string>;
  const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');

  it('une cible par version de Dynamics visée', () => expect(Object.keys(config.targets)).toEqual(['8.2', '9.1', '9.2']));

  it.each(['8.2', '9.1', '9.2'])('%s : XML bien formés, version, éditeur et fichiers déclarés', (target) => {
    for (const managed of [false, true]) {
      const files = buildManifests(config, target, managed);
      for (const xml of Object.values(files)) {
        expect(xml).not.toContain('{{');
        expect(parse(xml).getElementsByTagName('parsererror')).toHaveLength(0);
      }
      const root = parse(files['solution.xml']).documentElement;
      expect(root.getAttribute('SolutionPackageVersion')).toBe(target);
      expect(root.getAttribute('version')).toMatch(new RegExp(`^${target}\\.`));
      expect(only(files['solution.xml'], /<Version>([^<]+)</)).toBe(config.version);
      expect(only(files['solution.xml'], /<Managed>([^<]+)</)).toBe(managed ? '1' : '0');
      const file = only(files['customizations.xml'], /<FileName>\/([^<]+)</);
      expect(files['[Content_Types].xml']).toContain(`PartName="/${file}"`);
      expect(only(files['solution.xml'], /<RootComponent type="61" schemaName="([^"]+)"/)).toBe(
        only(files['customizations.xml'], /<Name>([^<]+)</),
      );
    }
  });

  // Seul accès à l'outil depuis l'ancien client web, 8.2 compris : la liste des solutions n'a pas d'emplacement de bouton connu.
  it.each(['8.2', '9.1', '9.2'])("%s : la page de configuration de la solution ouvre l'outil", (target) => {
    const files = buildManifests(config, target, true);
    const page = only(files['solution.xml'], /<ConfigurationPage>([^<]+)</);
    expect(files['customizations.xml']).toContain(`<Name>${page}</Name>`);
    // Le schéma d'import impose l'ordre : entre Managed et Publisher.
    expect(files['solution.xml']).toMatch(/<\/Managed>\s*<ConfigurationPage>[^<]+<\/ConfigurationPage>\s*<Publisher>/);
  });

  it("8.2 : rien de ce que son schéma d'import refuse", () => {
    const files = buildManifests(config, '8.2', false);
    expect(files['solution.xml']).not.toContain('behavior=');
    expect(files['customizations.xml']).not.toMatch(/OrganizationVersion|OrganizationSchemaType/);
  });

  it.each([
    ['8.2', 'OnPremise'],
    ['9.1', 'OnPremise'],
    ['9.2', 'CrmLive'],
  ])('%s : paquet marqué %s', (target, generatedBy) => {
    expect(parse(buildManifests(config, target, false)['solution.xml']).documentElement.getAttribute('generatedBy')).toBe(generatedBy);
  });

  it("refuse ce qu'un serveur refuserait à l'import", () => {
    const online = { ...config, targets: { ...config.targets, '9.1': { ...config.targets['9.1'], generatedBy: 'CrmLive' } } };
    expect(() => buildManifests(online, '9.1', false)).toThrow('OnPremise');
    const hyphen = { ...config, webResources: [{ ...config.webResources[0]!, name: 'urpm_/access-mapper/index.html' }] };
    expect(() => buildManifests(hyphen, '9.2', false)).toThrow('8.2');
    const missingPage = { ...config, page: 'urpm_/accessmapper/absent.html' };
    expect(() => buildManifests(missingPage, '9.2', false)).toThrow('absent.html');
    expect(() => buildManifests(config, '7.0', false)).toThrow('inconnue');
  });

  it('le nom du zip dit la version visée', () => {
    expect(zipName(config, '8.2', false)).toBe(`UserRolePrivilegeMapper_${config.version.replaceAll('.', '_')}_crm82.zip`);
    expect(zipName(config, '9.2', true)).toMatch(/_crm92_managed\.zip$/);
  });
});
