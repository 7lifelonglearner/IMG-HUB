import { AppError } from './errors';
import type { Media, VideoMime } from '../backend/types';
import { plural } from './text';

/**
 * Limites des vidéos. Le stockage gratuit de Supabase fait 1 Go pour toute la
 * classe, et la copie Drive libère les originaux au-delà de 700 Mo.
 * 720p à 800 kbit/s + son à 64 kbit/s ≈ 6,5 Mo par minute : un tableau reste
 * lisible, et 3 minutes tiennent en 20 Mo environ.
 */
export const VIDEO = {
  maxSeconds: 180,
  /** Tolérance sur la durée lue dans le fichier. */
  graceSeconds: 5,
  /** Au-delà, une vidéo importée est réencodée avant l'envoi. */
  maxBytes: 25_000_000,
  /** Garde-fou pendant l'enregistrement, sous la limite du serveur (30 Mo). */
  stopBytes: 27_000_000,
  videoBps: 800_000,
  audioBps: 64_000,
  width: 1280,
  height: 720,
};

/** Type à enregistrer en base. Les .mov d'iPhone sont des MP4 pour le navigateur. */
export function videoMime(type: string, name = ''): VideoMime | null {
  const t = type.toLowerCase();
  if (t.startsWith('video/webm') || (!t && /\.webm$/i.test(name))) return 'video/webm';
  if (/^video\/(mp4|quicktime|x-m4v|3gpp)/.test(t) || (!t && /\.(mp4|mov|m4v|3gp)$/i.test(name))) return 'video/mp4';
  return null;
}
export const isVideoFile = (f: File) => f.type.startsWith('video/') || videoMime(f.type, f.name) !== null;

/** Format d'enregistrement : MP4 (H.264) d'abord, lisible partout, iPhone compris. */
export function recorderMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const all = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return all.find((m) => MediaRecorder.isTypeSupported?.(m)) ?? null;
}

