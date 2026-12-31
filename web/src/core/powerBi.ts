import { labels } from '../labels';
import { depthFromMask, modeLimit } from './access';
import type { SurveyScope, Targets } from './graph';
import { checkedAction } from './lineTables';
import { AccessMode, type Action, type Role, type Securable, type User } from './model';
import { graphSpec, type PowerBiStyle } from './powerBiGraph';

/**
 * PROTOTYPE. Projet Power BI (PBIP) d'une enquête : modèle en TMDL, rapport en PBIR, requêtes vers Dataverse en ligne.
 *
 * Power BI relit les affectations à chaque actualisation, sans le moteur de `access.ts`. Pour ne pas en écrire un second,
 * tout ce qui est une règle est calculé ici et part en table fixe : privilèges contrôlés pour chaque action, lecture du
 * masque de portée, modes d'accès restreints. Les requêtes ne font que joindre. Hiérarchie, chemins sans effet et propriété
 * matricielle n'y sont donc pas, et le rapport le dit.
 *
 * Les filtres de l'enquête sur les personnes, les équipes et les divisions ne sont pas repris : le rapport a ses segments.
 */
export interface PowerBiProject {
  name: string;
  /** Adresse de l'environnement. */
  url: string;
  scope: SurveyScope;
  targets: Targets;
  /** Un rôle par racine suffit : les copies partagent ses privilèges. */
  roles: readonly Role[];
  style: PowerBiStyle;
}

/** Chemin dans le projet, avec `/`, vers contenu. À écrire en UTF-8 sans BOM : Power BI refuse l'autre. */
export type ProjectFiles = Map<string, string>;

