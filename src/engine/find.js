// Acha a capa ou a folha na foto. Várias hipóteses de borda são comparadas: vence o quadrilátero cujos quatro
// lados separam cores diferentes ao longo de todo o comprimento (texto e desenhos internos não fazem isso).
import { median } from './img.js';

export const P = { same: 14, whole: 0.48, bad: 0.35, reach: 0.045, weak: 0.2, even: 1, fl: 0.18, far: 4, base: 0.2, big: 0.35, cover: 0.6, frame: 0.48 };
const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Reduz por média de área e troca RGB por luz e dois eixos de cor.
export function shrinkLab(px, w, h, side) {
  const s = Math.min(1, side / Math.max(w, h)), W = Math.max(8, Math.round(w * s)), H = Math.max(8, Math.round(h * s)), out = new Float32Array(W * H * 3);
  const fx = w / W, fy = h / H;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx)), y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy)), st = Math.max(1, Math.floor((x1 - x0) / 4));
    for (let j = y0; j < y1; j += st) for (let i = x0; i < x1; i += st) { const p = (j * w + i) * 4; r += px[p]; g += px[p + 1]; b += px[p + 2]; n++; }
    r /= n; g /= n; b /= n;
    const o = (y * W + x) * 3, l = 0.3 * r + 0.59 * g + 0.11 * b, q = 118 / (l + 40); // cor relativa à luz: sombra não vira cor
    out[o] = 32 * Math.log2(l + 24); out[o + 1] = clamp((r - g) * 0.9 * q, -90, 90); out[o + 2] = clamp(((r + g) / 2 - b) * 0.8 * q, -90, 90);
  }
  return { d: out, w: W, h: H };
}

function blur(im) {
  const { w, h, d } = im, t = new Float32Array(d.length), o = new Float32Array(d.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) t[(y * w + x) * 3 + c] = (d[(y * w + Math.max(0, x - 1)) * 3 + c] + 2 * d[(y * w + x) * 3 + c] + d[(y * w + Math.min(w - 1, x + 1)) * 3 + c]) / 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) o[(y * w + x) * 3 + c] = (t[(Math.max(0, y - 1) * w + x) * 3 + c] + 2 * t[(y * w + x) * 3 + c] + t[(Math.min(h - 1, y + 1) * w + x) * 3 + c]) / 4;
  return { d: o, w, h };
}

function edges(im) {
  const { w, h, d } = im, n = w * h, mag = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    let bm = 0;
    for (let c = 0; c < 3; c++) {
      const v = (a, b) => d[((y + b) * w + x + a) * 3 + c];
      const X = (v(1, -1) + 2 * v(1, 0) + v(1, 1) - v(-1, -1) - 2 * v(-1, 0) - v(-1, 1)) / 4, Y = (v(-1, 1) + 2 * v(0, 1) + v(1, 1) - v(-1, -1) - 2 * v(0, -1) - v(1, -1)) / 4, m = Math.hypot(X, Y);
      if (m > bm) { bm = m; gx[i] = X; gy[i] = Y; }
    }
    mag[i] = bm;
  }
  const s = Array.from(mag.filter((_, i) => i % 7 === 0)).sort((a, b) => a - b), k = clamp(s[(s.length * 0.7) | 0] * 1.5, 1.6, 6);
  const e = mag.map((m) => (m * m) / (m * m + k * k));
  return { e, gx, gy, mag, w, h };
}

