// Geometria da foto (bordas, perspectiva, página dupla), luz do papel e figuras.
import { fromRGBA, resize, components, dilate, median } from './img.js';

/* ---------- achar a página na foto ---------- */

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function hull(p) {
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (pts) => { const h = []; for (const q of pts) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half(p.slice().reverse())];
}
const area = (q) => Math.abs(q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

// Reduz o contorno convexo a quatro cantos, tirando sempre o lado que menos acrescenta área.
function quadOf(h) {
  h = h.slice();
  while (h.length > 4) {
    let best = -1, add = Infinity, pt = null;
    const n = h.length;
    for (let i = 0; i < n; i++) {
      const a = h[(i + n - 1) % n], b = h[i], c = h[(i + 1) % n], d = h[(i + 2) % n];
      const r = [b[0] - a[0], b[1] - a[1]], s = [c[0] - d[0], c[1] - d[1]], den = r[0] * s[1] - r[1] * s[0];
      if (Math.abs(den) < 1e-9) continue;
      const t = ((d[0] - a[0]) * s[1] - (d[1] - a[1]) * s[0]) / den, u = ((d[0] - a[0]) * r[1] - (d[1] - a[1]) * r[0]) / den;
      if (t < 1 || u < 1) continue;
      const x = [a[0] + r[0] * t, a[1] + r[1] * t], e = area([b, x, c]);
      if (e < add) { add = e; best = i; pt = x; }
    }
    if (best < 0) return null;
    const n1 = (best + 1) % h.length;
    h[best] = pt;
    h.splice(n1, 1);
  }
  return h.length === 4 ? h : null;
}

const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];

// Cantos em frações da imagem: superior esquerdo, superior direito, inferior direito, inferior esquerdo.
export function findQuad(g) {
  const s = Math.min(1, 420 / Math.max(g.w, g.h)), t = resize(resize(g, Math.round(g.w * s), Math.round(g.h * s)), Math.round((g.w * s) / 2), Math.round((g.h * s) / 2));
  const { w, h, d } = t, hist = new Float64Array(256), n = w * h;
  for (const v of d) hist[v]++;
  let sum = 0;
  hist.forEach((c, i) => { sum += c * i; });
  let wb = 0, sb = 0, best = -1, th = 128;
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; sb += i * hist[i];
    if (!wb || wb === n) continue;
    const v = wb * (n - wb) * (sb / wb - (sum - sb) / (n - wb)) ** 2;
    if (v > best) { best = v; th = i; }
  }
  const mask = d.map((v) => (v > th ? 1 : 0));
  let m = dilate(mask, w, h, 3, 3);
  m = dilate(m.map((v) => 1 - v), w, h, 3, 3).map((v) => 1 - v);
  const { lab, stats } = components(m, w, h);
  let id = 0;
  for (let i = 1; i < stats.length; i++) if (!id || stats[i].area > stats[id].area) id = i;
  if (!id || stats[id].area < 0.2 * n) return { quad: FULL, found: false };
  const pts = [];
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (lab[y * w + x] === id) { if (a < 0) a = x; b = x; }
    if (a >= 0) pts.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
  }
  const q = quadOf(hull(pts));
  if (!q || stats[id].area / area(q) < 0.8 || area(q) > 0.97 * n) return { quad: FULL, found: false };
  const c = q.map(([x, y]) => [Math.max(0, Math.min(1, x / w)), Math.max(0, Math.min(1, y / h))]);
  const by = (f) => c.slice().sort((a, b) => f(a) - f(b))[0];
  const o = [by((p) => p[0] + p[1]), by((p) => p[1] - p[0]), by((p) => -p[0] - p[1]), by((p) => p[0] - p[1])];
  return new Set(o).size === 4 ? { quad: o, found: true } : { quad: FULL, found: false };
}

const dist = (a, b, w, h) => Math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h);
export function quadSize(q, w, h) {
  return [(dist(q[0], q[1], w, h) + dist(q[3], q[2], w, h)) / 2, (dist(q[0], q[3], w, h) + dist(q[1], q[2], w, h)) / 2];
}

