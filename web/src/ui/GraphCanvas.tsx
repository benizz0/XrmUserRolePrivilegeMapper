import cytoscape from 'cytoscape';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { Arrangement } from '../core/arrangement';
import type { AccessGraph, Highlight, NodeKind } from '../core/graph';
import { NODE_HEIGHT, NODE_WIDTH, type Layout } from '../core/layout';
import { Depth, type Directory, type Verb } from '../core/model';
import { labels } from '../labels';
import { lowestZoom, panTo } from './graphZoom';
import { iconImage } from './Icon';
import { DEPTH_COLORS, DEPTH_WIDTHS, edgeDepth, edgeTooltip, GROUND, INK, MARKS, PLAIN_EDGE } from './labels';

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
  /** Nœud dont la fiche est ouverte. */
  selected: string | null;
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

const FONT = '"Segoe UI", system-ui, sans-serif';
const MUTED = '#4f5d57';
const FADED = '#bac8be';
const HEADER_ICON = 20;
/** Bande du nom, en haut du cadre d'un groupe. */
const CAPTION = { height: 18, gap: 4 };

/** La nature se lit à la forme : gélule, coins arrondis, coins coupés, angles droits. */
const STYLE: cytoscape.StylesheetJson = [
  {
    selector: 'node[kind]',
    style: {
      shape: 'rectangle',
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      'background-color': '#ffffff',
      'border-width': 1.5,
      'border-color': '#5c6b64',
      label: 'data(label)',
      color: INK,
      'font-family': FONT,
      'font-size': 14,
      'font-weight': 500,
      'text-valign': 'center',
      'text-halign': 'center',
      'text-wrap': 'ellipsis',
      'text-max-width': `${NODE_WIDTH - 18}px`,
    },
  },
  { selector: 'node[kind = "user"]', style: { shape: 'round-rectangle', 'corner-radius': `${NODE_HEIGHT / 2}px` } },
  { selector: 'node[kind = "team"]', style: { shape: 'round-rectangle', 'corner-radius': '6px' } },
  { selector: 'node[kind = "role"]', style: { shape: 'cut-rectangle', 'corner-radius': '8px', 'font-weight': 600 } },
  { selector: 'node[?group]', style: { 'border-style': 'double', 'border-width': 4.5 } },
  {
    selector: 'node[?rightsFrom]',
    style: { 'border-style': 'dashed', 'border-dash-pattern': [...MARKS.rightsFrom.dash] },
  },
  {
    selector: 'node.group',
    style: {
      shape: 'round-rectangle',
      'corner-radius': '6px',
      'background-color': '#dbe5dc',
      'border-width': 1,
      'border-color': '#a9b8ae',
      padding: '8px',
      // Un nom long se coupe : il n'élargit pas le cadre.
      'compound-sizing-wrt-labels': 'exclude',
      events: 'no',
    },
  },
  {
    selector: 'node.caption',
    style: {
      width: 1,
      height: CAPTION.height,
      'background-opacity': 0,
      label: 'data(label)',
      color: MUTED,
      'font-family': FONT,
      'font-size': 13,
      'font-weight': 500,
      'text-valign': 'center',
      'text-halign': 'right',
      'text-wrap': 'ellipsis',
      'text-max-width': 'data(room)',
      events: 'no',
    },
  },
  // À droite pour les équipes : les traits des utilisateurs arrivent par la gauche, sur le nom.
  { selector: 'node.caption.right', style: { 'text-halign': 'left' } },
  {
    selector: 'node.header',
    style: {
      shape: 'rectangle',
      width: HEADER_ICON,
      height: HEADER_ICON,
      'background-opacity': 0,
      'background-image': 'data(icon)',
      'background-fit': 'contain',
      label: 'data(label)',
      color: INK,
      'font-family': FONT,
      'font-size': 19,
      'font-weight': 600,
      'text-valign': 'center',
      'text-halign': 'right',
      'text-margin-x': 7,
      events: 'no',
    },
  },
  {
    selector: 'edge',
    style: {
      'curve-style': 'bezier',
      width: 'data(width)',
      'line-color': 'data(color)',
      'target-arrow-shape': 'none',
      // Le plus large dessous : il cacherait les autres. Les types de Cytoscape n'admettent ici qu'un nombre.
      'z-index': 'data(order)' as unknown as number,
      'z-index-compare': 'manual',
    },
  },
  // Les nœuds passent devant toutes les arêtes, dont l'ordre vient d'être pris en main.
  { selector: 'node[kind], node.header, node.caption', style: { 'z-index': 100, 'z-index-compare': 'manual' } },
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
      'line-dash-pattern': [...MARKS.hierarchy.dash],
      'target-arrow-shape': 'triangle',
      'target-arrow-color': 'data(color)',
      'arrow-scale': 0.8,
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
      'line-cap': 'round',
      'source-endpoint': '90deg',
      'target-endpoint': '90deg',
      'source-arrow-shape': 'circle',
      'source-arrow-color': 'data(color)',
      'target-arrow-shape': 'circle',
      'target-arrow-color': 'data(color)',
      'arrow-scale': 0.6,
    },
  },
  { selector: 'node.faded', style: { 'background-color': '#f4f7f3', 'border-color': '#a9b8ae', color: '#56645d' } },
  {
    selector: 'edge.faded',
    style: { width: 1, 'line-color': FADED, 'target-arrow-color': FADED, 'source-arrow-color': FADED, 'z-index': 0 },
  },
  { selector: 'node.lit', style: { 'border-color': INK } },
  // Un liseré de la couleur du fond détache le chemin montré des traits qu'il croise.
  { selector: 'edge.lit', style: { 'z-index': 20, 'line-outline-width': 2, 'line-outline-color': GROUND } },
  { selector: 'edge.lit[kind = "member"], edge.lit[kind = "assigned"]', style: { width: 2.25, 'line-color': INK } },
  {
    selector: 'edge.lit[kind = "hierarchy"]',
    style: { width: MARKS.hierarchy.width, 'line-color': INK, 'target-arrow-color': INK, 'line-outline-width': 0 },
  },
  { selector: 'edge.lit[kind = "link"]', style: { 'line-outline-width': 0 } },
  { selector: 'node.chosen', style: { 'background-color': INK, 'border-color': INK, color: '#ffffff' } },
  { selector: '.off', style: { display: 'none' } },
];

