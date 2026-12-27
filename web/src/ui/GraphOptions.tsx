import type { ComponentChildren } from 'preact';
import type { EntityGrouping } from '../core/arrangement';
import { DEFAULT_SPACING, SPACING_LIMITS, type Spacing } from '../core/layout';
import type { Verb } from '../core/model';
import { labels } from '../labels';
import { ActionMenu } from './ActionMenu';

/** Choix faits dans la page du graphe. Gardés tant que l'enquête est ouverte, jamais enregistrés avec elle. */
export interface GraphOptions {
  /** Panneau affiché. */
  open: boolean;
  /** Vide : toutes. */
  verbs: readonly Verb[];
  byUnit: boolean;
  /** null : selon le nombre d'utilisateurs. */
  grouping: boolean | null;
  entities: EntityGrouping;
  linked: boolean;
  airy: boolean;
  spacing: Spacing;
}

export const DEFAULT_OPTIONS: GraphOptions = {
  open: false,
  verbs: [],
  byUnit: true,
  grouping: null,
  entities: 'none',
  linked: true,
  airy: false,
  spacing: DEFAULT_SPACING,
};

interface Props {
  id: string;
  options: GraphOptions;
  onChange(change: Partial<GraphOptions>): void;
  /** Actions étudiées par l'enquête. */
  verbs: readonly Verb[];
  /** Ce que `grouping` donne une fois décidé. */
  grouped: boolean;
  hasSiteMap: boolean;
  /** Menu d'export, en bas du panneau. */
  children: ComponentChildren;
}

/** Panneau à gauche du graphe. Fermé, il reste dans la page : le bouton qui l'ouvre désigne toujours un élément présent. */
export function GraphOptionsPanel({ id, options, onChange, verbs, grouped, hasSiteMap, children }: Props) {
  const { spacing } = options;
  const slider = (key: keyof Spacing, label: string) => (
    <label class="slider">
      <span>{label}</span>
      {/* Le curseur annonce déjà sa valeur : la lire aussi dans son nom la répéterait. */}
      <span aria-hidden="true">{spacing[key]}</span>
      <input
        type="range"
        {...SPACING_LIMITS[key]}
        value={spacing[key]}
        onInput={(e) => onChange({ spacing: { ...spacing, [key]: e.currentTarget.valueAsNumber } })}
      />
    </label>
  );
  return (
    <aside class="graph-options" id={id} aria-label={labels.graph.options} hidden={!options.open}>
      <ActionMenu verbs={verbs} chosen={options.verbs} onChange={(chosen) => onChange({ verbs: chosen })} />
      <label>
        <input type="checkbox" checked={options.byUnit} onChange={(e) => onChange({ byUnit: e.currentTarget.checked })} />
        {labels.graph.byUnit}
      </label>
      <label>
        <input type="checkbox" checked={grouped} onChange={(e) => onChange({ grouping: e.currentTarget.checked })} />
        {labels.graph.groupIdentical}
      </label>
      <label class="choice">
        {labels.graph.entities}
        <select value={options.entities} onChange={(e) => onChange({ entities: e.currentTarget.value as EntityGrouping })}>
          <option value="none">{labels.graph.notGrouped}</option>
          <option value="category">{labels.graph.likeDynamics}</option>
          <option value="siteMap" disabled={!hasSiteMap}>
            {hasSiteMap ? labels.graph.bySiteMap : labels.graph.noSiteMap}
          </option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={options.linked} onChange={(e) => onChange({ linked: e.currentTarget.checked })} />
        {labels.graph.keepClose}
      </label>
      <label>
        <input type="checkbox" checked={options.airy} onChange={(e) => onChange({ airy: e.currentTarget.checked })} />
        {labels.graph.airy}
      </label>
      <fieldset>
        <legend>{labels.graph.spacing}</legend>
        {slider('columnGap', labels.graph.columnGap)}
        {slider('maxRows', labels.graph.maxRows)}
        <button type="button" onClick={() => onChange({ spacing: DEFAULT_SPACING })}>
          {labels.graph.resetSpacing}
        </button>
      </fieldset>
      {children}
    </aside>
  );
}
