import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AccessEngine } from '../src/core/access';
import { scopedTargets, SurveyScope } from '../src/core/graph';
import { Depth, type Assignments, type Directory, type EntityInfo } from '../src/core/model';
import { LIMITS, supportsPowerBi, writePowerBi, type ProjectFiles } from '../src/core/powerBi';
import { graphSpec, SCOPES, scopeLabel } from '../src/core/powerBiGraph';
import { defaultChoices } from '../src/core/powerBiChoices';
import { createSurvey, type FilterMode, type Survey } from '../src/core/survey';
import { loadAssignments, loadDirectory } from '../src/data/directory';
import { createDemoGateway } from '../src/gateway/demoHost';
import { labels, setLanguage } from '../src/labels';
import { POWER_BI_STYLE } from '../src/ui/powerBiStyle';

let directory: Directory;
let assignments: Assignments;
let engine: AccessEngine;
beforeAll(async () => {
  const gateway = createDemoGateway();
  directory = await loadDirectory(gateway);
  assignments = await loadAssignments(gateway, directory, directory.users.map((u) => u.id), directory.entities);
  engine = new AccessEngine(directory, assignments);
});
afterEach(() => setLanguage(1036));

type Configure = (survey: Survey) => void;
function scopeOf(configure: Configure = () => undefined): SurveyScope {
  const survey = createSurvey('Test', 'Démo', '');
  configure(survey);
  return new SurveyScope(directory, survey);
}
function projectOf(configure?: Configure, rename: (e: EntityInfo) => EntityInfo = (e) => e): ProjectFiles {
  const scope = scopeOf(configure);
  const targets = scopedTargets(directory, scope);
  return writePowerBi({
    name: "L'enquête",
    url: 'https://demo.crm.dynamics.com/',
    scope,
    targets: { ...targets, entities: targets.entities.map(rename) },
    engine,
    style: POWER_BI_STYLE,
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
    const phrase = labels.powerBi.undetermined('§', '§').split('§')[0]!;
    const drawn = (files: ProjectFiles) => [...files].filter(([path, text]) => path.endsWith('visual.json') && text.includes(phrase));
    const announced = drawn(projectOf());
    // Sur les deux pages qui ont un graphe, et dans les explications.
    expect(announced.map(([path]) => /pages\/(\w+)\//.exec(path)![1]).sort()).toEqual(['access', 'detail', 'readme']);
    const name = directory.entities.find((e) => e.logicalName === 'quotedetail')!.displayName;
    for (const [path, text] of announced) expect(text, path).toContain(name);
    // Lire et écrire une ligne sont connus : rien à annoncer.
    expect(drawn(projectOf((survey) => (survey.options.verbs = ['Read', 'Write'])))).toEqual([]);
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

  it("un nom complété ne reprend jamais celui d'une autre entité : elles n'auraient qu'une colonne, sans leurs droits", () => {
    const renamed: Record<string, string> = {
      account: 'Dossier',
      contact: 'Dossier',
      opportunity: 'Dossier (account)',
      quote: 'dossier (account) (opportunity)',
    };
    const files = projectOf(undefined, (e) => ({ ...e, displayName: renamed[e.logicalName] ?? e.displayName }));
    const shown = new Map([...tableOf(files, labels.powerBi.targets).matchAll(/\{"(entity:\w+)", "(.*?)"/g)].map((row) => [row[1]!, row[2]!]));
    for (const entity of Object.keys(renamed)) expect(shown.has(`entity:${entity}`), entity).toBe(true);
    expect(new Set([...shown.values()].map((name) => name.toLowerCase())).size).toBe(shown.size);
    expect(shown.get('entity:contact')).toBe('Dossier (contact)');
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
    expect(report).toHaveLength(4 + 11 + 8 + 2 + 5);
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

  it('chaque liste a sa recherche, sauf celle qui impose une seule action', () => {
    const search = (files: ProjectFiles, pageName: string, name: string) =>
      visualOf(files, pageName, name).visual.objects.general[0].properties.selfFilterEnabled?.expr.Literal.Value;
    const files = projectOf();
    for (const name of ['units', 'people', 'teams', 'roles', 'targets', 'actions']) expect(search(files, 'access', name), name).toBe('true');
    for (const name of ['units', 'people', 'targets']) expect(search(files, 'matrix', `matrix-${name}`), name).toBe('true');
    expect(search(files, 'matrix', 'matrix-actions')).toBeUndefined();
  });

  it('les visuels tiennent dans la page sans se recouvrir, et un bouton ouvre une page qui existe', () => {
    const files = projectOf();
    const { pageOrder } = JSON.parse(files.get('Access.Report/definition/pages/pages.json')!) as { pageOrder: string[] };
    for (const name of pageOrder) {
      const { width, height } = page(files, name);
      const visuals = [...files].filter(([path]) => path.startsWith(`Access.Report/definition/pages/${name}/visuals/`)).map(([, text]) => JSON.parse(text));
      visuals.forEach(({ name: visual, position: a, visual: { visualContainerObjects } }, i) => {
        expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= width && a.y + a.height <= height, `${name}/${visual}`).toBe(true);
        for (const { name: other, position: b } of visuals.slice(i + 1)) {
          const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
          expect(apart, `${name} : ${visual} et ${other}`).toBe(true);
        }
        const target = visualContainerObjects?.visualLink?.[0].properties.navigationSection?.expr.Literal.Value;
        if (target) expect(pageOrder).toContain(target.slice(1, -1));
      });
      expect(new Set(visuals.map((v) => v.position.tabOrder)).size, name).toBe(visuals.length);
    }
  });

  it.each([1033, 1036])('%i : un graphe trop grand ne dessine aucun trait, et son titre le dit', (lcid) => {
    setLanguage(lcid);
    const files = projectOf();
    const { edges, opened, tooLarge } = labels.powerBi;
    const measure = (table: string, name: string) => tableOf(files, table).split(`measure '${name}' =`)[1]!.split(/^\tmeasure |^\tcolumn /m)[0]!;
    // Une seule des deux mesures remplie garderait le trait.
    for (const name of ['LinkRank', 'LinkRights']) expect(measure(edges, name), name).toContain('ISBLANK([TooLarge])');
    expect(measure(opened, 'TooLarge')).toContain(`_people > ${LIMITS.people} || _links > ${LIMITS.links}`);
    expect(measure(opened, 'TooLarge')).toContain(tooLarge('§', '§').split('§')[0]);
    expect(measure(opened, 'GraphTitle')).toContain('[TooLarge]');
    expect(measure(opened, 'DetailTitle')).toContain('[GraphTitle]');
    // La matrice montre tout le monde : son titre ne parle pas de la limite.
    expect(measure(opened, 'Summary')).not.toContain('[TooLarge]');
    const explanations = files.get('Access.Report/definition/pages/readme/visuals/explanations/visual.json')!;
    expect(explanations).toContain(LIMITS.links.toLocaleString(labels.locale));
  });

  it("d'une case de la matrice, la page d'extraction reçoit la personne et l'entité", () => {
    const files = projectOf();
    expect(JSON.parse(files.get('Access.Report/definition/pages/pages.json')!).pageOrder).toEqual(['access', 'matrix', 'readme', 'detail']);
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
    // La page d'extraction n'a pas d'onglet en lecture : on en sort, et on y revient depuis « À lire », par un bouton.
    const link = (pageName: string, name: string) => visualOf(files, pageName, name).visual.visualContainerObjects.visualLink[0].properties;
    expect(link('detail', 'back').navigationSection.expr.Literal.Value).toBe("'matrix'");
    expect(link('readme', 'readMeBack').type.expr.Literal.Value).toBe("'Back'");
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
    expect(fieldNames(context)).toEqual(['Lost', 'Environment', 'ReadOn']);
    expect(context.replace(/"(?:[^"]|"")*"/g, '')).not.toContain('"');
  });

  it('un texte avec apostrophe reste un seul littéral, et la description du graphe se relit', () => {
    const files = projectOf();
    const graph = JSON.parse(files.get('Access.Report/definition/pages/access/visuals/graph/visual.json')!);
    const literal: string = graph.visual.objects.vega[0].properties.jsonSpec.expr.Literal.Value;
    const inner = literal.slice(1, -1);
    expect(inner.replace(/''/g, '')).not.toContain("'");
    expect(JSON.parse(inner.replace(/''/g, "'")).data[0]).toEqual({ name: 'dataset' });
  });

  it('le thème est déclaré sous un seul nom : sinon Power BI garde le sien sans rien dire', () => {
    const files = projectOf();
    const report = JSON.parse(files.get('Access.Report/definition/report.json')!);
    const [{ items: [item] }] = report.resourcePackages;
    const theme = JSON.parse(files.get(`Access.Report/StaticResources/RegisteredResources/${item.path}`)!);
    expect([theme.name, item.name, report.themeCollection.customTheme.name]).toEqual(Array(3).fill(item.path));
  });

  it.each([1033, 1036])('%i : chaque visuel a son texte alternatif, que Power BI limite à 250 caractères', (lcid) => {
    setLanguage(lcid);
    // Assez d'entités et de privilèges indéterminés pour que l'avertissement soit là.
    const visuals = [...projectOf()].filter(([path]) => path.endsWith('/visual.json'));
    expect(visuals.some(([path]) => path.includes('undetermined'))).toBe(true);
    for (const [path, text] of visuals) {
      const value: string = JSON.parse(text).visual.visualContainerObjects.general[0].properties.altText.expr.Literal.Value;
      const read = value.slice(1, -1).replace(/''/g, "'");
      expect(read.trim(), path).not.toBe('');
      expect(read.length, path).toBeLessThanOrEqual(250);
    }
  });

  it("Fabric reconnaît le rapport et le modèle d'un export à l'autre, sans les confondre", () => {
    const survey = createSurvey('Test', 'Démo', '');
    const again = (s: Survey) => Object.assign(s, { id: survey.id });
    const fiches = (files: ProjectFiles) =>
      ['Report', 'SemanticModel'].map((type) => JSON.parse(files.get(`Access.${type}/.platform`)!) as { metadata: object; config: { logicalId: string } });
    const [report, model] = fiches(projectOf(again));
    expect(report!.metadata).toEqual({ type: 'Report', displayName: "L'enquête" });
    expect(model!.metadata).toEqual({ type: 'SemanticModel', displayName: "L'enquête" });
    for (const { config } of [report!, model!]) expect(config.logicalId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(report!.config.logicalId).not.toBe(model!.config.logicalId);
    expect(fiches(projectOf(again))).toEqual([report, model]);
    expect(fiches(projectOf())[0]!.config.logicalId).not.toBe(report!.config.logicalId);
  });

  it('la description du graphe ne cite que des données déclarées avant : Vega ne le signalerait que dans Power BI', () => {
    const graph = graphSpec(POWER_BI_STYLE) as {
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

describe("filtres de l'enquête dans les listes du rapport", () => {
  type Kind = 'businessUnits' | 'users' | 'teams';
  const refsOf = (kind: Kind, names: string[]) =>
    names.map((name) => ({ id: directory[kind].find((x) => x.name === name)!.id, key: name, label: name }));
  const filter = (kind: Kind, names: string[], mode: FilterMode = 'include'): Configure => (survey) => {
    survey.filters[kind] = { mode, order: 'auto', refs: refsOf(kind, names) };
  };
  const all = (...steps: Configure[]): Configure => (survey) => steps.forEach((step) => step(survey));
  /** Ce qu'une liste a de choisi, ou rien. */
  const chosenIn = (files: ProjectFiles, name: string, visual: string) => {
    const { general, data } = visualOf(files, name, visual).visual.objects;
    const condition = general[0].properties.filter?.filter.Where[0].Condition;
    if (!condition) return null;
    const among = condition.Not?.Expression ?? condition;
    // La liste et son filtre doivent dire la même chose, sinon le premier clic du lecteur inverserait son choix.
    expect(Boolean(data[0].properties.isInvertedSelectionMode)).toBe(Boolean(condition.Not));
    const names: string[] = among.In.Values.map(([value]: [{ Literal: { Value: string } }]) => value.Literal.Value.slice(1, -1).replace(/''/g, "'"));
    return { inverted: Boolean(condition.Not), names };
  };
  const shows = (choice: ReturnType<typeof chosenIn>, name: string) => !choice || choice.names.includes(name) !== choice.inverted;

  it('sans filtre, rien de choisi, et le rapport ne parle pas de filtres', () => {
    const files = projectOf();
    for (const visual of ['units', 'people', 'teams', 'matrix-units', 'matrix-people']) {
      expect(chosenIn(files, visual.startsWith('matrix') ? 'matrix' : 'access', visual), visual).toBeNull();
    }
    const missing = (part: ProjectFiles) => JSON.stringify(visualOf(part, 'readme', 'explanations')).includes(labels.powerBi.notes.filters);
    expect(missing(files)).toBe(false);
    expect(missing(projectOf(filter('teams', ['Direction'])))).toBe(true);
    expect(tableOf(files, labels.powerBi.reading)).toContain('Lost = null,');
  });

  const cases: [string, Configure][] = [
    ['une division et ses divisions enfants', filter('businessUnits', ['France'])],
    ['une division seule', all(filter('businessUnits', ['France']), (s) => (s.options.includeChildBusinessUnits = false))],
    ['une division exclue', filter('businessUnits', ['France'], 'exclude')],
    ['des personnes', filter('users', ['Marc Leroy', 'Lina Audit'])],
    ['des personnes exclues', filter('users', ['Marc Leroy', 'Lina Audit'], 'exclude')],
    ['une équipe', filter('teams', ['Projet Atlas'])],
    ['une équipe exclue', filter('teams', ['Projet Atlas'], 'exclude')],
    ['une équipe et une personne', all(filter('teams', ['Projet Atlas']), filter('users', ['Tom Wauters']))],
    ['une équipe sauf une personne', all(filter('teams', ['Projet Atlas']), filter('users', ['Marc Leroy'], 'exclude'))],
    ['une équipe dans une division', all(filter('teams', ['Projet Atlas']), filter('businessUnits', ['France']))],
    ['une équipe, équipes masquées', all(filter('teams', ['Projet Atlas']), (s) => (s.options.hideTeams = true))],
    ["les comptes désactivés et d'application", all(filter('users', ['Claire Dumas'], 'exclude'), (s) => Object.assign(s.options, { includeDisabledUsers: true, includeApplicationUsers: true }))],
  ];
  it.each(cases)("%s : les deux pages s'ouvrent sur les personnes que montre l'outil", (_, configure) => {
    const files = projectOf(configure);
    const scope = scopeOf(configure);
    const { options } = scope.survey;
    const unitOf = new Map(directory.businessUnits.map((u) => [u.id, u.name]));
    // Les noms inventés sont tous différents : seul le mode d'accès restreint les complète.
    const labelOf = (name: string) => (['Lina Audit', 'Yann Exploitation'].includes(name) ? `${name} ${labels.powerBi.unsure}` : name);
    const inReport = directory.users.filter((u) => (options.includeDisabledUsers || !u.disabled) && (options.includeApplicationUsers || !u.application));
    const expected = directory.users.filter((u) => scope.user(u, engine.teamsWithRoles(u.id))).map((u) => u.name);
    expect(expected.length).toBeGreaterThan(0);
    for (const [name, prefix] of [['access', ''], ['matrix', 'matrix-']] as const) {
      const units = chosenIn(files, name, `${prefix}units`);
      const people = chosenIn(files, name, `${prefix}people`);
      const shown = inReport.filter((u) => shows(units, unitOf.get(u.businessUnitId)!) && shows(people, labelOf(u.name))).map((u) => u.name);
      expect(shown, name).toEqual(expected);
    }
    const teams = chosenIn(files, 'access', 'teams');
    if (options.hideTeams) expect(teams).toBeNull();
    else for (const team of directory.teams) expect(shows(teams, team.name), team.name).toBe(scope.drawsTeam(team.id));
    // Les rôles attribués directement restent dessinés, comme dans l'outil.
    expect(shows(teams, labels.powerBi.direct)).toBe(true);
  });

  it('un homonyme est cherché sous son nom complété, comme `Unique` le fait à la lecture', () => {
    const twin = { ...directory.users.find((u) => u.name === 'Marc Leroy')!, id: 'aaaaaaaa-0000-0000-0000-000000000001', name: 'MARC LEROY ', login: '' };
    const twins: Directory = {
      ...directory,
      users: [...directory.users, twin],
      teams: [...directory.teams, { ...directory.teams[0]!, id: 'aaaaaaaa-0000-0000-0000-000000000002' }],
    };
    const survey = createSurvey('Test', 'Démo', '');
    survey.filters.users.refs = [...refsOf('users', ['Marc Leroy']), { id: twin.id, key: '', label: twin.name }];
    survey.filters.teams = { mode: 'exclude', order: 'auto', refs: refsOf('teams', [directory.teams[0]!.name]) };
    const choices = defaultChoices(new SurveyScope(twins, survey), new AccessEngine(twins, assignments));
    const marc = directory.users.find((u) => u.name === 'Marc Leroy')!;
    // Sans identifiant de connexion, seul le GUID départage, et l'autre nom n'est plus en double à cette étape.
    expect(choices.people!.items.map((i) => i.name)).toEqual([`Marc Leroy (${marc.login})`, 'MARC LEROY ']);
    const [first] = directory.teams;
    const unit = directory.businessUnits.find((u) => u.id === first!.businessUnitId)!.name;
    expect(choices.teams!.items.map((i) => i.name)).toEqual([`${first!.name} (${unit}) (${first!.id})`]);
  });

  it("un choix disparu ne montre pas tout le monde, et le rapport nomme ceux qu'il ne trouve plus", () => {
    const ghost = { id: 'aaaaaaaa-0000-0000-0000-000000000003', key: 'x', label: 'Division supprimée' };
    const files = projectOf((survey) => (survey.filters.businessUnits.refs = [ghost]));
    expect(chosenIn(files, 'access', 'units')).toEqual({ inverted: false, names: [ghost.label] });
    const reading = tableOf(files, labels.powerBi.reading);
    expect(reading).toContain(`{"${ghost.id}", "${ghost.label}"}`);
    expect(reading).toContain('JoinKind.LeftAnti');
  });

  const ghost = { id: 'aaaaaaaa-0000-0000-0000-000000000004', key: 'x', label: 'Élément disparu' };
  const plusGhost = (dimension: 'users' | 'teams' | 'businessUnits'): Configure => (survey) => survey.filters[dimension].refs.push(ghost);
  const mixed: [string, Configure, visual: string, found: string, lost: string][] = [
    ['une division', all(filter('businessUnits', ['France']), plusGhost('businessUnits')), 'units', 'France', ghost.label],
    ['une personne', all(filter('users', ['Marc Leroy']), plusGhost('users')), 'people', 'Marc Leroy', ghost.label],
    ['une personne désactivée', filter('users', ['Marc Leroy', 'Ancien Salarié']), 'people', 'Marc Leroy', 'Ancien Salarié'],
    ['une équipe', all(filter('teams', ['Projet Atlas']), plusGhost('teams')), 'people', 'Marc Leroy', ghost.label],
    ['une équipe, sans dessiner les équipes', all(filter('teams', ['Projet Atlas']), plusGhost('teams'), (s) => (s.options.hideTeams = true)), 'people', 'Marc Leroy', ghost.label],
    ["une personne, à côté d'une équipe", all(filter('teams', ['Projet Atlas']), plusGhost('users')), 'people', 'Marc Leroy', ghost.label],
  ];
  it.each(mixed)('un choix absent reste nommé à côté de ceux que la liste trouve : %s', (_, configure, visual, found, lost) => {
    const files = projectOf(configure);
    for (const [name, prefix] of [['access', ''], ['matrix', 'matrix-']] as const) {
      const choice = chosenIn(files, name, prefix + visual)!;
      expect(choice.inverted, name).toBe(false);
      expect(choice.names, name).toEqual(expect.arrayContaining([found, lost]));
    }
    expect(tableOf(files, labels.powerBi.reading)).toContain(`", "${lost}"}`);
  });

  it("un ancien compte désactivé ne fait pas choisir son homonyme actif, que l'enquête n'a pas retenu", () => {
    const old = { ...directory.users.find((u) => u.name === 'Ancien Salarié')!, name: 'marc leroy', login: 'ancien@demo.example' };
    const twins: Directory = { ...directory, users: directory.users.map((u) => (u.id === old.id ? old : u)) };
    const survey = createSurvey('Test', 'Démo', '');
    survey.filters.users.refs = [...refsOf('users', ['Lina Audit']), { id: old.id, key: old.login, label: old.name }];
    const { people } = defaultChoices(new SurveyScope(twins, survey), new AccessEngine(twins, assignments));
    const names = people!.items.map((item) => item.name);
    expect(names.some((name) => name.startsWith('Lina Audit'))).toBe(true);
    expect(names).toContain('marc leroy (ancien@demo.example)');
    expect(names).not.toContain('marc leroy');
  });

  it("une équipe trouvée n'est pas annoncée comme perdue, ni une personne écartée qui n'existe plus", () => {
    const found = projectOf(all(filter('teams', ['Projet Atlas']), plusGhost('teams')));
    expect(chosenIn(found, 'access', 'people')!.names.filter((name) => name.startsWith('Projet Atlas'))).toEqual([]);
    const excluded = projectOf(all(filter('users', ['Marc Leroy'], 'exclude'), plusGhost('users')));
    expect(chosenIn(excluded, 'access', 'people')).toEqual({ inverted: true, names: ['Marc Leroy'] });
  });
});