/** Seul Dataverse en ligne a le point d'accès SQL que lit le connecteur. */
export function supportsPowerBi(url: string): boolean {
  try {
    return /\.dynamics\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** À la place d'une équipe, pour un rôle attribué directement. Pas une chaîne vide : DAX la confond avec « rien ». */
const DIRECT = '-';

const oneLine = (text: string): string => text.replace(/\p{Cc}+/gu, ' ');
/** `#(` ouvre une séquence d'échappement en M. */
const mText = (text: string): string => `"${oneLine(text).replace(/#\(/g, '#(#)(').replace(/"/g, '""')}"`;
const mValue = (value: string | number | boolean): string => (typeof value === 'string' ? mText(value) : String(value));
const mList = (values: readonly string[]): string => `{${values.map(mText).join(', ')}}`;
const mTable = (columns: string, rows: readonly (string | number | boolean)[][]): string =>
  [`#table(type table [${columns}], {`, rows.map((r) => `    {${r.map(mValue).join(', ')}}`).join(',\n'), '})'].join('\n');
/** Nom de colonne en M : `[#"Nom"]`. */
const mField = (name: string): string => `#${mText(name)}`;

const tmdlName = (name: string): string => `'${oneLine(name).replace(/'/g, "''")}'`;
const daxColumn = (table: string, column: string): string => `${tmdlName(table)}[${column.replace(/\]/g, ']]')}]`;
const indent = (text: string, tabs: number): string =>
  text.split('\n').map((line) => (line ? '\t'.repeat(tabs) + line : line)).join('\n');

interface Column {
  name: string;
  type: 'string' | 'int64';
  hidden?: boolean;
  sortBy?: string;
}

interface Measure {
  name: string;
  dax: string;
}

interface Table {
  name: string;
  columns: Column[];
  measures?: Measure[];
  hidden?: boolean;
  m: string;
}

/**
 * Une requête par table lue. Le pare-feu de Power Query refuse qu'une requête lise la source et en cite une autre : celles-ci
 * ne font que lire, les suivantes ne font que joindre.
 */
const RAW: Record<string, [table: string, ids: string[], others: string[]]> = {
  RawUsers: ['systemuser', ['systemuserid', 'businessunitid', 'applicationid'], ['fullname', 'domainname', 'isdisabled', 'accessmode']],
  RawUnits: ['businessunit', ['businessunitid'], ['name']],
  RawTeams: ['team', ['teamid'], ['name']],
  RawRoles: ['role', ['roleid', 'parentrootroleid'], ['name']],
  RawUserRoles: ['systemuserroles', ['systemuserid', 'roleid'], []],
  RawTeamRoles: ['teamroles', ['teamid', 'roleid'], []],
  RawMemberships: ['teammembership', ['systemuserid', 'teamid'], []],
  RawRolePrivileges: ['roleprivileges', ['roleid', 'privilegeid'], ['privilegedepthmask']],
};

const id = (name: string): Column => ({ name, type: 'string', hidden: true });
const text = (name: string): Column => ({ name, type: 'string' });
const rank = (name: string): Column => ({ name, type: 'int64', hidden: true });

/** Requêtes partagées par les tables, non chargées dans le modèle. */
function sharedQueries({ url, scope, targets, roles }: PowerBiProject): [string, string][] {
  const { options } = scope.survey;
  const words = labels.powerBi;
  const keptRoles = [...new Set(roles.map((r) => r.rootId))].filter((rootId) => scope.role(rootId));
  const allRoles = keptRoles.length === new Set(roles.map((r) => r.rootId)).size;
  return [
    ['Environment', `${mText(new URL(url).host)} meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]`],
    [
      'Read',
      [
        // Le connecteur rend les GUID dans une casse non documentée : une jointure en M la compterait.
        '(table as text, ids as list, others as list) as table =>',
        'let',
        '    Source = CommonDataService.Database(Environment, [CreateNavigationProperties=false]),',
        '    Rows = Table.SelectColumns(Source{[Schema="dbo", Item=table]}[Data], ids & others),',
        '    Lower = (value) => if value = null then null else Text.Lower(Text.From(value))',
        'in',
        // Sans `Table.Buffer`, Power Query traduit les jointures en SQL. Le SQL de Dataverse ne distingue pas `roleid` de
        // `RoleId`, et refuse alors la requête.
        '    Table.Buffer(Table.TransformColumns(Rows, List.Transform(ids, each {_, Lower, type nullable text})))',
      ].join('\n'),
    ],
    ...Object.entries(RAW)
      .filter(([name]) => !options.hideTeams || (name !== 'RawTeamRoles' && name !== 'RawMemberships'))
      .map(([name, [table, ids, others]]): [string, string] => [name, `Read(${mText(table)}, ${mList(ids)}, ${mList(others)})`]),
    ['CheckedRights', mTable('PrivilegeId = text, TargetId = text, Action = text, ActionOrder = Int64.Type', checkedRights(targets, options.verbs))],
    // `depthFromMask` lit le masque ici, une fois pour toutes ses valeurs.
    [
      'DepthMasks',
      mTable(
        'Mask = Int64.Type, Depth = Int64.Type, Scope = text',
        Array.from({ length: 15 }, (_, i) => [i + 1, depthFromMask(i + 1), labels.depths[depthFromMask(i + 1)]]),
      ),
    ],
    ['LimitedModes', `{${limitedModes().join(', ')}}`],
    [
      'RoleCopies',
      [
        'let',
        '    Rooted = Table.AddColumn(RawRoles, "RoleId", each if [parentrootroleid] = null then [roleid] else [parentrootroleid], type text)',
        'in',
        allRoles ? '    Rooted' : `    Table.SelectRows(Rooted, each List.Contains(${mList(keptRoles)}, [RoleId]))`,
      ].join('\n'),
    ],
    [
      'People',
      [
        'let',
        `    Active = Table.SelectRows(RawUsers, each ${options.includeDisabledUsers ? 'true' : '[isdisabled] <> true'} and ${
          options.includeApplicationUsers ? 'true' : '[applicationid] = null'
        }),`,
        '    Units = Table.RenameColumns(RawUnits, {{"businessunitid", "UnitId"}, {"name", "UnitName"}}),',
        '    Joined = Table.Join(Active, "businessunitid", Units, "UnitId", JoinKind.LeftOuter),',
        '    Named = Table.AddColumn(Joined, "Name", each List.First(List.Select({[fullname], [domainname], [systemuserid]}, each _ <> null and _ <> "")), type text),',
        `    Marked = Table.AddColumn(Named, "Limited", each if List.Contains(LimitedModes, [accessmode]) then ${mText(words.limited)} else null, type text)`,
        'in',
        '    Marked',
      ].join('\n'),
    ],
    [
      'Opened',
      [
        'let',
        '    Checked = Table.Join(RawRolePrivileges, "privilegeid", CheckedRights, "PrivilegeId", JoinKind.Inner),',
        '    Copies = Table.RenameColumns(Table.SelectColumns(RoleCopies, {"roleid", "RoleId"}), {{"roleid", "CopyId"}}),',
        '    Rooted = Table.Join(Checked, "roleid", Copies, "CopyId", JoinKind.Inner),',
        '    Measured = Table.Join(Rooted, "privilegedepthmask", Table.SelectColumns(DepthMasks, {"Mask", "Depth"}), "Mask", JoinKind.Inner),',
        '    Widest = Table.Group(Measured, {"RoleId", "TargetId", "Action", "ActionOrder"}, {{"Depth", each List.Max([Depth]), Int64.Type}})',
        'in',
        '    Table.Buffer(Widest)',
      ].join('\n'),
    ],
    [
      'Held',
      [
        // Seulement les rôles qui ouvrent un droit étudié : les autres n'expliquent rien, l'outil les retire aussi.
        'let',
        '    Useful = Table.RenameColumns(Table.Distinct(Table.SelectColumns(Opened, {"RoleId"})), {{"RoleId", "UsefulId"}}),',
        '    Copies = Table.RenameColumns(Table.SelectColumns(Table.Join(RoleCopies, "RoleId", Useful, "UsefulId", JoinKind.Inner), {"roleid", "RoleId"}), {{"roleid", "CopyId"}}),',
        '    Direct = Table.AddColumn(Table.Join(RawUserRoles, "roleid", Copies, "CopyId", JoinKind.Inner), "TeamId", each ' +
          `${mText(DIRECT)}, type text),`,
        ...(options.hideTeams
          ? ['    All = Table.SelectColumns(Direct, {"systemuserid", "TeamId", "RoleId"}),']
          : [
              '    TeamRoles = Table.RenameColumns(Table.SelectColumns(Table.Join(RawTeamRoles, "roleid", Copies, "CopyId", JoinKind.Inner), {"teamid", "RoleId"}), {{"teamid", "TeamId"}}),',
              '    Inherited = Table.Join(RawMemberships, "teamid", TeamRoles, "TeamId", JoinKind.Inner),',
              '    All = Table.SelectColumns(Direct, {"systemuserid", "TeamId", "RoleId"}) & Table.SelectColumns(Inherited, {"systemuserid", "TeamId", "RoleId"}),',
            ]),
        '    Kept = Table.Join(Table.RenameColumns(All, {{"systemuserid", "PersonId"}}), "PersonId", Table.SelectColumns(People, {"systemuserid"}), "systemuserid", JoinKind.Inner)',
        'in',
        '    Table.Buffer(Table.Distinct(Table.SelectColumns(Kept, {"PersonId", "TeamId", "RoleId"})))',
      ].join('\n'),
    ],
  ];
}

/** Une ligne par action étudiée et par privilège que Dataverse contrôle pour elle. */
function checkedRights({ entities, privileges }: Targets, verbs: readonly Action[]): (string | number)[][] {
  const rows = (target: Securable, key: string, actions: readonly Action[]) =>
    actions.flatMap((action, order) => {
      const checked = checkedAction(target, action);
      return target.privileges
        .filter((p) => p.verb === checked)
        .map((p): (string | number)[] => [p.id, key, labels.actions[action], order]);
    });
  return [
    ...entities.flatMap((e) => rows(e, `entity:${e.logicalName}`, verbs)),
    ...privileges.flatMap((p) => rows(p, `privilege:${p.id}`, ['Hold'])),
  ];
}

/** Ce que `checkedRights` laisse de côté. Sans cette phrase, un trait absent passerait pour un refus. */
function undeterminedNote({ entities }: Targets, verbs: readonly Action[]): string[] {
  const lines = entities.filter((e) => e.main);
  const actions = verbs.filter((action) => lines.some((e) => checkedAction(e, action) === null));
  if (actions.length === 0) return [];
  return [labels.powerBi.undetermined(actions.map((a) => labels.actions[a]).join(', '), lines.map((e) => e.displayName).join(', '))];
}

const limitedModes = (): number[] =>
  Object.values(AccessMode).filter((accessMode) => modeLimit({ accessMode } as User) !== 'none');

type Names = ReturnType<typeof names>;

function names() {
  const { kinds, powerBi: words } = labels;
  return {
    people: kinds.user,
    teams: kinds.team,
    roles: kinds.role,
    targets: words.targets,
    held: words.held,
    opened: words.opened,
    edges: words.edges,
    name: words.name,
    unit: words.unit,
    action: words.action,
    scope: words.scope,
    widest: words.widest,
    rights: words.rights,
  };
}

function modelTables({ targets }: PowerBiProject, n: Names): Table[] {
  const words = labels.powerBi;
  const rename = (from: string, to: string) => `{${mText(from)}, ${mText(to)}}`;
  const targetRows = [
    ...targets.entities.map((e) => ({ key: `entity:${e.logicalName}`, kind: labels.kind.entity, name: e.main ? labels.export.withRightsFrom(e.displayName, e.main.displayName) : e.displayName })),
    ...targets.privileges.map((p) => ({ key: `privilege:${p.id}`, kind: labels.kind.privilege, name: p.label })),
  ].map(({ key, kind, name }, order) => [key, name, kind, order]);
  return [
    {
      name: n.people,
      columns: [id('PersonId'), text(n.name), text(words.login), text(n.unit), text(words.mode)],
      m: [
        `Table.RenameColumns(Table.SelectColumns(People, {"systemuserid", "Name", "domainname", "UnitName", "Limited"}), {${[
          rename('systemuserid', 'PersonId'),
          rename('Name', n.name),
          rename('domainname', words.login),
          rename('UnitName', n.unit),
          rename('Limited', words.mode),
        ].join(', ')}})`,
      ].join('\n'),
    },
    {
      name: n.teams,
      columns: [id('TeamId'), text(n.name)],
      m: [
        'let',
        `    Teams = Table.RenameColumns(RawTeams, {{"teamid", "TeamId"}, ${rename('name', n.name)}}),`,
        `    Direct = #table(type table [TeamId = text, ${mField(n.name)} = text], {{${mText(DIRECT)}, ${mText(words.direct)}}})`,
        'in',
        '    Direct & Teams',
      ].join('\n'),
    },
    {
      name: n.roles,
      columns: [id('RoleId'), text(n.name)],
      m: [
        'let',
        // Le nom de la racine, ou celui d'une copie si la racine est illisible.
        '    Ordered = Table.Sort(Table.AddColumn(RoleCopies, "IsCopy", each if [roleid] = [RoleId] then 0 else 1, Int64.Type), {{"RoleId", Order.Ascending}, {"IsCopy", Order.Ascending}}),',
        `    Named = Table.Group(Ordered, {"RoleId"}, {{${mText(n.name)}, each Table.Sort(_, {{"IsCopy", Order.Ascending}}){0}[name], type text}})`,
        'in',
        '    Named',
      ].join('\n'),
    },
    {
      name: n.targets,
      // Pas de tri par `Order` : deux entités peuvent porter le même nom, et Power BI refuserait de charger.
      columns: [id('TargetId'), text(n.name), text(words.kind), rank('Order')],
      m: mTable(`TargetId = text, ${mField(n.name)} = text, ${mField(words.kind)} = text, Order = Int64.Type`, targetRows),
    },
    { name: n.held, hidden: true, columns: [id('PersonId'), id('TeamId'), id('RoleId')], m: 'Held' },
    {
      name: n.opened,
      columns: [id('RoleId'), id('TargetId'), { ...text(n.action), sortBy: 'ActionOrder' }, rank('ActionOrder'), rank('Depth'), { ...text(n.scope), sortBy: 'Depth' }],
      m: [
        'let',
        `    Labels = Table.RenameColumns(Table.SelectRows(DepthMasks, each [Mask] = [Depth]), {{"Depth", "LabelDepth"}, ${rename('Scope', n.scope)}}),`,
        '    Joined = Table.Join(Opened, "Depth", Table.RemoveColumns(Labels, {"Mask"}), "LabelDepth", JoinKind.Inner)',
        'in',
        `    Table.RenameColumns(Table.RemoveColumns(Joined, {"LabelDepth"}), {${rename('Action', n.action)}})`,
      ].join('\n'),
    },
    edgesTable(n),
  ];
}

/**
 * Traits du graphe. La table n'est liée à aucune autre : un segment filtre les chemins, et la mesure retrouve ceux qui
 * passent par chaque trait. Un trait sans chemin rend une mesure vide, donc n'est pas dessiné.
 */
function edgesTable(n: Names): Table {
  const words = labels.powerBi;
  const at = (column: string) => `SELECTEDVALUE(${daxColumn(n.edges, column)})`;
  const same = (table: string, column: string, value: string) =>
    `KEEPFILTERS(FILTER(ALL(${daxColumn(table, column)}), ISBLANK(${value}) || ${daxColumn(table, column)} = ${value}))`;
  const paths = [
    `VAR _person = ${at('PersonId')}`,
    `VAR _team = ${at('TeamId')}`,
    `VAR _role = ${at('RoleId')}`,
    `VAR _target = ${at('TargetId')}`,
    'VAR _held =',
    '\tCALCULATETABLE(',
    `\t\tVALUES(${daxColumn(n.held, 'RoleId')}),`,
    `\t\t${same(n.held, 'PersonId', '_person')},`,
    `\t\t${same(n.held, 'TeamId', '_team')},`,
    `\t\t${same(n.held, 'RoleId', '_role')}`,
    '\t)',
  ];
  const filters = [`TREATAS(_held, ${daxColumn(n.opened, 'RoleId')})`, same(n.opened, 'TargetId', '_target')];
  const node = (name: string, key: string, label: string) => `${name}Key = ${key}, ${name}Name = ${label}`;
  const edge = (source: string, target: string, kind: number, ids: string) =>
    `[${source}, ${target}, Kind = ${kind}, ${ids}]`;
  return {
    name: n.edges,
    hidden: true,
    columns: [
      ...['SourceKey', 'SourceName', 'TargetKey', 'TargetName', 'PersonId', 'TeamId', 'RoleId', 'TargetId'].map(id),
      rank('Kind'),
      rank('TargetOrder'),
    ],
    measures: [
      { name: n.widest, dax: [...paths, 'RETURN', `\tCALCULATE(MAX(${daxColumn(n.opened, 'Depth')}), ${filters.join(', ')})`].join('\n') },
      {
        name: n.rights,
        dax: [
          ...paths,
          'RETURN',
          '\tIF(',
          '\t\tNOT ISBLANK(_target) && NOT ISEMPTY(_held),',
          '\t\tCONCATENATEX(',
          `\t\t\tCALCULATETABLE(SUMMARIZE(${tmdlName(n.opened)}, ${[n.action, 'ActionOrder', n.scope].map((c) => daxColumn(n.opened, c)).join(', ')}), ${filters.join(', ')}),`,
          `\t\t\t${daxColumn(n.opened, n.action)} & " (" & ${daxColumn(n.opened, n.scope)} & ")",`,
          '\t\t\t", ",',
          `\t\t\t${daxColumn(n.opened, 'ActionOrder')}`,
          '\t\t)',
          '\t)',
        ].join('\n'),
      },
    ],
    m: [
      'let',
      `    Name = (table as table, key as text) as record => Record.FromList(Table.Column(table, ${mText(n.name)}), Table.Column(table, key)),`,
      `    PersonNames = Record.FromList(List.Transform(Table.ToRecords(People), each [Name] & (if [Limited] = null then "" else ${mText(` ${words.unsure}`)})), Table.Column(People, "systemuserid")),`,
      `    TeamNames = Name(${mField(n.teams)}, "TeamId"),`,
      `    RoleNames = Name(${mField(n.roles)}, "RoleId"),`,
      `    TargetNames = Name(${mField(n.targets)}, "TargetId"),`,
      `    Orders = Record.FromList(Table.Column(${mField(n.targets)}, "Order"), Table.Column(${mField(n.targets)}, "TargetId")),`,
      '    Label = (names as record, key as text) as text => Record.FieldOrDefault(names, key, key),',
      `    Direct = Table.SelectRows(Held, each [TeamId] = ${mText(DIRECT)}),`,
      `    Inherited = Table.SelectRows(Held, each [TeamId] <> ${mText(DIRECT)}),`,
      '    Used = Table.RenameColumns(Table.Distinct(Table.SelectColumns(Held, {"RoleId"})), {{"RoleId", "UsedId"}}),',
      '    Openings = Table.Distinct(Table.SelectColumns(Table.Join(Opened, "RoleId", Used, "UsedId", JoinKind.Inner), {"RoleId", "TargetId"})),',
      '    Rows =',
      `        List.Transform(Table.ToRecords(Direct), each ${edge(node('Source', '"user:" & [PersonId]', 'Label(PersonNames, [PersonId])'), node('Target', '"role:" & [RoleId]', 'Label(RoleNames, [RoleId])'), 0, 'PersonId = _[PersonId], TeamId = _[TeamId], RoleId = _[RoleId], TargetId = null, TargetOrder = 0')})`,
      `        & List.Transform(Table.ToRecords(Table.Distinct(Table.SelectColumns(Inherited, {"PersonId", "TeamId"}))), each ${edge(node('Source', '"user:" & [PersonId]', 'Label(PersonNames, [PersonId])'), node('Target', '"team:" & [TeamId]', 'Label(TeamNames, [TeamId])'), 1, 'PersonId = _[PersonId], TeamId = _[TeamId], RoleId = null, TargetId = null, TargetOrder = 0')})`,
      `        & List.Transform(Table.ToRecords(Table.Distinct(Table.SelectColumns(Inherited, {"TeamId", "RoleId"}))), each ${edge(node('Source', '"team:" & [TeamId]', 'Label(TeamNames, [TeamId])'), node('Target', '"role:" & [RoleId]', 'Label(RoleNames, [RoleId])'), 2, 'PersonId = null, TeamId = _[TeamId], RoleId = _[RoleId], TargetId = null, TargetOrder = 0')})`,
      `        & List.Transform(Table.ToRecords(Openings), each ${edge(node('Source', '"role:" & [RoleId]', 'Label(RoleNames, [RoleId])'), node('Target', '[TargetId]', 'Label(TargetNames, [TargetId])'), 3, 'PersonId = null, TeamId = null, RoleId = _[RoleId], TargetId = _[TargetId], TargetOrder = Record.FieldOrDefault(Orders, _[TargetId], 0)')})`,
      'in',
      '    Table.FromRecords(Rows, type table [SourceKey = text, SourceName = text, TargetKey = text, TargetName = text, Kind = Int64.Type, PersonId = nullable text, TeamId = nullable text, RoleId = nullable text, TargetId = nullable text, TargetOrder = Int64.Type])',
    ].join('\n'),
  };
}

const writeTable = ({ name, columns, measures = [], hidden, m }: Table): string =>
  [
    `table ${tmdlName(name)}`,
    ...(hidden ? ['\tisHidden'] : []),
    '',
    ...measures.flatMap((measure) => [`\tmeasure ${tmdlName(measure.name)} =`, indent(measure.dax, 3), '']),
    ...columns.flatMap((c) => [
      `\tcolumn ${tmdlName(c.name)}`,
      `\t\tdataType: ${c.type}`,
      ...(c.hidden ? ['\t\tisHidden'] : []),
      '\t\tsummarizeBy: none',
      `\t\tsourceColumn: ${oneLine(c.name)}`,
      ...(c.sortBy ? [`\t\tsortByColumn: ${tmdlName(c.sortBy)}`] : []),
      '',
    ]),
    `\tpartition ${tmdlName(name)} = m`,
    '\t\tmode: import',
    '\t\tsource =',
    indent(m, 4),
    '',
  ].join('\n');

function relationships(n: Names): string {
  const link = (from: string, to: string, column: string) =>
    [`relationship ${tmdlName(`${from} ${to}`)}`, `\tfromColumn: ${tmdlName(from)}.${column}`, `\ttoColumn: ${tmdlName(to)}.${column}`, ''].join('\n');
  return [
    link(n.held, n.people, 'PersonId'),
    link(n.held, n.teams, 'TeamId'),
    link(n.held, n.roles, 'RoleId'),
    link(n.opened, n.roles, 'RoleId'),
    link(n.opened, n.targets, 'TargetId'),
  ].join('\n');
}

const SCHEMAS = 'https://developer.microsoft.com/json-schemas/fabric';
const DEFINITION = `${SCHEMAS}/item/report/definition`;
/** Visuel public : Power BI le prend lui-même dans AppSource, le projet n'en contient pas de copie. */
const DENEB = 'deneb7E15AEF80B9E4D4F8E12924291ECE89A';
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const literal = (value: string): object => ({ expr: { Literal: { Value: value } } });
const literalText = (value: string): object => literal(`'${value.replace(/'/g, "''")}'`);
const source = (table: string): object => ({ Expression: { SourceRef: { Entity: table } } });
const field = (kind: 'Column' | 'Measure', table: string, property: string, displayName = property) => ({
  field: { [kind]: { ...source(table), Property: property } },
  queryRef: `${table}.${property}`,
  nativeQueryRef: displayName,
  displayName,
});

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const PAGE = { width: 1600, height: 900 };
const PANEL = 240;
const MARGIN = 16;

function pageVisuals(project: PowerBiProject, n: Names): Record<string, object> {
  const words = labels.powerBi;
  const visual = (name: string, order: number, box: Box, content: object) => ({
    $schema: `${DEFINITION}/visualContainer/2.0.0/schema.json`,
    name,
    position: { ...box, z: order, tabOrder: order },
    visual: content,
  });
  const titled = (title: string) => ({ title: [{ properties: { show: literal('true'), text: literalText(title) } }] });
  const slicers: [string, string, string, string][] = [
    ['units', n.people, n.unit, n.unit],
    ['people', n.people, n.name, n.people],
    ['teams', n.teams, n.name, n.teams],
    ['roles', n.roles, n.name, n.roles],
    ['targets', n.targets, n.name, n.targets],
    ['actions', n.opened, n.action, n.action],
  ];
  const run = (value: string, textStyle: object) => ({ textRuns: [{ value: oneLine(value), textStyle }] });
  const notes = [...words.notes, ...undeterminedNote(project.targets, project.scope.survey.options.verbs)];
  const left = { x: MARGIN, width: PANEL };
  return {
    notes: visual('notes', 0, { ...left, y: MARGIN, height: 396 }, {
      visualType: 'textbox',
      objects: {
        general: [{ properties: { paragraphs: [run(project.name, { fontWeight: 'bold', fontSize: '14pt' }), ...notes.map((note) => run(note, { fontSize: '9pt' }))] } }],
      },
    }),
    ...Object.fromEntries(
      slicers.map(([name, table, column, title], i) => [
        name,
        visual(name, i + 1, { ...left, y: 420 + i * 78, height: 70 }, {
          visualType: 'slicer',
          query: { queryState: { Values: { projections: [{ ...field('Column', table, column), active: true }] } } },
          objects: {
            data: [{ properties: { mode: literalText('Dropdown') } }],
            header: [{ properties: { show: literal('false') } }],
          },
          visualContainerObjects: titled(title),
        }),
      ]),
    ),
    graph: visual('graph', 10, { x: PANEL + 2 * MARGIN, y: MARGIN, width: PAGE.width - PANEL - 3 * MARGIN, height: PAGE.height - 2 * MARGIN }, {
      visualType: DENEB,
      query: {
        queryState: {
          dataset: {
            projections: [
              // Noms fixes : la description du graphe les cite, quelle que soit la langue.
              ...['SourceKey', 'SourceName', 'TargetKey', 'TargetName', 'Kind', 'TargetOrder'].map((c) => field('Column', n.edges, c)),
              field('Measure', n.edges, n.widest, 'Depth'),
              field('Measure', n.edges, n.rights, 'Rights'),
            ],
          },
        },
      },
      objects: {
        vega: [
          {
            properties: {
              provider: literalText('vega'),
              jsonSpec: literalText(JSON.stringify(graphSpec(project.style), null, 2)),
              jsonConfig: literalText('{}'),
              renderMode: literalText('svg'),
              enableTooltips: literal('true'),
              enableSelection: literal('false'),
              enableHighlight: literal('false'),
              isNewDialogOpen: literal('false'),
            },
          },
        ],
        // Sans cela, Deneb s'arrête à 10 000 traits.
        dataLimit: [{ properties: { override: literal('true') } }],
      },
    }),
  };
}

export function writePowerBi(project: PowerBiProject): ProjectFiles {
  const n = names();
  const tables = modelTables(project, n);
  const shared = sharedQueries(project);
  const report = 'Access.Report';
  const model = 'Access.SemanticModel';
  const page = `${report}/definition/pages/access`;
  const files: ProjectFiles = new Map([
    ['Access.pbip', json({ $schema: `${SCHEMAS}/pbip/pbipProperties/1.0.0/schema.json`, version: '1.0', artifacts: [{ report: { path: report } }], settings: { enableAutoRecovery: true } })],
    [`${model}/definition.pbism`, json({ $schema: `${SCHEMAS}/item/semanticModel/definitionProperties/1.0.0/schema.json`, version: '4.2', settings: {} })],
    [`${model}/definition/database.tmdl`, 'database\n\tcompatibilityLevel: 1600\n'],
    [
      `${model}/definition/model.tmdl`,
      [
        'model Model',
        `\tculture: ${labels.locale}`,
        '\tdefaultPowerBIDataSourceVersion: powerBI_V3',
        '',
        ...tables.map((t) => `ref table ${tmdlName(t.name)}`),
        '',
      ].join('\n'),
    ],
    [`${model}/definition/expressions.tmdl`, shared.map(([name, m]) => (m.includes('\n') ? `expression ${name} =\n${indent(m, 2)}\n` : `expression ${name} = ${m}\n`)).join('\n')],
    [`${model}/definition/relationships.tmdl`, relationships(n)],
    ...tables.map((t, i): [string, string] => [`${model}/definition/tables/${i + 1}.tmdl`, writeTable(t)]),
    [`${report}/definition.pbir`, json({ $schema: `${SCHEMAS}/item/report/definitionProperties/2.0.0/schema.json`, version: '4.0', datasetReference: { byPath: { path: `../${model}` } } })],
    [`${report}/definition/version.json`, json({ $schema: `${DEFINITION}/versionMetadata/1.0.0/schema.json`, version: '2.0.0' })],
    [`${report}/definition/report.json`, json({ $schema: `${DEFINITION}/report/3.0.0/schema.json`, themeCollection: {}, publicCustomVisuals: [DENEB] })],
    [`${report}/definition/pages/pages.json`, json({ $schema: `${DEFINITION}/pagesMetadata/1.0.0/schema.json`, pageOrder: ['access'], activePageName: 'access' })],
    [`${page}/page.json`, json({ $schema: `${DEFINITION}/page/2.0.0/schema.json`, name: 'access', displayName: labels.powerBi.page, displayOption: 'FitToPage', ...PAGE })],
  ]);
  for (const [name, visual] of Object.entries(pageVisuals(project, n))) files.set(`${page}/visuals/${name}/visual.json`, json(visual));
  return files;
}
