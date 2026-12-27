import type { Arrangement } from './arrangement';
import type { AccessGraph, GraphNode, NodeKind } from './graph';

export const NODE_WIDTH = 190;
export const NODE_HEIGHT = 28;
const ROW = NODE_HEIGHT + 10;
const SUBCOLUMN = NODE_WIDTH + 24;
const GROUP_GAP = 46;
/** Entre deux familles d'une même colonne : laisse la place du second titre. */
const SECTION_GAP = 100;
const SWEEPS = 6;

/** Une colonne empile une ou plusieurs familles : les privilèges sans table passent sous les entités. */
export const COLUMNS: readonly (readonly NodeKind[])[] = [['user'], ['team'], ['role'], ['entity', 'privilege']];

/** Réglages de la personne. Comme le reste de la disposition, ils ne changent que le dessin. */
export interface Spacing {
  /** Entre deux colonnes. */
  columnGap: number;
  /**
   * Au-delà, une famille se replie sur plusieurs sous-colonnes. Ce n'est pas un maximum strict : le nombre de
   * sous-colonnes vient de toute la famille, puis chaque groupe s'y répartit et garde au moins une ligne.
   */
  maxRows: number;
}

export const DEFAULT_SPACING: Spacing = { columnGap: 130, maxRows: 24 };

/** Le plus petit écart laisse la place des cadres de groupe et reste plus large qu'entre deux sous-colonnes. */
export const SPACING_LIMITS: Record<keyof Spacing, { min: number; max: number; step: number }> = {
  columnGap: { min: 60, max: 400, step: 10 },
  maxRows: { min: 5, max: 60, step: 1 },
};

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
 * celui choisi à la main, puis les liens entre entités, puis celui qui limite les croisements d'arêtes.
 *
 * `airy` : chaque colonne prend la hauteur de la plus haute, sa place libre répartie également entre ses lignes.
 */
export function layoutColumns(
  graph: AccessGraph,
  arrangement: Arrangement,
  airy = false,
  { columnGap, maxRows }: Spacing = DEFAULT_SPACING,
): Layout {
  const chosen = new Map(
    graph.nodes.map((n) => [n.id, { group: arrangement.group(n)?.rank ?? Infinity, own: arrangement.rank(n) }]),
  );
  const byChoice = (a: GraphNode, b: GraphNode) => {
    const [first, second] = [chosen.get(a.id)!, chosen.get(b.id)!];
    return compare(first.group, second.group) || compare(first.own, second.own);
  };
  const neighbours = new Map<string, string[]>(graph.nodes.map((n) => [n.id, []]));
  const followers = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.kind === 'link') {
      const [main, linked] = [chosen.get(edge.source)!, chosen.get(edge.target)!];
      if (main.group !== linked.group || linked.own !== Infinity) continue;
      followers.set(edge.source, (followers.get(edge.source) ?? new Set()).add(edge.target));
    }
    if (edge.kind === 'hierarchy' || edge.kind === 'link') continue;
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
      column.forEach((section, i) => {
        section.sort((a, b) => byChoice(a, b) || weight.get(a.id)! - weight.get(b.id)!);
        column[i] = afterMain(section, followers);
      });
      setRanks(column);
    }
  }

  const positions = new Map<string, Point>();
  const headers: Layout['headers'] = [];
  const measured = columns.filter((column) => column.length > 0).map((column) => measure(column, arrangement, maxRows));
  const tallest = Math.max(...measured.map((column) => column.height));
  let left = 0;
  for (const { sections, rowCount, height } of measured) {
    const shownHeight = airy ? tallest : height;
    const spare = (shownHeight - height) / rowCount;
    const pitch = ROW + spare;
    let top = -shownHeight / 2;
    sections.forEach(({ kind, blocks, width, rows }, s) => {
      // Les titres du haut s'alignent d'une colonne à l'autre. Le suivant reste près de sa famille : à mi-chemin, il
      // semblerait aussi bien appartenir à celle du dessus.
      const headerTop = s === 0 ? top : top + spare / 2;
      headers.push({ kind, x: left + ((width - 1) * SUBCOLUMN) / 2, y: headerTop - 56 });
      blocks.forEach((block, b) => {
        block.forEach((node, i) => {
          positions.set(node.id, {
            x: left + Math.floor(i / rows[b]!) * SUBCOLUMN,
            y: top + (i % rows[b]!) * pitch + pitch / 2,
          });
        });
        top += rows[b]! * pitch + (b < blocks.length - 1 ? GROUP_GAP : SECTION_GAP);
      });
    });
    left += (Math.max(...sections.map((s) => s.width)) - 1) * SUBCOLUMN + NODE_WIDTH + columnGap;
  }
  return { positions, headers };
}

/** Hauteur d'une colonne tassée, et nombre de lignes entre lesquelles répartir une place libre. */
function measure(column: GraphNode[][], arrangement: Arrangement, maxRows: number) {
  const sections = column.map((nodes) => {
    const blocks = splitGroups(nodes, arrangement);
    const width = Math.max(1, Math.ceil(nodes.length / maxRows));
    return { kind: nodes[0]!.kind, blocks, width, rows: blocks.map((block) => Math.ceil(block.length / width)) };
  });
  const rowCount = sections.flatMap((s) => s.rows).reduce((sum, r) => sum + r, 0);
  const groupGaps = sections.reduce((sum, s) => sum + s.blocks.length - 1, 0);
  const height = rowCount * ROW + groupGaps * GROUP_GAP + (sections.length - 1) * SECTION_GAP;
  return { sections, rowCount, height };
}

/** Place chaque entité liée à la suite de sa principale, de la première affichée si elle en a plusieurs. */
function afterMain(section: GraphNode[], followers: Map<string, Set<string>>): GraphNode[] {
  const following = new Set([...followers.values()].flatMap((ids) => [...ids]));
  const placed = new Set<GraphNode>();
  const place = (node: GraphNode) => {
    if (placed.has(node)) return;
    placed.add(node);
    const next = followers.get(node.id);
    if (next) section.filter((n) => next.has(n.id)).forEach(place);
  };
  section.filter((n) => !following.has(n.id)).forEach(place);
  // Il reste des entités liées en boucle : aucune n'est la principale des autres.
  section.forEach(place);
  return [...placed];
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
