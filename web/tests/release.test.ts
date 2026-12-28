import { describe, expect, it } from 'vitest';
import project from '../../UserRolePrivilegeMapper/UserRolePrivilegeMapper.csproj?raw';
import readme from '../../README.nuget.md?raw';
import template from '../../UserRolePrivilegeMapper/UserRolePrivilegeMapper.nuspec?raw';
// @ts-expect-error script Node sans types
import { buildNuspec, checkVersion, releaseNotes } from '../../scripts/release.mjs';

describe('version demandée', () => {
  it.each(['1.9.0', '1.9.1', '1.10.0', '2.0.0'])('%s : acceptée après 1.9.0', (version) => {
    expect(() => checkVersion(version, '1.9.0', ['1.8.0'])).not.toThrow();
  });

  it.each(['', '1.2', '1.2.3.4', 'v1.2.3', '1.02.3', '1.2.3-beta', '1.2.3\n'])('%j : refusée, mal formée', (version) => {
    expect(() => checkVersion(version, '1.0.0', [])).toThrow('x.y.z');
  });

  it.each(['1.8.9', '0.10.0', '1.9.9'])('%s : refusée, inférieure à 1.10.0', (version) => {
    expect(() => checkVersion(version, '1.10.0', [])).toThrow('inférieure');
  });

  it('refusée si le tag existe, même pour la version en cours', () => {
    expect(() => checkVersion('1.0.0', '1.0.0', ['1.0.0'])).toThrow('existe déjà');
  });
});

describe('notes de release', () => {
  const changelog = '# Versions\n\n## [Non publié]\n\n- À venir\n\n## [1.1.0] - 2027-01-05\n\n### Ajouté\n\n- Un\n\n## [1.0.0]\n\nPremière.\n';

  it.each([
    ['1.1.0', '### Ajouté\n\n- Un'],
    ['1.0.0', 'Première.'],
    ['1.1.1', ''],
  ])('%s', (version, expected) => {
    expect(releaseNotes(changelog, version)).toBe(expected);
    expect(releaseNotes(changelog.replaceAll('\n', '\r\n'), version)).toBe(expected);
  });
});

describe('paquet NuGet', () => {
  const build = (changelog = '') => buildNuspec(template, { version: '1.2.0', project, changelog }) as string;
  const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
  const text = (xml: string, tag: string) => parse(xml).getElementsByTagName(tag)[0]?.textContent;

  it('porte la version du plugin, sans son quatrième nombre', () => {
    const nuspec = build();
    expect(nuspec).not.toContain('{{');
    expect(text(nuspec, 'version')).toBe('1.2.0');
  });

  it("vise l'icône que nuget.org sert pour ce paquet et cette version", () => {
    const nuspec = build();
    expect(text(nuspec, 'id')).toBe('Benizz0.XrmUserRolePrivilegeMapper');
    // Dans cette adresse, nuget.org n'accepte que l'identifiant en minuscules.
    expect(text(nuspec, 'iconUrl')).toContain(`/${text(nuspec, 'id')!.toLowerCase()}/1.2.0/`);
  });

  it('ne dépend que de XrmToolBox, à la version de compilation', () => {
    const dependencies = [...parse(build()).getElementsByTagName('dependency')];
    expect(dependencies.map((d) => d.getAttribute('id'))).toEqual(['XrmToolBox']);
    expect(project).toContain(`Include="XrmToolBoxPackage" Version="${dependencies[0]!.getAttribute('version')}"`);
  });

  it('remplit les champs demandés par le magasin de XrmToolBox', () => {
    for (const tag of ['id', 'title', 'authors', 'description', 'releaseNotes', 'projectUrl', 'iconUrl']) {
      expect(text(build(), tag), tag).toBeTruthy();
    }
    expect(text(build(), 'tags')!.split(' ')).toContain('XrmToolBox');
  });

  it('ne contient que la DLL du plugin, son icône et sa page', () => {
    const files = [...parse(build()).getElementsByTagName('file')].map((f) => [f.getAttribute('src'), f.getAttribute('target')]);
    expect(files).toEqual([
      ['bin\\Release\\UserRolePrivilegeMapper.dll', 'lib\\net48\\Plugins'],
      ['icon.png', ''],
      ['..\\README.nuget.md', ''],
    ]);
    expect(text(build(), 'readme')).toBe('README.nuget.md');
  });

  // nuget.org n'a pas les autres fichiers du dépôt : un lien relatif y serait mort.
  it('a une page sans image, aux liens complets', () => {
    expect(readme).not.toMatch(/!\[|<img/);
    const links = [...readme.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((link) => !link.startsWith('https://'))).toEqual([]);
  });

  it('prend les notes de la version, ou renvoie à la release', () => {
    const notes = 'Rôles <hérités> & "équipes"';
    expect(text(build(`## [1.2.0]\n${notes}`), 'releaseNotes')).toBe(notes);
    expect(text(build(), 'releaseNotes')).toMatch(/^https:.*\/releases\/tag\/1\.2\.0$/);
  });
});
