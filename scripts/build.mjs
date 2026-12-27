// Produit les solutions Dynamics, non managée et managée, dans solution/bin.
//
//   node scripts/build.mjs                              toutes les cibles
//   node scripts/build.mjs --target 8.2 --target 9.1    seulement celles-ci
//
// L'interface doit déjà être compilée : scripts/Build-Solution.ps1 s'en charge.
// Principe repris de https://github.com/benizz0/XSLT-Patch-Dynamics-365 : ce qui change d'une cible à l'autre est dans
// solution/solution.config.json, le reste dans solution/templates. Les textes affichés viennent de web/src/labels.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createZip } from './lib/zip.mjs';

const SCRIPT = fileURLToPath(import.meta.url);
const fromRoot = (...segments) => path.join(path.dirname(SCRIPT), '..', ...segments);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const escapeXml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Une liste donne une ligne par élément, avec le retrait de son jeton dans le modèle. */
function fillTemplate(name, tokens) {
  return fs.readFileSync(fromRoot('solution', 'templates', name), 'utf8').replace(/(^ *)?\{\{(\w+)\}\}/gm, (_, indent = '', key) => {
    assert(Object.hasOwn(tokens, key), `${name} : jeton {{${key}}} inconnu.`);
    return [tokens[key]].flat().map((line) => indent + line).join('\n');
  });
}

/** Nom propre, écrit pour chaque langue : un éditeur nommé dans une partie des langues seulement n'a pas été essayé. */
const PUBLISHER = 'Benizz0';

/**
 * Langues de l'interface. Node seul ne lit pas ces fichiers (`import.meta.glob`, imports sans extension) : Vite les charge.
 * Il est installé dans web/, donc introuvable par un import écrit ici.
 */
async function loadLanguages() {
  const web = fromRoot('web');
  const vite = createRequire(path.join(web, 'package.json')).resolve('vite');
  const { runnerImport } = await import(pathToFileURL(vite));
  const options = { root: web, configFile: false, logLevel: 'error' };
  const { module } = await runnerImport(path.join(web, 'src', 'labels', 'index.ts'), options);
  return module.LANGUAGES;
}

const titlesXml = (languages, textOf) =>
  languages.map(({ lcid, labels }) => `<Title LCID="${lcid}" Title="${escapeXml(textOf(labels))}" />`);

const localizedXml = (tag, languages, textOf) =>
  languages.map(({ lcid, labels }) => `<${tag} description="${escapeXml(textOf(labels))}" languagecode="${lcid}" />`);

/** Nom et description : les mêmes pour la solution et pour l'application. */
const identityXml = (languages) => ({
  NAMES: localizedXml('LocalizedName', languages, (labels) => labels.solution.name),
  DESCRIPTIONS: localizedXml('Description', languages, (labels) => labels.solution.description),
});

/** 8.2 refuse tout autre caractère à l'import (0x8004F117), tiret compris. 9.x est plus souple : 8.2 fixe la règle. */
const WEB_RESOURCE_NAME = /^\w[\w.]*(\/[\w.]+)*$/;
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const GENERATED_BY = ['OnPremise', 'CrmLive'];
const HTML = 1;
const SVG = 11;

