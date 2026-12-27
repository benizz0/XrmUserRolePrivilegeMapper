import { useMemo, useState } from 'preact/hooks';
import { canOrder } from '../core/arrangement';
import { VERBS, type HierarchySettings } from '../core/model';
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
import { labels } from '../labels';
import { LinkEditor } from './LinkEditor';
import { OrderList } from './OrderList';
import { Pager } from './Pager';

interface Props {
  survey: Survey;
  catalog: Catalog;
  hierarchy: HierarchySettings;
  onChange(survey: Survey): void;
  onImport(kind: SourceKind): void;
  onShowGraph(): void;
}

/** Un onglet par filtre, puis les liens, qui ne filtrent rien. */
type Tab = Dimension | 'links';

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

export function SurveyEditor({ survey, catalog, hierarchy, onChange, onImport, onShowGraph }: Props) {
  const [tab, setTab] = useState<Tab>('entities');
  const { options, links } = survey;
  const setOption = (change: Partial<Survey['options']>) =>
    onChange({ ...survey, options: { ...options, ...change } });
  const changedLinks = [links.added.length && `+${links.added.length}`, links.removed.length && `−${links.removed.length}`]
    .filter(Boolean)
    .join(' ');
  const check = (key: 'includeChildBusinessUnits' | 'includeDisabledUsers' | 'includeApplicationUsers' | 'hierarchy') => ({
    type: 'checkbox' as const,
    checked: options[key],
    onChange: (e: Event) => setOption({ [key]: (e.currentTarget as HTMLInputElement).checked }),
  });
  return (
    <div class="page editor">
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
          {hierarchy.mode !== 'off' && options.hierarchy && (
            <p class="muted">{labels.editor.hierarchyNote}</p>
          )}
          <label>
            <input {...check('includeDisabledUsers')} />
            {labels.editor.disabledUsers}
          </label>
          <label>
            <input {...check('includeApplicationUsers')} />
            {labels.editor.applicationUsers}
          </label>
        </fieldset>
        <button type="button" class="primary" onClick={onShowGraph}>
          {labels.editor.showGraph}
        </button>
      </div>
      <div class="filters">
        <div class="tabs" role="tablist" aria-label={labels.app.filters}>
          {DIMENSIONS.map((d) => {
            const { mode, refs } = survey.filters[d];
            return (
              <button type="button" role="tab" key={d} aria-selected={d === tab} onClick={() => setTab(d)}>
                {labels.dimensions[d]}
                {refs.length > 0 && <span class="count">{mode === 'exclude' ? labels.editor.except(refs.length) : refs.length}</span>}
              </button>
            );
          })}
          <button type="button" role="tab" aria-selected={tab === 'links'} onClick={() => setTab('links')}>
            {labels.editor.links}
            {changedLinks && <span class="count">{changedLinks}</span>}
          </button>
        </div>
        {tab === 'links' ? (
          <LinkEditor links={links} entities={catalog.entities} onChange={(next) => onChange({ ...survey, links: next })} />
        ) : (
          <FilterPicker
            key={tab}
            dimension={tab}
            items={catalog[tab]}
            filter={survey.filters[tab]}
            onChange={(filter) => onChange({ ...survey, filters: { ...survey.filters, [tab]: filter } })}
            onImport={onImport}
          />
        )}
      </div>
    </div>
  );
}

interface PickerProps {
  dimension: Dimension;
  items: Ref[];
  filter: Filter;
  onChange(filter: Filter): void;
  onImport(kind: SourceKind): void;
}

function FilterPicker({ dimension, items, filter, onChange, onImport }: PickerProps) {
  const [search, setSearch] = useState('');
  const [onlyChosen, setOnlyChosen] = useState(false);
  const [wantedPage, setPage] = useState(0);
  const chosen = useMemo(() => new Set(filter.refs.map((r) => r.id)), [filter]);
  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter(
      (r) =>
        (!onlyChosen || chosen.has(r.id)) &&
        (!needle || r.label.toLowerCase().includes(needle) || r.key.toLowerCase().includes(needle)),
    );
  }, [items, search, onlyChosen, chosen]);
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_ROWS));
  // Avec « Choisis seulement », décocher raccourcit la liste : la dernière page peut disparaître.
  const page = Math.min(wantedPage, pageCount - 1);
  const toChoose = matches.filter((r) => !chosen.has(r.id));
  const name = labels.dimensions[dimension];
  return (
    <div role="tabpanel" class="picker">
      {!isAdditive(dimension) && (
        <fieldset class="mode">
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
      <p class="muted">
        <strong role="status">{effect(dimension, filter)}</strong> {labels.editor.hints[dimension][filter.mode]}
      </p>
      <div class="actions">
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
        {search && toChoose.length > 0 && (
          <button type="button" onClick={() => onChange({ ...filter, refs: [...filter.refs, ...toChoose] })}>
            {labels.editor.chooseFound(toChoose.length)}
          </button>
        )}
        {chosen.size > 0 && (
          <button type="button" class="quiet" onClick={() => onChange({ ...filter, refs: [] })}>
            {labels.editor.clear}
          </button>
        )}
        {(dimension === 'entities' || dimension === 'roles') && (
          <>
            <span class="spacer" />
            <button type="button" onClick={() => onImport(dimension === 'roles' ? 'solution' : 'app')}>
              {labels.editor.addFrom}
            </button>
          </>
        )}
      </div>
      <div class="actions">
        <label>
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
        <span class="muted">{orderHint(dimension, filter)}</span>
      </div>
      {canOrder(filter) && filter.order === 'manual' && filter.refs.length > 0 && (
        <OrderList label={labels.order.list(name)} refs={filter.refs} onChange={(refs) => onChange({ ...filter, refs })} />
      )}
      <Pager label={labels.pager.list(name)} page={page} pageCount={pageCount} total={matches.length} onChange={setPage} />
      <ul class="rows choices">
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
              <span class="name">
                {ref.label} {ref.key !== ref.label && !ref.label.startsWith(`${ref.key} (`) && <small>{ref.key}</small>}
              </span>
            </label>
            {filter.mode === 'exclude' && chosen.has(ref.id) && <small>{labels.editor.excluded}</small>}
          </li>
        ))}
      </ul>
    </div>
  );
}
