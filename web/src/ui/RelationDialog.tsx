import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { entityLinks, isProvided, pairKey, type EntityLink, type LinkChanges } from '../core/entityLinks';
import { parentalPairs, type ParentalPair, type Relationship } from '../core/parentalRelations';
import type { Ref } from '../core/survey';
import type { DataverseGateway } from '../gateway/types';
import { errorText, labels } from '../labels';
import { Dialog } from './Dialog';
import { Notice } from './Notice';
import { Found, Pager } from './Pager';
import { Waiting } from './Waiting';

/** Rendre des milliers de lignes fige la page. */
export const PAGE_ROWS = 50;

interface Props {
  gateway: DataverseGateway;
  /** Entités retenues par l'enquête : une relation n'est proposée qu'entre deux d'entre elles. */
  entities: Ref[];
  links: LinkChanges;
  onAdd(links: EntityLink[]): void;
  onClose(): void;
}

/** Couple avec les noms à afficher. */
interface Row {
  key: string;
  pair: ParentalPair;
  main: Ref;
  linked: Ref;
  /** Tout ce que la recherche parcourt. */
  text: string;
}

function toRow(pair: ParentalPair, byName: ReadonlyMap<string, Ref>): Row {
  const main = byName.get(pair.main)!;
  const linked = byName.get(pair.linked)!;
  const text = [main.label, main.key, linked.label, linked.key, ...pair.attributes].join('\n').toLowerCase();
  return { key: pairKey(pair), pair, main, linked, text };
}

function toRows(relationships: readonly Relationship[], entities: readonly Ref[], hideNative: boolean): Row[] {
  const byName = new Map(entities.map((r) => [r.id, r]));
  return parentalPairs(relationships, new Set(byName.keys()), hideNative)
    .map((pair) => toRow(pair, byName))
    .sort((a, b) => a.main.label.localeCompare(b.main.label) || a.linked.label.localeCompare(b.linked.label));
}

export function RelationDialog({ gateway, entities, links, onAdd, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(true);
  const [relationships, setRelationships] = useState<Relationship[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [hideNative, setHideNative] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());

  const read = () => {
    setError(null);
    gateway.getRelationships(entities.map((r) => r.id)).then(
      (found) => alive.current && setRelationships(found),
      (e: unknown) => alive.current && setError(e),
    );
  };
  useEffect(() => {
    read();
    return () => {
      alive.current = false;
    };
  }, []);

  const allRows = useMemo(() => toRows(relationships ?? [], entities, false), [relationships, entities]);
  const rows = useMemo(
    () => (hideNative ? toRows(relationships ?? [], entities, true) : allRows),
    [relationships, entities, hideNative, allRows],
  );
  const already = useMemo(() => new Set(entityLinks(links).map(pairKey)), [links]);
  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return needle ? rows.filter((r) => r.text.includes(needle)) : rows;
  }, [rows, search]);
  const free = matches.filter((r) => !already.has(r.key));
  const allChecked = free.length > 0 && free.every((r) => checked.has(r.key));

  /** Une ligne cochée le reste quand la recherche ou la case des natives la cache : le bouton d'ajout donne le total. */
  const mark = (some: Row[], on: boolean) =>
    // Depuis l'état du moment : deux clics peuvent se suivre avant un rendu.
    setChecked((current) => {
      const next = new Set(current);
      for (const { key } of some) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });

  /** Une ligne affichée s'ajoute dans le sens affiché. Une ligne cachée n'est plus que dans `allRows`. */
  const checkedLinks = (): EntityLink[] => {
    const shown = new Map(rows.map((r) => [r.key, r]));
    return allRows
      .filter((r) => checked.has(r.key))
      .map((r) => (shown.get(r.key) ?? r).pair)
      .map(({ main, linked }) => ({ main, linked }));
  };

  const status = ({ key, pair }: Row): string => {
    if (already.has(key)) return labels.links.linkedAlready;
    return isProvided(pair) ? labels.links.defaultRemoved : '';
  };

  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_ROWS));
  const waiting = !relationships && error === null;
  const footer = allRows.length > 0 && (
    <button
      type="button"
      class="primary apart"
      disabled={checked.size === 0}
      onClick={() => {
        onAdd(checkedLinks());
        dialog.current!.close();
      }}
    >
      {labels.links.addChecked(checked.size)}
    </button>
  );

  return (
    <Dialog dialog={dialog} title={labels.links.parental} footer={footer} onClose={onClose}>
      <p class="muted">{labels.links.parentalHint}</p>
      {error !== null && (
        <Notice level="error" boxed onRetry={read}>
          {errorText(error)}
        </Notice>
      )}
      {waiting && (
        <div class="reading">
          <p aria-hidden="true">{labels.links.readingRelations}</p>
          <Waiting />
        </div>
      )}
      {/* Toujours présent : un lecteur d'écran n'annonce que les changements d'une zone déjà dans la page. */}
      <p role="status">
        {waiting && <span class="sr">{labels.links.readingRelations}</span>}
        {relationships && allRows.length === 0 && labels.links.noRelation}
        {allRows.length > 0 && rows.length === 0 && labels.links.noCustomRelation}
      </p>
      {allRows.length > 0 && (
        <>
          <div class="tools">
            <input
              type="search"
              placeholder={labels.common.search}
              aria-label={labels.links.searchRelations}
              value={search}
              onInput={(e) => {
                setSearch(e.currentTarget.value);
                setPage(0);
              }}
            />
            <label>
              <input
                type="checkbox"
                checked={hideNative}
                onChange={(e) => {
                  setHideNative(e.currentTarget.checked);
                  setPage(0);
                }}
              />
              {labels.links.hideNative}
            </label>
          </div>
          <div class="framed listing">
            <div class="strip">
              <Found page={page} pageCount={pageCount} total={matches.length} />
              {free.length > 0 && (
                <button type="button" class="link apart" onClick={() => mark(free, !allChecked)}>
                  {allChecked ? labels.sources.uncheckAll : labels.sources.checkAll}
                </button>
              )}
            </div>
            {/* Une autre page est une autre liste : elle s'ouvre en haut. */}
            <div class="scroll" key={page}>
              {matches.length > 0 && (
                <table class="list relations">
                  <thead>
                    <tr>
                      <th scope="col">{labels.links.main}</th>
                      <th scope="col">{labels.links.linked}</th>
                      <th scope="col">{labels.links.columns}</th>
                      <th scope="col">{labels.links.status}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matches.slice(page * PAGE_ROWS, (page + 1) * PAGE_ROWS).map((row) => (
                      <tr key={row.key}>
                        <td>
                          <label>
                            <input
                              type="checkbox"
                              aria-label={labels.links.pair(row.main.label, row.linked.label)}
                              checked={already.has(row.key) || checked.has(row.key)}
                              disabled={already.has(row.key)}
                              onChange={(e) => mark([row], e.currentTarget.checked)}
                            />
                            <span>
                              {row.main.label} <small>{row.main.key}</small>
                            </span>
                          </label>
                        </td>
                        <td>
                          {row.linked.label} <small>{row.linked.key}</small>
                        </td>
                        <td class="hint">{row.pair.attributes.join(', ')}</td>
                        <td>{status(row)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <Pager label={labels.pager.list(labels.links.parental)} page={page} pageCount={pageCount} onChange={setPage} />
          </div>
        </>
      )}
    </Dialog>
  );
}
