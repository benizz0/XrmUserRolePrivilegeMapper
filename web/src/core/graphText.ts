import type { AccessGraph, GraphEdge, GraphNode, NodeKind } from './graph';
import { KIND_ORDER } from './layout';
import { escapeXml } from './xml';

/** Ce que le noyau ne décide pas : libellés et couleurs viennent de l'interface. */
export interface GraphStyle {
  title: string;
  kindLabels: Record<NodeKind, string>;
  kindColors: Record<NodeKind, string>;
  edge(edge: GraphEdge): { label: string; color: string; width: number };
}

type Writer = (graph: AccessGraph, style: GraphStyle) => string;

const code = (char: string): number => char.codePointAt(0)!;
const oneLine = (text: string): string => text.replace(/\p{Cc}+/gu, ' ');

/** Identifiants courts : ceux de Dataverse contiennent des caractères réservés par ces langages. */
function shortIds(graph: AccessGraph): Map<string, string> {
  return new Map(graph.nodes.map((node, i) => [node.id, `n${i + 1}`]));
}

function families(graph: AccessGraph): { kind: NodeKind; nodes: GraphNode[] }[] {
  return KIND_ORDER.map((kind) => ({
    kind,
    nodes: graph.nodes.filter((n) => n.kind === kind).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
  })).filter((f) => f.nodes.length > 0);
}

const plantUml: Writer = (graph, style) => {
  // Un nom peut contenir du balisage (`__`, `//`, `<b>`) ou une directive (`!`, `$`) : tout signe douteux est codé.
  // Les accents aussi : PlantUML lit le fichier dans l'encodage du poste, et une marque UTF-8 n'y change rien.
  const text = (value: string) =>
    oneLine(value).replace(/[^A-Za-z0-9 ,.:()'_-]|_(?=_)|-(?=-)/gu, (c) => `<U+${code(c).toString(16).toUpperCase().padStart(4, '0')}>`);
  const ids = shortIds(graph);
  const lines = ['@startuml', `title ${text(style.title)}`, 'left to right direction', 'skinparam shadowing false'];
  for (const { kind, nodes } of families(graph)) {
    lines.push(`package "${text(style.kindLabels[kind])}" {`);
    for (const node of nodes) lines.push(`  rectangle "${text(node.label)}" as ${ids.get(node.id)} #white;line:${style.kindColors[kind].slice(1)}`);
    lines.push('}');
  }
  for (const edge of graph.edges) {
    const { label, color, width } = style.edge(edge);
    // PlantUML refuse une épaisseur décimale.
    const arrow = edge.kind === 'hierarchy' ? `.[${color}].>` : `-[${color},thickness=${Math.round(width)}]->`;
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
    for (const node of nodes) lines.push(`    ${ids.get(node.id)}["${text(node.label)}"]`);
    lines.push('  end');
    lines.push(`  classDef ${kind} fill:#ffffff,stroke:${style.kindColors[kind]},color:#191919`);
    lines.push(`  class ${nodes.map((n) => ids.get(n.id)).join(',')} ${kind}`);
  }
  const styles: string[] = [];
  graph.edges.forEach((edge, i) => {
    const { label, color, width } = style.edge(edge);
    const arrow = edge.kind === 'hierarchy' ? '-.->' : '-->';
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
    for (const node of nodes) lines.push(`    ${ids.get(node.id)} [label=${text(node.label)}, color="${style.kindColors[kind]}"];`);
    lines.push('  }');
  }
  for (const edge of graph.edges) {
    const { label, color, width } = style.edge(edge);
    const extra = edge.kind === 'hierarchy' ? ', style=dashed, constraint=false' : '';
    lines.push(
      `  ${ids.get(edge.source)} -> ${ids.get(edge.target)} [label=${text(label)}, color="${color}", penwidth=${width}${extra}];`,
    );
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
      nodes.map((n) => `    <node id="${ids.get(n.id)}">${data('label', n.label)}${data('type', style.kindLabels[kind])}</node>`),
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
