import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { canOrder } from '../core/arrangement';
import { leftOutAsApplication } from '../core/graph';
import { VERBS, type Guid, type HierarchySettings, type User } from '../core/model';
import { surveyedEntities } from '../core/parentalRelations';
import {
  DIMENSIONS,
  type Catalog,
  type Dimension,
  type Filter,
  type FilterMode,
  type FilterOrder,
  type Ref,
  type Survey,
} from '../core/survey';
import type { SourceKind } from '../data/analysis';
import { hasViews, listViews, runView, VIEW_KINDS, type View, type ViewDimension, type Views } from '../data/views';
import type { DataverseGateway } from '../gateway/types';
import { errorText, labels } from '../labels';
import { Icon, type IconName } from './Icon';
import { LinkEditor } from './LinkEditor';
import { Notice } from './Notice';
import { OrderList } from './OrderList';
import { Found, Pager } from './Pager';

interface Props {
  gateway: DataverseGateway;
  survey: Survey;
  catalog: Catalog;
  users: User[];
  hierarchy: HierarchySettings;
  /** Lecture de l'environnement : une nouvelle relit aussi les vues. */
  readAt: Date;
  onChange(survey: Survey): void;
  onImport(kind: SourceKind): void;
  onShowGraph(): void;
}

/** Un onglet par filtre, puis les liens, qui ne filtrent rien. */
type Tab = Dimension | 'links';

const TAB_ICONS: Record<Tab, IconName> = {
  entities: 'entity',
  privileges: 'privilege',
  users: 'user',
  teams: 'team',
  businessUnits: 'units',
  roles: 'role',
  links: 'links',
};

const MODES: readonly FilterMode[] = ['include', 'exclude'];

/** Ces privilèges s'ajoutent un à un : sans choix rien n'est retenu, exclure n'aurait aucun effet. */
const isAdditive = (dimension: Dimension): boolean => dimension === 'privileges';

function effect(dimension: Dimension, { mode, refs }: Filter): string {
  const count = refs.length;
  const text = labels.editor;
  if (isAdditive(dimension)) return count === 0 ? text.nothingAdded : text.added(count);
  if (count === 0) return text.everything;
  return mode === 'include' ? text.only(count) : text.allBut(count);
}

/** Le graphe recevrait presque toutes les tables de l'environnement. */
const isTooWide = (dimension: Dimension, { mode, refs }: Filter): boolean =>
  dimension === 'entities' && (refs.length === 0 || mode === 'exclude');

function orderHint(dimension: Dimension, filter: Filter): string {
  const text = labels.order;
  if (!canOrder(filter)) return text.excluded;
  if (filter.order === 'auto') return text.automatic;
  if (filter.refs.length === 0) return text.empty;
  if (dimension === 'businessUnits') return text.units;
  if (dimension === 'users') return text.users;
  return text.howTo;
}

/** Rendre des milliers de lignes fige la page. */
const PAGE_ROWS = 50;

/**
 * Convention de nommage, pas une preuve : certains utilisateurs d'application n'ont pas de « # ». Le graphe se fie à
 * leur nature, voir `leftOutAsApplication`.
 */
const hasHash = (ref: Ref): boolean => ref.label.startsWith('#');

