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

export function ImportDialog({ gateway, directory, roles, filters, initialKind, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState(initialKind);
  const [sources, setSources] = useState<Source[] | null>(null);
  const [search, setSearch] = useState('');
  const [progress, setProgress] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [entities, setEntities] = useState<Set<string>>(new Set());
  const [pickedRoles, setPickedRoles] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    dialog.current!.showModal();
    return () => {
      alive.current = false;
    };
  }, []);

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
    setProgress(labels.sources.readingComponents);
    try {
      const result = await analyze(gateway, directory, source, (step, done, total) => {
        if (alive.current) setProgress(total ? labels.sources.progress(step, done ?? 0, total) : step);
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

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };

  const excludes = (dimension: 'entities' | 'roles') => filters?.[dimension].mode === 'exclude';

  const group = (title: string, items: EntitySuggestion[]) => {
    if (items.length === 0) return null;
    const names = items.map((s) => s.entity.logicalName);
    const all = names.every((n) => entities.has(n));
    return (
      <section>
        <h3>
          {title}{' '}
          <button
            type="button"
            class="link"
            onClick={() => setEntities(new Set(all ? [...entities].filter((n) => !names.includes(n)) : [...entities, ...names]))}
          >
            {all ? labels.sources.uncheckAll : labels.sources.checkAll}
          </button>
        </h3>
        <ul class="suggestions">
          {items.map((s) => (
            <li key={s.entity.logicalName}>
              <label>
                <input
                  type="checkbox"
                  checked={entities.has(s.entity.logicalName)}
                  onChange={() => setEntities(toggle(entities, s.entity.logicalName))}
                />
                <span>
                  {s.entity.displayName} <small>{s.entity.logicalName}</small>
                </span>
              </label>
              <EvidenceLine suggestion={s} />
            </li>
          ))}
        </ul>
      </section>
    );
  };

  return (
    <dialog ref={dialog} class="import" onClose={onClose} aria-labelledby="import-title">
      <header>
        <h2 id="import-title">{analysis ? analysis.source.name : labels.sources.title}</h2>
        <button type="button" class="quiet" onClick={() => dialog.current!.close()}>
          {labels.common.close}
        </button>
      </header>
      {error && (
        <p class="notice error" role="alert">
          {error}
        </p>
      )}
      {!analysis && progress && (
        <p class="placeholder" role="status">
          {progress}…
        </p>
      )}
      {!analysis && !progress && (
        <>
          <div class="tabs" role="tablist" aria-label={labels.sources.origin}>
            {KINDS.map((k) => (
              <button type="button" role="tab" key={k} aria-selected={k === kind} onClick={() => setKind(k)}>
                {labels.sources.kinds[k]}
              </button>
            ))}
          </div>
          <input
            type="search"
            placeholder={labels.common.search}
            aria-label={labels.sources.search}
            value={search}
            onInput={(e) => setSearch(e.currentTarget.value)}
          />
          {!sources && !error && <p class="muted">{labels.common.loading}</p>}
          {sources && shown.length === 0 && <p>{labels.common.noResult}</p>}
          <ul class="rows sources">
            {shown.map((s) => (
              <li key={s.id}>
                <button type="button" class="source" onClick={() => start(s)}>
                  {s.name} <small>{s.detail}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {analysis && (
        <>
          <div class="results">
            {analysis.warnings.map((w) => (
              <p class="notice" key={w}>
                {w}
              </p>
            ))}
            {analysis.entities.length === 0 && <p>{labels.sources.noEntity}</p>}
            {analysis.entities.length > 0 && excludes('entities') && (
              <p class="notice">{labels.sources.entitiesExcluded}</p>
            )}
            {group(analysis.source.kind === 'solution' ? labels.sources.inSolution : labels.sources.inApp, analysis.entities.filter((s) => s.primary))}
            {group(labels.sources.byDependency, analysis.entities.filter((s) => !s.primary))}
            {analysis.roleIds.length > 0 && (
              <section>
                <h3>{labels.kinds.role}</h3>
                {excludes('roles') ? (
                  <p class="notice">{labels.sources.rolesExcluded}</p>
                ) : (
                  analysis.source.kind === 'app' && (
                    <p class="muted">{labels.sources.rolesLimit}</p>
                  )
                )}
                <ul class="suggestions">
                  {roles
                    .filter((r) => analysis.roleIds.includes(r.id))
                    .map((r) => (
                      <li key={r.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={pickedRoles.has(r.id)}
                            onChange={() => setPickedRoles(toggle(pickedRoles, r.id))}
                          />
                          <span>{r.label}</span>
                        </label>
                      </li>
                    ))}
                </ul>
              </section>
            )}
          </div>
          <footer>
            <button type="button" onClick={() => setAnalysis(null)}>
              {labels.sources.chooseAnother}
            </button>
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
          </footer>
        </>
      )}
    </dialog>
  );
}

const SHOWN_EVIDENCE = 3;

function EvidenceLine({ suggestion }: { suggestion: EntitySuggestion }) {
  const { evidence } = suggestion;
  const lines = evidence.map((e) => labels.common.pair(labels.evidence[e.kind], e.from));
  return (
    <p class="muted" title={lines.join('\n')}>
      {lines.slice(0, SHOWN_EVIDENCE).join(' · ')}
      {lines.length > SHOWN_EVIDENCE && ` · ${labels.sources.moreEvidence(lines.length - SHOWN_EVIDENCE)}`}
    </p>
  );
}
