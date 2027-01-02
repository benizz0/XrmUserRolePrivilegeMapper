import type { ModeLimit } from '../core/access';
import type { Category } from '../core/entityCategories';
import type { NodeKind } from '../core/graph';
import { Depth, type Action, type HierarchySettings, type Verb } from '../core/model';
import type { Dimension, FilterMode } from '../core/survey';
import type { EvidenceKind, SourceKind } from '../data/analysis';
import type { ViewKind } from '../data/views';

// Anglais : langue de repli, et modèle des autres fichiers. `Labels` en est déduit, donc une clé ajoutée ici est
// réclamée partout. Un texte qui dépend d'un nombre ou d'un nom est une fonction : chaque langue garde son ordre des
// mots et ses pluriels.

const LOCALE = 'en-US';
const digits = new Intl.NumberFormat(LOCALE);
const number = (value: number): string => digits.format(value);
const plural = (count: number, one: string, other: string): string => (count === 1 ? one : other);

const actions = {
  Create: 'Create',
  Read: 'Read',
  Write: 'Write',
  Delete: 'Delete',
  Append: 'Append',
  AppendTo: 'Append to',
  Assign: 'Assign',
  Share: 'Share',
  Hold: 'Held',
} satisfies Record<Action, string>;
const quoted = (action: Action): string => `“${actions[action]}”`;

