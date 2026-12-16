import { signal } from '@preact/signals';
import { db, kvGet, kvSet } from './lib/db';
import { adjust, prepare, rotate, type Prepared } from './lib/image';
import type { Corners } from './lib/board';
import { AppError, messageOf } from './lib/errors';
import { go } from './lib/route';
import { enqueuePhotos, enqueueRoom } from './lib/outbox';
import { classId, me, roomById, send, toast } from './store';
import type { Media, RoomDraft, VideoMime } from './backend/types';
import { isoDay } from './lib/dates';
import { countLabel, isHevc, isVideoFile, probe, verdict, videoMime } from './lib/video';
import { offerPush } from './lib/push';

/**
 * Photos prises mais pas encore publiées. Enregistrées sur le téléphone à
 * chaque prise : Android ferme parfois le navigateur quand l'appareil photo
 * s'ouvre, et rien ne doit être perdu.
 */
export interface Draft extends Prepared {
  id: string;
  rank: number;
  url: string;
  /** Avant redressement, pour revenir en arrière tant que la photo n'est pas publiée. */
  original?: ArrayBuffer;
  /** Vidéo : full contient le fichier vidéo, thumb son image de couverture. */
  media?: Media;
  mime?: VideoMime;
  duration?: number;
}
export const drafts = signal<Draft[]>([]);
/** Vidéos choisies trop lourdes : à alléger après un appui (Safari ne lit le son qu'après un geste). */
export const heavy = signal<{ file: File; duration: number; hevc: boolean }[]>([]);
export const preparing = signal(0);
/** Salon choisi pour le prochain envoi. */
export const target = signal<string | null>(null);

const url = (thumb: ArrayBuffer) => URL.createObjectURL(new Blob([thumb], { type: 'image/jpeg' }));
const save = async ({ url: _url, ...d }: Draft) => void (await (await db()).put('drafts', d));

export async function loadDrafts() {
  const all = (await (await db()).getAll('drafts')) as Omit<Draft, 'url'>[];
  drafts.value.forEach((d) => URL.revokeObjectURL(d.url));
  drafts.value = all.sort((a, b) => a.rank - b.rank).map((d) => ({ ...d, url: url(d.thumb) }));
  const last = await kvGet<{ id: string; at: number }>('dernier-salon');
  // Même cours : on repropose le dernier salon pendant 3 heures
  if (!target.value && last && Date.now() - last.at < 3 * 36e5) target.value = last.id;
}

export async function addFiles(files: File[], fromGallery: boolean) {
  if (!files.length) return;
  go('#/photographier');
  preparing.value += files.length;
  const problems: string[] = [];
  // Une à la fois : deux photos de 12 mégapixels décodées ensemble peuvent saturer un petit téléphone
  for (const file of files) {
    try {
      if (isVideoFile(file)) {
        await addVideoFile(file);
        continue;
      }
      const p = await prepare(file, fromGallery);
      await keepDraft({ ...p, id: crypto.randomUUID(), rank: 0, url: '' });
    } catch (e) {
      problems.push(isFull(e) ? 'Le téléphone n’a plus de place. Publie ou libère de l’espace.' : messageOf(e));
    } finally {
      preparing.value--;
    }
  }
  if (problems.length) toast(problems.length > 1 ? `${problems.length} images ignorées. ${problems[0]}` : problems[0]);
}
const isFull = (e: unknown) => e instanceof DOMException && e.name === 'QuotaExceededError';

async function keepDraft(d: Draft) {
  const next = { ...d, rank: Math.max(Date.now(), (drafts.value.at(-1)?.rank ?? 0) + 1), url: url(d.thumb) };
  await save(next);
  drafts.value = [...drafts.value, next];
}

/** Vidéo choisie dans la galerie ou filmée avec l'appareil du téléphone. */
async function addVideoFile(file: File) {
  const mime = videoMime(file.type, file.name);
  const info = await probe(file);
  const hevc = mime === 'video/mp4' && (await isHevc(file));
  const v = verdict(file.size, info.duration, hevc);
  if (typeof v === 'object') throw new AppError(v.message);
  if (v === 'alleger' || !mime) {
    heavy.value = [...heavy.value, { file, duration: info.duration, hevc }];
    return;
  }
  await addVideo(new Blob([file], { type: mime }), info.duration, file.lastModified);
}

