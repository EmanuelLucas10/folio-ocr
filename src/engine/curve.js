// Desfaz a curvatura da folha: primeiro pelas bordas de cima e de baixo, depois pelas próprias linhas de leitura.
import { fromRGBA, resize, median } from './img.js';
import { proj } from './find.js';
const lerp = (a, t) => { const x = Math.max(0, Math.min(0.99999, t)) * (a.length - 1), i = x | 0; return a[i] + (a[i + 1] - a[i]) * (x - i); };

// Mapa da faixa u0..u1 do quadrilátero: devolve (s, v) da página plana -> (x, y) da foto, e a largura relativa.
export function sheet(quad, curve, u0, u1, qw, qh) {
  const N = 60, t = curve?.top, b = curve?.bottom, s = [0], us = [];
  let zp = 0;
  for (let i = 0; i <= N; i++) {
    const u = u0 + ((u1 - u0) * i) / N, m = t ? Math.max(0.85, Math.min(1.25, 1 + lerp(b, u) - lerp(t, u))) : 1, z = 1.35 * qh * (1 - 1 / m);
    us.push(u);
    if (i) s.push(s[i - 1] + Math.hypot((qw * (u1 - u0)) / N, Math.max(-1.2, Math.min(1.2, (z - zp) / ((qw * (u1 - u0)) / N))) * ((qw * (u1 - u0)) / N)));
    zp = z;
  }
  const L = s[N];
  return { width: L, at(x, v) {
    const q = x * L; let i = Math.min(N - 1, Math.max(0, (x * N) | 0));
    while (i > 0 && s[i] > q) i--; while (i < N - 1 && s[i + 1] < q) i++;
    const u = us[i] + ((q - s[i]) / (s[i + 1] - s[i])) * (us[i + 1] - us[i]), a = t ? lerp(t, u) : 0, c = b ? lerp(b, u) : 0;
    return proj(quad, u, a + v * (1 + c - a));
  } };
}

// Aplica um mapa suave (calculado em malha) à imagem colorida.
export function remap(src, sw, sh, W, H, at, step = 12) {
  const nx = Math.ceil(W / step), ny = Math.ceil(H / step), X = new Float32Array((nx + 1) * (ny + 1)), Y = new Float32Array(X.length), out = new Uint8ClampedArray(W * H * 4);
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const p = at((i * step) / W, (j * step) / H), k = j * (nx + 1) + i; X[k] = p[0]; Y[k] = p[1]; }
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / step, j = Math.min(ny - 1, v | 0), f = v - j;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / step, i = Math.min(nx - 1, u | 0), e = u - i, k = j * (nx + 1) + i, n = k + nx + 1;
      const px = (X[k] * (1 - e) + X[k + 1] * e) * (1 - f) + (X[n] * (1 - e) + X[n + 1] * e) * f - 0.5, py = (Y[k] * (1 - e) + Y[k + 1] * e) * (1 - f) + (Y[n] * (1 - e) + Y[n + 1] * e) * f - 0.5;
      const sx = Math.max(0, Math.min(sw - 1.001, px)), sy = Math.max(0, Math.min(sh - 1.001, py)), ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, p = (iy * sw + ix) * 4, r = p + sw * 4, o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = (src[p + c] * (1 - fx) + src[p + 4 + c] * fx) * (1 - fy) + (src[r + c] * (1 - fx) + src[r + 4 + c] * fx) * fy;
      out[o + 3] = 255;
    }
  }
  return out;
}

/* ---------- linhas de leitura ---------- */

