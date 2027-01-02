import { AccessEngine } from '../src/core/access';
import { scopedTargets, SurveyScope } from '../src/core/graph';
import { writePowerBi, type ProjectFiles } from '../src/core/powerBi';
import { createSurvey } from '../src/core/survey';
import { loadAssignments, loadDirectory } from '../src/data/directory';
import { createDemoGateway } from '../src/gateway/demoHost';
import { LANGUAGES, setLanguage } from '../src/labels';
import { POWER_BI_STYLE } from '../src/ui/powerBiStyle';

/**
 * Un projet Power BI par langue, sur l'environnement fictif, pour `scripts/check-power-bi.mjs`. Avec des filtres et des privilèges
 * divers : sans eux, des parties du rapport manqueraient.
 */
export async function samplePowerBi(): Promise<{ lcid: number; files: ProjectFiles }[]> {
  const gateway = createDemoGateway();
  const directory = await loadDirectory(gateway);
  const survey = createSurvey("L'enquête", 'Démo', '');
  const ref = ({ id, name }: { id: string; name: string }) => ({ id, key: name, label: name });
  survey.filters.users = { mode: 'exclude', order: 'auto', refs: directory.users.slice(0, 2).map(ref) };
  survey.filters.businessUnits = { mode: 'include', order: 'auto', refs: directory.businessUnits.slice(0, 1).map(ref) };
  survey.filters.privileges.refs = directory.privileges.map(ref);
  const scope = new SurveyScope(directory, survey);
  const targets = scopedTargets(directory, scope);
  const assignments = await loadAssignments(gateway, directory, directory.users.map((u) => u.id), [...targets.entities, ...targets.privileges]);
  const engine = new AccessEngine(directory, assignments);
  return LANGUAGES.map(({ lcid }) => {
    setLanguage(lcid);
    return { lcid, files: writePowerBi({ name: survey.name, url: 'https://demo.crm.dynamics.com/', scope, targets, engine, style: POWER_BI_STYLE }) };
  });
}
