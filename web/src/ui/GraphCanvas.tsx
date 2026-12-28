import cytoscape from 'cytoscape';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { Arrangement } from '../core/arrangement';
import type { AccessGraph, Highlight } from '../core/graph';
import { NODE_HEIGHT, NODE_WIDTH, type Layout } from '../core/layout';
import { Depth, type Directory, type Verb } from '../core/model';
import { labels } from '../labels';
import { lowestZoom } from './graphZoom';
import { DEPTH_COLORS, DEPTH_WIDTHS, edgeDepth, edgeTooltip, KIND_COLORS, MARKS } from './labels';

interface Props {
  /** Remplie au montage : la page s'en sert pour exporter l'image. */
  cy: { current: cytoscape.Core | null };
  graph: AccessGraph;
  directory: Directory;
  arrangement: Arrangement;
  layout: Layout;
  /** Actions à montrer. Vide : toutes. */
  verbs: readonly Verb[];
  highlight: Highlight | null;
  /** Nœud à amener à l'écran ; un nouvel objet relance le mouvement. */
  target: { id: string } | null;
  /** Largeur choisie pour le panneau voisin. */
  panelWidth: number;
  onSelect(nodeId: string | null): void;
}

const HIERARCHY_BEND = 80;
/** Deux entités voisines sont reliées de près ; plus loin, l'arc s'écarte pour contourner celles d'entre elles. */
const linkBend = (distance: number): number => Math.min(HIERARCHY_BEND, distance / 2 + 8);
const FIT_PADDING = 30;

/** À appeler avant de cadrer tout le graphe : Cytoscape s'arrête au zoom minimal, même si une partie dépasse. */
function allowWholeGraph(instance: cytoscape.Core): void {
  const frame = { w: instance.width() - 2 * FIT_PADDING, h: instance.height() - 2 * FIT_PADDING };
  instance.minZoom(lowestZoom(instance.elements().boundingBox(), frame));
}
function fitWholeGraph(instance: cytoscape.Core): void {
  allowWholeGraph(instance);
  instance.fit(undefined, FIT_PADDING);
}

const STYLE: cytoscape.StylesheetJson = [
  {
    selector: 'node[kind]',
    style: {
      shape: 'round-rectangle',
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      'background-color': '#ffffff',
      'border-width': 1.5,
      'border-color': 'data(color)',
      label: 'data(label)',
      color: '#191919',
      'font-family': 'system-ui, "Segoe UI", sans-serif',
      'font-size': 12,
      'text-valign': 'center',
      'text-halign': 'center',
      'text-wrap': 'ellipsis',
      'text-max-width': `${NODE_WIDTH - 16}px`,
    },
  },
  { selector: 'node[?group]', style: { 'border-style': 'double', 'border-width': 4, 'font-weight': 600 } },
  {
    selector: 'node[?rightsFrom]',
    style: { 'border-style': 'dashed', 'border-dash-pattern': [...MARKS.rightsFrom.dash] },
  },
  {
    selector: 'node.group',
    style: {
      shape: 'round-rectangle',
      'background-color': '#eef1f5',
      'background-opacity': 0.7,
      'border-width': 0,
      padding: '10px',
      label: 'data(label)',
      color: '#555555',
      'font-size': 11,
      'text-valign': 'top',
      'text-halign': 'center',
      'text-margin-y': -2,
      events: 'no',
    },
  },
  {
    selector: 'node.header',
    style: {
      width: 1,
      height: 1,
      'background-opacity': 0,
      label: 'data(label)',
      color: '#191919',
      'font-size': 15,
      'font-weight': 600,
      'text-valign': 'center',
      'text-halign': 'center',
      events: 'no',
    },
  },
  {
    selector: 'edge',
    style: {
      'curve-style': 'bezier',
      width: 'data(width)',
      'line-color': 'data(color)',
      'line-opacity': 0.75,
      'target-arrow-shape': 'none',
    },
  },
  {
    selector: 'edge.columns',
    style: {
      'curve-style': 'unbundled-bezier',
      'control-point-distances': '0',
      'control-point-weights': '0.5',
      'source-endpoint': '90deg',
      'target-endpoint': '270deg',
    },
  },
  {
    selector: 'edge[kind = "hierarchy"]',
    style: {
      'line-style': 'dashed',
      'line-color': '#666666',
      'line-opacity': 0.35,
      'target-arrow-shape': 'triangle',
      'target-arrow-color': '#666666',
      width: 1.25,
    },
  },
  {
    selector: 'edge.arc',
    style: {
      'curve-style': 'unbundled-bezier',
      // Absent des types de Cytoscape : mesure la courbure depuis le bord des nœuds, pas depuis leur centre.
      'edge-distances': 'endpoints' as 'intersection',
      'control-point-distances': 'data(bend)',
      'control-point-weights': 0.5,
      'source-endpoint': '270deg',
      'target-endpoint': '270deg',
    },
  },
  {
    selector: 'edge[kind = "link"]',
    style: {
      'line-style': 'dashed',
      'line-dash-pattern': [...MARKS.link.dash],
      'line-color': MARKS.link.color,
      'line-opacity': 0.7,
      width: MARKS.link.width,
      'source-endpoint': '90deg',
      'target-endpoint': '90deg',
    },
  },
  { selector: '.faded', style: { opacity: 0.1 } },
  { selector: 'edge.lit', style: { 'line-opacity': 1, 'z-index': 10 } },
  { selector: 'node.focus', style: { 'background-color': '#fff3c4' } },
  { selector: '.off', style: { display: 'none' } },
];

