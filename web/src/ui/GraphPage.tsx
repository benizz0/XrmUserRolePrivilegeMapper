import type cytoscape from 'cytoscape';
import { useMemo, useRef, useState } from 'preact/hooks';
import { arrange, type EntityGrouping } from '../core/arrangement';
import { entityLinks } from '../core/entityLinks';
import type { GraphStyle } from '../core/graphText';
import {
  buildGraph,
  highlightAccess,
  highlightNode,
  linkEntities,
  nodeId,
  type AccessGraph,
  type GraphNode,
  type Targets,
} from '../core/graph';
import { layoutColumns } from '../core/layout';
import { Depth, type Directory, type Verb } from '../core/model';
import { errorText, formatDate, labels } from '../labels';
import { ActionMenu } from './ActionMenu';
import { DetailsPanel, type Question } from './DetailsPanel';
import { ExportMenu } from './ExportMenu';
import { GraphCanvas } from './GraphCanvas';
import { graphImage } from './graphImage';
import { DEPTH_COLORS, DEPTH_WIDTHS, DEPTHS, edgeDepth, edgeText, KIND_COLORS, MARKS, type Mark } from './labels';
import { PANEL_WIDTH, PanelResizer, panelWidth } from './PanelResizer';
import type { Access } from './useAccess';

interface Props {
  /** null : pas encore lu. */
  access: Access | null;
  /** Avec `access`, c'est une actualisation qui a échoué : la page qui contient celle-ci le dit. */
  error: unknown;
  onRetry(): void;
  onEdit(): void;
  onExport(extension: string, content: () => string | Promise<Blob>): void;
}

/** Au-delà, dessiner prend du temps et le résultat ne se lit pas : on demande d'abord. */
const LARGE_GRAPH = 1500;
/** À partir de ce nombre d'utilisateurs, ceux aux accès identiques sont regroupés d'office. */
const GROUP_FROM = 20;

/** Le même élément. À défaut, celui de même nature qui le contient : une personne peut passer d'un groupe à un autre. */
const findAgain = ({ nodes }: AccessGraph, { id, kind, members }: GraphNode): GraphNode | undefined =>
  nodes.find((n) => n.id === id) ?? nodes.find((n) => n.kind === kind && n.members.some((m) => members.includes(m)));

function stillExists(directory: Directory, { kind, members }: GraphNode): boolean {
  const known = {
    user: () => directory.users.map((u) => u.id),
    team: () => directory.teams.map((t) => t.id),
    role: () => directory.roles.map((r) => r.rootId),
    entity: () => directory.entities.map((e) => e.logicalName),
    privilege: () => directory.privileges.map((p) => p.id),
  }[kind]();
  return known.some((id) => members.includes(id));
}

/** La cible peut manquer dans le graphe : la fiche montre aussi les accès que les filtres masquent. */
const canAsk = (graph: AccessGraph, { entities, privileges }: Targets, { principal, target }: Question): boolean =>
  graph.nodes.some((n) => n.id === principal) &&
  (entities.some((e) => nodeId('entity', e.logicalName) === target) ||
    privileges.some((p) => nodeId('privilege', p.id) === target));

export function GraphPage(props: Props) {
  if (props.access) return <Graph {...props} access={props.access} />;
  if (props.error === null) return <p class="placeholder">{labels.graph.reading}</p>;
  return (
    <div class="notice error" role="alert">
      <p>{errorText(props.error)}</p>
      <button type="button" onClick={props.onRetry}>
        {labels.common.retry}
      </button>
    </div>
  );
}

