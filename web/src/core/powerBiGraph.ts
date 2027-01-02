import { labels } from '../labels';
import type { NodeKind } from './graph';
import { NODE_HEIGHT } from './layout';
import { Depth } from './model';
import type { PowerBiStyle } from './powerBiTheme';

/**
 * Portées du rapport, de la plus étroite à la plus large ; leur rang commence à 1. Le niveau Utilisateur a deux lignes : reçu
 * d'un rôle « privilèges d'équipe seulement », il ne couvre aucun enregistrement du membre.
 */
export const SCOPES = [
  { depth: Depth.Basic, teamOnly: true },
  { depth: Depth.Basic, teamOnly: false },
  { depth: Depth.Local, teamOnly: false },
  { depth: Depth.Deep, teamOnly: false },
  { depth: Depth.Global, teamOnly: false },
] as const;
export const scopeLabel = ({ depth, teamOnly }: (typeof SCOPES)[number]): string =>
  teamOnly ? labels.powerBi.teamOnly : labels.depths[depth];
/** Pointillés : la couleur est celle du niveau Utilisateur, le trait doit dire la différence. */
const DASHES = SCOPES.map(({ teamOnly }) => (teamOnly ? [6, 4] : [1, 0]));
/** Colonnes, dans l'ordre des chemins. Un privilège divers partage celle des entités. */
const COLUMNS: readonly NodeKind[] = ['user', 'team', 'role', 'entity'];
const LAST = COLUMNS.length - 1;
const FONT = 'Segoe UI';
/** Légende, puis titres des colonnes. Ils suivent le défilement : au-delà d'une vingtaine de personnes, il faut défiler. */
const HEADER = 72;
const PADDING = 8;
const ROW = NODE_HEIGHT + 10;
/** Largeur d'une boîte, d'après le nom le plus long de sa colonne ou son titre : Vega ne sait pas mesurer un texte ici. */
const BOX = { min: 150, max: 300, perLetter: 7, perTitleLetter: 8, margin: 28 };
/** Côté d'une icône, et place qu'elle prend avec l'espace qui la suit. */
const ICON = { side: 18, room: 24 };
/** Place laissée aux traits entre deux colonnes : au-delà, les boîtes rétrécissent. */
const GAP = 80;

/**
 * Trait sur un chemin qui passe par le nœud survolé : il part de ce nœud ou d'un nœud qui le suit, ou il arrive à ce nœud ou à
 * un nœud qui le précède. Vega n'a pas de parcours récursif ; un chemin a trois traits au plus, donc deux pas de chaque côté
 * suffisent.
 */
const ON_PATH = [
  'datum.SourceKey === hovered',
  'datum.TargetKey === hovered',
  ...['after1', 'after2'].map((links) => `indata('${links}', 'TargetKey', datum.SourceKey)`),
  ...['before1', 'before2'].map((links) => `indata('${links}', 'SourceKey', datum.TargetKey)`),
].join(' || ');
const NODE_ON_PATH = "indata('path', 'SourceKey', datum.key) || indata('path', 'TargetKey', datum.key)";
/** Même aspect que dans l'outil : ce que l'on pointe, son chemin, le reste qui s'efface, et la valeur sans rien de pointé. */
const nodeColor = (colors: { hovered: string; path: string; faded: string; rest: string }): object => ({
  signal: `!hovered ? '${colors.rest}' : datum.key === hovered ? '${colors.hovered}' : ${NODE_ON_PATH} ? '${colors.path}' : '${colors.faded}'`,
});

/** La forme de la clé distingue un privilège divers d'une entité, dans la même colonne. */
const IS_PRIVILEGE = "indexof(datum.key, 'privilege:') === 0";
/**
 * Tracé d'une boîte. Comme dans l'outil, la nature se lit à la forme : gélule, coins arrondis, coins coupés, angles droits.
 * `corner` donne la taille des coins de chaque colonne ; un coin coupé est un trait droit, un coin arrondi un arc.
 */
const CORNERS = [NODE_HEIGHT / 2, 6, 8, 0];
const OUTLINE = (() => {
  const to = (x: string, y: string) => `turn + (${x}) + ' ' + (${y})`;
  return [
    "'M' + corner + ' 0H' + (box - corner)",
    to('box', 'corner'),
    `'V' + (${NODE_HEIGHT} - corner)`,
    to('box - corner', `${NODE_HEIGHT}`),
    "'H' + corner",
    to('0', `${NODE_HEIGHT} - corner`),
    "'V' + corner",
    to('corner', '0'),
    "'Z'",
  ]
    .join(' + ')
    .replace(/\b(corner|box|turn)\b/g, 'datum.$1');
})();

