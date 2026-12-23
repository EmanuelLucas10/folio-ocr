// Fontes livres do app e a escolha da mais parecida com o original.
export const FAMILIES = [
  { id: 'tinos', name: 'Tinos', like: 'Times', serif: true },
  { id: 'eb-garamond', name: 'EB Garamond', like: 'Garamond', serif: true },
  { id: 'libre-baskerville', name: 'Libre Baskerville', like: 'Baskerville', serif: true },
  { id: 'arimo', name: 'Arimo', like: 'Arial, Helvetica', serif: false },
  { id: 'source-sans-3', name: 'Source Sans 3', like: 'humanista sem serifa', serif: false },
  { id: 'cousine', name: 'Cousine', like: 'Courier, máquina de escrever', mono: true },
];
export const css = (f) => `fo-${f}`;
export const suffix = (b, i) => (b ? (i ? 'bi' : 'b') : i ? 'i' : 'r');
export const fontUrl = (f, b, i) => new URL(`fonts/${f}-${suffix(b, i)}.ttf`, document.baseURI).href;
let ready;
export const loadFonts = () => (ready ||= Promise.all([
  ...FAMILIES.flatMap(({ id }) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([b, i]) => [css(id), fontUrl(id, b, i), b, i])),
  ['fo-fallback', new URL('fonts/fallback.ttf', document.baseURI).href, 0, 0],
].map(async ([n, u, b, i]) => {
  const f = new FontFace(n, `url("${u}")`, { weight: b ? '700' : '400', style: i ? 'italic' : 'normal' });
  document.fonts.add(await f.load());
})).catch((e) => { ready = null; throw e; }));

const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
export const fontCss = (s, f, b, i) => `${i ? 'italic ' : ''}${b ? '700 ' : ''}${s}px "${css(f)}","fo-fallback"`;
const memo = new Map();
export function metrics(t, f, b, i) {
  const k = `${f}${+!!b}${+!!i}${t}`;
  let m = memo.get(k);
  if (!m) {
    if (memo.size > 60000) memo.clear();
    ctx.font = fontCss(200, f, b, i);
    const r = ctx.measureText(t);
    m = { w: r.width / 200, a: r.actualBoundingBoxAscent / 200, d: r.actualBoundingBoxDescent / 200, l: -r.actualBoundingBoxLeft / 200, r: r.actualBoundingBoxRight / 200, fa: r.fontBoundingBoxAscent / 200, fd: r.fontBoundingBoxDescent / 200 };
    memo.set(k, m);
  }
  return m;
}

const cv = document.createElement('canvas');
cv.width = 400; cv.height = 40;
const c2 = cv.getContext('2d', { willReadFrequently: true });
// Semelhança entre a palavra na foto e a mesma palavra em uma fonte, na resolução da foto.
function score(map, x0, x1, text, m0, f, b, i) {
  const H = map.h, w = Math.min(400, x1 - x0), m = metrics(text, f, b, i), S = H / (m0.a + m0.d), nat = (m.r - m.l) * S;
  if (w < 6 || nat < 4) return null;
  const k = w / nat;
  c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, 400, 40);
  c2.setTransform(k, 0, 0, 1, 0, 0); c2.font = fontCss(S, f, b, i); c2.fillText(text, -m.l * S, m0.a * S);
  const d = c2.getImageData(0, 0, w, H).data;
  let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
  const n = w * H;
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const p = map.map[y * map.w + x0 + x], q = d[(y * w + x) * 4 + 3]; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
  const ncc = (ab - (sa * sb) / n) / Math.sqrt(Math.max(1, (aa - (sa * sa) / n) * (bb - (sb * sb) / n)));
  return ncc - 0.35 * Math.abs(Math.log(k)) - 0.12 * Math.abs(Math.log((sa + 1) / (sb + 1)));
}
const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0);

