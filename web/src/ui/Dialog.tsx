import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useId } from 'preact/hooks';
import { labels } from '../labels';

interface Props {
  /** Rempli au montage : ce qui ouvre la fenêtre s'en sert pour la fermer. */
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  /** Hauteur fixe : la fenêtre ne change pas de taille quand son contenu change. */
  tall?: boolean;
  /** Bande du bas ; absente sans rien à valider. */
  footer?: ComponentChildren;
  onClose(): void;
  children: ComponentChildren;
}

export function Dialog({ dialog, title, tall, footer, onClose, children }: Props) {
  const id = useId();
  useEffect(() => dialog.current!.showModal(), []);
  return (
    // Peut recevoir le focus : quand le bouton utilisé disparaît, il reste ainsi dans la fenêtre.
    <dialog ref={dialog} class={tall ? 'tall' : undefined} tabIndex={-1} onClose={onClose} aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" onClick={() => dialog.current!.close()}>
          {labels.common.close}
        </button>
      </header>
      <div class="body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  );
}
