import { computed, signal } from '@preact/signals';
import { demo } from './config';
import { EMPTY_CLASS, type Backend, type ClassData, type Me, type MyClass, type Note, type NoteDraft, type Photo, type Room, type Subject } from './backend/types';
import { slotAt } from './lib/timetable';
import { AppError, messageOf } from './lib/errors';
import { clearLocal, db, kvGet, kvSet } from './lib/db';
import { clearPhotos, forget, retryTick } from './lib/photos';
import { flush, loadOutbox, outbox, stopOutbox, waiting, type OutItem } from './lib/outbox';
import { daysLeft } from './lib/dates';

export let backend: Backend;

export const me = signal<Me | null>(null);
export const classes = signal<MyClass[] | null>(null);
export const classId = signal<string | null>(null);
export const data = signal<ClassData | null>(null);
export const booted = signal(false);
export const online = signal(navigator.onLine);
export const syncError = signal<string | null>(null);
export const sessionLost = signal(false);

export const current = computed(() => classes.value?.find((c) => c.id === classId.value) ?? null);
export const isDelegate = computed(() => current.value?.role === 'delegue');

/** Salons connus du serveur, plus ceux créés sans réseau et pas encore partis. */
export const rooms = computed<Room[]>(() => {
  const known = data.value?.rooms ?? [];
  const ids = new Set(known.map((r) => r.id));
  const local = outbox.value
    .filter((i) => i.kind === 'room' && i.state === 'attente' && i.classId === classId.value && !ids.has(i.id))
    .map((i): Room => ({
      ...i.room!, createdBy: i.userId, createdAt: new Date(i.seq / 1000).toISOString(),
      archived: false, count: 0, lastPhotoAt: null, coverId: null,
    }));
  return [...local.reverse(), ...known];
});
export const subjects = computed<Subject[]>(() => data.value?.subjects ?? []);
export const activeSubjects = computed(() => subjects.value.filter((s) => !s.archived));
export const roomById = (id?: string) => rooms.value.find((r) => r.id === id);
export const subjectById = (id?: string) => subjects.value.find((s) => s.id === id);
export const personName = (id: string | null) =>
  id === me.value?.id ? 'Toi' : data.value?.members.find((m) => m.id === id)?.name ?? 'Ancien membre';
export const pendingIn = (roomId: string) => outbox.value.filter((i) => i.photo?.roomId === roomId && i.state === 'attente');

// ------------------------------------------------------------------ Messages brefs

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run(): void };
}
export const toasts = signal<Toast[]>([]);
let toastId = 0;
export function toast(text: string, action?: Toast['action']) {
  const t = { id: ++toastId, text, action };
  toasts.value = [...toasts.value.slice(-1), t];
  setTimeout(() => dismiss(t.id), action ? 8000 : 4500);
}
export const dismiss = (id: number) => void (toasts.value = toasts.value.filter((t) => t.id !== id));

/** Lance une action et affiche l'erreur s'il y en a une. Renvoie true si tout s'est bien passé. */
export async function attempt(job: () => Promise<unknown>): Promise<boolean> {
  try {
    await job();
    return true;
  } catch (e) {
    noteError(e);
    toast(messageOf(e));
    if (!(e instanceof AppError)) console.error(e);
    return false;
  }
}
function noteError(e: unknown) {
  if (e instanceof AppError && e.kind === 'session') sessionLost.value = true;
}

// ------------------------------------------------------------------ Démarrage

export async function boot() {
  const mod = demo ? new (await import('./backend/demo')).DemoBackend() : new (await import('./backend/supabase')).SupabaseBackend();
  backend = mod;
  backend.onSignedOut(() => {
    // Session fermée par le serveur : on garde les photos en attente et on redemande le mot de passe
    if (me.value) sessionLost.value = true;
  });
  // L'écran s'affiche tout de suite avec ce que le téléphone connaît, réseau ou pas
  const known = await kvGet<Me>('me');
  if (known) {
    await openSession(known, false);
    booted.value = true;
  }
  try {
    const user = await backend.currentUser();
    if (user) {
      sessionLost.value = false;
      await openSession(user, true);
    } else if (known && !demo) sessionLost.value = true;
    else if (known) me.value = null;
  } catch (e) {
    if (known) syncError.value = messageOf(e);
  } finally {
    booted.value = true;
  }
}

