import { labels } from '../labels';
import { depthFromMask, modeLimit, scopesOf, type AccessEngine } from './access';
import type { SurveyScope, Targets } from './graph';
import { checkedAction } from './lineTables';
import { AccessMode, Depth, MEMBER_INHERITS, type Action, type Securable, type User } from './model';
import { defaultChoices, DIRECT, type Choice, type ChoiceKind } from './powerBiChoices';
import { graphSpec, SCOPES, scopeLabel } from './powerBiGraph';
import { reportTheme, THEME, type PowerBiStyle } from './powerBiTheme';

/**
 * Projet Power BI (PBIP) d'une enquête : modèle en TMDL, rapport en PBIR, requêtes vers Dataverse en ligne.
 *
 * Power BI relit les affectations à chaque actualisation, sans le moteur de `access.ts`. Pour ne pas en écrire un second,
 * tout ce qui est une règle est calculé ici et part en table fixe : privilèges contrôlés pour chaque action, lecture du
 * masque de portée, portée d'un rôle reçu d'une équipe, modes d'accès restreints. Les requêtes ne font que joindre.
 * Hiérarchie, chemins sans effet et propriété matricielle n'y sont donc pas, et le rapport le dit.
 *
 * Entités, privilèges, rôles et actions : le projet n'a que ceux de l'enquête. Personnes, équipes et divisions y sont toutes, et
 * les listes du rapport s'ouvrent sur les filtres de l'enquête : voir `powerBiChoices.ts`.
 */
export interface PowerBiProject {
  name: string;
  /** Adresse de l'environnement. */
  url: string;
  scope: SurveyScope;
  targets: Targets;
  engine: AccessEngine;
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

/**
 * Au-delà, le graphe attend un choix plus étroit : 200 personnes font déjà neuf écrans. Choix de lisibilité, pas une règle de
 * droits ; la matrice, elle, montre tout le monde.
 */
export const LIMITS = { people: 200, links: 5000 };
/** Suffixe d'une attribution qui ne donne le niveau Utilisateur que pour les enregistrements de l'équipe. */
const TEAM_ONLY = ':team';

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
const daxText = (text: string): string => `"${oneLine(text).replace(/"/g, '""')}"`;
/** Phrase d'un fichier de langue, avec des expressions DAX à la place de ses valeurs. */
const daxPhrase = (phrase: (...values: string[]) => string, ...values: string[]): string =>
  phrase(...values.map((_, i) => `\0${i}\0`))
    .split('\0')
    .map((part, i) => (i % 2 ? values[Number(part)]! : daxText(part)))
    .filter((part) => part !== '""')
    .join(' & ');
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
  hidden?: boolean;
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
  RawUnits: ['businessunit', ['businessunitid', 'parentbusinessunitid'], ['name']],
  RawTeams: ['team', ['teamid', 'businessunitid'], ['name']],
  RawRoles: ['role', ['roleid', 'parentrootroleid', 'businessunitid'], ['name', 'isinherited']],
  RawUserRoles: ['systemuserroles', ['systemuserid', 'roleid'], []],
  RawTeamRoles: ['teamroles', ['teamid', 'roleid'], []],
  RawMemberships: ['teammembership', ['systemuserid', 'teamid'], []],
  RawRolePrivileges: ['roleprivileges', ['roleid', 'privilegeid'], ['privilegedepthmask']],
};

const id = (name: string): Column => ({ name, type: 'string', hidden: true });
const text = (name: string): Column => ({ name, type: 'string' });
const rank = (name: string): Column => ({ name, type: 'int64', hidden: true });

/** Un rôle « privilèges d'équipe seulement » n'ouvre pas la même portée selon qu'il est reçu d'une équipe ou directement. */
const GRANT_ID = `[RoleId] & (if [TeamOnly] = 1 then ${mText(TEAM_ONLY)} else "")`;