/** Reste en place d'une actualisation à l'autre : options et élément choisi sont gardés. */
function Graph({ access, onEdit, onExport }: Props & { access: Access }) {
  const { directory, survey, scope, targets, engine } = access;
  const cy = useRef<cytoscape.Core | null>(null);
  const [verbs, setVerbs] = useState<readonly Verb[]>([]);
  const [grouping, setGrouping] = useState<boolean | null>(null);
  /** Regroupement d'office, décidé au premier affichage : une actualisation ne le change pas. */
  const groupedAtFirst = useRef<boolean | null>(null);
  const [byUnit, setByUnit] = useState(true);
  const [entities, setEntities] = useState<EntityGrouping>('none');
  const [linked, setLinked] = useState(true);
  const [airy, setAiry] = useState(false);
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [asked, setAsked] = useState<Question | null>(null);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const [drawLarge, setDrawLarge] = useState(false);
  const [width, setWidth] = useState(PANEL_WIDTH);

  const { grouped, unlinked } = useMemo(() => {
    const single = buildGraph(engine, scope, targets, { groupIdenticalUsers: false });
    groupedAtFirst.current ??= single.usersInScope >= GROUP_FROM;
    const grouped = grouping ?? groupedAtFirst.current;
    return { grouped, unlinked: grouped ? buildGraph(engine, scope, targets, { groupIdenticalUsers: true }) : single };
  }, [engine, scope, targets, grouping]);
  const graph = useMemo(
    () => (linked ? linkEntities(unlinked, entityLinks(survey.links)) : unlinked),
    [unlinked, linked, survey.links],
  );
  const arrangement = useMemo(
    () => arrange(directory, survey, { byUnit, entities }),
    [directory, survey, byUnit, entities],
  );
  const layout = useMemo(() => layoutColumns(graph, arrangement, airy), [graph, arrangement, airy]);

  const node = (selected && findAgain(graph, selected)) ?? null;
  const question = useMemo(() => (asked && canAsk(graph, targets, asked) ? asked : null), [graph, targets, asked]);
  const highlight = useMemo(() => {
    if (!node) return null;
    return question ? highlightAccess(graph, question.principal, question.target, question.action) : highlightNode(graph, node.id);
  }, [graph, node, question]);

  const shownVerbs = useMemo(
    () => (question && question.action !== 'Hold' ? [question.action] : verbs),
    [question, verbs],
  );

  const select = (id: string | null) => {
    setSelected(graph.nodes.find((n) => n.id === id) ?? null);
    setAsked(null);
  };
  const open = (id: string) => {
    select(id);
    setTarget({ id });
  };

  const lost = selected && !node && (
    <div class="notice" role="status">
      <p>{(stillExists(directory, selected) ? labels.graph.noLongerShown : labels.graph.gone)(selected.label)}</p>
      <button type="button" class="quiet" onClick={() => select(null)}>
        {labels.common.close}
      </button>
    </div>
  );
  if (graph.edges.length === 0) {
    return (
      <>
        {lost}
        <div class="placeholder">
          <p>{graph.usersInScope === 0 ? labels.graph.noUser : labels.graph.noAccess(graph.usersInScope)}</p>
          <button type="button" onClick={onEdit}>
            {labels.graph.editFilters}
          </button>
        </div>
      </>
    );
  }
  if (graph.nodes.length > LARGE_GRAPH && !drawLarge) {
    return (
      <div class="placeholder">
        <p>{labels.graph.large(graph.nodes.length, targets.entities.length)}</p>
        <button type="button" class="primary" onClick={onEdit}>
          {labels.graph.reduce}
        </button>
        <button type="button" onClick={() => setDrawLarge(true)}>
          {labels.graph.drawAnyway}
        </button>
      </div>
    );
  }

  const marks = (Object.keys(MARKS) as Mark[]).filter((mark) =>
    mark === 'rightsFrom' ? graph.nodes.some((n) => n.rightsFrom) : graph.edges.some((e) => e.kind === mark),
  );
  const hasSiteMap = survey.origin.siteMap.length > 0;
  const title = [survey.name, directory.organization.name, formatDate(new Date())].filter(Boolean).join(' · ');
  const style: GraphStyle = {
    title,
    kindLabels: labels.kinds,
    kindColors: KIND_COLORS,
    group: arrangement.group,
    edge: (edge) => {
      if (edge.kind === 'link') return { label: '', color: MARKS.link.color, width: MARKS.link.width };
      if (edge.kind !== 'privilege') return { label: '', color: '#8a8a8a', width: 1 };
      const depth = edgeDepth(edge, shownVerbs);
      return { label: edgeText(edge, shownVerbs), color: DEPTH_COLORS[depth], width: DEPTH_WIDTHS[depth] };
    },
  };
  /** Comme à l'écran : même ordre, et sans les arêtes qui ne donnent aucune des actions choisies. */
  const shownGraph = () => ({
    ...graph,
    nodes: [...layout.positions.keys()].map((id) => graph.nodes.find((n) => n.id === id)!),
    edges: graph.edges.filter((e) => e.kind !== 'privilege' || edgeDepth(e, shownVerbs) !== Depth.None),
  });

  const options = graph.nodes.map((n) => ({ id: n.id, text: `${n.label} · ${labels.kinds[n.kind]}` }));
  return (
    <div class="graph-page">
      <div class="toolbar">
        <input
          type="search"
          list="graph-nodes"
          placeholder={labels.graph.find}
          aria-label={labels.graph.find}
          onInput={(e) => {
            const found = options.find((o) => o.text === e.currentTarget.value);
            if (found) open(found.id);
          }}
        />
        <datalist id="graph-nodes">
          {options.map((o) => (
            <option key={o.id} value={o.text} />
          ))}
        </datalist>
        <ActionMenu verbs={survey.options.verbs} chosen={verbs} onChange={setVerbs} />
        <label>
          <input type="checkbox" checked={byUnit} onChange={(e) => setByUnit(e.currentTarget.checked)} />
          {labels.graph.byUnit}
        </label>
        <label>
          <input type="checkbox" checked={grouped} onChange={(e) => setGrouping(e.currentTarget.checked)} />
          {labels.graph.groupIdentical}
        </label>
        <label>
          {labels.graph.entities}{' '}
          <select value={entities} onChange={(e) => setEntities(e.currentTarget.value as EntityGrouping)}>
            <option value="none">{labels.graph.notGrouped}</option>
            <option value="category">{labels.graph.likeDynamics}</option>
            <option value="siteMap" disabled={!hasSiteMap}>
              {hasSiteMap ? labels.graph.bySiteMap : labels.graph.noSiteMap}
            </option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.currentTarget.checked)} />
          {labels.graph.keepClose}
        </label>
        <label>
          <input type="checkbox" checked={airy} onChange={(e) => setAiry(e.currentTarget.checked)} />
          {labels.graph.airy}
        </label>
        <ExportMenu
          onImage={() => onExport('png', () => graphImage(cy.current!, title, marks))}
          onText={(format) => onExport(format.extension, () => format.write(shownGraph(), style))}
        />
        <span class="spacer" />
        <ul class="legend" aria-label={labels.graph.legend}>
          {DEPTHS.map((d, i) => (
            <li key={d}>
              <i style={{ background: DEPTH_COLORS[d], height: `${1.5 + i * 1.2}px` }} />
              {labels.depths[d]}
            </li>
          ))}
          {marks.map((mark) => (
            <li key={mark}>
              <i class={mark} />
              {labels.marks[mark]}
            </li>
          ))}
        </ul>
      </div>
      {lost}
      <div class="graph-body" style={{ '--panel-width': panelWidth(width) }}>
        <GraphCanvas
          cy={cy}
          graph={graph}
          directory={directory}
          arrangement={arrangement}
          layout={layout}
          verbs={shownVerbs}
          highlight={highlight}
          target={target}
          panelWidth={width}
          onSelect={select}
        />
        {node && (
          <>
            <PanelResizer controls="details" width={width} onResize={setWidth} />
            <DetailsPanel
              id="details"
              engine={engine}
              scope={scope}
              graph={graph}
              targets={targets}
              node={node}
              question={question}
              onAsk={setAsked}
              onOpen={open}
              onClose={() => select(null)}
            />
          </>
        )}
      </div>
      <p class="status">
        {labels.graph.usersKept(graph.usersInScope)}
        {graph.usersWithoutAccess.length > 0 && (
          <span title={graph.usersWithoutAccess.map((u) => u.name).join('\n')}>
            {labels.graph.withoutAccess(
              graph.usersWithoutAccess.length,
              graph.usersWithoutAccess.slice(0, 5).map((u) => u.name).join(', ') + (graph.usersWithoutAccess.length > 5 ? '…' : ''),
            )}
          </span>
        )}
        . {labels.graph.sharesIgnored}
      </p>
    </div>
  );
}
