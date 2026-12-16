import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { exifDate, isHeic } from '../../src/lib/image';
import { buildPdf } from '../../src/lib/pdf';

const board = new Uint8Array(readFileSync('src/demo/sols-1.jpg'));
const dir = mkdtempSync(join(tmpdir(), 'imghub-pdf-'));
const has = (cmd: string) => { try { execFileSync('which', [cmd]); return true; } catch { return false; } };

/** JPEG minimal avec une date EXIF, en petit ou gros boutiste. */
function withExif(date: string, little: boolean) {
  const t = new DataView(new ArrayBuffer(100));
  const u16 = (o: number, v: number) => t.setUint16(o, v, little), u32 = (o: number, v: number) => t.setUint32(o, v, little);
  t.setUint16(0, little ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8);
  u16(8, 1); u16(10, 0x8769); u16(12, 4); u32(14, 1); u32(18, 26);
  u16(26, 1); u16(28, 0x9003); u16(30, 2); u32(32, 20); u32(36, 50);
  [...date].forEach((c, i) => t.setUint8(50 + i, c.charCodeAt(0)));
  const head = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, 0, 108, 0x45, 0x78, 0x69, 0x66, 0, 0];
  return new Uint8Array([...head, ...new Uint8Array(t.buffer), 0xff, 0xda, 0, 2]).buffer;
}

it('lit la date de prise de vue', () => {
  for (const little of [true, false]) {
    expect(new Date(exifDate(withExif('2026:11:03 09:41:07', little))!)).toEqual(new Date(2026, 10, 3, 9, 41, 7));
  }
});
it('ignore les dates absentes, fausses ou futures, sans planter', () => {
  expect(exifDate(withExif('0000:00:00 00:00:00', true))).toBeNull();
  expect(exifDate(withExif('2099:01:01 00:00:00', true))).toBeNull();
  expect(exifDate(board.buffer.slice(0) as ArrayBuffer)).toBeNull();
  expect(exifDate(new ArrayBuffer(0))).toBeNull();
  const cut = withExif('2026:11:03 09:41:07', true);
  for (let n = 0; n < cut.byteLength; n++) expect(() => exifDate(cut.slice(0, n))).not.toThrow();
});
it('reconnaît une photo d’iPhone', () => {
  const head = (brand: string) => new Uint8Array([0, 0, 0, 24, ...[...`ftyp${brand}`].map((c) => c.charCodeAt(0))]);
  expect(isHeic(head('heic'))).toBe(true);
  expect(isHeic(head('mif1'))).toBe(true);
  expect(isHeic(head('avif'))).toBe(false);
  expect(isHeic(board)).toBe(false);
});

it.runIf(has('pdfinfo') && has('pdftotext') && has('pdfimages')).each([1, 2] as const)('PDF valide, accents et images intacts (%i par page)', async (perPage) => {
  const photos = Array.from({ length: 5 }, (_, i) => ({ jpeg: board, width: 1200, height: 900, caption: `14 décembre 2026, photo de Aïssatou Ndiaye (${i + 1})` }));
  const pdf = buildPdf(photos, { title: 'TD 2 (œuvre) « contraintes » \\ σ', subtitle: 'Mécanique des sols, L’été', perPage });
  const f = join(dir, `${perPage}.pdf`);
  writeFileSync(f, new Uint8Array(await pdf.arrayBuffer()));
  const info = execFileSync('pdfinfo', [f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  expect(info).toMatch(new RegExp(`Pages:\\s+${perPage === 1 ? 5 : 3}\\n`));
  expect(info).toContain(perPage === 1 ? '841.89 x 595.28' : '595.28 x 841.89');
  const text = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' });
  expect(text).toContain('TD 2 (œuvre) « contraintes » \\ ?');
  expect(text).toContain('Mécanique des sols, L’été');
  expect(text).toContain('Aïssatou Ndiaye (5)');
  expect(execFileSync('pdfimages', ['-list', f], { encoding: 'utf8' }).match(/jpeg/g)).toHaveLength(5);
  execFileSync('pdfimages', ['-all', f, join(dir, `x${perPage}`)]);
  expect(readFileSync(join(dir, `x${perPage}-000.jpg`)).equals(Buffer.from(board))).toBe(true);
});