function homography(q, w, h) {
  // Quadrado unitário -> quadrilátero em pixels.
  const [a, b, c, d] = q.map(([x, y]) => [x * w, y * h]);
  const dx1 = b[0] - c[0], dx2 = d[0] - c[0], dx3 = a[0] - b[0] + c[0] - d[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1], dy3 = a[1] - b[1] + c[1] - d[1];
  const den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
  return [b[0] - a[0] + g * b[0], d[0] - a[0] + k * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + k * d[1], a[1], g, k];
}

// Recorte retificado. u0..u1: faixa horizontal usada (para separar páginas duplas).
export function warp(src, sw, sh, quad, u0, u1, W, H) {
  const m = homography(quad, sw, sh), out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = u0 + ((x + 0.5) / W) * (u1 - u0), z = m[6] * u + m[7] * v + 1;
      const sx = Math.max(0, Math.min(sw - 1.001, (m[0] * u + m[1] * v + m[2]) / z - 0.5)), sy = Math.max(0, Math.min(sh - 1.001, (m[3] * u + m[4] * v + m[5]) / z - 0.5));
      const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, p = (iy * sw + ix) * 4, r = p + sw * 4, o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = (src[p + c] * (1 - fx) + src[p + 4 + c] * fx) * (1 - fy) + (src[r + c] * (1 - fx) + src[r + 4 + c] * fx) * fy;
      out[o + 3] = 255;
    }
  }
  return out;
}

// Posição da lombada (0..1) em uma imagem já retificada: a faixa mais escura perto do meio.
export function findGutter(g) {
  const t = resize(g, 200, 100), col = new Float64Array(200);
  for (let x = 0; x < 200; x++) { const v = []; for (let y = 5; y < 95; y++) v.push(t.d[y * 200 + x]); v.sort((a, b) => a - b); col[x] = v[60]; }
  let best = 100, bv = Infinity;
  for (let x = 70; x <= 130; x++) { const v = (col[x - 1] + col[x] * 2 + col[x + 1]) / 4 + Math.abs(x - 100) * 0.12; if (v < bv) { bv = v; best = x; } }
  return (best + 0.5) / 200;
}

/* ---------- luz do papel ---------- */

function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}

// Iguala a luz ajustando uma superfície suave ao papel; figuras e tinta ficam de fora do ajuste.
export function flatten(px, w, h) {
  const nx = 32, ny = Math.max(8, Math.round((32 * h) / w)), cells = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = [];
    for (let y = ((j * h) / ny) | 0; y < (((j + 1) * h) / ny) | 0; y += 3) for (let x = ((i * w) / nx) | 0; x < (((i + 1) * w) / nx) | 0; x += 3) { const p = (y * w + x) * 4; v.push([px[p] + px[p + 1] + px[p + 2], p]); }
    v.sort((a, b) => a[0] - b[0]);
    const p = v[(v.length * 0.8) | 0][1];
    cells.push({ x: ((i + 0.5) / nx) * 2 - 1, y: ((j + 0.5) / ny) * 2 - 1, c: [px[p], px[p + 1], px[p + 2]], l: (px[p] + px[p + 1] + px[p + 2]) / 3 });
  }
  const top = cells.map((c) => c.l).sort((a, b) => a - b)[(cells.length * 0.8) | 0];
  if (top < 110) return null; // página escura: nada a igualar
  const basis = (x, y) => { const o = []; for (const a of [1, x, x * x, x ** 3, x ** 4]) o.push(a, a * y, a * y * y); return o; };
  let use = cells.filter((c) => c.l > 0.45 * top), coef = null;
  const fit = (k) => {
    const A = Array.from({ length: 15 }, () => new Float64Array(15)), b = new Array(15).fill(0);
    for (const c of use) { const f = basis(c.x, c.y), v = k < 0 ? c.l : c.c[k]; for (let i = 0; i < 15; i++) { b[i] += f[i] * v; for (let j = 0; j < 15; j++) A[i][j] += f[i] * f[j]; } }
    for (let i = 0; i < 15; i++) A[i][i] += i ? 0.05 : 1e-6;
    return solve(A, b);
  };
  const at = (k, f) => f.reduce((s, v, i) => s + v * k[i], 0);
  for (let it = 0; it < 8; it++) {
    coef = fit(-1);
    const ok = cells.filter((c) => { const e = c.l / at(coef, basis(c.x, c.y)); return e > 0.955 && e < 1.1; });
    if (ok.length < 60) break;
    use = ok;
  }
  const K = [0, 1, 2].map(fit), gw = 64, gh = Math.round((64 * h) / w), G = [0, 1, 2].map(() => new Float32Array((gw + 1) * (gh + 1)));
  for (let j = 0; j <= gh; j++) for (let i = 0; i <= gw; i++) { const f = basis((i / gw) * 2 - 1, (j / gh) * 2 - 1); K.forEach((k, c) => { G[c][j * (gw + 1) + i] = 250 / Math.max(60, Math.min(255, at(k, f))); }); }
  const out = new Uint8ClampedArray(px.length);
  for (let y = 0; y < h; y++) {
    const v = (y / h) * gh, j = v | 0, fy = v - j;
    for (let x = 0; x < w; x++) {
      const u = (x / w) * gw, i = u | 0, fx = u - i, p = (y * w + x) * 4, q = j * (gw + 1) + i;
      for (let c = 0; c < 3; c++) { const g = G[c]; out[p + c] = px[p + c] * ((g[q] * (1 - fx) + g[q + 1] * fx) * (1 - fy) + (g[q + gw + 1] * (1 - fx) + g[q + gw + 2] * fx) * fy); }
      out[p + 3] = 255;
    }
  }
  return out;
}