async function openSession(user: Me, fresh: boolean) {
  me.value = user;
  await loadOutbox(user.id);
  const list = await kvGet<MyClass[]>('classes');
  if (list && !classes.value) {
    classes.value = list;
    await pickClass((await kvGet<string>('classId')) ?? list[0]?.id ?? null, false);
  }
  if (fresh) {
    await kvSet('me', user);
    await refreshClasses();
    send();
  }
}

export async function signedIn(user: Me) {
  // Un autre compte sur le même téléphone ne doit rien voir du précédent
  const before = await kvGet<Me>('me');
  if (before && before.id !== user.id) {
    await clearLocal();
    await clearPhotos();
    classes.value = data.value = classId.value = null;
  }
  sessionLost.value = false;
  await openSession(user, true);
  if (location.hash.startsWith('#/connexion')) location.hash = '#/';
}

export async function signOut() {
  // Le prochain utilisateur du téléphone ne doit pas recevoir mes notifications
  await import('./lib/push').then((m) => m.disablePush()).catch(() => {});
  await backend.signOut();
  stopOutbox();
  roomPhotos.value = {};
  roomNotes.value = {};
  me.value = classes.value = classId.value = data.value = null;
  sessionLost.value = false;
  await clearLocal();
  await clearPhotos();
  location.hash = '#/';
}

// ------------------------------------------------------------------ Classe

export async function refreshClasses() {
  const list = await backend.myClasses();
  classes.value = list;
  await kvSet('classes', list);
  const wanted = list.some((c) => c.id === classId.value) ? classId.value : list[0]?.id ?? null;
  await pickClass(wanted, true);
}

export async function pickClass(id: string | null, fetchNow = true) {
  if (id !== classId.value) {
    classId.value = id;
    const known = id ? await kvGet<ClassData>(`classe/${id}`) : undefined;
    data.value = known ? { ...EMPTY_CLASS, ...known } : null; // données gardées par une version plus ancienne
    await kvSet('classId', id);
  }
  if (id && fetchNow) await refresh();
}

let refreshing: Promise<void> | null = null;
let outdated = false;
/**
 * Recharge la classe. Un appel pendant un chargement en relance un autre à la
 * suite : la réponse en route a pu partir avant le dernier changement, et
 * l'afficher ferait disparaître ce qu'on vient d'ajouter.
 */
export function refresh(): Promise<void> {
  if (refreshing) outdated = true;
  return (refreshing ??= load().finally(() => (refreshing = null)));
}
async function load() {
  do {
    outdated = false;
    const id = classId.value;
    if (!id) return;
    try {
      const fresh = await backend.classData(id);
      if (outdated || id !== classId.value) {
        outdated = true;
        continue;
      }
      data.value = fresh;
      syncError.value = null;
      lastRefresh = Date.now();
      await kvSet(`classe/${id}`, fresh);
      void emptyOldTrash(id);
    } catch (e) {
      noteError(e);
      syncError.value = messageOf(e);
    }
  } while (outdated);
}
let lastRefresh = 0;
/** À l'ouverture d'un écran qui liste des salons : quelqu'un d'autre a pu en créer un depuis. */
export const freshen = () => {
  if (navigator.onLine && Date.now() - lastRefresh > 5_000) void refresh();
};

/** Photos d'un salon : d'abord la version du téléphone, puis celle du serveur. */
export const roomPhotos = signal<Record<string, Photo[]>>({});
const latest: Record<string, number> = {};
export async function loadRoom(id: string) {
  const turn = (latest[id] = (latest[id] ?? 0) + 1);
  if (!roomPhotos.value[id]) {
    const known = await kvGet<Photo[]>(`salon/${id}`);
    if (known) setRoomPhotos(id, known);
  }
  try {
    const list = await backend.photos(id);
    if (turn !== latest[id]) return; // une demande plus récente est partie
    setRoomPhotos(id, list);
    await kvSet(`salon/${id}`, list);
    syncError.value = null;
  } catch (e) {
    noteError(e);
    syncError.value = messageOf(e);
  }
}
/** Commentaires et demandes, par salon. Chargés avec les photos. */
export const roomNotes = signal<Record<string, Note[]>>({});
export async function loadNotes(id: string) {
  const key = `notes/${id}`;
  if (!roomNotes.value[id]) {
    const known = await kvGet<Note[]>(key);
    if (known) roomNotes.value = { ...roomNotes.value, [id]: known };
  }
  try {
    const list = await backend.roomNotes(classId.value!, id);
    roomNotes.value = { ...roomNotes.value, [id]: list };
    await kvSet(key, list);
  } catch (e) {
    noteError(e); // l'état du réseau est déjà affiché par loadRoom
  }
}
export async function addNote(roomId: string, n: Omit<NoteDraft, 'id'>) {
  const ok = await attempt(() => backend.addNote(classId.value!, { ...n, id: crypto.randomUUID() }));
  if (ok) {
    await loadNotes(roomId);
    wakePush();
  }
  return ok;
}
/** Fait partir les notifications, sans jamais gêner la personne si ça échoue. */
export const wakePush = () => void (data.value?.pushKey && backend.wakePush().catch(() => {}));