/** « 1:05 » */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** « 1 min 05 », « 40 s » */
export function spoken(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`;
}

export interface Problem { kind: 'trop-longue' | 'illisible'; message: string }
/** Ce qu'il faut faire d'une vidéo choisie : l'envoyer telle quelle, l'alléger, ou la refuser. */
export function verdict(bytes: number, duration: number, hevc: boolean): 'telle-quelle' | 'alleger' | Problem {
  if (!Number.isFinite(duration) || duration <= 0) return { kind: 'illisible', message: 'Cette vidéo est illisible sur ce téléphone.' };
  if (duration > VIDEO.maxSeconds + VIDEO.graceSeconds) {
    return { kind: 'trop-longue', message: `Vidéo de ${spoken(duration)} : 3 minutes au maximum. Coupe-la dans ta galerie (Modifier), puis réessaie.` };
  }
  return bytes > VIDEO.maxBytes || hevc ? 'alleger' : 'telle-quelle';
}

/**
 * Vidéo d'iPhone en HEVC : illisible dans Chrome sur Android, donc réencodée.
 * La marque du codec est dans l'en-tête « moov », au début ou à la fin du fichier.
 */
export async function isHevc(file: Blob): Promise<boolean> {
  const n = 2 * 1024 * 1024;
  const parts = file.size <= 2 * n ? [file] : [file.slice(0, n), file.slice(file.size - n)];
  for (const part of parts) if (hasCodec(new Uint8Array(await part.arrayBuffer()))) return true;
  return false;
}
export function hasCodec(b: Uint8Array): boolean {
  for (let i = 0; i + 3 < b.length; i++) {
    if (b[i] === 0x68 && ((b[i + 1] === 0x76 && b[i + 2] === 0x63 && b[i + 3] === 0x31) || (b[i + 1] === 0x65 && b[i + 2] === 0x76 && b[i + 3] === 0x31))) return true; // hvc1, hev1
  }
  return false;
}

const once = (el: EventTarget, name: string, ms: number) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(() => { el.removeEventListener(name, ok); reject(new Error(name)); }, ms);
  const ok = () => { clearTimeout(t); el.removeEventListener(name, ok); resolve(); };
  el.addEventListener(name, ok);
});

export interface Probed { width: number; height: number; duration: number; thumb: ArrayBuffer }

/** Dimensions, durée et image de couverture (480 px, comme les miniatures des photos). */
export async function probe(blob: Blob, knownDuration?: number): Promise<Probed> {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = url;
  try {
    await once(v, 'loadedmetadata', 10_000).catch(() => { throw new AppError('Cette vidéo est illisible sur ce téléphone.'); });
    let duration = v.duration;
    // Les WebM enregistrés dans le navigateur n'annoncent pas leur durée : on va au bout pour la connaître
    if (!Number.isFinite(duration) && !knownDuration) {
      v.currentTime = 1e7;
      await once(v, 'durationchange', 4000).catch(() => {});
      duration = v.duration;
    }
    duration = knownDuration ?? duration;
    v.currentTime = Number.isFinite(duration) ? Math.min(1, duration / 3) : 0;
    await once(v, 'seeked', 4000).catch(() => {});
    if (v.readyState < 2) {
      // Safari ne décode une image qu'après une lecture
      await v.play().catch(() => {});
      v.pause();
      await once(v, 'seeked', 1500).catch(() => {});
    }
    return { width: v.videoWidth || VIDEO.width, height: v.videoHeight || VIDEO.height, duration, thumb: await cover(v) };
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}

async function cover(v: HTMLVideoElement): Promise<ArrayBuffer> {
  const w = v.videoWidth, h = v.videoHeight;
  const k = w && h ? Math.min(1, 480 / Math.max(w, h)) : 1;
  const c = document.createElement('canvas');
  c.width = w ? Math.round(w * k) : 480;
  c.height = h ? Math.round(h * k) : 270;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2b2f36';
  ctx.fillRect(0, 0, c.width, c.height);
  try { if (w) ctx.drawImage(v, 0, 0, c.width, c.height); } catch { /* image pas prête : fond uni */ }
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.8));
  if (!blob) throw new AppError('Image de couverture impossible à créer.');
  return blob.arrayBuffer();
}

/** Garde l'écran allumé pendant un enregistrement ou un allègement. */
export async function awake(): Promise<() => void> {
  try {
    const lock = await (navigator as any).wakeLock?.request('screen');
    return () => void lock?.release().catch(() => {});
  } catch {
    return () => {};
  }
}

/**
 * Réencode une vidéo trop lourde aux réglages ci-dessus. Le navigateur la lit
 * en temps réel pendant l'enregistrement : ça prend la durée de la vidéo.
 * À appeler directement depuis un appui : Safari ne lit le son qu'après un geste.
 */
export function compress(file: Blob, progress: (ratio: number) => void, stop: AbortSignal): Promise<Blob> {
  const mime = recorderMime();
  if (!mime) return Promise.reject(new AppError('Ce navigateur ne sait pas alléger les vidéos. Filme depuis IMG-HUB (bouton Vidéo), ou envoie une vidéo de moins de 25 Mo.'));
  const v = document.createElement('video');
  const url = URL.createObjectURL(file);
  v.playsInline = true;
  v.src = url;
  const direct = typeof (v as any).captureStream === 'function';
  // Sans captureStream (Safari) : image redessinée sur un canevas, son récupéré par Web Audio
  const ac = direct ? null : new AudioContext();
  v.muted = direct; // captureStream garde le son même quand la lecture est muette
  // Lancée pendant l'appui pour débloquer la lecture, puis remise au début
  const unlocked = v.play().then(() => v.pause(), () => {});
  const off: (() => void)[] = [() => URL.revokeObjectURL(url), () => { v.pause(); v.removeAttribute('src'); v.load(); }, () => void ac?.close()];

  return (async () => {
    try {
      await once(v, 'loadedmetadata', 10_000).catch(() => { throw new AppError('Cette vidéo est illisible sur ce téléphone.'); });
      await unlocked;
      v.currentTime = 0;
      off.push(await awake());
      let stream: MediaStream;
      if (direct) {
        stream = (v as any).captureStream();
      } else {
        const k = Math.min(1, VIDEO.width / Math.max(v.videoWidth, v.videoHeight, 1));
        const c = document.createElement('canvas');
        c.width = Math.max(2, Math.round(v.videoWidth * k / 2) * 2);
        c.height = Math.max(2, Math.round(v.videoHeight * k / 2) * 2);
        const ctx = c.getContext('2d')!;
        let alive = true;
        const draw = () => { if (!alive) return; ctx.drawImage(v, 0, 0, c.width, c.height); requestAnimationFrame(draw); };
        requestAnimationFrame(draw);
        off.push(() => { alive = false; });
        stream = c.captureStream(30);
        const dest = ac!.createMediaStreamDestination();
        ac!.createMediaElementSource(v).connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: VIDEO.videoBps, audioBitsPerSecond: VIDEO.audioBps });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const stopped = new Promise<void>((r) => (rec.onstop = () => r()));
      const total = v.duration || 1;
      v.ontimeupdate = () => progress(Math.min(1, v.currentTime / total));
      rec.start(1000);
      await v.play();
      await new Promise<void>((resolve, reject) => {
        v.onended = () => resolve();
        v.onerror = () => reject(new AppError('La lecture de la vidéo s’est arrêtée.'));
        stop.addEventListener('abort', () => reject(new AppError('Allègement annulé.', 'refus', 'ANNULE')));
      }).finally(() => { if (rec.state !== 'inactive') rec.stop(); });
      await stopped;
      stream.getTracks().forEach((t) => t.stop());
      const out = new Blob(chunks, { type: videoMime(mime)! });
      if (out.size > VIDEO.stopBytes) throw new AppError('Même allégée, la vidéo reste trop lourde. Coupe-la en deux dans ta galerie.');
      return out;
    } finally {
      off.forEach((f) => f());
    }
  })();
}

/** « 3 photos et 1 vidéo » */
export function countLabel(list: { media?: Media }[]) {
  const v = list.filter((d) => d.media === 'video').length, p = list.length - v;
  return [p && plural(p, 'photo'), v && plural(v, 'vidéo')].filter(Boolean).join(' et ');
}
