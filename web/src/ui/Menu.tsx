import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';

interface Props {
  label: string;
  children: ComponentChildren;
}

/** Volet sous un bouton. Se ferme avec Échap, ou quand le focus en sort. */
export function Menu({ label, children }: Props) {
  const summary = useRef<HTMLElement>(null);
  return (
    <details
      class="menu"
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
      <summary ref={summary}>{label}</summary>
      {/* Peut recevoir le focus : sinon, cliquer le texte d'une case le ferait sortir et fermerait le volet avant le clic. */}
      <div tabIndex={-1}>{children}</div>
    </details>
  );
}
