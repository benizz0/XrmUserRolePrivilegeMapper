import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { Icon, type IconName } from './Icon';

interface Props {
  label: string;
  icon?: IconName;
  /** Le nom s'efface quand la place manque : l'icône reste, et le nom reste lu par un lecteur d'écran. */
  shrinks?: boolean;
  /** Volet aligné sur le bord droit du bouton. */
  end?: boolean;
  children: ComponentChildren;
}

/** Volet sous un bouton. Se ferme avec Échap, ou quand le focus en sort. */
export function Menu({ label, icon, shrinks, end, children }: Props) {
  const summary = useRef<HTMLElement>(null);
  return (
    <details
      class={end ? 'menu end' : 'menu'}
      onFocusOut={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !e.currentTarget.open) return;
        // Avant de fermer : l'élément masqué perdrait le focus, et le clavier repartirait du début de la page.
        summary.current!.focus();
        e.currentTarget.open = false;
      }}
    >
      <summary ref={summary} title={shrinks ? label : undefined}>
        {icon && <Icon name={icon} />}
        <span class={shrinks ? 'shrinks' : undefined}>{label}</span>
        {!icon && <Icon name="down" />}
      </summary>
      {/* Peut recevoir le focus : sinon, cliquer le texte d'une case le ferait sortir et fermerait le volet avant le clic. */}
      <div tabIndex={-1}>{children}</div>
    </details>
  );
}