/** Requêtes partagées par les tables, non chargées dans le modèle. */
function sharedQueries({ url, scope, targets, engine }: PowerBiProject): [string, string][] {
  const { options } = scope.survey;
  const words = labels.powerBi;
  const { roles } = engine.directory;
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
    [
      'CheckedRights',
      mTable('PrivilegeId = text, TargetId = text, Action = text, ActionOrder = Int64.Type, OrganizationOwned = Int64.Type', checkedRights(targets, options.verbs)),
    ],
    // `depthFromMask` lit le masque ici, une fois pour toutes ses valeurs.
    ['DepthMasks', mTable('Mask = Int64.Type, Depth = Int64.Type', Array.from({ length: 15 }, (_, i) => [i + 1, depthFromMask(i + 1)]))],
    ['Scopes', mTable('ScopeDepth = Int64.Type, ScopeOwned = Int64.Type, TeamOnly = Int64.Type, Rank = Int64.Type, Scope = text', scopeRows())],
    ['LimitedModes', `{${limitedModes().join(', ')}}`],
    [
      // Power BI regroupe par nom, sans tenir compte de la casse : deux homonymes n'en feraient qu'un, avec les droits des deux.
      // Tant qu'un nom revient, le complément suivant s'y ajoute.
      'Unique',
      [
        '(rows as table, name as text, hints as list) as table =>',
        'let',
        '    Key = (value) => Text.Lower(Text.Trim(value)),',
        '    Step = (named as table, hint as text) as table =>',
        '        let',
        '            Counts = Table.Group(Table.FromColumns({List.Transform(named[Shown], Key)}, {"Key"}), {"Key"}, {{"Count", Table.RowCount, Int64.Type}}),',
        '            Repeated = List.Buffer(Table.SelectRows(Counts, each [Count] > 1)[Key]),',
        '            Complete = (shown, more) => if more = null or more = "" or not List.Contains(Repeated, Key(shown)) then shown else shown & " (" & more & ")",',
        '            Completed = Table.AddColumn(named, "Next", (row) => Complete(row[Shown], Record.Field(row, hint)), type text)',
        '        in',
        '            Table.RenameColumns(Table.RemoveColumns(Completed, {"Shown"}), {{"Next", "Shown"}})',
        'in',
        '    List.Accumulate(hints, Table.DuplicateColumn(rows, name, "Shown"), Step)',
      ].join('\n'),
    ],
    [
      'Units',
      [
        'let',
        '    Parents = Table.RenameColumns(Table.SelectColumns(RawUnits, {"businessunitid", "name"}), {{"businessunitid", "ParentId"}, {"name", "ParentName"}}),',
        '    Placed = Table.Join(RawUnits, "parentbusinessunitid", Parents, "ParentId", JoinKind.LeftOuter),',
        '    Named = Unique(Placed, "name", {"ParentName", "businessunitid"})',
        'in',
        '    Table.Buffer(Table.RenameColumns(Table.SelectColumns(Named, {"businessunitid", "Shown"}), {{"businessunitid", "UnitId"}, {"Shown", "UnitName"}}))',
      ].join('\n'),
    ],
    [
      'RoleCopies',
      [
        'let',
        `    Marked = Table.AddColumn(RawRoles, "TeamOnly", each if [isinherited] = ${MEMBER_INHERITS} then 0 else 1, Int64.Type),`,
        '    Rooted = Table.AddColumn(Marked, "RoleId", each if [parentrootroleid] = null then [roleid] else [parentrootroleid], type text)',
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
        '    Joined = Table.Join(Active, "businessunitid", Units, "UnitId", JoinKind.LeftOuter),',
        '    Named = Table.AddColumn(Joined, "Name", each List.First(List.Select({[fullname], [domainname], [systemuserid]}, each _ <> null and _ <> "")), type text),',
        `    Marked = Table.AddColumn(Unique(Named, "Name", {"domainname", "systemuserid"}), "Limited", each if List.Contains(LimitedModes, [accessmode]) then ${mText(words.limited)} else null, type text)`,
        'in',
        `    Table.Buffer(Table.AddColumn(Marked, "Label", each if [Limited] = null then [Shown] else [Shown] & ${mText(` ${words.unsure}`)}, type text))`,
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
        '    Widest = Table.Group(Measured, {"RoleId", "TargetId", "Action", "ActionOrder", "OrganizationOwned"}, {{"Depth", each List.Max([Depth]), Int64.Type}})',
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
        '    Copies = Table.RenameColumns(Table.SelectColumns(Table.Join(RoleCopies, "RoleId", Useful, "UsefulId", JoinKind.Inner), {"roleid", "RoleId", "TeamOnly"}), {{"roleid", "CopyId"}}),',
        '    Assigned = Table.Join(RawUserRoles, "roleid", Copies, "CopyId", JoinKind.Inner),',
        `    Direct = Table.AddColumn(Table.AddColumn(Assigned, "TeamId", each ${mText(DIRECT)}, type text), "GrantId", each [RoleId], type text),`,
        ...(options.hideTeams
          ? ['    All = Table.SelectColumns(Direct, {"systemuserid", "TeamId", "RoleId", "GrantId"}),']
          : [
              '    TeamRoles = Table.RenameColumns(Table.SelectColumns(Table.Join(RawTeamRoles, "roleid", Copies, "CopyId", JoinKind.Inner), {"teamid", "RoleId", "TeamOnly"}), {{"teamid", "TeamId"}}),',
              `    Inherited = Table.AddColumn(Table.Join(RawMemberships, "teamid", TeamRoles, "TeamId", JoinKind.Inner), "GrantId", each ${GRANT_ID}, type text),`,
              '    All = Table.SelectColumns(Direct, {"systemuserid", "TeamId", "RoleId", "GrantId"}) & Table.SelectColumns(Inherited, {"systemuserid", "TeamId", "RoleId", "GrantId"}),',
            ]),
        '    Kept = Table.Join(Table.RenameColumns(All, {{"systemuserid", "PersonId"}}), "PersonId", Table.SelectColumns(People, {"systemuserid"}), "systemuserid", JoinKind.Inner)',
        'in',
        '    Table.Buffer(Table.Distinct(Table.SelectColumns(Kept, {"PersonId", "TeamId", "RoleId", "GrantId"})))',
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
        .map((p): (string | number)[] => [p.id, key, labels.actions[action], order, Number(target.organizationOwned)]);
    });
  return [
    ...entities.flatMap((e) => rows(e, `entity:${e.logicalName}`, verbs)),
    ...privileges.flatMap((p) => rows(p, `privilege:${p.id}`, ['Hold'])),
  ];
}

/**
 * Chaque action étudiée d'une cible, et si le rapport sait y répondre. Sans cette table, « aucun droit », « indéterminé » et
 * « cette action n'existe pas ici » donneraient la même case vide.
 */
function examinedRights({ entities, privileges }: Targets, verbs: readonly Action[]): (string | number)[][] {
  const rows = (target: Securable, key: string, actions: readonly Action[]) =>
    actions.flatMap((action): (string | number)[][] => {
      const checked = checkedAction(target, action);
      if (checked !== null && !target.privileges.some((p) => p.verb === checked)) return [];
      return [[key, labels.actions[action], Number(checked === null)]];
    });
  return [
    ...entities.flatMap((e) => rows(e, `entity:${e.logicalName}`, verbs)),
    ...privileges.flatMap((p) => rows(p, `privilege:${p.id}`, ['Hold'])),
  ];
}

const studiedActions = ({ entities, privileges }: Targets, verbs: readonly Action[]): Action[] => [
  ...(entities.length ? verbs : []),
  ...(privileges.length ? (['Hold'] as const) : []),
];

/** Portée que donne un niveau, selon la table et selon que le rôle est « privilèges d'équipe seulement ». */
function scopeRows(): (string | number)[][] {
  const levels = [Depth.Basic, Depth.Local, Depth.Deep, Depth.Global] as const;
  return levels.flatMap((depth) =>
    [false, true].flatMap((organizationOwned) =>
      [false, true].map((fromTeam): (string | number)[] => {
        const scopes = scopesOf({ businessUnitId: '', memberInheritance: false }, fromTeam ? { id: '' } : null, depth, { organizationOwned });
        const teamOnly = scopes.every((scope) => scope.kind === 'team');
        const rank = SCOPES.findIndex((s) => s.depth === depth && s.teamOnly === teamOnly);
        return [depth, Number(organizationOwned), Number(fromTeam), rank + 1, scopeLabel(SCOPES[rank]!)];
      }),
    ),
  );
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
    actions: words.actions,
    examined: words.examined,
    reading: words.reading,
    name: words.name,
    unit: words.unit,
    action: words.action,
    scope: words.scope,
    widest: words.widest,
  };
}

