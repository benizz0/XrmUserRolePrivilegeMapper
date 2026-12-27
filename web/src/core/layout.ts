import type { Arrangement } from './arrangement';
import type { AccessGraph, GraphNode, NodeKind } from './graph';

export const NODE_WIDTH = 190;
export const NODE_HEIGHT = 28;
const ROW = NODE_HEIGHT + 10;
const COLUMN_GAP = 130;
const SUBCOLUMN = NODE_WIDTH + 24;
const GROUP_GAP = 46;
/** Entre deux familles d'une même colonne : laisse la place du second titre. */
const SECTION_GAP = 100;
/** Au-delà, une colonne se replie sur plusieurs sous-colonnes. */
const MAX_ROWS = 24;
const SWEEPS = 6;

/** Une colonne empile une ou plusieurs familles : les privilèges sans table passent sous les entités. */
export const COLUMNS: readonly (readonly NodeKind[])[] = [['user'], ['team'], ['role'], ['entity', 'privilege']];

export interface Point {
  x: number;
  y: number;
}

export interface Layout {
  /** Dans l'ordre d'affichage : colonne par colonne, de haut en bas. Les exports le suivent. */
  positions: Map<string, Point>;
  /** Milieu horizontal et haut de chaque famille, pour les titres. */
  headers: { kind: NodeKind; x: number; y: number }[];
}

/**
 * Colonnes utilisateurs, équipes, rôles, entités et privilèges. Dans une famille : d'abord l'ordre des groupes, puis
 * celui choisi à la main, puis celui qui limite les croisements d'arêtes.
 */
export function layoutColumns(graph: AccessGraph, arrangement: Arrangement): Layout {
  const chosen = new Map(
    graph.nodes.map((n) => [n.id, { group: arrangement.group(n)?.rank ?? Infinity, own: arrangement.rank(n) }]),
  );
  const byChoice = (a: GraphNode, b: GraphNode) => {
    const [first, second] = [chosen.get(a.id)!, chosen.get(b.id)!];
    return compare(first.group, second.group) || compare(first.own, second.own);
  };
  const neighbours = new Map<string, string[]>(graph.nodes.map((n) => [n.id, []]));
  for (const edge of graph.edges) {
    if (edge.kind === 'hierarchy') continue;
    neighbours.get(edge.source)!.push(edge.target);
    neighbours.get(edge.target)!.push(edge.source);
  }
  const columns = COLUMNS.map((kinds) =>
    kinds
      .map((kind) =>
        graph.nodes
          .filter((n) => n.kind === kind)
          .sort((a, b) => byChoice(a, b) || a.label.localeCompare(b.label, undefined, { numeric: true })),
      )
      .filter((section) => section.length > 0),
  );
  const rank = new Map<string, number>();
  const setRanks = (sections: GraphNode[][]) =>
    sections.flat().forEach((node, i, all) => rank.set(node.id, all.length > 1 ? i / (all.length - 1) : 0.5));
  columns.forEach(setRanks);
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const order = sweep % 2 ? [...columns.keys()] : [...columns.keys()].reverse();
    for (const index of order) {
      const column = columns[index]!;
      const weight = new Map(
        column.flat().map((node) => {
          const linked = neighbours.get(node.id)!;
          const mean = linked.reduce((sum, id) => sum + rank.get(id)!, 0) / (linked.length || 1);
          return [node.id, linked.length ? mean : rank.get(node.id)!];
        }),
      );
      for (const section of column) section.sort((a, b) => byChoice(a, b) || weight.get(a.id)! - weight.get(b.id)!);
      setRanks(column);
    }
  }

  const positions = new Map<string, Point>();
  const headers: Layout['headers'] = [];
  let left = 0;
  for (const column of columns) {
    if (column.length === 0) continue;
    const sections = column.map((nodes) => {
      const blocks = splitGroups(nodes, arrangement);
      const width = Math.max(1, Math.ceil(nodes.length / MAX_ROWS));
      const rows = blocks.map((block) => Math.ceil(block.length / width));
      const height = rows.reduce((sum, r) => sum + r * ROW, 0) + (blocks.length - 1) * GROUP_GAP;
      return { kind: nodes[0]!.kind, blocks, width, rows, height };
    });
    const total = sections.reduce((sum, s) => sum + s.height, 0) + (sections.length - 1) * SECTION_GAP;
    let sectionTop = -total / 2;
    for (const { kind, blocks, width, rows, height } of sections) {
      let top = sectionTop;
      headers.push({ kind, x: left + ((width - 1) * SUBCOLUMN) / 2, y: top - 56 });
      blocks.forEach((block, b) => {
        block.forEach((node, i) => {
          positions.set(node.id, {
            x: left + Math.floor(i / rows[b]!) * SUBCOLUMN,
            y: top + (i % rows[b]!) * ROW + ROW / 2,
          });
        });
        top += rows[b]! * ROW + GROUP_GAP;
      });
      sectionTop += height + SECTION_GAP;
    }
    left += (Math.max(...sections.map((s) => s.width)) - 1) * SUBCOLUMN + NODE_WIDTH + COLUMN_GAP;
  }
  return { positions, headers };
}

/** Infinity - Infinity ne donne pas 0. */
const compare = (a: number, b: number): number => (a === b ? 0 : a - b);

/** Un groupe sans rang prend la place de son premier élément. */
function splitGroups(column: GraphNode[], arrangement: Arrangement): GraphNode[][] {
  const blocks = new Map<string | null, GraphNode[]>();
  for (const node of column) {
    const id = arrangement.group(node)?.id ?? null;
    const block = blocks.get(id);
    if (block) block.push(node);
    else blocks.set(id, [node]);
  }
  return [...blocks.values()];
}
