import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { inLanguage } from '../core/environmentLanguage';
import type { Directory } from '../core/model';
import {
  addPlaces,
  buildCatalog,
  copySurvey,
  createSurvey,
  isFromEnvironment,
  newGuid,
  parseSurvey,
  readSurvey,
  resolveSurvey,
  serializeSurvey,
  type EnvironmentOrigin,
  type FilterItem,
  type Survey,
} from '../core/survey';
import type { SourceKind } from '../data/analysis';
import { loadDirectory } from '../data/directory';
import type { Host, HostContext, SurveySummary } from '../gateway/types';
import { activeLanguage, errorText, labels } from '../labels';
import { showLanguage } from './labels';
import { DEFAULT_OPTIONS } from './GraphOptions';
import { GraphPage } from './GraphPage';
import { ImportDialog, type Picked } from './ImportDialog';
import { LanguageChoices } from './LanguageChoices';
import { Refresh } from './Refresh';
import { SurveyEditor } from './SurveyEditor';
import { SurveyList } from './SurveyList';
import { useAccess } from './useAccess';

type Page = 'surveys' | 'edit' | 'graph';

const listItems = (items: FilterItem[]): string =>
  items.slice(0, 8).map((i) => labels.app.item(i.ref.label, labels.dimensions[i.dimension])).join(', ') +
  (items.length > 8 ? '…' : '');

const fileName = (survey: Survey, extension: string): string =>
  `${survey.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || labels.app.fileName}.${extension}`;

