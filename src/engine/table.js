// Estrutura de tabelas do Indra OCR (Apache-2.0, (c) Datalab), portada para JavaScript.
import { resize, crop, median } from './img.js';
import { cluster, wordsOf, big } from './indra.js';

const VOCAB = 4096;
const share = (t, re) => [...t].filter((c) => re.test(c)).length / Math.max(1, [...t].length);
const lim = (v, a, b) => Math.max(a, Math.min(b, v));
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (s) => { let c = ~0; for (const b of new TextEncoder().encode(s)) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };

function wordFeatures(ws, g, bb) {
  const n = ws.length, f = new Float32Array(n * 41), hs = ws.map((w) => Math.max(1, w.box[3] - w.box[1])), hm = median(ws.map((w) => w.box[3] - w.box[1]));
  const tw = Math.max(bb[2] - bb[0], 1), th = Math.max(bb[3] - bb[1], 1), m = Math.max(...hs);
  const ox = Math.max(Math.trunc(bb[0] - m), 0), oy = Math.max(Math.trunc(bb[1] - m), 0), ex = Math.min(Math.ceil(bb[2] + m), g.w), ey = Math.min(Math.ceil(bb[3] + m), g.h);
  const rw = ex - ox, rh = ey - oy, ink = new Uint8Array(rw * rh), ii = new Int32Array((rw + 1) * (rh + 1));
  for (let y = 0; y < rh; y++) for (let x = 0, s = 0; x < rw; x++) {
    s += ink[y * rw + x] = g.d[(y + oy) * g.w + x + ox] < 128 ? 1 : 0;
    ii[(y + 1) * (rw + 1) + x + 1] = ii[y * (rw + 1) + x + 1] + s;
  }
  const strip = (a0, b0, a1, b1) => {
    const c0 = lim(Math.floor(a0 - ox), 0, rw), r0 = lim(Math.floor(b0 - oy), 0, rh), c1 = lim(Math.ceil(a1 - ox), 0, rw), r1 = lim(Math.ceil(b1 - oy), 0, rh);
    const A = (c1 - c0) * (r1 - r0), I = (r, c) => ii[r * (rw + 1) + c];
    return A > 0 ? (I(r1, c1) - I(r0, c1) - I(r1, c0) + I(r0, c0)) / A : 0;
  };
  const rule = (x0, x1, y0, y1) => {
    const r0 = Math.max(Math.trunc(y0) - oy, 0), r1 = Math.min(Math.ceil(y1) - oy, rh), c0 = Math.max(Math.trunc(x0) - ox, 0), c1 = Math.min(Math.ceil(x1) - ox, rw);
    if (r1 <= r0 || c1 - c0 < 2) return null;
    let bj = 0, bc = -1;
    for (let r = r0; r < r1; r++) { let s = 0; for (let c = c0; c < c1; c++) s += ink[r * rw + c]; if (s > bc) { bc = s; bj = r; } }
    if (bc / (c1 - c0) < 0.7) return null;
    const on = (c) => { for (let r = Math.max(bj - 1, 0); r < Math.min(bj + 2, rh); r++) if (ink[r * rw + c]) return true; return false; };
    let a = (c0 + c1) >> 1, b = a;
    if (!on(a)) return null;
    while (a > 0 && on(a - 1)) a--;
    while (b < rw && on(b)) b++;
    return [a + ox, b + ox];
  };
  ws.forEach((w, i) => {
    const [x0, y0, x1, y1] = w.box, h = hs[i], t = w.text, p = ws[i - 1], q = ws[i + 1], o = i * 41;
    f.set([(x0 - bb[0]) / tw, (y0 - bb[1]) / th, (x1 - bb[0]) / tw, (y1 - bb[1]) / th, (x0 - bb[0]) / hm / 50, (y0 - bb[1]) / hm / 50, (x1 - x0) / hm / 20, h / hm,
      Math.log1p([...t].length) / 4, share(t, /\p{Nd}/u), share(t, /\p{L}/u), share(t, /\p{Lu}/u), share(t, /\p{P}/u), share(t, /\p{S}/u),
      +/^\p{Nd}/u.test(t), +t.endsWith(':'), w.pos / Math.max(w.n - 1, 1), +(w.pos === 0), +(w.pos === w.n - 1),
      w.pos > 0 ? Math.min((x0 - p.box[2]) / h, 10) / 10 : 1, w.pos < w.n - 1 ? Math.min((q.box[0] - x1) / h, 10) / 10 : 1,
      strip(x0, y0 - 0.45 * h, x1, y0 - 0.1 * h), strip(x0, y1 + 0.1 * h, x1, y1 + 0.45 * h), strip(x0 - 0.5 * h, y0, x0 - 0.1 * h, y1), strip(x1 + 0.1 * h, y0, x1 + 0.5 * h, y1)], o);
    f[o + 32] = 1;
    [[y1 + 0.05 * h, y1 + 0.8 * h], [y0 - 0.8 * h, y0 - 0.05 * h]].forEach(([lo, hi], k) => {
      const r = rule(x0, x1, lo, hi);
      if (r) f.set([1, Math.min((x0 - r[0]) / tw, 1), Math.min((r[1] - x1) / tw, 1)], o + 26 + 3 * k);
    });
  });
  return f;
}

