/** minuscules, sans accents, ponctuation remplacée par des espaces */
export const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const EMPTY = new Set(['de', 'des', 'du', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'a', 'au', 'aux', 'un', 'une']);

/** « TD2 » et « TD 2 » donnent la même chose ; les chiffres sont séparés des lettres. */
const words = (s: string) =>
  fold(s).replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2')
    .split(' ').filter((w) => w && !EMPTY.has(w));

const isNumber = (w: string) => /^\d+$/.test(w);
const numbers = (w: string[]) => w.filter(isNumber).map(Number).sort((a, b) => a - b).join(',');

/** Une faute de frappe d'écart au plus. */
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const restA = a.slice(i), restB = b.slice(i);
  return restA.slice(1) === restB.slice(1) || restA === restB.slice(1) || restA.slice(1) === restB;
}

const sameWord = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) || oneTypo(a, b);

/**
 * Deux noms désignent-ils sans doute la même chose ?
 * « Méca sol » = « Mécanique des sols », mais « TD 1 » ≠ « TD 2 ».
 */
export function similar(a: string, b: string): boolean {
  const wa = words(a), wb = words(b);
  if (!wa.length || !wb.length) return false;
  if (numbers(wa) !== numbers(wb)) return false;
  const la = wa.filter((w) => !isNumber(w)), lb = wb.filter((w) => !isNumber(w));
  if (!la.length || !lb.length) return la.length === lb.length;
  const [short, long] = la.length <= lb.length ? [la, lb] : [lb, la];
  // « Analyse » seul ne doit pas être confondu avec « Analyse des structures en béton »
  if (long.length - short.length > 1) return false;
  const left = [...long];
  return short.every((w) => {
    const i = left.findIndex((x) => sameWord(w, x));
    if (i < 0) return false;
    left.splice(i, 1);
    return true;
  });
}

/** Tous les mots cherchés doivent être présents (début de mot accepté). */
export function matches(query: string, ...fields: (string | null | undefined)[]): boolean {
  const hay = ' ' + fold(fields.filter(Boolean).join(' '));
  return fold(query).split(' ').every((w) => hay.includes(' ' + w));
}

export const pseudoOf = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, '.');
export const PSEUDO = /^[a-z0-9][a-z0-9._-]{2,23}$/;

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n > 1 ? many : one}`;

export const size = (bytes: number) =>
  bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} Ko`
    : `${(bytes / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: bytes < 1e7 ? 1 : 0 })} Mo`;

/** Nom de fichier sans caractère gênant. */
export const fileName = (s: string) =>
  s.replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'IMG-HUB';
