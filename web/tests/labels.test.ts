// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { privilegeLabel } from '../src/core/privilegeLabels';
import { errorText, formatDate, LabelError, labels, LANGUAGES, matchLanguage, setLanguage } from '../src/labels';

type Entry = [key: string, value: unknown];

/** Tous les textes d'une langue, avec leur chemin : `app.title`. */
const entries = (value: object, path = ''): Entry[] =>
  Object.entries(value).flatMap(([key, child]): Entry[] =>
    typeof child === 'object' && child !== null ? entries(child, `${path}${key}.`) : [[path + key, child]],
  );
const textsOf = (lcid: number) => new Map(entries(LANGUAGES.find((l) => l.lcid === lcid)!.labels));
const english = textsOf(1033);

describe('fichiers de langue', () => {
  it('le français et l’anglais sont là', () => {
    const names = Object.fromEntries(LANGUAGES.map((l) => [l.lcid, l.labels.name]));
    expect(names).toMatchObject({ 1033: 'English', 1036: 'Français' });
  });

  it('chaque fichier a sa propre langue : une copie qui garde celle de son modèle prendrait sa place', () => {
    const locales = LANGUAGES.map((l) => l.labels.locale);
    expect(new Set(locales).size).toBe(locales.length);
    expect(new Set(LANGUAGES.map((l) => l.labels.name)).size).toBe(locales.length);
  });

  // La compilation le vérifie aussi, mais seulement si le fichier se termine par `satisfies Labels`.
  it.each(LANGUAGES.map((l) => l.lcid))('%i : chaque texte existe, sans être vide ni en trop', (lcid) => {
    const texts = textsOf(lcid);
    expect([...texts.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [key, model] of english) {
      const text = texts.get(key);
      expect(typeof text, key).toBe(typeof model);
      if (typeof text === 'function') expect(text.length, key).toBe((model as () => string).length);
      else expect(text === '', key).toBe(model === '');
    }
  });
});

describe('choix de la langue', () => {
  it.each([
    [1036, 1036],
    [3084, 1036], // français du Canada
    [0x0c, 1036], // français, sans région
    [2057, 1033], // anglais du Royaume-Uni
    [1142, 1033], // latin : pas de fichier
    [0, 1033],
    [null, 1033],
    ['fr-FR', 1036],
    ['fr-BE', 1036],
    ['fr', 1036],
    ['la-VA', 1033],
    ['', 1033],
  ])('%s : %i', (wanted, lcid) => expect(matchLanguage(wanted)).toBe(lcid));
});

it('pluriels, nombres et dates suivent la langue', () => {
  const day = new Date(2026, 11, 5);
  // Zéro est au singulier en français, au pluriel en anglais. L'espace des milliers est insécable et étroite.
  expect([0, 1, 1500].map(labels.graph.usersKept)).toEqual([
    '0 utilisateur retenu',
    '1 utilisateur retenu',
    '1\u202f500 utilisateurs retenus',
  ]);
  expect(formatDate(day)).toBe('5 déc. 2026');
  setLanguage(1033);
  expect([0, 1, 1500].map(labels.graph.usersKept)).toEqual(['0 users kept', '1 user kept', '1,500 users kept']);
  expect(formatDate(day)).toBe('Dec 5, 2026');
});

it('un privilège divers est nommé dans la langue, un inconnu garde son nom technique', () => {
  expect(privilegeLabel('prvExportToExcel')).toBe('Exporter vers Excel');
  setLanguage(1033);
  expect(privilegeLabel('prvExportToExcel')).toBe('Export to Excel');
  expect(privilegeLabel('prvUseAIBuilder')).toBe('Use AI Builder');
});

it('une erreur déjà affichée suit la langue ; celle de Dataverse reste telle quelle', () => {
  const error = new LabelError(() => labels.errors.notJson);
  expect(errorText(error)).toBe("Ce fichier n'est pas un JSON valide.");
  setLanguage(1033);
  expect(errorText(error)).toBe('This file is not valid JSON.');
  expect(errorText(new Error('Principal user is missing'))).toBe('Principal user is missing');
});