// Retas mais fortes, separadas em deitadas e em pé: x·cos + y·sen = r.
function lines(im, E, top) {
  const { w, h, e, gx, gy } = E, D = Math.ceil(Math.hypot(w, h)), T = 180, R = D + 1, acc = new Float32Array(T * 2 * R), cs = [], sn = [];
  for (let t = 0; t < T; t++) { cs.push(Math.cos((t * Math.PI) / T)); sn.push(Math.sin((t * Math.PI) / T)); }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, v = e[i];
    if (v < 0.25) continue;
    const m = E.mag[i], dx = Math.round(gx[i] / m), dy = Math.round(gy[i] / m);
    if (E.mag[i + dx + dy * w] > m || E.mag[i - dx - dy * w] > m) continue;
    const a = Math.round((Math.atan2(gy[i], gx[i]) / Math.PI) * T);
    for (let k = -5; k <= 5; k++) { const t = (a + k + 2 * T) % T, r = x * cs[t] + y * sn[t] + D, j = Math.floor(r / 1), f = r - j; if (j >= 0 && j < 2 * R - 1) { const q = v * (1 - Math.abs(k) * 0.06); acc[t * 2 * R + j] += q * (1 - f); acc[t * 2 * R + j + 1] += q * f; } }
  }
  const pick = (ok) => {
    const c = [];
    for (let t = 0; t < T; t++) if (ok(t)) for (let j = 1; j < 2 * R - 1; j++) { const p = t * 2 * R + j, v = acc[p] + 0.6 * (acc[p - 1] + acc[p + 1]); if (v > 14) c.push([v, t, j - D]); }
    c.sort((a, b) => b[0] - a[0]);
    const o = [];
    for (const [v, t, r] of c) {
      const a = [cs[t], sn[t], r], near = (b) => { // distância entre as duas retas dentro da foto
        const f = (l, s) => (Math.abs(l[1]) > Math.abs(l[0]) ? (l[2] - l[0] * s * w) / l[1] : (l[2] - l[1] * s * h) / l[0]);
        return Math.max(Math.abs(f(a, 0.15) - f(b, 0.15)), Math.abs(f(a, 0.85) - f(b, 0.85))) < 0.014 * Math.max(w, h);
      };
      if (!o.some(near)) { o.push(a); a.v = v; if (o.length >= 44) break; }
    }
    // Entre as retas mais fortes, valem mais as que separam dois tons por um trecho longo.
    for (const a of o) {
      const flat = Math.abs(a[1]) > Math.abs(a[0]), M = 64, z = Math.max(w, h), t = [[0, 0, 0], [0, 0, 0]]; let n = 0;
      for (let i = 0; i < M; i++) {
        const x = flat ? ((i + 0.5) / M) * w : (a[2] - a[1] * ((i + 0.5) / M) * h) / a[0], y = flat ? (a[2] - a[0] * x) / a[1] : ((i + 0.5) / M) * h;
        if (x < 3 || y < 3 || x > w - 4 || y > h - 4) continue;
        let e1 = 0; for (let k = -2; k <= 2; k++) e1 = Math.max(e1, e[Math.round(y + a[1] * k) * w + Math.round(x + a[0] * k)] || 0);
        const m = [-1, -1];
        for (const j of [0, 1]) for (const k of [0.012, 0.022, 0.034, 0.048]) { const X = Math.round(x + a[0] * (j ? k : -k) * z), Y = Math.round(y + a[1] * (j ? k : -k) * z); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const q = (Y * w + X) * 3; if (im.d[q] > m[j]) { m[j] = im.d[q]; t[j][0] = m[j]; t[j][1] = im.d[q + 1]; t[j][2] = im.d[q + 2]; } }
        if (m[0] >= 0 && m[1] >= 0) n += e1 * Math.min(1, Math.hypot(t[0][0] - t[1][0], t[0][1] - t[1][1], t[0][2] - t[1][2]) / 5);
      }
      a.v = n / M + 0.08 * Math.min(1, a.v / 200);
    }
    return o.sort((a, b) => b.v - a.v).slice(0, top);
  };
  return { H: pick((t) => t > 52 && t < 128), V: pick((t) => t < 38 || t > 142) };
}

const meet = (a, b) => { const d = a[0] * b[1] - a[1] * b[0]; return [(a[2] * b[1] - a[1] * b[2]) / d, (a[0] * b[2] - a[2] * b[0]) / d]; };

// Quanto um lado separa dois tons: borda presente, contraste e coerência do contraste (0..1).
function sideScore(im, E, p, q, out, frame, cover) {
  const { w, h, d } = im, len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len, nx = out * uy, ny = -out * ux, N = 36, off = Math.max(3, 0.011 * Math.max(w, h));
  let ed = 0, n = 0, con = 0, vis = 0;
  const df = [0, 0, 0], far = [0, 0, 0], tone = (x, y, g, o) => { let m = -1; for (const k of [0.022, 0.032, 0.044, 0.058, 0.072]) { const X = Math.round(x + nx * g * k * w0), Y = Math.round(y + ny * g * k * w0); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = (Y * w + X) * 3; if (d[j] > m) { m = d[j]; o[0] = d[j]; o[1] = d[j + 1]; o[2] = d[j + 2]; } } return m >= 0; }, w0 = Math.max(w, h), A = [0, 0, 0], B = [0, 0, 0];
  let fn = 0, fc = 0;
  const seq = [];
  if (frame) { // lado cortado pela foto: só vale se o papel chega mesmo até ali
    let e = 0, k = 0; const pick = (x, y, o, z) => { let m = -1; for (const f of o) { const X = Math.round(x - nx * f * w0), Y = Math.round(y - ny * f * w0); if (X < 1 || Y < 1 || X > w - 2 || Y > h - 2) continue; const j = (Y * w + X) * 3; if (d[j] > m) { m = d[j]; z[0] = m; z[1] = d[j + 1]; z[2] = d[j + 2]; } } return m >= 0; };
    for (let i = 0; i < 24; i++) { const t = 0.04 + (0.92 * i) / 23, x = p[0] + ux * len * t, y = p[1] + uy * len * t; if (pick(x, y, [0.008, 0.014, 0.022, 0.03], A) && pick(x, y, [0.16, 0.19, 0.22, 0.25], B)) { k++; e += Math.min(1, (0.35 * Math.abs(A[0] - B[0]) + Math.hypot(A[1] - B[1], A[2] - B[2])) / 6); } }
    return { s: P.fl + (frame - P.fl) * (k ? 1 - e / k : 0), len };
  }
  for (let i = 0; i < N; i++) {
    const t = 0.03 + (0.94 * (i + 0.5)) / N, x = p[0] + ux * len * t, y = p[1] + uy * len * t;
    if (x < 2 || y < 2 || x > w - 3 || y > h - 3) continue;
    vis++;
    let b = 0, at = 0;
    for (let k = -3; k <= 3; k++) { const X = Math.round(x + nx * k), Y = Math.round(y + ny * k); if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue; const j = Y * w + X, m = E.mag[j] || 1, v = E.e[j] * Math.max(0, Math.abs((E.gx[j] * nx + E.gy[j] * ny) / m) - 0.3) * 1.43 * (1 - 0.08 * Math.abs(k)); if (v > b) { b = v; at = k; } }
    ed += b;
    if (tone(x, y, -1, A) && tone(x, y, 1, B)) { fn++; seq.push([A[0], A[1], A[2]]); let s = 0; for (let c = 0; c < 3; c++) { const v = clamp(A[c] - B[c], -30, 30); far[c] += v; s += v * v; } fc += Math.min(1, Math.sqrt(s) / P.far); }
    const I = [Math.round(x + nx * (at - off)), Math.round(y + ny * (at - off))], O = [Math.round(x + nx * (at + off)), Math.round(y + ny * (at + off))];
    if (I[0] < 0 || I[1] < 0 || I[0] >= w || I[1] >= h || O[0] < 0 || O[1] < 0 || O[0] >= w || O[1] >= h) continue;
    n++;
    let s = 0;
    for (let c = 0; c < 3; c++) { const v = clamp(d[(I[1] * w + I[0]) * 3 + c] - d[(O[1] * w + O[0]) * 3 + c], -40, 40); df[c] += v; s += v * v; }
    con += Math.min(1, Math.sqrt(s) / 9);
  }
  if (vis < N * 0.3) return { s: 0.3, len };
  const co = n ? Math.min(1, Math.hypot(...df) / n / 8) : 0;
  const f2 = fn > 8 ? 0.5 * (fc / fn) + 0.5 * Math.min(1, Math.hypot(...far) / fn / P.far) : 0.6;
  // Papel é liso: tom alternado logo dentro da borda denuncia estampa do fundo.
  let ev = 1;
  if (!cover && seq.length > 10) { let v = 0; for (let i = 2; i < seq.length; i++) { const a = seq[i], b = seq[i - 2]; v += Math.min(20, 0.5 * Math.abs(a[0] - b[0]) + Math.hypot(a[1] - b[1], a[2] - b[2])); } ev = 1 - P.even * clamp((v / (seq.length - 2) - 2) / 8, 0, 0.6); }
  return { s: ev * ((0.42 * ed) / vis + (n ? (0.28 * con) / n : 0) + 0.3 * co) * (P.base + (1 - P.base) * f2), len, ed: ed / vis, co, ev, f2 };
}

