import { formatMoment, labels } from '../labels';
import { Icon } from './Icon';

interface Props {
  /** Ce que le bouton relit sur cet écran. */
  hint: string;
  reading: boolean;
  /** Dernière lecture de ce que l'écran montre ; null : aucune. */
  readAt: Date | null;
  onRefresh(): void;
}

export function Refresh({ hint, reading, readAt, onRefresh }: Props) {
  return (
    <span class="refresh">
      <span class="hint" role="status">
        {reading ? labels.refresh.reading : readAt && labels.refresh.readAt(formatMoment(readAt))}
      </span>
      {/* `disabled` ferait perdre le focus à qui vient d'appuyer au clavier. */}
      <button
        type="button"
        class="square"
        aria-label={labels.refresh.action}
        title={labels.common.pair(labels.refresh.action, hint)}
        aria-disabled={reading}
        onClick={() => !reading && onRefresh()}
      >
        <Icon name="refresh" />
      </button>
    </span>
  );
}
