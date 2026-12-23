// Porte para JavaScript do pipeline do Indra OCR (github.com/datalab-to/indra, Apache-2.0,
// (c) Datalab). Cobre detecção, reconhecimento latino, orientação, inclinação, ordem de
// leitura e classes de layout. Modificado: sem modelo de linguagem, sem outros alfabetos.
import { gray, resize, crop, rotate, rot90, components, median } from './img.js';

const PAD_Y = 0.2, PAD_X = 0.3;
export const MIN_CONF = 0.5;
const SPLIT_GAP = 3, CELL_GAP = 1.8, GUTTER_GAP = 1.6, GUTTER_EDGES = 3;
export const CLASSES = ['Text', 'Section-Header', 'Page-Header', 'Page-Footer', 'List-Group', 'Table', 'Caption', 'Footnote', 'Table-Of-Contents', 'Form'];
const GRID = new Set([5, 8, 9]);
const TABLE = 5;
const round = (v) => { const f = Math.floor(v), r = v - f; return r > 0.5 || (r === 0.5 && f % 2) ? f + 1 : f; };
const isAlpha = (c) => /\p{L}/u.test(c), isDigit = (c) => /\p{Nd}/u.test(c), isUpper = (c) => /\p{Lu}/u.test(c);
const argsort = (a) => Array.from(a, (_, i) => i).sort((x, y) => a[x] - a[y]);
export const big = (a) => BigInt64Array.from(a, (v) => BigInt(v));

/* ---------- inclinação e orientação ---------- */

function inkThumb(g, side) {
  const s = side / Math.max(g.h, g.w);
  const t = resize(g, Math.max(1, round(g.w * s)), Math.max(1, round(g.h * s)));
  const o = gray(t.w, t.h);
  let m = 0;
  for (const v of t.d) m += v;
  const dark = m / t.d.length < 110; // página escura: a "tinta" é o que é claro
  const mid = dark ? median(t.d) + 12 : 0;
  for (let i = 0; i < o.d.length; i++) o.d[i] = dark ? Math.max(0, t.d[i] - mid) : 255 - t.d[i];
  return o;
}

// Nitidez do perfil horizontal com a página girada em `deg`: projeta cada pixel de tinta.
function sharpness(pts, h, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), off = h;
  const p = new Float64Array(h * 3);
  for (let i = 0; i < pts.length; i += 3) {
    const y = -s * pts[i] + c * pts[i + 1] + off, j = Math.floor(y), f = y - j;
    if (j < 0 || j + 1 >= p.length) continue;
    p[j] += pts[i + 2] * (1 - f);
    p[j + 1] += pts[i + 2] * f;
  }
  let v = 0;
  for (let i = 1; i < p.length; i++) v += (p[i] - p[i - 1]) ** 2;
  return v;
}

const inkPoints = (t) => {
  const out = [];
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) { const v = t.d[y * t.w + x]; if (v > 40) out.push(x - t.w / 2, y - t.h / 2, v); }
  return Float32Array.from(out);
};

export function estimateSkew(g, max = 45) {
  const fine = inkThumb(g, 800);
  let m = 0;
  for (const v of fine.d) m += v;
  if (m / fine.d.length < 0.003 * 255) return 0;
  const coarse = inkThumb(g, 150), cp = inkPoints(coarse), fp = inkPoints(fine);
  const grid = [];
  for (let a = -max; a <= max; a += 2) grid.push([a, sharpness(cp, coarse.h, a)]);
  grid.sort((a, b) => b[1] - a[1]);
  const near = new Map();
  for (const a0 of new Set([0, grid[0][0], grid[1][0]]))
    for (let a = a0 - 2; a <= a0 + 2.001; a += 0.5) if (!near.has(a)) near.set(a, sharpness(fp, fine.h, a));
  let best = [...near].sort((a, b) => b[1] - a[1])[0][0], bv = -1, out = 0;
  // No limite da busca não há pico de verdade, e um ângulo grande precisa de ganho claro sobre a página reta.
  const gain = near.get(best) / near.get(0);
  if (Math.abs(best) > max - 0.6 || (Math.abs(best) > 2.5 && gain < 1.25)) return 0;
  for (let k = -5; k <= 5; k++) { const a = best + k / 10, v = sharpness(fp, fine.h, a); if (v > bv) { bv = v; out = a; } }
  return Math.round(out * 10) / 10;
}

