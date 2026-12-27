import type { AccessGraph, GraphNode, NodeKind } from './graph';

export const NODE_WIDTH = 190;
export const NODE_HEIGHT = 28;
const ROW = NODE_HEIGHT + 10;
const COLUMN_GAP = 130;
const SUBCOLUMN = NODE_WIDTH + 24;
const GROUP_GAP = 46;
/** Au-delà, une colonne se replie sur plusieurs sous-colonnes. */
const MAX_ROWS = 24;
const SWEEPS = 6;

export const COLUMN_ORDER: readonly NodeKind[] = ['user', 'team', 'role', 'entity'];

export interface Point {
  x: number;
  y: number;
}

export interface Layout {
  positions: Map<string, Point>;
  /** Milieu horizontal et haut de chaque colonne, pour les titres. */
  headers: { kind: NodeKind; x: number; y: number }[];
}

/** Colonnes utilisateurs, équipes, rôles, entités, ordonnées pour limiter les croisements d'arêtes. */
export function layoutColumns(graph: AccessGraph, groupByUnit: boolean): Layout {
  const neighbours = new Map<string, string[]>(graph.nodes.map((n) => [n.id, []]));
  for (const edge of graph.edges) {
    if (edge.kind === 'hierarchy') continue;
    neighbours.get(edge.source)!.push(edge.target);
    neighbours.get(edge.target)!.push(edge.source);
  }
  const columns = COLUMN_ORDER.map((kind) =>
    graph.nodes.filter((n) => n.kind === kind).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
  );
  const rank = new Map<string, number>();
  const setRanks = (column: GraphNode[]) =>
    column.forEach((node, i) => rank.set(node.id, column.length > 1 ? i / (column.length - 1) : 0.5));
  columns.forEach(setRanks);
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const order = sweep % 2 ? [...columns.keys()] : [...columns.keys()].reverse();
    for (const index of order) {
      const column = columns[index]!;
      const weight = new Map(
        column.map((node) => {
          const linked = neighbours.get(node.id)!;
          const mean = linked.reduce((sum, id) => sum + rank.get(id)!, 0) / (linked.length || 1);
          return [node.id, linked.length ? mean : rank.get(node.id)!];
        }),
      );
      column.sort((a, b) => weight.get(a.id)! - weight.get(b.id)!);
      setRanks(column);
    }
  }

  const positions = new Map<string, Point>();
  const headers: Layout['headers'] = [];
  let left = 0;
  columns.forEach((column, index) => {
    if (column.length === 0) return;
    const blocks = groupByUnit ? groupUnits(column) : [column];
    const width = Math.max(1, Math.ceil(column.length / MAX_ROWS));
    const rows = blocks.map((block) => Math.ceil(block.length / width));
    const height = rows.reduce((sum, r) => sum + r * ROW, 0) + (blocks.length - 1) * GROUP_GAP;
    let top = -height / 2;
    headers.push({ kind: COLUMN_ORDER[index]!, x: left + ((width - 1) * SUBCOLUMN) / 2, y: top - 56 });
    blocks.forEach((block, b) => {
      block.forEach((node, i) => {
        positions.set(node.id, {
          x: left + Math.floor(i / rows[b]!) * SUBCOLUMN,
          y: top + (i % rows[b]!) * ROW + ROW / 2,
        });
      });
      top += rows[b]! * ROW + GROUP_GAP;
    });
    left += (width - 1) * SUBCOLUMN + NODE_WIDTH + COLUMN_GAP;
  });
  return { positions, headers };
}

function groupUnits(column: GraphNode[]): GraphNode[][] {
  const groups = new Map<string | null, GraphNode[]>();
  for (const node of column) groups.set(node.businessUnitId, [...(groups.get(node.businessUnitId) ?? []), node]);
  return [...groups.values()];
}
