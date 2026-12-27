import { useLayoutEffect, useRef } from 'preact/hooks';
import { labels } from '../labels';

interface Props {
  label: string;
  /** À partir de 0. */
  page: number;
  pageCount: number;
  /** Nombre de résultats, toutes pages comprises. */
  total: number;
  onChange(page: number): void;
}

/** Total des résultats, et de quoi changer de page quand il y en a plusieurs. */
export function Pager({ label, page, pageCount, total, onChange }: Props) {
  const nav = useRef<HTMLElement>(null);
  const clicked = useRef<'previous' | 'next' | null>(null);

  // Au bout de la liste, le bouton utilisé s'éteint et le navigateur lui retire le focus : il passe à l'autre.
  // Dès le rendu : un effet différé pourrait s'exécuter après le clic suivant, et consommer sa demande.
  useLayoutEffect(() => {
    const used = clicked.current;
    clicked.current = null;
    if (!used || !nav.current) return;
    const [previous, next] = nav.current.querySelectorAll('button');
    const [first, other] = used === 'previous' ? [previous!, next!] : [next!, previous!];
    (first.disabled ? other : first).focus();
  }, [page]);

  const go = (to: number, button: 'previous' | 'next') => {
    clicked.current = button;
    onChange(to);
  };
  const text = labels.pager;
  return (
    <div class="actions">
      {pageCount > 1 && (
        <nav class="actions" aria-label={label} ref={nav}>
          <button type="button" disabled={page === 0} onClick={() => go(page - 1, 'previous')}>
            {text.previous}
          </button>
          <button type="button" disabled={page === pageCount - 1} onClick={() => go(page + 1, 'next')}>
            {text.next}
          </button>
        </nav>
      )}
      {/* Toujours présent : un lecteur d'écran n'annonce que les changements d'une zone déjà dans la page. */}
      <span class="muted" role="status">
        {total === 0 ? labels.common.noResult : text.position(page + 1, pageCount, total)}
      </span>
    </div>
  );
}
