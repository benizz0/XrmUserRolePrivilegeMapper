import { TEXT_FORMATS } from '../core/graphText';
import { labels } from '../labels';
import { Menu } from './Menu';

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
    </Menu>
  );
}
