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
