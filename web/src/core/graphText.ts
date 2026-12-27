import { labels } from '../labels';
import type { AccessGraph, GraphEdge, GraphNode, NodeKind } from './graph';
import { COLUMNS } from './layout';
import { escapeXml } from './xml';

/** Ce que le noyau ne décide pas : libellés et couleurs viennent de l'interface. */
export interface GraphStyle {
  title: string;
  kindLabels: Record<NodeKind, string>;
  kindColors: Record<NodeKind, string>;
  /** Cadre où l'écran range le nœud : une division, une catégorie. */
  group(node: GraphNode): { id: string; label: string } | null;
  edge(edge: GraphEdge): { label: string; color: string; width: number };
}

/** Les nœuds sont écrits dans l'ordre où ils arrivent : celui de l'écran. */
type Writer = (graph: AccessGraph, style: GraphStyle) => string;

/** Ces formats n'ont pas de légende : ce que l'écran montre par un contour est écrit dans le nom. */
const nameOf = ({ label, rightsFrom }: GraphNode): string => 
  rightsFrom ? labels.export.withRightsFrom(label, rightsFrom) : label;

const code = (char: string): number => char.codePointAt(0)!;
const oneLine = (text: string): string => text.replace(/\p{Cc}+/gu, ' ');

/** Identifiants courts : ceux de Dataverse contiennent des caractères réservés par ces langages. */
function shortIds(graph: AccessGraph): Map<string, string> {
  return new Map(graph.nodes.map((node, i) => [node.id, `n${i + 1}`]));
}

/** Nœuds d'une famille découpés par cadre. L'ordre reçu garde déjà chaque cadre d'un seul tenant. */
function sections(nodes: GraphNode[], style: GraphStyle): { label: string | null; nodes: GraphNode[] }[] {
  const found = new Map<string | null, { label: string | null; nodes: GraphNode[] }>();
  for (const node of nodes) {
    const group = style.group(node);
    const id = group?.id ?? null;
    if (!found.has(id)) found.set(id, { label: group?.label ?? null, nodes: [] });
    found.get(id)!.nodes.push(node);
  }
  return [...found.values()];
}

interface Family {
  kind: NodeKind;
  nodes: GraphNode[];
}

const columns = (graph: AccessGraph): Family[][] =>
  COLUMNS.map((kinds) =>
    kinds.map((kind) => ({ kind, nodes: graph.nodes.filter((n) => n.kind === kind) })).filter((f) => f.nodes.length > 0),
  ).filter((c) => c.length > 0);
const families = (graph: AccessGraph): Family[] => columns(graph).flat();

