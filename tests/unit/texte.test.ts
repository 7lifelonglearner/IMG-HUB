import { expect, it } from 'vitest';
import { PSEUDO, fileName, matches, pseudoOf, similar, size } from '../../src/lib/text';
import { ago, daysLeft, isoDay } from '../../src/lib/dates';

it.each([
  ['Méca sol', 'Mécanique des sols'],
  ['TD2', 'TD 2'],
  ['td 2 contraintes', 'TD2 : Contraintes'],
  ['Corection TD 1', 'Correction TD 1'],
  ['Théorie poutre', 'Théorie des poutres'],
  ['TOPO', 'Topographie'],
])('%s ressemble à %s', (a, b) => {
  expect(similar(a, b)).toBe(true);
  expect(similar(b, a)).toBe(true);
});
it.each([
  ['TD 1', 'TD 2'],
  ['TD 1', 'TP 1'],
  ['Contraintes', 'Déformations'],
  ['Analyse', 'Analyse des structures en béton'],
  ['Cours 1', 'Cours 10'],
  ['Mécanique des sols', 'Mécanique des milieux continus'],
  ['', 'TD'],
])('%s ne ressemble pas à %s', (a, b) => {
  expect(similar(a, b)).toBe(false);
  expect(similar(b, a)).toBe(false);
});

it('la recherche ignore accents, majuscules et ordre des mots', () => {
  expect(matches('meca td', 'TD 2', 'Mécanique des sols')).toBe(true);
  expect(matches('décembre', 'TD 2', '14 décembre 2026')).toBe(true);
  expect(matches('topo', 'TD 2', 'Mécanique des sols')).toBe(false);
});
it('pseudo : simplifié comme l’étudiant l’attend', () => {
  expect(pseudoOf('  Awa Ndiayé ')).toBe('awa.ndiaye');
  expect(PSEUDO.test('awa.ndiaye')).toBe(true);
  expect(PSEUDO.test('ab')).toBe(false);
  expect(PSEUDO.test('awa@x')).toBe(false);
});
it('noms de fichiers et tailles', () => {
  expect(fileName('Sols / TD 2 : "σ"')).toBe('Sols TD 2 σ');
  expect(fileName('///')).toBe('IMG-HUB');
  expect(size(300_000)).toBe('300 Ko');
  expect(size(3_450_000)).toMatch(/^3,[45] Mo$/);
});
it('dates : jour local, et corbeille de 30 jours', () => {
  expect(isoDay(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  const now = new Date(2026, 11, 16, 8).getTime();
  expect(ago(new Date(2026, 11, 15, 23).toISOString(), now)).toBe('hier');
  expect(ago(new Date(2026, 11, 16, 1).toISOString(), now)).toBe('aujourd’hui');
  expect(daysLeft(new Date(now - 29.5 * 864e5).toISOString(), now)).toBe(1);
  expect(daysLeft(new Date(now - 30 * 864e5).toISOString(), now)).toBe(0);
});