export function GraphCanvas(props: Props) {
  const { cy, graph, directory, arrangement, layout, verbs, highlight, target, panelWidth, onSelect } = props;
  const container = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  /** Vrai tant que l'utilisateur n'a ni déplacé la vue ni réglé le panneau : le graphe suit alors la taille du cadre. */
  const fitted = useRef(true);
  // Régler le panneau garde la position et le zoom. Fait pendant le rendu, donc avant que le cadre change de taille.
  const lastPanelWidth = useRef(panelWidth);
  if (lastPanelWidth.current !== panelWidth) {
    lastPanelWidth.current = panelWidth;
    fitted.current = false;
  }
  const drawn = useRef(directory);
  const select = useRef(onSelect);
  select.current = onSelect;
  const unitNames = useMemo(() => new Map(directory.businessUnits.map((b) => [b.id, b.name])), [directory]);

  useEffect(() => {
    const instance = cytoscape({
      container: container.current,
      style: STYLE,
      maxZoom: 2.5,
      autoungrabify: false,
      boxSelectionEnabled: false,
    });
    cy.current = instance;
    instance.on('tap', (event) => {
      if (event.target === instance) select.current(null);
      else if (event.target.isNode() && event.target.data('kind')) select.current(event.target.id());
    });
    const hide = () => (tooltip.current!.hidden = true);
    instance.on('mouseover', 'node[kind], edge', (event) => {
      const text = event.target.data('tooltip') as string | undefined;
      if (!text) return;
      const { x, y } = event.renderedPosition;
      tooltip.current!.textContent = text;
      tooltip.current!.style.transform = `translate(${x + 12}px, ${y + 12}px)`;
      tooltip.current!.hidden = false;
    });
    instance.on('mouseout', 'node, edge', hide);
    instance.on('viewport', hide);
    instance.on('dragpan scrollzoom pinchzoom', () => (fitted.current = false));
    const observer = new ResizeObserver(() => {
      instance.resize();
      if (fitted.current) fitWholeGraph(instance);
    });
    observer.observe(container.current!);
    return () => {
      observer.disconnect();
      instance.destroy();
      cy.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = cy.current!;
    const { positions, headers } = layout;
    const elements: cytoscape.ElementDefinition[] = [];
    const parents = new Set<string>();
    for (const node of graph.nodes) {
      const group = arrangement.group(node);
      const parent = group ? `group:${node.kind}:${group.id}` : undefined;
      if (group && parent && !parents.has(parent)) {
        parents.add(parent);
        elements.push({ classes: 'group', data: { id: parent, label: group.label } });
      }
      const unit = node.businessUnitId ? unitNames.get(node.businessUnitId) : undefined;
      elements.push({
        data: {
          id: node.id,
          parent,
          kind: node.kind,
          label: node.label,
          group: node.members.length > 1,
          color: KIND_COLORS[node.kind],
          rightsFrom: node.rightsFrom,
          tooltip: [node.label, unit, node.rightsFrom && labels.graph.rightsFrom(node.rightsFrom)].filter(Boolean).join('\n'),
        },
        position: { ...positions.get(node.id)! },
      });
    }
    for (const header of headers) {
      elements.push({
        classes: 'header',
        grabbable: false,
        data: { id: `header:${header.kind}`, label: labels.kinds[header.kind] },
        position: { x: header.x, y: header.y },
      });
    }
    for (const edge of graph.edges) {
      const drop = positions.get(edge.target)!.y - positions.get(edge.source)!.y;
      const bend = edge.kind === 'link' ? -linkBend(Math.abs(drop)) : HIERARCHY_BEND;
      elements.push({
        classes: edge.kind === 'hierarchy' || edge.kind === 'link' ? 'arc' : 'columns',
        data: {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          kind: edge.kind,
          color: '#c2c2c2',
          width: 1,
          // Le signe suit le sens de l'arête : l'arc reste du même côté de la colonne, à gauche pour la hiérarchie, à
          // droite pour les entités liées, que les accès atteignent par la gauche.
          bend: drop < 0 ? -bend : bend,
        },
      });
    }
    instance.batch(() => {
      instance.elements().remove();
      instance.add(elements);
    });
    // Après une actualisation, l'endroit et le zoom que la personne avait choisis restent.
    const refreshed = drawn.current !== directory;
    drawn.current = directory;
    if (refreshed && !fitted.current) return;
    fitWholeGraph(instance);
    fitted.current = true;
  }, [graph, arrangement, layout, unitNames]);

  useEffect(() => {
    const byId = new Map(graph.edges.map((e) => [e.id, e]));
    cy.current!.batch(() => {
      cy.current!.edges('[kind = "privilege"]').forEach((element) => {
        const edge = byId.get(element.id())!;
        const depth = edgeDepth(edge, verbs);
        element.toggleClass('off', depth === Depth.None);
        element.data({
          color: DEPTH_COLORS[depth],
          width: DEPTH_WIDTHS[depth],
          tooltip: edgeTooltip(edge, verbs),
        });
      });
      cy.current!.edges('[kind = "hierarchy"]').data('tooltip', labels.graph.hierarchyAccess);
      cy.current!.edges('[kind = "link"]').data('tooltip', labels.graph.linkNote);
    });
  }, [graph, verbs, layout]);

  useEffect(() => {
    cy.current!.batch(() => {
      cy.current!.elements().removeClass('faded lit focus');
      if (!highlight) return;
      cy.current!.nodes('[kind]').forEach((n) => void n.toggleClass('faded', !highlight.nodes.has(n.id())));
      cy.current!.edges().forEach((e) => {
        e.toggleClass('faded', !highlight.edges.has(e.id()));
        e.toggleClass('lit', highlight.edges.has(e.id()));
      });
    });
  }, [graph, highlight, layout]);

  useEffect(() => {
    if (!target) return;
    const node = cy.current!.getElementById(target.id);
    if (node.empty()) return;
    node.addClass('focus');
    fitted.current = false;
    cy.current!.animate({ center: { eles: node }, zoom: Math.max(cy.current!.zoom(), 0.8), duration: 250 });
  }, [target]);

  const zoomBy = (factor: number) => {
    const instance = cy.current!;
    fitted.current = false;
    instance.zoom({
      level: instance.zoom() * factor,
      renderedPosition: { x: instance.width() / 2, y: instance.height() / 2 },
    });
  };
  const showAll = () => {
    fitted.current = true;
    allowWholeGraph(cy.current!);
    cy.current!.animate({ fit: { eles: cy.current!.elements(), padding: FIT_PADDING }, duration: 250 });
  };

  return (
    <div class="canvas">
      <div class="canvas-surface" ref={container} role="img" aria-label={labels.graph.description} />
      <div class="tooltip" ref={tooltip} hidden />
      <div class="zoom">
        <button type="button" title={labels.graph.zoomIn} aria-label={labels.graph.zoomIn} onClick={() => zoomBy(1.3)}>
          +
        </button>
        <button type="button" title={labels.graph.zoomOut} aria-label={labels.graph.zoomOut} onClick={() => zoomBy(1 / 1.3)}>
          −
        </button>
        <button type="button" onClick={showAll}>
          {labels.graph.showAll}
        </button>
      </div>
    </div>
  );
}
