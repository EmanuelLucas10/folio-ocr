import { FAMILIES, suffix, fontUrl } from '../lib/fonts.js';
export const CM = 72 / 2.54;
export const ptWidth = (pg, pr) => pg.pt || (pr.width || 14) * CM;
export const bytes = async (b) => new Uint8Array(await b.arrayBuffer());
export const viewOf = (pg, pr) => (pg.cover && !pg.result?.plain ? 'facsimile' : pr.view);
const hold = new Map();
export const fontBytes = async (f, s) => {
  const u = f === 'fallback' ? new URL('fonts/fallback.ttf', document.baseURI).href : fontUrl(f, s.includes('b'), s.includes('i'));
  if (!hold.has(u)) hold.set(u, fetch(u).then((r) => { if (!r.ok) throw new Error('Fonte indisponível: ' + f); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)));
  return hold.get(u);
};
// Estilos realmente usados: { 'tinos-r': ['tinos','r'], ... }
export function usedFonts(pages) {
  const o = {};
  for (const p of pages) for (const l of p.result?.lines || []) for (const w of l.words.length ? l.words : [{}]) { const s = suffix(w.b ?? l.bold, w.i ?? l.italic); o[`${l.fam}-${s}`] = [l.fam, s]; }
  return o;
}
export const familyName = (id) => FAMILIES.find((f) => f.id === id)?.name || 'Tinos';
// Imagem menor para o arquivo final não ficar enorme.
export async function shrink(blob, max = 1900, q = 0.78) {
  const b = await createImageBitmap(blob), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
}
export const breathe = () => new Promise((r) => setTimeout(r));

// Texto corrido de um bloco: junta linhas e palavras partidas. Devolve trechos { t, b, i, img }.
export function runs(ls) {
  const out = [];
  const push = (t, b, i, x) => { const p = out[out.length - 1]; if (p && !p.l && !x && p.b === b && p.i === i) p.t += t; else out.push({ t, b, i, ...x }); };
  ls.forEach((l, n) => {
    if (l.math) { push(l.text, false, false, { l }); if (n < ls.length - 1) push(' ', false, false); return; }
    const last = ls[n + 1], hy = last && !last.math && /\p{L}-$/u.test(l.text) && /^\p{Ll}/u.test(last.text);
    l.words.forEach((w, k) => { const end = k === l.words.length - 1; push((end && hy ? w.t.slice(0, -1) : w.t) + ((end && hy) || (end && !last) ? '' : ' '), !!(w.b ?? l.bold), !!(w.i ?? l.italic)); });
  });
  return out;
}
export const linesOf = (r, b) => b.lines.map((id) => r.lines.find((l) => l.id === id)).filter(Boolean);
const ITEM = /^\s*([•\-–▪◦*·→‣]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)])\s/;
export const items = (ls) => ls.reduce((o, l) => { if (!o.length || ITEM.test(l.text)) o.push([l]); else o[o.length - 1].push(l); return o; }, []);

// Um bloco de texto pode conter vários parágrafos: separa por recuo da primeira linha.
export function paragraphs(ls) {
  if (ls.length < 2) return [ls];
  const x = ls.map((l) => l.box[0]).sort((a, b) => a - b), left = x[Math.floor(x.length * 0.3)], h = ls[0].size || 20;
  return ls.reduce((o, l, i) => { if (i && l.box[0] - left > 0.8 * h && l.box[0] - left < 5 * h && ls[i - 1].box[0] - left < 0.8 * h) o.push([l]); else o[o.length - 1].push(l); return o; }, [[]]);
}
// Alinhamento provável do bloco dentro da página.
export function align(ls, w) {
  const l = ls.map((k) => k.box[0]), r = ls.map((k) => k.box[2]), h = ls[0].size || 20, sp = (a) => Math.max(...a) - Math.min(...a);
  const c = ls.map((k) => (k.box[0] + k.box[2]) / 2);
  if (sp(c) < 0.7 * h && (ls.length > 1 ? sp(l) > 0.7 * h : Math.abs(c[0] - w / 2) < 0.04 * w && l[0] > 0.2 * w)) return 'center';
  return ls.length > 2 && sp(r.slice(0, -1)) < 0.6 * h ? 'justify' : 'left';
}
