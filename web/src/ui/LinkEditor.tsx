import { useMemo, useState } from 'preact/hooks';
import { addLink, addLinks, entityLinks, isProvided, removeLink, type EntityLink, type LinkChanges } from '../core/entityLinks';
import { refEntries, refText, searchRefs } from '../core/refSearch';
import type { Ref } from '../core/survey';
import type { DataverseGateway } from '../gateway/types';
import { labels } from '../labels';
import { Combobox } from './Combobox';
import { Found, Pager } from './Pager';
import { PAGE_ROWS, RelationDialog } from './RelationDialog';

interface Props {
  gateway: DataverseGateway;
  links: LinkChanges;
  /** Entités de l'environnement. */
  entities: Ref[];
  /** Celles que retient l'enquête. */
  surveyed: Ref[];
  onChange(links: LinkChanges): void;
}

export function LinkEditor({ gateway, links, entities, surveyed, onChange }: Props) {
  const [main, setMain] = useState<Ref | string>('');
  const [linked, setLinked] = useState<Ref | string>('');
  const [importing, setImporting] = useState(false);
  const [wantedPage, setPage] = useState(0);
  const find = useMemo(() => {
    const entries = refEntries(entities);
    return (search: string) => searchRefs(entries, search);
  }, [entities]);
  const byName = useMemo(() => new Map(entities.map((r) => [r.id, r])), [entities]);
  const present = (link: EntityLink) => byName.has(link.main) && byName.has(link.linked);
  const active = useMemo(() => entityLinks(links), [links]);
  // Un import peut ajouter des milliers de liens : pas de tri à chaque lettre saisie.
  const rows = useMemo(() => {
    const label = (link: EntityLink) => byName.get(link.main)!.label + byName.get(link.linked)!.label;
    return [...active, ...links.removed.filter(isProvided)].filter(present).sort((a, b) => label(a).localeCompare(label(b)));
  }, [active, links, byName]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_ROWS));
  // Retirer un lien raccourcit la liste : la dernière page peut disparaître.
  const page = Math.min(wantedPage, pageCount - 1);
  const elsewhere = links.added.filter((l) => !present(l)).length;

  // Une actualisation peut retirer l'entité choisie de l'environnement.
  const known = (choice: Ref | string) => (typeof choice === 'string' ? undefined : byName.get(choice.id)?.id);
  const wanted = { main: known(main), linked: known(linked) };
  const problem = (() => {
    if (!wanted.main || !wanted.linked) return main && linked ? labels.links.chooseTwo : '';
    if (wanted.main === wanted.linked) return labels.links.same;
    const pair = [wanted.main, wanted.linked];
    return active.some((l) => pair.includes(l.main) && pair.includes(l.linked)) ? labels.links.already : '';
  })();

  const choice = (label: string, value: Ref | string, onChange: (value: Ref | string) => void) => (
    <Combobox label={label} find={find} textOf={refText} value={value} onChange={onChange}>
      {(ref) => (
        <>
          <span>{ref.label}</span> <small>{ref.key}</small>
        </>
      )}
    </Combobox>
  );

  return (
    <div role="tabpanel" class="picker">
      <header>
        <h2>{labels.editor.links}</h2>
      </header>
      <p class="muted">{labels.links.intro}</p>
      <form
        class="tools pair"
        onSubmit={(e) => {
          e.preventDefault();
          if (!wanted.main || !wanted.linked || problem) return;
          onChange(addLink(links, { main: wanted.main, linked: wanted.linked }));
          setLinked('');
        }}
      >
        {choice(labels.links.main, main, setMain)}
        {choice(labels.links.linked, linked, setLinked)}
        <button type="submit" disabled={!wanted.main || !wanted.linked || problem !== ''}>
          {labels.links.add}
        </button>
        <button type="button" class="apart" onClick={() => setImporting(true)}>
          {labels.links.importRelations}
        </button>
        <p role="status">{problem}</p>
      </form>
      {importing && (
        <RelationDialog
          gateway={gateway}
          entities={surveyed}
          links={links}
          onAdd={(more) => onChange(addLinks(links, more))}
          onClose={() => setImporting(false)}
        />
      )}
      {rows.length === 0 ? (
        <p class="muted">{labels.links.none}</p>
      ) : (
        <div class="framed listing">
          {pageCount > 1 && (
            <div class="strip">
              <Found page={page} pageCount={pageCount} total={rows.length} />
            </div>
          )}
          {/* Une autre page est une autre liste : elle s'ouvre en haut. */}
          <div class="scroll" key={page}>
            <table class="list links">
              <thead>
                <tr>
                  <th scope="col">{labels.links.main}</th>
                  <th scope="col">{labels.links.linked}</th>
                  <th scope="col">{labels.links.origin}</th>
                  <td />
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * PAGE_ROWS, (page + 1) * PAGE_ROWS).map((link) => {
                  const removed = !active.includes(link);
                  const describe = removed ? labels.links.restoreLink : labels.links.removeLink;
                  return (
                    <tr key={`${link.main}>${link.linked}`} class={removed ? 'removed' : ''}>
                      {[link.main, link.linked].map((name) => (
                        <td key={name}>
                          {byName.get(name)!.label} <small>{name}</small>
                        </td>
                      ))}
                      <td>{removed ? labels.links.defaultRemoved : isProvided(link) ? labels.links.default : labels.links.added}</td>
                      <td class="actions">
                        <button
                          type="button"
                          class="quiet"
                          aria-label={describe(byName.get(link.main)!.label, byName.get(link.linked)!.label)}
                          onClick={() => onChange(removed ? addLink(links, link) : removeLink(links, link))}
                        >
                          {removed ? labels.links.restore : labels.links.remove}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager label={labels.pager.list(labels.editor.links)} page={page} pageCount={pageCount} onChange={setPage} />
        </div>
      )}
      {links.added.length + links.removed.length > 0 && (
        <button type="button" class="quiet" onClick={() => onChange({ added: [], removed: [] })}>
          {labels.links.reset}
        </button>
      )}
      {elsewhere > 0 && <p class="muted">{labels.links.elsewhere(elsewhere)}</p>}
    </div>
  );
}
