/** Assez petit pour les graphes courants, sans les réduire à un point. */
const MIN_ZOOM = 0.05;

interface Size {
  w: number;
  h: number;
}

/** Zoom le plus faible à permettre : celui qui montre tout le graphe, quand `MIN_ZOOM` n'y suffit pas. */
export function lowestZoom(graph: Size, frame: Size): number {
  // Cadre pas encore affiché, ou plus petit que ses marges : rien à mesurer.
  if (frame.w <= 0 || frame.h <= 0) return MIN_ZOOM;
  return Math.min(MIN_ZOOM, frame.w / graph.w, frame.h / graph.h);
}

/**
 * Déplacement qui amène un point au milieu du cadre, ou aussi près que possible : au bord du graphe, le cadre montrerait
 * surtout du vide. Un graphe plus petit que le cadre est centré en entier.
 */
export function panTo(
  point: { x: number; y: number },
  graph: { x1: number; y1: number; x2: number; y2: number },
  zoom: number,
  frame: Size,
  margin: number,
): { x: number; y: number } {
  const along = (at: number, start: number, end: number, size: number) => {
    const first = margin - start * zoom;
    const last = size - margin - end * zoom;
    return last >= first ? (first + last) / 2 : Math.min(first, Math.max(last, size / 2 - at * zoom));
  };
  return { x: along(point.x, graph.x1, graph.x2, frame.w), y: along(point.y, graph.y1, graph.y2, frame.h) };
}
