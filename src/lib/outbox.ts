import { signal, computed, effect } from '@preact/signals';
import type { Backend, PhotoDraft, RoomDraft } from '../backend/types';
import { AppError, messageOf } from './errors';
import { db } from './db';
import { store } from './photos';

/**
 * File d'envoi. Tout ce qui est publié passe d'abord ici, réseau ou pas :
 * rien ne se perd si l'appli se ferme au milieu. Chaque élément porte un
 * identifiant choisi par le téléphone, donc un renvoi ne crée pas de doublon.
 */
export interface OutItem {
  id: string;
  seq: number;
  userId: string;
  classId: string;
  kind: 'room' | 'photo';
  room?: RoomDraft;
  photo?: PhotoDraft;
  state: 'attente' | 'refuse';
  error?: string;
}
export interface PhotoBlobs {
  full: ArrayBuffer;
  thumb: ArrayBuffer;
}

export const outbox = signal<OutItem[]>([]);
export const sending = signal<string | null>(null);
export const lastIssue = signal<{ kind: 'reseau' | 'session'; message: string } | null>(null);
export const waiting = computed(() => outbox.value.filter((i) => i.state === 'attente'));
export const refused = computed(() => outbox.value.filter((i) => i.state === 'refuse'));

const jpg = (b: ArrayBuffer) => new Blob([b], { type: 'image/jpeg' });

export async function loadOutbox(userId: string) {
  const before = new Set(outbox.value.map((i) => i.id));
  const all = ((await (await db()).getAll('outbox')) as OutItem[]).filter((i) => i.userId === userId);
  // Ajouté pendant la lecture : absent de « all », à ne pas perdre
  const added = outbox.value.filter((i) => !before.has(i.id) && !all.some((x) => x.id === i.id));
  outbox.value = [...all, ...added].sort((a, b) => a.seq - b.seq);
}

let lastSeq = 0;
/** Toujours croissant, même si l'horloge recule. */
const nextSeq = () => (lastSeq = Math.max(Date.now() * 1000, lastSeq + 1, (outbox.value.at(-1)?.seq ?? 0) + 1));

export async function enqueueRoom(userId: string, classId: string, room: RoomDraft) {
  const item: OutItem = { id: room.id, seq: nextSeq(), userId, classId, kind: 'room', room, state: 'attente' };
  await (await db()).put('outbox', item);
  outbox.value = [...outbox.value, item];
}

export async function enqueuePhotos(
  userId: string, classId: string, photos: (PhotoDraft & PhotoBlobs)[], draftIds: string[],
) {
  // Une seule transaction : les photos quittent les brouillons et entrent dans la file en même temps
  const items = photos.map(({ full: _f, thumb: _t, ...photo }): OutItem => ({
    id: photo.id, seq: nextSeq(), userId, classId, kind: 'photo', photo, state: 'attente',
  }));
  const tx = (await db()).transaction(['outbox', 'blobs', 'drafts'], 'readwrite');
  await Promise.all([
    ...items.map((i) => tx.objectStore('outbox').put(i)),
    ...photos.map((p) => tx.objectStore('blobs').put({ full: p.full, thumb: p.thumb } satisfies PhotoBlobs, p.id)),
    ...draftIds.map((id) => tx.objectStore('drafts').delete(id)),
    tx.done,
  ]);
  outbox.value = [...outbox.value, ...items];
}

export const pendingBlobs = async (id: string): Promise<PhotoBlobs | undefined> => (await db()).get('blobs', id);

async function drop(id: string) {
  const tx = (await db()).transaction(['outbox', 'blobs'], 'readwrite');
  await Promise.all([tx.objectStore('outbox').delete(id), tx.objectStore('blobs').delete(id), tx.done]);
  outbox.value = outbox.value.filter((i) => i.id !== id);
}

async function patch(id: string, change: Partial<OutItem>) {
  const item = outbox.value.find((i) => i.id === id);
  if (!item) return;
  const next = { ...item, ...change };
  await (await db()).put('outbox', next);
  outbox.value = outbox.value.map((i) => (i.id === id ? next : i));
}

