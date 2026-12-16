import { signal } from '@preact/signals';
import { apercu } from '../config';

/** Fonction à lancer pour passer à la nouvelle version, ou null. Jamais automatique : un rechargement en plein envoi serait pénible. */
export const update = signal<(() => void) | null>(null);

export async function registerWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  if (apercu) return;
  const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => null);
  if (!reg) return;
  const offer = () => {
    const next = reg.waiting;
    if (!next || !navigator.serviceWorker.controller) return;
    update.value = () => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      next.postMessage('installer');
    };
  };
  offer();
  reg.addEventListener('updatefound', () => {
    reg.installing?.addEventListener('statechange', offer);
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void reg.update().catch(() => {}));
}
