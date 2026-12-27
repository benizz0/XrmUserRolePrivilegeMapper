import { useMemo, useState } from 'preact/hooks';
import { addLink, entityLinks, isProvided, removeLink, type EntityLink, type LinkChanges } from '../core/entityLinks';
import type { Ref } from '../core/survey';
import { labels } from '../labels';

interface Props {
  links: LinkChanges;
  entities: Ref[];
  onChange(links: LinkChanges): void;
}

const optionText = (ref: Ref): string => `${ref.label} (${ref.key})`;

export function LinkEditor({ links, entities, onChange }: Props) {
  const [main, setMain] = useState('');
  const [linked, setLinked] = useState('');
  const byName = useMemo(() => new Map(entities.map((r) => [r.id, r])), [entities]);
  const byText = useMemo(
    () => new Map(entities.flatMap((r) => [[optionText(r).toLowerCase(), r.id], [r.key.toLowerCase(), r.id]])),
    [entities],
  );
  const present = (link: EntityLink) => byName.has(link.main) && byName.has(link.linked);
  const label = (link: EntityLink) => byName.get(link.main)!.label + byName.get(link.linked)!.label;
  const active = entityLinks(links);
  const rows = [...active, ...links.removed.filter(isProvided)]
    .filter(present)
    .sort((a, b) => label(a).localeCompare(label(b)));
  const elsewhere = links.added.filter((l) => !present(l)).length;

  const wanted = { main: byText.get(main.trim().toLowerCase()), linked: byText.get(linked.trim().toLowerCase()) };
  const problem = (() => {
    if (!wanted.main || !wanted.linked) return main && linked ? labels.links.chooseTwo : '';
    if (wanted.main === wanted.linked) return labels.links.same;
    const pair = [wanted.main, wanted.linked];
    return active.some((l) => pair.includes(l.main) && pair.includes(l.linked)) ? labels.links.already : '';
  })();

  return (
    <div role="tabpanel" class="picker">
      <p class="muted">{labels.links.intro}</p>
      <form
        class="actions"
        onSubmit={(e) => {
          e.preventDefault();
          if (!wanted.main || !wanted.linked || problem) return;
          onChange(addLink(links, { main: wanted.main, linked: wanted.linked }));
          setLinked('');
        }}
      >
        <label>
          {labels.links.main}{' '}
          <input list="link-entities" value={main} onInput={(e) => setMain(e.currentTarget.value)} />
        </label>
        <label>
          {labels.links.linked}{' '}
          <input list="link-entities" value={linked} onInput={(e) => setLinked(e.currentTarget.value)} />
        </label>
        <datalist id="link-entities">
          {entities.map((r) => (
            <option key={r.id} value={optionText(r)} />
          ))}
        </datalist>
        <button type="submit" disabled={!wanted.main || !wanted.linked || problem !== ''}>
          {labels.links.add}
        </button>
        <span role="status">{problem}</span>
        <span class="spacer" />
        {links.added.length + links.removed.length > 0 && (
          <button type="button" class="quiet" onClick={() => onChange({ added: [], removed: [] })}>
            {labels.links.reset}
          </button>
        )}
      </form>
      {rows.length === 0 ? (
        <p>{labels.links.none}</p>
      ) : (
        <table class="list">
          <thead>
            <tr>
              <th scope="col">{labels.links.main}</th>
              <th scope="col">{labels.links.linked}</th>
              <th scope="col">{labels.links.origin}</th>
              <td />
            </tr>
          </thead>
          <tbody>
            {rows.map((link) => {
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
      )}
      {elsewhere > 0 && (
        <p class="muted">{labels.links.elsewhere(elsewhere)}</p>
      )}
    </div>
  );
}
