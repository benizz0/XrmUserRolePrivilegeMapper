// Produit les solutions Dynamics, non managée et managée, dans solution/bin.
//
//   node scripts/build.mjs                              toutes les cibles
//   node scripts/build.mjs --target 8.2 --target 9.1    seulement celles-ci
//
// L'interface doit déjà être compilée : scripts/Build-Solution.ps1 s'en charge.
// Principe repris de https://github.com/benizz0/XSLT-Patch-Dynamics-365 : ce qui change d'une cible à l'autre est dans
// solution/solution.config.json, le reste dans solution/templates.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip } from './lib/zip.mjs';

const SCRIPT = fileURLToPath(import.meta.url);
const fromRoot = (...segments) => path.join(path.dirname(SCRIPT), '..', ...segments);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const escapeXml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function fillTemplate(name, tokens) {
  return fs.readFileSync(fromRoot('solution', 'templates', name), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => {
    assert(Object.hasOwn(tokens, key), `${name} : jeton {{${key}}} inconnu.`);
    return tokens[key];
  });
}

/** 8.2 refuse tout autre caractère à l'import (0x8004F117), tiret compris. 9.x est plus souple : 8.2 fixe la règle. */
const WEB_RESOURCE_NAME = /^\w[\w.]*(\/[\w.]+)*$/;
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const GENERATED_BY = ['OnPremise', 'CrmLive'];
const HTML = 1;

function checkConfig(config) {
  assert(/^\d+(\.\d+){3}$/.test(config.version), `Version à quatre nombres attendue : ${config.version}`);
  for (const [key, target] of Object.entries(config.targets)) {
    assert(GENERATED_BY.includes(target.generatedBy), `Cible ${key} : generatedBy vaut ${GENERATED_BY.join(' ou ')}.`);
    // Un serveur on-premises refuse un paquet marqué « CrmLive » (0x8004806B). 9.2 n'existe qu'en ligne.
    assert(
      Number.parseFloat(target.packageVersion) >= 9.2 || target.generatedBy === 'OnPremise',
      `Cible ${key} : on-premises, generatedBy doit valoir OnPremise.`,
    );
  }
  for (const { id, name } of config.webResources) {
    assert(GUID.test(id), `Ressource web ${name} : GUID en minuscules attendu.`);
    assert(WEB_RESOURCE_NAME.test(name), `Ressource web ${name} : nom refusé par Dynamics 8.2.`);
    assert(name.startsWith(`${config.customizationPrefix}_`), `Ressource web ${name} : préfixe de l'éditeur absent.`);
  }
  assert(
    config.webResources.some(({ name, type }) => name === config.page && type === HTML),
    `Page ${config.page} : ressource web HTML absente de la solution.`,
  );
}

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

const contentTypesXml = (paths) => `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="xml" ContentType="application/octet-stream" />
${paths.map((p) => `  <Override PartName="/${p}" ContentType="application/octet-stream" />`).join('\n')}
</Types>
`;

/** Les trois XML d'un paquet, par nom de fichier. */
export function buildManifests(config, targetKey, managed) {
  checkConfig(config);
  const target = config.targets[targetKey];
  assert(target, `Cible ${targetKey} inconnue : ${Object.keys(config.targets).join(', ')}.`);
  const behavior = target.rootComponentBehavior ? ' behavior="0"' : '';
  return {
    '[Content_Types].xml': contentTypesXml(config.webResources.map(packagePath)),
    'solution.xml': fillTemplate('Solution.xml', {
      ORGANIZATION_VERSION: target.organizationVersion,
      PACKAGE_VERSION: target.packageVersion,
      GENERATED_BY: target.generatedBy,
      VERSION: config.version,
      MANAGED: managed ? '1' : '0',
      CONFIGURATION_PAGE: escapeXml(config.page),
      ROOT_COMPONENTS: config.webResources
        .map(({ name }) => `      <RootComponent type="61" schemaName="${escapeXml(name)}"${behavior} />`)
        .join('\n'),
    }),
    'customizations.xml': fillTemplate('Customizations.xml', {
      // Le schéma de 8.2 ne connaît pas ces attributs et refuse l'import (0x8004801A) ; un export 9.x les porte.
      ROOT_ATTRIBUTES: target.customizationsOrganizationAttributes
        ? ` OrganizationVersion="${target.organizationVersion}" OrganizationSchemaType="Full"`
        : '',
      WEB_RESOURCES: config.webResources.map(webResourceXml).join('\n'),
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

function main() {
  const config = JSON.parse(fs.readFileSync(fromRoot('solution', 'solution.config.json'), 'utf8'));
  const asked = readTargets(process.argv.slice(2));
  const resources = config.webResources.map((resource) => ({
    name: packagePath(resource),
    data: fs.readFileSync(fromRoot(resource.source)),
  }));
  // Tout est préparé avant d'écrire : une cible fausse ne laisse pas une partie des zips.
  const packages = (asked.length ? asked : Object.keys(config.targets)).flatMap((target) =>
    [false, true].map((managed) => {
      const manifests = Object.entries(buildManifests(config, target, managed));
      const entries = [...manifests.map(([name, xml]) => ({ name, data: Buffer.from(xml, 'utf8') })), ...resources];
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
    main();
  } catch (error) {
    console.error(`Échec : ${error.message}`);
    process.exit(1);
  }
}