/** Vidéo prête à partir : filmée dans l'appli, allégée, ou déjà assez légère. */
export async function addVideo(blob: Blob, duration?: number, at = Date.now()) {
  const mime = videoMime(blob.type);
  if (!mime) throw new AppError('Format de vidéo inconnu.');
  const info = await probe(blob, duration);
  await keepDraft({
    id: crypto.randomUUID(), rank: 0, url: '', media: 'video', mime, duration: Math.round(info.duration * 10) / 10,
    full: await blob.arrayBuffer(), thumb: info.thumb, width: info.width, height: info.height,
    takenOn: isoDay(new Date(at)), takenAt: at,
  });
}

/** « 3 photos et 1 vidéo » */
export { countLabel };

export async function removeDraft(id: string) {
  const d = drafts.value.find((x) => x.id === id);
  if (!d) return;
  await (await db()).delete('drafts', id);
  drafts.value = drafts.value.filter((x) => x.id !== id);
  toast('Photo retirée.', { label: 'Annuler', run: () => void save(d).then(() => {
    drafts.value = [...drafts.value, d].sort((a, b) => a.rank - b.rank);
  }) });
}

async function replace(d: Draft, change: Partial<Draft> & { thumb: ArrayBuffer }) {
  const next = { ...d, ...change, url: url(change.thumb) };
  await save(next);
  drafts.value = drafts.value.map((x) => (x.id === d.id ? next : x));
  URL.revokeObjectURL(d.url);
}
const draft = (id: string) => drafts.value.find((x) => x.id === id);

export async function rotateDraft(id: string) {
  const d = draft(id);
  if (!d || d.media === 'video') return;
  // L'original tourne aussi : sinon « revenir » rendrait une photo couchée
  const original = d.original && (await rotate({ full: d.original })).full;
  await replace(d, { ...(await rotate(d)), original });
}
/** Repart toujours de l'original : recommencer un réglage ne dégrade pas la photo. */
export async function adjustDraft(id: string, corners: Corners | null, contrast: boolean) {
  const d = draft(id);
  if (!d || d.media === 'video') return;
  const original = d.original ?? d.full;
  await replace(d, { ...(await adjust(original, corners, contrast)), original });
}
export async function restoreDraft(id: string) {
  const d = draft(id);
  if (!d?.original) return;
  await replace(d, { ...(await adjust(d.original, null, false)), full: d.original, original: undefined });
}

export async function moveDraft(id: string, by: -1 | 1) {
  const list = [...drafts.value];
  const i = list.findIndex((x) => x.id === id), j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return;
  const a = { ...list[i], rank: list[j].rank }, b = { ...list[j], rank: list[i].rank };
  await save(a);
  await save(b);
  list[j] = a;
  list[i] = b;
  drafts.value = list;
}

/** Choisit une date unique pour tout le lot. */
export async function dateDrafts(day: string) {
  const list = drafts.value.map((d) => ({ ...d, takenOn: day }));
  for (const d of list) await save(d);
  drafts.value = list;
}

export async function publish() {
  const room = roomById(target.value ?? undefined);
  if (!room) throw new AppError('Choisis d’abord un salon.');
  if (!drafts.value.length) return;
  const list = drafts.value;
  // L'ordre du lot est celui du tableau ; la position repose sur l'heure, pour se placer après les envois précédents
  const base = Date.now();
  await enqueuePhotos(me.value!.id, classId.value!, list.map((d, i) => ({
    id: d.id, roomId: room.id, takenOn: d.takenOn, position: base + i, width: d.width, height: d.height,
    bytes: d.full.byteLength + d.thumb.byteLength, full: d.full, thumb: d.thumb,
    ...(d.media === 'video' && { media: 'video' as const, mime: d.mime, duration: d.duration }),
  })), list.map((d) => d.id));
  drafts.value = [];
  list.forEach((d) => URL.revokeObjectURL(d.url));
  await kvSet('dernier-salon', { id: room.id, at: Date.now() });
  send();
  const what = countLabel(list), one = list.length === 1;
  const sent = one ? 'publiée' : 'publiées';
  toast(navigator.onLine
    ? `${what} ${sent} dans « ${room.name} ».`
    : `Pas de réseau : ${what} ${one ? 'partira' : 'partiront'} dès que tu captes.`);
  go(`#/salon/${room.id}`, true);
  void offerPush();
}

/** Un salon créé sans réseau est utilisable tout de suite ; il partira avant ses photos. */
export async function newRoom(r: RoomDraft) {
  await enqueueRoom(me.value!.id, classId.value!, r);
  send();
}
