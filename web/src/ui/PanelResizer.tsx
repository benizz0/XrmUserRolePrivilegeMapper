import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { labels } from '../labels';

export const PANEL_WIDTH = 420;
const PANEL_MIN = 320;
const GRAPH_MIN = 320;
const KEY_STEP = 20;

/** Largeur CSS du panneau : une fenêtre rétrécie le réduit avant le graphe, et rend la largeur choisie en s'élargissant. */
export const panelWidth = (width: number): string => `min(${width}px, 100% - ${GRAPH_MIN}px)`;

interface Props {
  /** Élément réglé, pour les lecteurs d'écran. */
  controls: string;
  width: number;
  /** Un panneau ouvert à gauche du graphe prend de la place sans que la fenêtre change de taille. */
  beside: boolean;
  onResize(width: number): void;
}

/** Séparateur à gauche du panneau de détail : se tire, ou se déplace avec les flèches, Début et Fin. */
export function PanelResizer({ controls, width, beside, onResize }: Props) {
  const separator = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [max, setMax] = useState(width);

  useLayoutEffect(() => {
    const measure = () => setMax(Math.max(PANEL_MIN, separator.current!.parentElement!.clientWidth - GRAPH_MIN));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [beside]);

  const shown = Math.min(width, max);
  const resize = (wanted: number) => {
    const next = Math.round(Math.min(max, Math.max(PANEL_MIN, wanted)));
    if (next !== shown) onResize(next);
  };
  const endDrag = () => (drag.current = null);
  return (
    <div
      class="resizer"
      ref={separator}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={labels.details.width}
      aria-controls={controls}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={max}
      aria-valuenow={shown}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width: shown };
      }}
      onPointerMove={(e) => drag.current && resize(drag.current.width + drag.current.x - e.clientX)}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={(e) => {
        // Alt + flèche gauche reste la page précédente du navigateur.
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const wanted = { ArrowLeft: shown + KEY_STEP, ArrowRight: shown - KEY_STEP, Home: PANEL_MIN, End: max }[e.key];
        if (wanted === undefined) return;
        e.preventDefault();
        resize(wanted);
      }}
    />
  );
}
