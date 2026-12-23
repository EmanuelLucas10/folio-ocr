// Página refeita do zero: fórmulas compostas de novo, texto alinhado e desenho da página sem a foto.
import { metrics, fontCss, FAMILIES, sizeLines } from './fonts.js';
import { placed } from './render.js';
import { align } from '../export/common.js';

/* ---------- fórmulas ---------- */
let katex;
const kat = () => (katex ||= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => m.default).catch((e) => { katex = null; throw e; }));
const lit = (s) => s.replace(/[\\{}$&#^_%~]/g, (c) => ({ '\\': '\\textbackslash ', '^': '\\textasciicircum ', '~': '\\textasciitilde ' })[c] || '\\' + c);

// Compõe a fórmula e devolve os comandos de desenho, na escala de 100 px por em.
async function compose(text) {
  const K = await kat(), seg = text.includes('$') ? text.split('$') : ['', text], one = seg.filter((s) => s.trim()).length === 1;
  const tex = seg.map((s, i) => (i % 2 ? s : s && `\\text{${lit(s)}}`)).join(''), el = document.createElement('div');
  el.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;font-size:100px;line-height:1.2;white-space:nowrap;width:max-content;contain:layout';
  el.innerHTML = K.renderToString(tex, { output: 'html', throwOnError: true, strict: 'ignore', displayMode: one });
  el.querySelectorAll('.katex').forEach((k) => { k.style.fontSize = '100px'; });
  document.body.append(el);
  try {
    const need = new Set();
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), texts = [];
    for (let n; (n = nodes.nextNode());) { const t = n.data.replace(/[\u200b\u2060\ufeff]/g, ''); if (!t.trim()) continue; const c = getComputedStyle(n.parentElement), f = `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; need.add(f); texts.push([n, t, f]); }
    await Promise.all([...need].map((f) => document.fonts.load(f, 'x')));
    const o = el.getBoundingClientRect(), ops = [], cx = document.createElement('canvas').getContext('2d');
    for (const [n, t, f] of texts) {
      const g = document.createRange(); g.selectNodeContents(n);
      const r = g.getBoundingClientRect(); cx.font = f;
      const m = cx.measureText(t), k = r.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
      ops.push({ t, f, x: r.left - o.left, y: r.top - o.top + m.fontBoundingBoxAscent * k });
    }
    for (const e of el.querySelectorAll('*')) {
      if (e.tagName.toLowerCase() === 'svg') {
        const tail = (e.closest('.hide-tail') || e).getBoundingClientRect();
        for (const p of e.querySelectorAll('path')) { const c = p.getScreenCTM(); ops.push({ d: p.getAttribute('d'), m: [c.a, c.b, c.c, c.d, c.e - o.left, c.f - o.top], clip: [tail.left - o.left, tail.top - o.top - 50, tail.width, tail.height + 100] }); }
        continue;
      }
      if (e.closest('svg')) continue;
      const c = getComputedStyle(e), r = e.getBoundingClientRect(), x = r.left - o.left, y = r.top - o.top, b = parseFloat(c.borderBottomWidth), s = parseFloat(c.borderRightWidth), u = parseFloat(c.borderTopWidth), l = parseFloat(c.borderLeftWidth);
      if (b && c.borderBottomStyle !== 'none') ops.push({ r: [x, y + r.height - b, r.width, b] });
      if (u && c.borderTopStyle !== 'none') ops.push({ r: [x, y, r.width, u] });
      if (s && c.borderRightStyle !== 'none') ops.push({ r: [x + r.width - s, y, s, r.height] });
      if (l && c.borderLeftStyle !== 'none') ops.push({ r: [x, y, l, r.height] });
    }
    return { ops, w: o.width, h: o.height };
  } finally { el.remove(); }
}
function draw(c, ops, k, x, y, color) {
  c.fillStyle = color;
  for (const p of ops) {
    c.save(); c.setTransform(k, 0, 0, k, x, y);
    if (p.t) { c.font = p.f; c.fillText(p.t, p.x, p.y); }
    else if (p.r) c.fillRect(...p.r);
    else { c.beginPath(); c.rect(...p.clip); c.clip(); c.transform(...p.m); c.fill(new Path2D(p.d)); }
    c.restore();
  }
}
// Semelhança entre a fórmula composta e a da página: leitura errada não pode tomar o lugar da original.
async function alike(o, box, crop) {
  const b = crop.box, H = 32, W = Math.max(8, Math.min(400, Math.round((H * (b[2] - b[0])) / (b[3] - b[1])))), k = W / (b[2] - b[0]), q = H / (b[3] - b[1]);
  const map = (img, x) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, (x[0] - b[0]) * k, (x[1] - b[1]) * q, (x[2] - x[0]) * k, (x[3] - x[1]) * q); const d = g.getImageData(0, 0, W, H).data, a = new Float32Array(W * H); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]; const s = a.slice(); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (x + i >= 0 && y + j >= 0 && x + i < W && y + j < H) v += a[(y + j) * W + x + i]; s[y * W + x] = v; } return s; };
  const bmp = await createImageBitmap(crop.blob), A = map(o, box), B = map(bmp, b), n = A.length; bmp.close();
  let best = -1;
  for (let dy = -2; dy < 3; dy++) for (let dx = -3; dx < 4; dx++) { let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = A[y * W + x], r = x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H ? B[(y + dy) * W + x + dx] : 0; sa += p; sb += r; aa += p * p; bb += r * r; ab += p * r; } best = Math.max(best, (ab - (sa * sb) / n) / Math.sqrt(Math.max(1, (aa - (sa * sa) / n) * (bb - (sb * sb) / n)))); }
  return best;
}
// Imagem nítida da fórmula, na caixa da original. null: o código lido não forma uma fórmula parecida com a da página.
export async function mathImage(l) {
  if (!l.crop) return null;
  try {
    const { ops, w, h } = await compose(l.text);
    const M = 100, t = document.createElement('canvas'), k0 = Math.min(1, 1400 / (w + 2 * M)); t.width = Math.ceil((w + 2 * M) * k0); t.height = Math.ceil((h + 2 * M) * k0);
    const c = t.getContext('2d', { willReadFrequently: true }); draw(c, ops, k0, M * k0, M * k0, '#000');
    const d = c.getImageData(0, 0, t.width, t.height).data; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let i = 3, n = 0; i < d.length; i += 4, n++) if (d[i] > 60) { const x = n % t.width, y = (n / t.width) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
    if (x1 < 0) return null;
    const iw = (x1 - x0) / k0, ih = (y1 - y0) / k0, b = l.box, bw = b[2] - b[0], bh = b[3] - b[1], off = Math.abs(Math.log((bw / bh) / (iw / ih)));
    if (!l.redo && off > 0.75) return null; // leitura claramente errada: fica o recorte limpo, marcado para revisão
    const s = Math.min(bw / iw, bh / ih), z = Math.min(4, 2400 / Math.max(bw, bh), Math.max(2, 160 / bh)), box = [b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2], o = document.createElement('canvas');
    o.width = Math.ceil((bw + 4) * z); o.height = Math.ceil((bh + 4) * z);
    draw(o.getContext('2d'), ops, s * z, ((bw + 4) / 2 - ((x0 + x1) / 2 / k0 - M) * s) * z, ((bh + 4) / 2 - ((y0 + y1) / 2 / k0 - M) * s) * z, l.color && !l.dark ? l.color : '#1a1a1a');
    if (!l.redo) { const v = await alike(o, box, l.crop); if (globalThis.FOLIO_LOG) console.debug('formula', v.toFixed(3), l.text); if (v < 0.6) return null; }
    return { box, blob: await new Promise((r) => o.toBlob(r, 'image/png')) };
  } catch (e) { console.warn('Fórmula não composta', l.text, e.message); return null; }
}

/* ---------- alinhamento ---------- */
const blank = (f) => metrics('n n', f).w - 2 * metrics('n', f).w;
const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0);
// Foto de livro deixa margens, linhas de base e espaços tremidos. Aqui o texto volta à grade regular da página.
export function tidy(lines, blocks, w) {
  const by = new Map(lines.map((l) => [l.id, l])), sets = [];
  for (const b of blocks) {
    if (b.table || b.label === 'Equation') continue;
    const ls = b.lines.map((id) => by.get(id)).filter((l) => l && !l.math && !l.hidden && l.words.length && l.size);
    if (!ls.length || ls.some((l) => l.words.some((x, i) => i && x.x0 - l.words[i - 1].x1 > 1.6 * l.size))) continue;
    for (const c of ls.reduce((o, l) => { const p = o.at(-1); if (p && l.base > p.at(-1).base + 0.5 * l.size) p.push(l); else o.push([l]); return o; }, [])) sets.push({ c, al: align(c, w), s: med(c.map((l) => l.size)) });
  }
  const X = (l) => [l.words[0].x0, l.words.at(-1).x1], near = (v, all, tol) => { const o = all.filter((q) => Math.abs(q.v - v) < tol); const n = o.reduce((s, q) => s + q.n, 0); return n ? o.reduce((s, q) => s + q.v * q.n, 0) / n : v; };
  // Margens da página: as posições em que muitas linhas começam e terminam.
  const group = (vals, tol) => { const s = vals.slice().sort((a, b) => a - b), o = []; for (const v of s) { const g = o.at(-1); if (g && v - g.at(-1) < tol) g.push(v); else o.push([v]); } return o.filter((g) => g.length > 1).map((g) => ({ v: med(g), n: g.length })); };
  const body = sets.filter((q) => q.al !== 'center'), sz = med(body.flatMap((q) => q.c.map(() => q.s))) || 20, Ls = group(body.flatMap((q) => q.c.map((l) => X(l)[0])), 0.3 * sz), Rs = group(body.flatMap((q) => q.c.map((l) => X(l)[1])), 0.3 * sz);
  const edge = (v, G) => { const g = G.filter((q) => Math.abs(q.v - v) < 0.8 * sz).sort((a, b) => b.n / (1 + Math.abs(b.v - v) / sz) - a.n / (1 + Math.abs(a.v - v) / sz))[0]; return g ? g.v : v; };
  for (const { c, al, s } of sets) {
    const nat = c.map((l) => l.words.map((x) => { const m = metrics(x.t, l.fam, x.b ?? l.bold, x.i ?? l.italic); return { m, w: (m.r - m.l) * l.size }; }));
    const K = Math.max(0.78, Math.min(1.3, med(c.map((l, i) => l.words.reduce((a, x) => a + x.x1 - x.x0, 0) / Math.max(1, nat[i].reduce((a, n) => a + n.w, 0)))) || 1));
    const mid = al === 'center' ? med(c.map((l) => (X(l)[0] + X(l)[1]) / 2)) : 0;
    c.forEach((l, i) => {
      let [x0, x1] = X(l), full = false; const n = l.words.length, sum = nat[i].reduce((a, q) => a + q.w, 0);
      if (al === 'center') { const d = mid - (x0 + x1) / 2; if (Math.abs(d) < 0.6 * s) { x0 += d; x1 += d; } }
      else { x0 = edge(x0, Ls); const r = edge(x1, Rs); full = r !== x1 || Rs.some((q) => q.v === x1); x1 = r; }
      // Espaço natural da fonte entre cada par de palavras; o que sobra da justificação é dividido por igual.
      const sp = l.words.map((q, j) => (j ? (nat[i][j - 1].m.w - nat[i][j - 1].m.r + nat[i][j].m.l + blank(l.fam)) * l.size : 0)), all = sum + sp.reduce((a, v) => a + v, 0);
      if (!(all > 0)) return;
      let k = K, gap = n > 1 ? (x1 - x0 - all * k) / (n - 1) : 0;
      if (n < 2) k = al === 'center' || full ? (x1 - x0) / all : K;
      else if (al === 'center' || (!full && Math.abs(all * K - (x1 - x0)) < 0.08 * (x1 - x0))) { gap = 0; if (al === 'center') { k = Math.abs(all * K / (x1 - x0) - 1) < 0.06 ? K : (x1 - x0) / all; x0 = (x0 + x1 - all * k) / 2; } }
      else if (gap < -0.03 * l.size || gap > 0.45 * l.size) { k = (x1 - x0) / all; gap = 0; }
      if (!(k > 0.6 && k < 1.7)) return;
      let x = x0;
      l.words.forEach((q, j) => { if (j) x += sp[j] * k + gap; q.x0 = x; x += nat[i][j].w * k; q.x1 = x; });
    });
    // Linhas de base: retas e com o mesmo intervalo dentro do parágrafo.
    const lead = med(c.slice(1).map((l, i) => l.base - c[i].base));
    for (let i = 0; i < c.length;) {
      let j = i + 1; while (j < c.length && Math.abs(c[j].base - c[j - 1].base - lead) < 0.22 * s) j++;
      const r = c.slice(i, j), n = r.length;
      if (n > 2) { const mi = (n - 1) / 2, mb = r.reduce((a, l) => a + l.base, 0) / n, sl = r.reduce((a, l, q) => a + (q - mi) * (l.base - mb), 0) / r.reduce((a, l, q) => a + (q - mi) ** 2, 0); r.forEach((l, q) => { l.base = Math.round((mb + sl * (q - mi)) * 10) / 10; }); }
      i = j;
    }
  }
}

/* ---------- desenho ---------- */
export function shapeBlob(g, z = 3) {
  const c = document.createElement('canvas'), W = Math.max(1, g.box[2] - g.box[0]), H = Math.max(1, g.box[3] - g.box[1]); z = Math.min(z, 3000 / Math.max(W, H));
  c.width = Math.ceil(W * z); c.height = Math.ceil(H * z); const x = c.getContext('2d');
  for (const s of g.shapes) { x.fillStyle = s.c; x.fillRect((s.b[0] - g.box[0]) * z, (s.b[1] - g.box[1]) * z, (s.b[2] - s.b[0]) * z, (s.b[3] - s.b[1]) * z); }
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
// A página recriada como imagem: miniaturas e capa do e-book.
export async function raster(r, max, q = 0.85) {
  const k = max / Math.max(r.w, r.h), c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = Math.round(r.w * k); c.height = Math.round(r.h * k); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
  const pic = async (blob, b) => { const i = await createImageBitmap(blob); x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(i, b[0] * k, b[1] * k, (b[2] - b[0]) * k, (b[3] - b[1]) * k); i.close(); };
  for (const g of r.graphics) if (g.shapes) { x.setTransform(k, 0, 0, k, 0, 0); for (const s of g.shapes) { x.fillStyle = s.c; x.fillRect(s.b[0], s.b[1], s.b[2] - s.b[0], s.b[3] - s.b[1]); } } else await pic(g.blob, g.box);
  for (const l of r.lines) {
    if (l.hidden) continue;
    if (l.math && l.crop) { const m = l.img || l.crop; await pic(m.blob, m.box); continue; }
    x.fillStyle = l.color || '#1a1a1a';
    for (const p of placed(l)) { x.setTransform(k * p.k, 0, 0, k, p.x * k, l.base * k); x.font = fontCss(l.size, l.fam, p.b, p.i); x.fillText(p.t, 0, 0); }
  }
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
}

/* ---------- uma só fonte no livro ---------- */
// A foto de uma página pode confundir fontes parecidas; o livro inteiro, somado, decide melhor.
export function harmonize(pages) {
  const ps = pages.filter((p) => !p.cover && !p.edited && p.result?.fonts && p.src !== 0);
  if (ps.length < 2) return [];
  const sum = {}; for (const p of ps) for (const { id } of FAMILIES) sum[id] = (sum[id] || 0) + (p.result.fonts.by[id] ?? -1);
  const best = Object.entries(sum).sort((a, b) => b[1] - a[1])[0][0], out = [];
  for (const p of ps) {
    const f = p.result.fonts;
    if (f.main === best || f.by[f.main] - (f.by[best] ?? -9) > 0.08) continue;
    const r = structuredClone(p.result);
    for (const l of r.lines) if (l.fam === f.main) l.fam = best;
    r.fonts.main = best; sizeLines(r.lines, r.blocks); if (r.tidy) tidy(r.lines, r.blocks, r.w);
    out.push({ ...p, result: r });
  }
  return out;
}