function checkConfig(config) {
  assert(/^\d+(\.\d+){3}$/.test(config.version), `Version à quatre nombres attendue : ${config.version}`);
  for (const [key, target] of Object.entries(config.targets)) {
    assert(GENERATED_BY.includes(target.generatedBy), `Cible ${key} : generatedBy vaut ${GENERATED_BY.join(' ou ')}.`);
    // Un serveur on-premises refuse un paquet marqué « CrmLive » (0x8004806B). 9.2 n'existe qu'en ligne.
    assert(
      Number.parseFloat(target.packageVersion) >= 9.2 || target.generatedBy === 'OnPremise',
      `Cible ${key} : on-premises, generatedBy doit valoir OnPremise.`,
    );
    // Unified Interface et icônes SVG arrivent avec la 9.0.
    assert(
      Number.parseFloat(target.packageVersion) >= 9 || !target.appModule,
      `Cible ${key} : pas d'application avant la 9.0.`,
    );
  }
  for (const { id, name } of config.webResources) {
    assert(GUID.test(id), `Ressource web ${name} : GUID en minuscules attendu.`);
    assert(WEB_RESOURCE_NAME.test(name), `Ressource web ${name} : nom refusé par Dynamics 8.2.`);
    assert(name.startsWith(`${config.customizationPrefix}_`), `Ressource web ${name} : préfixe de l'éditeur absent.`);
  }
  const has = (wanted, wantedType) => config.webResources.some(({ name, type }) => name === wanted && type === wantedType);
  const { page, appModule } = config;
  assert(has(page, HTML), `Page ${page} : ressource web HTML absente de la solution.`);
  assert(has(appModule.icon, SVG), `Icône ${appModule.icon} : ressource web SVG absente de la solution.`);
  assert(appModule.uniqueName.startsWith(`${config.customizationPrefix}_`), `Application ${appModule.uniqueName} : préfixe de l'éditeur absent.`);
  for (const [role, id] of Object.entries(appModule.roles)) assert(GUID.test(id), `Rôle ${role} : GUID en minuscules attendu.`);
}

/** L'icône ne sert qu'à l'application : une cible sans application ne l'embarque pas. */
const webResourcesOf = (config, target) =>
  config.webResources.filter(({ name }) => target.appModule || name !== config.appModule.icon);

/** Forme donnée par un export de Dynamics : le nom sans séparateur, suivi de l'identifiant. */
const packagePath = ({ id, name }) => `WebResources/${name.replace(/[/.]/g, '')}${id.toUpperCase()}`;

const webResourceXml = (resource) => `    <WebResource>
      <WebResourceId>{${resource.id}}</WebResourceId>
      <Name>${escapeXml(resource.name)}</Name>
      <DisplayName>${escapeXml(resource.displayName)}</DisplayName>
      <Description>${escapeXml(resource.description)}</Description>
      <WebResourceType>${resource.type}</WebResourceType>
      <IntroducedVersion>${resource.introducedVersion}</IntroducedVersion>
      <IsEnabledForMobileClient>0</IsEnabledForMobileClient>
      <IsAvailableForMobileOffline>0</IsAvailableForMobileOffline>
      <IsCustomizable>1</IsCustomizable>
      <CanBeDeleted>1</CanBeDeleted>
      <IsHidden>0</IsHidden>
      <FileName>/${packagePath(resource)}</FileName>
    </WebResource>`;

const appModuleXml = ({ page, appModule, webResources }, languages) =>
  fillTemplate('AppModule.xml', {
    UNIQUE_NAME: appModule.uniqueName,
    INTRODUCED_VERSION: appModule.introducedVersion,
    PAGE: escapeXml(page),
    ICON: escapeXml(appModule.icon),
    ICON_ID: webResources.find(({ name }) => name === appModule.icon).id,
    ...identityXml(languages),
    AREA_TITLES: titlesXml(languages, (labels) => labels.solution.name),
    GROUP_TITLES: titlesXml(languages, (labels) => labels.solution.group),
    PAGE_TITLES: titlesXml(languages, (labels) => labels.app.title),
    ROLES: Object.values(appModule.roles)
      .map((id) => `        <Role id="{${id}}" />`)
      .join('\n'),
  });

const contentTypesXml = (paths) => `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="xml" ContentType="application/octet-stream" />
${paths.map((p) => `  <Override PartName="/${p}" ContentType="application/octet-stream" />`).join('\n')}
</Types>
`;