export function App({ host }: { host: Host }) {
  const [context, setContext] = useState<HostContext | null>(null);
  const [loaded, setLoaded] = useState<Directory | null>(null);
  const [surveys, setSurveys] = useState<SurveySummary[]>([]);
  const [page, setPage] = useState<Page>('surveys');
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [dirty, setDirty] = useState(false);
  const [missing, setMissing] = useState<FilterItem[]>([]);
  const [dropped, setDropped] = useState<FilterItem[]>([]);
  /** La connexion a changé d'environnement pendant qu'une enquête modifiée était ouverte. */
  const [moved, setMoved] = useState(false);
  const [graphOptions, setGraphOptions] = useState(DEFAULT_OPTIONS);
  const [importing, setImporting] = useState<SourceKind | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  /** Dernière lecture de la liste des enquêtes. */
  const [listedAt, setListedAt] = useState<Date | null>(null);
  const [listing, setListing] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** Échec d'une actualisation : ce qui était affiché le reste. */
  const [refreshError, setRefreshError] = useState<unknown>(null);
  /** Numéro de la dernière actualisation : après un changement de connexion, la réponse de l'ancienne est ignorée. */
  const turn = useRef(0);
  /** Changer cet état redessine toute l'application, donc relit tous les textes. */
  const [language, setLanguage] = useState(activeLanguage);
  /** Langue des noms venus de l'environnement ; null : celle où Dataverse les donne à la personne. */
  const [namesIn, setNamesIn] = useState<number | null>(null);
  const directory = useMemo(() => loaded && inLanguage(loaded, namesIn), [loaded, namesIn]);

  const run = useCallback(async (work: () => Promise<void>) => {
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e);
    }
  }, []);

  const chooseLanguage = (lcid: number) => {
    showLanguage(lcid);
    setLanguage(lcid);
    void run(() => host.language.save(lcid));
  };

  const refreshList = useCallback(async () => {
    const start = new Date();
    const list = await host.surveys.list();
    setListedAt(start);
    setSurveys(list.sort((a, b) => b.modifiedOn.localeCompare(a.modifiedOn)));
  }, [host]);

  useEffect(
    () =>
      host.gateway.onConnectionChanged?.(() => {
        // « Non connecté » n'est plus vrai : le garder masquerait « Réessayer » si la première lecture échoue.
        setContext((known) => (known?.connected ? known : null));
        setAttempt((n) => n + 1);
      }),
    [host],
  );

  useEffect(() => {
    let current = true;
    setLoaded(null);
    void run(async () => {
      await refreshList();
      const next = await host.gateway.getContext();
      if (!current) return;
      setContext(next);
      if (!next.connected) return;
      const read = await loadDirectory(host.gateway);
      if (current) setLoaded(read);
    });
    return () => {
      current = false;
      turn.current++;
      setRereading(false);
      setRefreshError(null);
    };
  }, [host, attempt, run, refreshList]);

  const refreshSurveys = async () => {
    setRefreshError(null);
    setListing(true);
    await refreshList().catch(setRefreshError);
    setListing(false);
  };

  const refreshDirectory = async (known: Directory, tables: boolean) => {
    const mine = ++turn.current;
    setRefreshError(null);
    setRereading(true);
    try {
      const read = await loadDirectory(host.gateway, { known, tables });
      if (mine === turn.current) setLoaded(read);
    } catch (e) {
      if (mine === turn.current) setRefreshError(e);
    }
    if (mine === turn.current) setRereading(false);
  };

  /** Relit ce que l'écran affiché utilise, et rien d'autre. */
  const refresh = () => {
    if (page === 'surveys') void refreshSurveys();
    else if (loaded) void refreshDirectory(loaded, page === 'edit');
  };

  // Le message parle de l'écran où l'actualisation a échoué.
  useEffect(() => setRefreshError(null), [page]);

  // Le catalogue copie les noms : celui des privilèges divers suit la langue de l'interface, celui des entités est dans
  // l'annuaire.
  const catalog = useMemo(() => (directory ? buildCatalog(directory) : null), [directory, language]);

  const graph = useAccess(host.gateway, page === 'graph' ? directory : null, survey);
  const failure = refreshError ?? (graph.access && graph.error);

  /** L'environnement connecté, complet une fois lu. */
  const here: EnvironmentOrigin = {
    environment: context?.environment ?? '',
    url: context?.url ?? '',
    organizationId: directory?.organization.id ?? '',
  };

  useEffect(() => host.setUnsaved(dirty), [host, dirty]);

  // On passe toujours par la liste, donc par aucune enquête ouverte, avant d'en ouvrir une autre.
  useEffect(() => {
    if (!survey) setGraphOptions(DEFAULT_OPTIONS);
  }, [survey]);

  // Après un changement de connexion, les identifiants de l'enquête ouverte sont ceux de l'ancien environnement ; après une
  // actualisation, certains n'existent plus. Une langue ne change que sur le menu principal, sans enquête ouverte : ici,
  // l'annuaire vient toujours d'être relu.
  useEffect(() => {
    if (!catalog || !survey) return;
    // Enregistrer dans un autre environnement écraserait l'originale, privée des éléments introuvables ici : sans
    // modification l'enquête se referme, sinon elle continue en copie. Le GUID seul suffit, l'enquête ouverte étant
    // forcément née ou rattachée là où elle a été ouverte.
    if (survey.origin.organizationId !== here.organizationId) {
      if (!dirty) {
        setSurvey(null);
        setPage('surveys');
        return;
      }
      const copy = resolveSurvey(copySurvey(survey, here), catalog);
      setSurvey(copy.survey);
      setMissing(copy.missing);
      setMoved(true);
      return;
    }
    // L'enquête du moment, pas celle du rendu : un choix fait entre les deux serait perdu.
    setSurvey((current) => current && resolveSurvey(current, catalog).survey);
    // Ceux déjà signalés ont quitté l'enquête : cette recherche ne les retrouve pas, leur message doit rester.
    const lost = resolveSurvey(survey, catalog).missing;
    setMissing((known) => [...known, ...lost]);
  }, [catalog]);

  const show = (next: Survey, target: Page, changed: boolean, lost: FilterItem[] = []) => {
    const resolved = catalog ? resolveSurvey(next, catalog) : { survey: next, missing: [] };
    setSurvey(resolved.survey);
    setMissing(resolved.missing);
    setDropped(lost);
    setMoved(false);
    setDirty(changed);
    setPage(target);
  };

  const blank = (source: string | null = null) => {
    const survey = createSurvey(source ?? labels.app.newSurvey, '', '', source);
    return { ...survey, origin: { ...survey.origin, ...here } };
  };

  const open = (id: string, target: Page) =>
    run(async () => {
      const read = readSurvey(await host.surveys.load(id));
      show(read.survey, target, false, read.dropped);
    });

  const copy = (id: string) =>
    run(async () => {
      const read = readSurvey(await host.surveys.load(id));
      show(copySurvey(read.survey, here), 'edit', true, read.dropped);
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
        imported = { ...imported, id: newGuid(), name: labels.app.importedCopy(imported.name) };
      }
      // Venue d'ailleurs, elle entre ici comme une copie.
      if (!isFromEnvironment(imported.origin, here.organizationId)) imported = copySurvey(imported, here);
      show(imported, 'edit', true, read.dropped);
    });

  const remove = (summary: SurveySummary) =>
    run(async () => {
      if (!window.confirm(labels.app.confirmRemove(summary.name))) return;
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
    if (target === 'surveys' && dirty && !window.confirm(labels.app.confirmLeave)) return;
    if (target === 'surveys') {
      setDirty(false);
      setSurvey(null);
    }
    setPage(target);
  };

  return (
    <div class="app">
      <header class="topbar">
        <h1>{labels.app.title}</h1>
        {survey && (
          <nav aria-label={labels.app.survey}>
            <button type="button" class="quiet" onClick={() => leave('surveys')}>
              {labels.app.surveys}
            </button>
            <button type="button" class="quiet" aria-current={page === 'edit' ? 'page' : undefined} onClick={() => leave('edit')}>
              {labels.app.filters}
            </button>
            <button
              type="button"
              class="quiet"
              aria-current={page === 'graph' ? 'page' : undefined}
              disabled={!directory}
              onClick={() => leave('graph')}
            >
              {labels.app.graph}
            </button>
          </nav>
        )}
        {survey && <strong class="current">{survey.name}</strong>}
        <span class="spacer" />
        {survey && (
          <>
            <button type="button" onClick={() => exportSurvey(survey.id)}>
              {labels.app.exportJson}
            </button>
            <button type="button" class="primary" disabled={!dirty} onClick={save}>
              {dirty ? labels.app.save : labels.app.saved}
            </button>
          </>
        )}
        {survey && directory && page !== 'surveys' && (
          <Refresh
            hint={labels.refresh.hints[page]}
            reading={rereading || graph.reading}
            readAt={page === 'graph' ? (graph.access?.directory ?? directory).readAt.access : directory.readAt.tables}
            onRefresh={refresh}
          />
        )}
        <span class="environment">{context?.environment}</span>
      </header>

      {context?.connected === false && (
        <div class="notice error" role="alert">
          <p>{labels.errors.notConnected}</p>
        </div>
      )}
      {error !== null && (
        <div class="notice error" role="alert">
          <p>{errorText(error)}</p>
          {!directory && context?.connected !== false && (
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              {labels.common.retry}
            </button>
          )}
          <button type="button" class="quiet" onClick={() => setError(null)}>
            {labels.common.close}
          </button>
        </div>
      )}
      {failure !== null && (
        <div class="notice error" role="alert">
          <p>{labels.refresh.failed(errorText(failure))}</p>
          <button type="button" onClick={refresh}>
            {labels.common.retry}
          </button>
          <button
            type="button"
            class="quiet"
            onClick={() => {
              setRefreshError(null);
              graph.clearError();
            }}
          >
            {labels.common.close}
          </button>
        </div>
      )}
      {survey && moved && (
        <div class="notice" role="status">
          <p>{labels.app.moved}</p>
          <button type="button" class="quiet" onClick={() => setMoved(false)}>
            {labels.common.close}
          </button>
        </div>
      )}
      {survey && missing.length > 0 && (
        <div class="notice" role="status">
          <p>{labels.app.missing(missing.length, context?.environment ?? '', listItems(missing))}</p>
          <button type="button" class="quiet" onClick={() => setMissing([])}>
            {labels.common.close}
          </button>
        </div>
      )}
      {survey && dropped.length > 0 && (
        <div class="notice" role="status">
          <p>{labels.app.dropped(listItems(dropped))}</p>
          <button type="button" class="quiet" onClick={() => setDropped([])}>
            {labels.common.close}
          </button>
        </div>
      )}
      {directory && directory.warnings.length > 0 && page !== 'surveys' && (
        <div class="notice" role="status">
          <p>{directory.warnings.map((warning) => warning.text()).join(' ')}</p>
        </div>
      )}

      <main>
        {page === 'surveys' && (
          <SurveyList
            surveys={surveys}
            location={host.surveys.location}
            ready={directory !== null}
            organizationId={directory?.organization.id ?? null}
            loading={context?.connected === true && !directory && !error}
            onCreate={() => show(blank(), 'edit', true)}
            onCreateFrom={setImporting}
            onImport={importFile}
            onOpen={(id) => open(id, 'graph')}
            onEdit={(id) => open(id, 'edit')}
            onCopy={copy}
            onExport={exportSurvey}
            onRemove={remove}
            refresh={
              <Refresh hint={labels.refresh.hints.surveys} reading={listing} readAt={listedAt} onRefresh={refresh} />
            }
          >
            <LanguageChoices
              language={language}
              names={directory?.languages ?? null}
              onLanguage={chooseLanguage}
              onNames={setNamesIn}
            />
          </SurveyList>
        )}
        {page === 'edit' && survey && catalog && directory && (
          <SurveyEditor
            gateway={host.gateway}
            survey={survey}
            catalog={catalog}
            users={directory.users}
            readAt={directory.readAt.tables}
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
            access={graph.access}
            url={context?.url ?? ''}
            error={graph.error}
            options={graphOptions}
            onOptions={(change) => setGraphOptions((current) => ({ ...current, ...change }))}
            onRetry={graph.retry}
            onEdit={() => setPage('edit')}
            onExport={(extension, content) =>
              run(async () => void (await host.files.exportFile(fileName(survey, extension), await content())))
            }
          />
        )}
        {page !== 'surveys' && !directory && !error && <p class="placeholder">{labels.app.readingEnvironment}</p>}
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