// Centro de cada linha de texto em faixas verticais, ligado de faixa em faixa.
export function traces(g) {
  const s = Math.min(1, 900 / g.w), t = s < 1 ? resize(g, Math.round(g.w * s), Math.round(g.h * s)) : g, { w, h, d } = t, C = 16, cw = Math.ceil(w / C), ch = Math.ceil(h / C), bg = new Float32Array(cw * ch);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const v = []; for (let y = Math.max(0, j * C - C); y < Math.min(h, j * C + 2 * C); y += 3) for (let x = Math.max(0, i * C - C); x < Math.min(w, i * C + 2 * C); x += 3) v.push(d[y * w + x]); v.sort((a, b) => a - b); bg[j * cw + i] = v[(v.length * 0.85) | 0]; }
  const ink = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = bg[((y / C) | 0) * cw + ((x / C) | 0)], v = b - d[y * w + x]; ink[y * w + x] = v > Math.max(16, 0.16 * b) ? Math.min(1, v / (0.5 * b)) : 0; }
  // Altura típica das letras: autocorrelação simples do tamanho dos trechos verticais de tinta.
  const S = Math.max(14, Math.round(w / 48)), n = Math.floor(w / S), col = [];
  for (let k = 0; k < n; k++) { const p = new Float32Array(h); for (let y = 0; y < h; y++) { let v = 0; for (let x = k * S; x < (k + 1) * S; x++) v += ink[y * w + x]; p[y] = v / S; } col.push(p); }
  const runs = [];
  for (const p of col) { let a = -1; for (let y = 0; y <= h; y++) { const on = y < h && p[y] > 0.06; if (on && a < 0) a = y; if (!on && a >= 0) { if (y - a > 3 && y - a < h * 0.05) runs.push(y - a); a = -1; } } }
  if (runs.length < 20) return { lines: [], w, h, s, xh: 0 };
  const xh = Math.max(5, median(runs) * 0.75), peaks = col.map((p) => {
    const q = new Float32Array(h), r = Math.max(1, Math.round(xh * 0.45)), o = [];
    let v = 0; for (let y = -r; y < h; y++) { if (y + r < h) v += p[y + r]; if (y - r - 1 >= 0) v -= p[y - r - 1]; if (y >= 0) q[y] = v / (2 * r + 1); }
    for (let y = 2; y < h - 2; y++) if (q[y] > 0.07 && q[y] >= q[y - 1] && q[y] > q[y + 1]) {
      let a = 0, b = 0; for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { a += p[k] * k; b += p[k]; }
      const c = b ? a / b : y, l = o[o.length - 1]; if (l && c - l.y < 0.9 * xh) { if (q[y] > l.q) { l.y = c; l.q = q[y]; } } else o.push({ y: c, q: q[y] });
    }
    return o;
  });
  const lines = [], live = [];
  peaks.forEach((o, k) => {
    const used = new Set();
    for (const L of live) {
      if (k - L.k > 5) continue;
      const P = L.p, m = P.length, sl = m > 3 ? (P[m - 1][1] - P[Math.max(0, m - 6)][1]) / (P[m - 1][0] - P[Math.max(0, m - 6)][0]) : 0, x = (k + 0.5) * S, y = P[m - 1][1] + sl * (x - P[m - 1][0]);
      let b = null; for (const q of o) if (!used.has(q) && Math.abs(q.y - y) < 0.62 * xh * (1 + 0.2 * (k - L.k - 1)) && (!b || Math.abs(q.y - y) < Math.abs(b.y - y))) b = q;
      if (b) { used.add(b); P.push([x, b.y]); L.k = k; }
    }
    for (const q of o) if (!used.has(q)) { const L = { k, p: [[(k + 0.5) * S, q.y]] }; live.push(L); lines.push(L); }
  });
  return { lines: lines.map((l) => l.p).filter((p) => p.length > 5 && p[p.length - 1][0] - p[0][0] > 0.16 * w), w, h, s, xh };
}

function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]]; for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } }
  const x = new Array(n); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; } return x;
}

