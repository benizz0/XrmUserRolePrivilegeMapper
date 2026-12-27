import type { ComponentChildren } from 'preact';
import { isFromEnvironment } from '../core/survey';
import type { SourceKind } from '../data/analysis';
import type { SurveySummary } from '../gateway/types';
import { formatDateTime, labels } from '../labels';

interface Props {
  surveys: SurveySummary[];
  location: string;
  /** L'environnement est lu : on peut créer et ouvrir. */
  ready: boolean;
  loading: boolean;
  /** Celui de l'environnement lu ; null tant qu'il ne l'est pas. */
  organizationId: string | null;
  onCreate(): void;
  onCreateFrom(kind: SourceKind): void;
  onImport(): void;
  onOpen(id: string): void;
  onEdit(id: string): void;
  onCopy(id: string): void;
  onExport(id: string): void;
  onRemove(summary: SurveySummary): void;
  /** Bouton qui relit cette liste. */
  refresh: ComponentChildren;
  /** Placé avant les enquêtes enregistrées : leur nombre ne le repousse jamais hors de l'écran. */
  children: ComponentChildren;
}

export function SurveyList(props: Props) {
  const { surveys, location, ready, loading, organizationId } = props;
  // Sans environnement lu, rien ne permet de répartir les enquêtes.
  const isLocal = (s: SurveySummary) => organizationId === null || isFromEnvironment(s, organizationId);
  const local = surveys.filter(isLocal);
  const elsewhere = surveys.filter((s) => !isLocal(s));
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
      {props.children}
      <section>
        <header>
          <h2>{labels.surveys.savedSurveys}</h2>
          {props.refresh}
        </header>
        <p class="muted">{location}</p>
        {local.length === 0 ? (
          <p>{surveys.length === 0 ? labels.surveys.none : labels.surveys.noneHere}</p>
        ) : (
          <SurveyTable {...props} surveys={local} />
        )}
        {elsewhere.length > 0 && (
          <details class="elsewhere">
            <summary>{labels.surveys.elsewhere(elsewhere.length)}</summary>
            <SurveyTable {...props} surveys={elsewhere} foreign />
          </details>
        )}
      </section>
    </div>
  );
}

/** `foreign` : enquêtes d'un autre environnement, qui ne s'ouvrent qu'une fois copiées. */
function SurveyTable(props: Omit<Props, 'children' | 'refresh'> & { foreign?: boolean }) {
  const { surveys, ready, foreign } = props;
  return (
    <table class="list surveys">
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
              {foreign ? (
                s.name
              ) : (
                <button type="button" class="link" disabled={!ready} onClick={() => props.onOpen(s.id)}>
                  {s.name}
                </button>
              )}
            </th>
            <td>{s.environment || '—'}</td>
            <td>{formatDateTime(new Date(s.modifiedOn))}</td>
            <td class="actions">
              <button
                type="button"
                class="quiet"
                disabled={!ready}
                onClick={() => (foreign ? props.onCopy(s.id) : props.onEdit(s.id))}
              >
                {foreign ? labels.surveys.copy : labels.surveys.edit}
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
  );
}