/* ---------- medidas da linha: tinta, cor e palavras ---------- */

export function measureLine(px, g, ln) {
  const h = ln.box[3] - ln.box[1], pad = 0.18 * h;
  const x0 = Math.max(0, Math.floor(ln.box[0] - pad)), x1 = Math.min(g.w, Math.ceil(ln.box[2] + pad)), y0 = Math.max(0, Math.floor(ln.box[1] - pad)), y1 = Math.min(g.h, Math.ceil(ln.box[3] + pad));
  const w = x1 - x0, H = y1 - y0;
  if (w < 3 || H < 3) return;
  const vals = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x += 2) vals.push(g.d[y * g.w + x]);
  vals.sort((a, b) => a - b);
  const lo = vals[(vals.length * 0.02) | 0], mid = vals[vals.length >> 1], hi = vals[(vals.length * 0.98) | 0], dark = hi - mid > 2 * (mid - lo) + 8;
  const th = dark ? (mid + hi) / 2 : (lo + mid) / 2, on = (x, y) => (dark ? g.d[y * g.w + x] > th : g.d[y * g.w + x] < th);
  const rows = new Float64Array(H), cols = new Float64Array(w), col = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) if (on(x + x0, y + y0)) { rows[y]++; cols[x]++; }
  // Tinta das linhas vizinhas encostada na borda da janela não conta.
  const c0 = Math.round(H / 2);
  const edge = (from, dir) => { let y = from; const min = Math.max(1, w * 0.002); while (y + dir >= 0 && y + dir < H && (rows[y + dir] >= min || (rows[y + 2 * dir] || 0) >= min || Math.abs(y - c0) < 0.32 * h)) y += dir; while (rows[y] < min && y !== from) y -= dir; return y; };
  const t = edge(c0, -1), b = edge(c0, 1) + 1;
  let a = 0, z = w;
  while (a < z && !cols[a]) a++;
  while (z > a && !cols[z - 1]) z--;
  if (z - a < 2 || b - t < 2) return;
  ln.ink = [x0 + a, y0 + t, x0 + z, y0 + b];
  const strong = dark ? (mid + 2 * hi) / 3 : (2 * lo + mid) / 3;
  for (let y = t; y < b; y++) for (let x = a; x < z; x++) {
    const v = g.d[(y + y0) * g.w + x + x0];
    if (dark ? v > strong : v < strong) { const p = ((y + y0) * g.w + x + x0) * 4; col[0] += px[p]; col[1] += px[p + 1]; col[2] += px[p + 2]; n++; }
  }
  const c = n ? col.map((v) => v / n) : [0, 0, 0], spread = Math.max(...c) - Math.min(...c);
  ln.color = !dark && Math.max(...c) < 128 && spread < 38 ? '#1a1a1a' : '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  ln.dark = dark;
  // Palavras: os n-1 vãos mais largos da linha separam n palavras.
  const nw = ln.words.length;
  if (nw > 1) {
    const gaps = [];
    for (let x = a, s = -1; x < z; x++) { if (!cols[x]) { if (s < 0) s = x; } else if (s >= 0) { gaps.push([s, x]); s = -1; } }
    gaps.sort((p, q) => q[1] - q[0] - p[1] + p[0]);
    const pick = gaps.slice(0, nw - 1), next = gaps[nw - 1];
    if (pick.length === nw - 1 && (!next || pick[nw - 2][1] - pick[nw - 2][0] > 1.12 * (next[1] - next[0]))) {
      pick.sort((p, q) => p[0] - q[0]);
      const e = [a, ...pick.flat(), z];
      const fit = ln.words.every((k, i) => Math.abs((k.x0 + k.x1) / 2 - x0 - (e[2 * i] + e[2 * i + 1]) / 2) < 1.2 * h);
      if (fit) ln.words.forEach((k, i) => { k.x0 = x0 + e[2 * i]; k.x1 = x0 + e[2 * i + 1]; k.exact = true; });
    }
  } else if (nw === 1) Object.assign(ln.words[0], { x0: ln.ink[0], x1: ln.ink[2], exact: true });
  // Mapa de tinta reduzido, usado para comparar com as fontes.
  const mh = Math.min(40, b - t), mw = Math.max(1, Math.round(((z - a) * mh) / (b - t))), map = new Uint8Array(mw * mh);
  if (mw > 6000) return;
  const src = { w: z - a, h: b - t, d: new Uint8Array((z - a) * (b - t)) };
  const lvl = Math.max(1, dark ? hi - mid : mid - lo);
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) { const v = g.d[(y + y0 + t) * g.w + x + x0 + a]; src.d[y * src.w + x] = Math.max(0, Math.min(255, ((dark ? v - mid : mid - v) / lvl) * 255)); }
  map.set(resize(src, mw, mh, true).d);
  return { map, w: mw, h: mh };
}

