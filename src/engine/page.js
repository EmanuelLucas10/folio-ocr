// Medidas do recorte, luz do papel, bordas fora de tom e figuras.
import { lineArt } from './vector.js';
import { fromRGBA, resize, components, dilate, median } from './img.js';

/* ---------- medidas do recorte ---------- */

const dist = (a, b, w, h) => Math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h);
export function quadSize(q, w, h) {
  return [(dist(q[0], q[1], w, h) + dist(q[3], q[2], w, h)) / 2, (dist(q[0], q[3], w, h) + dist(q[1], q[2], w, h)) / 2];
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
  const side = gutterLight(px, w, h, G, gw, gh), out = new Uint8ClampedArray(px.length), sw = 129;
  for (let y = 0; y < h; y++) {
    const v = (y / h) * gh, j = v | 0, fy = v - j, sy = Math.max(0, Math.min(2.999, (y / h) * 4 - 0.5)), sj = sy | 0, sf = sy - sj;
    for (let x = 0; x < w; x++) {
      const u = (x / w) * gw, i = u | 0, fx = u - i, p = (y * w + x) * 4, q = j * (gw + 1) + i, sx = (x / w) * 128, si = sx | 0, se = sx - si, a = sj * sw + si;
      const k = side ? (side[a] * (1 - se) + side[a + 1] * se) * (1 - sf) + (side[a + sw] * (1 - se) + side[a + sw + 1] * se) * sf : 1;
      for (let c = 0; c < 3; c++) {
        const g = G[c], z = px[p + c] * k * ((g[q] * (1 - fx) + g[q + 1] * fx) * (1 - fy) + (g[q + gw + 1] * (1 - fx) + g[q + gw + 2] * fx) * fy);
        out[p + c] = z;
      }
      out[p + 3] = 255;
    }
  }
  return paperWhite(out, w, h);
}

