import type { SourceKind } from '../data/analysis';
import type { SurveySummary } from '../gateway/types';
import { formatDateTime, labels } from '../labels';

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
        <h2>{labels.app.newSurvey}</h2>
        <p class="muted">{labels.surveys.intro}</p>
        <div class="actions">
          <button type="button" class="primary" disabled={!ready} onClick={() => props.onCreateFrom('app')}>
            {labels.surveys.fromApp}
          </button>
          <button type="button" disabled={!ready} onClick={() => props.onCreateFrom('sitemap')}>
            {labels.surveys.fromSiteMap}
          </button>
          <button type="button" disabled={!ready} onClick={() => props.onCreateFrom('solution')}>
            {labels.surveys.fromSolution}
          </button>
          <button type="button" disabled={!ready} onClick={props.onCreate}>
            {labels.surveys.empty}
          </button>
          <button type="button" disabled={!ready} onClick={props.onImport}>
            {labels.surveys.importJson}
          </button>
        </div>
        {loading && <p class="muted">{labels.surveys.reading}</p>}
      </section>
      <section>
        <h2>{labels.surveys.savedSurveys}</h2>
        <p class="muted">{location}</p>
        {surveys.length === 0 ? (
          <p>{labels.surveys.none}</p>
        ) : (
          <table class="list">
            <thead>
              <tr>
                <th scope="col">{labels.surveys.name}</th>
                <th scope="col">{labels.surveys.environment}</th>
                <th scope="col">{labels.surveys.modifiedOn}</th>
                <th scope="col">
                  <span class="sr">{labels.surveys.actions}</span>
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
                  <td>{formatDateTime(new Date(s.modifiedOn))}</td>
                  <td class="actions">
                    <button type="button" class="quiet" disabled={!ready} onClick={() => props.onEdit(s.id)}>
                      {labels.surveys.edit}
                    </button>
                    <button type="button" class="quiet" onClick={() => props.onExport(s.id)}>
                      {labels.surveys.export}
                    </button>
                    <button type="button" class="quiet" onClick={() => props.onRemove(s)}>
                      {labels.surveys.remove}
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