function convex(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (z <= 0) return false; s++; } return s === 4; }
const areaOf = (q) => Math.abs(q.reduce((s, a, i) => { const b = q[(i + 1) % 4]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

export function candidates(im, E, top = 13, big = 0.2, cover = false, edge = P.frame) {
  const { w, h } = im, L = lines(im, E, top), fr = (a) => { a.frame = true; return a; };
  const H = [...L.H, fr([0, 1, 0]), fr([0, 1, h - 1])], V = [...L.V, fr([1, 0, 0]), fr([1, 0, w - 1])];
  const yAt = (l, x) => (l[2] - l[0] * x) / l[1], xAt = (l, y) => (l[2] - l[1] * y) / l[0], hp = [], vp = [];
  for (const a of H) for (const b of H) if (yAt(b, w / 2) - yAt(a, w / 2) > 0.3 * h && Math.abs(Math.atan2(a[0], a[1]) - Math.atan2(b[0], b[1])) < 0.35) hp.push([a, b]);
  for (const a of V) for (const b of V) if (xAt(b, h / 2) - xAt(a, h / 2) > 0.25 * w) vp.push([a, b]);
  const memo = new Map(), out = [];
  const id = new Map([...H, ...V].map((l, i) => [l, i]));
  const side = (l, m1, m2, p, q, o) => { const k = ((id.get(l) * 64 + id.get(m1)) * 64 + id.get(m2)) * 2 + (o > 0 ? 1 : 0); let v = memo.get(k); if (!v) memo.set(k, (v = sideScore(im, E, p, q, o, l.frame && edge, cover))); return v; };
  for (const [t, b] of hp) for (const [l, r] of vp) {
    const q = [meet(t, l), meet(t, r), meet(b, r), meet(b, l)];
    if (q.some((p) => p[0] < -0.12 * w || p[1] < -0.12 * h || p[0] > 1.12 * w || p[1] > 1.12 * h) || !convex(q)) continue;
    const ar = areaOf(q) / (w * h);
    if (ar < 0.12) continue;
    const s = [side(t, l, r, q[0], q[1], 1), side(r, t, b, q[1], q[2], 1), side(b, l, r, q[2], q[3], 1), side(l, t, b, q[3], q[0], 1)];
    const L4 = s.reduce((a, v) => a + v.len, 0), mean = s.reduce((a, v) => a + v.s * v.len, 0) / L4, mn = Math.min(...s.map((v) => v.s));
    const frames = [t, b, l, r].filter((x) => x.frame).length;
    out.push({ q, s, ar, l, r, t, b, frames, v: 0.62 * mean + 0.38 * mn + big * Math.min(ar, 0.9) - 0.03 * frames });
  }
  out.sort((a, b) => b.v - a.v);
  return out;
}


const sample = (im, x, y, o) => {
  const { w, h, d } = im; x = clamp(x, 0, w - 1.001); y = clamp(y, 0, h - 1.001);
  const i = x | 0, j = y | 0, a = x - i, b = y - j, p = (j * w + i) * 3, r = p + w * 3;
  for (let c = 0; c < 3; c++) o[c] = (d[p + c] * (1 - a) + d[p + 3 + c] * a) * (1 - b) + (d[r + c] * (1 - a) + d[r + 3 + c] * a) * b;
};

// Vale escuro com papel dos dois lados: é a dobra do livro (0..1).
function valley(im, p, q) {
  const N = 40, len = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = (q[1] - p[1]) / len, ny = -(q[0] - p[0]) / len, a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  let n = 0, v = 0;
  for (let i = 0; i < N; i++) {
    const t = 0.05 + (0.9 * i) / (N - 1), x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, f = 0.075 * len;
    if (x - f < 1 || x + f > im.w - 2) { if (x < 1 || x > im.w - 2) continue; }
    let lo = Infinity;
    for (let k = -0.018 * len; k <= 0.018 * len; k += 0.7) { sample(im, x + nx * k, y + ny * k, c); if (c[0] < lo) lo = c[0]; }
    const side = (g, o) => { let m = -1; for (const k of [0.045, 0.06, 0.075, 0.09]) { sample(im, x + nx * g * k * len, y + ny * g * k * len, c); if (c[0] > m) { m = c[0]; o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; } } };
    side(1, a); side(-1, b);
    n++;
    const ch = Math.hypot(a[1] - b[1], a[2] - b[2]);
    v += clamp((a[0] - lo) / 14, 0, 1) * clamp((b[0] - lo) / 14, 0, 1) * clamp((16 - ch) / 8, 0, 1) * clamp((38 - Math.abs(a[0] - b[0])) / 16, 0, 1);
  }
  return n > N / 3 ? v / n : 0;
}

// Segue a borda verdadeira perto de um lado: caminho de maior contraste, suave e sempre com o mesmo sentido.
function follow(im, p, q, inn, outw, flex) {
  const N = 120, len = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len, nx = uy, ny = -ux, K = Math.round(inn + outw) + 1, g = 2.2;
  const df = new Float32Array(N * K * 3), a = [0, 0, 0], b = [0, 0, 0], ok = new Uint8Array(N * K);
  for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
    const t = ((i + 0.5) / N) * len, o = k - inn, x = p[0] + ux * t + nx * o, y = p[1] + uy * t + ny * o;
    if (x < 1 || y < 1 || x > im.w - 2 || y > im.h - 2) continue;
    ok[i * K + k] = 1;
    sample(im, x - nx * g, y - ny * g, a); sample(im, x + nx * g, y + ny * g, b);
    for (let c = 0; c < 3; c++) df[(i * K + k) * 3 + c] = a[c] - b[c];
  }
  let dir = null, path = null, val = 0;
  for (let it = 0; it < 3; it++) {
    const cost = new Float32Array(N * K), from = new Int16Array(N * K);
    for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
      const o = (i * K + k) * 3, m = Math.hypot(df[o], df[o + 1], df[o + 2]);
      let s = (m * m) / (m * m + 30);
      if (dir && m > 0) s *= clamp(0.35 + (df[o] * dir[0] + df[o + 1] * dir[1] + df[o + 2] * dir[2]) / m, 0, 1);
      if (!ok[i * K + k]) s = 0.12;
      s -= (0.12 * Math.abs(k - inn)) / Math.max(inn, outw);
      let bv = 0, bk = k;
      if (i) { bv = -Infinity; for (let e = -flex; e <= flex; e++) { const z = k + e; if (z < 0 || z >= K) continue; const v = cost[(i - 1) * K + z] - 0.05 * Math.abs(e); if (v > bv) { bv = v; bk = z; } } }
      cost[i * K + k] = s + bv; from[i * K + k] = bk;
    }
    let k = 0;
    for (let z = 1; z < K; z++) if (cost[(N - 1) * K + z] > cost[(N - 1) * K + k]) k = z;
    val = cost[(N - 1) * K + k] / N; path = new Array(N);
    for (let i = N - 1; i >= 0; i--) { path[i] = k; k = from[i * K + k]; }
    dir = [0, 0, 0];
    path.forEach((z, i) => { for (let c = 0; c < 3; c++) dir[c] += df[(i * K + z) * 3 + c]; });
    const m = Math.hypot(...dir) || 1; dir = dir.map((v) => v / m);
  }
  return { val, dir, pts: path.map((k, i) => { const t = ((i + 0.5) / N) * len, o = k - inn; return [p[0] + ux * t + nx * o, p[1] + uy * t + ny * o]; }), off: path.map((k) => k - inn), n: [nx, ny] };
}

// Reta robusta por pontos.
function lineFit(pts) {
  let w = pts.map(() => 1), L = null;
  for (let it = 0; it < 12; it++) {
    let s = 0, mx = 0, my = 0, xx = 0, xy = 0, yy = 0;
    pts.forEach((p, i) => { s += w[i]; mx += w[i] * p[0]; my += w[i] * p[1]; }); mx /= s; my /= s;
    pts.forEach((p, i) => { const a = p[0] - mx, b = p[1] - my; xx += w[i] * a * a; xy += w[i] * a * b; yy += w[i] * b * b; });
    const th = 0.5 * Math.atan2(2 * xy, xx - yy); L = [-Math.sin(th), Math.cos(th), 0]; L[2] = L[0] * mx + L[1] * my;
    const e = pts.map((p) => Math.abs(L[0] * p[0] + L[1] * p[1] - L[2])), k = Math.max(0.7, median(e) * 1.8);
    w = e.map((v) => 1 / (1 + (v / k) ** 4));
  }
  return L;
}

// Tira faixas de outro tom (capa que sobra, miolo do livro, mesa) entre a borda achada e o papel.
function inward(im, f, H) {
  const c = [0, 0, 0], N = f.pts.length; let bad = 0, n = 0;
  for (let i = 4; i < N - 4; i += 2) {
    const [x, y] = f.pts[i], at = (k) => { sample(im, x - f.n[0] * k, y - f.n[1] * k, c); return [...c]; };
    const near = at(Math.max(2.8, 0.004 * H)), ref = [0.035, 0.05, 0.065, 0.08].map((k) => at(k * H)).sort((a, b) => b[0] - a[0])[0];
    n++; if (Math.abs(near[0] - ref[0]) * 0.5 + 1.3 * Math.hypot(near[1] - ref[1], near[2] - ref[2]) > 9) bad++;
  }
  return bad / n > P.bad;
}

function refine(im, q0, sides, page) {
  let q = q0, C = {};
  const H = Math.max(Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]));
  for (let it = 0; it < 2; it++) {
    const L = {}, w = [0.018, 0.012][it] * H, z = [0.075, 0.03][it] * H;
    [['t', 0, 1], ['r', 1, 2], ['b', 2, 3], ['l', 3, 0]].forEach(([k, a, b]) => {
      const up = k === 't' || k === 'b';
      if (sides[k] === 'frame' && !it) { // borda fraca perto do limite da foto
        const f = follow(im, q[a], q[b], 0.13 * H, 0, up ? 2 : 1), c = [0, 0, 0], v = [0, 0, 0]; let n = 0;
        f.pts.forEach((z, i) => { if (i % 3) return; const m = [-1, -1], t = [[], []]; for (const [j, g] of [[0, -1], [1, 1]]) for (const e of [0.008, 0.014, 0.02, 0.026]) { const X = z[0] + f.n[0] * g * e * H, Y = z[1] + f.n[1] * g * e * H; if (X < 1 || Y < 1 || X > im.w - 2 || Y > im.h - 2) continue; sample(im, X, Y, c); if (c[0] > m[j]) { m[j] = c[0]; t[j] = [...c]; } } if (m[0] > 0 && m[1] > 0) { n++; for (let e = 0; e < 3; e++) v[e] += clamp(t[0][e] - t[1][e], -20, 20); } });
        if (f.val > P.weak && n > 14 && Math.hypot(...v) / n > 2.2) { L[k] = { line: lineFit(f.pts), pts: f.pts, f }; sides[k] = ''; return; }
      }
      if (sides[k] === 'frame') { L[k] = { line: lineFit([q[a], [(q[a][0] + q[b][0]) / 2, (q[a][1] + q[b][1]) / 2], q[b]]), pts: null }; return; }
      const prev = it && C[k];
      let f = follow(im, q[a], q[b], up ? z : w, up ? z : w, up ? 2 : 1);
      if (page && sides[k] !== 'gutter') for (let n = 0; n < 3 && inward(im, f, H); n++) {
        const o = median(f.off), mv = (p) => [p[0] + f.n[0] * (o - 1.5), p[1] + f.n[1] * (o - 1.5)], g = follow(im, mv(q[a]), mv(q[b]), P.reach * H, 0, up ? 2 : 1);
        if (g.val < 0.3 || g.val < 0.45 * f.val) break;
        f = g;
      }
      if (f.val < 0.16) { L[k] = { line: lineFit([q[a], [(q[a][0] + q[b][0]) / 2, (q[a][1] + q[b][1]) / 2], q[b]]), pts: null }; return; }
      L[k] = { line: lineFit(f.pts), pts: f.pts, f };
    });
    const corner = (h, v, first) => {
      const P = L[h].pts;
      if (!P) return meet(L[h].line, L[v].line);
      const e = first ? P.slice(2, 9) : P.slice(-9, -2), l = Math.abs(e[0][0] - e[6][0]) > 1 ? lineFit(e) : L[h].line, c = meet(l, L[v].line), d = meet(L[h].line, L[v].line);
      return Math.hypot(c[0] - d[0], c[1] - d[1]) < 0.09 * H ? c : d;
    };
    // topo vai da esquerda para a direita; a base volta.
    const n = [corner('t', 'l', true), corner('t', 'r', false), corner('b', 'r', true), corner('b', 'l', false)];
    if (n.some((p) => !isFinite(p[0]) || !isFinite(p[1])) || !convex(n) || n.some((p, i) => Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) > 0.11 * H)) break;
    q = n; C = L;
  }
  return { q, C };
}

