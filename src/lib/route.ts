import { signal } from '@preact/signals';

/** Adresses en #/… : fonctionne tel quel sur GitHub Pages, sans réglage serveur. */
const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
export const route = signal<string[]>(read());

// Chaque page retient son rang dans l'historique : on sait ainsi si « Retour » reste dans l'appli
let rank: number = history.state?.rank ?? 0;
history.replaceState({ rank }, '');

addEventListener('hashchange', () => {
  const known = history.state?.rank;
  if (known === undefined) history.replaceState({ rank: ++rank }, '');
  else rank = known;
  route.value = read();
});

export const href = (...parts: string[]) => '#/' + parts.map(encodeURIComponent).join('/');

export function go(to: string, replace = false) {
  if (location.hash === to) return;
  if (replace) {
    history.replaceState({ rank }, '', to);
    route.value = read();
  } else location.hash = to;
}

/** Retour si on vient de l'appli, sinon page parente (arrivée par un lien partagé). */
export const back = (fallback: string) => (rank > 0 ? history.back() : go(fallback, true));
