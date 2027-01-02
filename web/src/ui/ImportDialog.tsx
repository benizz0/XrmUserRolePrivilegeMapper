import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Directory } from '../core/model';
import type { Ref, SiteMapPlace, Survey } from '../core/survey';
import {
  analyze,
  listSources,
  type Analysis,
  type EntitySuggestion,
  type EvidenceKind,
  type Source,
  type SourceKind,
} from '../data/analysis';
import type { DataverseGateway } from '../gateway/types';
import { errorText, labels } from '../labels';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Notice } from './Notice';
import { Waiting } from './Waiting';

export interface Picked {
  source: Source;
  entities: string[];
  roles: string[];
  siteMap: SiteMapPlace[];
}

interface Props {
  gateway: DataverseGateway;
  directory: Directory;
  roles: Ref[];
  /** Filtres de l'enquête à compléter ; null : l'import en crée une. */
  filters: Survey['filters'] | null;
  initialKind: SourceKind;
  onApply(picked: Picked): void;
  onClose(): void;
}

const KINDS: readonly SourceKind[] = ['app', 'sitemap', 'solution'];

/** Ces indices prouvent que des données de la table s'affichent dans l'app : cochés d'office. */
const VISIBLE_EVIDENCE: readonly EvidenceKind[] = ['subgrid', 'quickView', 'viewJoin'];
const preselected = (s: EntitySuggestion) => s.primary || s.evidence.some((e) => VISIBLE_EVIDENCE.includes(e.kind));

/** Étape en cours, et ce qu'elle a déjà lu quand elle sait combien il y en a. */
interface Progress {
  step: string;
  done: number;
  total: number;
}

