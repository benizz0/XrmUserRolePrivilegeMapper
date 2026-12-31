import { labels } from '../labels';
import type { NodeKind } from './graph';
import { NODE_HEIGHT } from './layout';
import { Depth } from './model';

/** Couleurs et épaisseurs viennent de l'interface, comme pour les autres exports. */
export interface PowerBiStyle {
  kindColors: Record<NodeKind, string>;
  depthColors: Record<Depth, string>;
  depthWidths: Record<Depth, number>;
}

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
/** Attribution d'un rôle, appartenance à une équipe : aucune portée à montrer. */
const PLAIN = '#b5b5b5';
const INK = '#191919';
/** Légende, puis titres des colonnes. Ils suivent le défilement : au-delà d'une vingtaine de personnes, il faut défiler. */
const HEADER = 64;
const PADDING = 8;
const ROW = NODE_HEIGHT + 10;
/** Largeur d'une boîte, d'après le nom le plus long de sa colonne : Vega ne sait pas mesurer un texte ici. */
const BOX = { min: 150, max: 300, perLetter: 6.4, margin: 24 };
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
const LIT_LINK = `!hovered || ${ON_PATH}`;
const LIT_NODE = "!hovered || indata('path', 'SourceKey', datum.key) || indata('path', 'TargetKey', datum.key)";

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
export function graphSpec({ kindColors, depthColors, depthWidths }: PowerBiStyle): object {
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
      { type: 'formula', as: 'letters', expr: 'length(datum.label)' },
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
    color: kindColors[kind],
  }));
  const wished = (i: number) =>
    `(data('column${i}').length ? clamp(data('column${i}')[0].longest * ${BOX.perLetter} + ${BOX.margin}, ${BOX.min}, ${BOX.max}) : ${BOX.min})`;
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
      { name: 'placed', source: ['column0', 'column1', 'column2', 'column3'] },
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
            stroke: { signal: byRank(SCOPES.map((s) => depthColors[s.depth]), `'${PLAIN}'`) },
            strokeWidth: { signal: byRank(SCOPES.map((s) => depthWidths[s.depth]), '1.25') },
            strokeDash: { signal: byRank(DASHES, '[1, 0]') },
            strokeOpacity: { signal: `${LIT_LINK} ? 0.85 : 0.08` },
            tooltip: { signal: "datum.SourceName + ' > ' + datum.TargetName + (datum.Rights ? ' : ' + datum.Rights : '')" },
          },
        },
      },
      {
        name: 'box',
        type: 'rect',
        from: { data: 'placed' },
        encode: {
          update: {
            x: { signal: 'lefts[datum.column]' },
            y: { signal: `${HEADER} + datum.place * rows - ${NODE_HEIGHT / 2}` },
            width: { signal: 'boxes[datum.column]' },
            height: { value: NODE_HEIGHT },
            cornerRadius: { value: 5 },
            fill: { value: '#ffffff' },
            // La forme de la clé distingue un privilège divers d'une entité, dans la même colonne.
            stroke: {
              signal: `indexof(datum.key, 'privilege:') === 0 ? '${kindColors.privilege}' : ${JSON.stringify(COLUMNS.map((k) => kindColors[k]))}[datum.column]`,
            },
            strokeWidth: { signal: 'datum.key === hovered ? 2.5 : 1.25' },
            opacity: { signal: `${LIT_NODE} ? 1 : 0.25` },
            tooltip: { field: 'label' },
          },
        },
      },
      {
        type: 'text',
        interactive: false,
        from: { data: 'placed' },
        encode: {
          update: {
            x: { signal: 'lefts[datum.column] + 10' },
            y: { signal: `${HEADER} + datum.place * rows` },
            text: { field: 'label' },
            limit: { signal: 'boxes[datum.column] - 20' },
            opacity: { signal: `${LIT_NODE} ? 1 : 0.25` },
            baseline: { value: 'middle' },
            font: { value: 'Segoe UI' },
            fontSize: { value: 12 },
            fill: { value: INK },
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
            fill: { value: '#ffffff' },
          },
        },
      },
      {
        type: 'text',
        from: { data: 'headers' },
        encode: {
          update: {
            x: { signal: 'lefts[datum.column]' },
            y: pinned(42),
            text: { field: 'text' },
            font: { value: 'Segoe UI' },
            fontSize: { value: 14 },
            fontWeight: { value: 'bold' },
            fill: { value: INK },
          },
        },
      },
      {
        // La couleur de la colonne est ici, pas dans son titre : celles des équipes et des rôles sont trop claires pour un texte.
        type: 'rect',
        from: { data: 'headers' },
        encode: {
          update: {
            x: { signal: 'lefts[datum.column]' },
            y: pinned(48),
            width: { signal: 'boxes[datum.column]' },
            height: { value: 3 },
            fill: { field: 'color' },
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
            font: { value: 'Segoe UI' },
            fontSize: { value: 12 },
            fill: { value: INK },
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
            font: { value: 'Segoe UI' },
            fontSize: { value: 16 },
            fill: { value: INK },
          },
        },
      },
    ],
  };
}
