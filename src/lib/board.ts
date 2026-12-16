/**
 * Traitement du tableau : trouver ses quatre coins, le redresser, uniformiser
 * la lumière, et repérer une photo floue. Calculs purs, sans bibliothèque.
 */
export interface Pixels { width: number; height: number; data: Uint8ClampedArray }
export interface Point { x: number; y: number }
/** Haut gauche, haut droit, bas droit, bas gauche. En fractions de l'image (0 à 1). */
export type Corners = [Point, Point, Point, Point];

export const FULL_FRAME: Corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

const luma = ({ width, height, data }: Pixels) => {
  const g = new Float32Array(width * height);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
  return g;
};

/** Flou moyen par sommes glissantes : même coût quel que soit le rayon. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (from: Float32Array, n: number, lines: number, step: number, jump: number) => {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      const o = l * jump;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += from[o + Math.min(n - 1, Math.max(0, k)) * step];
      for (let i = 0; i < n; i++) {
        to[o + i * step] = sum / (2 * r + 1);
        sum += from[o + Math.min(n - 1, i + r + 1) * step] - from[o + Math.max(0, i - r) * step];
      }
    }
    return to;
  };
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}

// ------------------------------------------------------------------ Coins

interface Line { a: number; b: number; score: number } // position = a + b * t, t de 0 à 1

/**
 * Cherche le bord le plus net dans une bande, en testant les droites peu
 * inclinées. `at(t, p)` rend la force du bord au point p, à la fraction t.
 */
function bestLine(at: (t: number, p: number) => number, size: number, from: number, to: number): Line {
  let best: Line = { a: 0, b: 0, score: -1 };
  const N = 48, tilt = size * 0.28;
  for (let p0 = from; p0 <= to; p0++) {
    for (let p1 = Math.max(from, p0 - tilt); p1 <= Math.min(to, p0 + tilt); p1++) {
      let sum = 0;
      // moyenne plafonnée : un long bord continu compte plus qu'un trait de craie très contrasté
      for (let i = 0; i <= N; i++) sum += at(i / N, p0 + ((p1 - p0) * i) / N);
      if (sum > best.score) best = { a: p0, b: p1 - p0, score: sum };
    }
  }
  return { ...best, score: best.score / (N + 1) };
}