/**
 * Nom complété quand Power BI le confondrait avec un autre, comme `Unique` pour les noms lus à l'actualisation. Un nom complété
 * peut être déjà pris, donc on recommence. `more` est propre à chaque élément ; la limite évite seulement de tourner sans fin.
 */
function uniqueNames(items: readonly { name: string; more: string }[]): string[] {
  const key = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase();
  let names = items.map(({ name }) => name);
  for (let pass = 0; pass < items.length; pass++) {
    const counts = new Map<string, number>();
    for (const name of names) counts.set(key(name), (counts.get(key(name)) ?? 0) + 1);
    if (counts.size === names.length) break;
    names = names.map((name, i) => (counts.get(key(name))! > 1 ? `${name} (${items[i]!.more})` : name));
  }
  return names;
}

function modelTables({ scope, targets, style }: PowerBiProject, n: Names, choices: Choices): Table[] {
  const words = labels.powerBi;
  const rename = (from: string, to: string) => `{${mText(from)}, ${mText(to)}}`;
  const items = [
    ...targets.entities.map((e) => ({
      key: `entity:${e.logicalName}`,
      kind: labels.kind.entity,
      name: e.main ? labels.export.withRightsFrom(e.displayName, e.main.displayName) : e.displayName,
      more: e.logicalName,
    })),
    ...targets.privileges.map((p) => ({ key: `privilege:${p.id}`, kind: labels.kind.privilege, name: p.label, more: p.name })),
  ];
  const shown = uniqueNames(items);
  const { verbs } = scope.survey.options;
  return [
    {
      name: n.people,
      columns: [id('PersonId'), text(n.name), text(words.login), text(n.unit), text(words.mode)],
      m: [
        `Table.RenameColumns(Table.SelectColumns(People, {"systemuserid", "Label", "domainname", "UnitName", "Limited"}), {${[
          rename('systemuserid', 'PersonId'),
          rename('Label', n.name),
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
        '    Named = Unique(Table.Join(RawTeams, "businessunitid", Units, "UnitId", JoinKind.LeftOuter), "name", {"UnitName", "teamid"}),',
        `    Teams = Table.RenameColumns(Table.SelectColumns(Named, {"teamid", "Shown"}), {{"teamid", "TeamId"}, ${rename('Shown', n.name)}}),`,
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
        '    Ordered = Table.AddColumn(RoleCopies, "IsCopy", each if [roleid] = [RoleId] then 0 else 1, Int64.Type),',
        '    Firsts = Table.Group(Ordered, {"RoleId"}, {{"First", each Table.Sort(_, {{"IsCopy", Order.Ascending}}){0}, type record}}),',
        '    Placed = Table.Join(Table.ExpandRecordColumn(Firsts, "First", {"name", "businessunitid"}), "businessunitid", Units, "UnitId", JoinKind.LeftOuter),',
        '    Named = Unique(Placed, "name", {"UnitName", "RoleId"})',
        'in',
        `    Table.RenameColumns(Table.SelectColumns(Named, {"RoleId", "Shown"}), {${rename('Shown', n.name)}})`,
      ].join('\n'),
    },
    {
      name: n.targets,
      columns: [id('TargetId'), text(n.name), text(words.kind), rank('Order')],
      m: mTable(
        `TargetId = text, ${mField(n.name)} = text, ${mField(words.kind)} = text, Order = Int64.Type`,
        items.map(({ key, kind }, order) => [key, shown[order]!, kind, order]),
      ),
    },
    {
      name: n.actions,
      columns: [{ ...text(n.action), sortBy: 'ActionOrder' }, rank('ActionOrder')],
      m: mTable(`${mField(n.action)} = text, ActionOrder = Int64.Type`, studiedActions(targets, verbs).map((action, order) => [labels.actions[action], order])),
    },
    { name: n.held, hidden: true, columns: [id('PersonId'), id('TeamId'), id('RoleId'), id('GrantId')], m: 'Held' },
    {
      name: n.opened,
      columns: [
        ...['RoleId', 'TargetId', 'GrantId'].map(id),
        { ...text(n.action), hidden: true, sortBy: 'ActionOrder' },
        rank('ActionOrder'),
        rank('Rank'),
        { ...text(n.scope), sortBy: 'Rank' },
      ],
      measures: accessMeasures(n, style),
      m: [
        'let',
        '    Scoped = Table.Join(Opened, {"Depth", "OrganizationOwned"}, Scopes, {"ScopeDepth", "ScopeOwned"}, JoinKind.Inner),',
        `    Granted = Table.AddColumn(Scoped, "GrantId", each ${GRANT_ID}, type text),`,
        // La portée « équipe seulement » d'un rôle ne sert que s'il est reçu ainsi.
        '    Used = Table.RenameColumns(Table.Distinct(Table.SelectColumns(Held, {"GrantId"})), {{"GrantId", "UsedId"}}),',
        '    FromTeams = Table.RemoveColumns(Table.Join(Table.SelectRows(Granted, each [TeamOnly] = 1), "GrantId", Used, "UsedId", JoinKind.Inner), {"UsedId"}),',
        '    All = Table.SelectRows(Granted, each [TeamOnly] = 0) & FromTeams',
        'in',
        `    Table.RenameColumns(Table.SelectColumns(All, {"RoleId", "TargetId", "GrantId", "Action", "ActionOrder", "Rank", "Scope"}), {${rename('Action', n.action)}, ${rename('Scope', n.scope)}})`,
      ].join('\n'),
    },
    {
      name: n.examined,
      hidden: true,
      columns: [id('TargetId'), { ...text(n.action), hidden: true }, rank('Unknown')],
      m: mTable(`TargetId = text, ${mField(n.action)} = text, Unknown = Int64.Type`, examinedRights(targets, verbs)),
    },
    {
      name: n.reading,
      hidden: true,
      columns: [id('Environment'), id('ReadOn'), id('Lost')],
      measures: [
        {
          name: 'Context',
          hidden: true,
          dax: [
            `VAR _lost = MAX(${daxColumn(n.reading, 'Lost')})`,
            'RETURN',
            `\t${daxPhrase(words.context, `MAX(${daxColumn(n.reading, 'Environment')})`, `MAX(${daxColumn(n.reading, 'ReadOn')})`)}`,
            `\t\t& IF(NOT ISBLANK(_lost), " " & ${daxPhrase(words.lost, '_lost')})`,
          ].join('\n'),
        },
      ],
      m: [
        'let',
        ...lostChoices(n, choices),
        // En temps universel : dans le service Power BI, l'heure locale est celle du serveur.
        '    ReadOn = DateTimeZone.ToText(DateTimeZone.UtcNow(), [Format="yyyy-MM-dd HH:mm", Culture="en-US"]) & " UTC"',
        'in',
        '    #table(type table [Environment = text, ReadOn = text, Lost = text], {{Environment, ReadOn, Lost}})',
      ].join('\n'),
    },
    edgesTable(n),
  ];
}

/**
 * Une liste cherche son choix par son nom : après un changement de nom, elle ne le trouverait plus et la page perdrait ses droits
 * sans rien dire. `Lost` nomme ces choix.
 */
function lostChoices(n: Names, choices: Choices): string[] {
  const sources: Record<ChoiceKind, [query: string, id: string, name: string]> = {
    units: ['Units', 'UnitId', 'UnitName'],
    people: ['People', 'systemuserid', 'Label'],
    teams: [mField(n.teams), 'TeamId', n.name],
  };
  const kinds = (Object.keys(sources) as ChoiceKind[]).filter((kind) => choices[kind]);
  if (!kinds.length) return ['    Lost = null,'];
  const known = kinds.map((kind) => {
    const [query, idColumn, name] = sources[kind];
    return `Table.RenameColumns(Table.SelectColumns(${query}, ${mList([idColumn, name])}), {{${mText(idColumn)}, "KnownId"}, {${mText(name)}, "KnownName"}})`;
  });
  return [
    `    Chosen = ${mTable('Id = text, Name = text', kinds.flatMap((kind) => choices[kind]!.items.map((item) => [item.id, item.name])))},`,
    `    Known = ${known.join(' & ')},`,
    '    Gone = List.Sort(Table.Join(Chosen, {"Id", "Name"}, Known, {"KnownId", "KnownName"}, JoinKind.LeftAnti)[Name]),',
    '    Lost = if List.IsEmpty(Gone) then null else Text.Combine(List.FirstN(Gone, 5), ", ") & (if List.Count(Gone) > 5 then ", …" else ""),',
  ];
}

/** Mesures de la matrice et des titres. Elles comptent et cherchent la portée la plus large : la règle est dans `Scopes`. */
function accessMeasures(n: Names, { depthColors }: PowerBiStyle): Measure[] {
  const words = labels.powerBi;
  const byRank = (values: readonly string[]) => `SWITCH([WidestRank], ${values.map((value, i) => `${i + 1}, ${daxText(value)}`).join(', ')})`;
  const single = (table: string, column: string) => `HASONEVALUE(${daxColumn(table, column)})`;
  const chosen = (table: string, column: string) => `SELECTEDVALUE(${daxColumn(table, column)})`;
  const unknown = `MAX(${daxColumn(n.examined, 'Unknown')}) = 1`;
  const known = `MIN(${daxColumn(n.examined, 'Unknown')}) = 0 && NOT ISEMPTY(${tmdlName(n.examined)})`;
  const people = `CALCULATE(DISTINCTCOUNT(${daxColumn(n.held, 'PersonId')}), TREATAS(VALUES(${daxColumn(n.opened, 'GrantId')}), ${daxColumn(n.held, 'GrantId')}))`;
  const distinct = (rows: string, table: string, ...columns: string[]) => `COUNTROWS(SUMMARIZE(${rows}, ${columns.map((c) => daxColumn(table, c)).join(', ')}))`;
  return [
    {
      name: n.widest,
      dax: [
        // Une seule personne, une seule cible, une seule action : au-delà, la portée la plus large n'est celle de personne.
        `IF(`,
        `\t${[single(n.people, 'PersonId'), single(n.targets, 'TargetId'), single(n.actions, n.action)].join(' && ')} && NOT ISEMPTY(${tmdlName(n.examined)}),`,
        '\tSWITCH(',
        '\t\tTRUE(),',
        `\t\tMAX(${daxColumn(n.examined, 'Unknown')}) = 1, ${daxText(words.unknown)},`,
        `\t\tISBLANK([WidestRank]), ${daxText(words.nothing)},`,
        `\t\t${byRank(SCOPES.map(scopeLabel))}`,
        '\t)',
        ')',
      ].join('\n'),
    },
    {
      name: 'WidestRank',
      hidden: true,
      dax: `CALCULATE(MAX(${daxColumn(n.opened, 'Rank')}), TREATAS(VALUES(${daxColumn(n.held, 'GrantId')}), ${daxColumn(n.opened, 'GrantId')}))`,
    },
    { name: 'ScopeColor', hidden: true, dax: byRank(SCOPES.map((s) => depthColors[s.depth])) },
    { name: 'ScopeInk', hidden: true, dax: byRank(SCOPES.map((s) => inkOn(depthColors[s.depth]))) },
    {
      name: 'Summary',
      hidden: true,
      dax: [
        `VAR _people = COUNTROWS(${tmdlName(n.people)}) + 0`,
        `VAR _holders = ${people} + 0`,
        `VAR _unknown = ${unknown}`,
        `VAR _known = ${known}`,
        'RETURN',
        '\tSWITCH(',
        '\t\tTRUE(),',
        `\t\t_holders > 0, ${daxPhrase(words.summary, '_holders', '_people')},`,
        `\t\t_unknown && NOT _known, ${daxText(words.undecided)},`,
        `\t\t${daxPhrase(words.nobody, '_people')} & IF(_unknown, ${daxText(` ${words.partlyUnknown}`)})`,
        '\t)',
      ].join('\n'),
    },
    {
      // Compte ce que `LinkRank` dessinerait, sans le calculer trait par trait. Vide quand le graphe peut s'afficher.
      name: 'TooLarge',
      hidden: true,
      dax: [
        `VAR _held = CALCULATETABLE(${tmdlName(n.held)}, TREATAS(VALUES(${daxColumn(n.opened, 'GrantId')}), ${daxColumn(n.held, 'GrantId')}))`,
        `VAR _opened = CALCULATETABLE(${tmdlName(n.opened)}, TREATAS(VALUES(${daxColumn(n.held, 'GrantId')}), ${daxColumn(n.opened, 'GrantId')}))`,
        `VAR _inherited = FILTER(_held, ${daxColumn(n.held, 'TeamId')} <> ${daxText(DIRECT)})`,
        `VAR _people = ${distinct('_held', n.held, 'PersonId')}`,
        'VAR _links =',
        `\tCOUNTROWS(_held) - COUNTROWS(_inherited)`,
        `\t+ ${distinct('_inherited', n.held, 'PersonId', 'TeamId')}`,
        `\t+ ${distinct('_inherited', n.held, 'TeamId', 'RoleId')}`,
        `\t+ ${distinct('_opened', n.opened, 'RoleId', 'TargetId')}`,
        'RETURN',
        `\tIF(_people > ${LIMITS.people} || _links > ${LIMITS.links}, ${daxPhrase(words.tooLarge, '_people', '_links')})`,
      ].join('\n'),
    },
    { name: 'GraphTitle', hidden: true, dax: 'COALESCE([TooLarge], [Summary])' },
    {
      name: 'DetailTitle',
      hidden: true,
      dax: [
        `VAR _person = ${chosen(n.people, n.name)}`,
        `VAR _choices = {(1, _person), (2, ${chosen(n.actions, n.action)}), (3, ${chosen(n.targets, n.name)})}`,
        'VAR _names = CONCATENATEX(FILTER(_choices, NOT ISBLANK([Value2])), [Value2], " · ", [Value1])',
        `VAR _scope = [${n.widest.replace(/\]/g, ']]')}]`,
        `VAR _unknown = ${unknown}`,
        `VAR _known = ${known}`,
        'RETURN',
        '\tIF(',
        '\t\tISBLANK(_person) || NOT ISBLANK([TooLarge]),',
        '\t\tIF(_names <> "", _names & " · ") & [GraphTitle],',
        '\t\tSWITCH(',
        '\t\t\tTRUE(),',
        `\t\t\tNOT ISBLANK([WidestRank]), IF(ISBLANK(_scope), _names, ${daxPhrase(words.result, '_names', '_scope')}),`,
        `\t\t\t_unknown && NOT _known, ${daxPhrase(words.result, '_names', daxText(words.unknownRight))},`,
        `\t\t\t${daxPhrase(words.result, '_names', daxText(words.noRight))} & IF(_unknown, ${daxText(`. ${words.partlyUnknown}`)})`,
        '\t\t)',
        '\t)',
      ].join('\n'),
    },
  ];
}

/**
 * Traits du graphe. La table n'est liée à aucune autre : un segment filtre les chemins, et la mesure retrouve ceux qui
 * passent par chaque trait. Un trait sans chemin rend une mesure vide, donc n'est pas dessiné.
 */
function edgesTable(n: Names): Table {
  const at = (column: string) => `SELECTEDVALUE(${daxColumn(n.edges, column)})`;
  const same = (table: string, column: string) => `KEEPFILTERS(TREATAS({${at(column)}}, ${daxColumn(table, column)}))`;
  const held = (ids: readonly string[]) =>
    `CALCULATETABLE(VALUES(${daxColumn(n.held, 'GrantId')}), ${ids.map((column) => same(n.held, column)).join(', ')})`;
  const opened = (ids: readonly string[]) => `TREATAS(${held(ids)}, ${daxColumn(n.opened, 'GrantId')})`;
  const widest = (...filters: string[]) => `CALCULATE(MAX(${daxColumn(n.opened, 'Rank')}), ${filters.join(', ')})`;
  const toTarget = [opened(['RoleId']), same(n.opened, 'TargetId')];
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
      {
        // Une branche par nature de trait, avec les seuls identifiants qu'elle porte. Une condition commune, « vide ou égal »,
        // relit toutes les personnes pour chaque trait : 28 secondes au lieu de 2 pour 3 000 personnes, avec l'infobulle.
        name: 'LinkRank',
        dax: [
          'IF(',
          '\tISBLANK([TooLarge]),',
          '\tSWITCH(',
          `\t\t${at('Kind')},`,
          `\t\t0, ${widest(opened(['PersonId', 'TeamId', 'RoleId']))},`,
          `\t\t1, ${widest(opened(['PersonId', 'TeamId']))},`,
          `\t\t2, ${widest(opened(['TeamId', 'RoleId']))},`,
          `\t\t3, ${widest(...toTarget)}`,
          '\t)',
          ')',
        ].join('\n'),
      },
      {
        name: 'LinkRights',
        dax: [
          'IF(',
          // Vide lui aussi : sinon ce trait resterait dans les données du visuel.
          `\t${at('Kind')} = 3 && ISBLANK([TooLarge]),`,
          '\tCONCATENATEX(',
          `\t\tCALCULATETABLE(SUMMARIZE(${tmdlName(n.opened)}, ${[n.action, 'ActionOrder', n.scope].map((c) => daxColumn(n.opened, c)).join(', ')}), ${toTarget.join(', ')}),`,
          `\t\t${daxColumn(n.opened, n.action)} & " (" & ${daxColumn(n.opened, n.scope)} & ")",`,
          '\t\t", ",',
          `\t\t${daxColumn(n.opened, 'ActionOrder')}`,
          '\t)',
          ')',
        ].join('\n'),
      },
    ],
    m: [
      'let',
      `    Name = (table as table, key as text) as record => Record.FromList(Table.Column(table, ${mText(n.name)}), Table.Column(table, key)),`,
      '    PersonNames = Record.FromList(Table.Column(People, "Label"), Table.Column(People, "systemuserid")),',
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
    ...measures.flatMap((measure) => [`\tmeasure ${tmdlName(measure.name)} =`, indent(measure.dax, 3), ...(measure.hidden ? ['', '\t\tisHidden'] : []), '']),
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
    [`relationship ${tmdlName(`${from} ${to}`)}`, `\tfromColumn: ${tmdlName(from)}.${tmdlName(column)}`, `\ttoColumn: ${tmdlName(to)}.${tmdlName(column)}`, ''].join('\n');
  return [
    link(n.held, n.people, 'PersonId'),
    link(n.held, n.teams, 'TeamId'),
    link(n.held, n.roles, 'RoleId'),
    link(n.opened, n.roles, 'RoleId'),
    link(n.opened, n.targets, 'TargetId'),
    link(n.opened, n.actions, n.action),
    link(n.examined, n.targets, 'TargetId'),
    link(n.examined, n.actions, n.action),
  ].join('\n');
}

const SCHEMAS = 'https://developer.microsoft.com/json-schemas/fabric';
const DEFINITION = `${SCHEMAS}/item/report/definition`;
/** Visuel public : Power BI le prend lui-même dans AppSource, le projet n'en contient pas de copie. */
const DENEB = 'deneb7E15AEF80B9E4D4F8E12924291ECE89A';
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const literal = (value: string): object => ({ expr: { Literal: { Value: value } } });
const quoted = (value: string): string => `'${value.replace(/'/g, "''")}'`;
const literalText = (value: string): object => literal(quoted(value));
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
const LEFT = { x: MARGIN, width: PANEL };
const MAIN = { x: PANEL + 2 * MARGIN, y: MARGIN, width: PAGE.width - PANEL - 3 * MARGIN, height: PAGE.height - 2 * MARGIN };
const NOTES = { y: MARGIN, height: 132 };
const BUTTONS = { y: 156, width: (PANEL - 8) / 2, height: 32 };
const SLICER = { top: 200, height: 70, step: 78 };
/** Page des explications, que les autres ouvrent par un bouton. */
const README = 'readme';

type Visuals = Record<string, object>;
type Choices = ReturnType<typeof defaultChoices>;
interface Selection {
  names: string[];
  inverted?: boolean;
  /** Une seule valeur à la fois, et jamais aucune. */
  single?: boolean;
}
type Slicer = [name: string, table: string, column: string, title: string, selection?: Selection];

interface Page {
  name: string;
  title: string;
  settings?: object;
  visuals: Visuals;
}

/** Texte calculé par une mesure, pour un titre. */
const measured = (table: string, name: string): object => ({ expr: { Measure: { ...source(table), Property: name } } });
const measuredColor = (table: string, name: string): object => ({ solid: { color: measured(table, name) } });
const color = (value: string): object => ({ solid: { color: literalText(value) } });
/** Ce qu'annonce un lecteur d'écran. Power BI n'accepte pas plus de 250 caractères. */
const described = (value: string): object => ({ general: [{ properties: { altText: literalText(oneLine(value).slice(0, 250)) } }] });

/** Noir ou blanc, selon celui qui se lit le mieux sur ce fond. */
function inkOn(background: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(background.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.179 ? '#000000' : '#ffffff';
}

function reportPages(project: PowerBiProject, n: Names, choices: Choices): Page[] {
  const words = labels.powerBi;
  const { notes, alt } = words;
  const { palette, warning: caution } = project.style;
  const { options } = project.scope.survey;
  const visual = (name: string, order: number, box: Box, content: object) => ({
    $schema: `${DEFINITION}/visualContainer/2.0.0/schema.json`,
    name,
    position: { ...box, z: order, tabOrder: order },
    visual: content,
  });
  /** Le titre dit ce que montre la page, même quand elle est vide ; le sous-titre dit d'où et de quand viennent les données. */
  const headed = (title: string) => ({
    title: [{ properties: { show: literal('true'), text: measured(n.opened, title) } }],
    subTitle: [{ properties: { show: literal('true'), text: measured(n.reading, 'Context') } }],
  });
  /** Police et couleur explicites : une zone de texte ne les prend pas au thème. */
  const run = (value: string, textStyle: object) => ({
    textRuns: [{ value: oneLine(value), textStyle: { fontFamily: 'Segoe UI', color: palette.ink, ...textStyle } }],
  });
  const textBox = (name: string, order: number, box: Box, description: string, paragraphs: readonly object[], frame?: object): Visuals => ({
    [name]: visual(name, order, box, {
      visualType: 'textbox',
      objects: { general: [{ properties: { paragraphs } }] },
      visualContainerObjects: { ...described(description), ...frame },
    }),
  });
  /** En haut du panneau : de quoi lire la page. Le reste est sur la page « À lire ». */
  const intro = (name: string, lines: readonly string[]): Visuals =>
    textBox(name, 0, { ...LEFT, ...NOTES }, [project.name, ...lines].join('. '), [run(project.name, { fontWeight: 'bold', fontSize: '14pt' }), ...lines.map((line) => run(line, { fontSize: '9pt' }))]);
  /** Deux boutons par ligne, sous les notes. */
  const button = (name: string, place: 0 | 1, title: string, description: string, action: object, y = BUTTONS.y): Visuals => ({
    [name]: visual(name, 1 + place, { ...BUTTONS, x: MARGIN + place * (BUTTONS.width + 8), y }, {
      visualType: 'actionButton',
      objects: {
        text: [{ properties: { show: literal('true') } }, { properties: { text: literalText(title) }, selector: { id: 'default' } }],
        icon: [{ properties: { show: literal('false') } }],
        // Deux fois, et pas dans le thème : sinon Power BI garde des angles droits.
        shape: [
          { properties: { tileShape: literalText('rectangleRounded'), roundEdge: literal('15L') } },
          { properties: { tileShape: literalText('rectangleRounded') }, selector: { id: 'default' } },
        ],
        fill: [{ properties: { show: literal('true') } }],
        outline: [{ properties: { show: literal('true') } }],
      },
      visualContainerObjects: {
        ...described(description),
        visualLink: [{ properties: { show: literal('true'), ...action } }],
      },
    }),
  });
  const goTo = (page: string) => ({ type: literalText('PageNavigation'), navigationSection: literalText(page) });
  const toReadMe = (name: string, place: 0 | 1): Visuals => button(name, place, words.readMe, alt.readMe, goTo(README));
  const clear = (name: string): Visuals => button(name, 1, words.clear, alt.clear, { type: literalText('ClearAllSlicers') });
  /** Empilés sous les boutons, chacun avec ce qu'il a de choisi à l'ouverture. Une liste à choix multiple a sa recherche. */
  const slicers = (prefix: string, list: readonly Slicer[]): Visuals =>
    Object.fromEntries(
      list.map(([name, table, column, title, selection], i) => [
        prefix + name,
        visual(prefix + name, i + 3, { ...LEFT, y: SLICER.top + i * SLICER.step, height: SLICER.height }, {
          visualType: 'slicer',
          query: { queryState: { Values: { projections: [{ ...field('Column', table, column), active: true }] } } },
          objects: {
            data: [{ properties: { mode: literalText('Dropdown'), ...(selection?.inverted && { isInvertedSelectionMode: literal('true') }) } }],
            header: [{ properties: { show: literal('false') } }],
            ...(selection?.single && { selection: [{ properties: { strictSingleSelect: literal('true') } }] }),
            general: [
              {
                properties: {
                  ...(!selection?.single && { selfFilterEnabled: literal('true') }),
                  ...(selection && { filter: { filter: keep(table, column, selection) } }),
                },
              },
            ],
          },
          visualContainerObjects: { title: [{ properties: { show: literal('true'), text: literalText(title) } }], ...described(alt.filter(title)) },
        }),
      ]),
    );
  const graph = (name: string, title: string): Visuals => ({
    [name]: visual(name, 10, MAIN, {
      visualType: DENEB,
      query: {
        queryState: {
          dataset: {
            projections: [
              // Noms fixes : la description du graphe les cite, quelle que soit la langue.
              ...['SourceKey', 'SourceName', 'TargetKey', 'TargetName', 'Kind', 'TargetOrder'].map((c) => field('Column', n.edges, c)),
              field('Measure', n.edges, 'LinkRank', 'Rank'),
              field('Measure', n.edges, 'LinkRights', 'Rights'),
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
      visualContainerObjects: {
        ...headed(title),
        ...described(alt.graph(words.matrix)),
        // Celui du graphe : ses titres de colonnes masquent ce qui défile derrière eux.
        background: [{ properties: { show: literal('true'), color: color(palette.ground), transparency: literal('0D') } }],
      },
    }),
  });
  const matrix = (): Visuals => {
    const unit = field('Column', n.people, n.unit);
    const values = field('Measure', n.opened, n.widest);
    return {
      matrix: visual('matrix', 10, MAIN, {
        visualType: 'pivotTable',
        query: {
          queryState: {
            // Deux champs « Nom » dans un visuel : Power BI refuse la requête s'ils gardent ce nom.
            Rows: { projections: [{ ...unit, active: true }, { ...field('Column', n.people, n.name, n.people), active: true }] },
            Columns: { projections: [{ ...field('Column', n.targets, n.name, n.targets), active: true }] },
            Values: { projections: [values] },
          },
        },
        // Divisions ouvertes : sinon la page n'en montre que les noms.
        expansionStates: [
          {
            roles: ['Rows'],
            levels: [
              { queryRefs: [unit.queryRef], isPinned: true },
              { queryRefs: [`${n.people}.${n.name}`], isCollapsed: true, isPinned: true },
            ],
            root: {},
          },
        ],
        objects: {
          columnHeaders: [{ properties: { autoSizeColumnWidth: literal('true'), columnAdjustment: literalText('growToFit'), wordWrap: literal('true') } }],
          // La portée la plus large d'une division entière n'est celle de personne.
          subTotals: [{ properties: { rowSubtotals: literal('false'), columnSubtotals: literal('false') } }],
          values: [
            {
              properties: { backColor: measuredColor(n.opened, 'ScopeColor'), fontColor: measuredColor(n.opened, 'ScopeInk') },
              selector: { data: [{ dataViewWildcard: { matchingOption: 1 } }], metadata: values.queryRef },
            },
          ],
        },
        visualContainerObjects: { ...headed('Summary'), ...described(alt.matrix) },
      }),
    };
  };
  const undetermined = undeterminedNote(project.targets, options.verbs);
  const actions = studiedActions(project.targets, options.verbs);
  const preset = (kind: ChoiceKind): Selection | undefined => {
    const choice: Choice | undefined = choices[kind];
    return choice && { names: choice.items.map((item) => item.name), inverted: choice.inverted };
  };
  const people: Slicer[] = [
    ['units', n.people, n.unit, n.unit, preset('units')],
    ['people', n.people, n.name, n.people, preset('people')],
  ];
  /** Propre à cette enquête, donc sur la page du graphe elle-même : un trait absent passerait pour un refus. */
  const warning = (name: string, y: number): Visuals => {
    // Hauteur estimée d'après le texte : un grand cadre jaune presque vide alarmerait. Un texte trop long défile.
    const lines = undetermined.reduce((total, line) => total + Math.ceil(line.length / 36), 0);
    const height = Math.min(24 + 18 * lines, PAGE.height - MARGIN - y);
    return undetermined.length
      ? textBox(name, 9, { ...LEFT, y, height }, undetermined.join(' '), undetermined.map((line) => run(line, { fontSize: '9pt', color: caution.ink })), {
          background: [{ properties: { show: literal('true'), color: color(caution.ground), transparency: literal('0D') } }],
          border: [{ properties: { show: literal('true'), color: color(caution.line), radius: literal('6D') } }],
        })
      : {};
  };
  const sections: [title: string, lines: readonly string[]][] = [
    [words.page, [notes.graph, notes.hover, notes.limit(LIMITS.people.toLocaleString(labels.locale), LIMITS.links.toLocaleString(labels.locale), words.matrix)]],
    [words.matrix, [notes.matrix, notes.cells, notes.paths]],
    [words.detail, [notes.detail]],
    [words.sections.meaning, [notes.teamOnly, notes.unsure, ...undetermined]],
    [words.sections.missing, [notes.missing, ...(preset('units') || preset('people') || preset('teams') ? [notes.filters] : [])]],
    [words.sections.privacy, [notes.readers]],
  ];
  return [
    {
      name: 'access',
      title: words.page,
      visuals: {
        ...intro('notes', [notes.graph]),
        ...toReadMe('readMe', 0),
        ...clear('clear'),
        ...slicers('', [
          ...people,
          ['teams', n.teams, n.name, n.teams, preset('teams')],
          ['roles', n.roles, n.name, n.roles],
          ['targets', n.targets, n.name, n.targets],
          ['actions', n.actions, n.action, n.action],
        ]),
        ...warning('undetermined', SLICER.top + 6 * SLICER.step),
        ...graph('graph', 'GraphTitle'),
      },
    },
    {
      name: 'matrix',
      title: words.matrix,
      visuals: {
        ...intro('matrixNotes', [notes.cells, notes.paths]),
        ...toReadMe('matrixReadMe', 0),
        ...clear('matrixClear'),
        ...slicers('matrix-', [
          ['actions', n.actions, n.action, n.action, { names: [labels.actions[actions.includes('Read') ? 'Read' : (actions[0] ?? 'Read')]], single: true }],
          ...people,
          ['targets', n.targets, n.name, n.targets],
        ]),
        ...matrix(),
      },
    },
    {
      name: README,
      title: words.readMe,
      visuals: {
        // En lecture, la page d'extraction n'a pas d'onglet : sans ce bouton, on ne pourrait pas y revenir.
        ...button('readMeBack', 0, words.back, alt.back, { type: literalText('Back') }, MARGIN),
        ...textBox('explanations', 0, { x: MARGIN, y: 56, width: 1100, height: PAGE.height - MARGIN - 56 }, sections.map(([title]) => title).join('. '), [
          run(project.name, { fontWeight: 'bold', fontSize: '18pt' }),
          ...sections.flatMap(([title, lines]) => [
            run(' ', { fontSize: '8pt' }),
            run(title, { fontWeight: 'bold', fontSize: '13pt' }),
            ...lines.map((line) => run(line, { fontSize: '11pt' })),
          ]),
        ]),
      },
    },
    {
      // Page d'extraction, à part de la première : Power BI y laisse les filtres de la dernière case choisie.
      name: 'detail',
      title: words.detail,
      settings: { visibility: 'HiddenInViewMode', ...drillFrom([[n.people, n.name], [n.targets, n.name]]) },
      visuals: {
        ...intro('detailNotes', [notes.detail]),
        // Pas l'action « Précédent » de Power BI : après un détour par « À lire », elle y renverrait.
        ...button('back', 0, words.back, alt.toMatrix(words.matrix), goTo('matrix')),
        ...toReadMe('detailReadMe', 1),
        ...warning('detailUndetermined', SLICER.top),
        ...graph('detailGraph', 'DetailTitle'),
      },
    },
  ];
}

/** Filtre d'une liste : ces valeurs d'une colonne, ou toutes sauf elles. */
function keep(table: string, column: string, { names, inverted }: Selection): object {
  const among = {
    In: {
      Expressions: [{ Column: { Expression: { SourceRef: { Source: 't' } }, Property: column } }],
      Values: names.map((name) => [{ Literal: { Value: quoted(oneLine(name)) } }]),
    },
  };
  return {
    Version: 2,
    From: [{ Name: 't', Entity: table, Type: 0 }],
    Where: [{ Condition: inverted ? { Not: { Expression: among } } : among }],
  };
}

/** Colonnes dont une valeur, choisie sur une autre page, ouvre celle-ci. */
function drillFrom(columns: readonly [table: string, column: string][]): object {
  const bound = columns.map(([table, column], i) => ({ name: `drill${i}`, expr: { Column: { ...source(table), Property: column } } }));
  return {
    filterConfig: { filters: bound.map(({ name, expr }) => ({ name, field: expr, type: 'Categorical', howCreated: 'Drillthrough' })) },
    pageBinding: {
      name: 'detail',
      type: 'Drillthrough',
      parameters: bound.map(({ name, expr }) => ({ name: `Param_${name}`, boundFilter: name, fieldExpr: expr })),
    },
  };
}

/** Ressource du rapport qui porte le thème. Son nom doit être partout le même, sinon Power BI l'ignore sans rien dire. */
const themed = {
  themeCollection: {
    customTheme: { name: THEME, reportVersionAtImport: { visual: '2.0.0', report: '3.0.0', page: '2.0.0' }, type: 'RegisteredResources' },
  },
  resourcePackages: [{ name: 'RegisteredResources', type: 'RegisteredResources', items: [{ name: THEME, path: THEME, type: 'CustomTheme' }] }],
};

/**
 * Fiche d'un élément pour Git et Fabric. Son identifiant vient de l'enquête : un nouvel export met à jour l'élément déjà dans
 * l'espace de travail, au lieu d'en créer un autre. Deux éléments n'ont pas le droit au même, d'où le dernier chiffre changé.
 */
const platform = (type: 'Report' | 'SemanticModel', { name, scope }: PowerBiProject): string => {
  const { id } = scope.survey;
  return json({
    $schema: `${SCHEMAS}/gitIntegration/platformProperties/2.0.0/schema.json`,
    metadata: { type, displayName: oneLine(name).trim() },
    config: { version: '2.0', logicalId: type === 'Report' ? id : id.slice(0, -1) + (parseInt(id.slice(-1), 16) ^ 1).toString(16) },
  });
};

export function writePowerBi(project: PowerBiProject): ProjectFiles {
  const n = names();
  const choices = defaultChoices(project.scope, project.engine);
  const tables = modelTables(project, n, choices);
  const shared = sharedQueries(project);
  const report = 'Access.Report';
  const model = 'Access.SemanticModel';
  const pages = reportPages(project, n, choices);
  const files: ProjectFiles = new Map([
    ['Access.pbip', json({ $schema: `${SCHEMAS}/pbip/pbipProperties/1.0.0/schema.json`, version: '1.0', artifacts: [{ report: { path: report } }], settings: { enableAutoRecovery: true } })],
    [`${model}/.platform`, platform('SemanticModel', project)],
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
    [`${report}/.platform`, platform('Report', project)],
    [`${report}/definition.pbir`, json({ $schema: `${SCHEMAS}/item/report/definitionProperties/2.0.0/schema.json`, version: '4.0', datasetReference: { byPath: { path: `../${model}` } } })],
    [`${report}/definition/version.json`, json({ $schema: `${DEFINITION}/versionMetadata/1.0.0/schema.json`, version: '2.0.0' })],
    [`${report}/definition/report.json`, json({ $schema: `${DEFINITION}/report/3.0.0/schema.json`, ...themed, publicCustomVisuals: [DENEB] })],
    [`${report}/StaticResources/RegisteredResources/${THEME}`, json(reportTheme(project.style))],
    [`${report}/definition/pages/pages.json`, json({ $schema: `${DEFINITION}/pagesMetadata/1.0.0/schema.json`, pageOrder: pages.map((p) => p.name), activePageName: pages[0]!.name })],
  ]);
  for (const { name, title, settings, visuals } of pages) {
    const folder = `${report}/definition/pages/${name}`;
    files.set(`${folder}/page.json`, json({ $schema: `${DEFINITION}/page/2.0.0/schema.json`, name, displayName: title, displayOption: 'FitToPage', ...PAGE, ...settings }));
    for (const [key, visual] of Object.entries(visuals)) files.set(`${folder}/visuals/${key}/visual.json`, json(visual));
  }
  return files;
}