async function send(backend: Backend, item: OutItem) {
  if (item.kind === 'room') {
    await backend.createRoom(item.classId, item.room!).catch((e) => {
      if (e.code !== 'DOUBLON') throw e;
    });
    return;
  }
  const blobs = await pendingBlobs(item.id);
  if (!blobs) throw new AppError('L’image a disparu du téléphone (stockage effacé).');
  const video = item.photo!.media === 'video';
  const full = video ? new Blob([blobs.full], { type: item.photo!.mime! }) : jpg(blobs.full), thumb = jpg(blobs.thumb);
  await backend.upload(item.classId, item.id, 'thumb', thumb);
  await backend.upload(item.classId, item.id, 'full', full);
  await backend.addPhoto(item.classId, item.photo!).catch((e) => {
    if (e.code !== 'DOUBLON') throw e;
  });
  // L'auteur n'a pas à retélécharger sa propre photo. Une vidéo, trop lourde, n'est pas gardée.
  await store(item.id, 'thumb', thumb);
  if (!video) await store(item.id, 'full', full);
}

const DELAYS = [5, 15, 30, 60, 120];
let failures = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
let again = false;

export interface Runner {
  backend: Backend;
  userId: string;
  /** Appelé quand un lot est arrivé, pour rafraîchir l'écran. */
  onSent(classId: string): void;
  /** Appelé pour chaque élément arrivé, juste avant qu'il quitte la file. */
  onItem?(item: OutItem): void;
  onRefused?(): void;
}

/** Vide la file. Sans danger si on l'appelle plusieurs fois, ou depuis deux onglets. */
export async function flush(r: Runner): Promise<void> {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  lastIssue.value = null;
  clearTimeout(timer);
  try {
    const work = async (lock: unknown) => {
      if (lock === null) return void schedule(r, 10); // un autre onglet s'en occupe
      await loadOutbox(r.userId);
      await drain(r);
    };
    await (navigator.locks ? navigator.locks.request('img-hub-envoi', { ifAvailable: true }, work) : work(true));
  } finally {
    busy = false;
    sending.value = null;
  }
  if (again) {
    again = false;
    return flush(r);
  }
}

async function drain(r: Runner) {
  const touched = new Set<string>();
  try {
    for (;;) {
      const item = outbox.value.find((i) => i.state === 'attente');
      if (!item) break;
      sending.value = item.id;
      try {
        await send(r.backend, item);
        r.onItem?.(item);
        await drop(item.id);
        touched.add(item.classId);
        failures = 0;
        lastIssue.value = null;
      } catch (e) {
        if (!(e instanceof AppError) || e.kind !== 'refus') {
          const kind = e instanceof AppError && e.kind === 'session' ? 'session' : 'reseau';
          lastIssue.value = { kind, message: messageOf(e) };
          if (kind === 'reseau') schedule(r, DELAYS[Math.min(failures++, DELAYS.length - 1)]);
          return;
        }
        await patch(item.id, { state: 'refuse', error: e.message });
        r.onRefused?.();
        if (item.kind === 'photo') void r.backend.discardUpload(item.classId, item.id).catch(() => {});
        // Un salon refusé entraîne ses photos : elles attendent qu'on leur choisisse un autre salon
        if (item.kind === 'room') {
          for (const p of outbox.value.filter((i) => i.photo?.roomId === item.id)) {
            await patch(p.id, { state: 'refuse', error: 'Le salon n’a pas pu être créé. Choisis-en un autre.' });
          }
        }
      }
    }
  } finally {
    touched.forEach((c) => r.onSent(c));
  }
}

function schedule(r: Runner, seconds: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void flush(r), seconds * 1000);
}
export function stopOutbox() {
  clearTimeout(timer);
  failures = 0;
  outbox.value = [];
  lastIssue.value = null;
}

/** Attend qu'un salon tout juste créé soit connu du serveur, avant d'y déplacer des photos. */
export function arrived(id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let stop = () => {};
    const end = (f: () => void) => { clearTimeout(limit); stop(); f(); };
    const offline = () => reject(new AppError('Le nouveau salon n’est pas encore créé sur le serveur. Réessaie avec du réseau.', 'reseau'));
    const limit = setTimeout(() => end(offline), 15_000);
    const check = () => {
      const item = outbox.value.find((i) => i.id === id);
      const issue = lastIssue.value;
      if (!item) queueMicrotask(() => end(resolve));
      else if (item.state === 'refuse') queueMicrotask(() => end(() => reject(new AppError(item.error ?? 'Le salon a été refusé.'))));
      else if (issue) queueMicrotask(() => end(offline));
    };
    stop = effect(check);
  });
}

export async function retryIn(ids: string[], roomId?: string) {
  for (const id of ids) {
    const item = outbox.value.find((i) => i.id === id);
    if (!item) continue;
    await patch(id, {
      state: 'attente', error: undefined,
      ...(roomId && item.photo && { photo: { ...item.photo, roomId } }),
    });
  }
}
export async function cancel(ids: string[]) {
  for (const id of ids) if (sending.value !== id) await drop(id);
}
