import { useEffect, useState } from 'preact/hooks';
import { AccessEngine } from '../core/access';
import { scopedTargets, SurveyScope, type Targets } from '../core/graph';
import type { Directory } from '../core/model';
import type { Survey } from '../core/survey';
import { loadAssignments } from '../data/directory';
import type { DataverseGateway } from '../gateway/types';

interface Inputs {
  directory: Directory;
  survey: Survey;
}

/** Ce que le graphe montre. Tout vient de la même lecture : l'annuaire du moment peut déjà être plus récent. */
export interface Access extends Inputs {
  scope: SurveyScope;
  targets: Targets;
  engine: AccessEngine;
}

/** Lit les droits d'une enquête. Les précédents restent là jusqu'à l'arrivée des nouveaux, et si la lecture échoue. */
export function useAccess(gateway: DataverseGateway, directory: Directory | null, survey: Survey | null) {
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState<unknown>(null);
  /** Dernière demande terminée, réussie ou non. */
  const [settled, setSettled] = useState<Inputs | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setError(null);
    if (!directory || !survey) {
      setAccess(null);
      setSettled(null);
      return;
    }
    let current = true;
    const scope = new SurveyScope(directory, survey);
    const targets = scopedTargets(directory, scope);
    const candidates = directory.users.filter((u) => scope.candidate(u)).map((u) => u.id);
    loadAssignments(gateway, directory, candidates, [...targets.entities, ...targets.privileges])
      .then(
        (assignments) =>
          current && setAccess({ directory, survey, scope, targets, engine: new AccessEngine(directory, assignments) }),
        (e: unknown) => current && setError(e),
      )
      .then(() => current && setSettled({ directory, survey }));
    return () => {
      current = false;
    };
  }, [gateway, directory, survey, attempt]);

  return {
    access,
    error,
    reading: directory !== null && survey !== null && (settled?.directory !== directory || settled.survey !== survey),
    retry: () => {
      setSettled(null);
      setAttempt((n) => n + 1);
    },
    clearError: () => setError(null),
  };
}
