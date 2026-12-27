import { useEffect, useRef, useState } from 'preact/hooks';
import { moveItem } from '../core/arrangement';
import type { Ref } from '../core/survey';
import { labels } from '../labels';

interface Props {
  label: string;
  refs: Ref[];
  onChange(refs: Ref[]): void;
}

/** Liste à ordonner : glisser une ligne, ou ses boutons au clavier (Début et Fin vont aux extrémités). */
export function OrderList({ label, refs, onChange }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [drop, setDrop] = useState<{ index: number; after: boolean } | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  /** Bouton à retrouver après un déplacement, une seule fois : la liste change aussi quand on coche un élément. */
  const focus = useRef<{ id: string; up: boolean } | null>(null);

  // Le navigateur retire le focus à une ligne qu'il déplace ; sans lui, chaque pas au clavier obligerait à la retrouver.
  useEffect(() => {
    const wanted = focus.current;
    focus.current = null;
    const row = wanted && list.current?.children[refs.findIndex((r) => r.id === wanted.id)];
    if (!row) return;
    const [up, down] = row.querySelectorAll('button');
    const [first, other] = wanted.up ? [up!, down!] : [down!, up!];
    (first.disabled ? other : first).focus();
  }, [refs]);

  const move = (from: number, to: number, up: boolean) => {
    if (from === to) return;
    const { id } = refs[from]!;
    focus.current = { id, up };
    setMoved(id);
    onChange(moveItem(refs, from, to));
  };
  const endDrag = () => {
    setDragged(null);
    setDrop(null);
  };
  /** Ligne sous le pointeur ; hors de la liste, la plus proche. Une longue liste défile en suivant. */
  const under = (y: number) => {
    const rows = [...list.current!.children];
    const found = rows.findIndex((r) => y < r.getBoundingClientRect().bottom);
    const index = found < 0 ? rows.length - 1 : found;
    rows[index]!.scrollIntoView({ block: 'nearest' });
    const { top, height } = rows[index]!.getBoundingClientRect();
    return { index, after: y > top + height / 2 };
  };
  const last = refs.length - 1;
  const place = refs.findIndex((r) => r.id === moved);
  return (
    <>
      <ol class="rows order" aria-label={label} ref={list}>
        {refs.map((ref, i) => (
          <li
            key={ref.id}
            data-dragged={dragged === i || undefined}
            data-drop={drop?.index === i ? (drop.after ? 'after' : 'before') : undefined}
            onPointerDown={(e) => {
              if (e.button !== 0 || (e.target as Element).closest('button')) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragged(i);
            }}
            onPointerMove={(e) => dragged !== null && setDrop(under(e.clientY))}
            onPointerUp={() => {
              if (dragged !== null && drop) {
                const to = drop.index + (drop.after ? 1 : 0);
                onChange(moveItem(refs, dragged, to > dragged ? to - 1 : to));
              }
              endDrag();
            }}
            onPointerCancel={endDrag}
            onKeyDown={(e) => {
              if (e.key !== 'Home' && e.key !== 'End') return;
              e.preventDefault();
              move(i, e.key === 'Home' ? 0 : last, e.key === 'Home');
            }}
          >
            <span class="grip" aria-hidden="true">
              ⠿
            </span>
            <span class="name">
              {i + 1}. {ref.label}
            </span>
            <button type="button" disabled={i === 0} aria-label={labels.order.moveUp(ref.label)} title={labels.order.up} onClick={() => move(i, i - 1, true)}>
              ↑
            </button>
            <button type="button" disabled={i === last} aria-label={labels.order.moveDown(ref.label)} title={labels.order.down} onClick={() => move(i, i + 1, false)}>
              ↓
            </button>
          </li>
        ))}
      </ol>
      <p class="sr" role="status">
        {place >= 0 && labels.order.place(refs[place]!.label, place + 1, refs.length)}
      </p>
    </>
  );
}