// Sombras que sobraram: a partir do papel branco, o tom é seguido ponto a ponto enquanto muda aos poucos.
// Borda de figura é um degrau: o caminho para ali, e a figura fica como está.
function paperWhite(px, w, h) {
  const f = Math.max(1, w / 360), W = Math.max(8, Math.floor(w / f)), H = Math.max(8, Math.floor(h / f)), N = W * H, A = new Float32Array(N), C = new Float32Array(N * 3), st = Math.max(1, Math.floor(f / 3));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, b = 0, c = 0, m = 0; // média dos três pontos mais claros do bloco
    for (let j = (y * f) | 0; j < (y + 1) * f && j < h; j += st) for (let i = (x * f) | 0; i < (x + 1) * f && i < w; i += st) { const p = (j * w + i) * 4, v = (px[p] + px[p + 1] + px[p + 2]) / 3; if (v > a) { c = b; b = a; a = v; m = p; } else if (v > b) { c = b; b = v; } else if (v > c) c = v; }
    A[y * W + x] = (a + b + c) / 3; for (let k = 0; k < 3; k++) C[(y * W + x) * 3 + k] = px[m + k] / Math.max(1, a);
  }
  // Máximo local apaga as letras; a média tira o grão da foto.
  const pass = (I, r, dx, max) => { const o = new Float32Array(N); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0, n = 0; for (let k = -r; k <= r; k++) { const X = x + (dx ? k : 0), Y = y + (dx ? 0 : k); if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const z = I[Y * W + X]; n++; v = max ? Math.max(v, z) : v + z; } o[y * W + x] = max ? v : v / n; } return o; };
  const D = pass(pass(pass(pass(A, 2, 1, 1), 2, 0, 1), 1, 1, 0), 1, 0, 0), ok = new Uint8Array(N), q = [];
  const at = (x, y) => D[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))], wall = (x, y) => Math.max(Math.abs(at(x + 3, y) - at(x - 3, y)), Math.abs(at(x, y + 3) - at(x, y - 3))) > 0.07 * at(x, y);
  for (let k = 0; k < N; k++) if (D[k] > 243) { ok[k] = 1; q.push(k); }
  if (q.length < 0.15 * N) return px;
  while (q.length) {
    const k = q.pop(), x = k % W, y = (k / W) | 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + a, Y = y + b, t = Y * W + X;
      if (X < 0 || Y < 0 || X >= W || Y >= H || ok[t] || D[t] < 100 || wall(X, Y)) continue;
      const bx = X - 4 * a, by = Y - 4 * b, z = bx >= 0 && by >= 0 && bx < W && by < H ? by * W + bx : k;
      if (Math.abs(D[t] / D[k] - 1) < 0.024 && (!ok[z] || Math.abs(D[t] / D[z] - 1) < 0.062)) { ok[t] = 1; q.push(t); }
    }
  }
  // Ganho; onde há figura ou letra grande, vem do papel em volta, dos níveis mais grossos para os mais finos.
  const fill = (val, use) => {
  const lv = [{ W, H, g: val, n: use.slice() }];
  while (Math.min(lv.at(-1).W, lv.at(-1).H) > 2) {
    const a = lv.at(-1), b = { W: (a.W + 1) >> 1, H: (a.H + 1) >> 1 }; b.g = new Float32Array(b.W * b.H); b.n = new Float32Array(b.W * b.H);
    for (let y = 0; y < a.H; y++) for (let x = 0; x < a.W; x++) { const k = y * a.W + x, t = (y >> 1) * b.W + (x >> 1); b.g[t] += a.g[k] * a.n[k]; b.n[t] += a.n[k]; }
    for (let k = 0; k < b.g.length; k++) if (b.n[k]) { b.g[k] /= b.n[k]; b.n[k] = Math.min(1, b.n[k]); }
    lv.push(b);
  }
  const top = lv.at(-1); { let v = 0, n = 0; top.g.forEach((g, k) => { v += g * top.n[k]; n += top.n[k]; }); top.g.forEach((g, k) => { top.g[k] = g * top.n[k] + (v / n) * (1 - top.n[k]); }); }
  for (let l = lv.length - 2; l >= 0; l--) {
    const a = lv[l], b = lv[l + 1];
    for (let y = 0; y < a.H; y++) for (let x = 0; x < a.W; x++) {
      const k = y * a.W + x; if (a.n[k] >= 1) continue;
      const u = Math.max(0, Math.min(b.W - 1.001, x / 2 - 0.25)), v = Math.max(0, Math.min(b.H - 1.001, y / 2 - 0.25)), i = u | 0, j = v | 0, e = u - i, d = v - j, t = j * b.W + i, r = i + 1 < b.W ? 1 : 0, m = j + 1 < b.H ? b.W : 0;
      a.g[k] = a.g[k] * a.n[k] + (1 - a.n[k]) * ((b.g[t] * (1 - e) + b.g[t + r] * e) * (1 - d) + (b.g[t + m] * (1 - e) + b.g[t + m + r] * e) * d);
    }
  }
  return pass(pass(lv[0].g, 2, 1, 0), 2, 0, 0);
  };
  const use = Float32Array.from(ok, (v, k) => (v && A[k] > 0.93 * D[k] ? 1 : 0)), G = [0, 1, 2].map((c) => fill(Float32Array.from(D, (v, k) => (use[k] ? 252 / (v * C[k * 3 + c]) : 0)), use));
  for (let y = 0; y < h; y++) {
    const v = Math.max(0, Math.min(H - 1.001, (y + 0.5) / f - 0.5)), j = v | 0, d = v - j;
    for (let x = 0; x < w; x++) {
      const u = Math.max(0, Math.min(W - 1.001, (x + 0.5) / f - 0.5)), i = u | 0, e = u - i, k = j * W + i, p = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) { const o = G[c], g = (o[k] * (1 - e) + o[k + 1] * e) * (1 - d) + (o[k + W] * (1 - e) + o[k + W + 1] * e) * d, z = px[p + c] * g; px[p + c] = z > 222 ? 222 + (z - 222) * 1.5 : z; } // o papel fica branco e o verso transparecendo some
    }
  }
  return px;
}

// Foto fraca deixa a tinta cinza: o preto da página é o tom da maioria das linhas.
export function inkColor(lines) {
  const v = lines.filter((l) => l.tone && !l.dark && l.tone[1] < 38).map((l) => l.tone[0]), m = v.length > 2 ? median(v) : 0;
  if (m > 80 && m < 195) for (const l of lines) if (l.tone && !l.dark && l.tone[1] < 38 && l.tone[0] < Math.min(205, m + 40)) l.color = '#1a1a1a';
  for (const l of lines) delete l.tone;
}

// Sombra da dobra: escurece rumo a uma lateral, em toda a altura. Devolve o ganho por coluna em 4 faixas.
function gutterLight(px, w, h, G, gw, gh) {
  const N = 128, B = 4, out = new Float32Array((N + 1) * B).fill(1), lum = [];
  let any = false;
  for (let b = 0; b < B; b++) {
    const row = [];
    for (let i = 0; i <= N; i++) {
      if (i > 28 && i < N - 28) { row.push(1); continue; }
      const x = Math.min(w - 1, Math.round((i / N) * w)), v = [], x0 = Math.max(0, x - 1), x1 = Math.min(w - 1, x + 1);
      for (let y = ((b * h) / B) | 0; y < ((b + 1) * h) / B; y += 4) { const q = Math.min(gh, Math.round((y / h) * gh)) * (gw + 1) + Math.round((x / w) * gw); let m = 0; for (const X of [x0, x, x1]) { const p = (y * w + X) * 4; m = Math.max(m, px[p] * G[0][q] + px[p + 1] * G[1][q] + px[p + 2] * G[2][q]); } v.push(m / 750); }
      v.sort((c, d) => c - d); row.push(v[(v.length * 0.72) | 0]);
    }
    lum.push(row);
  }
  for (let b = 0; b < B; b++) for (const s of [0, 1]) {
    let m = 0;
    for (let k = 0; k <= 28; k++) { const i = s ? N - k : k; m = Math.max(m, lum[b][i]); const o = Math.max(0, (k - 16) / 12), g = Math.min(1, m) * (1 - o) + o; if (g < 0.97) any = true; out[b * (N + 1) + i] = 1 / Math.max(0.3, g > 0.985 ? 1 : g); }
  }
  return any ? out : null;
}

