import { useLayoutEffect, useRef } from 'preact/hooks';
import { labels } from '../labels';

interface PageProps {
  /** À partir de 0. */
  page: number;
  pageCount: number;
}

/** Nombre de résultats, et la page quand il y en a plusieurs. */
export function Found({ page, pageCount, total }: PageProps & { total: number }) {
  return (
    // Toujours présent : un lecteur d'écran n'annonce que les changements d'une zone déjà dans la page.
    <span class="muted" role="status">
      {total === 0 ? labels.common.noResult : labels.pager.position(page + 1, pageCount, total)}
    </span>
  );
}

interface Props extends PageProps {
  label: string;
  onChange(page: number): void;
}

/** De quoi changer de page, sous une liste qui en a plusieurs. */
export function Pager({ label, page, pageCount, onChange }: Props) {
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
  if (pageCount < 2) return null;
  return (
    <nav class="strip foot" aria-label={label} ref={nav}>
      <button type="button" disabled={page === 0} onClick={() => go(page - 1, 'previous')}>
        {labels.pager.previous}
      </button>
      <button type="button" disabled={page === pageCount - 1} onClick={() => go(page + 1, 'next')}>
        {labels.pager.next}
      </button>
    </nav>
  );
}