/** Coins proposés, ou null si aucun cadre net : mieux vaut ne rien proposer que couper le tableau. */
export function findCorners(img: Pixels): Corners | null {
  const { width: w, height: h } = img;
  // Un bord sépare deux surfaces de couleurs différentes. Un trait de craie a la même
  // couleur des deux côtés : on compare donc deux petites zones, à distance du trait.
  const far = Math.max(4, Math.round(w / 40));
  const planes = [0, 1, 2].map((k) => {
    const c = new Float32Array(w * h);
    for (let i = 0; i < c.length; i++) c[i] = img.data[i * 4 + k];
    return boxBlur(c, w, h, far >> 1);
  });
  const diff = (x0: number, y0: number, x1: number, y1: number) => {
    const at = (x: number, y: number) => Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)));
    const i = at(x0, y0), j = at(x1, y1);
    return (Math.abs(planes[0][i] - planes[0][j]) + Math.abs(planes[1][i] - planes[1][j]) + Math.abs(planes[2][i] - planes[2][j])) / 3;
  };
  // La différence doit tenir à deux distances : un gros trait isolé n'en touche qu'une
  const wide = far * 2.2;
  // Le dernier terme, maximal pile sur le bord, départage les droites voisines.
  const side = (d: (r: number) => number) => {
    const two = Math.min(d(far), d(wide));
    return Math.min(50, two) + Math.min(two, d(far / 3)) * 0.4;
  };
  const vertical = (t: number, x: number) => side((r) => diff(x - r, t * (h - 1), x + r, t * (h - 1)));
  const horizontal = (t: number, y: number) => side((r) => diff(t * (w - 1), y - r, t * (w - 1), y + r));

  const edge = 0.36;
  const left = bestLine(vertical, w, 2, w * edge), right = bestLine(vertical, w, w * (1 - edge), w - 3);
  const top = bestLine(horizontal, h, 2, h * edge), bottom = bestLine(horizontal, h, h * (1 - edge), h - 3);
  // Niveau de fond : ce qu'une droite quelconque récolte en traversant l'écriture
  let noise = 0;
  for (let i = 1; i < 10; i++) for (let j = 0; j < 40; j++) noise += vertical(j / 40, (w * i) / 10) + horizontal(j / 40, (h * i) / 10);
  noise /= 9 * 40 * 2;
  const clear = (l: Line) => l.score > Math.max(10, noise * 2.5);

  const full = (n: number): Line => ({ a: n, b: 0, score: 0 });
  const found = [left, right, top, bottom].filter(clear).length;
  if (found < 3) return null;
  // Un seul bord hors cadre : on garde celui de la photo
  const L = clear(left) ? left : full(0), R = clear(right) ? right : full(w - 1);
  const T = clear(top) ? top : full(0), B = clear(bottom) ? bottom : full(h - 1);
  const cross = (v: Line, u: Line): Point => {
    // x = v.a + v.b * y/(h-1)   et   y = u.a + u.b * x/(w-1)
    const kv = v.b / (h - 1), ku = u.b / (w - 1);
    const y = (u.a + ku * v.a) / (1 - ku * kv);
    return { x: Math.min(1, Math.max(0, (v.a + kv * y) / (w - 1))), y: Math.min(1, Math.max(0, y / (h - 1))) };
  };
  const c: Corners = [cross(L, T), cross(R, T), cross(R, B), cross(L, B)];
  return validCorners(c) && area(c) > 0.25 ? c : null;
}

const area = (c: Corners) => Math.abs(c.reduce((s, p, i) => s + p.x * c[(i + 1) % 4].y - c[(i + 1) % 4].x * p.y, 0)) / 2;

/** Quadrilatère convexe, dans le bon ordre et pas trop écrasé : sinon le redressement est impossible. */
export function validCorners(c: Corners): boolean {
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], d = c[(i + 2) % 4];
    if ((b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x) < 0.004) return false;
  }
  return area(c) > 0.02;
}

// ------------------------------------------------------------------ Redressement

/** Matrice qui envoie le rectangle d'arrivée (0..W, 0..H) sur les coins de départ. */
function homography(p: Point[], W: number, H: number): number[] {
  const [a, b, c, d] = p;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  return [(b.x - a.x + g * b.x) / W, (d.x - a.x + h * d.x) / H, a.x, (b.y - a.y + g * b.y) / W, (d.y - a.y + h * d.y) / H, a.y, g / W, h / H];
}

export function outputSize(c: Corners, w: number, h: number, max = 2048): { width: number; height: number } {
  const p = c.map((q) => ({ x: q.x * w, y: q.y * h }));
  const d = (i: number, j: number) => Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y);
  const W = Math.max(d(0, 1), d(3, 2)), H = Math.max(d(0, 3), d(1, 2)), k = Math.min(1, max / Math.max(W, H));
  return { width: Math.max(1, Math.round(W * k)), height: Math.max(1, Math.round(H * k)) };
}

export function straighten(img: Pixels, c: Corners): Pixels {
  const { width: w, height: h, data: s } = img;
  const { width, height } = outputSize(c, w, h);
  const m = homography(c.map((p) => ({ x: p.x * (w - 1), y: p.y * (h - 1) })), width - 1 || 1, height - 1 || 1);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, o = 0; y < height; y++) {
    for (let x = 0; x < width; x++, o += 4) {
      const q = m[6] * x + m[7] * y + 1;
      const fx = Math.min(w - 1.001, Math.max(0, (m[0] * x + m[1] * y + m[2]) / q));
      const fy = Math.min(h - 1.001, Math.max(0, (m[3] * x + m[4] * y + m[5]) / q));
      const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = (iy * w + ix) * 4, j = i + w * 4;
      const p00 = (1 - ax) * (1 - ay), p10 = ax * (1 - ay), p01 = (1 - ax) * ay, p11 = ax * ay;
      for (let k = 0; k < 3; k++) out[o + k] = s[i + k] * p00 + s[i + 4 + k] * p10 + s[j + k] * p01 + s[j + 4 + k] * p11;
      out[o + 3] = 255;
    }
  }
  return { width, height, data: out };
}

