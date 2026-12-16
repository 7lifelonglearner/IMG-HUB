import { AppError } from './errors';
import { isoDay } from './dates';
import { BLURRY, enhance, findCorners, sharpness, straighten, type Corners, type Pixels } from './board';

/** Photo prête à partir : original allégé (environ 300 Ko) et miniature (environ 30 Ko). */
export interface Prepared {
  full: ArrayBuffer;
  thumb: ArrayBuffer;
  width: number;
  height: number;
  takenOn: string;
  takenAt: number;
  /** Photo sans doute trop floue pour être lue. */
  blurry?: boolean;
}

const FULL_SIDE = 2048;
const THUMB_SIDE = 480;
const TARGET = 300_000;

type Source = ImageBitmap | HTMLImageElement;
const dims = (s: Source) => ('naturalWidth' in s ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height]);

async function viaImg(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // l'image décodée reste utilisable après la libération de l'adresse
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

/** Les photos d'iPhone (HEIC) commencent par une boîte « ftyp » de marque heic, heix, mif1… */
export function isHeic(head: Uint8Array): boolean {
  const ascii = String.fromCharCode(...head.slice(4, 12));
  return ascii.startsWith('ftyp') && /^(hei|hev|mif1|msf1)/.test(ascii.slice(4));
}

async function decode(blob: Blob): Promise<Source> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch { /* format inconnu de createImageBitmap : on tente autrement */ }
  try {
    return await viaImg(blob);
  } catch { /* idem */ }
  if (isHeic(new Uint8Array(await blob.slice(0, 16).arrayBuffer()))) {
    try {
      // Module lourd (3 Mo) : chargé seulement sur les appareils qui ne savent pas lire le HEIC
      const { heicTo } = await import('heic-to');
      return await createImageBitmap(await heicTo({ blob, type: 'image/jpeg', quality: 0.9 }));
    } catch {
      throw new AppError('Photo iPhone (HEIC) illisible ici. Connecte-toi au réseau une fois, ou envoie-la en JPEG.');
    }
  }
  throw new AppError('Ce fichier n’est pas une image lisible.');
}

function draw(src: Source, side: number, turns = 0): HTMLCanvasElement {
  const [w, h] = dims(src);
  if (!w || !h) throw new AppError('Ce fichier n’est pas une image lisible.');
  const k = Math.min(1, side / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
  const canvas = document.createElement('canvas');
  const quarter = turns % 2 === 1;
  canvas.width = quarter ? ch : cw;
  canvas.height = quarter ? cw : ch;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // PNG transparent : fond blanc plutôt que noir
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(src, -cw / 2, -ch / 2, cw, ch);
  return canvas;
}

const jpeg = (c: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new AppError('Mémoire insuffisante pour traiter cette photo.'))), 'image/jpeg', quality));

async function encode(src: Source, turns = 0) {
  let side = FULL_SIDE;
  let canvas = draw(src, side, turns);
  let blob = await jpeg(canvas, 0.82);
  for (const [quality, s] of [[0.72, 2048], [0.62, 2048], [0.62, 1760], [0.55, 1600]] as const) {
    if (blob.size <= TARGET) break;
    if (s !== side) canvas = draw(src, (side = s), turns);
    blob = await jpeg(canvas, quality);
  }
  const thumb = await jpeg(draw(src, THUMB_SIDE, turns), 0.7);
  return { full: await blob.arrayBuffer(), thumb: await thumb.arrayBuffer(), width: canvas.width, height: canvas.height };
}

const close = (s: Source) => 'close' in s && s.close();

/**
 * Date de prise de vue (EXIF) d'un JPEG, ou null. Sert à ranger une vieille
 * photo importée dans la bonne séance.
 */
export function exifDate(buf: ArrayBuffer): number | null {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  let p = 2;
  while (p + 4 < v.byteLength) {
    const marker = v.getUint16(p), len = v.getUint16(p + 2);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
    if (marker === 0xffe1 && p + 10 < v.byteLength && v.getUint32(p + 4) === 0x45786966) {
      try {
        return readTiff(v, p + 10);
      } catch {
        return null; // EXIF abîmé
      }
    }
    p += 2 + len;
  }
  return null;
}

function readTiff(v: DataView, base: number): number | null {
  const le = v.getUint16(base) === 0x4949;
  const find = (ifd: number, tag: number): number | null => {
    const n = v.getUint16(base + ifd, le);
    for (let i = 0; i < n; i++) {
      const e = base + ifd + 2 + i * 12;
      if (v.getUint16(e, le) === tag) return v.getUint32(e + 8, le);
    }
    return null;
  };
  const exif = find(v.getUint32(base + 4, le), 0x8769);
  const at = exif === null ? null : find(exif, 0x9003);
  if (at === null) return null;
  let s = '';
  for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(base + at + i));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, sec] = m.slice(1).map(Number);
  const t = new Date(y, mo - 1, d, h, mi, sec).getTime();
  return y >= 2000 && t <= Date.now() + 864e5 ? t : null;
}

export async function prepare(file: Blob & { lastModified?: number }, fromGallery: boolean): Promise<Prepared> {
  if (file.size > 60_000_000) throw new AppError('Fichier trop lourd (plus de 60 Mo).');
  const now = Date.now();
  const takenAt = fromGallery
    ? exifDate(await file.slice(0, 262_144).arrayBuffer()) ?? Math.min(file.lastModified || now, now)
    : now;
  const src = await decode(file);
  try {
    const blurry = sharpness(pixels(draw(src, 1024))) < BLURRY;
    return { ...(await encode(src)), takenAt, takenOn: isoDay(takenAt), blurry };
  } finally {
    close(src);
  }
}

const pixels = (c: HTMLCanvasElement): Pixels => c.getContext('2d')!.getImageData(0, 0, c.width, c.height);

/** Coins du tableau, si ses bords sont nets. */
export async function detect(full: ArrayBuffer): Promise<Corners | null> {
  const src = await decode(new Blob([full], { type: 'image/jpeg' }));
  try {
    return findCorners(pixels(draw(src, 240)));
  } finally {
    close(src);
  }
}

/** Redresse selon les coins (null = garder le cadre) et renforce le contraste. */
export async function adjust(full: ArrayBuffer, corners: Corners | null, contrast: boolean) {
  const src = await decode(new Blob([full], { type: 'image/jpeg' }));
  let img: Pixels;
  try {
    img = pixels(draw(src, FULL_SIDE));
  } finally {
    close(src);
  }
  if (corners) img = straighten(img, corners);
  if (contrast) img = enhance(img);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.putImageData(new ImageData(img.data as ImageDataArray, img.width, img.height), 0, 0);
  const out = await createImageBitmap(c);
  try {
    return await encode(out);
  } finally {
    out.close();
  }
}

/** Quart de tour vers la droite. */
export async function rotate(p: Pick<Prepared, 'full'>) {
  const src = await decode(new Blob([p.full], { type: 'image/jpeg' }));
  try {
    return await encode(src, 1);
  } finally {
    close(src);
  }
}
