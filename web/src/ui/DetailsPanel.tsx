import { useMemo } from 'preact/hooks';
import { modeLimit, type AccessEngine, type Explanation, type Grant } from '../core/access';
import type { AccessGraph, GraphNode, SurveyScope } from '../core/graph';
import { Depth, type Directory, type EntityInfo, type Team, type User, type Verb } from '../core/model';
import { DEPTH_COLORS, DEPTH_LABELS, DEPTHS, describeScope, MODE_NOTES, VERB_LABELS } from './labels';

export interface Question {
  /** Nœud utilisateur ou équipe. */
  principal: string;
  /** Nœud entité. */
  entity: string;
  verb: Verb;
}

interface Props {
  engine: AccessEngine;
  scope: SurveyScope;
  graph: AccessGraph;
  entities: EntityInfo[];
  node: GraphNode;
  question: Question | null;
  onAsk(question: Question | null): void;
  onOpen(nodeId: string): void;
  onClose(): void;
}

type Principal = { user: User; team: null } | { user: null; team: Team };

function principalOf(engine: AccessEngine, node: GraphNode): Principal {
  // Les membres d'un groupe ont des accès identiques : le premier les représente tous.
  const id = node.members[0]!;
  return node.kind === 'user' ? { user: engine.users.get(id)!, team: null } : { user: null, team: engine.teams.get(id)! };
}

function explain(engine: AccessEngine, principal: Principal, entity: EntityInfo, verb: Verb): Explanation {
  return principal.user
    ? engine.explainUser(principal.user, entity, verb)
    : engine.explainTeam(principal.team!, entity, verb);
}

export function DepthMeter({ depth }: { depth: Depth }) {
  const level = DEPTHS.indexOf(depth as (typeof DEPTHS)[number]) + 1;
  return (
    <span class="meter" role="img" aria-label={DEPTH_LABELS[depth]}>
      {DEPTHS.map((_, i) => (
        <i key={i} style={i < level ? { background: DEPTH_COLORS[depth] } : undefined} />
      ))}
    </span>
  );
}

export function DetailsPanel(props: Props) {
  const { engine, graph, node, question, onClose } = props;
  const directory = engine.directory;
  return (
    <aside class="details">
      <header>
        <div>
          <p class="kind">{KIND_TITLES[node.kind]}</p>
          <h2>{node.label}</h2>
        </div>
        <button type="button" class="quiet" onClick={onClose}>
          Fermer
        </button>
      </header>
      <Identity {...props} directory={directory} />
      {question && <Why {...props} question={question} />}
      {node.kind === 'user' || node.kind === 'team' ? <EntityTable {...props} /> : null}
      {node.kind === 'role' && <RoleTable {...props} />}
      {node.kind === 'entity' && <PrincipalTable {...props} graph={graph} />}
    </aside>
  );
}

const KIND_TITLES = { user: 'Utilisateur', team: 'Équipe', role: 'Rôle', entity: 'Entité' };

function Links({ ids, graph, onOpen }: { ids: string[]; graph: AccessGraph; onOpen(id: string): void }) {
  const nodes = ids.map((id) => graph.nodes.find((n) => n.id === id)).filter((n): n is GraphNode => n !== undefined);
  if (nodes.length === 0) return <span class="muted">aucun</span>;
  return (
    <span class="links">
      {nodes.map((n) => (
        <button type="button" class="link" key={n.id} onClick={() => onOpen(n.id)}>
          {n.label}
        </button>
      ))}
    </span>
  );
}

