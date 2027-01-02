import type { ComponentChildren } from 'preact';
import { labels } from '../labels';
import { Icon } from './Icon';

export type Level = 'error' | 'warning' | 'information';

interface Props {
  level: Level;
  children: ComponentChildren;
  /** Dans une fenêtre, un onglet ou une fiche ; sinon, un bandeau sur toute la largeur. */
  boxed?: boolean;
  /** Présent dès l'ouverture de ce qui le contient, ou dans une zone déjà annoncée : ne pas l'annoncer encore. */
  still?: boolean;
  id?: string;
  onRetry?(): void;
  onClose?(): void;
}

/** Un message, dans l'un des trois niveaux. L'icône le dit aussi à qui ne voit pas la couleur. */
export function Notice({ level, children, boxed, still, id, onRetry, onClose }: Props) {
  return (
    <div
      class={`notice ${level}${boxed ? ' boxed' : ''}`}
      id={id}
      role={still ? undefined : level === 'error' ? 'alert' : 'status'}
    >
      <Icon name={level} label={labels.common.levels[level]} />
      <p>{children}</p>
      {(onRetry || onClose) && (
        <span class="actions">
          {onRetry && (
            <button type="button" onClick={onRetry}>
              {labels.common.retry}
            </button>
          )}
          {onClose && (
            <button type="button" onClick={onClose}>
              {labels.common.close}
            </button>
          )}
        </span>
      )}
    </div>
  );
}
