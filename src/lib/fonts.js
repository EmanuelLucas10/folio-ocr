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
// Foto borrada engorda as letras. A letra desenhada recebe o mesmo borrão antes da comparação.
let soft = 0;
const tmp = new Float32Array(400 * 40), ink = new Float32Array(400 * 40);
function blur(w, H, R) {
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -R; x < w; x++) { if (x + R < w) s += ink[y * w + x + R]; if (x - R - 1 >= 0) s -= ink[y * w + x - R - 1]; if (x >= 0) tmp[y * w + x] = s / (2 * R + 1); } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -R; y < H; y++) { if (y + R < H) s += tmp[(y + R) * w + x]; if (y - R - 1 >= 0) s -= tmp[(y - R - 1) * w + x]; if (y >= 0) ink[y * w + x] = s / (2 * R + 1); } }
}
function score(map, x0, x1, text, m0, f, b, i) {
  const H = map.h, w = Math.min(400, x1 - x0), m = metrics(text, f, b, i), S = H / (m0.a + m0.d), nat = (m.r - m.l) * S;
  if (w < 6 || nat < 4) return null;
  const k = w / nat;
  c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, 400, 40);
  c2.setTransform(k, 0, 0, 1, 0, 0); c2.font = fontCss(S, f, b, i); c2.fillText(text, -m.l * S, m0.a * S);
  const d = c2.getImageData(0, 0, w, H).data;
  for (let k = 0, n = w * H; k < n; k++) ink[k] = d[k * 4 + 3];
  if (soft) { blur(w, H, soft); blur(w, H, soft); }
  let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
  const n = w * H;
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const p = map.map[y * map.w + x0 + x], q = ink[y * w + x]; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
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
  // Borrão da foto: o que mais aproxima as letras desenhadas das fotografadas.
  const probe = long(plain).slice(0, 6).flatMap((l) => wordsIn(l, 3).map((o) => [l, o]));
  let top = -9, R = 0;
  for (soft = 0; soft < 5; soft++) { let v = 0; for (const [l, o] of probe) v += Math.max(...['tinos', 'eb-garamond', 'arimo'].map((f) => score(o.m, o.x0, o.x1, o.w.t, metrics(l.text, f, 0, 0), f, 0, 0) ?? -1)); if (v > top + 0.004 * probe.length) { top = v; R = soft; } }
  soft = R;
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
  // O corpo do texto é a referência de peso; o quanto as medidas oscilam nele define a exigência.
  const ref = plain.length > 5 ? plain.flatMap((l) => (gain.get(l) || []).filter((g) => g.w.t.length > 3)) : [], stat = (k, lo) => { if (ref.length < 12) return [Math.min(0, lo), 0]; const m = med(ref.map((g) => g[k])); return [m, 1.48 * med(ref.map((g) => Math.abs(g[k] - m)))]; };
  const [mb, sb] = stat('b', -0.05), [mi, si] = stat('i', -0.12), tb = Math.max(0.17, 3 * sb), ti = Math.max(0.27, 3.2 * si), n = (o) => o.reduce((s, w) => s + w.t.length, 0);
  const avg = (gs, k) => gs.reduce((s, g) => s + g[k] * g.w.t.length, 0) / Math.max(1, n(gs.map((g) => g.w)));
  if (globalThis.FOLIO_LOG) console.debug('familia', main.f, main.b, main.i, 'borrao', soft, JSON.stringify(main.by), [mb, sb, mi, si].map((v) => v.toFixed(3)).join(' '));
  // Títulos de mesmo tamanho na página têm o mesmo peso.
  const heads = blocks.filter((b) => b.label === 'Section-Header').map((b) => { const ls = of(b).filter((l) => gain.has(l)); return { b, h: med(ls.map((l) => l.box[3] - l.box[1])), g: ls.flatMap((l) => gain.get(l)) }; });
  for (const b of blocks) {
    const ls = of(b).filter((l) => gain.has(l)), all = ls.flatMap((l) => gain.get(l)), head = b.label === 'Section-Header';
    // Título: o bloco inteiro tem um peso só. Tabela: o cabeçalho é comparado com o corpo.
    if (head) { const me = heads.find((q) => q.b === b), kin = heads.filter((q) => Math.abs(q.h / me.h - 1) < 0.18).flatMap((q) => q.g), v = kin.length && avg(kin, 'b') > 0.5 * Math.max(0, mb) + 0.03, t = all.length && avg(all, 'i') > mi + ti; for (const l of ls) { l.bold = v; l.italic = t; } continue; }
    if (b.table) {
      const Y = b.table.ys?.[b.table.head], top = ls.filter((l) => Y && (l.box[1] + l.box[3]) / 2 < Y - 0.2 * (l.box[3] - l.box[1])), rest = ls.filter((l) => !top.includes(l)), v = (o) => avg(o.flatMap((l) => gain.get(l)), 'b');
      const bold = top.length && rest.length && v(top) - v(rest) > 0.07;
      for (const l of ls) { l.bold = bold && top.includes(l); l.italic = false; } continue;
    }
    for (const l of ls) {
      const gs = gain.get(l), few = n(gs.map((g) => g.w)) < 8 ? 0.05 : 0;
      if (globalThis.FOLIO_LOG) console.debug('peso', gs.map((g) => `${g.w.t}:${(g.b - mb).toFixed(2)}/${(g.i - mi).toFixed(2)}`).join(' '));
      l.bold = !!gs.length && avg(gs, 'b') - mb > Math.max(0.15, 1.8 * sb) + few;
      l.italic = !!gs.length && avg(gs, 'i') - mi > Math.max(0.24, 1.8 * si) + few;
      for (const g of gs) {
        if (gs.length < 2 || g.w.t.length < 4) continue;
        const short = g.w.t.replace(/\P{L}/gu, '').length < 6 ? 0.04 : 0;
        if (l.bold ? g.b - mb < 0.4 * tb : g.b - mb > tb + short) g.w.b = !l.bold;
        if (l.italic ? g.i - mi < 0.4 * ti : g.i - mi > ti + short) g.w.i = !l.italic;
      }
    }
  }
  // Quando a maior parte da linha tem o estilo, a linha inteira tem.
  for (const [l] of gain) for (const [p, q] of [['bold', 'b'], ['italic', 'i']]) {
    if (!l[p] && n(l.words.filter((w) => w[q])) > 0.6 * n(l.words)) { l[p] = true; l.words.forEach((w) => delete w[q]); }
  }
  for (const l of lines) l.fam ||= main.f;
  sizeLines(lines, blocks);
  return { main: main.f, by: main.by || {} };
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