export function SurveyEditor(props: Props) {
  const { gateway, survey, catalog, users, hierarchy, readAt, onChange, onImport, onShowGraph } = props;
  const [tab, setTab] = useState<Tab>('entities');
  const { options, links } = survey;
  const leftOut = useMemo(
    () => new Set(users.filter((u) => leftOutAsApplication(u, options)).map((u) => u.id)),
    [users, options],
  );
  const surveyed = useMemo(
    () => surveyedEntities(survey.filters.entities, catalog.entities),
    [survey.filters.entities, catalog.entities],
  );
  const setOption = (change: Partial<Survey['options']>) =>
    onChange({ ...survey, options: { ...options, ...change } });
  const changedLinks = [links.added.length && `+${links.added.length}`, links.removed.length && `−${links.removed.length}`]
    .filter(Boolean)
    .join(' ');
  const check = (key: Exclude<keyof Survey['options'], 'verbs'>) => ({
    type: 'checkbox' as const,
    checked: options[key],
    onChange: (e: Event) => setOption({ [key]: (e.currentTarget as HTMLInputElement).checked }),
  });
  const tabButton = (to: Tab, name: string, state: string | number) => (
    <button type="button" role="tab" key={to} aria-selected={to === tab} onClick={() => setTab(to)}>
      <Icon name={TAB_ICONS[to]} />
      {name}
      <span class="count">{state}</span>
    </button>
  );
  return (
    <div class="editor">
      <div class="rail">
        <div class="tabs" role="tablist" aria-orientation="vertical" aria-label={labels.app.filters}>
          {DIMENSIONS.map((d) => {
            const { mode, refs } = survey.filters[d];
            const state = mode === 'exclude' ? labels.editor.except(refs.length) : refs.length;
            return tabButton(d, labels.dimensions[d], refs.length > 0 ? state : labels.editor.untouched[d]);
          })}
          {tabButton('links', labels.editor.links, changedLinks || labels.editor.untouched.links)}
        </div>
        <button type="button" class="primary" onClick={onShowGraph}>
          {labels.editor.showGraph}
          <Icon name="arrow" />
        </button>
      </div>
      <div class="sheet">
        {tab === 'links' ? (
          <LinkEditor
            gateway={gateway}
            links={links}
            entities={catalog.entities}
            surveyed={surveyed}
            onChange={(next) => onChange({ ...survey, links: next })}
          />
        ) : (
          <FilterPicker
            key={tab}
            gateway={gateway}
            dimension={tab}
            items={catalog[tab]}
            filter={survey.filters[tab]}
            leftOut={leftOut}
            readAt={readAt}
            onChange={(filter) => onChange({ ...survey, filters: { ...survey.filters, [tab]: filter } })}
            onImport={onImport}
          />
        )}
      </div>
      <div class="settings">
        <label class="field">
          {labels.editor.name}
          <input value={survey.name} onInput={(e) => onChange({ ...survey, name: e.currentTarget.value })} />
        </label>
        <label class="field">
          {labels.editor.description}
          <textarea
            rows={2}
            value={survey.description}
            onInput={(e) => onChange({ ...survey, description: e.currentTarget.value })}
          />
        </label>
        <fieldset>
          <legend>{labels.editor.actions}</legend>
          <div class="checks">
            {VERBS.map((verb) => (
              <label key={verb}>
                <input
                  type="checkbox"
                  checked={options.verbs.includes(verb)}
                  // Une enquête sans action n'aurait rien à montrer.
                  disabled={options.verbs.length === 1 && options.verbs[0] === verb}
                  onChange={(e) =>
                    setOption({
                      verbs: VERBS.filter((v) => (v === verb ? e.currentTarget.checked : options.verbs.includes(v))),
                    })
                  }
                />
                {labels.actions[verb]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>{labels.editor.options}</legend>
          <label>
            <input {...check('includeChildBusinessUnits')} />
            {labels.editor.childUnits}
          </label>
          <label>
            <input {...check('hierarchy')} disabled={hierarchy.mode === 'off'} />
            {labels.editor.hierarchy(hierarchy.mode)}
          </label>
          {hierarchy.mode !== 'off' && options.hierarchy && <p class="hint">{labels.editor.hierarchyNote}</p>}
          <label>
            <input {...check('includeDisabledUsers')} />
            {labels.editor.disabledUsers}
          </label>
          <label>
            <input {...check('includeApplicationUsers')} />
            {labels.editor.applicationUsers}
          </label>
          <label>
            <input {...check('hideTeams')} aria-describedby={options.hideTeams ? 'hide-teams-note' : undefined} />
            {labels.editor.hideTeams}
          </label>
          {options.hideTeams && (
            <Notice level="warning" boxed still id="hide-teams-note">
              {labels.editor.hideTeamsNote}
            </Notice>
          )}
        </fieldset>
      </div>
    </div>
  );
}

interface PickerProps {
  gateway: DataverseGateway;
  dimension: Dimension;
  items: Ref[];
  filter: Filter;
  /** Utilisateurs que le graphe écarte, même choisis. */
  leftOut: ReadonlySet<Guid>;
  readAt: Date;
  onChange(filter: Filter): void;
  onImport(kind: SourceKind): void;
}

function FilterPicker({ gateway, dimension, items, filter, leftOut, readAt, onChange, onImport }: PickerProps) {
  const [search, setSearch] = useState('');
  const [onlyChosen, setOnlyChosen] = useState(false);
  const [hideHash, setHideHash] = useState(false);
  const [inView, setInView] = useState<ViewResult>(null);
  const [wantedPage, setPage] = useState(0);
  const chosen = useMemo(() => new Set(filter.refs.map((r) => r.id)), [filter]);
  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter(
      (r) =>
        (!onlyChosen || chosen.has(r.id)) &&
        (!hideHash || !hasHash(r)) &&
        (!inView || (inView !== 'pending' && inView.has(r.id))) &&
        (!needle || r.label.toLowerCase().includes(needle) || r.key.toLowerCase().includes(needle)),
    );
  }, [items, search, onlyChosen, hideHash, chosen, inView]);
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_ROWS));
  // Avec « Choisis seulement », décocher raccourcit la liste : la dernière page peut disparaître.
  const page = Math.min(wantedPage, pageCount - 1);
  const toChoose = matches.filter((r) => !chosen.has(r.id));
  const name = labels.dimensions[dimension];
  const list = useRef<HTMLUListElement>(null);
  // Une autre page est une autre liste : elle s'ouvre en haut.
  useLayoutEffect(() => void (list.current!.scrollTop = 0), [page]);
  const hiddenChosen = hideHash ? filter.refs.filter(hasHash).length : 0;
  // En mode exclure, l'absence du graphe est justement ce qui est demandé.
  const withoutEffect = filter.mode === 'include' ? filter.refs.filter((r) => leftOut.has(r.id)).length : 0;
  const hint = labels.editor.hints[dimension][filter.mode];
  const manual = canOrder(filter) && filter.order === 'manual' && filter.refs.length > 0;
  return (
    <div role="tabpanel" class="picker">
      <header>
        <h2>{name}</h2>
        {!isAdditive(dimension) && (
          <fieldset class="segments">
            <legend class="sr">{labels.editor.mode(name)}</legend>
            {MODES.map((mode) => (
              <label key={mode}>
                <input
                  type="radio"
                  name={`mode-${dimension}`}
                  checked={filter.mode === mode}
                  onChange={() => onChange({ ...filter, mode })}
                />
                {labels.editor.modes[mode]}
              </label>
            ))}
          </fieldset>
        )}
      </header>
      <p class="muted">
        <strong role="status">{effect(dimension, filter)}</strong> {!isTooWide(dimension, filter) && hint}
      </p>
      {isTooWide(dimension, filter) && (
        <Notice level="warning" boxed still>
          {hint}
        </Notice>
      )}
      {dimension === 'users' && (
        // Toujours présente : une zone ajoutée avec son texte n'est pas toujours annoncée.
        <div role="status">
          {withoutEffect > 0 && (
            <Notice level="warning" boxed still>
              {labels.editor.leftOutApplications(withoutEffect)}
            </Notice>
          )}
        </div>
      )}
      <div class="tools">
        <input
          type="search"
          placeholder={labels.common.search}
          aria-label={labels.editor.searchIn(name)}
          value={search}
          onInput={(e) => {
            setSearch(e.currentTarget.value);
            setPage(0);
          }}
        />
        {hasViews(dimension) && (
          <ViewChoice
            gateway={gateway}
            dimension={dimension}
            items={items}
            result={inView}
            readAt={readAt}
            onResult={(result) => {
              setInView(result);
              // Pas à l'arrivée du résultat : celui d'une vue actualisée remplace l'ancien sans changer de page.
              if (result === null || result === 'pending') setPage(0);
            }}
          />
        )}
        <label>
          <input
            type="checkbox"
            checked={onlyChosen}
            onChange={(e) => {
              setOnlyChosen(e.currentTarget.checked);
              setPage(0);
            }}
          />
          {labels.editor.onlyChosen}
        </label>
        {dimension === 'users' && (
          <span class="tools">
            <label>
              <input
                type="checkbox"
                checked={hideHash}
                onChange={(e) => {
                  setHideHash(e.currentTarget.checked);
                  setPage(0);
                }}
              />
              {labels.editor.hideHash}
            </label>
            <span class="hint" role="status">
              {hiddenChosen > 0 && labels.editor.hiddenChosen(hiddenChosen)}
            </span>
          </span>
        )}
        {(dimension === 'entities' || dimension === 'roles') && (
          <button type="button" class="apart" onClick={() => onImport(dimension === 'roles' ? 'solution' : 'app')}>
            {labels.editor.addFrom}
          </button>
        )}
      </div>
      {manual && (
        <div class="framed">
          <div class="strip">
            <h3>{labels.order.list(name)}</h3>
            <span class="hint">{orderHint(dimension, filter)}</span>
          </div>
          <OrderList label={labels.order.list(name)} refs={filter.refs} onChange={(refs) => onChange({ ...filter, refs })} />
        </div>
      )}
      <div class="framed listing">
        <div class="strip">
          {/* « Aucun résultat » serait faux tant que la vue n'a pas répondu. */}
          {inView !== 'pending' && <Found page={page} pageCount={pageCount} total={matches.length} />}
          {(search || inView) && toChoose.length > 0 && (
            <button type="button" class="link" onClick={() => onChange({ ...filter, refs: [...filter.refs, ...toChoose] })}>
              {labels.editor.chooseFound(toChoose.length)}
            </button>
          )}
          {chosen.size > 0 && (
            <button type="button" class="link" onClick={() => onChange({ ...filter, refs: [] })}>
              {labels.editor.clear}
            </button>
          )}
          <label class="apart" title={orderHint(dimension, filter)}>
            {labels.order.label}{' '}
            <select
              value={canOrder(filter) ? filter.order : 'auto'}
              disabled={!canOrder(filter)}
              onChange={(e) => onChange({ ...filter, order: e.currentTarget.value as FilterOrder })}
            >
              <option value="auto">{labels.order.auto}</option>
              <option value="manual">{labels.order.manual}</option>
            </select>
          </label>
          {/* En automatique, la bulle du choix suffit : il n'y a rien à faire. */}
          {!manual && (!canOrder(filter) || filter.order === 'manual') && (
            <p class="hint">{orderHint(dimension, filter)}</p>
          )}
        </div>
        <ul class="rows choices" ref={list}>
          {matches.slice(page * PAGE_ROWS, (page + 1) * PAGE_ROWS).map((ref) => (
            <li key={ref.id}>
              <label>
                <input
                  type="checkbox"
                  checked={chosen.has(ref.id)}
                  onChange={(e) =>
                    onChange({
                      ...filter,
                      refs: e.currentTarget.checked ? [...filter.refs, ref] : filter.refs.filter((r) => r.id !== ref.id),
                    })
                  }
                />
                <span class="name">{ref.label}</span>
                {ref.key !== ref.label && !ref.label.startsWith(`${ref.key} (`) && <small>{ref.key}</small>}
              </label>
              {filter.mode === 'exclude' && chosen.has(ref.id) && <small>{labels.editor.excluded}</small>}
            </li>
          ))}
        </ul>
        <Pager label={labels.pager.list(name)} page={page} pageCount={pageCount} onChange={setPage} />
      </div>
    </div>
  );
}