function orientInput(g) {
  const side = 768, s = side / Math.max(g.h, g.w);
  const t = resize(g, Math.max(1, round(g.w * s)), Math.max(1, round(g.h * s)));
  const x = new Float32Array(side * side);
  for (let y = 0; y < t.h; y++) for (let i = 0; i < t.w; i++) x[y * side + i] = 1 - t.d[y * t.w + i] / 255;
  return x;
}

/* ---------- detector ---------- */

function decodeDet(out, h, w) {
  const n = h * w, prob = new Float32Array(n), mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) { prob[i] = 1 / (1 + Math.exp(-out[i])); mask[i] = prob[i] > 0.5 ? 1 : 0; }
  const { lab, stats } = components(mask, w, h);
  const acc = stats.map(() => [0, 0, 0]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!lab[i]) continue;
    const a = acc[lab[i]], cy = (y + 0.5) * 2;
    a[0] += cy - out[n + i]; a[1] += cy + out[2 * n + i]; a[2] += prob[i];
  }
  const boxes = [];
  for (let k = 1; k < stats.length; k++) {
    const s = stats[k];
    if (s.area < 2) continue;
    const y0 = acc[k][0] / s.area, y1 = acc[k][1] / s.area, ex = 0.15 * Math.max(1, y1 - y0);
    boxes.push([s.x0 * 2 - ex, y0, s.x1 * 2 + ex, y1, acc[k][2] / s.area]);
  }
  return boxes;
}

/* ---------- recortes de linha ---------- */

function isDark(g, b) {
  const x0 = Math.max(0, b[0] | 0), y0 = Math.max(0, b[1] | 0), x1 = Math.min(g.w, (b[2] | 0) + 1), y1 = Math.min(g.h, (b[3] | 0) + 1);
  const hist = new Uint32Array(256);
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { hist[g.d[y * g.w + x]]++; n++; }
  if (!n) return false;
  const pct = (q) => { let c = 0; const t = q * (n - 1); for (let i = 0; i < 256; i++) { c += hist[i]; if (c > t) return i; } return 255; };
  const lo = pct(0.02), med = pct(0.5), hi = pct(0.98);
  return hi - med > 2 * (med - lo) + 8;
}

export function cropLine(g, box, height, window = 1, dark = isDark(g, box)) {
  const padY = (window * (1 + 2 * PAD_Y) - 1) / 2, H = height * window;
  const h = Math.max(1, box[3] - box[1]);
  const ix0 = Math.floor(box[0] - PAD_X * h), iy0 = Math.floor(box[1] - padY * h);
  const cw = Math.max(1, Math.ceil(box[2] + PAD_X * h) - ix0), ch = Math.max(1, Math.ceil(box[3] + padY * h) - iy0);
  const c = gray(cw, ch, dark ? 0 : 255);
  const x0 = Math.max(0, ix0), x1 = Math.min(g.w, ix0 + cw);
  if (x1 > x0) for (let y = Math.max(0, iy0); y < Math.min(g.h, iy0 + ch); y++)
    c.d.set(g.d.subarray(y * g.w + x0, y * g.w + x1), (y - iy0) * cw + x0 - ix0);
  const w = Math.max(8, Math.min(4096, round((cw * H) / ch)));
  const r = resize(c, w, H, ch > H), a = new Float32Array(w * H);
  for (let i = 0; i < a.length; i++) a[i] = dark ? r.d[i] / 255 : 1 - r.d[i] / 255;
  return { a, w, h: H };
}

export function padBatch(items) {
  const H = items[0].h, W = Math.ceil(Math.max(32, ...items.map((i) => i.w)) / 8) * 8;
  const a = new Float32Array(items.length * H * W);
  items.forEach((it, k) => { for (let y = 0; y < H; y++) a.set(it.a.subarray(y * it.w, (y + 1) * it.w), (k * H + y) * W); });
  return { a, W, H, widths: big(items.map((i) => i.w)) };
}