function band(P, w, h, off, T, a, b, lo, hi) {
  // Maior média de P em 8 linhas entre a e b, nas colunas [lo, hi). T: mapa transposto.
  const [H, W] = T ? [w, h] : [h, w], at = (r, c) => P[off + (T ? c * w + r : r * w + c)];
  const c0 = lim(Math.floor(lo), 0, W), c1 = Math.max(lim(Math.ceil(hi), 0, W), Math.min(c0 + 1, W));
  let best = 0;
  if (c1 > c0) for (let k = 0; k < 8; k++) {
    const r = Math.floor(a + ((b - a) * (k + 0.5)) / 8);
    if (r < 0 || r >= H) continue;
    let s = 0;
    for (let c = c0; c < c1; c++) s += at(r, c);
    best = Math.max(best, s / (c1 - c0));
  }
  return best;
}

const NUM = /^[([]?[-+−–]?[$€£¥]?[([]?\d[\d,.\s]*[%)\]]*\*{0,3}$/, DASH = new Set(['-', '–', '—', '−', 'n/a', 'na', 'nd', 'n.a.', 'nr', '…', '...', '·']);
function textFeatures(ws) {
  const f = new Float32Array(ws.length * 13);
  ws.forEach((w, i) => {
    const s = w.text.normalize('NFKC').trim(), n = [...s].length;
    if (!n) return;
    const L = [...s].filter((c) => /\p{L}/u.test(c)), up = (c) => /\p{Lu}/u.test(c), d = share(s, /\p{Nd}/u);
    f.set([+(d > 0), d, L.length / n, +NUM.test(s), +(L.length > 0 && up(L[0])), +(L.length >= 2 && L.every(up)), Math.log1p(n) / 3, +s.endsWith(':'), +s.includes('%'),
      +/[$€£¥]/.test(s), +/[()[\]]/.test(s), +DASH.has(s.toLowerCase()), +(/^(\*{1,3}|[†‡§¶#])$/.test(s) || (n === 1 && /\p{Ll}/u.test(s)))], i * 13);
  });
  return f;
}

export class TableReader {
  constructor(ort, S) { Object.assign(this, { ort, S }); }

  async splitFeatures(g, ws, bb, f) {
    const lh = median(ws.map((w) => w.box[3] - w.box[1])), m = 1.5 * lh;
    const x0 = Math.max(Math.trunc(bb[0] - m), 0), y0 = Math.max(Math.trunc(bb[1] - m), 0), x1 = Math.min(Math.ceil(bb[2] + m), g.w), y1 = Math.min(Math.ceil(bb[3] + m), g.h);
    let s = 12 / Math.max(lh, 1);
    if (Math.max(x1 - x0, y1 - y0) * s > 1024) s = 1024 / Math.max(x1 - x0, y1 - y0);
    const nh = Math.max(1, Math.round((y1 - y0) * s)), nw = Math.max(1, Math.round((x1 - x0) * s));
    if (Math.min(nh, nw) < 16) return;
    const t = resize(crop(g, x0, y0, x1, y1), nw, nh, s < 1), ph = Math.ceil(nh / 32) * 32, pw = Math.ceil(nw / 32) * 32, x = new Float32Array(ph * pw);
    for (let y = 0; y < nh; y++) for (let i = 0; i < nw; i++) x[y * pw + i] = 1 - t.d[y * nw + i] / 255;
    const { logits } = await this.S.split.run({ x: new this.ort.Tensor('float32', x, [1, 1, ph, pw]) });
    const [, , H, W] = logits.dims, P = logits.data.map((v) => 1 / (1 + Math.exp(-v))), k = s / 2, R = 0, C = H * W, D = 2 * H * W;
    // Fora da página útil o mapa não conta.
    const vh = Math.ceil(nh / 2), vw = Math.ceil(nw / 2);
    for (let c = 0; c < 3; c++) for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) if (y >= vh || i >= vw) P[c * H * W + y * W + i] = 0;
    ws.forEach((w, i) => {
      const a0 = (w.box[0] - x0) * k, a1 = (w.box[2] - x0) * k, b0 = (w.box[1] - y0) * k, b1 = (w.box[3] - y0) * k, h = Math.max(b1 - b0, 1);
      const r = (o, a, b, l, u) => band(P, W, H, o, false, a, b, l, u), c = (a, b) => band(P, W, H, C, true, a, b, b0, b1);
      f.set([r(R, b1 - 0.1 * h, b1 + 0.8 * h, a0, a1), r(R, b0 - 0.8 * h, b0 + 0.1 * h, a0, a1), c(a0 - 2 * h, a0 + 0.1 * h), c(a1 - 0.1 * h, a1 + 2 * h),
        r(R, b0 + 0.3 * h, b1 - 0.3 * h, a0, a1), c(a0 + 0.2 * h, a1 - 0.2 * h), r(D, b0, b1, a0, a1), 1], i * 41 + 33);
    });
  }

  // Devolve { rows, cols, head, cells: [{ r, c, rs, cs, text }], outside } ou null.
  async read(g, lines) {
    const ws = [];
    lines.forEach((ln) => { const w = wordsOf(ln); w.forEach((k, i) => ws.push({ ...k, pos: i, n: w.length })); });
    const n = ws.length;
    if (n < 2) return null;
    const mm = (k, f) => f(...ws.map((w) => w.box[k])), bb = [mm(0, Math.min), mm(1, Math.min), mm(2, Math.max), mm(3, Math.max)];
    const feat = wordFeatures(ws, g, bb);
    await this.splitFeatures(g, ws, bb, feat);
    const hm = Math.max(median(ws.map((w) => w.box[3] - w.box[1])), 1);
    const F = (a, d) => new this.ort.Tensor('float32', a, d);
    const inp = { feat: F(feat, [1, n, 41]), box: F(Float32Array.from(ws.flatMap((w) => w.box.map((v, k) => (v - bb[k % 2]) / hm))), [1, n, 4]) };
    const ids = ws.map(({ text }) => {
      const s = text.normalize('NFKC').toLowerCase().replace(/\p{Nd}/gu, '0');
      return [...s].some((c) => /\p{L}/u.test(c) && !/\p{Script=Latin}/u.test(c)) ? 0 : (crc32(s) % (VOCAB - 1)) + 1;
    });
    const { pair, tag } = await this.S.rel.run({ ...inp, wid: new this.ort.Tensor('int64', big(ids), [1, n]) });
    const { tag_out } = await this.S.refine.run({ pair, tag, ...inp, tfeat: F(textFeatures(ws), [1, n, 13]) });
    return structure(pair.data, tag_out.data, ws, n);
  }
}

function structure(P, tags, ws, n) {
  const keep = ws.map((_, i) => i).filter((i) => tags[i * 2 + 1] <= 0), k = keep.length;
  if (k < 2) return null;
  const sub = new Float64Array(k * k);
  keep.forEach((a, i) => keep.forEach((b, j) => { sub[i * k + j] = P[a * n + b]; }));
  const cells = cluster(sub, k).map((c) => c.map((i) => keep[i])), m = cells.length;
  const box = cells.map((c) => [0, 1, 2, 3].map((d) => Math[d < 2 ? 'min' : 'max'](...c.map((i) => ws[i].box[d]))));
  const mean = (ch) => {
    const o = new Float64Array(m * m);
    for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) if (a !== b) {
      let s = 0;
      for (const i of cells[a]) for (const j of cells[b]) s += P[(ch * n + i) * n + j];
      o[a * m + b] = s / (cells[a].length * cells[b].length);
    }
    return o;
  };
  const axis = (ch, lo, hi) => {
    const L = mean(ch), mid = (gr) => median(gr.map((c) => (box[c][lo] + box[c][hi]) / 2));
    const gs = cluster(L, m).sort((a, b) => mid(a) - mid(b)), own = new Int32Array(m);
    gs.forEach((gr, i) => gr.forEach((c) => { own[c] = i; }));
    const span = (c) => {
      const pos = (i) => i === own[c] || gs[i].reduce((s, d) => s + L[c * m + d], 0) > 0;
      let a = own[c], b = a;
      while (a > 0 && pos(a - 1)) a--;
      while (b + 1 < gs.length && pos(b + 1)) b++;
      return [a, b];
    };
    return { gs, span, own };
  };
  const R = axis(1, 1, 3), C = axis(2, 0, 2), nr = R.gs.length, nc = C.gs.length;
  if (nr < 2 && nc < 2) return null;
  const head = new Float64Array(nr);
  const out = cells.map((c, i) => {
    const [r0, r1] = R.span(i), [c0, c1] = C.span(i);
    head[r0] = Math.max(head[r0], c.reduce((s, w) => s + tags[w * 2], 0) / c.length);
    return { r0, r1, c0, c1, ws: c };
  });
  let nh = 0;
  while (nh < nr - 1 && head[nh] > 0) nh++;
  for (let r = nh; r < nr; r++) {
    const on = out.filter((o) => o.r0 <= r && r <= o.r1);
    if (on.length === 1 && nc >= 3 && on[0].r0 === on[0].r1 && on[0].c0 > 0 && on[0].ws.some((i) => /\p{L}/u.test(ws[i].text))) { on[0].c0 = 0; on[0].c1 = nc - 1; }
  }
  const occ = new Int32Array(nr * nc).fill(-1), done = [];
  for (const o of out) {
    let hit = false;
    for (let r = o.r0; r <= o.r1; r++) for (let c = o.c0; c <= o.c1; c++) if (occ[r * nc + c] >= 0) hit = true;
    if (hit) {
      o.r1 = o.r0; o.c1 = o.c0;
      const q = occ[o.r0 * nc + o.c0];
      if (q >= 0) { done[q].ws.push(...o.ws); continue; }
    }
    for (let r = o.r0; r <= o.r1; r++) for (let c = o.c0; c <= o.c1; c++) occ[r * nc + c] = done.length;
    done.push(o);
  }
  const text = (l) => l.sort((a, b) => a - b).map((i) => ws[i].text).join(' ').replace(/(\s+[.·…]+)+$/, '');
  return {
    rows: nr, cols: nc, head: nh,
    xs: Array.from({ length: nc }, (_, c) => Math.min(...done.filter((o) => o.c0 === c).flatMap((o) => o.ws.map((i) => ws[i].box[0])))),
    ys: Array.from({ length: nr }, (_, r) => Math.min(...done.filter((o) => o.r0 === r).flatMap((o) => o.ws.map((i) => ws[i].box[1])))),
    cells: done.map((o) => ({ r: o.r0, c: o.c0, rs: o.r1 - o.r0 + 1, cs: o.c1 - o.c0 + 1, text: text(o.ws) })),
    outside: text(ws.map((_, i) => i).filter((i) => tags[i * 2 + 1] > 0)),
  };
}
