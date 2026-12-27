import { formatMoment, labels } from '../labels';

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
      <span class="muted" role="status">
        {reading ? labels.refresh.reading : readAt && labels.refresh.readAt(formatMoment(readAt))}
      </span>
      {/* `disabled` ferait perdre le focus à qui vient d'appuyer au clavier. */}
      <button type="button" title={hint} aria-disabled={reading} onClick={() => !reading && onRefresh()}>
        {labels.refresh.action}
      </button>
    </span>
  );
}
