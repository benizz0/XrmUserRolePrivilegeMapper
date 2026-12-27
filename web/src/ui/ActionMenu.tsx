import type { Verb } from '../core/model';
import { labels } from '../labels';
import { Menu } from './Menu';

interface Props {
  /** Actions étudiées par l'enquête, dans l'ordre d'affichage. */
  verbs: readonly Verb[];
  /** Vide : toutes. */
  chosen: readonly Verb[];
  onChange(chosen: Verb[]): void;
}

export function ActionMenu({ verbs, chosen, onChange }: Props) {
  const names = chosen.map((v) => labels.actions[v]).join(', ');
  return (
    <Menu label={labels.common.pair(labels.graph.action, names || labels.graph.allActions)}>
      <button type="button" class="quiet" onClick={() => onChange([])}>
        {labels.graph.allActions}
      </button>
      {verbs.map((verb) => (
        <label key={verb}>
          <input
            type="checkbox"
            checked={chosen.includes(verb)}
            onChange={(e) => onChange(verbs.filter((v) => (v === verb ? e.currentTarget.checked : chosen.includes(v))))}
          />
          {labels.actions[verb]}
        </label>
      ))}
    </Menu>
  );
}
