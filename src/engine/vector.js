// Redesenha fios e grades de tabela como traços retos: nada da foto fica na página.
const TH = 205;
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const tint = (c) => (Math.max(...c) - Math.min(...c) < 34 ? (Math.max(...c) < 190 ? '#1a1a1a' : hex(c.map(() => (c[0] + c[1] + c[2]) / 3))) : hex(c));

// Segue traços ao longo de um eixo, em trechos curtos, para aceitar fios que ainda estejam um pouco curvos.
function trace(at, a0, a1, b0, b1, lh, seen, text) {
  const sw = Math.max(8, Math.round(1.2 * lh)), max = 0.45 * lh + 2, cols = [];
  for (let a = a0; a + 4 < a1; a += sw) {
    const e = Math.min(a1, a + sw), segs = [];
    let run = null;
    for (let b = b0; b <= b1; b++) {
      let n = 0;
      if (b < b1) for (let k = a; k < e; k++) if (Math.min(at(k, b), b > b0 ? at(k, b - 1) : 255, b + 1 < b1 ? at(k, b + 1) : 255) < TH) n++;
      if (b < b1 && n > 0.88 * (e - a)) { if (!run) run = [b, b]; run[1] = b; }
      else if (run) {
        if (run[1] - run[0] < max) {
          let s = 0, m = 0, low = 255;
          for (let q = run[0]; q <= run[1]; q++) { let v = 0; for (let k = a; k < e; k++) v += 255 - at(k, q); v /= e - a; s += v; m += v * q; low = Math.min(low, 255 - v); }
          // Fio tem papel dos dois lados; beira de figura, não. Traço dentro de palavra é letra.
          let u = 0, d = 0; for (let k = a; k < e; k++) { u += at(k, Math.max(b0, run[0] - 3)); d += at(k, Math.min(b1 - 1, run[1] + 3)); }
          if (Math.min(u, d) / (e - a) - low > 32 && !text((a + e) / 2, m / s)) segs.push({ c: m / s + 0.5, t: s / (255 - low), lo: run[0], hi: run[1], a, e });
        }
        run = null;
      }
    }
    cols.push(segs);
  }
  const chains = [];
  for (const segs of cols) for (const s of segs) {
    const o = chains.filter((c) => { const l = c.at(-1), gap = s.a - l.e; return gap >= 0 && gap < 1.3 * sw && Math.abs(l.c - s.c) < Math.max(2.5, 0.14 * (gap + sw)); }).sort((p, q) => Math.abs(p.at(-1).c - s.c) - Math.abs(q.at(-1).c - s.c))[0];
    if (o) o.push(s); else chains.push([s]);
  }
  // Um fio que ainda ondula vem em pedaços seguidos: volta a ser um só.
  chains.sort((p, q) => p[0].a - q[0].a);
  for (let i = 0; i < chains.length; i++) for (let j = i + 1; j < chains.length; j++) { const p = chains[i].at(-1), q = chains[j][0], gap = q.a - p.e; if (gap > -1 && gap < 1.6 * sw && Math.abs(q.c - p.c) < 0.6 * lh) { chains[i].push(...chains[j]); chains.splice(j, 1); j = i; } }
  const med = (v) => v.sort((p, q) => p - q)[v.length >> 1], out = [];
  for (const c of chains) {
    let x0 = c[0].a, x1 = c.at(-1).e;
    const on = (k, s) => { for (let b = Math.max(b0, s.lo - 1); b <= Math.min(b1 - 1, s.hi + 1); b++) if (at(k, b) < TH) return true; return false; };
    while (x0 > a0 && on(x0 - 1, c[0])) x0--;
    while (x1 < a1 && on(x1, c.at(-1))) x1++;
    while (x0 < x1 && !on(x0, c[0])) x0++;
    while (x1 > x0 && !on(x1 - 1, c.at(-1))) x1--;
    if (x1 - x0 < 2.2 * lh) continue;
    for (const s of c) seen(s === c[0] ? x0 : s.a, s === c.at(-1) ? x1 : s.e, s.lo - 2, s.hi + 3);
    out.push({ c: med(c.map((s) => s.c)), t: Math.max(1, med(c.map((s) => s.t))), x0, x1 });
  }
  return out;
}