export function widthBatches(ws, maxBatch = 32, ratio = 1.3, maxArea = 32 * 640) {
  const out = [];
  for (const i of argsort(ws)) {
    const b = out[out.length - 1], w = Math.max(ws[i], 64);
    if (b && b.length < maxBatch && w <= ratio * Math.max(ws[b[0]], 64) && (b.length + 1) * w <= maxArea) b.push(i);
    else out.push([i]);
  }
  return out;
}

/* ---------- ordem de leitura ---------- */

function orderTopDown(b) {
  if (!b.length) return [];
  const h = Math.max(median(b.map((r) => r[3] - r[1])) * 0.5, 1e-3);
  const key = b.map((r) => round((r[1] + r[3]) / 2 / h));
  return b.map((_, i) => i).sort((i, j) => key[i] - key[j] || b[i][0] - b[j][0]);
}

export function orderXY(boxes) {
  const cut = (ids, lo, hi) => {
    const o = ids.slice().sort((a, b) => boxes[a][lo] - boxes[b][lo]);
    let end = boxes[o[0]][hi], gap = 0, k = -1;
    for (let i = 1; i < o.length; i++) {
      const g = boxes[o[i]][lo] - end;
      if (g > gap) { gap = g; k = i; }
      end = Math.max(end, boxes[o[i]][hi]);
    }
    return { gap, k, o };
  };
  const rec = (ids) => {
    if (ids.length <= 1) return ids;
    const y = cut(ids, 1, 3), x = cut(ids, 0, 2);
    if (y.k < 0 && x.k < 0) return orderTopDown(ids.map((i) => boxes[i])).map((i) => ids[i]);
    const c = y.gap >= x.gap ? y : x;
    return [...rec(c.o.slice(0, c.k)), ...rec(c.o.slice(c.k))];
  };
  return rec(boxes.map((_, i) => i));
}

// Agrupamento por ligação média enquanto o logit médio for positivo.
export function cluster(L, n) {
  const S = Float64Array.from(L);
  for (let i = 0; i < n; i++) S[i * n + i] = 0;
  const size = new Float64Array(n).fill(1), alive = new Uint8Array(n).fill(1), mem = Array.from({ length: n }, (_, i) => [i]);
  const best = new Int32Array(n), bv = new Float64Array(n);
  const M = (i, j) => S[i * n + j] / (size[i] * size[j]);
  const scan = (i) => { let v = -Infinity, b = 0; for (let j = 0; j < n; j++) if (j !== i && alive[j]) { const m = M(i, j); if (m > v) { v = m; b = j; } } best[i] = b; bv[i] = v; };
  for (let i = 0; i < n; i++) scan(i);
  for (let it = 0; it < n - 1; it++) {
    let a = -1, v = 0;
    for (let i = 0; i < n; i++) if (alive[i] && bv[i] > v) { v = bv[i]; a = i; }
    if (a < 0) break;
    let b = best[a];
    if (a > b) [a, b] = [b, a];
    for (let j = 0; j < n; j++) S[a * n + j] += S[b * n + j];
    for (let j = 0; j < n; j++) S[j * n + a] += S[j * n + b];
    S[a * n + a] = 0;
    size[a] += size[b]; alive[b] = 0; bv[b] = -Infinity;
    mem[a].push(...mem[b]);
    scan(a);
    for (let j = 0; j < n; j++) {
      if (!alive[j] || j === a) continue;
      if (best[j] === a || best[j] === b) scan(j);
      else { const m = M(j, a); if (m > bv[j]) { bv[j] = m; best[j] = a; } }
    }
  }
  return mem.filter((_, i) => alive[i]).map((m) => m.sort((x, y) => x - y));
}

