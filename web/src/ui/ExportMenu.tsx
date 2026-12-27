import { TEXT_FORMATS } from '../core/graphText';
import { labels } from '../labels';

interface Props {
  onImage(): void;
  onText(format: (typeof TEXT_FORMATS)[number]): void;
}

export function ExportMenu({ onImage, onText }: Props) {
  const choose = (event: Event, action: () => void) => {
    (event.currentTarget as HTMLElement).closest('details')!.open = false;
    action();
  };
  return (
    <details
      class="menu"
      onFocusOut={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.open = false;
      }}
    >
      <summary>{labels.export.menu}</summary>
      <div>
        <button type="button" class="quiet" onClick={(e) => choose(e, onImage)}>
          {labels.export.image}
        </button>
        {TEXT_FORMATS.map((format) => (
          <button type="button" class="quiet" key={format.extension} onClick={(e) => choose(e, () => onText(format))}>
            {format.label} <small>.{format.extension}</small>
          </button>
        ))}
        <p class="muted">{labels.export.note}</p>
      </div>
    </details>
  );
}