// Desvio do topo e da base em relação à reta entre os cantos, em frações da altura já retificada (21 pontos).
function bend(P, q, at) {
  const o = new Array(21).fill(0);
  if (!P) return o;
  const uv = P.map((p) => unproj(q, p)), H = 0.12;
  for (let i = 1; i < 20; i++) {
    const near = uv.filter((p) => Math.abs(p[0] - i / 20) < 0.03).map((p) => p[1] - at);
    o[i] = near.length ? clamp(median(near), -H, H) : o[i - 1];
  }
  return o.map((v, i) => (i && i < 20 ? (o[i - 1] + 2 * v + o[i + 1]) / 4 : v));
}
// Curvas para cantos escolhidos à mão.
export function curveFor(px, w, h, quad) {
  const im = blur(shrinkLab(px, w, h, 1000)), q = quad.map(([x, y]) => [x * im.w, y * im.h]), H = Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), out = {};
  for (const [k, a, b, at] of [['top', 0, 1, 0], ['bottom', 2, 3, 1]]) {
    const f = follow(im, q[a], q[b], 0.06 * H, 0.06 * H, 2), e = [...f.off.slice(1, 7), ...f.off.slice(-7, -1)].map(Math.abs);
    out[k] = bend(f.val > 0.3 && median(e) < 0.02 * H ? f.pts : null, q, at);
  }
  return out;
}