function decodeOrder(a, n) {
  if (n <= 1) return n ? [0] : [];
  const lp = new Float64Array(n * n), score = new Float64Array(n);
  for (let i = 0; i < n * n; i++) { const x = -a[i]; lp[i] = -(Math.max(0, x) + Math.log1p(Math.exp(-Math.abs(x)))); }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) score[i] += lp[j * n + i] - lp[i * n + j];
  let ord = argsort(score);
  for (let s = 0; s < 4; s++) {
    let moved = false;
    for (const x of ord.slice()) {
      const rest = ord.filter((v) => v !== x), cur = ord.indexOf(x), gains = new Float64Array(n);
      let t = 0;
      for (let k = 0; k < n - 1; k++) { t += lp[rest[k] * n + x]; gains[k + 1] += t; }
      t = 0;
      for (let k = n - 2; k >= 0; k--) { t += lp[x * n + rest[k]]; gains[k] += t; }
      let k = 0;
      for (let i = 1; i < n; i++) if (gains[i] > gains[k]) k = i;
      if (gains[k] > gains[cur] + 1e-6) { rest.splice(k, 0, x); ord = rest; moved = true; }
    }
    if (!moved) break;
  }
  return ord;
}

const sumClass = (cls, ids) => {
  const s = new Float64Array(10);
  for (const i of ids) for (let c = 0; c < 10; c++) s[c] += cls[i * 10 + c];
  return s.indexOf(Math.max(...s));
};

function blocksOrder(a, same, boxes, cls) {
  const n = boxes.length;
  if (n <= 1) return boxes.map((_, i) => i);
  const blocks = cluster(same, n);
  const inner = blocks.map((b) => (GRID.has(sumClass(cls, b)) ? orderTopDown : orderXY)(b.map((i) => boxes[i])).map((k) => b[k]));
  const m = blocks.length, ab = new Float64Array(m * m);
  for (let p = 0; p < m; p++) for (let q = p + 1; q < m; q++) {
    let s = 0;
    for (const i of blocks[p]) for (const j of blocks[q]) s += a[i * n + j];
    s /= blocks[p].length * blocks[q].length;
    ab[p * m + q] = s; ab[q * m + p] = -s;
  }
  return decodeOrder(ab, m).flatMap((k) => inner[k]);
}

function lineFeatures(boxes, W, H, texts) {
  const n = boxes.length, f = new Float32Array(n * 16);
  const med = median(boxes.map((b) => Math.max(b[3] - b[1], 1e-3)));
  boxes.forEach((b, i) => {
    const w = Math.max(b[2] - b[0], 1e-3), h = Math.max(b[3] - b[1], 1e-3), t = texts[i].trim(), c = [...t];
    f.set([b[0] / W, b[1] / H, b[2] / W, b[3] / H, (b[0] + b[2]) / (2 * W), (b[1] + b[3]) / (2 * H), w / W, Math.log(h / med), Math.log(w / h) / 4, (med / H) * 20], i * 16);
    if (!c.length) return;
    const head = c.slice(0, 3).join('').replace(/[.)]+$/, '');
    f.set([
      Math.log1p(c.length) / 5, c.filter(isDigit).length / c.length,
      +('•-–▪◦*·→'.includes(c[0]) || (/^\p{Nd}+$/u.test(head) && c.length > 3)),
      +t.endsWith('-'), +'.!?:;'.includes(c[c.length - 1]), +isUpper(c[0]),
    ], i * 16 + 10);
  });
  return f;
}

function thumbs(g, boxes, th = 12, tw = 48) {
  const out = new Float32Array(boxes.length * th * tw);
  boxes.forEach((b, i) => {
    const h = Math.max(2, b[3] - b[1]);
    const a = Math.trunc(Math.max(0, b[1] - 0.25 * h)), z = Math.trunc(Math.min(g.h, b[3] + 0.25 * h));
    const c = Math.trunc(Math.max(0, b[0])), d = Math.trunc(Math.min(g.w, b[2]));
    if (z - a < 2 || d - c < 1) return;
    const w = Math.max(1, Math.min(tw, round(((d - c) * th) / (z - a))));
    const r = resize(crop(g, c, a, d, z), w, th, false);
    for (let y = 0; y < th; y++) for (let x = 0; x < w; x++) out[(i * th + y) * tw + x] = (255 - r.d[y * w + x]) / 255;
  });
  return out;
}

/* ---------- linhas ---------- */

