import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { scopedTargets, SurveyScope } from '../src/core/graph';
import type { Directory, EntityInfo } from '../src/core/model';
import { supportsPowerBi, writePowerBi, type ProjectFiles } from '../src/core/powerBi';
import { graphSpec } from '../src/core/powerBiGraph';
import { createSurvey, type Survey } from '../src/core/survey';
import { loadDirectory } from '../src/data/directory';
import { createDemoGateway } from '../src/gateway/demoHost';
import { labels, setLanguage } from '../src/labels';
import { DEPTH_COLORS, DEPTH_WIDTHS, KIND_COLORS } from '../src/ui/labels';

let directory: Directory;
beforeAll(async () => {
  directory = await loadDirectory(createDemoGateway());
});
afterEach(() => setLanguage(1036));

function projectOf(configure: (survey: Survey) => void = () => undefined, rename: (e: EntityInfo) => EntityInfo = (e) => e): ProjectFiles {
  const survey = createSurvey('Test', 'Démo', '');
  configure(survey);
  const scope = new SurveyScope(directory, survey);
  const targets = scopedTargets(directory, scope);
  return writePowerBi({
    name: "L'enquête",
    url: 'https://demo.crm.dynamics.com/',
    scope,
    targets: { ...targets, entities: targets.entities.map(rename) },
    roles: directory.roles,
    style: { kindColors: KIND_COLORS, depthColors: DEPTH_COLORS, depthWidths: DEPTH_WIDTHS },
  });
}