/** Les trois XML d'un paquet, par nom de fichier. `available` : les langues, telles que `LANGUAGES` de web/src/labels. */
export function buildManifests(config, available, targetKey, managed) {
  checkConfig(config);
  // L'interface trie par nom de langue ; ici l'ordre ne dépend que des LCID.
  const languages = [...available].sort((a, b) => a.lcid - b.lcid);
  const target = config.targets[targetKey];
  assert(target, `Cible ${targetKey} inconnue : ${Object.keys(config.targets).join(', ')}.`);
  const behavior = target.rootComponentBehavior ? ' behavior="0"' : '';
  const webResources = webResourcesOf(config, target);
  const rootComponents = webResources.map(({ name }) => ({ type: 61, name }));
  // Le sitemap porte le nom de l'application, comme dans un export.
  if (target.appModule) rootComponents.push(...[62, 80].map((type) => ({ type, name: config.appModule.uniqueName })));
  return {
    '[Content_Types].xml': contentTypesXml(webResources.map(packagePath)),
    'solution.xml': fillTemplate('Solution.xml', {
      ORGANIZATION_VERSION: target.organizationVersion,
      PACKAGE_VERSION: target.packageVersion,
      GENERATED_BY: target.generatedBy,
      ...identityXml(languages),
      PUBLISHER,
      PUBLISHER_NAMES: localizedXml('LocalizedName', languages, () => PUBLISHER),
      VERSION: config.version,
      MANAGED: managed ? '1' : '0',
      CONFIGURATION_PAGE: escapeXml(config.page),
      ROOT_COMPONENTS: rootComponents
        .map(({ type, name }) => `      <RootComponent type="${type}" schemaName="${escapeXml(name)}"${behavior} />`)
        .join('\n'),
    }),
    'customizations.xml': fillTemplate('Customizations.xml', {
      // Le schéma de 8.2 ne connaît pas ces attributs et refuse l'import (0x8004801A) ; un export 9.x les porte.
      ROOT_ATTRIBUTES: target.customizationsOrganizationAttributes
        ? ` OrganizationVersion="${target.organizationVersion}" OrganizationSchemaType="Full"`
        : '',
      WEB_RESOURCES: webResources.map(webResourceXml).join('\n'),
      APP_MODULE: target.appModule ? appModuleXml(config, languages) : '',
      LANGUAGES: languages.map(({ lcid }) => `<Language>${lcid}</Language>`),
    }),
  };
}

export const zipName = (config, targetKey, managed) =>
  `${config.uniqueName}_${config.version.replaceAll('.', '_')}_crm${targetKey.replace('.', '')}${managed ? '_managed' : ''}.zip`;

function readTargets(args) {
  const targets = [];
  for (let i = 0; i < args.length; i += 2) {
    assert(args[i] === '--target' && args[i + 1], `Argument inconnu ou incomplet : ${args[i]}`);
    targets.push(args[i + 1]);
  }
  return targets;
}

async function main() {
  const config = JSON.parse(fs.readFileSync(fromRoot('solution', 'solution.config.json'), 'utf8'));
  const asked = readTargets(process.argv.slice(2));
  const languages = await loadLanguages();
  const contents = new Map(config.webResources.map(({ name, source }) => [name, fs.readFileSync(fromRoot(source))]));
  // Tout est préparé avant d'écrire : une cible fausse ne laisse pas une partie des zips.
  const packages = (asked.length ? asked : Object.keys(config.targets)).flatMap((target) =>
    [false, true].map((managed) => {
      const manifests = Object.entries(buildManifests(config, languages, target, managed));
      const entries = [
        ...manifests.map(([name, xml]) => ({ name, data: Buffer.from(xml, 'utf8') })),
        ...webResourcesOf(config, config.targets[target]).map((r) => ({ name: packagePath(r), data: contents.get(r.name) })),
      ];
      return { name: zipName(config, target, managed), data: createZip(entries) };
    }),
  );
  fs.mkdirSync(fromRoot('solution', 'bin'), { recursive: true });
  for (const { name, data } of packages) {
    fs.writeFileSync(fromRoot('solution', 'bin', name), data);
    console.log(`solution/bin/${name}  ${Math.round(data.length / 1024)} Ko`);
  }
}

// Importé par les tests : ne rien produire. Le chemin réel, car Windows ignore la casse de celui qu'on tape.
if (process.argv[1] && fs.realpathSync.native(process.argv[1]) === fs.realpathSync.native(SCRIPT)) {
  try {
    await main();
  } catch (error) {
    console.error(`Échec : ${error.message}`);
    process.exit(1);
  }
}
