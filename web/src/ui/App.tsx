import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import type { Directory } from '../core/model';
import {
  addPlaces,
  buildCatalog,
  createSurvey,
  newGuid,
  parseSurvey,
  readSurvey,
  resolveSurvey,
  serializeSurvey,
  type FilterItem,
  type Survey,
} from '../core/survey';
import type { SourceKind } from '../data/analysis';
import { loadDirectory } from '../data/directory';
import type { Host, HostContext, SurveySummary } from '../gateway/types';
import { GraphPage } from './GraphPage';
import { ImportDialog, type Picked } from './ImportDialog';
import { DIMENSION_LABELS, errorText } from './labels';
import { SurveyEditor } from './SurveyEditor';
import { SurveyList } from './SurveyList';

type Page = 'surveys' | 'edit' | 'graph';

const listItems = (items: FilterItem[]): string =>
  items.slice(0, 8).map((i) => `${i.ref.label} (${DIMENSION_LABELS[i.dimension].toLowerCase()})`).join(', ') +
  (items.length > 8 ? '…' : '');

const fileName = (survey: Survey, extension: string): string =>
  `${survey.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'enquete'}.${extension}`;

export function App({ host }: { host: Host }) {
  const [context, setContext] = useState<HostContext | null>(null);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [surveys, setSurveys] = useState<SurveySummary[]>([]);
  const [page, setPage] = useState<Page>('surveys');
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [dirty, setDirty] = useState(false);
  const [missing, setMissing] = useState<FilterItem[]>([]);
  const [dropped, setDropped] = useState<FilterItem[]>([]);
  const [importing, setImporting] = useState<SourceKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const run = useCallback(async (work: () => Promise<void>) => {
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  const refreshList = useCallback(async () => {
    const list = await host.surveys.list();
    setSurveys(list.sort((a, b) => b.modifiedOn.localeCompare(a.modifiedOn)));
  }, [host]);

  useEffect(() => host.gateway.onConnectionChanged?.(() => setAttempt((n) => n + 1)), [host]);

  useEffect(() => {
    let current = true;
    setDirectory(null);
    void run(async () => {
      await refreshList();
      const next = await host.gateway.getContext();
      if (!current) return;
      setContext(next);
      if (!next.connected) return;
      const loaded = await loadDirectory(host.gateway);
      if (current) setDirectory(loaded);
    });
    return () => {
      current = false;
    };
  }, [host, attempt, run, refreshList]);

  const catalog = useMemo(() => (directory ? buildCatalog(directory) : null), [directory]);

  useEffect(() => host.setUnsaved(dirty), [host, dirty]);

  // Après un changement de connexion, les identifiants de l'enquête ouverte sont ceux de l'ancien environnement.
  useEffect(() => {
    if (!catalog || !survey) return;
    const resolved = resolveSurvey(survey, catalog);
    setSurvey(resolved.survey);
    setMissing(resolved.missing);
  }, [catalog]);

  const show = (next: Survey, target: Page, changed: boolean, lost: FilterItem[] = []) => {
    const resolved = catalog ? resolveSurvey(next, catalog) : { survey: next, missing: [] };
    setSurvey(resolved.survey);
    setMissing(resolved.missing);
    setDropped(lost);
    setDirty(changed);
    setPage(target);
  };

  const blank = (source: string | null = null) =>
    createSurvey(source ?? 'Nouvelle enquête', context?.environment ?? '', context?.url ?? '', source);

  const open = (id: string, target: Page) =>
    run(async () => {
      const read = readSurvey(await host.surveys.load(id));
      show(read.survey, target, false, read.dropped);
    });

  const save = () =>
    run(async () => {
      const saved = { ...survey!, modifiedOn: new Date().toISOString() };
      await host.surveys.save(saved.id, serializeSurvey(saved));
      setSurvey(saved);
      setDirty(false);
      await refreshList();
    });

  const exportSurvey = (id: string) =>
    run(async () => {
      const json = id === survey?.id ? serializeSurvey(survey) : await host.surveys.load(id);
      await host.files.exportFile(fileName(parseSurvey(json), 'json'), json);
    });

  const importFile = () =>
    run(async () => {
      const json = await host.files.importJson();
      if (json === null) return;
      const read = readSurvey(json);
      let imported = read.survey;
      // Une enquête déjà présente n'est jamais écrasée par un import.
      if (surveys.some((s) => s.id === imported.id)) {
        imported = { ...imported, id: newGuid(), name: `${imported.name} (importée)` };
      }
      show(imported, 'edit', true, read.dropped);
    });

  const remove = (summary: SurveySummary) =>
    run(async () => {
      if (!window.confirm(`Supprimer l'enquête « ${summary.name} » ? Elle ne pourra pas être récupérée.`)) return;
      await host.surveys.remove(summary.id);
      if (survey?.id === summary.id) setSurvey(null);
      await refreshList();
    });

  /** Enquête que l'import complète ; ailleurs que dans les filtres, il en crée une. */
  const completed = page === 'edit' ? survey : null;

  const applyImport = (picked: Picked) => {
    const base = completed ?? blank(picked.source.name);
    const merge = (dimension: 'entities' | 'roles', ids: string[]) => {
      const filter = base.filters[dimension];
      const known = new Set(filter.refs.map((r) => r.id));
      const added = catalog![dimension].filter((r) => ids.includes(r.id) && !known.has(r.id));
      return { ...filter, refs: [...filter.refs, ...added] };
    };
    show(
      {
        ...base,
        origin: { ...base.origin, siteMap: addPlaces(base.origin.siteMap, picked.siteMap) },
        filters: {
          ...base.filters,
          entities: merge('entities', picked.entities),
          roles: merge('roles', picked.roles),
        },
      },
      'edit',
      true,
    );
    setImporting(null);
  };

  const leave = (target: Page) => {
    if (target === 'surveys' && dirty && !window.confirm('Quitter sans enregistrer les modifications ?')) return;
    if (target === 'surveys') {
      setDirty(false);
      setSurvey(null);
    }
    setPage(target);
  };

  return (
    <div class="app">
      <header class="topbar">
        <h1>Cartographie des accès</h1>
        {survey && (
          <nav aria-label="Enquête">
            <button type="button" class="quiet" onClick={() => leave('surveys')}>
              Enquêtes
            </button>
            <button type="button" class="quiet" aria-current={page === 'edit' ? 'page' : undefined} onClick={() => leave('edit')}>
              Filtres
            </button>
            <button
              type="button"
              class="quiet"
              aria-current={page === 'graph' ? 'page' : undefined}
              disabled={!directory}
              onClick={() => leave('graph')}
            >
              Graphe
            </button>
          </nav>
        )}
        {survey && <strong class="current">{survey.name}</strong>}
        <span class="spacer" />
        {survey && (
          <>
            <button type="button" onClick={() => exportSurvey(survey.id)}>
              Exporter en JSON
            </button>
            <button type="button" class="primary" disabled={!dirty} onClick={save}>
              {dirty ? 'Enregistrer' : 'Enregistrée'}
            </button>
          </>
        )}
        <span class="environment">{context?.connected ? context.environment : 'Non connecté'}</span>
        {host.gateway.connect && (
          <button type="button" class="quiet" onClick={() => run(() => host.gateway.connect!())}>
            {context?.connected ? 'Changer' : 'Se connecter'}
          </button>
        )}
      </header>

      {error && (
        <div class="notice error" role="alert">
          <p>{error}</p>
          {!directory && context?.connected !== false && (
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              Réessayer
            </button>
          )}
          <button type="button" class="quiet" onClick={() => setError(null)}>
            Fermer
          </button>
        </div>
      )}
      {survey && missing.length > 0 && (
        <div class="notice" role="status">
          <p>
            {missing.length === 1 ? 'Un élément de cette enquête est introuvable' : `${missing.length} éléments de cette enquête sont introuvables`}{' '}
            dans {context?.environment} et {missing.length === 1 ? 'a été retiré' : 'ont été retirés'} :{' '}
            {listItems(missing)}
          </p>
          <button type="button" class="quiet" onClick={() => setMissing([])}>
            Fermer
          </button>
        </div>
      )}
      {survey && dropped.length > 0 && (
        <div class="notice" role="status">
          <p>
            Cette enquête mélangeait inclusions et exclusions dans un même onglet, qui n'a plus qu'un mode. Exclusions à
            vérifier avant d'enregistrer : {listItems(dropped)}
          </p>
          <button type="button" class="quiet" onClick={() => setDropped([])}>
            Fermer
          </button>
        </div>
      )}
      {directory && directory.warnings.length > 0 && page !== 'surveys' && (
        <div class="notice" role="status">
          <p>{directory.warnings.join(' ')}</p>
        </div>
      )}

      <main>
        {page === 'surveys' && (
          <SurveyList
            surveys={surveys}
            location={host.surveys.location}
            ready={directory !== null}
            loading={context?.connected === true && !directory && !error}
            onCreate={() => show(blank(), 'edit', true)}
            onCreateFrom={setImporting}
            onImport={importFile}
            onOpen={(id) => open(id, 'graph')}
            onEdit={(id) => open(id, 'edit')}
            onExport={exportSurvey}
            onRemove={remove}
          />
        )}
        {page === 'edit' && survey && catalog && directory && (
          <SurveyEditor
            survey={survey}
            catalog={catalog}
            hierarchy={directory.organization.hierarchy}
            onChange={(next) => {
              setSurvey(next);
              setDirty(true);
            }}
            onImport={setImporting}
            onShowGraph={() => setPage('graph')}
          />
        )}
        {page === 'graph' && survey && directory && (
          <GraphPage
            gateway={host.gateway}
            directory={directory}
            survey={survey}
            onEdit={() => setPage('edit')}
            onExport={(extension, content) =>
              run(async () => void (await host.files.exportFile(fileName(survey, extension), await content())))
            }
          />
        )}
        {page !== 'surveys' && !directory && !error && <p class="placeholder">Lecture de l'environnement…</p>}
      </main>

      {importing && directory && catalog && (
        <ImportDialog
          gateway={host.gateway}
          directory={directory}
          roles={catalog.roles}
          filters={completed?.filters ?? null}
          initialKind={importing}
          onApply={applyImport}
          onClose={() => setImporting(null)}
        />
      )}
    </div>
  );
}
