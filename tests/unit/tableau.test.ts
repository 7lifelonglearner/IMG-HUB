import { describe, expect, it } from 'vitest';
import { BLURRY, FULL_FRAME, enhance, findCorners, outputSize, sharpness, straighten, validCorners, type Corners, type Pixels } from '../../src/lib/board';
import { overlaps, slotAt } from '../../src/lib/timetable';
import type { Slot } from '../../src/backend/types';

const make = (w: number, h: number, f: (x: number, y: number) => number[]): Pixels => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const [r, g, b] = f(x, y); data.set([r, g, b, 255], o); }
  return { width: w, height: h, data };
};
const at = (p: Pixels, x: number, y: number) => [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)];
const inside = (c: Corners, x: number, y: number) => c.every((a, i) => { const b = c[(i + 1) % 4]; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0; });

/** Tableau vu de biais sur un mur clair, avec des traits de craie et un long axe vertical. */
const QUAD: Corners = [{ x: 0.12, y: 0.18 }, { x: 0.9, y: 0.1 }, { x: 0.88, y: 0.9 }, { x: 0.1, y: 0.82 }];
const scene = (w: number, h: number) => make(w, h, (x, y) => {
  const u = x / (w - 1), v = y / (h - 1);
  if (!inside(QUAD, u, v)) return [200, 192, 176];
  return Math.abs(u - 0.3) < 0.004 || (y % 14 === 0 && u > 0.4 && u < 0.8) ? [240, 240, 230] : [47, 75, 62];
});

describe('coins', () => {
  it('trouve le tableau malgré les traits de craie', () => {
    const c = findCorners(scene(240, 180))!;
    c.forEach((p, i) => { expect(Math.abs(p.x - QUAD[i].x)).toBeLessThan(0.03); expect(Math.abs(p.y - QUAD[i].y)).toBeLessThan(0.03); });
  });
  it('ne propose rien sans bords : mur vide, ou gros plan', () => {
    expect(findCorners(make(240, 180, () => [200, 192, 176]))).toBeNull();
    expect(findCorners(make(240, 180, (x, y) => (x === 60 || y % 12 === 0 ? [240, 240, 230] : [47, 75, 62])))).toBeNull();
  });
  it('refuse un quadrilatère croisé ou écrasé', () => {
    expect(validCorners(FULL_FRAME)).toBe(true);
    expect(validCorners([FULL_FRAME[1], FULL_FRAME[0], FULL_FRAME[2], FULL_FRAME[3]])).toBe(false);
    expect(validCorners([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.001 }, { x: 0, y: 0.001 }])).toBe(false);
  });
});

it('redressement : les coins du tableau deviennent ceux de l’image', () => {
  const out = straighten(scene(800, 600), QUAD);
  expect(out).toMatchObject(outputSize(QUAD, 800, 600));
  for (const [x, y] of [[4, 4], [out.width - 5, 4], [out.width - 5, out.height - 5], [4, out.height - 5]]) {
    expect(Math.abs(at(out, x, y)[0] - 47)).toBeLessThan(25); // du tableau, plus de mur
  }
});
it('cadre entier : l’image ressort identique', () => {
  const src = scene(200, 150);
  const out = straighten(src, FULL_FRAME);
  let worst = 0;
  for (let i = 0; i < src.data.length; i++) worst = Math.max(worst, Math.abs(src.data[i] - out.data[i]));
  expect(worst).toBeLessThan(3);
});
it('lumière : un reflet disparaît, l’écriture ressort', () => {
  const lit = make(600, 400, (x, y) => { const l = (x / 600) * 90; return (x % 40 === 0 && y % 3) ? [190 + l / 3, 190 + l / 3, 180 + l / 3] : [40 + l, 60 + l, 50 + l]; });
  const out = enhance(lit);
  const spread = (p: Pixels) => Math.abs(at(p, 575, 200)[1] - at(p, 25, 200)[1]);
  expect(spread(lit)).toBeGreaterThan(75);
  expect(spread(out)).toBeLessThan(25);
  expect(at(out, 280, 200)[1] - at(out, 290, 200)[1]).toBeGreaterThan(at(lit, 280, 200)[1] - at(lit, 290, 200)[1]);
});
it('netteté : sépare net et flou, et ne juge pas un tableau vide', () => {
  const text = (soft: number) => make(400, 300, (x, y) => { const d = Math.abs(((x + y) % 24) - 12); const k = Math.max(0, Math.min(1, 1.5 - d / soft)); return [47 + 190 * k, 75 + 160 * k, 62 + 160 * k]; });
  expect(sharpness(text(0.8))).toBeGreaterThan(BLURRY);
  expect(sharpness(text(7))).toBeLessThan(BLURRY);
  expect(sharpness(make(400, 300, () => [47, 75, 62]))).toBe(1);
});

describe('emploi du temps', () => {
  const s = (id: string, weekday: number, starts: string, ends: string): Slot => ({ id, subjectId: id, weekday, starts, ends });
  const list = [s('sols', 3, '08:00', '10:00'), s('poutres', 3, '10:15', '12:15'), s('dim', 7, '09:00', '10:00')];
  const mer = (h: number, m: number) => new Date(2026, 11, 16, h, m); // mercredi
  it.each([[7, 59, undefined], [8, 0, 'sols'], [9, 59, 'sols'], [10, 10, 'sols'], [10, 15, 'poutres'], [12, 30, 'poutres'], [12, 40, undefined]])('%ih%i : %s', (h, m, id) => {
    expect(slotAt(list, mer(h, m))?.id).toBe(id);
  });
  it('dimanche, et chevauchements', () => {
    expect(slotAt(list, new Date(2026, 11, 20, 9, 30))?.id).toBe('dim');
    expect(overlaps(list[0], s('x', 3, '09:00', '11:00'))).toBe(true);
    expect(overlaps(list[0], s('x', 3, '10:00', '11:00'))).toBe(false);
    expect(overlaps(list[0], s('x', 4, '09:00', '11:00'))).toBe(false);
  });
});
