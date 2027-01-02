import type cytoscape from 'cytoscape';
import type { ComponentChildren } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import { arrange } from '../core/arrangement';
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
import { COLUMNS, layoutColumns } from '../core/layout';
import { Depth, type Directory } from '../core/model';
import { supportsPowerBi, writePowerBi } from '../core/powerBi';
import { namedEntries, searchNamed } from '../core/refSearch';
import { zip } from '../core/zip';
import { errorText, formatDate, labels } from '../labels';
import { ActionChoice } from './ActionChoice';
import { Combobox } from './Combobox';
import { DetailsPanel, type Question } from './DetailsPanel';
import { ExportMenu } from './ExportMenu';
import { GraphCanvas } from './GraphCanvas';
import { graphImage } from './graphImage';
import { GraphOptionsPanel, type GraphOptions } from './GraphOptions';
import { Icon } from './Icon';
import { DEPTH_COLORS, DEPTH_WIDTHS, DEPTHS, edgeDepth, edgeText, KIND_COLORS, MARKS, PLAIN_EDGE, type Mark } from './labels';
import { Notice } from './Notice';
import { PANEL_WIDTH, PanelResizer, panelWidth } from './PanelResizer';
import type { Access } from './useAccess';
import { Waiting } from './Waiting';

interface Props {
  /** null : pas encore lu. */
  access: Access | null;
  /** Adresse de l'environnement. */
  url: string;
  /** Avec `access`, c'est une actualisation qui a échoué : la page qui contient celle-ci le dit. */
  error: unknown;
  /** Tenues par l'application : cette page disparaît quand on passe aux filtres. */
  options: GraphOptions;
  onOptions(change: Partial<GraphOptions>): void;
  onRetry(): void;
  onEdit(): void;
  onExport(extension: string, content: () => string | Blob | Promise<Blob>): void;
}

/** Au-delà de l'un ou de l'autre, dessiner prend du temps et le résultat ne se lit pas : on demande d'abord. */
const LARGE_GRAPH = { nodes: 1500, edges: 10_000 };
/** À partir de ce nombre d'utilisateurs, ceux aux accès identiques sont regroupés d'office. */
const GROUP_FROM = 20;

/** Le même élément. À défaut, celui de même nature qui le contient : une personne peut passer d'un groupe à un autre. */
const findAgain = ({ nodes }: AccessGraph, { id, kind, members }: GraphNode): GraphNode | undefined =>
  nodes.find((n) => n.id === id) ?? nodes.find((n) => n.kind === kind && n.members.some((m) => members.includes(m)));

/** Nature d'un élément, au pluriel pour un groupe de personnes. */
const kindName = ({ kind, members }: GraphNode): string => (members.length > 1 ? labels.kinds : labels.kind)[kind];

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
  if (props.error === null) {
    return (
      <Blank>
        <div role="status">
          <h2>{labels.graph.reading}</h2>
        </div>
        <Waiting />
      </Blank>
    );
  }
  return (
    <Notice level="error" onRetry={props.onRetry}>
      {errorText(props.error)}
    </Notice>
  );
}

/** L'écran du graphe sans graphe : les titres de ses colonnes, et ce qu'il y a à savoir. */
function Blank({ children }: { children: ComponentChildren }) {
  return (
    <div class="blank">
      <div class="columns" aria-hidden="true">
        {COLUMNS.map(([kind]) => (
          <span key={kind}>
            <Icon name={kind!} />
            {labels.kinds[kind!]}
          </span>
        ))}
      </div>
      <section class="framed message">{children}</section>
    </div>
  );
}

