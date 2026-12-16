import type { Photo } from '../backend/types';
import { backend, classId, personName, roomById, subjectById } from '../store';
import { getBlob } from './photos';
import { buildPdf } from './pdf';
import { fullDay } from './dates';
import { fileName } from './text';

export interface Ready {
  files: File[];
  missing: number;
}

/** Une vidéo passe par son lien de lecture : elle n'est jamais gardée en cache. */
const blobOf = async (p: Photo): Promise<Blob> => {
  if (p.media !== 'video') return getBlob(backend, classId.value!, p.id, 'full');
  const url = await backend.videoUrl(classId.value!, p);
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.blob();
  } finally {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
};

/** Récupère les originaux, en gardant l'ordre. Ceux qui manquent sont comptés, pas ignorés en silence. */
async function fetchAll(photos: Photo[], progress: (done: number) => void, stop: () => boolean) {
  const out: (Blob | null)[] = [];
  for (const p of photos) {
    if (stop()) return null;
    out.push(await blobOf(p).catch(() => null));
    progress(out.length);
  }
  return out;
}

export async function makePdf(
  roomId: string, photos: Photo[], perPage: 1 | 2, progress: (done: number) => void, stop: () => boolean,
): Promise<Ready | null> {
  const room = roomById(roomId)!, subject = subjectById(room.subjectId);
  const blobs = await fetchAll(photos, progress, stop);
  if (!blobs) return null;
  const pages = [];
  for (const [i, blob] of blobs.entries()) {
    if (!blob) continue;
    const p = photos[i];
    pages.push({
      jpeg: new Uint8Array(await blob.arrayBuffer()), ...jpegSize(new Uint8Array(await blob.slice(0, 65536).arrayBuffer()), p),
      caption: `${fullDay(p.takenOn)}, photo de ${p.authorId ? personName(p.authorId).replace(/^Toi$/, 'moi') : 'un ancien membre'}`,
    });
  }
  if (!pages.length) return { files: [], missing: photos.length };
  const pdf = buildPdf(pages, {
    title: room.name,
    subtitle: [subject?.name, room.teacher, fullDay(room.heldOn)].filter(Boolean).join(', '),
    perPage,
  });
  const name = `${fileName(`${subject?.name ?? ''} ${room.name}`)}.pdf`;
  return { files: [new File([pdf], name, { type: 'application/pdf' })], missing: photos.length - pages.length };
}

export async function makeFiles(photos: Photo[], progress: (done: number) => void, stop: () => boolean): Promise<Ready | null> {
  const blobs = await fetchAll(photos, progress, stop);
  if (!blobs) return null;
  const files = blobs.flatMap((b, i) => {
    if (!b) return [];
    const p = photos[i], type = p.media === 'video' ? p.mime ?? 'video/mp4' : 'image/jpeg';
    const ext = type === 'video/webm' ? 'webm' : type === 'video/mp4' ? 'mp4' : 'jpg';
    return [new File([b], `${fileName(roomById(p.roomId)?.name ?? 'Photo')} ${p.takenOn} ${String(i + 1).padStart(2, '0')}.${ext}`, { type })];
  });
  return { files, missing: photos.length - files.length };
}

/** Dimensions réelles du JPEG (la base pourrait différer), sinon celles enregistrées. */
function jpegSize(j: Uint8Array, fallback: { width: number; height: number }) {
  for (let p = 2; p + 9 < j.length;) {
    const m = j[p + 1];
    if (j[p] !== 0xff) break;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: (j[p + 5] << 8) | j[p + 6], width: (j[p + 7] << 8) | j[p + 8] };
    }
    p += 2 + ((j[p + 2] << 8) | j[p + 3]);
  }
  return { width: fallback.width, height: fallback.height };
}

export const canShare = (files: File[]) => !!navigator.canShare?.({ files });

/** Menu de partage du téléphone (WhatsApp, Fichiers, Photos…). Renvoie false si la personne annule. */
export async function shareFiles(files: File[]): Promise<boolean> {
  try {
    await navigator.share({ files });
    return true;
  } catch (e) {
    if ((e as Error).name === 'AbortError') return false;
    throw e;
  }
}

export function download(files: File[]) {
  files.forEach((f, i) => setTimeout(() => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }, i * 250)); // les navigateurs bloquent les rafales de téléchargements
}

export async function shareLink(title: string, text: string, url: string): Promise<'partage' | 'copie' | 'annule'> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return 'partage';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'annule';
    }
  }
  await navigator.clipboard.writeText(`${text} ${url}`);
  return 'copie';
}
