import { useMemo, useState } from 'preact/hooks';
import { VERBS, type HierarchySettings } from '../core/model';
import { DIMENSIONS, type Catalog, type Dimension, type Filter, type Ref, type Survey } from '../core/survey';
import type { SourceKind } from '../data/analysis';
import { DIMENSION_LABELS, ACTION_LABELS } from './labels';

interface Props {
  survey: Survey;
  catalog: Catalog;
  hierarchy: HierarchySettings;
  onChange(survey: Survey): void;
  onImport(kind: SourceKind): void;
  onShowGraph(): void;
}

const HINTS: Record<Dimension, string> = {
  entities: 'Choisir quelques entités : avec toutes, le graphe devient vite illisible.',
  privileges: 'Droits sans table : export Excel, audit… Chacun de ceux choisis apparaît sous les entités du graphe.',
  users: "S'ajoutent aux membres des équipes incluses.",
  teams: 'Inclure une équipe revient à enquêter sur ses membres.',
  businessUnits: "Limite les utilisateurs à ces divisions. Les droits venus d'ailleurs restent affichés.",
  roles: "Limite les rôles dessinés. Le panneau de détail signale les chemins ainsi masqués.",
};

const HIERARCHY_TEXT: Record<HierarchySettings['mode'], string> = {
  off: 'désactivée dans cet environnement',
  manager: 'par manager',
  position: 'par poste',
};

/** Rendre des milliers de lignes fige la page ; la recherche fait le tri. */
const VISIBLE_ROWS = 200;

export function SurveyEditor({ survey, catalog, hierarchy, onChange, onImport, onShowGraph }: Props) {
  const [dimension, setDimension] = useState<Dimension>('entities');
  const { options } = survey;
  const setOption = (change: Partial<Survey['options']>) =>
    onChange({ ...survey, options: { ...options, ...change } });
  const setFilter = (filter: Filter) =>
    onChange({ ...survey, filters: { ...survey.filters, [dimension]: filter } });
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
            const count = survey.filters[d].allow.length + survey.filters[d].deny.length;
            return (
              <button type="button" role="tab" key={d} aria-selected={d === dimension} onClick={() => setDimension(d)}>
                {DIMENSION_LABELS[d]}
                {count > 0 && <span class="count">{count}</span>}
              </button>
            );
          })}
        </div>
        <FilterPicker
          key={dimension}
          dimension={dimension}
          items={catalog[dimension]}
          filter={survey.filters[dimension]}
          onChange={setFilter}
          onImport={onImport}
        />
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

type Choice = 'allow' | 'deny' | null;

function FilterPicker({ dimension, items, filter, onChange, onImport }: PickerProps) {
  const [search, setSearch] = useState('');
  const [onlyChosen, setOnlyChosen] = useState(false);
  const choices = useMemo(() => {
    const map = new Map<string, Choice>();
    for (const ref of filter.allow) map.set(ref.id, 'allow');
    for (const ref of filter.deny) map.set(ref.id, 'deny');
    return map;
  }, [filter]);
  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter(
      (r) =>
        (!onlyChosen || choices.has(r.id)) &&
        (!needle || r.label.toLowerCase().includes(needle) || r.key.toLowerCase().includes(needle)),
    );
  }, [items, search, onlyChosen, choices]);
  // Rien n'est retenu sans choix : exclure n'aurait aucun effet.
  const additive = dimension === 'privileges';
  const includeLabel = additive ? 'Choisir' : 'Inclure';
  const choose = (refs: Ref[], choice: Choice) => {
    const ids = new Set(refs.map((r) => r.id));
    const allow = filter.allow.filter((r) => !ids.has(r.id));
    const deny = filter.deny.filter((r) => !ids.has(r.id));
    if (choice === 'allow') allow.push(...refs);
    if (choice === 'deny') deny.push(...refs);
    onChange({ allow, deny });
  };
  return (
    <div role="tabpanel" class="picker">
      <p class="muted">
        {additive
          ? `Choisis : ${filter.allow.length || "aucun, rien n'est ajouté"}`
          : `Inclusions : ${filter.allow.length || 'aucune, tout est retenu'}`}
        {filter.deny.length > 0 && ` · Exclusions : ${filter.deny.length}`}. {HINTS[dimension]}
      </p>
      <div class="actions">
        <input
          type="search"
          placeholder="Rechercher"
          aria-label={`Rechercher dans ${DIMENSION_LABELS[dimension].toLowerCase()}`}
          value={search}
          onInput={(e) => setSearch(e.currentTarget.value)}
        />
        <label>
          <input type="checkbox" checked={onlyChosen} onChange={(e) => setOnlyChosen(e.currentTarget.checked)} />
          Choisis seulement
        </label>
        {search && matches.length > 0 && (
          <button type="button" onClick={() => choose(matches, 'allow')}>
            {includeLabel} les {matches.length} trouvés
          </button>
        )}
        {choices.size > 0 && (
          <button type="button" class="quiet" onClick={() => onChange({ allow: [], deny: [] })}>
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
      <ul class="rows">
        {matches.slice(0, VISIBLE_ROWS).map((ref) => {
          const choice = choices.get(ref.id) ?? null;
          return (
            <li key={ref.id} data-choice={choice ?? undefined}>
              <span class="name">
                {ref.label} {ref.key !== ref.label && !ref.label.startsWith(`${ref.key} (`) && <small>{ref.key}</small>}
              </span>
              <button
                type="button"
                aria-pressed={choice === 'allow'}
                aria-label={`${includeLabel} ${ref.label}`}
                onClick={() => choose([ref], choice === 'allow' ? null : 'allow')}
              >
                {includeLabel}
              </button>
              {!additive && (
                <button
                  type="button"
                  aria-pressed={choice === 'deny'}
                  aria-label={`Exclure ${ref.label}`}
                  onClick={() => choose([ref], choice === 'deny' ? null : 'deny')}
                >
                  Exclure
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {matches.length === 0 && <p>Aucun résultat.</p>}
      {matches.length > VISIBLE_ROWS && (
        <p class="muted">{matches.length - VISIBLE_ROWS} autres résultats. Précisez la recherche pour les voir.</p>
      )}
    </div>
  );
}
