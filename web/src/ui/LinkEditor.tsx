import { useMemo, useState } from 'preact/hooks';
import { addLink, entityLinks, isProvided, removeLink, type EntityLink, type LinkChanges } from '../core/entityLinks';
import type { Ref } from '../core/survey';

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
    if (!wanted.main || !wanted.linked) return main && linked ? 'Choisir deux entités dans les listes proposées.' : '';
    if (wanted.main === wanted.linked) return 'Une entité ne peut pas être liée à elle-même.';
    const pair = [wanted.main, wanted.linked];
    return active.some((l) => pair.includes(l.main) && pair.includes(l.linked)) ? 'Ces deux entités sont déjà liées.' : '';
  })();

  return (
    <div role="tabpanel" class="picker">
      <p class="muted">
        Les entités liées se suivent dans le graphe, la principale en premier. Un lien ne change aucun accès, et n'ajoute
        pas au graphe une entité absente de l'enquête. Un ordre manuel des entités passe avant.
      </p>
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
          Principale{' '}
          <input list="link-entities" value={main} onInput={(e) => setMain(e.currentTarget.value)} />
        </label>
        <label>
          Liée <input list="link-entities" value={linked} onInput={(e) => setLinked(e.currentTarget.value)} />
        </label>
        <datalist id="link-entities">
          {entities.map((r) => (
            <option key={r.id} value={optionText(r)} />
          ))}
        </datalist>
        <button type="submit" disabled={!wanted.main || !wanted.linked || problem !== ''}>
          Lier
        </button>
        <span role="status">{problem}</span>
        <span class="spacer" />
        {links.added.length + links.removed.length > 0 && (
          <button type="button" class="quiet" onClick={() => onChange({ added: [], removed: [] })}>
            Revenir aux liens par défaut
          </button>
        )}
      </form>
      {rows.length === 0 ? (
        <p>Aucun lien entre les tables de cet environnement.</p>
      ) : (
        <table class="list">
          <thead>
            <tr>
              <th scope="col">Principale</th>
              <th scope="col">Liée</th>
              <th scope="col">Origine</th>
              <td />
            </tr>
          </thead>
          <tbody>
            {rows.map((link) => {
              const removed = !active.includes(link);
              const names = `${byName.get(link.main)!.label} et ${byName.get(link.linked)!.label}`;
              return (
                <tr key={`${link.main}>${link.linked}`} class={removed ? 'removed' : ''}>
                  {[link.main, link.linked].map((name) => (
                    <td key={name}>
                      {byName.get(name)!.label} <small>{name}</small>
                    </td>
                  ))}
                  <td>{removed ? 'Par défaut, retiré' : isProvided(link) ? 'Par défaut' : 'Ajouté'}</td>
                  <td class="actions">
                    <button
                      type="button"
                      class="quiet"
                      aria-label={`${removed ? 'Remettre' : 'Retirer'} le lien entre ${names}`}
                      onClick={() => onChange(removed ? addLink(links, link) : removeLink(links, link))}
                    >
                      {removed ? 'Remettre' : 'Retirer'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {elsewhere > 0 && (
        <p class="muted">
          {elsewhere === 1 ? 'Un lien ajouté vise' : `${elsewhere} liens ajoutés visent`} une table absente de cet
          environnement. L'enquête {elsewhere === 1 ? 'le' : 'les'} garde.
        </p>
      )}
    </div>
  );
}
