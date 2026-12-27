import type cytoscape from 'cytoscape';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { AccessEngine } from '../core/access';
import { arrange, type EntityGrouping } from '../core/arrangement';
import { entityLinks } from '../core/entityLinks';
import type { GraphStyle } from '../core/graphText';
import { buildGraph, highlightAccess, highlightNode, linkEntities, scopedTargets, SurveyScope } from '../core/graph';
import { layoutColumns } from '../core/layout';
import { Depth, type Directory, type Verb } from '../core/model';
import type { Survey } from '../core/survey';
import { loadAssignments } from '../data/directory';
import type { DataverseGateway } from '../gateway/types';
import { errorText, formatDate, labels } from '../labels';
import { DetailsPanel, type Question } from './DetailsPanel';
import { ExportMenu } from './ExportMenu';
import { GraphCanvas } from './GraphCanvas';
import { graphImage } from './graphImage';
import { DEPTH_COLORS, DEPTH_WIDTHS, DEPTHS, edgeDepth, edgeText, KIND_COLORS, MARKS, type Mark } from './labels';
import { PANEL_WIDTH, PanelResizer, panelWidth } from './PanelResizer';

interface Props {
  gateway: DataverseGateway;
  directory: Directory;
  survey: Survey;
  onEdit(): void;
  onExport(extension: string, content: () => string | Promise<Blob>): void;
}

/** Au-delà, dessiner prend du temps et le résultat ne se lit pas : on demande d'abord. */
const LARGE_GRAPH = 1500;
/** À partir de ce nombre d'utilisateurs, ceux aux accès identiques sont regroupés d'office. */
const GROUP_FROM = 20;

export function GraphPage({ gateway, directory, survey, onEdit, onExport }: Props) {
  const cy = useRef<cytoscape.Core | null>(null);
  const [engine, setEngine] = useState<AccessEngine | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [verb, setVerb] = useState<Verb | null>(null);
  const [grouping, setGrouping] = useState<boolean | null>(null);
  const [byUnit, setByUnit] = useState(true);
  const [entities, setEntities] = useState<EntityGrouping>('none');
  const [linked, setLinked] = useState(true);
  const [airy, setAiry] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const [drawLarge, setDrawLarge] = useState(false);
  const [width, setWidth] = useState(PANEL_WIDTH);

  const scope = useMemo(() => new SurveyScope(directory, survey), [directory, survey]);
  const targets = useMemo(() => scopedTargets(directory, scope), [directory, scope]);

  useEffect(() => {
    let current = true;
    setEngine(null);
    setError(null);
    const candidates = directory.users.filter((u) => scope.candidate(u)).map((u) => u.id);
    loadAssignments(gateway, directory, candidates, [...targets.entities, ...targets.privileges]).then(
      (assignments) => current && setEngine(new AccessEngine(directory, assignments)),
      (e: unknown) => current && setError(e),
    );
    return () => {
      current = false;
    };
  }, [gateway, directory, scope, targets, attempt]);

  const graphs = useMemo(() => {
    if (!engine) return null;
    const single = buildGraph(engine, scope, targets, { groupIdenticalUsers: false });
    const grouped = grouping ?? single.usersInScope >= GROUP_FROM;
    return { grouped, graph: grouped ? buildGraph(engine, scope, targets, { groupIdenticalUsers: true }) : single };
  }, [engine, scope, targets, grouping]);
  const access = graphs?.graph ?? null;
  const graph = useMemo(
    () => access && (linked ? linkEntities(access, entityLinks(survey.links)) : access),
    [access, linked, survey.links],
  );
  const arrangement = useMemo(
    () => arrange(directory, survey, { byUnit, entities }),
    [directory, survey, byUnit, entities],
  );
  const layout = useMemo(() => graph && layoutColumns(graph, arrangement, airy), [graph, arrangement, airy]);

  const node = graph?.nodes.find((n) => n.id === selected) ?? null;
  const highlight = useMemo(() => {
    if (!graph || !node) return null;
    return question ? highlightAccess(graph, question.principal, question.target, question.action) : highlightNode(graph, node.id);
  }, [graph, node, question]);

  const select = (id: string | null) => {
    setSelected(id);
    setQuestion(null);
  };
  const open = (id: string) => {
    select(id);
    setTarget({ id });
  };

  if (error !== null) {
    return (
      <div class="notice error" role="alert">
        <p>{errorText(error)}</p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
          {labels.common.retry}
        </button>
      </div>
    );
  }
  if (!graph || !layout || !engine) return <p class="placeholder">{labels.graph.reading}</p>;
  if (graph.edges.length === 0) {
    return (
      <div class="placeholder">
        <p>{graph.usersInScope === 0 ? labels.graph.noUser : labels.graph.noAccess(graph.usersInScope)}</p>
        <button type="button" onClick={onEdit}>
          {labels.graph.editFilters}
        </button>
      </div>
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

  const shownVerb = question && question.action !== 'Hold' ? question.action : verb;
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
      const depth = edgeDepth(edge, shownVerb);
      return { label: edgeText(edge, shownVerb), color: DEPTH_COLORS[depth], width: DEPTH_WIDTHS[depth] };
    },
  };
  /** Comme à l'écran : même ordre, et une action choisie cache les arêtes qui ne la donnent pas. */
  const shownGraph = () => ({
    ...graph,
    nodes: [...layout.positions.keys()].map((id) => graph.nodes.find((n) => n.id === id)!),
    edges: graph.edges.filter((e) => e.kind !== 'privilege' || edgeDepth(e, shownVerb) !== Depth.None),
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
        <label>
          {labels.graph.action}{' '}
          <select value={verb ?? ''} onChange={(e) => setVerb((e.currentTarget.value || null) as Verb | null)}>
            <option value="">{labels.graph.allActions}</option>
            {survey.options.verbs.map((v) => (
              <option key={v} value={v}>
                {labels.actions[v]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={byUnit} onChange={(e) => setByUnit(e.currentTarget.checked)} />
          {labels.graph.byUnit}
        </label>
        <label>
          <input type="checkbox" checked={graphs!.grouped} onChange={(e) => setGrouping(e.currentTarget.checked)} />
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
      <div class="graph-body" style={{ '--panel-width': panelWidth(width) }}>
        <GraphCanvas
          cy={cy}
          graph={graph}
          directory={directory}
          arrangement={arrangement}
          layout={layout}
          verb={shownVerb}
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
              onAsk={setQuestion}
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
