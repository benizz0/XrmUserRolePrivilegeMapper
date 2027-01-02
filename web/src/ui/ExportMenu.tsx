import { TEXT_FORMATS } from '../core/graphText';
import { labels } from '../labels';
import { Menu } from './Menu';

interface Props {
  onImage(): void;
  onText(format: (typeof TEXT_FORMATS)[number]): void;
  /** null : l'environnement ne s'y prête pas. */
  onPowerBi: (() => void) | null;
}

export function ExportMenu({ onImage, onText, onPowerBi }: Props) {
  const choose = (event: Event, action: () => void) => {
    (event.currentTarget as HTMLElement).closest('details')!.open = false;
    action();
  };
  return (
    <Menu label={labels.export.menu} icon="export" shrinks end>
      <button type="button" class="item" onClick={(e) => choose(e, onImage)}>
        {labels.export.image} <small>.png</small>
      </button>
      {TEXT_FORMATS.map((format) => (
        <button type="button" class="item" key={format.extension} onClick={(e) => choose(e, () => onText(format))}>
          {format.label} <small>.{format.extension}</small>
        </button>
      ))}
      <p class="hint">{labels.export.note}</p>
      <hr />
      <button
        type="button"
        class="item"
        disabled={!onPowerBi}
        aria-describedby="power-bi-note"
        onClick={(e) => choose(e, onPowerBi!)}
      >
        {labels.export.powerBi} <small>.zip</small>
      </button>
      <p class="hint" id="power-bi-note">
        {onPowerBi ? labels.export.powerBiNote : labels.export.powerBiOnline}
      </p>
    </Menu>
  );
}
