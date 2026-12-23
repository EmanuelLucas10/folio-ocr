// Operações de imagem em tons de cinza: { d: Uint8Array, w, h }.

export const gray = (w, h, fill) => {
  const d = new Uint8Array(w * h);
  if (fill) d.fill(fill);
  return { d, w, h };
};

export function fromRGBA(rgba, w, h) {
  const d = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < d.length; i++, j += 4)
    d[i] = (rgba[j] * 4899 + rgba[j + 1] * 9617 + rgba[j + 2] * 1868 + 8192) >> 14;
  return { d, w, h };
}

// Pesos de redimensionamento em um eixo. area: média da área coberta (INTER_AREA).
function weights(n, m, area) {
  const s = n / m;
  const start = new Int32Array(m), len = new Int32Array(m), all = [];
  let off = 0;
  const offs = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    offs[i] = off;
    if (area && s > 1) {
      const a = i * s, b = Math.min(n, a + s);
      const i0 = Math.floor(a + 1e-9), i1 = Math.min(n, Math.ceil(b - 1e-9));
      start[i] = i0;
      len[i] = i1 - i0;
      for (let k = i0; k < i1; k++) all.push((Math.min(b, k + 1) - Math.max(a, k)) / (b - a));
      off += i1 - i0;
    } else {
      const c = (i + 0.5) * s - 0.5;
      let i0 = Math.floor(c), f = c - i0;
      if (i0 < 0) { i0 = 0; f = 0; }
      if (i0 >= n - 1) { start[i] = n - 1; len[i] = 1; all.push(1); off += 1; continue; }
      start[i] = i0; len[i] = 2;
      all.push(1 - f, f);
      off += 2;
    }
  }
  return { start, len, offs, w: Float32Array.from(all) };
}

export function resize(src, w, h, area = true) {
  if (w === src.w && h === src.h) return src;
  const X = weights(src.w, w, area), Y = weights(src.h, h, area);
  // Primeiro o eixo horizontal, só nas linhas usadas.
  const tmp = new Float32Array(w * src.h);
  for (let y = 0; y < src.h; y++) {
    const r = y * src.w, o = y * w;
    for (let x = 0; x < w; x++) {
      let v = 0;
      const s = X.start[x], f = X.offs[x];
      for (let k = 0; k < X.len[x]; k++) v += src.d[r + s + k] * X.w[f + k];
      tmp[o + x] = v;
    }
  }
  const out = gray(w, h);
  const row = new Float32Array(w);
  for (let y = 0; y < h; y++) {
    row.fill(0);
    for (let k = 0; k < Y.len[y]; k++) {
      const p = Y.w[Y.offs[y] + k], r = (Y.start[y] + k) * w;
      for (let x = 0; x < w; x++) row[x] += tmp[r + x] * p;
    }
    const o = y * w;
    for (let x = 0; x < w; x++) out.d[o + x] = row[x] + 0.5;
  }
  return out;
}

export function crop(src, x0, y0, x1, y1) {
  const w = x1 - x0, h = y1 - y0, out = gray(w, h);
  for (let y = 0; y < h; y++) out.d.set(src.d.subarray((y + y0) * src.w + x0, (y + y0) * src.w + x1), y * w);
  return out;
}

// Gira em torno do centro, sentido anti-horário, mesmo tamanho (borda replicada ou valor fixo).
export function rotate(src, deg, border = -1) {
  const { w, h, d } = src, out = gray(w, h);
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy;
      let sx = c * dx - s * dy + cx, sy = s * dx + c * dy + cy;
      if (border >= 0 && (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1)) { out.d[y * w + x] = border; continue; }
      sx = Math.max(0, Math.min(w - 1.001, sx));
      sy = Math.max(0, Math.min(h - 1.001, sy));
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, p = y0 * w + x0;
      out.d[y * w + x] =
        (d[p] * (1 - fx) + d[p + 1] * fx) * (1 - fy) + (d[p + w] * (1 - fx) + d[p + w + 1] * fx) * fy + 0.5;
    }
  return out;
}

// k quartos de volta no sentido anti-horário (como np.rot90).
export function rot90(src, k) {
  k = ((k % 4) + 4) % 4;
  if (!k) return src;
  const { w, h, d } = src;
  const out = k === 2 ? gray(w, h) : gray(h, w);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = d[y * w + x];
      if (k === 1) out.d[(w - 1 - x) * h + y] = v;
      else if (k === 2) out.d[(h - 1 - y) * w + (w - 1 - x)] = v;
      else out.d[x * h + (h - 1 - y)] = v;
    }
  return out;
}

// Componentes conexos de uma máscara. Devolve rótulos (0 = fundo) e estatísticas.
export function components(mask, w, h, eight = false) {
  const lab = new Int32Array(w * h), parent = [0];
  const find = (a) => {
    while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
    return a;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      let l = 0;
      const join = (j) => {
        const b = lab[j];
        if (!b) return;
        const r = find(b);
        if (!l) l = r;
        else if (l !== r) { const m = Math.min(l, r); parent[Math.max(l, r)] = m; l = m; }
      };
      if (x) join(i - 1);
      if (y) {
        join(i - w);
        if (eight) { if (x) join(i - w - 1); if (x < w - 1) join(i - w + 1); }
      }
      if (!l) { l = parent.length; parent.push(l); }
      lab[i] = l;
    }
  const id = new Int32Array(parent.length), stats = [null];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!lab[i]) continue;
      const r = find(lab[i]);
      if (!id[r]) { id[r] = stats.length; stats.push({ x0: x, y0: y, x1: x + 1, y1: y + 1, area: 0 }); }
      const s = stats[(lab[i] = id[r])];
      s.area++;
      if (x < s.x0) s.x0 = x;
      if (x >= s.x1) s.x1 = x + 1;
      if (y >= s.y1) s.y1 = y + 1;
    }
  return { lab, stats };
}

export function dilate(mask, w, h, rx, ry) {
  const pass = (src, n, m, step, jump, r) => {
    const out = new Uint8Array(src.length);
    for (let a = 0; a < m; a++) {
      let last = -1e9;
      for (let b = 0, i = a * jump; b < n; b++, i += step) { if (src[i]) last = b; if (b - last <= r) out[i] = 1; }
      last = 1e9;
      for (let b = n - 1, i = a * jump + b * step; b >= 0; b--, i -= step) { if (src[i]) last = b; if (last - b <= r) out[i] = 1; }
    }
    return out;
  };
  let m = rx ? pass(mask, w, h, 1, w, rx) : mask;
  if (ry) m = pass(m, h, w, w, 1, ry);
  return m;
}

export const median = (a) => {
  if (!a.length) return 0;
  const s = Float64Array.from(a).sort(), n = s.length;
  return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