const joinToks = (t) => t.map((k) => k.c).join('');

function gutterCuts(lines) {
  return lines.map((ln, i) => {
    const h = Math.max(1, ln.box[3] - ln.box[1]), xs = ln.toks.filter((t) => t.c !== ' ').map((t) => t.x), out = [];
    for (let k = 1; k < xs.length; k++) {
      const a = xs[k - 1], c = xs[k];
      if (c - a <= GUTTER_GAP * h) continue;
      const gl = a + 0.35 * h, gr = c - 0.35 * h;
      let n = 0;
      lines.forEach((o, j) => { if (j !== i && (Math.abs(o.box[2] - gl) < 0.5 * h || Math.abs(o.box[0] - gr) < 0.5 * h)) n++; });
      if (n >= GUTTER_EDGES) out.push((a + c) / 2);
    }
    return out;
  });
}

export function splitLine(ln, gap, at = []) {
  const h = Math.max(1, ln.box[3] - ln.box[1]), segs = [[]];
  let prev = null;
  for (const t of ln.toks) {
    if (t.c !== ' ') {
      if (prev !== null && (t.x - prev > gap * h || at.some((c) => prev < c && c < t.x))) segs.push([]);
      prev = t.x;
    }
    segs[segs.length - 1].push(t);
  }
  if (segs.length === 1) return [ln];
  const out = [];
  for (const s of segs) {
    const text = joinToks(s).trim(), xs = s.filter((t) => t.c !== ' ').map((t) => t.x);
    if (text && xs.length) out.push({ ...ln, text, toks: s, box: [Math.max(ln.box[0], Math.min(...xs) - 0.35 * h), ln.box[1], Math.min(ln.box[2], Math.max(...xs) + 0.35 * h), ln.box[3]] });
  }
  return out;
}

const LEADER = /^[.·…‥_\-–—=]+$/, BULLET = /^[•◦▪▫●○■□‣⁃∙*]$/;
const ENUM = /^((\d{1,3}|[A-Za-z])[.)]|\((\d{1,3}|[A-Za-z]|[ivxlcIVXLC]{1,5})\))$/;

function tidy(lines) {
  const keep = lines.map(({ text, box }) => {
    const c = text.replace(/ /g, '');
    return !(c && LEADER.test(c) && (c.length >= 3 || box[2] - box[0] >= 3 * (box[3] - box[1]) || !/[-–—]/.test(c)));
  });
  lines.forEach((ln, i) => {
    const t = ln.text.trim();
    if (!keep[i] || !(BULLET.test(t) || ENUM.test(t))) return;
    const hi = ln.box[3] - ln.box[1];
    let best = -1, bg = Infinity;
    lines.forEach((o, j) => {
      if (j === i || !keep[j] || !o.text.trim()) return;
      const hj = o.box[3] - o.box[1], ov = Math.min(ln.box[3], o.box[3]) - Math.max(ln.box[1], o.box[1]);
      const g = o.box[0] - ln.box[2];
      if (ov >= 0.5 * Math.min(hi, hj) && g >= -0.3 * hi && g <= 2.5 * Math.max(hi, hj) && g < bg) { best = j; bg = g; }
    });
    if (best < 0) return;
    const o = lines[best];
    lines[best] = {
      ...o, text: `${t} ${o.text.trim()}`,
      toks: [...ln.toks, { c: ' ', x: (ln.box[2] + o.box[0]) / 2, p: 1 }, ...o.toks],
      box: [Math.min(ln.box[0], o.box[0]), Math.min(ln.box[1], o.box[1]), Math.max(ln.box[2], o.box[2]), Math.max(ln.box[3], o.box[3])],
    };
    keep[i] = false;
  });
  return lines.filter((_, i) => keep[i]);
}

export function wordsOf(ln) {
  const h = Math.max(1, ln.box[3] - ln.box[1]), out = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    const xs = cur.map((t) => t.x), ps = cur.map((t) => t.p);
    out.push({
      text: joinToks(cur), conf: Math.min(...ps),
      box: [Math.max(ln.box[0], Math.min(...xs) - 0.35 * h), ln.box[1], Math.min(ln.box[2], Math.max(...xs) + 0.35 * h), ln.box[3]],
    });
    cur = [];
  };
  for (const t of ln.toks) t.c === ' ' ? flush() : cur.push(t);
  flush();
  return out;
}