export function GraphCanvas(props: Props) {
  const { cy, graph, directory, arrangement, layout, verbs, highlight, selected, target, panelWidth, onSelect } = props;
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
    /** Place des nœuds de chaque groupe : son nom se met au-dessus du premier, sur toute leur largeur. */
    const frames = new Map<string, { kind: NodeKind; label: string; left: number; right: number; top: number }>();
    for (const node of graph.nodes) {
      const group = arrangement.group(node);
      const parent = group ? `group:${node.kind}:${group.id}` : undefined;
      if (group && parent) {
        const { x, y } = positions.get(node.id)!;
        const frame = frames.get(parent);
        if (frame) {
          frame.left = Math.min(frame.left, x);
          frame.right = Math.max(frame.right, x);
          frame.top = Math.min(frame.top, y);
        } else {
          frames.set(parent, { kind: node.kind, label: group.label, left: x, right: x, top: y });
          elements.push({ classes: 'group', data: { id: parent } });
        }
      }
      const unit = node.businessUnitId ? unitNames.get(node.businessUnitId) : undefined;
      elements.push({
        data: {
          id: node.id,
          parent,
          kind: node.kind,
          label: node.label,
          group: node.members.length > 1,
          rightsFrom: node.rightsFrom,
          tooltip: [node.label, unit, node.rightsFrom && labels.graph.rightsFrom(node.rightsFrom)].filter(Boolean).join('\n'),
        },
        position: { ...positions.get(node.id)! },
      });
    }
    // Un enfant du cadre, pas son étiquette : le cadre s'agrandit ainsi pour faire de la place au nom.
    for (const [parent, { kind, label, left, right, top }] of frames) {
      const atRight = kind === 'team';
      elements.push({
        classes: atRight ? 'caption right' : 'caption',
        grabbable: false,
        data: { id: `caption:${parent}`, parent, label, room: `${right - left + NODE_WIDTH}px` },
        position: {
          x: atRight ? right + NODE_WIDTH / 2 : left - NODE_WIDTH / 2,
          y: top - NODE_HEIGHT / 2 - CAPTION.gap - CAPTION.height / 2,
        },
      });
    }
    for (const header of headers) {
      elements.push({
        classes: 'header',
        grabbable: false,
        data: { id: `header:${header.kind}`, label: labels.kinds[header.kind], icon: iconImage(header.kind, INK) },
        position: { x: header.x + HEADER_ICON / 2, y: header.y },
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
          ...(edge.kind === 'link' ? MARKS.link : PLAIN_EDGE),
          order: edge.kind === 'link' ? 5 : 1,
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
          order: Math.round(6 - DEPTH_WIDTHS[depth]),
          tooltip: edgeTooltip(edge, verbs),
        });
      });
      cy.current!.edges('[kind = "hierarchy"]').data('tooltip', labels.graph.hierarchyAccess);
      cy.current!.edges('[kind = "link"]').data('tooltip', labels.graph.linkNote);
    });
  }, [graph, verbs, layout]);

  useEffect(() => {
    cy.current!.batch(() => {
      cy.current!.elements().removeClass('faded lit chosen');
      if (!highlight) return;
      const mark = (element: cytoscape.NodeSingular | cytoscape.EdgeSingular, related: ReadonlySet<string>) => {
        const lit = related.has(element.id());
        element.toggleClass('lit', lit);
        element.toggleClass('faded', !lit);
      };
      cy.current!.nodes('[kind]').forEach((n) => mark(n, highlight.nodes));
      cy.current!.edges().forEach((e) => mark(e, highlight.edges));
      if (selected) cy.current!.getElementById(selected).removeClass('faded').addClass('chosen');
    });
  }, [graph, highlight, selected, layout]);

  useEffect(() => {
    if (!target) return;
    const instance = cy.current!;
    const node = instance.getElementById(target.id);
    if (node.empty()) return;
    fitted.current = false;
    // La fiche vient de s'ouvrir : le cadre a rétréci, ce que Cytoscape n'apprendrait qu'après.
    instance.resize();
    const zoom = Math.max(instance.zoom(), 0.8);
    const frame = { w: instance.width(), h: instance.height() };
    const pan = panTo(node.position(), instance.elements().boundingBox(), zoom, frame, FIT_PADDING);
    instance.animate({ zoom, pan, duration: 250 });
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
        <button type="button" class="square" title={labels.graph.zoomIn} aria-label={labels.graph.zoomIn} onClick={() => zoomBy(1.3)}>
          +
        </button>
        <button type="button" class="square" title={labels.graph.zoomOut} aria-label={labels.graph.zoomOut} onClick={() => zoomBy(1 / 1.3)}>
          −
        </button>
        <button type="button" onClick={showAll}>
          {labels.graph.showAll}
        </button>
      </div>
    </div>
  );
}