function Identity({ engine, graph, node, directory, onOpen }: Props & { directory: Directory }) {
  const unit = directory.businessUnits.find((b) => b.id === node.businessUnitId)?.name;
  const outgoing = (kind: string, prefix = '') =>
    graph.edges.filter((e) => e.source === node.id && e.kind === kind && e.target.startsWith(prefix)).map((e) => e.target);
  const incoming = (prefix: string) =>
    graph.edges.filter((e) => e.target === node.id && e.source.startsWith(prefix)).map((e) => e.source);
  const rows: [string, preact.ComponentChildren][] = [];
  if (unit) rows.push(['Division', unit]);
  if (node.kind === 'user') {
    const people = node.members.map((id) => engine.users.get(id)!);
    if (people.length === 1) rows.push(['Compte', people[0]!.login || '—']);
    else rows.push(['Membres', people.map((u) => u.name).join(', ')]);
    // Le regroupement sépare les modes : le premier membre vaut pour tous.
    const limit = MODE_NOTES[modeLimit(people[0]!)];
    if (limit) rows.push(["Mode d'accès", limit]);
    rows.push(['Rôles directs', <Links ids={outgoing('assigned')} graph={graph} onOpen={onOpen} />]);
    rows.push(['Équipes', <Links ids={outgoing('member')} graph={graph} onOpen={onOpen} />]);
    const reports = outgoing('hierarchy');
    if (reports.length) rows.push(['Subordonnés', <Links ids={reports} graph={graph} onOpen={onOpen} />]);
  }
  if (node.kind === 'team') {
    rows.push(['Rôles', <Links ids={outgoing('assigned')} graph={graph} onOpen={onOpen} />]);
    rows.push(['Membres', <Links ids={incoming('user:')} graph={graph} onOpen={onOpen} />]);
  }
  if (node.kind === 'role') {
    rows.push(['Attribué à', <Links ids={[...incoming('user:'), ...incoming('team:')]} graph={graph} onOpen={onOpen} />]);
    const role = engine.directory.roles.find((r) => r.rootId === node.members[0]);
    if (role) {
      rows.push([
        "Héritage d'équipe",
        role.memberInheritance
          ? "Le niveau Utilisateur vaut pour le membre et pour l'équipe"
          : "Le niveau Utilisateur ne vaut que pour les enregistrements de l'équipe",
      ]);
    }
  }
  if (node.kind === 'entity') rows.push(['Nom logique', <code>{node.members[0]}</code>]);
  return (
    <dl>
      {rows.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Why({ engine, scope, graph, entities, question, onAsk }: Props & { question: Question }) {
  const node = graph.nodes.find((n) => n.id === question.principal);
  const entity = entities.find((e) => `entity:${e.logicalName}` === question.entity);
  if (!node || !entity) return null;
  const principal = principalOf(engine, node);
  const result = explain(engine, principal, entity, question.verb);
  const holder = node.members.length > 1 ? 'chaque membre' : node.label;
  const hidden = result.grants.filter((g) => !scope.role(g.role.rootId) || (g.team && !scope.team(g.team.id))).length;
  return (
    <section class="why" aria-live="polite">
      <h3>
        {node.label} · {VERB_LABELS[question.verb]} · {entity.displayName}
      </h3>
      {!result.granted && <p>Aucun rôle ne donne ce privilège.</p>}
      {result.granted && (
        <p class="verdict">
          <DepthMeter depth={result.depth} /> {DEPTH_LABELS[result.depth]}
        </p>
      )}
      <ol>
        {result.grants.map((grant, i) => (
          <GrantItem key={i} grant={grant} directory={engine.directory} holder={holder} showTeam={principal.user !== null} />
        ))}
      </ol>
      {hidden > 0 && (
        <p class="note">
          {hidden === 1 ? 'Un de ces chemins est masqué' : `${hidden} de ces chemins sont masqués`} dans le graphe par les
          filtres de l'enquête.
        </p>
      )}
      {result.hierarchy.length > 0 && result.depth < Depth.Global && scope.survey.options.hierarchy && (
        <>
          <p>Par la hiérarchie, aussi les enregistrements de ces subordonnés et de leurs équipes :</p>
          <ul>
            {[...new Set(result.hierarchy.map((h) => h.level))].map((level) => (
              <li key={level}>
                Niveau {level} :{' '}
                {result.hierarchy
                  .filter((h) => h.level === level)
                  .map((h) => h.report.name)
                  .join(', ')}
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" onClick={() => onAsk(null)}>
        Revenir à tous les accès
      </button>
    </section>
  );
}

function GrantItem(props: { grant: Grant; directory: Directory; holder: string; showTeam: boolean }) {
  const { grant, directory, holder, showTeam } = props;
  const unit = directory.businessUnits.find((b) => b.id === grant.role.businessUnitId)?.name;
  return (
    <li class={grant.effective ? '' : 'covered'}>
      <p>
        <DepthMeter depth={grant.depth} />{' '}
        {showTeam && (grant.team ? `Équipe ${grant.team.name}, ` : 'Attribution directe, ')}
        rôle <strong>{grant.role.name}</strong> (division {unit ?? 'inconnue'})
      </p>
      <p class="muted">
        Ouvre {grant.scopes.map((s) => describeScope(s, directory, holder)).join(' et ')}.
        {!grant.effective && ' Déjà couvert par un chemin plus large.'}
      </p>
    </li>
  );
}

function VerbHead({ verbs }: { verbs: Verb[] }) {
  return (
    <>
      {verbs.map((verb) => (
        <th key={verb} scope="col">
          {VERB_LABELS[verb]}
        </th>
      ))}
    </>
  );
}

function DepthCell(props: { depth: Depth; label: string; active: boolean; onClick?: () => void }) {
  if (props.depth === Depth.None) return <td class="none">–</td>;
  const title = `${props.label} : ${DEPTH_LABELS[props.depth]}`;
  return (
    <td>
      {props.onClick ? (
        <button type="button" class="cell" aria-pressed={props.active} title={title} onClick={props.onClick}>
          <DepthMeter depth={props.depth} />
        </button>
      ) : (
        <span title={title}>
          <DepthMeter depth={props.depth} />
        </span>
      )}
    </td>
  );
}

function EntityTable({ engine, scope, entities, node, question, onAsk }: Props) {
  const verbs = scope.survey.options.verbs;
  const rows = useMemo(() => {
    const principal = principalOf(engine, node);
    return entities
      .map((entity) => ({ entity, depths: verbs.map((verb) => explain(engine, principal, entity, verb).depth) }))
      .filter((row) => row.depths.some((d) => d !== Depth.None));
  }, [engine, node, entities, verbs]);
  return (
    <section>
      <h3>Accès aux entités</h3>
      <p class="muted">Choisir une case pour voir d'où vient l'accès.</p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Entité</th>
              <VerbHead verbs={verbs} />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ entity, depths }) => (
              <tr key={entity.logicalName}>
                <th scope="row">{entity.displayName}</th>
                {depths.map((depth, i) => {
                  const ask: Question = { principal: node.id, entity: `entity:${entity.logicalName}`, verb: verbs[i]! };
                  return (
                    <DepthCell
                      key={verbs[i]}
                      depth={depth}
                      label={`${entity.displayName}, ${VERB_LABELS[verbs[i]!]}`}
                      active={question?.entity === ask.entity && question.verb === ask.verb}
                      onClick={() => onAsk(ask)}
                    />
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PrincipalTable({ engine, scope, graph, entities, node, question, onAsk }: Props) {
  const verbs = scope.survey.options.verbs;
  const rows = useMemo(() => {
    const entity = entities.find((e) => `entity:${e.logicalName}` === node.id)!;
    return graph.nodes
      .filter((n) => n.kind === 'user')
      .map((n) => {
        const principal = principalOf(engine, n);
        return { node: n, depths: verbs.map((verb) => explain(engine, principal, entity, verb).depth) };
      })
      .filter((row) => row.depths.some((d) => d !== Depth.None))
      .sort((a, b) => a.node.label.localeCompare(b.node.label));
  }, [engine, graph, node, entities, verbs]);
  const uncertain = rows.filter((r) => modeLimit(principalOf(engine, r.node).user!) === 'noBusinessData');
  return (
    <section>
      <h3>Qui y accède</h3>
      <p class="muted">Choisir une case pour voir d'où vient l'accès.</p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Utilisateur</th>
              <VerbHead verbs={verbs} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.node.id}>
                <th scope="row">{row.node.label}</th>
                {row.depths.map((depth, i) => (
                  <DepthCell
                    key={verbs[i]}
                    depth={depth}
                    label={`${row.node.label}, ${VERB_LABELS[verbs[i]!]}`}
                    active={question?.principal === row.node.id && question.verb === verbs[i]}
                    onClick={() => onAsk({ principal: row.node.id, entity: node.id, verb: verbs[i]! })}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {uncertain.length > 0 && (
        <p class="note">
          Mode d'accès Administratif, accès sans doute plus étroit qu'affiché :{' '}
          {uncertain.map((r) => r.node.label).join(', ')}.
        </p>
      )}
    </section>
  );
}

function RoleTable({ scope, graph, node }: Props) {
  const verbs = scope.survey.options.verbs;
  const edges = graph.edges.filter((e) => e.source === node.id && e.kind === 'privilege');
  const label = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;
  return (
    <section>
      <h3>Privilèges sur les entités de l'enquête</h3>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Entité</th>
              <VerbHead verbs={verbs} />
            </tr>
          </thead>
          <tbody>
            {edges.map((edge) => (
              <tr key={edge.id}>
                <th scope="row">{label(edge.target)}</th>
                {verbs.map((verb) => (
                  <DepthCell
                    key={verb}
                    depth={edge.verbs[verb] ?? Depth.None}
                    label={`${label(edge.target)}, ${VERB_LABELS[verb]}`}
                    active={false}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
