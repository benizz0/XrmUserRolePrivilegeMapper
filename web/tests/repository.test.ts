import { describe, expect, it } from 'vitest';
import webViewHost from '../../UserRolePrivilegeMapper/WebViewHost.cs?raw';
import assemblyInfo from '../../UserRolePrivilegeMapper/Properties/AssemblyInfo.cs?raw';
// @ts-expect-error script Node sans types
import { buildManifests as untypedBuild, zipName } from '../../scripts/build.mjs';
import config from '../../solution/solution.config.json';
import lock from '../package-lock.json';
import { version } from '../package.json';
import detectHost from '../src/gateway/detectHost.ts?raw';
import { LANGUAGES, type Language } from '../src/labels';
import { PALETTE, WARNING } from '../src/ui/labels';
import styles from '../src/ui/styles.css?raw';

// Ces valeurs sont écrites à plusieurs endroits, dans des langages différents : rien d'autre ne les relie.
const all = (text: string, pattern: RegExp): string[] => [...text.matchAll(new RegExp(pattern, 'gm'))].map((m) => m[1]!);
const only = (text: string, pattern: RegExp): string => {
  const found = all(text, pattern);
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

it("le graphe et le rapport Power BI ont les couleurs de l'écran", () => {
  for (const [name, color] of Object.entries(PALETTE)) expect(only(styles, new RegExp(`^  --${name}: (#\\w+);`)), name).toBe(color);
  const warning = styles.split('.notice.warning {')[1]!.split('}')[0]!;
  for (const color of Object.values(WARNING)) expect(warning).toContain(color);
});

describe('paquets de la solution', () => {
  type FileName = '[Content_Types].xml' | 'solution.xml' | 'customizations.xml';
  const buildManifests = (from: typeof config, target: string, managed: boolean, languages = LANGUAGES): Record<FileName, string> =>
    untypedBuild(from, languages, target, managed);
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
      const declared = all(files['customizations.xml'], /<FileName>\/([^<]+)</);
      expect(declared.length).toBeGreaterThan(0);
      expect(all(files['[Content_Types].xml'], /PartName="\/([^"]+)"/)).toEqual(declared);
      expect(all(files['solution.xml'], /<RootComponent type="61" schemaName="([^"]+)"/)).toEqual(
        all(files['customizations.xml'], /<Name>([^<]+)</),
      );
    }
  });

  // Le préfixe est écrit dans la configuration et dans les modèles : le build ne contrôle que la configuration.
  it.each(['8.2', '9.1', '9.2'])("%s : tous les noms portent le préfixe de l'éditeur", (target) => {
    const files = buildManifests(config, target, true);
    const publisher = parse(files['solution.xml']).getElementsByTagName('Publisher')[0]!;
    const text = (tag: string) => publisher.getElementsByTagName(tag)[0]!.textContent;
    expect(text('UniqueName')).toBe('Benizz0');
    expect(text('CustomizationPrefix')).toBe(config.customizationPrefix);
    const names = [
      ...all(files['solution.xml'], /schemaName="([^"]+)"/),
      ...all(files['customizations.xml'], /<(?:Area|Group|SubArea) Id="([^"]+)"/),
    ];
    expect(names.filter((name) => !name.startsWith(`${config.customizationPrefix}_`))).toEqual([]);
  });

  // Seul accès à l'outil depuis l'ancien client web, 8.2 compris : la liste des solutions n'a pas d'emplacement de bouton connu.
  it.each(['8.2', '9.1', '9.2'])("%s : la page de configuration de la solution ouvre l'outil", (target) => {
    const files = buildManifests(config, target, true);
    const page = only(files['solution.xml'], /<ConfigurationPage>([^<]+)</);
    expect(files['customizations.xml']).toContain(`<Name>${page}</Name>`);
    // Le schéma d'import impose l'ordre : entre Managed et Publisher.
    expect(files['solution.xml']).toMatch(/<\/Managed>\s*<ConfigurationPage>[^<]+<\/ConfigurationPage>\s*<Publisher>/);
  });

  it.each(['9.1', '9.2'])("%s : une application qui n'affiche que l'outil", (target) => {
    const files = buildManifests(config, target, true);
    const root = parse(files['customizations.xml']).documentElement;
    const [app, ...otherApps] = root.getElementsByTagName('AppModule');
    const [area, ...otherAreas] = root.getElementsByTagName('SubArea');
    expect([...otherApps, ...otherAreas]).toEqual([]);
    expect(area!.getAttribute('Url')).toBe(`$webresource:${config.page}`);
    expect(app!.getElementsByTagName('ClientType')[0]!.textContent).toBe('4');

    // Sitemap, application et composants racines se retrouvent par ce nom.
    const name = config.appModule.uniqueName;
    expect(only(files['customizations.xml'], /<SiteMapUniqueName>([^<]+)</)).toBe(name);
    expect(app!.getElementsByTagName('UniqueName')[0]!.textContent).toBe(name);
    const [component, ...otherComponents] = app!.getElementsByTagName('AppModuleComponent');
    expect(otherComponents).toEqual([]);
    expect([component!.getAttribute('type'), component!.getAttribute('schemaName')]).toEqual(['62', name]);
    expect(only(files['solution.xml'], /<RootComponent type="62" schemaName="([^"]+)"/)).toBe(name);
    expect(only(files['solution.xml'], /<RootComponent type="80" schemaName="([^"]+)"/)).toBe(name);

    const icon = config.webResources.find((r) => r.name === config.appModule.icon)!;
    expect(app!.getElementsByTagName('WebResourceId')[0]!.textContent).toBe(icon.id);
    expect([...app!.getElementsByTagName('Role')].map((r) => r.getAttribute('id'))).toEqual(
      Object.values(config.appModule.roles).map((id) => `{${id}}`),
    );
  });

  // Une langue de plus que celles du dépôt : un texte ou un LCID resté en dur dans un modèle ne la suivrait pas.
  const [model] = LANGUAGES;
  const added: Language = {
    lcid: 1031,
    labels: {
      ...model!.labels,
      solution: { name: 'Name <1031> & "Co"', description: 'Beschreibung', group: 'Sicherheit' },
      app: { ...model!.labels.app, title: 'Zugriffe' },
    },
  };
  const languages = [...LANGUAGES, added].sort((a, b) => a.lcid - b.lcid);

  it.each(['8.2', '9.1', '9.2'])('%s : chaque langue de web/src/labels est dans la solution', (target) => {
    const files = buildManifests(config, target, true, [added, ...LANGUAGES]);
    const solution = parse(files['solution.xml']).documentElement;
    const customizations = parse(files['customizations.xml']).documentElement;
    /** Les textes de chaque bloc `tag`, dans l'ordre du fichier. */
    const read = (from: Element, tag: string, text: string, lcid: string) =>
      [...from.getElementsByTagName(tag)].map((block) =>
        [...block.children].map((c) => [Number(c.getAttribute(lcid)), c.getAttribute(text)]),
      );
    const localized = (from: Element, tag: string) => read(from, tag, 'description', 'languagecode');
    const expected = (textOf: (labels: Language['labels']) => string) => languages.map((l) => [l.lcid, textOf(l.labels)]);
    const names = expected((l) => l.solution.name);
    const descriptions = expected((l) => l.solution.description);

    expect(all(files['customizations.xml'], /<Language>(\d+)</).map(Number)).toEqual(languages.map((l) => l.lcid));
    // Le second bloc est celui de l'éditeur, dont les descriptions sont vides.
    expect(localized(solution, 'LocalizedNames')).toEqual([names, expected(() => 'Benizz0')]);
    expect(localized(solution, 'Descriptions')).toEqual([descriptions, []]);

    const hasApp = target !== '8.2';
    expect(localized(customizations, 'LocalizedNames')).toEqual(hasApp ? [names, names] : []);
    expect(localized(customizations, 'Descriptions')).toEqual(hasApp ? [descriptions] : []);
    expect(read(customizations, 'Titles', 'Title', 'LCID')).toEqual(
      hasApp ? [names, expected((l) => l.solution.group), expected((l) => l.app.title)] : [],
    );
  });

  it("8.2 : ni application ni icône SVG, que cette version ne connaît pas", () => {
    const files = buildManifests(config, '8.2', false);
    expect(files['customizations.xml']).not.toMatch(/AppModule|\.svg/);
    expect(files['solution.xml']).not.toMatch(/type="(62|80)"|\.svg/);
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
    const hyphen = { ...config, webResources: [{ ...config.webResources[0]!, name: 'bnz_/access-mapper/index.html' }] };
    expect(() => buildManifests(hyphen, '9.2', false)).toThrow('8.2');
    const missingPage = { ...config, page: 'bnz_/accessmapper/absent.html' };
    expect(() => buildManifests(missingPage, '9.2', false)).toThrow('absent.html');
    const missingIcon = { ...config, appModule: { ...config.appModule, icon: 'bnz_/accessmapper/absent.svg' } };
    expect(() => buildManifests(missingIcon, '9.2', false)).toThrow('absent.svg');
    const tooOld = { ...config, targets: { ...config.targets, '8.2': { ...config.targets['8.2'], appModule: true } } };
    expect(() => buildManifests(tooOld, '8.2', false)).toThrow('9.0');
    expect(() => buildManifests(config, '7.0', false)).toThrow('inconnue');
  });

  it('le nom du zip dit la version visée', () => {
    expect(zipName(config, '8.2', false)).toBe(`UserRolePrivilegeMapper_${config.version.replaceAll('.', '_')}_crm82.zip`);
    expect(zipName(config, '9.2', true)).toMatch(/_crm92_managed\.zip$/);
  });
});
