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
import { DetailsPanel, type Question } from './DetailsPanel';
import { ExportMenu } from './ExportMenu';
import { GraphCanvas } from './GraphCanvas';
import { graphImage } from './graphImage';
import {
  ACTION_LABELS,
  DEPTH_COLORS,
  DEPTH_LABELS,
  DEPTH_WIDTHS,
  DEPTHS,
  edgeDepth,
  edgeText,
  errorText,
  KIND_COLORS,
  KIND_LABELS,
  MARKS,
  type Mark,
} from './labels';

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
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [verb, setVerb] = useState<Verb | null>(null);
  const [grouping, setGrouping] = useState<boolean | null>(null);
  const [byUnit, setByUnit] = useState(true);
  const [entities, setEntities] = useState<EntityGrouping>('none');
  const [linked, setLinked] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const [drawLarge, setDrawLarge] = useState(false);

  const scope = useMemo(() => new SurveyScope(directory, survey), [directory, survey]);
  const targets = useMemo(() => scopedTargets(directory, scope), [directory, scope]);

  useEffect(() => {
    let current = true;
    setEngine(null);
    setError(null);
    const candidates = directory.users.filter((u) => scope.candidate(u)).map((u) => u.id);
    loadAssignments(gateway, directory, candidates, [...targets.entities, ...targets.privileges]).then(
      (assignments) => current && setEngine(new AccessEngine(directory, assignments)),
      (e: unknown) => current && setError(errorText(e)),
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
  const layout = useMemo(() => graph && layoutColumns(graph, arrangement), [graph, arrangement]);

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

  if (error) {
    return (
      <div class="notice error" role="alert">
        <p>{error}</p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
          Réessayer
        </button>
      </div>
    );
  }
  if (!graph || !layout || !engine) return <p class="placeholder">Lecture des rôles et des privilèges…</p>;
  if (graph.edges.length === 0) {
    return (
      <div class="placeholder">
        <p>
          {graph.usersInScope === 0
            ? 'Aucun utilisateur ne correspond aux filtres.'
            : `Aucun des ${graph.usersInScope} utilisateurs retenus n'a de droit affichable sur les entités et privilèges choisis.`}
        </p>
        <button type="button" onClick={onEdit}>
          Modifier les filtres
        </button>
      </div>
    );
  }
  if (graph.nodes.length > LARGE_GRAPH && !drawLarge) {
    return (
      <div class="placeholder">
        <p>
          Ce graphe compte {graph.nodes.length} éléments, dont {targets.entities.length} entités. Il sera long à dessiner et
          difficile à lire.
        </p>
        <button type="button" class="primary" onClick={onEdit}>
          Réduire l'enquête
        </button>
        <button type="button" onClick={() => setDrawLarge(true)}>
          Dessiner quand même
        </button>
      </div>
    );
  }

  const shownVerb = question && question.action !== 'Hold' ? question.action : verb;
  const marks = (Object.keys(MARKS) as Mark[]).filter((mark) =>
    mark === 'rightsFrom' ? graph.nodes.some((n) => n.rightsFrom) : graph.edges.some((e) => e.kind === mark),
  );
  const hasSiteMap = survey.origin.siteMap.length > 0;
  const title = [survey.name, directory.organization.name, new Date().toLocaleDateString('fr-FR')].filter(Boolean).join(' · ');
  const style: GraphStyle = {
    title,
    kindLabels: KIND_LABELS,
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

  const options = graph.nodes.map((n) => ({ id: n.id, text: `${n.label} · ${KIND_LABELS[n.kind]}` }));
  return (
    <div class="graph-page">
      <div class="toolbar">
        <input
          type="search"
          list="graph-nodes"
          placeholder="Trouver dans le graphe"
          aria-label="Trouver dans le graphe"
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
          Action{' '}
          <select value={verb ?? ''} onChange={(e) => setVerb((e.currentTarget.value || null) as Verb | null)}>
            <option value="">Toutes</option>
            {survey.options.verbs.map((v) => (
              <option key={v} value={v}>
                {ACTION_LABELS[v]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={byUnit} onChange={(e) => setByUnit(e.currentTarget.checked)} />
          Par division
        </label>
        <label>
          <input type="checkbox" checked={graphs!.grouped} onChange={(e) => setGrouping(e.currentTarget.checked)} />
          Regrouper les accès identiques
        </label>
        <label>
          Entités{' '}
          <select value={entities} onChange={(e) => setEntities(e.currentTarget.value as EntityGrouping)}>
            <option value="none">Non groupées</option>
            <option value="category">Groupées comme dans Dynamics</option>
            <option value="siteMap" disabled={!hasSiteMap}>
              {hasSiteMap ? 'Groupées selon le sitemap' : 'Selon le sitemap : enquête sans app ni sitemap'}
            </option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.currentTarget.checked)} />
          Garder proches les entités liées
        </label>
        <ExportMenu
          onImage={() => onExport('png', () => graphImage(cy.current!, title, marks))}
          onText={(format) => onExport(format.extension, () => format.write(shownGraph(), style))}
        />
        <span class="spacer" />
        <ul class="legend" aria-label="Légende">
          {DEPTHS.map((d, i) => (
            <li key={d}>
              <i style={{ background: DEPTH_COLORS[d], height: `${1.5 + i * 1.2}px` }} />
              {DEPTH_LABELS[d]}
            </li>
          ))}
          {marks.map((mark) => (
            <li key={mark}>
              <i class={mark} />
              {MARKS[mark].label}
            </li>
          ))}
        </ul>
      </div>
      <div class="graph-body">
        <GraphCanvas
          cy={cy}
          graph={graph}
          directory={directory}
          arrangement={arrangement}
          layout={layout}
          verb={shownVerb}
          highlight={highlight}
          target={target}
          onSelect={select}
        />
        {node && (
          <DetailsPanel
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
        )}
      </div>
      <p class="status">
        {graph.usersInScope} {graph.usersInScope > 1 ? 'utilisateurs retenus' : 'utilisateur retenu'}
        {graph.usersWithoutAccess.length > 0 && (
          <span title={graph.usersWithoutAccess.map((u) => u.name).join('\n')}>
            , dont {graph.usersWithoutAccess.length} sans accès affiché :{' '}
            {graph.usersWithoutAccess.slice(0, 5).map((u) => u.name).join(', ')}
            {graph.usersWithoutAccess.length > 5 && '…'}
          </span>
        )}
        . Partages d'enregistrements non pris en compte.
      </p>
    </div>
  );
}