// ------------------------------------------------------------------ Lumière et contraste

/**
 * Enlève reflets et ombres, et fait ressortir l'écriture. On estime le fond du
 * tableau (image très floue), on le remplace par sa couleur moyenne, et on
 * amplifie l'écart au fond. Marche sur tableau vert, noir ou blanc.
 */
export function enhance(img: Pixels): Pixels {
  const { width: w, height: h, data } = img;
  const f = Math.max(1, Math.round(Math.max(w, h) / 256)), sw = Math.ceil(w / f), sh = Math.ceil(h / f);
  const bg = [0, 1, 2].map((k) => {
    const small = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) small[y * sw + x] = data[(Math.min(h - 1, y * f) * w + Math.min(w - 1, x * f)) * 4 + k];
    return boxBlur(boxBlur(small, sw, sh, 10), sw, sh, 10);
  });
  const mean = bg.map((b) => b.reduce((s, v) => s + v, 0) / b.length);
  const light = mean[0] * 0.299 + mean[1] * 0.587 + mean[2] * 0.114;
  // Tableau sombre : fond un peu plus sombre. Tableau blanc : fond un peu plus clair.
  const shift = light < 128 ? -light * 0.18 : (245 - light) * 0.7, gain = 1.55;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0, o = 0; y < h; y++) {
    const gy = Math.min(sh - 1.001, y / f), y0 = gy | 0, ay = gy - y0;
    for (let x = 0; x < w; x++, o += 4) {
      const gx = Math.min(sw - 1.001, x / f), x0 = gx | 0, ax = gx - x0, i = y0 * sw + x0;
      for (let k = 0; k < 3; k++) {
        const b = bg[k];
        const local = (b[i] * (1 - ax) + b[i + 1] * ax) * (1 - ay) + (b[i + sw] * (1 - ax) + b[i + sw + 1] * ax) * ay;
        out[o + k] = mean[k] + shift + (data[o + k] - local) * gain;
      }
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

// ------------------------------------------------------------------ Netteté

/**
 * Finesse des traits : rapport entre les variations sur 1 pixel et sur 4
 * pixels, aux endroits les plus contrastés. Ne dépend ni de la lumière ni du
 * contraste. Sur nos tableaux d'essai : net 0,55, encore lisible 0,40, illisible
 * 0,36 et moins.
 */
export const BLURRY = 0.38;
export function sharpness(img: Pixels): number {
  const { width: w, height: h } = img;
  const g = luma(img);
  const pairs: [number, number][] = [];
  for (let y = 4; y < h - 4; y += 2) {
    for (let x = 4; x < w - 4; x += 2) {
      const i = y * w + x;
      let wide = 0, fine = 0;
      for (const s of [1, w]) {
        const d4 = Math.abs(g[i + 2 * s] - g[i - 2 * s]);
        if (d4 <= wide) continue;
        wide = d4;
        fine = Math.max(Math.abs(g[i + s] - g[i]), Math.abs(g[i] - g[i - s]), Math.abs(g[i + 2 * s] - g[i + s]), Math.abs(g[i - s] - g[i - 2 * s]));
      }
      if (wide > 14) pairs.push([wide, fine]);
    }
  }
  if (pairs.length < 60) return 1; // presque rien d'écrit : on ne juge pas
  pairs.sort((a, b) => b[0] - a[0]);
  const top = pairs.slice(0, Math.max(60, pairs.length >> 3)).map(([a, b]) => b / a).sort((a, b) => a - b);
  return top[top.length >> 1];
}