export default {
  locale: LOCALE,
  /** Nom de la langue dans cette langue, pour le choix. */
  name: 'English',
  language: {
    title: 'Languages',
    label: 'Interface language',
    hint: 'Text of the tool and of its exports. Your choice is remembered.',
    names: 'Language of names from the environment',
    namesHint: 'Tables and sitemap titles. Goes back to your Dynamics language each time the tool opens.',
    notSaved: 'The language could not be saved. It will be back to the previous one next time.',
  },

  common: {
    close: 'Close',
    retry: 'Try again',
    search: 'Search',
    noResult: 'No results.',
    loading: 'Loading…',
    pair: (name: string, value: string) => `${name}: ${value}`,
    /** Nom de l'icône d'un message. */
    levels: { error: 'Failure', warning: 'Warning', information: 'Information' },
  },

  actions,
  depths: {
    [Depth.None]: 'No access',
    [Depth.Basic]: 'User',
    [Depth.Local]: 'Business unit',
    [Depth.Deep]: 'Business unit and children',
    [Depth.Global]: 'Organization',
  } satisfies Record<Depth, string>,
  kinds: {
    user: 'Users',
    team: 'Teams',
    role: 'Roles',
    entity: 'Entities',
    privilege: 'Miscellaneous privileges',
  } satisfies Record<NodeKind, string>,
  kind: {
    user: 'User',
    team: 'Team',
    role: 'Role',
    entity: 'Entity',
    privilege: 'Miscellaneous privilege',
  } satisfies Record<NodeKind, string>,
  dimensions: {
    entities: 'Entities',
    privileges: 'Miscellaneous privileges',
    users: 'Users',
    teams: 'Teams',
    businessUnits: 'Business units',
    roles: 'Roles',
  } satisfies Record<Dimension, string>,
  /** Traits et contours qui ne sont pas une portée. */
  marks: {
    hierarchy: 'Hierarchy',
    link: 'Related entities',
    rightsFrom: 'Rights of the main table',
  },
  /** Onglets de l'éditeur de rôles, puis ce qu'il ne range pas. */
  categories: {
    core: 'Core records',
    marketing: 'Marketing',
    sales: 'Sales',
    service: 'Service',
    businessManagement: 'Business management',
    serviceManagement: 'Service management',
    customization: 'Customization',
    processFlows: 'Business process flows',
    custom: 'Custom tables',
    others: 'Others',
  } satisfies Record<Category, string>,

  /** Solution et application Dynamics, écrites par `scripts/build.mjs`. L'interface n'affiche pas ces textes. */
  solution: {
    name: 'User Role Privilege Mapper',
    description: 'Shows who can access which tables, and why.',
    /** Groupe du menu de l'application. L'entrée qu'il contient porte le titre de l'outil, `app.title`. */
    group: 'Security',
  },

  app: {
    title: 'Access map',
    survey: 'Survey',
    surveys: 'Surveys',
    filters: 'Filters',
    graph: 'Graph',
    exportJson: 'Export as JSON',
    save: 'Save',
    saved: 'Saved',
    readingEnvironment: 'Reading the environment…',
    newSurvey: 'New survey',
    importedSurvey: 'Imported survey',
    moved:
      'The connection changed to another environment: the open survey continues in an unsaved copy. The original one is not modified.',
    importedCopy: (name: string) => `${name} (imported)`,
    /** Nom de fichier quand celui de l'enquête n'a aucun caractère utilisable. */
    fileName: 'survey',
    confirmRemove: (name: string) => `Delete the survey “${name}”? It cannot be recovered.`,
    confirmLeave: 'Leave without saving your changes?',
    item: (name: string, dimension: string) => `${name} (${dimension.toLowerCase()})`,
    missing: (count: number, environment: string, items: string) =>
      plural(
        count,
        `One item of this survey was not found in ${environment} and was removed: ${items}`,
        `${number(count)} items of this survey were not found in ${environment} and were removed: ${items}`,
      ),
    dropped: (items: string) =>
      `This survey mixed inclusions and exclusions in the same tab, which now has a single mode. Exclusions to check before saving: ${items}`,
  },

  refresh: {
    action: 'Refresh',
    reading: 'Reading…',
    readAt: (moment: string) => `Last read: ${moment}`,
    failed: (reason: string) => `Refresh failed, the previous display is kept: ${reason}`,
    /** Ce que le bouton relit, selon l'écran. */
    hints: {
      surveys: 'Reads the list of saved surveys again.',
      edit: 'Reads the items offered in the tabs and the views again.',
      graph: 'Reads roles, teams, users and privileges again. Tables are read again from the filters.',
    },
  },

  surveys: {
    intro:
      'A survey chooses the entities, users, teams, business units and roles to map. Starting from an app also suggests the entities of its subgrids, views and dependencies.',
    fromApp: 'From an app',
    fromSiteMap: 'From a sitemap',
    fromSolution: 'From a solution',
    empty: 'Empty',
    importJson: 'Import a JSON file',
    reading: 'Reading users, teams, roles and entities…',
    savedSurveys: 'Saved surveys',
    none: 'No saved survey.',
    noneHint: 'A survey appears here as soon as it is saved.',
    noneHere: 'No saved survey for this environment.',
    elsewhere: (count: number) => `Other environments (${number(count)})`,
    copy: 'Copy to this environment',
    name: 'Name',
    environment: 'Original environment',
    modifiedOn: 'Modified on',
    actions: 'Actions',
    edit: 'Edit',
    export: 'Export',
    remove: 'Delete',
  },

  editor: {
    name: 'Name',
    description: 'Description',
    actions: 'Actions to study',
    options: 'Options',
    childUnits: 'Extend business units to their children',
    hierarchy: (state: HierarchySettings['mode']) =>
      `Hierarchy security (${{ off: 'disabled in this environment', manager: 'by manager', position: 'by position' }[state]})`,
    hierarchyNote:
      'Tables that an administrator removed from the hierarchy cannot be read through the API: they are treated as active.',
    disabledUsers: 'Disabled users',
    applicationUsers: 'Application users',
    hideTeams: 'Do not show teams in the graph',
    hideTeamsNote: 'Roles inherited from teams are ignored in the graph.',
    showGraph: 'Show the graph',
    except: (count: number) => `except ${number(count)}`,
    /** À côté du nom d'un onglet où rien n'est choisi. */
    untouched: {
      entities: 'all',
      privileges: 'none',
      users: 'all',
      teams: 'all',
      businessUnits: 'all',
      roles: 'all',
      links: 'by default',
    } satisfies Record<Dimension | 'links', string>,
    links: 'Links between entities',
    mode: (tab: string) => `Mode of the ${tab} tab`,
    modes: {
      include: 'Include only the chosen ones',
      exclude: 'Exclude the chosen ones',
    } satisfies Record<FilterMode, string>,
    /** Ce que le choix retient. */
    nothingAdded: 'Nothing chosen: nothing is added.',
    added: (count: number) => `Added to the graph: ${number(count)}.`,
    everything: 'Nothing chosen: everything is kept.',
    only: (count: number) => `Kept: ${number(count)}, and nothing else.`,
    allBut: (count: number) => `Everything is kept, except ${number(count)}.`,
    hints: {
      entities: {
        include: 'Choose a few entities: with all of them, the graph soon becomes unreadable.',
        exclude: 'All other entities stay: the graph soon becomes unreadable.',
      },
      privileges: {
        include: 'Rights without a table: Excel export, audit… Each chosen one appears below the entities of the graph.',
        exclude: '',
      },
      users: {
        include: 'Added to the members of the included teams.',
        exclude: 'A chosen person is left out even as a member of an included team.',
      },
      teams: {
        include: 'Including a team means studying its members.',
        exclude: 'Removes these teams from the drawing, not their members. The details panel reports the paths hidden this way.',
      },
      businessUnits: {
        include: 'Limits users to these business units. Rights that come from elsewhere are still shown.',
        exclude: 'Leaves out the users of these business units.',
      },
      roles: {
        include: 'Limits the roles drawn. The details panel reports the paths hidden this way.',
        exclude: 'Removes these roles from the drawing. The details panel reports the paths hidden this way.',
      },
    } satisfies Record<Dimension, Record<FilterMode, string>>,
    searchIn: (tab: string) => `Search in ${tab.toLowerCase()}`,
    onlyChosen: 'Chosen only',
    hideHash: 'Hide users whose name starts with “#”',
    hiddenChosen: (count: number) => plural(count, '1 chosen user is hidden', `${number(count)} chosen users are hidden`),
    /** Reprend le nom de l'option `applicationUsers`. */
    leftOutApplications: (count: number) =>
      `${plural(count, '1 chosen user is an application user', `${number(count)} chosen users are application users`)}: the graph leaves them out unless the “Application users” option is checked.`,
    chooseFound: (count: number) => plural(count, 'Choose the one found', `Choose the ${number(count)} found`),
    clear: 'Clear all',
    addFrom: 'Add from an app or a solution',
    excluded: 'excluded',
  },

  views: {
    label: 'View',
    none: 'No view',
    kinds: {
      system: 'System views',
      personal: 'Personal views',
    } satisfies Record<ViewKind, string>,
    running: 'Reading the view…',
    found: (count: number) => `${number(count)} in the view`,
    failed: (reason: string) => `This view could not be read: ${reason}`,
    gone: (name: string) => `The view “${name}” is no longer available. The whole list is shown.`,
  },

  pager: {
    list: (tab: string) => `Pages of the list: ${tab}`,
    previous: 'Previous page',
    next: 'Next page',
    /** Avec une seule page, le total suffit. */
    position: (page: number, pages: number, total: number) =>
      `${pages > 1 ? `Page ${number(page)} of ${number(pages)} · ` : ''}${number(total)} ${plural(total, 'result', 'results')}`,
  },

  order: {
    label: 'Order in the graph',
    auto: 'Automatic',
    manual: 'Manual',
    list: (tab: string) => `Order: ${tab}`,
    excluded: 'In exclude mode, the chosen items are not in the graph: there is nothing to order.',
    automatic: 'Placed so that lines cross as little as possible.',
    empty: 'Choose items in the list to set their place.',
    units: 'Order of the frames when the graph is shown by business unit.',
    users: 'The other people shown come next. By business unit, this order applies inside each frame.',
    howTo: 'Drag a row, or use its buttons.',
    up: 'Move up',
    down: 'Move down',
    moveUp: (name: string) => `Move ${name} up`,
    moveDown: (name: string) => `Move ${name} down`,
    place: (name: string, place: number, total: number) => `${name}: place ${number(place)} of ${number(total)}`,
  },

  links: {
    intro:
      'Related entities follow each other in the graph, the main one first. When grouped by sitemap, an entity missing from the navigation joins the group of its main entity. A link changes no access, and does not add to the graph an entity missing from the survey. A manual order of the entities takes precedence.',
    main: 'Main',
    linked: 'Related',
    origin: 'Origin',
    add: 'Link',
    reset: 'Back to the default links',
    chooseTwo: 'Choose two entities from the lists.',
    same: 'An entity cannot be linked to itself.',
    already: 'These two entities are already linked.',
    none: 'No link between the tables of this environment.',
    default: 'Default',
    defaultRemoved: 'Default, removed',
    added: 'Added',
    remove: 'Remove',
    restore: 'Restore',
    removeLink: (main: string, linked: string) => `Remove the link between ${main} and ${linked}`,
    restoreLink: (main: string, linked: string) => `Restore the link between ${main} and ${linked}`,
    importRelations: 'Import relationships',
    parental: 'Parental relationships',
    parentalHint:
      'Between the entities kept by the survey: assigning, sharing, reparenting or deleting the main record also applies to the related records. Checked relationships become added links.',
    readingRelations: 'Reading relationships…',
    noRelation: 'No parental relationship between the entities kept by the survey.',
    noCustomRelation: 'No custom parental relationship between the entities kept by the survey.',
    hideNative: 'Hide native relationships',
    searchRelations: 'Search for a relationship',
    columns: 'Lookup columns',
    status: 'Status',
    linkedAlready: 'Already linked',
    pair: (main: string, linked: string) => `Link ${main} and ${linked}`,
    addChecked: (count: number) => plural(count, 'Add 1 link', `Add ${number(count)} links`),
    elsewhere: (count: number) =>
      plural(
        count,
        'One added link points to a table missing from this environment. The survey keeps it.',
        `${number(count)} added links point to a table missing from this environment. The survey keeps them.`,
      ),
  },

  sources: {
    title: 'Start from what exists',
    origin: 'Origin',
    kinds: { app: 'App', sitemap: 'Sitemap', solution: 'Solution' } satisfies Record<SourceKind, string>,
    search: 'Search for an origin',
    defaultSiteMap: 'Default sitemap',
    appSiteMap: 'App sitemap',
    classicSiteMap: 'Classic sitemap',
    readingComponents: 'Reading components',
    readingForms: 'Reading forms and views',
    readingLookups: 'Reading lookup columns',
    readingDependencies: 'Looking for dependencies',
    progress: (step: string, done: number, total: number) => `${step}: ${number(done)} of ${number(total)}`,
    noEntity: 'No entity found.',
    entitiesExcluded: 'The Entities tab of this survey is in “Exclude” mode: the checked entities will be left out of the graph.',
    rolesExcluded: 'The Roles tab of this survey is in “Exclude” mode: the checked roles will be left out of the graph.',
    rolesLimit: 'Checking a role limits the graph to that role and hides the access that comes from the others.',
    inSolution: 'In the solution',
    inApp: 'In the app',
    byDependency: 'Reached by dependency',
    checkAll: 'Check all',
    uncheckAll: 'Uncheck all',
    /** Étapes de la lecture d'une origine. */
    steps: { done: 'Done', current: 'In progress', next: 'To come' },
    checked: (count: number, total: number) => `${number(count)} of ${number(total)}`,
    picked: (entities: number, roles: number) =>
      `${number(entities)} ${plural(entities, 'entity', 'entities')}, ${number(roles)} ${plural(roles, 'role', 'roles')}`,
    chooseAnother: 'Choose another origin',
    apply: 'Add to the survey',
    moreEvidence: (count: number) => `${number(count)} more`,
    chart: 'Chart',
    displayCondition: (siteMap: string) => `${siteMap} (display condition)`,
    instances: (process: string) => `${process} (instances)`,
    dependenciesUnread: (reason: string) =>
      `Dynamics dependencies not read (${reason}). The suggestions come from forms and views.`,
  },
  evidence: {
    sitemap: 'Navigation',
    component: 'Included component',
    subgrid: 'Subgrid',
    quickView: 'Quick view',
    viewJoin: 'View join',
    lookup: 'Lookup on a form',
    process: 'Process flow',
    dependency: 'Dynamics dependency',
  } satisfies Record<EvidenceKind, string>,

  graph: {
    reading: 'Reading roles and privileges…',
    noUser: 'No user matches the filters.',
    noAccess: (count: number) =>
      plural(
        count,
        'The only user kept has no right to show on the chosen entities and privileges.',
        `None of the ${number(count)} users kept has a right to show on the chosen entities and privileges.`,
      ),
    gone: (name: string) => `“${name}” no longer exists in the environment.`,
    noLongerShown: (name: string) => `“${name}” still exists, but has no access left to show in this graph.`,
    editFilters: 'Edit the filters',
    large: (nodes: number, entities: number, edges: number) =>
      `This graph has ${number(nodes)} items, including ${number(entities)} ${plural(entities, 'entity', 'entities')}, and ${number(edges)} ${plural(edges, 'line', 'lines')}.`,
    largeNote: 'It will be slow to draw and hard to read.',
    reduce: 'Reduce the survey',
    drawAnyway: 'Draw anyway',
    find: 'Find in the graph',
    action: 'Action',
    allActions: 'All',
    byUnit: 'By business unit',
    groupIdentical: 'Group identical access',
    entities: 'Entities',
    notGrouped: 'Not grouped',
    likeDynamics: 'Grouped as in Dynamics',
    bySiteMap: 'Grouped by sitemap',
    noSiteMap: 'By sitemap: survey without app or sitemap',
    keepClose: 'Keep related entities close',
    airy: 'Spacious view',
    options: 'Graph options',
    columnGap: 'Space between columns',
    maxRows: 'Items in height before wrapping',
    resetSpacing: 'Restore the default values',
    legend: 'Legend',
    usersKept: (count: number) => `${number(count)} ${plural(count, 'user', 'users')} kept`,
    withoutAccess: (count: number, names: string) => `, including ${number(count)} without any access shown: ${names}`,
    teamsHidden: 'Teams hidden: roles inherited from teams are ignored in the graph.',
    description: 'Access graph. The details can be read in the panel.',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    showAll: 'Show all',
    hierarchyAccess: 'Access through the hierarchy',
    linkNote: 'Related entities, no effect on access',
    rightsFrom: (table: string) => `Rights of ${table}`,
    users: (count: number, unit: string) => `${number(count)} users, ${unit}`,
    unknownUnit: 'unknown business unit',
    outsideSiteMap: 'Outside the sitemap',
    untitled: 'Untitled',
  },

  export: {
    menu: 'Export the graph',
    image: 'PNG image',
    note: 'The file contains the names shown.',
    powerBi: 'Power BI project',
    powerBiNote: 'Extract, then open Access.pbip. The report opens with the survey filters.',
    powerBiOnline: 'Online environments only, with an address ending in dynamics.com.',
    /** Dans les formats sans légende, ajouté au nom d'une table de lignes. */
    withRightsFrom: (name: string, table: string) => `${name} (rights of ${table})`,
  },

  /** Projet Power BI : noms des tables et des colonnes, textes de la page. */
  powerBi: {
    page: 'Access map',
    matrix: 'Who can access what',
    /** Page ouverte depuis une case de la matrice. */
    detail: 'Where these rights come from',
    targets: 'Entities and privileges',
    actions: 'Actions',
    examined: 'Rights studied',
    reading: 'Data read',
    held: 'Assignments',
    opened: 'Rights',
    edges: 'Graph links',
    name: 'Name',
    login: 'Login',
    unit: 'Business unit',
    mode: 'Access mode',
    kind: 'Type',
    action: 'Action',
    scope: 'Scope',
    widest: 'Widest scope',
    direct: 'Assigned directly',
    limited: 'Restricted',
    /** Après le nom d'un compte dont le mode d'accès retire des droits. */
    unsure: '(?)',
    /** Portée d'un rôle « privilèges d'équipe seulement » reçu d'une équipe, au niveau Utilisateur. */
    teamOnly: 'Team only',
    /** Cases de la matrice sans portée. */
    nothing: '–',
    unknown: '?',
    result: (choices: string, right: string) => `${choices}: ${right}`,
    noRight: 'no right found',
    unknownRight: 'undetermined right',
    /** Titre d'une page, recalculé à chaque choix. */
    summary: (holders: string, people: string) => `Users with at least one right among these choices: ${holders} of ${people}`,
    nobody: (people: string) => `No right found for these choices. Users in scope: ${people}.`,
    undecided: 'Undetermined rights for these choices: this does not mean access is denied.',
    partlyUnknown: 'Some of these rights are undetermined.',
    context: (environment: string, readOn: string) => `Environment: ${environment}. Last read: ${readOn}.`,
    /** Éléments présélectionnés que l'environnement n'a plus sous ce nom. */
    lost: (names: string) => `Survey choices not found here (deleted, renamed, disabled or left out by the survey options): ${names}.`,
    /** À la place du graphe, dans son titre. */
    tooLarge: (people: string, links: string) =>
      `Graph too large to read: ${people} users, ${links} links. Choose fewer users, roles or entities to draw it.`,
    /** Au milieu d'un graphe vide. */
    emptyGraph: 'Nothing to draw: the title says why.',
    back: 'Back',
    /** Vide toutes les listes de la page. */
    clear: 'Clear all',
    /** Page des explications, et bouton qui l'ouvre. */
    readMe: 'Read me',
    sections: { meaning: 'Scopes and accounts', missing: 'What this report does not show', privacy: 'Privacy' },
    notes: {
      graph: 'Shows which role each person holds, through which team, and what it opens.',
      hover: 'Point at a name to highlight its paths.',
      limit: (people: string, links: string, page: string) =>
        `Above ${people} users or ${links} links, the graph waits for a narrower choice. The “${page}” page has no such limit.`,
      matrix: 'Widest scope given by the roles of each person, held directly or through a team, for the chosen action.',
      cells: '–: no right found. ?: undetermined right, which does not mean access is denied.',
      paths: 'Right-click a cell, then Drill through: the roles and teams that give this right.',
      detail: 'Roles and teams that give the rights chosen on the previous page, with the same filters.',
      teamOnly: 'Team only: the User level covers records owned by the team, not those of the person.',
      missing: 'Not included: hierarchy security, matrix ownership, record sharing, and which path is really useful. Use the tool for that.',
      unsure: '(?): restricted access mode. This account has fewer rights than shown.',
      filters: 'The lists open with the survey filters, as they were at export. For a chosen team, its members at that time are checked. “Clear all” removes these filters too.',
      readers: 'Anyone who opens this report sees everything the refresh account can read.',
    },
    /** Lus par un lecteur d'écran, qui annonce déjà le titre. 250 caractères au plus. */
    alt: {
      graph: (page: string) =>
        `Graph in columns: users, teams, roles, entities and privileges. A line goes from each person to what they receive. The “${page}” page gives the same rights as a table.`,
      matrix: 'Table: one row per person, one column per entity or privilege, and the widest scope for the chosen action.',
      filter: (title: string) => `List that filters the page: ${title}.`,
      clear: 'Empties the lists, including the survey filters. A list that must keep a choice keeps it.',
      readMe: 'Opens the explanations of the report.',
      back: 'Goes back to the last page seen.',
      toMatrix: (page: string) => `Goes back to the “${page}” page.`,
    },
    /** Actions dont la règle demande plusieurs droits ou n'est pas vérifiée : ni accès, ni refus. */
    undetermined: (actions: string, targets: string) => `Undetermined, so not drawn: ${actions} on ${targets}. This does not mean access is denied.`,
  },

  details: {
    width: 'Width of the details panel',
    none: 'none',
    /** Nature d'un élément, suivie de sa division. */
    kindIn: (kind: string, unit: string) => `${kind}, ${unit} business unit`,
    /** Nature d'un groupe de personnes. */
    sameAccess: 'Users with identical access',
    account: 'Account',
    members: 'Members',
    accessMode: 'Access mode',
    accessModes: {
      none: '',
      readOnly: 'Read only. Dataverse removes any other action, even if a role gives it.',
      noBusinessData:
        'Administrative. Dataverse removes business data from it, without publishing the list of tables: the access shown is probably too wide.',
    } satisfies Record<ModeLimit, string>,
    directRoles: 'Direct roles',
    teams: 'Teams',
    teamsHidden: 'hidden in the graph',
    reports: 'Direct reports',
    roles: 'Roles',
    assignedTo: 'Assigned to',
    teamInheritance: 'Team inheritance',
    inherited: 'The User level applies to the member and to the team',
    notInherited: "The User level only applies to the team's records",
    logicalName: 'Logical name',
    rights: 'Rights',
    rightsFromMain: (main: string, toCreate: readonly Verb[]) =>
      `Come from ${main}: reading a line requires ${quoted('Read')} there, writing ${quoted('Write')}, deleting ${quoted('AppendTo')}, creating ${toCreate.map(quoted).join(' + ')}.`,
    relatedEntities: 'Related entities',
    technicalName: 'Technical name',
    eachMember: 'each member',
    checkedOnMain: (action: Action, main: string) =>
      `This table has no right of its own: here Dataverse checks ${quoted(action)} on ${main}.`,
    notGranted: 'No role gives this privilege.',
    hiddenPaths: (count: number) =>
      plural(
        count,
        'One of these paths is hidden in the graph by the filters of the survey.',
        `${number(count)} of these paths are hidden in the graph by the filters of the survey.`,
      ),
    byHierarchy: 'Through the hierarchy, also the records of these reports and of their teams:',
    level: (level: number, names: string) => `Level ${number(level)}: ${names}`,
    back: 'Back to all access',
    byTeam: (team: string) => `Team ${team}`,
    direct: 'Direct assignment',
    /** Ce qui entoure le nom du rôle, écrit en gras. */
    grantedRole: (unit: string | null): [before: string, after: string] => ['Role ', ` (business unit: ${unit ?? 'unknown'})`],
    wholeOrganization: 'Applies to the whole organization.',
    opens: (scopes: readonly string[]) => `Opens ${scopes.join(' and ')}.`,
    covered: 'Already covered by a wider path.',
    scopes: {
      organization: 'all the records of the organization',
      businessUnit: (name: string | null, children: boolean) =>
        `the records of ${name === null ? 'an unknown business unit' : `the ${name} business unit`}${children ? ' and of its child business units' : ''}`,
      own: (holder: string) => `the records of ${holder}`,
      team: (name: string | null) => `the records of ${name === null ? 'an unknown team' : `the ${name} team`}`,
    },
    uncertain: 'Requires several rights, or rule not verified',
    uncertainNote: '“?”: requires several rights, or rule not verified, for a line table.',
    chooseCell: 'Choose a cell to see where the access comes from.',
    entities: (count: number) => plural(count, '1 entity', `${number(count)} entities`),
    noEntity: 'Entities: none.',
    noPrivilege: 'Miscellaneous privileges: none.',
    nobody: 'Nobody in this graph.',
    whoHolds: 'Who holds it',
    whoAccesses: 'Who has access',
    /** Nom du triangle affiché à côté d'une personne en mode d'accès Administratif. */
    narrower: 'Access probably narrower than shown',
    administrative: (names: string) => `Administrative access mode, access probably narrower than shown: ${names}.`,
  },

  /** Boîtes de dialogue ouvertes par XrmToolBox, qui reçoit ces textes de la page. */
  dialogs: {
    closeUnsaved: 'The current survey is not saved. Close anyway?',
    surveyFile: 'Survey',
    file: (extension: string) => `${extension} file`,
  },

  warnings: {
    languages: (reason: string) => `The languages of the environment could not be read, no other language for names: ${reason}`,
    positions: (reason: string) => `Positions could not be read, hierarchy by position ignored: ${reason}`,
    privileges: (reason: string) => `Miscellaneous privileges could not be read: ${reason}`,
    views: {
      system: (reason: string) => `System views could not be read: ${reason}`,
      personal: (reason: string) => `Personal views could not be read: ${reason}`,
    } satisfies Record<ViewKind, (reason: string) => string>,
    inheritance:
      "This version does not tell the inheritance of team roles: the User level received by a team is limited to the team's records.",
  },

  errors: {
    noContext: 'Dynamics context not found. Open this page from Dynamics 365 or XrmToolBox.',
    notConnected: 'No Dataverse connection.',
    version: (version: string) => `Version ${version} is not supported: Dynamics 365 8.2 or later is required.`,
    noEntityInFetch: 'FetchXML without an entity.',
    view: 'The query of this view cannot be used.',
    noTable: (table: string) => `The table “${table}” does not exist in this environment.`,
    http: (status: number) => `Unexpected HTTP response ${status}.`,
    notJson: 'This file is not valid JSON.',
    notSurvey: 'This file is not an access survey.',
    newerSurvey: 'This survey comes from a newer version of the tool.',
    surveyGone: 'This survey no longer exists in this browser.',
    storageFull: 'The browser storage is full or blocked. Export the survey as JSON to keep it.',
    image: 'The image could not be created.',
  },

  /**
   * Dataverse ne publie pas de libellé pour ces privilèges, seulement un nom technique. Intitulés de la documentation :
   * https://learn.microsoft.com/power-platform/admin/miscellaneous-privileges et `privacy-related-privileges`.
   * `prvAllowTDSAccess` et `prvBypass…` n'y sont pas.
   */
  privileges: {
    prvActOnBehalfOfAnotherUser: 'Act on Behalf of Another User',
    prvActivateBusinessProcessFlow: 'Activate Business Process Flows',
    prvActivateBusinessRule: 'Activate Business Rules',
    prvActivateSynchronousWorkflow: 'Activate Real-time Processes',
    prvAddressBook: 'Dynamics 365 Address Book',
    prvAdminFilter: 'Manage User Synchronization Filters',
    prvAllowQuickCampaign: 'Create Quick Campaign',
    prvAllowTDSAccess: 'Access the TDS endpoint',
    prvApproveKnowledgeArticle: 'Approve Knowledge Articles',
    prvApproveRejectEmailAddress: 'Approve Email Addresses for Users or Queues',
    prvAssignManager: 'Assign manager for a user',
    prvAssignPosition: 'Assign position for a user',
    prvAssignTerritory: 'Assign Territory to User',
    prvBrowseAvailability: 'Browse availability',
    prvBulkDelete: 'Bulk Delete',
    prvBulkEdit: 'Bulk Edit',
    prvBypassCustomBusinessLogic: 'Bypass custom business logic',
    prvBypassCustomPlugins: 'Bypass custom plug-ins',
    prvConfigureInternetMarketing: 'Configure Internet Marketing module',
    prvConfigureSharePoint: 'Run SharePoint Integration Wizard',
    prvConfigureYammer: 'Configure Yammer',
    prvCreateOrgEmailTemplates: 'Publish Email Templates',
    prvCreateOwnCalendar: 'Create own calendar',
    prvDeleteAuditPartitions: 'Delete Audit Partitions',
    prvDeleteOwnCalendar: 'Delete own calendar',
    prvDeleteRecordChangeHistory: 'Delete Audit Record Change History',
    prvDisableBusinessUnit: 'Enable or Disable a Business Unit',
    prvDisableUser: 'Enable or Disable User',
    prvDocumentGeneration: 'Document Generation',
    prvExportCustomization: 'Export Customizations',
    prvExportToExcel: 'Export to Excel',
    prvFlow: 'Run Flows',
    prvGoOffline: 'Go Offline in Outlook',
    prvISVExtensions: 'ISV Extensions',
    prvImportCustomization: 'Import Customizations',
    prvLanguageSettings: 'Language Settings',
    prvLearningPath: 'Learning Path Authoring',
    prvMailMerge: 'Mail Merge',
    prvMerge: 'Merge',
    prvOverrideCreatedOnCreatedBy: 'Override Created on or Created by for Records during Data Import',
    prvOverridePriceEngineInvoice: 'Override Invoice Pricing',
    prvOverridePriceEngineOpportunity: 'Override Opportunity Pricing',
    prvOverridePriceEngineOrder: 'Override Order Pricing',
    prvOverridePriceEngineQuote: 'Override Quote Pricing',
    prvPrint: 'Print',
    prvPromoteToAdmin: 'Promote User to Microsoft Dynamics 365 Administrator Role',
    prvPublishArticle: 'Publish Articles',
    prvPublishCustomization: 'Publish Customizations',
    prvPublishDuplicateRule: 'Publish Duplicate Detection Rules',
    prvPublishKnowledgeArticle: 'Publish Knowledge Articles',
    prvPublishOrgMailMergeTemplate: 'Publish Mail Merge Templates to Organization',
    prvPublishOrgReport: 'Publish Reports',
    prvPublishRSReport: 'Add Reporting Services Reports',
    prvQOIOverrideDelete: 'Override Quote Order Invoice Delete',
    prvReadAuditPartitions: 'View Audit Partitions',
    prvReadAuditSummary: 'View Audit Summary',
    prvReadLicense: 'Read License info',
    prvReadOwnCalendar: 'Read own calendar',
    prvReadRecordAuditHistory: 'View Audit History',
    prvReparentBusinessUnit: 'Reparent Business unit',
    prvReparentTeam: 'Reparent team',
    prvReparentUser: 'Reparent user',
    prvRetrieveMultipleSocialInsights: 'Retrieve Multiple Social Insights',
    prvRollupGoal: 'Perform in sync rollups on goals',
    prvSearchAvailability: 'Search Availability',
    prvSendAsUser: 'Send Email as Another User',
    prvSendInviteForLive: 'Send Invitation',
    prvSyncToOutlook: 'Sync to Outlook',
    prvTurnDevErrorsOnOff: 'Turn On Tracing',
    prvUseInternetMarketing: 'Use internet marketing module',
    prvUseOfficeApps: 'Use Dynamics 365 App for Outlook',
    prvUseTabletApp: 'Dynamics 365 for mobile',
    prvWebMailMerge: 'Web Mail Merge',
    prvWorkflowExecution: 'Execute Workflow Job',
    prvWriteHierarchicalSecurityConfiguration: 'Change Hierarchy Security Settings',
    prvWriteOwnCalendar: 'Write own calendar',
  },
};
