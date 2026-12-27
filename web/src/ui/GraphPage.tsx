import { useEffect, useMemo, useState } from 'preact/hooks';
import { AccessEngine } from '../core/access';
import { buildGraph, highlightAccess, highlightNode, scopedEntities, SurveyScope } from '../core/graph';
import type { Directory, Verb } from '../core/model';
import type { Survey } from '../core/survey';
import { loadAssignments } from '../data/directory';
import type { DataverseGateway } from '../gateway/types';
import { DetailsPanel, type Question } from './DetailsPanel';
import { GraphCanvas } from './GraphCanvas';
import { DEPTH_COLORS, DEPTH_LABELS, DEPTHS, errorText, KIND_LABELS, VERB_LABELS } from './labels';

interface Props {
  gateway: DataverseGateway;
  directory: Directory;
  survey: Survey;
  onEdit(): void;
}

/** Au-delà, dessiner prend du temps et le résultat ne se lit pas : on demande d'abord. */
const LARGE_GRAPH = 1500;
/** À partir de ce nombre d'utilisateurs, ceux aux accès identiques sont regroupés d'office. */
const GROUP_FROM = 20;

export function GraphPage({ gateway, directory, survey, onEdit }: Props) {
  const [engine, setEngine] = useState<AccessEngine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [verb, setVerb] = useState<Verb | null>(null);
  const [grouping, setGrouping] = useState<boolean | null>(null);
  const [byUnit, setByUnit] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const [drawLarge, setDrawLarge] = useState(false);

  const scope = useMemo(() => new SurveyScope(directory, survey), [directory, survey]);
  const entities = useMemo(() => scopedEntities(directory, scope), [directory, scope]);

  useEffect(() => {
    let current = true;
    setEngine(null);
    setError(null);
    const candidates = directory.users.filter((u) => scope.candidate(u)).map((u) => u.id);
    loadAssignments(gateway, directory, candidates, entities).then(
      (assignments) => current && setEngine(new AccessEngine(directory, assignments)),
      (e: unknown) => current && setError(errorText(e)),
    );
    return () => {
      current = false;
    };
  }, [gateway, directory, scope, entities, attempt]);

  const graphs = useMemo(() => {
    if (!engine) return null;
    const single = buildGraph(engine, scope, entities, { groupIdenticalUsers: false });
    const grouped = grouping ?? single.usersInScope >= GROUP_FROM;
    return { grouped, graph: grouped ? buildGraph(engine, scope, entities, { groupIdenticalUsers: true }) : single };
  }, [engine, scope, entities, grouping]);
  const graph = graphs?.graph ?? null;

  const node = graph?.nodes.find((n) => n.id === selected) ?? null;
  const highlight = useMemo(() => {
    if (!graph || !node) return null;
    return question ? highlightAccess(graph, question.principal, question.entity, question.verb) : highlightNode(graph, node.id);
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
  if (!graph || !engine) return <p class="placeholder">Lecture des rôles et des privilèges…</p>;
  if (graph.edges.length === 0) {
    return (
      <div class="placeholder">
        <p>
          {graph.usersInScope === 0
            ? 'Aucun utilisateur ne correspond aux filtres.'
            : `Aucun des ${graph.usersInScope} utilisateurs retenus n'a de droit affichable sur ces entités.`}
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
          Ce graphe compte {graph.nodes.length} éléments, dont {entities.length} entités. Il sera long à dessiner et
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
                {VERB_LABELS[v]}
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
        <span class="spacer" />
        <ul class="legend" aria-label="Légende des liens">
          {DEPTHS.map((d, i) => (
            <li key={d}>
              <i style={{ background: DEPTH_COLORS[d], height: `${1.5 + i * 1.2}px` }} />
              {DEPTH_LABELS[d]}
            </li>
          ))}
          {graph.edges.some((e) => e.kind === 'hierarchy') && (
            <li>
              <i class="dashed" />
              Hiérarchie
            </li>
          )}
        </ul>
      </div>
      <div class="graph-body">
        <GraphCanvas
          graph={graph}
          directory={directory}
          verb={question?.verb ?? verb}
          groupByUnit={byUnit}
          highlight={highlight}
          target={target}
          onSelect={select}
        />
        {node && (
          <DetailsPanel
            engine={engine}
            scope={scope}
            graph={graph}
            entities={entities}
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