// Pinta de branco o que está fora do tom do papel e encosta na borda: mesa, capa por baixo, sombra ou a folha vizinha.
export function cleanEdges(px, w, h) {
  const f = Math.max(1, Math.max(w, h) / 1000), W = Math.floor(w / f), H = Math.floor(h / f), off = new Uint8Array(W * H);
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = (Math.min(h - 1, Math.round((y + 0.5) * f)) * w + Math.min(w - 1, Math.round((x + 0.5) * f))) * 4; if (Math.min(px[p], px[p + 1], px[p + 2]) < 222) { off[y * W + x] = 1; n++; } }
  if (n > 0.45 * W * H) return px;
  const mx = Math.round(W * 0.055), my = Math.round(H * 0.045), wipe = new Uint8Array(W * H), seen = new Uint8Array(W * H);
  const flood = (x0, y0) => {
    if (!off[y0 * W + x0] || seen[y0 * W + x0]) return;
    const st = [y0 * W + x0], all = []; let near = 0; seen[st[0]] = 1;
    while (st.length) { const i = st.pop(), x = i % W, y = (i / W) | 0; all.push(i); if (x < mx || y < my || x >= W - mx || y >= H - my) near++; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b, k = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && off[k] && !seen[k]) { seen[k] = 1; st.push(k); } } }
    if (near < 0.6 * all.length) return; // figura que sangra até a borda: fica
    for (const i of all) { const x = i % W, y = (i / W) | 0; if (x < mx || y < my || x >= W - mx || y >= H - my) wipe[i] = 1; }
  };
  for (let x = 0; x < W; x++) { flood(x, 0); flood(x, H - 1); }
  for (let y = 0; y < H; y++) { flood(0, y); flood(W - 1, y); }
  const wide = dilate(wipe, W, H, 2, 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (wide[Math.min(H - 1, (y / f) | 0) * W + Math.min(W - 1, (x / f) | 0)]) { const p = (y * w + x) * 4; px[p] = px[p + 1] = px[p + 2] = 255; }
  return px;
}

// Quantos pixels tirar de cada lado (esquerda, topo, direita, base) para não sobrar uma tira de outro tom.
export function strips(px, w, h, max) {
  const out = [0, 0, 0, 0], at = (s, d, t) => { const x = s === 0 ? d : s === 2 ? w - 1 - d : Math.min(w - 1, (t * w) | 0), y = s === 1 ? d : s === 3 ? h - 1 - d : Math.min(h - 1, (t * h) | 0); return (y * w + x) * 4; };
  for (const s of [0, 1, 2, 3]) {
    const lim = Math.round((s % 2 ? h : w) * max), g = Math.max(2, Math.round(Math.max(w, h) / 700));
    for (let d = lim; d >= g; d--) {
      let on = 0;
      for (let k = 0; k < 90; k++) { const a = at(s, d - g, (k + 0.5) / 90), b = at(s, d + g, (k + 0.5) / 90); if (Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]) > 60) on++; }
      if (on > 54) { out[s] = d + g; break; }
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
  ln.dark = dark; ln.tone = [Math.max(...c), spread];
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
export function findGraphics(px, w, h, lines, g) {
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
  const out = [], vec = [];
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
    const box = [t.x0, t.y0, t.x1, t.y1].map((v, i) => Math.round(Math.max(0, Math.min(i % 2 ? h : w, (v + (i < 2 ? -1 : 1)) * f)))), v = lineArt(px, g, box, lh / s, erase);
    if (v && (!photo || v.grid)) vec.push(v); else out.push({ photo, box });
  }
  const inside = (a, b) => (a.box[0] + a.box[2]) / 2 > b.box[0] && (a.box[0] + a.box[2]) / 2 < b.box[2] && (a.box[1] + a.box[3]) / 2 > b.box[1] && (a.box[1] + a.box[3]) / 2 < b.box[3];
  const photos = out.filter((o) => o.photo).sort((a, b) => (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]) - (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]));
  const keep = photos.filter((o, i) => !photos.slice(0, i).some((p) => inside(o, p)));
  for (const l of lines) l.hidden = keep.some((p) => inside(l, p));
  return { graphics: [...keep, ...[...vec, ...out.filter((o) => !o.photo)].filter((o) => !keep.some((p) => inside(o, p)))], erase: erase.filter((_, i) => !lines[i].hidden) };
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
