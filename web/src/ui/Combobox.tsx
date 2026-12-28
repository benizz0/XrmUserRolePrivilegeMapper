import { useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { refEntries, refText, searchRefs } from '../core/refSearch';
import type { Ref } from '../core/survey';
import { labels } from '../labels';

/** Rendre des milliers de lignes fige la page : la liste s'allonge quand on approche de sa fin. */
const ROWS = 50;
/** Distance à la fin, en pixels, qui fait dessiner la suite. */
const NEAR_END = 300;

interface Props {
  label: string;
  /** Dans l'ordre d'affichage. */
  refs: readonly Ref[];
  /** Élément choisi, ou texte saisi tant qu'aucun ne l'est. */
  value: Ref | string;
  onChange(value: Ref | string): void;
}

/** Champ de recherche et sa liste, selon le motif « combobox » : https://www.w3.org/WAI/ARIA/apg/patterns/combobox/ */
export function Combobox({ label, refs, value, onChange }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [drawn, setDrawn] = useState(ROWS);
  const entries = useMemo(() => refEntries(refs), [refs]);
  // Un élément choisi n'est pas une recherche : rouvrir la liste les remontre tous.
  const search = typeof value === 'string' ? value : '';
  const found = useMemo(() => (open ? searchRefs(entries, search) : []), [open, entries, search]);
  const rows = found.slice(0, drawn);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [found]);
  useLayoutEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [found, active]);
  // Après un choix, la frappe remplace le nom au lieu de le prolonger.
  useLayoutEffect(() => {
    if (typeof value !== 'string' && document.activeElement === input.current) input.current!.select();
  }, [value]);

  const show = (first: number) => {
    setOpen(true);
    setActive(first);
    setDrawn(ROWS);
  };
  const choose = (ref: Ref) => {
    setOpen(false);
    onChange(ref);
  };
  const move = (to: number) => {
    if (to < 0 || to >= found.length) return;
    if (to >= drawn) setDrawn(drawn + ROWS);
    setActive(to);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // Ces touches servent d'abord à la saisie assistée (japonais, chinois).
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const down = e.key === 'ArrowDown';
      if (open) move(down ? active + 1 : active - 1);
      else show(down ? 0 : -1);
    } else if (open && e.key === 'Enter') {
      // Même sans ligne active : Entrée validerait le formulaire.
      e.preventDefault();
      if (found[active]) choose(found[active]);
    } else if (open && e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div class="combobox">
      <label for={id}>{label}</label>
      <div>
        <input
          ref={input}
          id={id}
          role="combobox"
          autocomplete="off"
          spellcheck={false}
          aria-autocomplete="list"
          aria-expanded={rows.length > 0}
          aria-controls={rows.length > 0 ? `${id}-list` : undefined}
          aria-activedescendant={rows[active] && `${id}-${active}`}
          value={typeof value === 'string' ? value : refText(value)}
          onInput={(e) => {
            const text = e.currentTarget.value;
            onChange(text);
            show(text.trim() ? 0 : -1);
          }}
          onClick={(e) => {
            if (open) return;
            if (typeof value !== 'string') e.currentTarget.select();
            show(-1);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
        />
        {/* Le champ garde le focus : sinon, appuyer sur la liste la fermerait avant le clic. */}
        <div class="popup" onMouseDown={(e) => e.preventDefault()}>
          {rows.length > 0 && (
            <ul
              ref={list}
              id={`${id}-list`}
              role="listbox"
              aria-label={label}
              // Une zone qui défile prend le focus au passage de Tab, qui doit aller au champ suivant.
              tabIndex={-1}
              onScroll={({ currentTarget: ul }) => {
                const left = ul.scrollHeight - ul.scrollTop - ul.clientHeight;
                if (left < NEAR_END && drawn < found.length) setDrawn(drawn + ROWS);
              }}
            >
              {rows.map((ref, i) => (
                <li
                  key={ref.id}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  aria-setsize={found.length}
                  aria-posinset={i + 1}
                  onClick={() => choose(ref)}
                >
                  {ref.label} <small>{ref.key}</small>
                </li>
              ))}
            </ul>
          )}
          {/* Toujours présent : un lecteur d'écran n'annonce que les changements d'une zone déjà dans la page. */}
          <p role="status">{open && found.length === 0 && labels.common.noResult}</p>
        </div>
      </div>
    </div>
  );
}
