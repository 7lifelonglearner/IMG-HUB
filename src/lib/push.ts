import { signal } from '@preact/signals';
import { backend, data, refresh, toast } from '../store';
import { AppError } from './errors';
import { kvGet, kvSet } from './db';

export type PushState = 'impossible' | 'refuse' | 'coupe' | 'actif';
export const pushState = signal<PushState>('impossible');

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (b: ArrayBuffer | null) => btoa(String.fromCharCode(...new Uint8Array(b!))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const registration = async () => (supported() ? (await navigator.serviceWorker.getRegistration()) ?? null : null);

export async function readPush() {
  const reg = await registration();
  if (!reg) return void (pushState.value = 'impossible');
  if (Notification.permission === 'denied') return void (pushState.value = 'refuse');
  pushState.value = (await reg.pushManager.getSubscription()) ? 'actif' : 'coupe';
}

/** À lancer depuis un appui : le navigateur refuse la demande sinon. */
export async function enablePush() {
  if (!supported()) throw new AppError('Les notifications ne marchent pas sur cet appareil.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    await readPush();
    throw new AppError('Notifications bloquées. Autorise IMG-HUB dans les réglages du téléphone.');
  }
  let key = data.value?.pushKey ?? (await backend.pushKey());
  if (!key) {
    await backend.wakePush(); // premier appel : la fonction crée ses clés
    key = await backend.pushKey();
  }
  if (!key) throw new AppError('Les notifications ne sont pas encore installées pour la classe.');
  const reg = await registration();
  if (!reg) throw new AppError('Recharge l’appli une fois, puis réessaie.');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await backend.savePush({ endpoint: sub.endpoint, p256dh: text(sub.getKey('p256dh')), auth: text(sub.getKey('auth')) });
  pushState.value = 'actif';
  if (!data.value?.pushKey) void refresh();
}

export async function disablePush() {
  const sub = await (await registration())?.pushManager.getSubscription();
  if (sub) {
    await backend.dropPush(sub.endpoint).catch(() => {}); // le serveur l'oubliera au prochain envoi
    await sub.unsubscribe();
  }
  await readPush();
}

/** Proposé une seule fois, après la première publication, quand on voit à quoi ça sert. */
export async function offerPush() {
  await readPush();
  if (pushState.value !== 'coupe' || !data.value?.pushKey || (await kvGet('push-propose'))) return;
  await kvSet('push-propose', true);
  setTimeout(() => toast('Être prévenu quand les autres publient ?', {
    label: 'Oui', run: () => void enablePush().then(() => toast('Notifications activées.'), (e: Error) => toast(e.message)),
  }), 3500);
}