export function ImportDialog({ gateway, directory, roles, filters, initialKind, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState(initialKind);
  const [sources, setSources] = useState<Source[] | null>(null);
  const [search, setSearch] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [entities, setEntities] = useState<Set<string>>(new Set());
  const [pickedRoles, setPickedRoles] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const searchField = useRef<HTMLInputElement>(null);
  const choosing = !analysis && !progress;

  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  useEffect(() => {
    if (choosing) searchField.current!.focus();
  }, [choosing]);

  useEffect(() => {
    let current = true;
    setSources(null);
    setError(null);
    listSources(gateway, kind).then(
      (list) => current && setSources(list),
      (e: unknown) => current && setError(errorText(e)),
    );
    return () => {
      current = false;
    };
  }, [gateway, kind]);

  const start = async (source: Source) => {
    setError(null);
    setProgress({ step: labels.sources.readingComponents, done: 0, total: 0 });
    // Le bouton de cette origine va disparaître avec la liste.
    dialog.current!.focus();
    try {
      const result = await analyze(gateway, directory, source, (step, done = 0, total = 0) => {
        if (alive.current) setProgress({ step, done, total });
      });
      if (!alive.current) return;
      setAnalysis(result);
      setEntities(new Set(result.entities.filter(preselected).map((s) => s.entity.logicalName)));
      // Les rôles d'une app restent décochés : les inclure masquerait les accès venus d'autres rôles.
      setPickedRoles(new Set(kind === 'solution' ? result.roleIds : []));
    } catch (e) {
      if (alive.current) setError(errorText(e));
    } finally {
      if (alive.current) setProgress(null);
    }
  };

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (sources ?? []).filter((s) => !needle || `${s.name} ${s.detail}`.toLowerCase().includes(needle));
  }, [sources, search]);

  const excludes = (dimension: 'entities' | 'roles') => filters?.[dimension].mode === 'exclude';

  const group = (title: string, items: EntitySuggestion[]) => (
    <Suggestions
      title={title}
      rows={items.map(({ entity, evidence }) => ({
        id: entity.logicalName,
        name: entity.displayName,
        key: entity.logicalName,
        evidence: evidence.map((e) => labels.common.pair(labels.evidence[e.kind], e.from)),
      }))}
      checked={entities}
      onChange={setEntities}
    />
  );

  const footer = analysis && (
    <>
      <button type="button" onClick={() => setAnalysis(null)}>
        {labels.sources.chooseAnother}
      </button>
      <span class="hint apart" role="status">
        {labels.sources.picked(entities.size, pickedRoles.size)}
      </span>
      <button
        type="button"
        class="primary"
        disabled={entities.size + pickedRoles.size === 0}
        onClick={() =>
          onApply({
            source: analysis.source,
            entities: [...entities],
            roles: [...pickedRoles],
            siteMap: analysis.siteMap,
          })
        }
      >
        {labels.sources.apply}
      </button>
    </>
  );

  return (
    <Dialog dialog={dialog} title={analysis ? analysis.source.name : labels.sources.title} tall footer={footer} onClose={onClose}>
      {error && (
        <Notice level="error" boxed>
          {error}
        </Notice>
      )}
      {!analysis && progress && <Reading {...progress} />}
      {choosing && (
        <>
          <div class="tools">
            <div class="segments" role="tablist" aria-label={labels.sources.origin}>
              {KINDS.map((k) => (
                <button type="button" role="tab" key={k} aria-selected={k === kind} onClick={() => setKind(k)}>
                  {labels.sources.kinds[k]}
                </button>
              ))}
            </div>
            <input
              ref={searchField}
              type="search"
              placeholder={labels.common.search}
              aria-label={labels.sources.search}
              value={search}
              onInput={(e) => setSearch(e.currentTarget.value)}
            />
          </div>
          {!sources && !error && <p class="muted">{labels.common.loading}</p>}
          {sources && shown.length === 0 && <p class="muted">{labels.common.noResult}</p>}
          {shown.length > 0 && (
            <ul class="framed rows sources">
              {shown.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => start(s)}>
                    <span>{s.name}</span>
                    <small>{s.detail}</small>
                    <Icon name="forward" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {analysis && (
        <div class="results">
          {analysis.warnings.map((w) => (
            <Notice level="warning" boxed still key={w}>
              {w}
            </Notice>
          ))}
          {analysis.entities.length === 0 && <p>{labels.sources.noEntity}</p>}
          {analysis.entities.length > 0 && excludes('entities') && (
            <Notice level="warning" boxed still>
              {labels.sources.entitiesExcluded}
            </Notice>
          )}
          {analysis.roleIds.length > 0 && excludes('roles') && (
            <Notice level="warning" boxed still>
              {labels.sources.rolesExcluded}
            </Notice>
          )}
          {group(
            analysis.source.kind === 'solution' ? labels.sources.inSolution : labels.sources.inApp,
            analysis.entities.filter((s) => s.primary),
          )}
          {group(
            labels.sources.byDependency,
            analysis.entities.filter((s) => !s.primary),
          )}
          <Suggestions
            title={labels.kinds.role}
            hint={analysis.source.kind === 'app' && !excludes('roles') ? labels.sources.rolesLimit : undefined}
            rows={roles.filter((r) => analysis.roleIds.includes(r.id)).map((r) => ({ id: r.id, name: r.label }))}
            checked={pickedRoles}
            onChange={setPickedRoles}
          />
        </div>
      )}
    </Dialog>
  );
}

/** Où en est la lecture d'une origine. */
function Reading({ step, done, total }: Progress) {
  const text = labels.sources;
  const steps = [text.readingComponents, text.readingForms, text.readingLookups, text.readingDependencies];
  const current = steps.indexOf(step);
  // Une étape qui ne dit pas combien il lui reste compte pour moitié.
  const share = (current + (total ? done / total : 0.5)) / steps.length;
  return (
    <div class="reading">
      <p role="status">{total ? text.progress(step, done, total) : step}…</p>
      <Waiting share={share} />
      <ol>
        {steps.map((name, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'next';
          return (
            <li key={name} class={state}>
              <Icon name={state} label={text.steps[state]} />
              {name}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const SHOWN_EVIDENCE = 3;

interface SuggestionsProps {
  title: string;
  hint?: string;
  rows: {
    id: string;
    name: string;
    key?: string;
    /** Où la table a été trouvée. */
    evidence?: string[];
  }[];
  checked: ReadonlySet<string>;
  onChange(checked: Set<string>): void;
}

function Suggestions({ title, hint, rows, checked, onChange }: SuggestionsProps) {
  if (rows.length === 0) return null;
  const count = rows.filter((r) => checked.has(r.id)).length;
  const mark = (ids: string[], on: boolean) => {
    const next = new Set(checked);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onChange(next);
  };
  const all = count === rows.length;
  return (
    <section class="framed">
      <div class="strip">
        <h3>{title}</h3>
        <span class="hint apart">{labels.sources.checked(count, rows.length)}</span>
        <button type="button" class="link" onClick={() => mark(rows.map((r) => r.id), !all)}>
          {all ? labels.sources.uncheckAll : labels.sources.checkAll}
        </button>
      </div>
      {hint && <p class="hint">{hint}</p>}
      <ul class="rows suggestions">
        {rows.map(({ id, name, key, evidence = [] }) => (
          <li key={id}>
            <label>
              <input type="checkbox" checked={checked.has(id)} onChange={(e) => mark([id], e.currentTarget.checked)} />
              <span class="name">
                {name} {key && <small>{key}</small>}
              </span>
              {evidence.length > 0 && (
                <span class="hint" title={evidence.join('\n')}>
                  {evidence.slice(0, SHOWN_EVIDENCE).join(' · ')}
                  {evidence.length > SHOWN_EVIDENCE && ` · ${labels.sources.moreEvidence(evidence.length - SHOWN_EVIDENCE)}`}
                </span>
              )}
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