// Divisória exata: a coluna mais escura do vale entre as duas páginas, medida ao longo de toda a altura.
export function fold(im, q, at, reach) {
  const N = 81, v = new Float64Array(N), c = [0, 0, 0];
  for (let j = 0; j < 60; j++) {
    const y = 0.04 + (0.92 * j) / 59, row = [];
    for (let i = 0; i < N; i++) { const p = proj(q, at + reach * ((2 * i) / (N - 1) - 1), y); row.push(sample(im, p[0], p[1], c) === false ? 0 : c[0]); }
    const s = row.slice().sort((a, b) => a - b), t = Math.max(6, s[(N * 0.8) | 0] - s[2]);
    row.forEach((x, i) => { v[i] += Math.min(1, Math.max(0, (x - s[2]) / t)); });
  }
  let best = (N - 1) / 2, bv = Infinity;
  for (let i = 2; i < N - 2; i++) { const x = (v[i - 2] + v[i + 2] + 2 * (v[i - 1] + v[i + 1]) + 3 * v[i]) / 9 / 60 + 0.03 * Math.abs((2 * i) / (N - 1) - 1); if (x < bv) { bv = x; best = i; } }
  return at + reach * ((2 * best) / (N - 1) - 1);
}

// Texto em pé forma faixas horizontais; em página deitada as faixas são verticais, e ela não é um livro aberto.
function upright(px, w, h) {
  const k = Math.max(1, Math.max(w, h) / 900), W = Math.floor(w / k), H = Math.floor(h / k), at = (x, y) => px[(Math.floor(y * k) * w + Math.floor(x * k)) * 4 + 1];
  const wave = (n, m, f) => { let e = 0; for (let b = 0; b < 6; b++) { let p = null, q = null; for (let i = (n * 0.08) | 0; i < n * 0.92; i++) { let s = 0, c = 0; for (let j = Math.floor((m * (b + 1)) / 8); j < (m * (b + 2)) / 8; j++) { s += f(i, j); c++; } s /= c; if (q !== null) e += (2 * p - s - q) ** 2; q = p; p = s; } } return e / n; };
  return wave(H, W, (y, x) => at(x, y)) > 0.8 * wave(W, H, (x, y) => at(x, y));
}