/** null : aucune vue choisie. `pending` : vue sans réponse, en cours ou en échec ; la liste entière passerait pour la sienne. */
type ViewResult = ReadonlySet<Guid> | 'pending' | null;

interface ViewChoiceProps {
  gateway: DataverseGateway;
  dimension: ViewDimension;
  items: Ref[];
  result: ViewResult;
  readAt: Date;
  onResult(result: ViewResult): void;
}

const findView = (views: Views, id: Guid): View | null =>
  VIEW_KINDS.flatMap((kind) => views[kind]).find((v) => v.id === id) ?? null;

function ViewChoice({ gateway, dimension, items, result, readAt, onResult }: ViewChoiceProps) {
  const [views, setViews] = useState<Views | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<unknown>(null);
  /** Nom de la vue choisie, quand une actualisation ne la retrouve pas. */
  const [gone, setGone] = useState<string | null>(null);
  /** Numéro du dernier choix : la réponse d'une vue quittée entre-temps est ignorée. */
  const turn = useRef(0);

  /** `refreshed` : même vue, son résultat reste affiché jusqu'au suivant, ou si elle échoue. */
  const choose = (next: View | null, refreshed = false) => {
    const mine = ++turn.current;
    setView(next);
    setError(null);
    setGone(null);
    if (!refreshed) onResult(next && 'pending');
    if (!next) return;
    runView(gateway, dimension, next).then(
      (ids) => mine === turn.current && onResult(ids),
      (e: unknown) => mine === turn.current && setError(e),
    );
  };

  /** La liste arrive après d'autres choix : elle doit lire ceux du moment. */
  const latest = useRef({ views, view, result, choose });
  latest.current = { views, view, result, choose };
  useEffect(() => {
    let current = true;
    void listViews(gateway, dimension, latest.current.views).then((list) => {
      if (!current) return;
      setViews(list);
      const { view: chosen, result: shown, choose: chooseAgain } = latest.current;
      if (!chosen) return;
      const again = findView(list, chosen.id);
      chooseAgain(again, again !== null && shown !== 'pending');
      if (!again) setGone(chosen.name);
    });
    return () => {
      current = false;
    };
  }, [gateway, dimension, readAt]);
  useEffect(() => () => void turn.current++, []);

  const status = () => {
    if (error !== null || !result) return '';
    if (result === 'pending') return labels.views.running;
    return labels.views.found(items.filter((r) => result.has(r.id)).length);
  };

  return (
    <>
      <label>
        {labels.views.label}{' '}
        <select
          value={view?.id ?? ''}
          disabled={!views}
          onChange={(e) => choose(findView(views!, e.currentTarget.value))}
        >
          <option value="">{views ? labels.views.none : labels.common.loading}</option>
          {VIEW_KINDS.map(
            (kind) =>
              views &&
              views[kind].length > 0 && (
                <optgroup key={kind} label={labels.views.kinds[kind]}>
                  {views[kind].map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </optgroup>
              ),
          )}
        </select>
      </label>
      <span class="hint" role="status">
        {status()}
      </span>
      {views && views.warnings.length > 0 && (
        <Notice level="warning" boxed still>
          {views.warnings.map((warning) => warning()).join(' ')}
        </Notice>
      )}
      {gone !== null && (
        <Notice level="warning" boxed onClose={() => setGone(null)}>
          {labels.views.gone(gone)}
        </Notice>
      )}
      {view && error !== null && (
        <Notice level="error" boxed onRetry={() => choose(view, result !== 'pending')}>
          {(result === 'pending' ? labels.views.failed : labels.refresh.failed)(errorText(error))}
        </Notice>
      )}
    </>
  );
}