// Fios e grade dentro de uma caixa; null quando o que há ali não é feito só de traços e fundos lisos.
export function lineArt(px, g, box, lh, erase) {
  const m = Math.round(0.3 * lh) + 1, X0 = Math.max(0, box[0] - m), Y0 = Math.max(0, box[1] - m), X1 = Math.min(g.w, box[2] + m), Y1 = Math.min(g.h, box[3] + m), W = X1 - X0, H = Y1 - Y0;
  const known = new Uint8Array(W * H), fill = (x0, y0, x1, y1) => { for (let y = Math.max(0, Math.floor(y0 - Y0)); y < Math.min(H, y1 - Y0); y++) for (let x = Math.max(0, Math.floor(x0 - X0)); x < Math.min(W, x1 - X0); x++) known[y * W + x] = 1; };
  const word = (x, y) => erase.some((e) => { const p = 0.22 * (e[3] - e[1]); return x > e[0] && x < e[2] && y > e[1] + p && y < e[3] - p; });
  const hs = trace((x, y) => g.d[y * g.w + x], X0, X1, Y0, Y1, lh, (a, b, c, d) => fill(a, c, b, d), word), vs = trace((y, x) => g.d[y * g.w + x], Y0, Y1, X0, X1, lh, (a, b, c, d) => fill(c, a, d, b), (y, x) => word(x, y));
  if (!hs.length && !vs.length) return null;
  // Traços do mesmo fio partilham a posição; as pontas encostam no traço que cruzam.
  const join = (L) => { L.sort((p, q) => p.c - q.c); for (let i = 0; i < L.length;) { let j = i + 1; while (j < L.length && L[j].c - L[j - 1].c < 0.3 * lh) j++; const s = L.slice(i, j), w = s.reduce((a, l) => a + l.x1 - l.x0, 0), c = s.reduce((a, l) => a + l.c * (l.x1 - l.x0), 0) / w; s.forEach((l) => { l.c = c; }); i = j; } };
  join(hs); join(vs);
  const snap = (L, O) => { for (const l of L) for (const k of ['x0', 'x1']) { const o = O.filter((q) => l.c > q.x0 - 0.7 * lh && l.c < q.x1 + 0.7 * lh).sort((p, q) => Math.abs(p.c - l[k]) - Math.abs(q.c - l[k]))[0]; if (o && Math.abs(o.c - l[k]) < 0.7 * lh) l[k] = o.c + (k === 'x0' ? -o.t / 2 : o.t / 2); } };
  snap(hs, vs); snap(vs, hs);
  const at = (x, y) => { const p = (y * g.w + x) * 4; return [px[p], px[p + 1], px[p + 2]]; }, shapes = [];
  // Fundo das células: a cor lisa que sobra entre as letras.
  const ys = [...new Set(hs.map((l) => l.c))], xs = [...new Set(vs.map((l) => l.c))];
  if (ys.length > 1 && xs.length > 1) for (let i = 1; i < ys.length; i++) for (let j = 1; j < xs.length; j++) {
    const b = [xs[j - 1], ys[i - 1], xs[j], ys[i]], s = [];
    if (b[2] - b[0] < 8 || b[3] - b[1] < 8) continue;
    for (let y = Math.ceil(b[1] + 3); y < b[3] - 3; y += 2) for (let x = Math.ceil(b[0] + 3); x < b[2] - 3; x += 2) s.push(at(x, y));
    if (!s.length) continue;
    s.sort((p, q) => p[0] + p[1] + p[2] - q[0] - q[1] - q[2]);
    const c = s[(s.length * 0.7) | 0], even = s.filter((q) => Math.abs(q[0] - c[0]) + Math.abs(q[1] - c[1]) + Math.abs(q[2] - c[2]) < 36).length / s.length;
    if (Math.min(...c) < 232 && even > 0.6) { shapes.push({ b, c: hex(c) }); fill(...b); }
  }
  for (const e of erase) fill(...e);
  let ink = 0, rest = 0;
  for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) if (g.d[y * g.w + x] < TH) { ink++; if (!known[(y - Y0) * W + x - X0]) rest++; }
  let own = 0;
  for (const [L, v] of [[hs, 0], [vs, 1]]) for (const l of L) {
    const b = v ? [l.c - l.t / 2, l.x0, l.c + l.t / 2, l.x1] : [l.x0, l.c - l.t / 2, l.x1, l.c + l.t / 2], cs = [];
    own += (l.x1 - l.x0) * l.t;
    for (let k = 1; k < 24; k++) { const a = Math.round(l.x0 + ((l.x1 - l.x0) * k) / 24); let best = null; for (let q = Math.round(l.c - 0.25 * lh); q <= l.c + 0.25 * lh; q++) { const [x, y] = v ? [q, a] : [a, q]; if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue; const c = at(x, y), s = c[0] + c[1] + c[2]; if (!best || s < best[0]) best = [s, c]; } if (best) cs.push(best); }
    cs.sort((p, q) => p[0] - q[0]);
    // Fio fino sai cinza e largo na foto: volta a ser preto e estreito, com a mesma quantidade de tinta.
    const m = cs[cs.length >> 1]?.[1] || [26, 26, 26], col = tint(m);
    if (col === '#1a1a1a') { const t = Math.max(0.8, l.t * Math.min(1, (255 - (m[0] + m[1] + m[2]) / 3) / 215)); if (v) { b[0] = l.c - t / 2; b[2] = l.c + t / 2; } else { b[1] = l.c - t / 2; b[3] = l.c + t / 2; } }
    shapes.push({ b: b.map((n) => Math.round(n * 10) / 10), c: col });
  }
  if (rest > 0.3 * (own + rest)) return null;
  const all = [0, 1, 2, 3].map((i) => Math[i < 2 ? 'min' : 'max'](...shapes.map((s) => s.b[i])));
  return { photo: false, box: all.map((v, i) => (i < 2 ? Math.floor(v) : Math.ceil(v))), shapes, grid: hs.length > 1 && vs.length > 1 };
}