export function findPage(px, w, h, { cover = false, fast = false, pages = 0 } = {}) {
  const im = blur(shrinkLab(px, w, h, 360)), E = edges(im), c = candidates(im, E, 13, cover ? P.cover : P.big, cover, cover || pages === 2 ? P.whole : P.frame), none = { quad: FULL, found: false, spread: pages ? pages === 2 : w / h > 1.25 && !cover && upright(px, w, h), gutter: 0.5 };
  if (!c.length || c[0].v < 0.36 || c[0].frames > 3) return none;
  // Se os outros três lados continuam sendo borda além de um lado, a folha segue: era texto ou figura.
  // O trecho acrescentado precisa ter o tom do papel vizinho.
  const paper = (k, x, i) => {
    const mid = (A, B, t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t], S = [[0, 1], [1, 2], [3, 2], [0, 3]][i], O = [[3, 2], [0, 3], [0, 1], [1, 2]][i];
    const lit = (p) => { const m = [-1, 0, 0]; for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) { const X = Math.round(p[0] + dx), Y = Math.round(p[1] + dy); if (X < 0 || Y < 0 || X >= im.w || Y >= im.h) continue; const q = (Y * im.w + X) * 3; if (im.d[q] > m[0]) { m[0] = im.d[q]; m[1] = im.d[q + 1]; m[2] = im.d[q + 2]; } } return m; };
    let ok = 0, n = 0;
    for (let u = 0.08; u < 0.95; u += 0.06) {
      const e = mid(k.q[S[0]], k.q[S[1]], u), f = mid(x.q[S[0]], x.q[S[1]], u), a = lit(mid(e, mid(k.q[O[0]], k.q[O[1]], u), 0.07));
      for (const t of [0.3, 0.55, 0.8]) { const b = lit(mid(e, f, t)); if (b[0] < 0 || a[0] < 0) continue; n++; if (0.5 * Math.abs(a[0] - b[0]) + 1.3 * Math.hypot(a[1] - b[1], a[2] - b[2]) < P.same) ok++; }
    }
    return n && ok / n > 0.7;
  };
  const grow = (k0) => {
    let k = k0;
    for (let n = 0; n < 4; n++) {
      const m = c.filter((x) => {
        const same = ['t', 'r', 'b', 'l'].map((z) => x[z] === k[z]), i = same.indexOf(false);
        if (i < 0 || same.filter(Boolean).length !== 3 || x.ar < k.ar * 1.05 || (!cover && i % 2)) return false;
        const a = (i + 1) % 4, b = (i + 3) % 4;
        return x.s[i].s > 0.24 && [a, b].every((j) => x.s[j].s > 0.55 && x.s[j].s > k.s[j].s - 0.09) && (cover || paper(k, x, i));
      }).sort((a, b) => b.v - a.v)[0];
      if (!m || m.v < k.v - 0.22) break;
      k = m;
    }
    return k;
  };
  let top = grow(c[0]), spread = false, gut = null, sides = {};
  const wh = (q) => [(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2, (Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) + Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2];
  let q = top.q;
  if (!cover) {
    const vl = [...new Set(c.slice(0, 4000).flatMap((x) => [x.l, x.r]))].filter((l) => !l.frame);
    const at = (l, Q) => [meet([...top.t], l), meet([...top.b], l)], [W0, H0] = wh(q);
    const folds = vl.map((l) => { const [a, b] = at(l); return { l, a, b, v: valley(im, a, b) }; }).filter((x) => x.v > 0.4).sort((a, b) => b.v - a.v);
    const all = (f) => c.filter((k) => f(k) && k.v > 0.3).slice(0, 80), gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), fr = (k, n) => (k[n].frame ? 'frame' : '');
    const mid = (Q) => (Q[0][0] + Q[1][0] + Q[2][0] + Q[3][0]) / 4 / im.w;
    // Livro aberto: duas páginas que se encontram na dobra, ou um quadro largo com a dobra perto do meio.
    let duo = null;
    if (pages !== 1) {
      for (const f of folds.slice(0, 5)) {
        const LL = all((k) => k.r === f.l), RR = all((k) => k.l === f.l);
        for (const a of LL) for (const b of RR) {
          const g = gap(a.q[1], b.q[0]) + gap(a.q[2], b.q[3]), x = wh(a.q)[0], y = wh(b.q)[0], v = (a.v + b.v) / 2 + 0.12 * f.v - (1.5 * g) / H0;
          if (g < 0.12 * H0 && Math.min(x, y) / Math.max(x, y) > 0.72 && (!duo || v > duo.v)) duo = { v, q: [a.q[0], b.q[1], b.q[2], a.q[3]], f, sides: { l: fr(a, 'l'), r: fr(b, 'r'), t: fr(a, 't'), b: fr(a, 'b') } };
        }
      }
      for (const k of c.filter((x) => { const [a, b] = wh(x.q); return a / b > 1.02 && a / b < 2; }).slice(0, 120)) {
        const [W1] = wh(k.q);
        let f = null;
        for (const l of vl) { const a = meet([...k.t], l), b = meet([...k.b], l), x = ((a[0] + b[0]) / 2 - (k.q[0][0] + k.q[3][0]) / 2) / W1; if (x < 0.36 || x > 0.64) continue; const v = valley(im, a, b); if (!f || v > f.v) f = { l, a, b, v }; }
        const v = k.v + 0.12 * (f?.v || 0);
        if (!duo || v > duo.v) duo = { v, q: k.q, f: f?.v > 0.25 ? f : null, sides: { l: fr(k, 'l'), r: fr(k, 'r'), t: fr(k, 't'), b: fr(k, 'b') } };
      }
    }
    // Segunda página fraca (fundo claro): espelha a página bem achada do outro lado da dobra e procura a borda ali perto.
    if (pages !== 1) for (const f of folds.slice(0, 4)) for (const n of [0, 1]) {
      const S = all((k) => (n ? k.l : k.r) === f.l && wh(k.q)[0] / wh(k.q)[1] > 0.45 && wh(k.q)[0] / wh(k.q)[1] < 0.95)[0];
      if (!S || S.v < 0.5 || S.frames > 1) continue;
      const a = proj(S.q, n ? -0.97 : 1.97, 0), b = proj(S.q, n ? -0.97 : 1.97, 1), H = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (![...a, ...b].every(isFinite) || Math.min(a[0], b[0]) < -0.05 * im.w || Math.max(a[0], b[0]) > 1.05 * im.w || H < 0.7 * H0 || H > 1.4 * H0) continue;
      const e = n ? follow(im, b, a, 0.09 * H, 0.09 * H, 1) : follow(im, a, b, 0.09 * H, 0.09 * H, 1), v = S.v * 0.5 + 0.5 * Math.min(1, e.val * 1.6) + 0.12 * f.v - 0.02;
      if (e.val < 0.12 || (duo && v < duo.v)) continue;
      const l = lineFit(e.pts), c1 = meet([...S.t], l), c2 = meet([...S.b], l), Q = n ? [c1, S.q[1], S.q[2], c2] : [S.q[0], c1, c2, S.q[3]];
      if (convex(Q)) duo = { v, q: Q, f, sides: { l: n ? '' : fr(S, 'l'), r: n ? fr(S, 'r') : '', t: fr(S, 't'), b: fr(S, 'b') } };
    }
    const single = (k) => k.v - 0.12 * Math.abs(mid(k.q) - 0.5);
    const auto = duo && !(im.w < im.h && (duo.sides.l || duo.sides.r)) && duo.v > c[0].v - 0.12 && (duo.f?.v || 0) > 0.35;
    if (duo && (pages === 2 || auto)) { q = duo.q; spread = true; gut = duo.f; sides = duo.sides; }
    else if (pages !== 2) {
      // Uma página: se houver dobra, fica o lado em que a foto foi centrada.
      const f = folds.find((x) => { const p = ((x.a[0] + x.b[0]) / 2 - (q[0][0] + q[3][0]) / 2) / W0; return p > -0.1 && p < 1.1; });
      if (f) {
        const o = [all((k) => k.r === f.l && wh(k.q)[0] / wh(k.q)[1] > 0.42)[0], all((k) => k.l === f.l && wh(k.q)[0] / wh(k.q)[1] > 0.42)[0]].map((k, n) => k && { k, n, s: single(k) + 0.25 * Math.min(1, wh(k.q)[0] / wh(k.q)[1] / 0.7) }).filter(Boolean).sort((a, b) => b.s - a.s)[0];
        const fp = ((f.a[0] + f.b[0]) / 2 - (q[0][0] + q[3][0]) / 2) / W0, kept = Math.abs(fp) < 0.05 ? 'l' : Math.abs(fp - 1) < 0.05 ? 'r' : '';
        if (kept) sides[kept] = 'gutter';
        else if (o && o.k.v > top.v - 0.2) { top = grow(o.k); q = top.q; sides[o.n ? 'l' : 'r'] = 'gutter'; }
      }
    }
  }
  if (!spread) for (const k of ['t', 'b', 'l', 'r']) if (top[k].frame) sides[k] = 'frame';
  const nrm = (Q, m) => Q.map(([x, y]) => [clamp(x / m.w, 0, 1), clamp(y / m.h, 0, 1)]);
  const crease = (Q, l) => { const a = meet(lineFit([Q[0], Q[1]]), l), b = meet(lineFit([Q[3], Q[2]]), l); return clamp(unproj(Q, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])[0], 0.2, 0.8); };
  if (fast) return { quad: nrm(q, im), found: true, spread, gutter: spread && gut ? crease(q, gut.l) : 0.5, score: top.v };
  const big = blur(shrinkLab(px, w, h, 1000)), k = big.w / im.w, r = refine(big, q.map((p) => p.map((v) => v * k)), sides, !cover);
  const Q = r.q.map(([x, y]) => [clamp(x, 0, big.w), clamp(y, 0, big.h)]); // o que saiu da foto não entra no recorte
  const ratio = wh(Q); let gutter = 0.5;
  if (!pages && !spread && !cover && ratio[0] / ratio[1] > 1.12 && upright(px, w, h)) spread = true;
  if (spread) {
    // Posição da dobra ao longo do topo e da base, na foto.
    gutter = fold(big, Q, gut ? crease(Q, [gut.l[0], gut.l[1], gut.l[2] * k]) : 0.5, gut ? 0.06 : 0.14);
  }
  return { quad: nrm(Q, big), found: true, spread, gutter, curve: cover ? null : { top: bend(r.C.t?.pts, Q, 0), bottom: bend(r.C.b?.pts, Q, 1) }, score: top.v };
}