/** Cours en ce moment selon l'emploi du temps. */
export const nowSubject = () => {
  const s = slotAt(data.value?.slots ?? [], new Date());
  return s ? subjectById(s.subjectId) : undefined;
};

export const setRoomPhotos = (id: string, list: Photo[]) => {
  roomPhotos.value = { ...roomPhotos.value, [id]: list };
};
/** Après un changement : recharge les salons concernés et les compteurs. */
export const reload = (...roomIds: string[]) =>
  Promise.all([...new Set(roomIds)].filter((r) => roomPhotos.value[r]).map(loadRoom).concat(refresh()));

/** Corbeille : au-delà de 30 jours, l'appareil d'un délégué efface pour de bon. */
let cleaned = false;
async function emptyOldTrash(id: string) {
  if (cleaned || !isDelegate.value) return;
  cleaned = true;
  try {
    const old = (await backend.trash(id)).filter((p) => daysLeft(p.deletedAt!) === 0).map((p) => p.id);
    if (old.length) {
      await backend.purge(id, old);
      await forget(old);
    }
  } catch {
    cleaned = false; // nouvel essai au prochain rafraîchissement
  }
}

// ------------------------------------------------------------------ Envois et réseau

/** Un salon ou une photo vient d'arriver : il passe de « en attente » à « publié » sans clignoter. */
function landed(i: OutItem) {
  const d = data.value;
  if (!d || i.classId !== classId.value) return;
  if (i.room) {
    if (d.rooms.some((r) => r.id === i.id)) return;
    data.value = { ...d, rooms: [{ ...i.room, createdBy: i.userId, createdAt: new Date().toISOString(), archived: false, count: 0, lastPhotoAt: null, coverId: null }, ...d.rooms] };
  } else if (i.photo) {
    const p: Photo = { ...i.photo, authorId: i.userId, createdAt: new Date().toISOString(), deletedAt: null, deletedBy: null };
    const list = roomPhotos.value[p.roomId];
    if (list && !list.some((x) => x.id === p.id)) {
      latest[p.roomId] = (latest[p.roomId] ?? 0) + 1;
      setRoomPhotos(p.roomId, [...list, p].sort((a, b) => a.takenOn.localeCompare(b.takenOn) || a.position - b.position));
    }
    data.value = { ...d, rooms: d.rooms.map((r) => (r.id === p.roomId ? { ...r, count: r.count + 1, lastPhotoAt: p.createdAt, coverId: p.id } : r)) };
  }
  if (refreshing) outdated = true;
}

export function send() {
  if (!me.value || !waiting.value.length || sessionLost.value) return;
  void flush({
    backend,
    userId: me.value.id,
    onItem: landed,
    onSent: (c) => {
      if (c === classId.value) void reload(...Object.keys(roomPhotos.value));
      wakePush();
    },
    // Refus : ce téléphone avait une version périmée (salon archivé, droits changés)
    onRefused: () => void refresh(),
  }).catch(console.error);
}

function wake() {
  online.value = navigator.onLine;
  if (!online.value || !me.value) return;
  retryTick.value++;
  send();
  if (Date.now() - lastRefresh > 20_000) void reload(...(route()[0] === 'salon' ? [route()[1]] : []));
}
const route = () => location.hash.replace(/^#\/?/, '').split('/');

addEventListener('online', wake);
addEventListener('offline', () => (online.value = false));
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && wake());
setInterval(() => document.visibilityState === 'visible' && Date.now() - lastRefresh > 60_000 && wake(), 15_000);

/** Photos reçues par « Partager » depuis une autre appli (Android). */
export async function takeShared(): Promise<File[]> {
  const d = await db();
  const tx = d.transaction('shared', 'readwrite');
  const all = (await tx.store.getAll()) as { name: string; type: string; modified: number; data: ArrayBuffer }[];
  await tx.store.clear();
  await tx.done;
  return all.map((f) => new File([f.data], f.name, { type: f.type, lastModified: f.modified }));
}
