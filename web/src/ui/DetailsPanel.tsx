import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { modeLimit, type AccessEngine, type Explanation, type Grant } from '../core/access';
import { checkedAction, rightsToCreate } from '../core/lineTables';
import { nodeId, type AccessGraph, type GraphNode, type SurveyScope, type Targets } from '../core/graph';
import {
  Depth,
  type Action,
  type Directory,
  type EntityInfo,
  type Securable,
  type TaskPrivilege,
  type Team,
  type User,
} from '../core/model';
import { labels } from '../labels';
import { Icon } from './Icon';
import { DEPTH_COLORS, DEPTH_WIDTHS, DEPTHS, describeScope } from './labels';
import { Notice } from './Notice';

export interface Question {
  /** Nœud utilisateur ou équipe. */
  principal: string;
  /** Nœud entité ou privilège. */
  target: string;
  action: Action;
}

interface Props {
  id: string;
  engine: AccessEngine;
  scope: SurveyScope;
  graph: AccessGraph;
  targets: Targets;
  node: GraphNode;
  question: Question | null;
  onAsk(question: Question | null): void;
  onOpen(nodeId: string): void;
  onClose(): void;
}

const HOLD: readonly Action[] = ['Hold'];

/** Une entité ou un privilège, vu depuis son nœud. */
interface Subject {
  id: string;
  label: string;
  target: Securable;
}
const entitySubject = (e: EntityInfo): Subject => ({ id: nodeId('entity', e.logicalName), label: e.displayName, target: e });
const privilegeSubject = (p: TaskPrivilege): Subject => ({ id: nodeId('privilege', p.id), label: p.label, target: p });
const subjectOf = ({ entities, privileges }: Targets, id: string): Subject | undefined =>
  [...entities.map(entitySubject), ...privileges.map(privilegeSubject)].find((s) => s.id === id);

type Principal = { user: User; team: null } | { user: null; team: Team };

function principalOf(engine: AccessEngine, node: GraphNode): Principal {
  // Les membres d'un groupe ont des accès identiques : le premier les représente tous.
  const id = node.members[0]!;
  return node.kind === 'user' ? { user: engine.users.get(id)!, team: null } : { user: null, team: engine.teams.get(id)! };
}

function explain(engine: AccessEngine, principal: Principal, target: Securable, action: Action): Explanation {
  return principal.user
    ? engine.explainUser(principal.user, target, action)
    : engine.explainTeam(principal.team!, target, action);
}

export function DepthMeter({ depth }: { depth: Depth }) {
  const level = DEPTHS.indexOf(depth as (typeof DEPTHS)[number]) + 1;
  return (
    <span class="meter" role="img" aria-label={labels.depths[depth]}>
      {DEPTHS.map((_, i) => (
        <i key={i} style={i < level ? { background: DEPTH_COLORS[depth] } : undefined} />
      ))}
    </span>
  );
}

export function DetailsPanel(props: Props) {
  const { id, engine, scope, graph, targets, node, question, onAsk, onClose } = props;
  const pane = useRef<HTMLDivElement>(null);
  const tables = useMemo(() => tablesOf(engine, scope, graph, targets, node), [engine, scope, graph, targets, node]);
  const unit = engine.directory.businessUnits.find((b) => b.id === node.businessUnitId)?.name;
  const kind = node.members.length > 1 ? labels.details.sameAccess : labels.kind[node.kind];
  const isPrincipal = node.kind === 'user' || node.kind === 'team';
  const questionOn = (row: AccessRow, action: Action): Question =>
    isPrincipal ? { principal: node.id, target: row.id, action } : { principal: row.id, target: node.id, action };
  // « – » et « ? » n'ont rien à expliquer.
  const askable = tables.some((t) => t.rows.some((row) => row.depths.some(Boolean)));
  const limited = tables.flatMap((t) => t.rows).filter((row) => row.limited);

  // Une autre fiche s'ouvre en haut.
  useLayoutEffect(() => void (pane.current!.scrollTop = 0), [node.id]);
  // L'explication prend le bas de la fiche : elle ne doit pas cacher la case choisie.
  useLayoutEffect(() => pane.current!.querySelector('[aria-pressed=true]')?.scrollIntoView?.({ block: 'nearest' }), [question]);

  return (
    <aside class="details" id={id} aria-labelledby={`${id}-title`}>
      <div class="pane" ref={pane}>
        <header>
          <div>
            <p class="hint">{unit ? labels.details.kindIn(kind, unit) : kind}</p>
            <h2 id={`${id}-title`}>{node.label}</h2>
          </div>
          <button type="button" onClick={onClose}>
            {labels.common.close}
          </button>
        </header>
        <Identity {...props} />
        {tables.map((table) => (
          <AccessTable
            key={table.family}
            {...table}
            head={headOf(table, node)}
            isActive={(row, action) => {
              const asked = questionOn(row, action);
              return question?.principal === asked.principal && question.target === asked.target && question.action === action;
            }}
            onAsk={node.kind === 'role' ? undefined : (row, action) => onAsk(questionOn(row, action))}
          />
        ))}
        {limited.length > 0 && (
          <Notice level="warning" boxed still>
            {labels.details.administrative(limited.map((r) => r.label).join(', '))}
          </Notice>
        )}
      </div>
      {node.kind !== 'role' && (question || askable) && (
        <section class="why" aria-live="polite">
          {question ? <Why {...props} question={question} /> : <p class="muted">{labels.details.chooseCell}</p>}
        </section>
      )}
    </aside>
  );
}