/* ---------- motor ---------- */

export class Indra {
  // S: sessões { det, rec, order, orient }; extras opcionais: math (MathReader) e table (TableReader).
  constructor(ort, S, vocab, extras = {}) {
    Object.assign(this, { ort, S, vocab, ...extras });
  }

  tensor(a, dims, type = 'float32') { return new this.ort.Tensor(type, a, dims); }

  async detectAt(g, side) {
    const s = side / Math.max(g.h, g.w), nh = Math.max(1, round(g.h * s)), nw = Math.max(1, round(g.w * s));
    const t = resize(g, nw, nh, s < 1), ph = Math.ceil(nh / 32) * 32, pw = Math.ceil(nw / 32) * 32;
    const x = new Float32Array(ph * pw);
    for (let y = 0; y < nh; y++) for (let i = 0; i < nw; i++) x[y * pw + i] = 1 - t.d[y * nw + i] / 255;
    const { out } = await this.S.det.run({ x: this.tensor(x, [1, 1, ph, pw]) });
    return [decodeDet(out.data, out.dims[2], out.dims[3]), s];
  }

  async detect(g) {
    let [b, s] = await this.detectAt(g, 1024);
    const m = median(b.map((r) => r[3] - r[1]));
    if (b.length >= 8 && m < 9) {
      const side = Math.floor(Math.min(2048, (1024 * 12) / Math.max(m, 1)) / 32) * 32;
      if (side > 1024) [b, s] = await this.detectAt(g, side);
    }
    return b.map((r) => [Math.max(0, r[0] / s), Math.max(0, r[1] / s), Math.min(g.w, r[2] / s), Math.min(g.h, r[3] / s), r[4]]);
  }

  async recognize(g, boxes, onProgress) {
    const out = new Array(boxes.length);
    // Largura prevista de cada recorte, para agrupar sem manter todos na memória.
    const ws = boxes.map((b) => { const h = Math.max(1, b[3] - b[1]); return Math.max(8, Math.min(4096, ((b[2] - b[0] + 0.6 * h) * 32) / (1.4 * h))); });
    let done = 0;
    for (const idx of widthBatches(ws)) {
      const items = idx.map((j) => cropLine(g, boxes[j], 32, 3)), { a, W, H, widths } = padBatch(items);
      const r = await this.S.rec.run({ x: this.tensor(a, [idx.length, 1, H, W]), widths: this.tensor(widths, [idx.length], 'int64') });
      const T = r.ids.dims[1], V = r.logits.dims[2], ids = r.ids.data, L = r.logits.data, stride = W / Math.max(T, 1);
      idx.forEach((j, k) => {
        const n = Number(r.lengths.data[k]), toks = [];
        const b = boxes[j], h = Math.max(1, b[3] - b[1]), ix0 = Math.floor(b[0] - PAD_X * h);
        const f = (Math.ceil(b[2] + PAD_X * h) - ix0) / items[k].w;
        let prev = -1, sum = 0;
        for (let t = 0; t < n; t++) {
          const id = Number(ids[k * T + t]);
          if (id !== 0 && id !== prev) {
            const o = (k * T + t) * V;
            let m = -Infinity, e = 0;
            for (let v = 0; v < V; v++) if (L[o + v] > m) m = L[o + v];
            for (let v = 0; v < V; v++) e += Math.exp(L[o + v] - m);
            toks.push({ c: this.vocab[id - 1], x: ix0 + (t + 0.5) * stride * f, p: 1 / e });
            sum += 1 / e;
          }
          prev = id;
        }
        const conf = toks.length ? sum / toks.length : 0;
        out[j] = { box: b.slice(0, 4), conf, text: conf >= MIN_CONF ? joinToks(toks) : '', toks: conf >= MIN_CONF ? toks : [] };
      });
      done += idx.length;
      onProgress?.(done / boxes.length);
    }
    return out;
  }

