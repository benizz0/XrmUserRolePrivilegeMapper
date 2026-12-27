import type { SourceKind } from '../data/analysis';
import type { SurveySummary } from '../gateway/types';

interface Props {
  surveys: SurveySummary[];
  location: string;
  /** L'environnement est lu : on peut créer et ouvrir. */
  ready: boolean;
  loading: boolean;
  onCreate(): void;
  onCreateFrom(kind: SourceKind): void;
  onImport(): void;
  onOpen(id: string): void;
  onEdit(id: string): void;
  onExport(id: string): void;
  onRemove(summary: SurveySummary): void;
}

export function SurveyList(props: Props) {
  const { surveys, location, ready, loading } = props;
  return (
    <div class="page">
      <section>
        <h2>Nouvelle enquête</h2>
        <p class="muted">
          Une enquête choisit les entités, utilisateurs, équipes, divisions et rôles à cartographier. Partir d'une app
          propose aussi les entités de ses sous-grilles, vues et dépendances.
        </p>
        <div class="actions">
          <button type="button" class="primary" disabled={!ready} onClick={() => props.onCreateFrom('app')}>
            Depuis une app
          </button>
          <button type="button" disabled={!ready} onClick={() => props.onCreateFrom('sitemap')}>
            Depuis un sitemap
          </button>
          <button type="button" disabled={!ready} onClick={() => props.onCreateFrom('solution')}>
            Depuis une solution
          </button>
          <button type="button" disabled={!ready} onClick={props.onCreate}>
            Vide
          </button>
          <button type="button" disabled={!ready} onClick={props.onImport}>
            Importer un JSON
          </button>
        </div>
        {loading && <p class="muted">Lecture des utilisateurs, équipes, rôles et entités…</p>}
      </section>
      <section>
        <h2>Enquêtes enregistrées</h2>
        <p class="muted">{location}</p>
        {surveys.length === 0 ? (
          <p>Aucune enquête enregistrée.</p>
        ) : (
          <table class="list">
            <thead>
              <tr>
                <th scope="col">Nom</th>
                <th scope="col">Environnement d'origine</th>
                <th scope="col">Modifiée le</th>
                <th scope="col">
                  <span class="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {surveys.map((s) => (
                <tr key={s.id}>
                  <th scope="row">
                    <button type="button" class="link" disabled={!ready} onClick={() => props.onOpen(s.id)}>
                      {s.name}
                    </button>
                  </th>
                  <td>{s.environment || '—'}</td>
                  <td>{new Date(s.modifiedOn).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td class="actions">
                    <button type="button" class="quiet" disabled={!ready} onClick={() => props.onEdit(s.id)}>
                      Modifier
                    </button>
                    <button type="button" class="quiet" onClick={() => props.onExport(s.id)}>
                      Exporter
                    </button>
                    <button type="button" class="quiet" onClick={() => props.onRemove(s)}>
                      Supprimer
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