/** Reste en place d'une actualisation à l'autre : l'élément choisi est gardé. */
function Graph({ access, url, options, onOptions, onEdit, onExport }: Props & { access: Access }) {
  const { directory, survey, scope, targets, engine } = access;
  const cy = useRef<cytoscape.Core | null>(null);
  const { grouping, byUnit, entities, linked, airy, spacing } = options;
  // Les filtres ont pu retirer une action choisie plus tôt.
  const verbs = useMemo(
    () => options.verbs.filter((v) => survey.options.verbs.includes(v)),
    [options.verbs, survey.options.verbs],
  );
  /** Regroupement d'office, décidé au premier affichage : une actualisation ne le change pas. */
  const groupedAtFirst = useRef<boolean | null>(null);
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [asked, setAsked] = useState<Question | null>(null);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const [drawLarge, setDrawLarge] = useState(false);
  const [width, setWidth] = useState(PANEL_WIDTH);
  const [search, setSearch] = useState('');
  const optionsButton = useRef<HTMLButtonElement>(null);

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
  const layout = useMemo(() => layoutColumns(graph, arrangement, airy, spacing), [graph, arrangement, airy, spacing]);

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

  const find = useMemo(() => {
    const entries = namedEntries(graph.nodes, (n) => n.label, kindName);
    return (text: string) => searchNamed(entries, text);
  }, [graph]);

  const lost = selected && !node && (
    <Notice level="information" onClose={() => select(null)}>
      {(stillExists(directory, selected) ? labels.graph.noLongerShown : labels.graph.gone)(selected.label)}
    </Notice>
  );
  const teamsHidden = survey.options.hideTeams && (
    <Notice level="warning" boxed still>
      {labels.graph.teamsHidden}
    </Notice>
  );
  if (graph.edges.length === 0) {
    return (
      <>
        {lost}
        <Blank>
          <h2>{graph.usersInScope === 0 ? labels.graph.noUser : labels.graph.noAccess(graph.usersInScope)}</h2>
          {graph.usersInScope > 0 && teamsHidden}
          <div class="actions">
            <button type="button" class="primary" onClick={onEdit}>
              {labels.graph.editFilters}
            </button>
          </div>
        </Blank>
      </>
    );
  }
  if ((graph.nodes.length > LARGE_GRAPH.nodes || graph.edges.length > LARGE_GRAPH.edges) && !drawLarge) {
    return (
      <Blank>
        <h2>{labels.graph.large(graph.nodes.length, targets.entities.length, graph.edges.length)}</h2>
        <p>{labels.graph.largeNote}</p>
        <div class="actions">
          <button type="button" class="primary" onClick={onEdit}>
            {labels.graph.reduce}
          </button>
          <button type="button" onClick={() => setDrawLarge(true)}>
            {labels.graph.drawAnyway}
          </button>
        </div>
      </Blank>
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
      if (edge.kind !== 'privilege') return { label: '', ...PLAIN_EDGE };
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

  /** Décrit l'enquête, pas le graphe affiché : ses options n'y sont pas. */
  const powerBiProject = () => {
    const files = writePowerBi({
      name: survey.name,
      url,
      scope,
      targets,
      engine,
      style: { kindColors: KIND_COLORS, depthColors: DEPTH_COLORS, depthWidths: DEPTH_WIDTHS },
    });
    return new Blob([zip(files, new Date())], { type: 'application/zip' });
  };

  const closeOptions = () => {
    // Avant de fermer : l'élément masqué perdrait le focus, et le clavier repartirait du début de la page.
    optionsButton.current!.focus();
    onOptions({ open: false });
  };
  return (
    <>
      {lost}
      <div class="graph-page" style={{ '--panel-width': panelWidth(width) }}>
        <div class="graph">
          <div class="toolbar">
            <Combobox
              label={labels.graph.find}
              icon="search"
              find={find}
              textOf={(n) => n.label}
              counted
              value={search}
              onChange={(found) => {
                setSearch(typeof found === 'string' ? found : '');
                if (typeof found !== 'string') open(found.id);
              }}
            >
              {(n) => (
                <>
                  <Icon name={n.kind} size={16} />
                  <span>{n.label}</span> <small>{kindName(n)}</small>
                </>
              )}
            </Combobox>
            <ActionChoice verbs={survey.options.verbs} chosen={verbs} onChange={(chosen) => onOptions({ verbs: chosen })} />
            <div class="actions apart">
              <ExportMenu
                onImage={() => onExport('png', () => graphImage(cy.current!, title, marks))}
                onText={(format) => onExport(format.extension, () => format.write(shownGraph(), style))}
                onPowerBi={supportsPowerBi(url) ? () => onExport('zip', powerBiProject) : null}
              />
              <button
                type="button"
                ref={optionsButton}
                title={labels.graph.options}
                aria-expanded={options.open}
                aria-controls="graph-options"
                onClick={() => onOptions({ open: !options.open })}
              >
                <Icon name="options" />
                <span class="shrinks">{labels.graph.options}</span>
              </button>
            </div>
          </div>
          <div class="graph-body">
            <GraphCanvas
              cy={cy}
              graph={graph}
              directory={directory}
              arrangement={arrangement}
              layout={layout}
              verbs={shownVerbs}
              highlight={highlight}
              selected={node?.id ?? null}
              target={target}
              panelWidth={width}
              onSelect={select}
            />
            <GraphOptionsPanel
              id="graph-options"
              options={options}
              onChange={onOptions}
              grouped={grouped}
              hasSiteMap={hasSiteMap}
              onClose={closeOptions}
            />
          </div>
          <div class="status">
            <ul class="legend" aria-label={labels.graph.legend}>
              {DEPTHS.map((d) => (
                <li key={d}>
                  <i style={{ background: DEPTH_COLORS[d], height: `${DEPTH_WIDTHS[d]}px` }} />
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
            <p>
              {labels.graph.usersKept(graph.usersInScope)}
              {graph.usersWithoutAccess.length > 0 && (
                <span title={graph.usersWithoutAccess.map((u) => u.name).join('\n')}>
                  {labels.graph.withoutAccess(
                    graph.usersWithoutAccess.length,
                    graph.usersWithoutAccess.slice(0, 5).map((u) => u.name).join(', ') + (graph.usersWithoutAccess.length > 5 ? '…' : ''),
                  )}
                </span>
              )}
              .
            </p>
            {teamsHidden}
          </div>
        </div>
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
    </>
  );
}
