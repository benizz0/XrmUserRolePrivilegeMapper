// Soumet un projet Power BI d'exemple au validateur de Microsoft, dans chaque langue. Données fictives.
//
//   npm --prefix web run check:powerbi
//
// À part des tests : il lui faut le réseau, car le validateur lit les schémas publiés par Microsoft. Un schéma introuvable est
// un échec, sinon le contrôle passerait sans avoir rien contrôlé.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const VALIDATOR = path.join(WEB, 'node_modules', '@microsoft', 'powerbi-report-authoring-cli', 'dist', 'cli.js');

/** Avertissements voulus. « Retour » vise la matrice : l'action que le validateur attend ramènerait à la dernière page vue. */
const EXPECTED = ['PBIR_DRILLTHROUGH_BACK_BUTTON_MISSING'];

/** Installés dans web/, donc introuvables par un import écrit ici. */
const require = createRequire(path.join(WEB, 'package.json'));
const { runnerImport } = await import(pathToFileURL(require.resolve('vite')));
// L'environnement fictif lit le FetchXML comme un navigateur.
globalThis.DOMParser = new (require('jsdom').JSDOM)().window.DOMParser;
const { module } = await runnerImport(path.join(WEB, 'tests', 'powerBiSample.ts'), { root: WEB, configFile: false, logLevel: 'error' });

/** Le validateur sort en erreur quand il en trouve : sa réponse est alors quand même sur la sortie standard. */
const validate = (report) =>
  new Promise((resolve, reject) => {
    execFile(process.execPath, [VALIDATOR, 'validate', report, '--format', 'json'], { maxBuffer: 2 ** 26 }, (error, stdout, stderr) => {
      try {
        const { data } = JSON.parse(stdout);
        resolve(data.diagnostics);
      } catch {
        reject(new Error(`Réponse illisible du validateur : ${stderr || stdout || error}`));
      }
    });
  });

async function check({ lcid, files }, folder) {
  for (const [name, text] of files) {
    const file = path.join(folder, String(lcid), name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const diagnostics = await validate(path.join(folder, String(lcid), 'Access.Report'));
  const problems = Object.entries(diagnostics).filter(([code]) => !EXPECTED.includes(code));
  for (const [code, { severity, items }] of problems) {
    for (const { message } of items) console.error(`${lcid} ${severity} ${code} : ${message}`);
  }
  console.log(`${lcid} : ${files.size} fichiers, ${problems.length ? 'à corriger' : 'conformes'}.`);
  return problems.length === 0;
}

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'power-bi-'));
try {
  const passed = await Promise.all((await module.samplePowerBi()).map((project) => check(project, folder)));
  if (passed.includes(false)) process.exitCode = 1;
} finally {
  fs.rmSync(folder, { recursive: true, force: true });
}
