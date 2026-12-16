import type { Backend, Size } from '../backend/types';
import { signal } from '@preact/signals';

/**
 * Photos déjà vues : gardées sur l'appareil pour ne jamais payer deux fois le
 * téléchargement, et pour rester lisibles sans réseau.
 */
const STORES: Record<Size, { name: string; max: number }> = {
  full: { name: 'img-hub-photos-v1', max: 800 },
  thumb: { name: 'img-hub-miniatures-v1', max: 6000 },
};
// Salons téléchargés exprès : jamais effacés pour faire de la place
const KEPT = 'img-hub-gardees-v1';
const key = (id: string) => `/img-hub-cache/${id}.jpg`;

const urls: Record<Size, Map<string, string>> = { full: new Map(), thumb: new Map() };
const MEMORY: Record<Size, number> = { full: 12, thumb: 400 };
const running = new Map<string, Promise<string>>();

function remember(id: string, size: Size, blob: Blob) {
  const map = urls[size];
  const url = URL.createObjectURL(blob);
  map.set(id, url);
  if (map.size > MEMORY[size]) {
    const [oldest, old] = map.entries().next().value!;
    map.delete(oldest);
    URL.revokeObjectURL(old); // une image déjà affichée reste affichée
  }
  return url;
}

const open = (size: Size) => ('caches' in globalThis ? caches.open(STORES[size].name).catch(() => null) : Promise.resolve(null));

let writes = 0;
export async function store(id: string, size: Size, blob: Blob) {
  const cache = await open(size);
  if (!cache) return;
  try {
    await cache.put(key(id), new Response(blob, { headers: { 'Content-Type': 'image/jpeg' } }));
    if (++writes % 50 === 0) {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - STORES[size].max)).map((k) => cache.delete(k)));
    }
  } catch { /* téléphone plein : la photo reste affichable en ligne */ }
}

export async function cached(id: string, size: Size): Promise<Blob | null> {
  const hit = await (await open(size))?.match(key(id))
    ?? (size === 'full' && 'caches' in globalThis ? await (await caches.open(KEPT).catch(() => null))?.match(key(id)) : undefined);
  return hit ? hit.blob() : null;
}

// Au plus 6 téléchargements à la fois, les plus récents d'abord (ce qui est à l'écran)
const queue: (() => void)[] = [];
let active = 0;
async function slot<T>(job: () => Promise<T>): Promise<T> {
  if (active >= 6) await new Promise<void>((go) => queue.push(go));
  active++;
  try {
    return await job();
  } finally {
    active--;
    queue.pop()?.();
  }
}

/** Change à chaque retour du réseau, pour relancer les images qui avaient échoué. */
export const retryTick = signal(0);

export async function getBlob(backend: Backend, classId: string, id: string, size: Size): Promise<Blob> {
  const hit = await cached(id, size);
  if (hit) return hit;
  const blob = await slot(() => backend.download(classId, id, size));
  void store(id, size, blob);
  return blob;
}

export function getUrl(backend: Backend, classId: string, id: string, size: Size): string | Promise<string> {
  const known = urls[size].get(id);
  if (known) return known;
  const k = size + id;
  let p = running.get(k);
  if (!p) {
    p = getBlob(backend, classId, id, size).then((b) => remember(id, size, b)).finally(() => running.delete(k));
    running.set(k, p);
  }
  return p;
}

/** Garde les originaux d'un salon pour le lire sans réseau. Renvoie le nombre de photos manquantes. */
export async function keep(backend: Backend, classId: string, ids: string[], progress: (n: number) => void, stop: () => boolean): Promise<number> {
  const cache = await caches.open(KEPT);
  let missing = 0;
  for (const [i, id] of ids.entries()) {
    if (stop()) return -1;
    if (!(await cache.match(key(id)))) {
      try {
        await getBlob(backend, classId, id, 'thumb');
        await cache.put(key(id), new Response(await getBlob(backend, classId, id, 'full'), { headers: { 'Content-Type': 'image/jpeg' } }));
      } catch (e) {
        if (e instanceof DOMException) throw e; // plus de place : inutile de continuer
        missing++;
      }
    }
    progress(i + 1);
  }
  return missing;
}
export async function unkeep(ids: string[]) {
  const cache = await caches.open(KEPT);
  await Promise.all(ids.map((id) => cache.delete(key(id))));
}
export async function keptIds(): Promise<Set<string>> {
  if (!('caches' in globalThis)) return new Set();
  const keys = await (await caches.open(KEPT)).keys().catch(() => []);
  return new Set(keys.map((k) => k.url.split('/').pop()!.replace('.jpg', '')));
}

export async function forget(ids: string[]) {
  for (const size of ['full', 'thumb'] as const) {
    const cache = await open(size);
    for (const id of ids) {
      urls[size].delete(id);
      await cache?.delete(key(id));
    }
  }
  if ('caches' in globalThis) await unkeep(ids);
}

export async function clearPhotos() {
  if ('caches' in globalThis) await caches.delete(KEPT);
  for (const size of ['full', 'thumb'] as const) {
    urls[size].forEach((u) => URL.revokeObjectURL(u));
    urls[size].clear();
    if ('caches' in globalThis) await caches.delete(STORES[size].name);
  }
}