const expressions = (files: ProjectFiles) => files.get('Access.SemanticModel/definition/expressions.tmdl')!;
const tables = (files: ProjectFiles) => [...files].filter(([path]) => path.includes('/tables/')).map(([, text]) => text);
/** Lignes d'une table fixe. */
const rowsOf = (files: ProjectFiles, expression: string) =>
  [...(expressions(files).split(`expression ${expression} =`)[1]!.split('\n\n')[0]!.matchAll(/\{(".*?|\d.*?)\}/g))].map((m) => m[1]!);
const idOf = (entity: string, verb: string) =>
  directory.entities.find((e) => e.logicalName === entity)!.privileges.find((p) => p.verb === verb)!.id;

describe('projet Power BI', () => {
  it('seulement pour Dataverse en ligne', () => {
    expect(supportsPowerBi('https://demo.crm12.dynamics.com/')).toBe(true);
    expect(supportsPowerBi('https://crm.demo.example/org')).toBe(false);
    expect(supportsPowerBi('https://dynamics.com.demo.example/')).toBe(false);
    expect(supportsPowerBi('')).toBe(false);
  });

  it("l'adresse n'a ni protocole ni barre finale : le connecteur les refuse", () => {
    expect(expressions(projectOf())).toContain('expression Environment = "demo.crm.dynamics.com" meta');
  });

  it("les droits viennent du moteur : une ligne de devis contrôle « Ajouter à » du devis pour supprimer", () => {
    const rights = rowsOf(projectOf(), 'CheckedRights').filter((r) => r.includes('"entity:quotedetail"'));
    const remove = rights.filter((r) => r.includes(`"${labels.actions.Delete}"`));
    expect(remove).toHaveLength(1);
    expect(remove[0]).toContain(idOf('quote', 'AppendTo'));
    // Créer demande plusieurs droits à la fois : rien n'est affirmé, comme dans le graphe.
    expect(rights.some((r) => r.includes(`"${labels.actions.Create}"`))).toBe(false);
  });

  it("un droit indéterminé est annoncé : son absence du graphe passerait pour un refus", () => {
    const notes = (files: ProjectFiles) => files.get('Access.Report/definition/pages/access/visuals/notes/visual.json')!;
    const announced = notes(projectOf());
    expect(announced).toContain(labels.powerBi.undetermined('§', '§').split('§')[0]);
    expect(announced).toContain(directory.entities.find((e) => e.logicalName === 'quotedetail')!.displayName);
    // Lire et écrire une ligne sont connus : rien à annoncer.
    const known = notes(projectOf((survey) => (survey.options.verbs = ['Read', 'Write'])));
    expect(known).not.toContain(labels.powerBi.undetermined('§', '§').split('§')[0]);
  });

  it('un masque de portée garde sa valeur la plus large', () => {
    const depths = rowsOf(projectOf(), 'DepthMasks');
    expect(depths).toHaveLength(15);
    expect(depths[0]).toMatch(/^1, 1,/);
    expect(depths[4]).toMatch(/^5, 4,/);
    expect(depths[14]).toMatch(/^15, 8,/);
  });

  it("reprend les filtres d'entités et de rôles, et l'option qui masque les équipes", () => {
    const role = directory.roles[0]!;
    const files = projectOf((s) => {
      s.filters.entities.refs = [{ id: 'account', key: 'account', label: 'Compte' }];
      s.filters.roles.refs = [{ id: role.rootId, key: role.name, label: role.name }];
      s.options.hideTeams = true;
    });
    expect(rowsOf(files, 'CheckedRights').every((r) => r.includes('"entity:account"'))).toBe(true);
    expect(expressions(files)).toContain(`List.Contains({"${role.rootId}"}, [RoleId])`);
    expect(expressions(files)).not.toContain('teammembership');
    expect(expressions(projectOf())).toContain('teammembership');
  });

  it("aucune requête ne lit la source en citant une autre : le pare-feu de Power Query la bloquerait", () => {
    const files = projectOf();
    const queries = new Map(
      expressions(files)
        .split(/^expression /m)
        .slice(1)
        .map((text) => [/^\w+/.exec(text)![0], text.slice(text.indexOf('=') + 1)]),
    );
    const readers = [...queries].filter(([name, m]) => name !== 'Read' && /\bRead\(/.test(m));
    expect(readers).toHaveLength(8);
    for (const [name, m] of readers) {
      const cited = [...queries.keys()].filter((other) => other !== name && other !== 'Read' && new RegExp(`\\b${other}\\b`).test(m));
      expect(cited, name).toEqual([]);
    }
    for (const table of tables(files)) expect(table).not.toMatch(/\bRead\(/);
  });

  it("un nom venu de Dataverse ne sort pas de son texte", () => {
    const files = projectOf(undefined, (e) => (e.logicalName === 'account' ? { ...e, displayName: 'A"B #(tab)\n}) C' } : e));
    expect(tables(files).join('\n')).toContain('"A""B #(#)(tab) }) C"');
  });

  it.each([1033, 1036])('%i : aucun nom en double, et chaque champ du rapport existe', (lcid) => {
    setLanguage(lcid);
    const files = projectOf();
    const model = new Map(
      tables(files).map((text) => [
        /^table '(.+)'/.exec(text)![1]!,
        new Set([...text.matchAll(/^\t(?:column|measure) '(.+?)'/gm)].map((m) => m[1]!)),
      ]),
    );
    const shared = [...expressions(files).matchAll(/^expression (\w+)/gm)].map((m) => m[1]!);
    expect(new Set([...model.keys(), ...shared].map((n) => n.toLowerCase())).size).toBe(7 + shared.length);
    const visuals = [...files].filter(([path]) => path.endsWith('visual.json')).map(([, text]) => text).join('\n');
    const fields = [...visuals.matchAll(/"Entity": "(.+?)"[\s\S]*?"Property": "(.+?)"/g)];
    expect(fields).toHaveLength(14);
    for (const [, table, property] of fields) expect(model.get(table!)?.has(property!), `${table}.${property}`).toBe(true);
  });

  it('un texte avec apostrophe reste un seul littéral, et la description du graphe se relit', () => {
    const files = projectOf();
    const graph = JSON.parse(files.get('Access.Report/definition/pages/access/visuals/graph/visual.json')!);
    const literal: string = graph.visual.objects.vega[0].properties.jsonSpec.expr.Literal.Value;
    const inner = literal.slice(1, -1);
    expect(inner.replace(/''/g, '')).not.toContain("'");
    expect(JSON.parse(inner.replace(/''/g, "'")).data[0]).toEqual({ name: 'dataset' });
  });

  it('la description du graphe ne cite que des données déclarées avant : Vega ne le signalerait que dans Power BI', () => {
    const graph = graphSpec({ kindColors: KIND_COLORS, depthColors: DEPTH_COLORS, depthWidths: DEPTH_WIDTHS }) as {
      data: { name: string }[];
      marks: object[];
    };
    const cited = (part: object) => [...JSON.stringify(part).matchAll(/indata\('(\w+)', '(\w+)'/g)].map((m) => [m[1]!, m[2]!]);
    const declared = new Set<string>();
    for (const data of graph.data) {
      for (const [name] of cited(data)) expect(declared.has(name!), `${data.name} cite ${name}`).toBe(true);
      declared.add(data.name);
    }
    const inMarks = cited(graph.marks);
    expect(inMarks.length).toBeGreaterThan(0);
    for (const [name, field] of inMarks) {
      expect(declared.has(name!), name).toBe(true);
      expect(['SourceKey', 'TargetKey']).toContain(field);
    }
  });
});