/** `Kind` d'un trait vers la colonne de chaque bout : personne-rôle, personne-équipe, équipe-rôle, rôle-entité. */
const SOURCE_COLUMN = '[0, 0, 1, 2][datum.Kind]';
const TARGET_COLUMN = '[2, 1, 2, 3][datum.Kind]';

/**
 * Description Vega du graphe, pour le visuel Deneb. Les données arrivent sous le nom `dataset`, un trait par ligne ; les
 * nœuds sont déduits des bouts de traits, donc un segment qui retire les traits d'un nœud le retire aussi.
 *
 * Disposition simplifiée : les entités suivent leur ordre d'export, puis chaque colonne se range en face de ce qu'elle
 * ouvre. `layout.ts` fait mieux, mais ne tourne pas dans Power BI.
 */
export function graphSpec({ palette, plainEdge, depthColors, depthWidths, icons }: PowerBiStyle): object {
  const { ink, ground, muted, soft, sheet, control, frame } = palette;
  const ends = (name: string, end: 'Source' | 'Target', column: string) => ({
    name,
    source: 'dataset',
    transform: [
      { type: 'formula', as: 'key', expr: `datum.${end}Key` },
      { type: 'formula', as: 'label', expr: `datum.${end}Name` },
      { type: 'formula', as: 'column', expr: column },
      { type: 'project', fields: ['key', 'label', 'column', 'TargetOrder'] },
    ],
  });
  /** Place de chaque nœud d'une colonne, entre 0 et 1, d'après la moyenne de ce qu'il ouvre dans `placed`. */
  const column = (index: number, placed: string | null) => ({
    name: `column${index}`,
    source: 'nodes',
    transform: [
      { type: 'filter', expr: `datum.column === ${index}` },
      ...(placed
        ? [
            { type: 'lookup', from: `aims${index}`, key: 'SourceKey', fields: ['key'], values: ['aim'], as: ['aim'] },
            { type: 'formula', as: 'sort', expr: 'isValid(datum.aim) ? datum.aim : 1' },
          ]
        : [{ type: 'formula', as: 'sort', expr: 'datum.order' }]),
      { type: 'window', sort: { field: ['sort', 'label', 'key'], order: ['ascending', 'ascending', 'ascending'] }, ops: ['row_number'], as: ['row'] },
      // Une icône prend la place de quelques lettres.
      { type: 'formula', as: 'letters', expr: `length(datum.label) + (${IS_PRIVILEGE} ? 6 : 0)` },
      { type: 'joinaggregate', ops: ['count', 'max'], fields: [null, 'letters'], as: ['rows', 'longest'] },
      { type: 'formula', as: 'place', expr: '(datum.row - 0.5) / datum.rows' },
    ],
  });
  const aims = (index: number, placed: string) => ({
    name: `aims${index}`,
    source: 'dataset',
    transform: [
      { type: 'filter', expr: `${SOURCE_COLUMN} === ${index}` },
      { type: 'lookup', from: placed, key: 'key', fields: ['TargetKey'], values: ['place'], as: ['place'] },
      { type: 'aggregate', groupby: ['SourceKey'], fields: ['place'], ops: ['mean'], as: ['aim'] },
    ],
  });
  const place = (end: 'Source' | 'Target', as: string) => ({
    type: 'lookup',
    from: 'placed',
    key: 'key',
    fields: [`${end}Key`],
    values: ['place'],
    as: [as],
  });
  const byRank = (values: readonly unknown[], other: string) =>
    `datum.Kind === 3 ? ${JSON.stringify(values)}[datum.Rank - 1] : ${other}`;
  const linksWhere = (name: string, expr: string) => ({ name, source: 'dataset', transform: [{ type: 'filter', expr }] });
  const headers = COLUMNS.map((kind, i) => ({
    text: kind === 'entity' ? labels.powerBi.targets : labels.kinds[kind],
    column: i,
    icon: icons[kind],
  }));
  const wished = (i: number) => {
    const min = Math.max(BOX.min, ICON.room + headers[i]!.text.length * BOX.perTitleLetter);
    return `(data('column${i}').length ? clamp(data('column${i}')[0].longest * ${BOX.perLetter} + ${BOX.margin}, ${min}, ${BOX.max}) : ${min})`;
  };
  const each = (expr: (i: number) => string) => `[${COLUMNS.map((_, i) => expr(i)).join(', ')}]`;
  const total = COLUMNS.map((_, i) => `wished[${i}]`).join(' + ');
  /** Ce qui reste en haut du cadre quand le graphe défile. */
  const pinned = (y: number) => ({ signal: `top + ${y}` });
  return {
    $schema: 'https://vega.github.io/schema/vega/v5.json',
    padding: PADDING,
    autosize: 'none',
    signals: [
      { name: 'tallest', value: 1, update: "data('tallest').length ? data('tallest')[0].rows : 1" },
      // `pbiContainer` vient de Deneb. Sa version 2 le nomme `denebContainer`, mais traduit encore l'ancien nom.
      { name: 'width', value: 1000, update: `max(pbiContainer.width - 30, ${COLUMNS.length * BOX.min + LAST * GAP})` },
      { name: 'height', value: 600, update: `max(pbiContainer.height - 30, ${HEADER} + tallest * ${ROW})` },
      { name: 'top', update: `max(0, (pbiContainer.scrollTop || 0) - ${PADDING})` },
      { name: 'wished', update: each(wished) },
      { name: 'boxes', update: each((i) => `wished[${i}] * min(1, (width - ${LAST * GAP}) / (${total}))`) },
      { name: 'gap', update: `(width - (${COLUMNS.map((_, i) => `boxes[${i}]`).join(' + ')})) / ${LAST}` },
      { name: 'lefts', update: each((i) => [...COLUMNS.slice(0, i).map((_, j) => `boxes[${j}]`), `${i} * gap`].join(' + ')) },
      { name: 'rows', update: `height - ${HEADER}` },
      {
        name: 'hovered',
        value: null,
        on: [
          { events: '@box:pointerover', update: 'datum.key' },
          { events: '@box:pointerout', update: 'null' },
        ],
      },
    ],
    data: [
      { name: 'dataset' },
      ends('sources', 'Source', SOURCE_COLUMN),
      ends('sinks', 'Target', TARGET_COLUMN),
      {
        name: 'nodes',
        source: ['sources', 'sinks'],
        transform: [
          { type: 'aggregate', groupby: ['key', 'label', 'column'], fields: ['TargetOrder'], ops: ['max'], as: ['order'] },
        ],
      },
      { name: 'tallest', source: 'nodes', transform: [{ type: 'aggregate', groupby: ['column'], as: ['rows'], ops: ['count'], fields: [null] }, { type: 'collect', sort: { field: 'rows', order: 'descending' } }] },
      column(3, null),
      aims(2, 'column3'),
      column(2, 'column3'),
      aims(1, 'column2'),
      column(1, 'column2'),
      // Une personne vise des équipes et des rôles.
      { name: 'reachable', source: ['column1', 'column2'] },
      aims(0, 'reachable'),
      column(0, 'reachable'),
      {
        name: 'placed',
        source: ['column0', 'column1', 'column2', 'column3'],
        transform: [
          { type: 'formula', as: 'box', expr: 'boxes[datum.column]' },
          { type: 'formula', as: 'corner', expr: `${JSON.stringify(CORNERS)}[datum.column]` },
          { type: 'formula', as: 'turn', expr: "datum.column < 2 ? 'A' + datum.corner + ' ' + datum.corner + ' 0 0 1 ' : 'L'" },
          { type: 'formula', as: 'outline', expr: OUTLINE },
        ],
      },
      {
        name: 'links',
        source: 'dataset',
        transform: [
          place('Source', 'from'),
          place('Target', 'to'),
          { type: 'filter', expr: 'isValid(datum.from) && isValid(datum.to)' },
          { type: 'formula', as: 'x1', expr: `lefts[${SOURCE_COLUMN}] + boxes[${SOURCE_COLUMN}]` },
          { type: 'formula', as: 'x2', expr: `lefts[${TARGET_COLUMN}]` },
          { type: 'formula', as: 'y1', expr: `${HEADER} + datum.from * rows` },
          { type: 'formula', as: 'y2', expr: `${HEADER} + datum.to * rows` },
          { type: 'linkpath', orient: 'horizontal', shape: 'diagonal', sourceX: 'x1', sourceY: 'y1', targetX: 'x2', targetY: 'y2' },
        ],
      },
      linksWhere('after1', 'datum.SourceKey === hovered'),
      linksWhere('after2', "indata('after1', 'TargetKey', datum.SourceKey)"),
      linksWhere('before1', 'datum.TargetKey === hovered'),
      linksWhere('before2', "indata('before1', 'SourceKey', datum.TargetKey)"),
      linksWhere('path', ON_PATH),
      { name: 'headers', values: headers },
      { name: 'legend', values: SCOPES.map((s, i) => ({ i, text: scopeLabel(s), color: depthColors[s.depth], width: depthWidths[s.depth], dash: DASHES[i] })) },
    ],
    marks: [
      {
        type: 'path',
        from: { data: 'links' },
        encode: {
          update: {
            path: { field: 'path' },
            stroke: {
              signal: `hovered && !(${ON_PATH}) ? '${depthColors[Depth.None]}' : ${byRank(SCOPES.map((s) => depthColors[s.depth]), `hovered ? '${ink}' : '${plainEdge.color}'`)}`,
            },
            strokeWidth: {
              signal: `hovered && !(${ON_PATH}) ? 1 : ${byRank(SCOPES.map((s) => depthWidths[s.depth]), `hovered ? 2.25 : ${plainEdge.width}`)}`,
            },
            strokeDash: { signal: byRank(DASHES, '[1, 0]') },
            // Le chemin pointé devant les autres ; à part cela, le plus large dessous, car il cacherait les autres.
            zindex: { signal: `(hovered && (${ON_PATH}) ? 10 : 0) + (datum.Kind === 3 ? ${SCOPES.length} - datum.Rank : ${SCOPES.length})` },
            tooltip: { signal: "datum.SourceName + ' > ' + datum.TargetName + (datum.Rights ? ' : ' + datum.Rights : '')" },
          },
        },
      },
      {
        name: 'box',
        type: 'path',
        from: { data: 'placed' },
        encode: {
          update: {
            x: { signal: 'lefts[datum.column]' },
            y: { signal: `${HEADER} + datum.place * rows - ${NODE_HEIGHT / 2}` },
            path: { field: 'outline' },
            fill: nodeColor({ hovered: ink, path: sheet, faded: soft, rest: sheet }),
            stroke: nodeColor({ hovered: ink, path: ink, faded: frame, rest: control }),
            strokeWidth: { value: 1.5 },
            tooltip: { field: 'label' },
          },
        },
      },
      {
        // Seule différence entre un privilège divers et une entité, qui partagent une colonne et sa forme.
        type: 'path',
        interactive: false,
        from: { data: 'placed' },
        encode: {
          update: {
            x: { signal: 'lefts[datum.column] + 8' },
            y: { signal: `${HEADER} + datum.place * rows - ${ICON.side / 2}` },
            path: { signal: `${IS_PRIVILEGE} ? '${icons.privilege}' : ''` },
            stroke: nodeColor({ hovered: sheet, path: ink, faded: muted, rest: ink }),
            strokeWidth: { value: 1.5 },
          },
        },
      },
      {
        type: 'text',
        interactive: false,
        from: { data: 'placed' },
        encode: {
          update: {
            x: { signal: 'lefts[datum.column] + datum.box / 2' },
            y: { signal: `${HEADER} + datum.place * rows` },
            text: { field: 'label' },
            // Centré, donc la place de l'icône compte des deux côtés.
            limit: { signal: `datum.box - (${IS_PRIVILEGE} ? ${2 * (ICON.room + 8)} : 20)` },
            align: { value: 'center' },
            baseline: { value: 'middle' },
            font: { value: FONT },
            fontSize: { value: 13 },
            fontWeight: { signal: 'datum.column === 2 ? 600 : 500' },
            fill: nodeColor({ hovered: sheet, path: ink, faded: muted, rest: ink }),
          },
        },
      },
      {
        // Cache ce qui défile dessous, et arrête aussi le pointeur.
        type: 'rect',
        encode: {
          update: {
            x: { value: -PADDING },
            y: pinned(-PADDING),
            width: { signal: `width + ${2 * PADDING}` },
            height: { value: HEADER },
            fill: { value: ground },
          },
        },
      },
      {
        type: 'text',
        from: { data: 'headers' },
        encode: {
          update: {
            x: { signal: `lefts[datum.column] + ${ICON.room}` },
            y: pinned(46),
            text: { field: 'text' },
            baseline: { value: 'middle' },
            font: { value: FONT },
            fontSize: { value: 16 },
            fontWeight: { value: 600 },
            fill: { value: ink },
          },
        },
      },
      {
        type: 'path',
        from: { data: 'headers' },
        encode: {
          update: {
            x: { signal: 'lefts[datum.column]' },
            y: pinned(46 - ICON.side / 2),
            path: { field: 'icon' },
            stroke: { value: ink },
            strokeWidth: { value: 1.5 },
          },
        },
      },
      {
        type: 'rule',
        from: { data: 'legend' },
        encode: {
          update: {
            x: { signal: 'datum.i * 210' },
            x2: { signal: 'datum.i * 210 + 28' },
            y: pinned(10),
            stroke: { field: 'color' },
            strokeWidth: { field: 'width' },
            strokeDash: { field: 'dash' },
          },
        },
      },
      {
        type: 'text',
        from: { data: 'legend' },
        encode: {
          update: {
            x: { signal: 'datum.i * 210 + 36' },
            y: pinned(10),
            text: { field: 'text' },
            baseline: { value: 'middle' },
            font: { value: FONT },
            fontSize: { value: 13 },
            fill: { value: ink },
          },
        },
      },
      {
        type: 'text',
        interactive: false,
        encode: {
          update: {
            x: { signal: 'width / 2' },
            y: { signal: 'height / 2' },
            text: { signal: `data('dataset').length ? '' : ${JSON.stringify(labels.powerBi.emptyGraph)}` },
            align: { value: 'center' },
            font: { value: FONT },
            fontSize: { value: 16 },
            fill: { value: ink },
          },
        },
      },
    ],
  };
}
