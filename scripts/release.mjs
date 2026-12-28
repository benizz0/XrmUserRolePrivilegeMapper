// Outils de release, appelés par .github/workflows/release.yml et scripts/Build-Package.ps1.
//
//   node scripts/release.mjs check 1.2.0            refuse une version mal formée, en recul ou déjà étiquetée
//   node scripts/release.mjs check 1.2.0 --nuget    vérifie aussi ce que demande la publication sur nuget.org
//   node scripts/release.mjs notes 1.2.0            écrit la section de CHANGELOG.md, ou rien si elle manque
//   node scripts/release.mjs nuspec <fichier>       remplit le modèle du paquet NuGet avec la version en cours
//
// La version elle-même se change avec scripts/Set-Version.ps1.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(import.meta.url);
const fromRoot = (...segments) => path.join(path.dirname(SCRIPT), '..', ...segments);
const read = (...segments) => fs.readFileSync(fromRoot(...segments), 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const escapeXml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Sans zéro en tête : NuGet les retire, et la version du paquet ne serait plus celle du plugin. */
const VERSION = /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/;

function isLower(version, other) {
  const [a, b] = [version, other].map((v) => v.split('.').map(Number));
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at] < b[at];
}

/** La version en cours est acceptée : c'est le cas de la première release. */
export function checkVersion(version, current, tags) {
  assert(VERSION.test(version), `Version attendue sous la forme x.y.z : « ${version} ».`);
  assert(!isLower(version, current), `La version ${version} est inférieure à la version actuelle, ${current}.`);
  assert(!tags.includes(version), `Le tag ${version} existe déjà.`);
}

/** Le texte sous « ## [x.y.z] », jusqu'à la section suivante. Vide si la section manque. */
export function releaseNotes(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start < 0) return '';
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## ['));
  return lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join('\n').trim();
}

export const projectUrl = (template) => /<projectUrl>([^<]+)</.exec(template)[1];

/** `project` : le csproj. La version minimale de XrmToolBox est celle avec laquelle le plugin est compilé. */
export function buildNuspec(template, { version, project, changelog }) {
  const dependency = /Include="XrmToolBoxPackage" Version="([\d.]+)"/.exec(project);
  assert(dependency, 'Version de XrmToolBoxPackage introuvable dans le projet.');
  const tokens = {
    VERSION: version,
    XRMTOOLBOX_VERSION: dependency[1],
    RELEASE_NOTES: releaseNotes(changelog, version) || `${projectUrl(template)}/releases/tag/${version}`,
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    assert(Object.hasOwn(tokens, key), `Jeton {{${key}}} inconnu dans le nuspec.`);
    return escapeXml(tokens[key]);
  });
}

const currentVersion = () => JSON.parse(read('web', 'package.json')).version;
const readTemplate = () => read('UserRolePrivilegeMapper', 'UserRolePrivilegeMapper.nuspec');

/** Un paquet publié sur nuget.org ne se supprime pas : tout ce qui manque doit se voir avant le tag. */
async function checkNuget() {
  assert(process.env.NUGET_USER, 'Variable NUGET_USER absente du dépôt : nom du profil nuget.org qui publie.');
  const url = projectUrl(readTemplate());
  const { status } = await fetch(url);
  assert(status === 200, `La page du projet doit être publique : ${url} répond ${status}.`);
}

async function main([command, value, option]) {
  if (command === 'check' && value && (!option || option === '--nuget')) {
    const tags = execFileSync('git', ['tag', '--list'], { cwd: fromRoot(), encoding: 'utf8' }).split(/\r?\n/);
    checkVersion(value, currentVersion(), tags);
    if (option) await checkNuget();
  } else if (command === 'notes' && value) {
    process.stdout.write(releaseNotes(read('CHANGELOG.md'), value));
  } else if (command === 'nuspec' && value) {
    const project = read('UserRolePrivilegeMapper', 'UserRolePrivilegeMapper.csproj');
    const nuspec = buildNuspec(readTemplate(), { version: currentVersion(), project, changelog: read('CHANGELOG.md') });
    fs.mkdirSync(path.dirname(path.resolve(value)), { recursive: true });
    fs.writeFileSync(value, nuspec);
  } else {
    throw new Error('Usage : release.mjs check <x.y.z> [--nuget] | notes <x.y.z> | nuspec <fichier>');
  }
}

// Importé par les tests : ne rien faire. Le chemin réel, car Windows ignore la casse de celui qu'on tape.
if (process.argv[1] && fs.realpathSync.native(process.argv[1]) === fs.realpathSync.native(SCRIPT)) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(`Échec : ${error.message}`);
    // Pas process.exit : sous Windows, il interrompt la fermeture de la connexion ouverte par fetch.
    process.exitCode = 1;
  }
}