function Links({ ids, graph, onOpen }: { ids: string[]; graph: AccessGraph; onOpen(id: string): void }) {
  const nodes = ids.map((id) => graph.nodes.find((n) => n.id === id)).filter((n): n is GraphNode => n !== undefined);
  if (nodes.length === 0) return <span class="muted">{labels.details.none}</span>;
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

function Identity({ engine, scope, graph, targets, node, onOpen }: Props) {
  const outgoing = (kind: string, prefix = '') =>
    graph.edges.filter((e) => e.source === node.id && e.kind === kind && e.target.startsWith(prefix)).map((e) => e.target);
  const incoming = (prefix: string) =>
    graph.edges.filter((e) => e.target === node.id && e.source.startsWith(prefix)).map((e) => e.source);
  const rows: [string, ComponentChildren][] = [];
  let narrower = '';
  if (node.kind === 'user') {
    const people = node.members.map((id) => engine.users.get(id)!);
    if (people.length === 1) rows.push([labels.details.account, people[0]!.login || '—']);
    else rows.push([labels.details.members, people.map((u) => u.name).join(', ')]);
    // Le regroupement sépare les modes : le premier membre vaut pour tous.
    const limit = modeLimit(people[0]!);
    const mode = labels.details.accessModes[limit];
    // Le calcul ne tient pas compte de ce mode, contrairement à la lecture seule : les droits affichés sont trop larges.
    if (limit === 'noBusinessData') narrower = labels.common.pair(labels.details.accessMode, mode);
    else if (mode) rows.push([labels.details.accessMode, mode]);
    rows.push([labels.details.directRoles, <Links ids={outgoing('assigned')} graph={graph} onOpen={onOpen} />]);
    rows.push([
      labels.details.teams,
      scope.survey.options.hideTeams ? (
        <span class="muted">{labels.details.teamsHidden}</span>
      ) : (
        <Links ids={outgoing('member')} graph={graph} onOpen={onOpen} />
      ),
    ]);
    const reports = outgoing('hierarchy');
    if (reports.length) rows.push([labels.details.reports, <Links ids={reports} graph={graph} onOpen={onOpen} />]);
  }
  if (node.kind === 'team') {
    rows.push([labels.details.roles, <Links ids={outgoing('assigned')} graph={graph} onOpen={onOpen} />]);
    rows.push([labels.details.members, <Links ids={incoming('user:')} graph={graph} onOpen={onOpen} />]);
  }
  if (node.kind === 'role') {
    rows.push([labels.details.assignedTo, <Links ids={[...incoming('user:'), ...incoming('team:')]} graph={graph} onOpen={onOpen} />]);
    const role = engine.directory.roles.find((r) => r.rootId === node.members[0]);
    if (role) {
      rows.push([
        labels.details.teamInheritance,
        role.memberInheritance ? labels.details.inherited : labels.details.notInherited,
      ]);
    }
  }
  if (node.kind === 'entity') {
    rows.push([labels.details.logicalName, <code>{node.members[0]}</code>]);
    const main = targets.entities.find((e) => e.logicalName === node.members[0])?.main;
    if (main) rows.push([labels.details.rights, labels.details.rightsFromMain(main.displayName, rightsToCreate(main))]);
    const near = graph.edges
      .filter((e) => e.kind === 'link' && (e.source === node.id || e.target === node.id))
      .map((e) => (e.source === node.id ? e.target : e.source));
    if (near.length) rows.push([labels.details.relatedEntities, <Links ids={near} graph={graph} onOpen={onOpen} />]);
  }
  if (node.kind === 'privilege') {
    const privilege = targets.privileges.find((p) => p.id === node.members[0]);
    rows.push([labels.details.technicalName, <code>{privilege?.name}</code>]);
  }
  return (
    <>
      {narrower && (
        <Notice level="warning" boxed still>
          {narrower}
        </Notice>
      )}
      <dl>
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Why({ engine, scope, graph, targets, node, question, onAsk }: Props & { question: Question }) {
  const person = graph.nodes.find((n) => n.id === question.principal);
  const subject = subjectOf(targets, question.target);
  if (!person || !subject) return null;
  const principal = principalOf(engine, person);
  const result = explain(engine, principal, subject.target, question.action);
  const { main } = subject.target;
  const checked = checkedAction(subject.target, question.action);
  const holder = person.members.length > 1 ? labels.details.eachMember : person.label;
  const hidden = result.grants.filter((g) => !scope.role(g.role.rootId) || (g.team && !scope.drawsTeam(g.team.id))).length;
  const action = question.action === 'Hold' ? [] : [labels.actions[question.action]];
  return (
    <>
      <header>
        {/* La fiche dit déjà de qui, ou de quoi, il s'agit. */}
        <h3>{(person === node ? [...action, subject.label] : [person.label, ...action]).join(' · ')}</h3>
        {result.granted && <strong>{labels.depths[result.depth]}</strong>}
      </header>
      {main && checked && checked !== 'Hold' && <p>{labels.details.checkedOnMain(checked, main.displayName)}</p>}
      {!result.granted && <p>{labels.details.notGranted}</p>}
      {result.grants.map((grant, i) => (
        <Route
          key={i}
          grant={grant}
          directory={engine.directory}
          holder={holder}
          showTeam={principal.user !== null}
          opensRecords={question.action !== 'Hold'}
          target={subject.label}
        />
      ))}
      {hidden > 0 && <p class="muted">{labels.details.hiddenPaths(hidden)}</p>}
      {result.hierarchy.length > 0 && result.depth < Depth.Global && scope.survey.options.hierarchy && (
        <div class="levels">
          <p>{labels.details.byHierarchy}</p>
          <ul>
            {[...new Set(result.hierarchy.map((h) => h.level))].map((level) => (
              <li key={level}>
                {labels.details.level(
                  level,
                  result.hierarchy
                    .filter((h) => h.level === level)
                    .map((h) => h.report.name)
                    .join(', '),
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {principal.user && modeLimit(principal.user) === 'noBusinessData' && (
        <Notice level="warning" boxed still>
          {labels.details.administrative(person.label)}
        </Notice>
      )}
      <button type="button" onClick={() => onAsk(null)}>
        {labels.details.back}
      </button>
    </>
  );
}

/** Un chemin d'accès, étape par étape, avec les formes du graphe. */
function Route(props: {
  grant: Grant;
  directory: Directory;
  holder: string;
  showTeam: boolean;
  /** false : privilège sans table, dont la portée ne désigne pas forcément des enregistrements. */
  opensRecords: boolean;
  target: string;
}) {
  const { grant, directory, holder, showTeam, opensRecords, target } = props;
  const unit = directory.businessUnits.find((b) => b.id === grant.role.businessUnitId)?.name;
  const [before, after] = labels.details.grantedRole(unit ?? null);
  return (
    <ol class="route" style={{ '--scope': DEPTH_COLORS[grant.depth], '--thickness': `${DEPTH_WIDTHS[grant.depth]}px` }}>
      {showTeam && <li class="by">{grant.team ? labels.details.byTeam(grant.team.name) : labels.details.direct}</li>}
      <li class="role">
        {before}
        <strong>{grant.role.name}</strong>
        {after}
      </li>
      <li class="opens">
        <strong>{labels.depths[grant.depth]}.</strong>{' '}
        {!opensRecords && grant.scopes.some((s) => s.kind === 'organization')
          ? labels.details.wholeOrganization
          : labels.details.opens(grant.scopes.map((s) => describeScope(s, directory, holder)))}
        {!grant.effective && ` ${labels.details.covered}`}
      </li>
      <li class="target">{target}</li>
    </ol>
  );
}

function DepthCell(props: { depth: Depth | null; label: string; active: boolean; onClick?: () => void }) {
  if (props.depth === null) {
    return (
      <td class="none" title={labels.details.uncertain}>
        ?
      </td>
    );
  }
  if (props.depth === Depth.None) return <td class="none">–</td>;
  const title = labels.common.pair(props.label, labels.depths[props.depth]);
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

interface AccessRow {
  /** Nœud de la ligne. */
  id: string;
  label: string;
  /** null : indéterminé, voir `checkedAction`. */
  depths: (Depth | null)[];
  /** Utilisateur dont le mode d'accès retire des droits que le calcul ne sait pas nommer. */
  limited?: boolean;
}

interface Rights {
  /** Ce que sont les lignes. */
  family: 'entity' | 'privilege' | 'user';
  actions: readonly Action[];
  rows: AccessRow[];
}

/** Une ligne qui n'a que des « ? » reste affichée : l'enlever la ferait passer pour un refus. */
const opens = (row: AccessRow) => row.depths.some((d) => d !== Depth.None);
const depthsOf = (target: Securable, actions: readonly Action[], depth: (action: Action) => Depth) =>
  actions.map((action) => (checkedAction(target, action) ? depth(action) : null));

/** Qui atteint une entité ou détient un privilège ; sinon ce que donne un utilisateur, une équipe ou un rôle. */
function tablesOf(engine: AccessEngine, scope: SurveyScope, graph: AccessGraph, targets: Targets, node: GraphNode): Rights[] {
  const { verbs } = scope.survey.options;
  if (node.kind === 'entity' || node.kind === 'privilege') {
    const actions = node.kind === 'privilege' ? HOLD : verbs;
    const { target } = subjectOf(targets, node.id)!;
    const rows = graph.nodes
      .filter((n) => n.kind === 'user')
      .map((n): AccessRow => {
        const principal = principalOf(engine, n);
        return {
          id: n.id,
          label: n.label,
          depths: depthsOf(target, actions, (action) => explain(engine, principal, target, action).depth),
          limited: modeLimit(principal.user!) === 'noBusinessData',
        };
      })
      .filter(opens)
      .sort((a, b) => a.label.localeCompare(b.label));
    return [{ family: 'user', actions, rows }];
  }

  let rowOf: (subject: Subject, actions: readonly Action[]) => AccessRow | undefined;
  if (node.kind === 'role') {
    const edges = new Map(graph.edges.filter((e) => e.source === node.id && e.kind === 'privilege').map((e) => [e.target, e]));
    rowOf = ({ id, label, target }, actions) => {
      const edge = edges.get(id);
      return edge && { id, label, depths: depthsOf(target, actions, (action) => edge.verbs[action] ?? Depth.None) };
    };
  } else {
    const principal = principalOf(engine, node);
    rowOf = ({ id, label, target }, actions) => ({
      id,
      label,
      depths: depthsOf(target, actions, (action) => explain(engine, principal, target, action).depth),
    });
  }
  const table = (family: 'entity' | 'privilege', subjects: Subject[], actions: readonly Action[]): Rights => ({
    family,
    actions,
    rows: subjects.map((s) => rowOf(s, actions)).filter((row): row is AccessRow => row !== undefined && opens(row)),
  });
  const tables = [table('entity', targets.entities.map(entitySubject), verbs)];
  // Sans privilège étudié, il n'y a rien à en dire.
  if (targets.privileges.length > 0) tables.push(table('privilege', targets.privileges.map(privilegeSubject), HOLD));
  return tables;
}

function headOf({ family, rows }: Rights, node: GraphNode): string {
  if (family === 'entity') return labels.details.entities(rows.length);
  if (family === 'privilege') return labels.kind.privilege;
  return node.kind === 'privilege' ? labels.details.whoHolds : labels.details.whoAccesses;
}

interface AccessTableProps extends Rights {
  head: string;
  isActive(row: AccessRow, action: Action): boolean;
  onAsk?(row: AccessRow, action: Action): void;
}

function AccessTable({ family, head, actions, rows, isActive, onAsk }: AccessTableProps) {
  if (rows.length === 0) {
    const { noEntity, noPrivilege, nobody } = labels.details;
    return <p class="muted">{{ entity: noEntity, privilege: noPrivilege, user: nobody }[family]}</p>;
  }
  return (
    <>
      <div class="framed rights">
        <table>
          <thead>
            <tr>
              <th scope="col">{head}</th>
              {actions.map((action) => (
                <th key={action} scope="col">
                  {labels.actions[action]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" title={row.label}>
                  {row.label}
                  {row.limited && <Icon name="warning" size={15} label={labels.details.narrower} />}
                </th>
                {actions.map((action, i) => (
                  <DepthCell
                    key={action}
                    depth={row.depths[i] ?? null}
                    label={`${row.label}, ${labels.actions[action]}`}
                    active={isActive(row, action)}
                    onClick={onAsk && (() => onAsk(row, action))}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.some((row) => row.depths.includes(null)) && <p class="hint">{labels.details.uncertainNote}</p>}
    </>
  );
}