  // Quartos de volta (anti-horário) do conteúdo e inclinação restante, em graus.
  async findTurn(g, turn = true, max = 20) {
    const s = Math.min(1, 1600 / Math.max(g.w, g.h));
    const small = s < 1 ? resize(g, round(g.w * s), round(g.h * s)) : g;
    let a = max ? estimateSkew(small, max) : 0, k = 0;
    if (turn && this.S.orient) {
      const x = orientInput(Math.abs(a) >= 0.3 ? rotate(small, a) : small);
      const p = (await this.S.orient.run({ x: this.tensor(x, [1, 1, 768, 768]) })).p.data;
      const top = p.indexOf(Math.max(...p));
      if (top > 0 && top < 4 && p[top] > 0.95) k = top;
      if (k === 2) {
        const conf = async (img) => {
          const b = (await this.detect(img)).sort((x, y) => y[2] - y[0] - x[2] + x[0]).slice(0, 8);
          const r = await this.recognize(img, b);
          return r.length ? r.reduce((t, l) => t + l.conf, 0) / r.length : 0;
        };
        const up = Math.abs(a) >= 0.3 ? rotate(small, a) : small;
        if ((await conf(rot90(up, 2))) <= (await conf(up))) k = 0;
      }
    }
    if (k === 1 || k === 3) a = max ? estimateSkew(rot90(small, -k), max) : 0;
    return { quarter: k, skew: Math.abs(a) >= 0.3 ? a : 0 };
  }

  async order(g, lines) {
    const n = lines.length, boxes = lines.map((l) => l.box);
    if (n < 2) return { order: boxes.map((_, i) => i), cls: null, same: null };
    const o = await this.S.order.run({
      feats: this.tensor(lineFeatures(boxes, g.w, g.h, lines.map((l) => l.plain ?? l.text)), [1, n, 16]),
      mask: this.tensor(new Uint8Array(n).fill(1), [1, n], 'bool'),
      thumbs: this.tensor(thumbs(g, boxes), [1, n, 1, 12, 48]),
      has_img: this.tensor(new Float32Array(n).fill(1), [1, n]),
    });
    return { order: blocksOrder(o.a.data, o.same.data, boxes, o.cls.data), cls: o.cls.data, same: o.same.data };
  }

  // Página já na posição correta -> linhas e blocos na ordem de leitura.
  async read(g, onProgress = () => {}) {
    onProgress('detect', 0);
    const boxes = await this.detect(g);
    let lines = await this.recognize(g, boxes, (p) => onProgress('read', p));
    if (this.math) { onProgress('math', 0); await this.math.apply(g, lines, (p) => onProgress('math', p)); }
    onProgress('layout', 0);
    const cuts = gutterCuts(lines);
    // Caixas sem leitura confiável seguem adiante: a segunda leitura decide se são texto.
    const unread = lines.filter((l) => !l.text);
    lines = tidy(lines.flatMap((l, i) => (l.text ? splitLine(l, SPLIT_GAP, cuts[i]) : [])));
    const { order, cls, same } = await this.order(g, lines), n = lines.length;
    const groups = [];
    for (const i of order) {
      const b = groups[groups.length - 1];
      if (b && same && same[b[b.length - 1] * n + i] > 0) b.push(i);
      else groups.push([i]);
    }
    const blocks = [];
    for (const ids of groups) {
      const c = cls ? sumClass(cls, ids) : 0, ls = ids.map((i) => lines[i]);
      const blk = {
        label: CLASSES[c], lines: ls,
        bbox: [Math.min(...ls.map((l) => l.box[0])), Math.min(...ls.map((l) => l.box[1])), Math.max(...ls.map((l) => l.box[2])), Math.max(...ls.map((l) => l.box[3]))],
      };
      if (ls.every((l) => l.math)) blk.label = 'Equation';
      else if (c === TABLE && ls.length > 1 && this.table) blk.table = await this.table.read(g, ls);
      if (c === TABLE || c === 8) blk.lines = ls.flatMap((l) => (l.math ? [l] : splitLine(l, CELL_GAP)));
      blocks.push(blk);
    }
    return { blocks, unread };
  }
}
