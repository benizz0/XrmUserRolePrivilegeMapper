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
import { DIMENSION_LABELS, ACTION_LABELS } from './labels';
import { LinkEditor } from './LinkEditor';
import { OrderList } from './OrderList';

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

const HINTS: Record<Dimension, Record<FilterMode, string>> = {
  entities: {
    include: 'Choisir quelques entités : avec toutes, le graphe devient vite illisible.',
    exclude: 'Toutes les autres entités restent : le graphe devient vite illisible.',
  },
  privileges: {
    include: 'Droits sans table : export Excel, audit… Chacun de ceux choisis apparaît sous les entités du graphe.',
    exclude: '',
  },
  users: {
    include: "S'ajoutent aux membres des équipes incluses.",
    exclude: "Une personne choisie est écartée même si elle est membre d'une équipe incluse.",
  },
  teams: {
    include: 'Inclure une équipe revient à enquêter sur ses membres.',
    exclude: "Retire ces équipes du dessin, pas leurs membres. Le panneau de détail signale les chemins ainsi masqués.",
  },
  businessUnits: {
    include: "Limite les utilisateurs à ces divisions. Les droits venus d'ailleurs restent affichés.",
    exclude: 'Écarte les utilisateurs de ces divisions.',
  },
  roles: {
    include: 'Limite les rôles dessinés. Le panneau de détail signale les chemins ainsi masqués.',
    exclude: 'Retire ces rôles du dessin. Le panneau de détail signale les chemins ainsi masqués.',
  },
};

const MODES: { mode: FilterMode; label: string }[] = [
  { mode: 'include', label: 'Inclure seulement les choisis' },
  { mode: 'exclude', label: 'Exclure les choisis' },
];

/** Ces privilèges s'ajoutent un à un : sans choix rien n'est retenu, exclure n'aurait aucun effet. */
const isAdditive = (dimension: Dimension): boolean => dimension === 'privileges';

function effect(dimension: Dimension, { mode, refs }: Filter): string {
  const count = refs.length;
  if (isAdditive(dimension)) return count === 0 ? "Rien de choisi : rien n'est ajouté." : `Ajoutés au graphe : ${count}.`;
  if (count === 0) return 'Rien de choisi : tout est retenu.';
  return mode === 'include' ? `Retenus : ${count}, et rien d'autre.` : `Tout est retenu, sauf ${count}.`;
}

const HIERARCHY_TEXT: Record<HierarchySettings['mode'], string> = {
  off: 'désactivée dans cet environnement',
  manager: 'par manager',
  position: 'par poste',
};

function orderHint(dimension: Dimension, filter: Filter): string {
  if (!canOrder(filter)) return "En mode exclure, les éléments choisis ne sont pas dans le graphe : il n'y a rien à ordonner.";
  if (filter.order === 'auto') return 'Place calculée pour que les traits se croisent le moins possible.';
  if (filter.refs.length === 0) return 'Choisir des éléments dans la liste pour fixer leur place.';
  if (dimension === 'businessUnits') return 'Ordre des cadres quand le graphe est affiché par division.';
  if (dimension === 'users') return 'Les autres personnes affichées viennent à la suite. Par division, cet ordre vaut dans chaque cadre.';
  return 'Glisser une ligne, ou utiliser ses boutons.';
}