// Superfície de desvio D(x, y) que deixa todas as linhas de leitura retas. null: nada a corrigir ou sem base para isso.
export function lineField(g, fine) {
  const { lines, w, h, xh } = traces(g);
  if (lines.length < 2) return null;
  const span = (Math.max(...lines.map((l) => l[l.length - 1][0])) - Math.min(...lines.map((l) => l[0][0]))) / w, many = lines.length >= 6 && span > 0.5;
  const px = (x) => { const u = (2 * x) / w - 1; return many ? (fine ? [u, u * u, u ** 3, u ** 4, u ** 5, u ** 6, u ** 7] : [u, u * u, u ** 3, u ** 4]) : span > 0.4 ? [u, u * u] : [u]; }, two = lines.length >= 4 && Math.max(...lines.map((l) => l[0][1])) - Math.min(...lines.map((l) => l[0][1])) > 0.25 * h;
  const basis = (x, y) => { const a = px(x), v = (2 * y) / h - 1; return two ? [...a, ...a.map((k) => k * v)] : a; };
  const R = lines.map((l) => { const yc = median(l.map((p) => p[1])); return { yc, p: l.map((p) => ({ y: p[1], f: basis(p[0], yc), k: 1 })) }; });
  const n = R[0].p[0].f.length;
  let K = null;
  const res = () => { for (const l of R) { const e = l.p.map((p) => p.y - (K ? p.f.reduce((s, v, i) => s + v * K[i], 0) : 0)), m = median(e); l.p.forEach((p, i) => { p.e = e[i] - m; }); } return Math.sqrt(R.reduce((s, l) => s + l.p.reduce((a, p) => a + Math.min(p.e * p.e, xh * xh), 0), 0) / R.reduce((s, l) => s + l.p.length, 0)); };
  const before = res();
  for (let it = 0; it < 12; it++) {
    const A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    for (const l of R) {
      const W = l.p.reduce((s, p) => s + p.k, 0), mf = new Array(n).fill(0); let my = 0;
      for (const p of l.p) { my += (p.k * p.y) / W; p.f.forEach((v, i) => { mf[i] += (p.k * v) / W; }); }
      for (const p of l.p) for (let i = 0; i < n; i++) { const a = p.f[i] - mf[i]; b[i] += p.k * a * (p.y - my); for (let j = 0; j < n; j++) A[i][j] += p.k * a * (p.f[j] - mf[j]); }
    }
    for (let i = 0; i < n; i++) A[i][i] += 0.02 * R.length * (1 + (i % px(0).length)) ;
    K = solve(A, b); res();
    const c = Math.max(0.6, 0.12 * xh); for (const l of R) for (const p of l.p) p.k = 1 / (1 + (p.e / c) ** 2);
  }
  const after = res();
  let amp = 0; for (let x = 0; x <= w; x += w / 10) for (const y of [0, h / 2, h]) amp = Math.max(amp, Math.abs(basis(x, y).reduce((s, v, i) => s + v * K[i], 0)));
  if (after > 0.88 * before || before < (fine ? 0.09 : 0.05) * xh || amp > 0.14 * h) return null;
  return { D: (x, y) => basis(x * w, y * h).reduce((s, v, i) => s + v * K[i], 0) / h, before, after, xh, n: lines.length, amp: amp / h };
}

// Endireita as linhas em duas passadas (a segunda pega a curva forte junto da dobra), com uma única reamostragem. null: já está reta.
export function dewarp(p) {
  const { d, w, h } = p, maps = [];
  let out = null;
  for (const fine of [false, true]) {
    const q = out || p, f = lineField(fromRGBA(q.d, w, h), fine);
    if (!f) { if (fine) break; continue; }
    maps.push(f.D);
    out = { d: remap(d, w, h, w, h, (x, y) => { let v = y; for (let i = maps.length - 1; i >= 0; i--) v += maps[i](x, v); return [x * w, v * h]; }), w, h };
  }
  return out && { ...out, map: (x, y) => { let v = y; for (let i = maps.length - 1; i >= 0; i--) v += maps[i](x, v); return v; } };
}
