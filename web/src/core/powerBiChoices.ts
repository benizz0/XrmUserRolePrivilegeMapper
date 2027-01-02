import { labels } from '../labels';
import { modeLimit, type AccessEngine } from './access';
import { restricts, type SurveyScope } from './graph';
import type { Guid } from './model';
import type { Ref } from './survey';

/** À la place d'une équipe, pour un rôle attribué directement. Pas une chaîne vide : DAX la confond avec « rien ». */
export const DIRECT = '-';

/** Ce qu'une liste du rapport a de choisi à l'ouverture. */
export interface Choice {
  /** Tout, sauf ces éléments. */
  inverted: boolean;
  items: { id: Guid; name: string }[];
}

export type ChoiceKind = 'units' | 'people' | 'teams';

/**
 * Filtres de l'enquête sur les divisions, les personnes et les équipes, pour préremplir les listes du rapport. Les autres
 * filtres n'en ont pas besoin : le projet ne contient que ce qu'ils retiennent.
 *
 * Power BI croise ses listes, alors qu'une équipe choisie désigne ses membres et s'ajoute aux personnes choisies. Ces
 * personnes sont donc choisies une à une, telles qu'à l'export.
 */
export function defaultChoices(scope: SurveyScope, engine: AccessEngine): Partial<Record<ChoiceKind, Choice>> {
  const { directory } = engine;
  const { filters, options } = scope.survey;
  const words = labels.powerBi;

  const parents = new Map(directory.businessUnits.map((u) => [u.id, u.name]));
  const units = named(directory.businessUnits, (u) => [u.name, parents.get(u.parentId ?? '') ?? '', u.id]);
  const unitNames = new Map(units.map((u) => [u.id, u.name]));
  const teams = named(directory.teams, (t) => [t.name, unitNames.get(t.businessUnitId) ?? '', t.id]);
  const present = directory.users.filter((u) => (options.includeDisabledUsers || !u.disabled) && (options.includeApplicationUsers || !u.application));
  const limited = new Set(present.filter((u) => modeLimit(u) !== 'none').map((u) => u.id));
  const people = named(present, (u) => [u.name, u.login, u.id]).map((u) => (limited.has(u.id) ? { ...u, name: `${u.name} ${words.unsure}` } : u));

  /**
   * Choix que la liste n'a pas, élément disparu ou personne désactivée. Ils y restent sous leur nom : le rapport les annonce, et
   * seuls, ils ne montrent rien, comme l'enquête, au lieu de tout montrer. Un nom déjà pris est complété : sinon la liste
   * choisirait l'homonyme.
   */
  const absent = (refs: readonly Ref[], rows: Choice['items']): Choice['items'] => {
    const known = new Set(rows.map((row) => row.id));
    const taken = new Set(rows.map((row) => sameName(row.name)));
    return refs
      .filter((ref) => !known.has(ref.id))
      .map(({ id, key, label }) => ({ id, name: taken.has(sameName(label)) ? `${label} (${sameName(key) === sameName(label) ? id : key})` : label }));
  };
  const only = (items: Choice['items']): Choice => ({ inverted: false, items });
  const except = (items: Choice['items']): Choice | undefined => (items.length ? { inverted: true, items } : undefined);

  const inTeams = restricts(filters.teams);
  const inScope = new Set(inTeams ? present.filter((u) => scope.user(u, engine.teamsWithRoles(u.id))).map((u) => u.id) : []);
  const members = people.filter((u) => inScope.has(u.id));
  const chosenPeople = new Set(filters.users.refs.map((r) => r.id));
  const lostPeople = restricts(filters.users) ? absent(filters.users.refs, people) : [];
  return {
    units: restricts(filters.businessUnits)
      ? only([...units.filter((u) => scope.unit(u.id)), ...absent(filters.businessUnits.refs, units)])
      : except(units.filter((u) => !scope.unit(u.id))),
    people: inTeams
      ? // Sans aucun membre, les équipes choisies tiennent la place : une liste vide montrerait tout le monde.
        only([...members, ...absent(filters.teams.refs, members.length ? teams : []), ...lostPeople])
      : restricts(filters.users)
        ? only([...people.filter((u) => chosenPeople.has(u.id)), ...lostPeople])
        : except(people.filter((u) => chosenPeople.has(u.id))),
    ...(!options.hideTeams && {
      // Une équipe choisie n'écarte pas les rôles que ses membres ont directement.
      teams: inTeams
        ? only([{ id: DIRECT, name: words.direct }, ...teams.filter((t) => scope.team(t.id))])
        : except(teams.filter((t) => !scope.team(t.id))),
    }),
  };
}

/** Power BI compare les noms sans la casse. */
const sameName = (name: string): string => name.trim().toLowerCase();

/**
 * Noms du rapport, complétés comme le fait `Unique` en M à l'actualisation, étape par étape : une liste cherche son choix par son
 * nom. `parts` : le nom, puis ses compléments.
 */
function named<T extends { id: Guid }>(rows: readonly T[], parts: (row: T) => [name: string, ...hints: string[]]): Choice['items'] {
  const items = rows.map((row) => ({ id: row.id, parts: parts(row) }));
  let names = items.map((item) => item.parts[0]);
  const steps = Math.max(0, ...items.slice(0, 1).map((item) => item.parts.length - 1));
  for (let step = 1; step <= steps; step++) {
    const counts = new Map<string, number>();
    for (const name of names) counts.set(sameName(name), (counts.get(sameName(name)) ?? 0) + 1);
    names = names.map((name, i) => {
      const more = items[i]!.parts[step];
      return more && counts.get(sameName(name))! > 1 ? `${name} (${more})` : name;
    });
  }
  return items.map(({ id }, i) => ({ id, name: names[i]! }));
}