/** Rendre des milliers de lignes fige la page ; la recherche fait le tri. */
const VISIBLE_ROWS = 200;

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
          Nom
          <input value={survey.name} onInput={(e) => onChange({ ...survey, name: e.currentTarget.value })} />
        </label>
        <label class="field">
          Description
          <textarea
            rows={2}
            value={survey.description}
            onInput={(e) => onChange({ ...survey, description: e.currentTarget.value })}
          />
        </label>
        <fieldset>
          <legend>Actions étudiées</legend>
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
                {ACTION_LABELS[verb]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Options</legend>
          <label>
            <input {...check('includeChildBusinessUnits')} />
            Étendre les divisions à leurs enfants
          </label>
          <label>
            <input {...check('hierarchy')} disabled={hierarchy.mode === 'off'} />
            Sécurité hiérarchique ({HIERARCHY_TEXT[hierarchy.mode]})
          </label>
          {hierarchy.mode !== 'off' && options.hierarchy && (
            <p class="muted">
              Les tables retirées de la hiérarchie par un administrateur ne sont pas lisibles par API : elles sont traitées
              comme actives.
            </p>
          )}
          <label>
            <input {...check('includeDisabledUsers')} />
            Utilisateurs désactivés
          </label>
          <label>
            <input {...check('includeApplicationUsers')} />
            Utilisateurs d'application
          </label>
        </fieldset>
        <button type="button" class="primary" onClick={onShowGraph}>
          Afficher le graphe
        </button>
      </div>
      <div class="filters">
        <div class="tabs" role="tablist" aria-label="Filtres">
          {DIMENSIONS.map((d) => {
            const { mode, refs } = survey.filters[d];
            return (
              <button type="button" role="tab" key={d} aria-selected={d === tab} onClick={() => setTab(d)}>
                {DIMENSION_LABELS[d]}
                {refs.length > 0 && <span class="count">{mode === 'exclude' ? `sauf ${refs.length}` : refs.length}</span>}
              </button>
            );
          })}
          <button type="button" role="tab" aria-selected={tab === 'links'} onClick={() => setTab('links')}>
            Liens entre entités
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
  const chosen = useMemo(() => new Set(filter.refs.map((r) => r.id)), [filter]);
  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter(
      (r) =>
        (!onlyChosen || chosen.has(r.id)) &&
        (!needle || r.label.toLowerCase().includes(needle) || r.key.toLowerCase().includes(needle)),
    );
  }, [items, search, onlyChosen, chosen]);
  const toChoose = matches.filter((r) => !chosen.has(r.id));
  const name = DIMENSION_LABELS[dimension];
  return (
    <div role="tabpanel" class="picker">
      {!isAdditive(dimension) && (
        <fieldset class="mode">
          <legend class="sr">Mode de l'onglet {name}</legend>
          {MODES.map(({ mode, label }) => (
            <label key={mode}>
              <input
                type="radio"
                name={`mode-${dimension}`}
                checked={filter.mode === mode}
                onChange={() => onChange({ ...filter, mode })}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      <p class="muted">
        <strong role="status">{effect(dimension, filter)}</strong> {HINTS[dimension][filter.mode]}
      </p>
      <div class="actions">
        <input
          type="search"
          placeholder="Rechercher"
          aria-label={`Rechercher dans ${name.toLowerCase()}`}
          value={search}
          onInput={(e) => setSearch(e.currentTarget.value)}
        />
        <label>
          <input type="checkbox" checked={onlyChosen} onChange={(e) => setOnlyChosen(e.currentTarget.checked)} />
          Choisis seulement
        </label>
        {search && toChoose.length > 0 && (
          <button type="button" onClick={() => onChange({ ...filter, refs: [...filter.refs, ...toChoose] })}>
            Choisir les {toChoose.length} trouvés
          </button>
        )}
        {chosen.size > 0 && (
          <button type="button" class="quiet" onClick={() => onChange({ ...filter, refs: [] })}>
            Tout effacer
          </button>
        )}
        {(dimension === 'entities' || dimension === 'roles') && (
          <>
            <span class="spacer" />
            <button type="button" onClick={() => onImport(dimension === 'roles' ? 'solution' : 'app')}>
              Ajouter depuis une app ou une solution
            </button>
          </>
        )}
      </div>
      <div class="actions">
        <label>
          Ordre dans le graphe{' '}
          <select
            value={canOrder(filter) ? filter.order : 'auto'}
            disabled={!canOrder(filter)}
            onChange={(e) => onChange({ ...filter, order: e.currentTarget.value as FilterOrder })}
          >
            <option value="auto">Automatique</option>
            <option value="manual">Manuel</option>
          </select>
        </label>
        <span class="muted">{orderHint(dimension, filter)}</span>
      </div>
      {canOrder(filter) && filter.order === 'manual' && filter.refs.length > 0 && (
        <OrderList label={`Ordre : ${name}`} refs={filter.refs} onChange={(refs) => onChange({ ...filter, refs })} />
      )}
      <ul class="rows choices">
        {matches.slice(0, VISIBLE_ROWS).map((ref) => (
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
            {filter.mode === 'exclude' && chosen.has(ref.id) && <small>exclu</small>}
          </li>
        ))}
      </ul>
      {matches.length === 0 && <p>Aucun résultat.</p>}
      {matches.length > VISIBLE_ROWS && (
        <p class="muted">{matches.length - VISIBLE_ROWS} autres résultats. Précisez la recherche pour les voir.</p>
      )}
    </div>
  );
}
