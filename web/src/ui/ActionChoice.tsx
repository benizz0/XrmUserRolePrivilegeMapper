import type { Verb } from '../core/model';
import { labels } from '../labels';
import { Menu } from './Menu';

/** Au-delà, les boutons ne tiennent plus à côté de la recherche et de l'export. */
const IN_LINE = 4;

interface Props {
  /** Actions étudiées par l'enquête, dans l'ordre d'affichage. */
  verbs: readonly Verb[];
  /** Vide : toutes. */
  chosen: readonly Verb[];
  onChange(chosen: Verb[]): void;
}

/** Actions à montrer dans le graphe : des boutons côte à côte, ou un menu de cases quand l'enquête en étudie beaucoup. */
export function ActionChoice({ verbs, chosen, onChange }: Props) {
  const set = (verb: Verb, on: boolean) => onChange(verbs.filter((v) => (v === verb ? on : chosen.includes(v))));
  if (verbs.length <= IN_LINE) {
    return (
      <div class="segments" role="group" aria-label={labels.graph.action}>
        <button type="button" aria-pressed={chosen.length === 0} onClick={() => onChange([])}>
          {labels.graph.allActions}
        </button>
        {verbs.map((verb) => (
          <button type="button" key={verb} aria-pressed={chosen.includes(verb)} onClick={() => set(verb, !chosen.includes(verb))}>
            {labels.actions[verb]}
          </button>
        ))}
      </div>
    );
  }
  const names = chosen.map((v) => labels.actions[v]).join(', ');
  return (
    <Menu label={labels.common.pair(labels.graph.action, names || labels.graph.allActions)}>
      <button type="button" class="item" aria-pressed={chosen.length === 0} onClick={() => onChange([])}>
        {labels.graph.allActions}
      </button>
      {verbs.map((verb) => (
        <label key={verb}>
          <input type="checkbox" checked={chosen.includes(verb)} onChange={(e) => set(verb, e.currentTarget.checked)} />
          {labels.actions[verb]}
        </label>
      ))}
    </Menu>
  );
}
