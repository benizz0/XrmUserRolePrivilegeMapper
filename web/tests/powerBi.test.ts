import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { scopedTargets, SurveyScope } from '../src/core/graph';
import { Depth, type Directory, type EntityInfo } from '../src/core/model';
import { supportsPowerBi, writePowerBi, type ProjectFiles } from '../src/core/powerBi';
import { graphSpec, SCOPES, scopeLabel } from '../src/core/powerBiGraph';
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
const fixedRows = (m: string) => [...m.matchAll(/^\s*\{(".*?|\d.*?)\},?$/gm)].map((row) => row[1]!);
/** Lignes d'une table fixe. */
const rowsOf = (files: ProjectFiles, expression: string) => fixedRows(expressions(files).split(`expression ${expression} =`)[1]!.split('\n\n')[0]!);
const tableOf = (files: ProjectFiles, name: string) => tables(files).find((text) => text.startsWith(`table '${name}'`))!;
const page = (files: ProjectFiles, name: string) => JSON.parse(files.get(`Access.Report/definition/pages/${name}/page.json`)!);
const visualOf = (files: ProjectFiles, name: string, visual: string) =>
  JSON.parse(files.get(`Access.Report/definition/pages/${name}/visuals/${visual}/visual.json`)!);
/** Champs que cite le rapport : colonnes et mesures, dans les visuels, les titres, les couleurs et les filtres. */
function fieldsIn(part: unknown): [table: string, property: string][] {
  if (typeof part !== 'object' || part === null) return [];
  const { Expression, Property } = part as { Expression?: { SourceRef?: { Entity?: string } }; Property?: string };
  const own: [string, string][] = Expression?.SourceRef?.Entity && Property ? [[Expression.SourceRef.Entity, Property]] : [];
  return [...own, ...Object.values(part).flatMap(fieldsIn)];
}
const idOf = (entity: string, verb: string) =>
  directory.entities.find((e) => e.logicalName === entity)!.privileges.find((p) => p.verb === verb)!.id;

const fieldNames = (dax: string) => [...dax.matchAll(/\[(\w+)\]/g)].map((m) => m[1]!);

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
    expect(depths[0]).toBe('1, 1');
    expect(depths[4]).toBe('5, 4');
    expect(depths[14]).toBe('15, 8');
  });

  it("« équipe seulement » : le niveau Utilisateur d'un rôle reçu d'une équipe, jamais un accès d'organisation", () => {
    const scopes = rowsOf(projectOf(), 'Scopes').map((row) => row.split(', '));
    expect(scopes).toHaveLength(16);
    const teamOnly = scopes.filter((row) => row[4] === `"${labels.powerBi.teamOnly}"`);
    // Niveau, table d'organisation, rôle reçu d'une équipe.
    expect(teamOnly.map((row) => row.slice(0, 3).map(Number))).toEqual([[Depth.Basic, 0, 1]]);
    for (const [depth, owned, , rank, label] of scopes) {
      const scope = SCOPES[Number(rank) - 1]!;
      expect(label).toBe(`"${scopeLabel(scope)}"`);
      expect(scope.depth).toBe(owned === '1' ? scope.depth : Number(depth));
    }
  });

  it("l'attribution distingue un rôle reçu d'une équipe et le même rôle reçu directement", () => {
    const files = projectOf();
    expect(expressions(files)).toContain('"TeamOnly", each if [isinherited] = 1 then 0 else 1');
    const held = expressions(files).split('expression Held =')[1]!.split('\nexpression ')[0]!;
    expect(held).toContain('"GrantId", each [RoleId], type text');
    expect(held).toContain('"GrantId", each [RoleId] & (if [TeamOnly] = 1 then ":team" else "")');
  });

  it("chaque action étudiée est connue ou indéterminée ; une action qui n'existe pas ne compte pas comme un refus", () => {
    const files = projectOf((survey) => (survey.options.verbs = ['Create', 'Read', 'Assign']));
    const examined = fixedRows(tableOf(files, labels.powerBi.examined));
    const of = (entity: string) => examined.filter((row) => row.startsWith(`"entity:${entity}"`)).map((row) => row.split(', ').slice(1));
    const [create, read, assign] = [labels.actions.Create, labels.actions.Read, labels.actions.Assign].map((action) => `"${action}"`);
    expect(of('quotedetail')).toContainEqual([create, '1']);
    expect(of('quotedetail')).toContainEqual([read, '0']);
    expect(of('account')).toEqual([[create, '0'], [read, '0'], [assign, '0']]);
    // Une table d'organisation n'a pas de propriétaire : « Attribuer » n'y existe pas.
    const product = directory.entities.find((e) => e.logicalName === 'product')!;
    expect(of('product').some(([action]) => action === assign)).toBe(product.privileges.some((p) => p.verb === 'Assign'));
  });

  it('deux entités de même nom restent deux : Power BI les confondrait, même avec une casse différente', () => {
    const files = projectOf(undefined, (e) =>
      e.logicalName === 'account' ? { ...e, displayName: 'Dossier' } : e.logicalName === 'contact' ? { ...e, displayName: 'dossier ' } : e,
    );
    const targets = tableOf(files, labels.powerBi.targets);
    expect(targets).toContain('"Dossier (account)"');
    expect(targets).toContain('"dossier  (contact)"');
    expect(tableOf(projectOf(), labels.powerBi.targets)).not.toContain('(account)');
  });

  it("les noms lus à l'actualisation passent tous par le complément des homonymes", () => {
    const files = projectOf();
    const all = [expressions(files), ...tables(files)].join('\n');
    // Divisions, utilisateurs, équipes et rôles.
    expect([...all.matchAll(/\bUnique\(/g)]).toHaveLength(4);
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
    expect(new Set([...model.keys(), ...shared].map((n) => n.toLowerCase())).size).toBe(10 + shared.length);
    // Une mesure se cite sans sa table : son nom est unique dans tout le modèle, et différent des colonnes de sa table.
    const measures = tables(files).flatMap((text) => [...text.matchAll(/^\tmeasure '(.+?)'/gm)].map((m) => m[1]!.toLowerCase()));
    expect(new Set(measures).size).toBe(measures.length);
    const report = [...files].filter(([path]) => /\/(?:visual|page)\.json$/.test(path));
    expect(report).toHaveLength(3 + 8 + 6 + 3);
    for (const [path, text] of report) {
      for (const [table, property] of fieldsIn(JSON.parse(text))) expect(model.get(table)?.has(property), `${path} : ${table}.${property}`).toBe(true);
    }
    // Chaque colonne et chaque mesure citée par une mesure existe aussi.
    const known = new Set([...model].flatMap(([table, names]) => [...names].map((name) => `'${table}'[${name}]`)));
    for (const text of tables(files)) {
      const dax = text.split(/^\t(?:column|partition) /m)[0]!;
      for (const [cited] of dax.matchAll(/'[^'\n]+'\[[^\]]+\]/g)) expect(known.has(cited), cited).toBe(true);
    }
  });

  it("deux champs d'un visuel ne portent jamais le même nom : Power BI refuserait la requête, et lui seul le dirait", () => {
    const namesIn = (part: unknown): string[] => {
      if (typeof part !== 'object' || part === null) return [];
      const { nativeQueryRef } = part as { nativeQueryRef?: string };
      return [...(nativeQueryRef ? [nativeQueryRef] : []), ...Object.values(part).flatMap(namesIn)];
    };
    for (const [path, text] of projectOf()) {
      if (!path.endsWith('visual.json')) continue;
      const names = namesIn(JSON.parse(text));
      expect(new Set(names).size, path).toBe(names.length);
    }
  });

  it("la matrice s'ouvre sur une seule action, « Lire », ou la première étudiée", () => {
    const chosen = (files: ProjectFiles) => {
      const { selection, general } = visualOf(files, 'matrix', 'matrix-actions').visual.objects;
      expect(selection[0].properties.strictSingleSelect.expr.Literal.Value).toBe('true');
      return general[0].properties.filter.filter.Where[0].Condition.In.Values[0][0].Literal.Value;
    };
    expect(chosen(projectOf())).toBe(`'${labels.actions.Read}'`);
    expect(chosen(projectOf((survey) => (survey.options.verbs = ['Write', 'Delete'])))).toBe(`'${labels.actions.Write}'`);
  });

  it("d'une case de la matrice, la page d'extraction reçoit la personne et l'entité", () => {
    const files = projectOf();
    expect(JSON.parse(files.get('Access.Report/definition/pages/pages.json')!).pageOrder).toEqual(['access', 'matrix', 'detail']);
    const detail = page(files, 'detail');
    const { kinds, powerBi: words } = labels;
    expect(detail.visibility).toBe('HiddenInViewMode');
    expect(fieldsIn(detail.filterConfig)).toEqual([[kinds.user, words.name], [words.targets, words.name]]);
    // Un paramètre sans son filtre : Power BI ouvrirait la page sans rien filtrer.
    const filters = detail.filterConfig.filters.map((f: { name: string }) => f.name);
    expect(detail.pageBinding.parameters.map((p: { boundFilter: string }) => p.boundFilter)).toEqual(filters);
    const { queryState } = visualOf(files, 'matrix', 'matrix').visual.query;
    expect(fieldsIn(queryState)).toEqual([[kinds.user, words.unit], [kinds.user, words.name], [words.targets, words.name], [words.opened, words.widest]]);
    expect(page(files, 'access').pageBinding).toBeUndefined();
  });

  it.each([1033, 1036])('%i : les phrases calculées gardent leurs guillemets et leurs valeurs', (lcid) => {
    setLanguage(lcid);
    const files = projectOf();
    const summary = tableOf(files, labels.powerBi.opened).split("measure 'Summary' =")[1]!.split('isHidden')[0]!;
    expect(summary).toContain(' & _people');
    expect(summary).not.toContain('\0');
    // Hors des textes, il ne reste ni guillemet seul ni mot d'une phrase.
    expect(summary.replace(/"(?:[^"]|"")*"/g, '')).not.toContain('"');
    const context = tableOf(files, labels.powerBi.reading).split("measure 'Context' =")[1]!.split('isHidden')[0]!;
    expect(fieldNames(context)).toEqual(['Environment', 'ReadOn']);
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