/* ---------- figuras, fios e ornamentos ---------- */

// Tudo o que é tinta e não é texto lido: fotos (recorte opaco) e desenhos (fundo transparente).
export function findGraphics(px, w, h, lines) {
  const s = Math.min(1, 1000 / Math.max(w, h)), W = Math.round(w * s), H = Math.round(h * s), ink = new Uint8Array(W * H);
  const f = 1 / s, step = Math.max(1, Math.floor(f / 2));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let m = 255;
    for (let b = Math.floor(y * f); b < Math.min(h, (y + 1) * f); b += step) for (let a = Math.floor(x * f); a < Math.min(w, (x + 1) * f); a += step) { const p = (b * w + a) * 4; m = Math.min(m, px[p], px[p + 1], px[p + 2]); }
    ink[y * W + x] = m < 212 ? 1 : 0;
  }
  // Tinta ligada à borda da foto, dentro de uma margem estreita, é mesa ou sombra: não é figura.
  const mx = Math.round(W * 0.035), my = Math.round(H * 0.03), todo = [], band = (x, y) => x < mx || y < my || x >= W - mx || y >= H - my;
  let on = 0;
  for (const v of ink) on += v;
  if (on < 0.5 * W * H) {
    const see = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H && ink[y * W + x] && band(x, y)) { ink[y * W + x] = 0; todo.push(x, y); } };
    for (let x = 0; x < W; x++) { see(x, 0); see(x, H - 1); }
    for (let y = 0; y < H; y++) { see(0, y); see(W - 1, y); }
    while (todo.length) { const y = todo.pop(), x = todo.pop(); see(x + 1, y); see(x - 1, y); see(x, y + 1); see(x, y - 1); }
  }
  const mask = ink.slice(), lh = median(lines.map((l) => l.box[3] - l.box[1])) * s || H / 50;
  const erase = lines.map((l) => { const b = l.ink || l.box, p = 0.16 * (l.box[3] - l.box[1]); return [Math.min(b[0], l.box[0]) - p, Math.min(b[1], l.box[1]) - p, Math.max(b[2], l.box[2]) + p, Math.max(b[3], l.box[3]) + p]; });
  for (const b of erase) for (let y = Math.max(0, Math.floor(b[1] * s)); y < Math.min(H, Math.ceil(b[3] * s)); y++) mask.fill(0, y * W + Math.max(0, Math.floor(b[0] * s)), y * W + Math.min(W, Math.ceil(b[2] * s)));
  const r = Math.max(2, Math.round(lh * 0.35)), { lab, stats } = components(dilate(mask, W, H, r, r), W, H, true);
  const tight = stats.map(() => null);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!mask[i]) continue;
    const t = tight[lab[i]] || (tight[lab[i]] = { x0: x, y0: y, x1: x + 1, y1: y + 1, n: 0 });
    t.n++; t.x0 = Math.min(t.x0, x); t.x1 = Math.max(t.x1, x + 1); t.y0 = Math.min(t.y0, y); t.y1 = Math.max(t.y1, y + 1);
  }
  const out = [];
  for (const t of tight) {
    if (!t) continue;
    const bw = t.x1 - t.x0, bh = t.y1 - t.y0;
    if (Math.max(bw, bh) < 1.3 * lh || t.n < lh) continue;
    // Sombra ou borda do papel: faixa fina colada na margem da imagem.
    const side = (t.x0 < 3 || t.x1 > W - 3) && bw < 0.05 * W, end = (t.y0 < 3 || t.y1 > H - 3) && bh < 0.05 * H;
    if (side || end) continue;
    let n = 0;
    for (let y = t.y0; y < t.y1; y++) for (let x = t.x0; x < t.x1; x++) n += ink[y * W + x];
    const photo = n / (bw * bh) > 0.34 && Math.min(bw, bh) > 2.2 * lh;
    out.push({ photo, box: [t.x0, t.y0, t.x1, t.y1].map((v, i) => Math.round(Math.max(0, Math.min(i % 2 ? h : w, (v + (i < 2 ? -1 : 1)) * f)))) });
  }
  const inside = (a, b) => (a.box[0] + a.box[2]) / 2 > b.box[0] && (a.box[0] + a.box[2]) / 2 < b.box[2] && (a.box[1] + a.box[3]) / 2 > b.box[1] && (a.box[1] + a.box[3]) / 2 < b.box[3];
  const photos = out.filter((o) => o.photo).sort((a, b) => (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]) - (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]));
  const keep = photos.filter((o, i) => !photos.slice(0, i).some((p) => inside(o, p)));
  for (const l of lines) l.hidden = keep.some((p) => inside(l, p));
  return { graphics: [...keep, ...out.filter((o) => !o.photo && !keep.some((p) => inside(o, p)))], erase: erase.filter((_, i) => !lines[i].hidden) };
}

// Pixels RGBA de uma figura; desenhos perdem o papel e o texto que será recriado.
export function cutGraphic(px, w, gr, erase) {
  const [x0, y0, x1, y1] = gr.box, W = x1 - x0, H = y1 - y0, out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) out.set(px.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x1) * 4), y * W * 4);
  if (gr.photo) return { d: out, w: W, h: H };
  for (let i = 0; i < out.length; i += 4) out[i + 3] = Math.max(0, Math.min(255, (238 - Math.min(out[i], out[i + 1], out[i + 2])) * 3.2));
  for (const b of erase) for (let y = Math.max(y0, Math.floor(b[1])); y < Math.min(y1, Math.ceil(b[3])); y++) for (let x = Math.max(x0, Math.floor(b[0])); x < Math.min(x1, Math.ceil(b[2])); x++) out[((y - y0) * W + x - x0) * 4 + 3] = 0;
  return { d: out, w: W, h: H };
}

export { fromRGBA };