export function styleLines(lines, blocks, maps) {
  const M = new Map(maps.map((m) => [m.id, m])), byId = new Map(lines.map((l) => [l.id, l]));
  const wordsIn = (l, max) => {
    const m = M.get(l.id);
    if (!m || l.math || !l.ink) return [];
    const k = m.w / (l.ink[2] - l.ink[0]);
    return l.words.filter((w) => w.exact && w.t.length > 2).sort((a, b) => b.t.length - a.t.length).slice(0, max).map((w) => ({ w, m, x0: Math.max(0, Math.round((w.x0 - l.ink[0]) * k)), x1: Math.min(m.w, Math.round((w.x1 - l.ink[0]) * k)) }));
  };
  const best = (ls, max) => {
    const set = ls.map((l) => [l, wordsIn(l, max)]).filter((x) => x[1].length), by = {};
    let top = null;
    if (set.length) for (const { id: f } of FAMILIES) for (const b of [0, 1]) for (const i of [0, 1]) {
      let v = 0;
      for (const [l, ws] of set) { const m0 = metrics(l.text, f, b, i); let s = 0, n = 0; for (const o of ws) { const q = score(o.m, o.x0, o.x1, o.w.t, m0, f, b, i); if (q !== null) { s += q * o.w.t.length; n += o.w.t.length; } } v += n ? s / n : -1; }
      v = v / set.length - 0.015 * (b + i);
      by[f] = Math.max(by[f] ?? -9, v);
      if (!top || v > top.v) top = { v, f, b, i, by };
    }
    return top;
  };
  const of = (b) => b.lines.map((id) => byId.get(id)).filter(Boolean), long = (a) => a.slice().sort((x, y) => y.text.length - x.text.length);
  const plain = blocks.filter((b) => !['Section-Header', 'Table', 'Equation'].includes(b.label)).flatMap(of);
  const main = best(long(plain).slice(0, 10), 4) || best(long(lines).slice(0, 8), 4) || { f: 'tinos', b: 0, i: 0 };
  // Quanto cada palavra ganha ao ser comparada com o negrito e com o itálico da mesma fonte.
  const gain = new Map();
  for (const b of blocks) {
    const ls = of(b), st = ['Section-Header', 'Table'].includes(b.label) ? best(long(ls).slice(0, 6), 3) : null;
    const fam = st && st.v - (st.by[main.f] ?? -9) > 0.03 ? st.f : main.f;
    for (const l of ls) {
      l.fam = fam;
      gain.set(l, wordsIn(l, 99).map((o) => { const v = (B, I) => score(o.m, o.x0, o.x1, o.w.t, metrics(l.text, fam, B, I), fam, B, I) ?? -1, z = v(0, 0); return { w: o.w, b: v(1, 0) - z, i: v(0, 1) - z }; }));
    }
  }
  // A nitidez da foto desloca todos os ganhos por igual; o corpo do texto serve de referência.
  const ref = plain.length > 5 ? plain.flatMap((l) => gain.get(l) || []) : [], mb = main.b ? 0 : Math.min(0, med(ref.map((g) => g.b)) + 0.09), mi = main.i ? 0 : Math.min(0, med(ref.map((g) => g.i)) + 0.12);
  for (const [l, gs] of gain) {
    if (!gs.length) { l.bold = !!main.b; l.italic = !!main.i; continue; }
    const mean = (k) => gs.reduce((s, g) => s + g[k], 0) / gs.length;
    if (globalThis.FOLIO_LOG) console.debug('peso', l.text, (mean('b') - mb).toFixed(3));
    l.bold = mean('b') - mb > (gs.reduce((s, g) => s + g.w.t.length, 0) < 8 ? 0.15 : 0.12); // linha curta mede com menos precisão l.italic = mean('i') - mi > 0.15;
    for (const g of gs) {
      if (gs.length < 2 || g.w.t.length < 4) continue;
      const short = g.w.t.replace(/\P{L}/gu, '').length < 6 ? 0.05 : 0;
      if (l.bold ? g.b - mb < -0.05 : g.b - mb > 0.17 + short) g.w.b = !l.bold;
      if (l.italic ? g.i - mi < -0.05 : g.i - mi > 0.15 + short) g.w.i = !l.italic;
    }
  }
  // Quando a maior parte da linha tem o estilo, a linha inteira tem.
  for (const [l] of gain) for (const [p, q] of [['bold', 'b'], ['italic', 'i']]) {
    const n = (o) => o.reduce((s, w) => s + w.t.length, 0);
    if (!l[p] && n(l.words.filter((w) => w[q])) > 0.6 * n(l.words)) { l[p] = true; l.words.forEach((w) => delete w[q]); }
  }
  for (const l of lines) l.fam ||= main.f;
  sizeLines(lines, blocks);
}

export function sizeLines(lines, blocks) {
  for (const l of lines) {
    const k = l.ink || l.box, m = metrics(l.text || 'x', l.fam, l.bold, l.italic);
    l.size = (k[3] - k[1]) / Math.max(0.2, m.a + m.d);
  }
  const text = [];
  for (const b of blocks) {
    b.ls = b.lines.map((id) => lines.find((l) => l.id === id)).filter(Boolean);
    if (!b.ls.length) continue;
    b.m = med(b.ls.map((l) => l.size));
    if (b.label === 'Text' || b.label === 'List-Group') text.push(...b.ls.map((l) => l.size));
  }
  const body = text.length ? med(text) : 0;
  for (const b of blocks) {
    const m = body && Math.abs(b.m / body - 1) < 0.07 ? body : b.m;
    for (const l of b.ls) if (Math.abs(l.size / m - 1) < 0.16) l.size = m;
    delete b.ls; delete b.m;
  }
  for (const l of lines) {
    const k = l.ink || l.box, m = metrics(l.text || 'x', l.fam, l.bold, l.italic);
    l.size = Math.round(l.size * 10) / 10;
    l.base = Math.round(((k[1] + m.a * l.size + k[3] - m.d * l.size) / 2) * 10) / 10;
  }
}