const plantUml: Writer = (graph, style) => {
  // Un nom peut contenir du balisage (`__`, `//`, `<b>`) ou une directive (`!`, `$`) : tout signe douteux est codé.
  // Les accents aussi : PlantUML lit le fichier dans l'encodage du poste, et une marque UTF-8 n'y change rien.
  const text = (value: string) =>
    oneLine(value).replace(/[^A-Za-z0-9 ,.:()'_-]|_(?=_)|-(?=-)/gu, (c) => `<U+${code(c).toString(16).toUpperCase().padStart(4, '0')}>`);
  const ids = shortIds(graph);
  const lines = ['@startuml', `title ${text(style.title)}`, 'left to right direction', 'skinparam shadowing false'];
  // Le moteur range les éléments à sa guise. Seule une chaîne de liens cachés impose l'ordre, et seulement hors d'un
  // cadre `package` : le nom de la famille est donc le premier maillon de sa colonne, et celui d'un groupe précède ses
  // éléments.
  for (const column of columns(graph)) {
    const chain: string[] = [];
    for (const { kind, nodes } of column) {
      const title = `title_${kind}`;
      lines.push(`label "<b>${text(style.kindLabels[kind])}" as ${title}`);
      chain.push(title);
      for (const [i, section] of sections(nodes, style).entries()) {
        if (section.label !== null) {
          lines.push(`label "<i>${text(section.label)}" as ${title}_${i + 1}`);
          chain.push(`${title}_${i + 1}`);
        }
        for (const node of section.nodes) {
          lines.push(`rectangle "${text(nameOf(node))}" as ${ids.get(node.id)} #white;line:${style.kindColors[kind].slice(1)}`);
          chain.push(ids.get(node.id)!);
        }
      }
    }
    for (const [i, id] of chain.slice(1).entries()) lines.push(`${chain[i]} -[hidden]right- ${id}`);
  }
  const row = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const column = new Map(columns(graph).flatMap((c, i) => c.flatMap((f) => f.nodes.map((n) => [n.id, i]))));
  for (const edge of graph.edges) {
    const { label, color, width } = style.edge(edge);
    // Sans direction ni longueur, un lien sort ses éléments de leur colonne : `right` veut dire « plus bas », et un
    // tiret de plus saute une colonne (une personne reliée à un rôle sans passer par une équipe).
    const side = row.get(edge.target)! < row.get(edge.source)! ? 'left' : 'right';
    const dashes = '-'.repeat(Math.max(1, column.get(edge.target)! - column.get(edge.source)!));
    // PlantUML refuse une épaisseur décimale.
    const arrow =
      edge.kind === 'hierarchy'
        ? `.[${color}]${side}.>`
        : edge.kind === 'link'
          ? `~[${color}]${side}~`
          : `-[${color},thickness=${Math.round(width)}]${dashes}>`;
    lines.push(`${ids.get(edge.source)} ${arrow} ${ids.get(edge.target)}${label && ` : ${text(label)}`}`);
  }
  return [...lines, '@enduml', ''].join('\n');
};

const mermaid: Writer = (graph, style) => {
  // Le point et le tiret initial évitent qu'un nom comme « 1. Ventes » soit lu comme une liste.
  const text = (value: string) => oneLine(value).replace(/[^\p{L}\p{N} ,:()'-]|^-/gu, (c) => `#${code(c)};`);
  const ids = shortIds(graph);
  const lines = ['---', `title: ${JSON.stringify(oneLine(style.title))}`, '---', 'flowchart LR'];
  for (const { kind, nodes } of families(graph)) {
    lines.push(`  subgraph ${kind}s["${text(style.kindLabels[kind])}"]`);
    for (const [i, section] of sections(nodes, style).entries()) {
      if (section.label !== null) lines.push(`    subgraph ${kind}s_${i + 1}["${text(section.label)}"]`);
      for (const node of section.nodes) lines.push(`    ${ids.get(node.id)}["${text(nameOf(node))}"]`);
      if (section.label !== null) lines.push('    end');
    }
    lines.push('  end');
    lines.push(`  classDef ${kind} fill:#ffffff,stroke:${style.kindColors[kind]},color:#191919`);
    lines.push(`  class ${nodes.map((n) => ids.get(n.id)).join(',')} ${kind}`);
  }
  const styles: string[] = [];
  graph.edges.forEach((edge, i) => {
    const { label, color, width } = style.edge(edge);
    const arrow = edge.kind === 'hierarchy' ? '-.->' : edge.kind === 'link' ? '-.-' : '-->';
    lines.push(`  ${ids.get(edge.source)} ${arrow}${label && `|"${text(label)}"|`} ${ids.get(edge.target)}`);
    styles.push(`  linkStyle ${i} stroke:${color},stroke-width:${width}px`);
  });
  return [...lines, ...styles, ''].join('\n');
};

const dot: Writer = (graph, style) => {
  const text = (value: string) =>
    `"${oneLine(value).replace(/&/g, '&amp;').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const ids = shortIds(graph);
  const lines = [
    'digraph acces {',
    `  graph [charset="UTF-8", rankdir=LR, ranksep=2, labelloc=t, label=${text(style.title)}, fontname="Segoe UI"];`,
    '  node [shape=box, style="rounded,filled", fillcolor=white, fontname="Segoe UI"];',
    '  edge [fontname="Segoe UI", fontsize=9];',
  ];
  for (const { kind, nodes } of families(graph)) {
    lines.push(`  subgraph cluster_${kind} {`, `    label=${text(style.kindLabels[kind])};`);
    for (const [i, section] of sections(nodes, style).entries()) {
      if (section.label !== null) lines.push(`    subgraph cluster_${kind}_${i + 1} {`, `    label=${text(section.label)};`);
      for (const node of section.nodes) {
        lines.push(`    ${ids.get(node.id)} [label=${text(nameOf(node))}, color="${style.kindColors[kind]}"];`);
      }
      if (section.label !== null) lines.push('    }');
    }
    lines.push('  }');
  }
  const extras: Partial<Record<GraphEdge['kind'], string>> = {
    hierarchy: ', style=dashed, constraint=false',
    link: ', style=dotted, dir=none, constraint=false',
  };
  for (const edge of graph.edges) {
    const { label, color, width } = style.edge(edge);
    const extra = extras[edge.kind] ?? '';
    lines.push(
      `  ${ids.get(edge.source)} -> ${ids.get(edge.target)} [label=${text(label)}, color="${color}", penwidth=${width}${extra}];`,
    );
  }
  // Sans cela, Graphviz range les éléments à sa guise. Dans les `cluster`, la contrainte serait ignorée.
  for (const column of columns(graph)) {
    const chain = column.flatMap((f) => f.nodes.map((n) => ids.get(n.id)));
    if (chain.length > 1) lines.push(`  { rank=same; edge [style=invis]; ${chain.join(' -> ')}; }`);
  }
  return [...lines, '}', ''].join('\n');
};

const graphMl: Writer = (graph, style) => {
  const text = (value: string) => escapeXml(oneLine(value));
  const ids = shortIds(graph);
  const data = (key: string, value: string) => `<data key="${key}">${text(value)}</data>`;
  const keys = [
    ['node', 'label'],
    ['node', 'type'],
    ['node', 'group'],
    ['edge', 'access'],
    ['edge', 'link'],
  ].map(([target, name]) => `  <key id="${name}" for="${target}" attr.name="${name}" attr.type="string"/>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
    `  <desc>${text(style.title)}</desc>`,
    ...keys,
    '  <graph id="acces" edgedefault="directed">',
    ...families(graph).flatMap(({ kind, nodes }) =>
      nodes.map((n) => {
        const group = style.group(n);
        const values = [data('label', nameOf(n)), data('type', style.kindLabels[kind]), group && data('group', group.label)];
        return `    <node id="${ids.get(n.id)}">${values.filter(Boolean).join('')}</node>`;
      }),
    ),
    ...graph.edges.map(
      (e, i) =>
        `    <edge id="e${i + 1}" source="${ids.get(e.source)}" target="${ids.get(e.target)}">` +
        `${data('access', style.edge(e).label)}${data('link', e.kind)}</edge>`,
    ),
    '  </graph>',
    '</graphml>',
    '',
  ].join('\n');
};

export const TEXT_FORMATS: readonly { label: string; extension: string; write: Writer }[] = [
  { label: 'PlantUML', extension: 'puml', write: plantUml },
  { label: 'Mermaid', extension: 'mmd', write: mermaid },
  { label: 'Graphviz DOT', extension: 'dot', write: dot },
  { label: 'GraphML', extension: 'graphml', write: graphMl },
];