// Ponto da foto -> frações (u, v) dentro do quadrilátero, com perspectiva.
export function unproj(q, p) {
  const o = proj(q, 0, 0, true), [a, b, c, d, e, f, g, k] = o, A = a - g * p[0], B = b - k * p[0], C = p[0] - c, D = d - g * p[1], E = e - k * p[1], F = p[1] - f, z = A * E - B * D;
  return [(C * E - B * F) / z, (A * F - C * D) / z];
}
export function proj(q, u, v, raw) {
  const [a, b, c, d] = q, dx1 = b[0] - c[0], dx2 = d[0] - c[0], dx3 = a[0] - b[0] + c[0] - d[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1], dy3 = a[1] - b[1] + c[1] - d[1];
  const den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den, z = g * u + k * v + 1;
  if (raw) return [b[0] - a[0] + g * b[0], d[0] - a[0] + k * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + k * d[1], a[1], g, k];
  return [((b[0] - a[0] + g * b[0]) * u + (d[0] - a[0] + k * d[0]) * v + a[0]) / z, ((b[1] - a[1] + g * b[1]) * u + (d[1] - a[1] + k * d[1]) * v + a[1]) / z];
}

export const debug = (px, w, h, cover) => { const im = blur(shrinkLab(px, w, h, 360)), E = edges(im); return { im, c: candidates(im, E, 13, cover ? P.cover : P.big, cover) }; };
