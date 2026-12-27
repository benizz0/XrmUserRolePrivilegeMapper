import { useMemo } from 'preact/hooks';
import { modeLimit, type AccessEngine, type Explanation, type Grant } from '../core/access';
import { checkedAction, rightsToCreate } from '../core/lineTables';
import { nodeId, type AccessGraph, type GraphNode, type NodeKind, type SurveyScope, type Targets } from '../core/graph';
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
import { DEPTH_COLORS, DEPTHS, describeScope } from './labels';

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
  const { id, engine, node, question, onClose } = props;
  const directory = engine.directory;
  return (
    <aside class="details" id={id}>
      <header>
        <div>
          <p class="kind">{labels.kind[node.kind]}</p>
          <h2>{node.label}</h2>
        </div>
        <button type="button" class="quiet" onClick={onClose}>
          {labels.common.close}
        </button>
      </header>
      <Identity {...props} directory={directory} />
      {question && <Why {...props} question={question} />}
      {(node.kind === 'user' || node.kind === 'team') && <PrincipalAccess {...props} />}
      {node.kind === 'role' && <RoleContents {...props} />}
      {(node.kind === 'entity' || node.kind === 'privilege') && <Holders {...props} />}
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

function Identity({ engine, scope, graph, targets, node, directory, onOpen }: Props & { directory: Directory }) {
  const unit = directory.businessUnits.find((b) => b.id === node.businessUnitId)?.name;
  const outgoing = (kind: string, prefix = '') =>
    graph.edges.filter((e) => e.source === node.id && e.kind === kind && e.target.startsWith(prefix)).map((e) => e.target);
  const incoming = (prefix: string) =>
    graph.edges.filter((e) => e.target === node.id && e.source.startsWith(prefix)).map((e) => e.source);
  const rows: [string, preact.ComponentChildren][] = [];
  if (unit) rows.push([labels.details.businessUnit, unit]);
  if (node.kind === 'user') {
    const people = node.members.map((id) => engine.users.get(id)!);
    if (people.length === 1) rows.push([labels.details.account, people[0]!.login || '—']);
    else rows.push([labels.details.members, people.map((u) => u.name).join(', ')]);
    // Le regroupement sépare les modes : le premier membre vaut pour tous.
    const limit = labels.details.accessModes[modeLimit(people[0]!)];
    if (limit) rows.push([labels.details.accessMode, limit]);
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

function Why({ engine, scope, graph, targets, question, onAsk }: Props & { question: Question }) {
  const node = graph.nodes.find((n) => n.id === question.principal);
  const subject = subjectOf(targets, question.target);
  if (!node || !subject) return null;
  const principal = principalOf(engine, node);
  const result = explain(engine, principal, subject.target, question.action);
  const { main } = subject.target;
  const checked = checkedAction(subject.target, question.action);
  const holder = node.members.length > 1 ? labels.details.eachMember : node.label;
  const hidden = result.grants.filter((g) => !scope.role(g.role.rootId) || (g.team && !scope.drawsTeam(g.team.id))).length;
  return (
    <section class="why" aria-live="polite">
      <h3>
        {node.label} · {question.action !== 'Hold' && `${labels.actions[question.action]} · `}
        {subject.label}
      </h3>
      {main && checked && checked !== 'Hold' && <p>{labels.details.checkedOnMain(checked, main.displayName)}</p>}
      {!result.granted && <p>{labels.details.notGranted}</p>}
      {result.granted && (
        <p class="verdict">
          <DepthMeter depth={result.depth} /> {labels.depths[result.depth]}
        </p>
      )}
      <ol>
        {result.grants.map((grant, i) => (
          <GrantItem
            key={i}
            grant={grant}
            directory={engine.directory}
            holder={holder}
            showTeam={principal.user !== null}
            opensRecords={question.action !== 'Hold'}
          />
        ))}
      </ol>
      {hidden > 0 && <p class="note">{labels.details.hiddenPaths(hidden)}</p>}
      {result.hierarchy.length > 0 && result.depth < Depth.Global && scope.survey.options.hierarchy && (
        <>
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
        </>
      )}
      <button type="button" onClick={() => onAsk(null)}>
        {labels.details.back}
      </button>
    </section>
  );
}

function GrantItem(props: {
  grant: Grant;
  directory: Directory;
  holder: string;
  showTeam: boolean;
  /** false : privilège sans table, dont la portée ne désigne pas forcément des enregistrements. */
  opensRecords: boolean;
}) {
  const { grant, directory, holder, showTeam, opensRecords } = props;
  const unit = directory.businessUnits.find((b) => b.id === grant.role.businessUnitId)?.name;
  const [before, after] = labels.details.grantedRole(unit ?? null);
  return (
    <li class={grant.effective ? '' : 'covered'}>
      <p>
        <DepthMeter depth={grant.depth} />{' '}
        {showTeam && (grant.team ? labels.details.byTeam(grant.team.name) : labels.details.direct)}
        {before}
        <strong>{grant.role.name}</strong>
        {after}
      </p>
      <p class="muted">
        {!opensRecords && grant.scopes.some((s) => s.kind === 'organization')
          ? labels.details.wholeOrganization
          : labels.details.opens(grant.scopes.map((s) => describeScope(s, directory, holder)))}
        {!grant.effective && ` ${labels.details.covered}`}
      </p>
    </li>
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
}

/** Une ligne qui n'a que des « ? » reste affichée : l'enlever la ferait passer pour un refus. */
const opens = (row: AccessRow) => row.depths.some((d) => d !== Depth.None);
const depthsOf = (target: Securable, actions: readonly Action[], depth: (action: Action) => Depth) =>
  actions.map((action) => (checkedAction(target, action) ? depth(action) : null));

function AccessTable(props: {
  title: string;
  head: string;
  actions: readonly Action[];
  rows: AccessRow[];
  isActive?(row: AccessRow, action: Action): boolean;
  onAsk?(row: AccessRow, action: Action): void;
}) {
  const { title, head, actions, rows, isActive, onAsk } = props;
  return (
    <section>
      <h3>{title}</h3>
      {onAsk && rows.length > 0 && <p class="muted">{labels.details.chooseCell}</p>}
      {rows.length === 0 ? (
        <p class="muted">{labels.details.noRow}</p>
      ) : (
        <div class="scroll">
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
                  <th scope="row">{row.label}</th>
                  {actions.map((action, i) => (
                    <DepthCell
                      key={action}
                      depth={row.depths[i] ?? null}
                      label={`${row.label}, ${labels.actions[action]}`}
                      active={isActive?.(row, action) ?? false}
                      onClick={onAsk && (() => onAsk(row, action))}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.some((row) => row.depths.includes(null)) && <p class="muted">{labels.details.uncertainNote}</p>}
        </div>
      )}
    </section>
  );
}

/** Ce qu'un utilisateur ou une équipe peut faire : les tables, puis les privilèges sans table. */
function PrincipalAccess({ engine, scope, targets, node, question, onAsk }: Props) {
  const verbs = scope.survey.options.verbs;
  const [entities, privileges] = useMemo(() => {
    const principal = principalOf(engine, node);
    const row = ({ id, label, target }: Subject, actions: readonly Action[]): AccessRow => ({
      id,
      label,
      depths: depthsOf(target, actions, (action) => explain(engine, principal, target, action).depth),
    });
    return [
      targets.entities.map((e) => row(entitySubject(e), verbs)).filter(opens),
      targets.privileges.map((p) => row(privilegeSubject(p), HOLD)).filter(opens),
    ];
  }, [engine, node, targets, verbs]);
  const shared = {
    isActive: (row: AccessRow, action: Action) => question?.target === row.id && question.action === action,
    onAsk: (row: AccessRow, action: Action) => onAsk({ principal: node.id, target: row.id, action }),
  };
  return (
    <>
      <AccessTable title={labels.details.entityAccess} head={labels.kind.entity} actions={verbs} rows={entities} {...shared} />
      {targets.privileges.length > 0 && (
        <AccessTable title={labels.kinds.privilege} head={labels.details.privilege} actions={HOLD} rows={privileges} {...shared} />
      )}
    </>
  );
}

/** Qui atteint une entité ou détient un privilège. */
function Holders({ engine, scope, graph, targets, node, question, onAsk }: Props) {
  const actions = node.kind === 'privilege' ? HOLD : scope.survey.options.verbs;
  const rows = useMemo(() => {
    const { target } = subjectOf(targets, node.id)!;
    return graph.nodes
      .filter((n) => n.kind === 'user')
      .map((n) => {
        const principal = principalOf(engine, n);
        return { id: n.id, label: n.label, depths: depthsOf(target, actions, (a) => explain(engine, principal, target, a).depth), principal };
      })
      .filter(opens)
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [engine, graph, node, targets, actions]);
  const uncertain = rows.filter((r) => modeLimit(r.principal.user!) === 'noBusinessData');
  return (
    <>
      <AccessTable
        title={node.kind === 'privilege' ? labels.details.whoHolds : labels.details.whoAccesses}
        head={labels.kind.user}
        actions={actions}
        rows={rows}
        isActive={(row, action) => question?.principal === row.id && question.action === action}
        onAsk={(row, action) => onAsk({ principal: row.id, target: node.id, action })}
      />
      {uncertain.length > 0 && (
        <p class="note">{labels.details.administrative(uncertain.map((r) => r.label).join(', '))}</p>
      )}
    </>
  );
}

function RoleContents({ scope, graph, targets, node }: Props) {
  const verbs = scope.survey.options.verbs;
  const rows = (kind: NodeKind, actions: readonly Action[]): AccessRow[] =>
    graph.edges
      .filter((e) => e.source === node.id && e.kind === 'privilege')
      .map((e) => ({ edge: e, to: graph.nodes.find((n) => n.id === e.target)! }))
      .filter(({ to }) => to.kind === kind)
      .map(({ edge, to }) => ({
        id: to.id,
        label: to.label,
        depths: depthsOf(subjectOf(targets, to.id)!.target, actions, (a) => edge.verbs[a] ?? Depth.None),
      }));
  return (
    <>
      <AccessTable title={labels.details.rolePrivileges} head={labels.kind.entity} actions={verbs} rows={rows('entity', verbs)} />
      {targets.privileges.length > 0 && (
        <AccessTable title={labels.kinds.privilege} head={labels.details.privilege} actions={HOLD} rows={rows('privilege', HOLD)} />
      )}
    </>
  );
}
