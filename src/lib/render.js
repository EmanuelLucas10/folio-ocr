// Página recriada: cada palavra na posição medida na foto.
import { metrics, css } from './fonts.js';
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Posições de desenho das palavras de uma linha: { t, x, k (escala horizontal), b, i, w }.
export function placed(l) {
  const wide = (w) => { const m = metrics(w.t, l.fam, w.b ?? l.bold, w.i ?? l.italic); return (w.x1 - w.x0) / Math.max(0.01, (m.r - m.l) * l.size); };
  const ks = l.words.filter((w) => w.t.length > 2).map(wide).sort((a, b) => a - b), mid = ks[ks.length >> 1];
  return l.words.map((w) => {
    const b = w.b ?? l.bold, i = w.i ?? l.italic, m = metrics(w.t, l.fam, b, i), ink = Math.max(0.01, (m.r - m.l) * l.size);
    // Palavras de uma ou duas letras seguem a largura média da linha: a medida delas oscila demais.
    const k = Math.max(0.6, Math.min(1.7, w.t.length < 3 && mid ? mid : (w.x1 - w.x0) / ink));
    return { t: w.t, x: (w.x0 + w.x1) / 2 - ((m.l + m.r) / 2) * l.size * k, k, b: !!b, i: !!i, w };
  });
}
export const topOf = (l) => { const m = metrics('x', l.fam, l.bold, l.italic); return l.base - (l.size * (1 + m.fa - m.fd)) / 2; };

// Troca o texto da linha; mantém as posições quando o número de palavras não muda.
export function setText(l, text) {
  const ts = text.trim().split(/\s+/).filter(Boolean), old = l.words;
  l.text = ts.join(' ');
  if (ts.length === old.length) { l.words = ts.map((t, i) => (t === old[i].t ? old[i] : { t, x0: old[i].x0, x1: old[i].x1, c: 1, b: old[i].b, i: old[i].i })); return l; }
  const x0 = old[0]?.x0 ?? l.box[0], x1 = old[old.length - 1]?.x1 ?? l.box[2];
  const W = ts.map((t) => metrics(t, l.fam, l.bold, l.italic).w), sp = metrics('n n', l.fam).w - 2 * metrics('n', l.fam).w;
  const tot = W.reduce((a, b) => a + b, 0) + sp * Math.max(0, ts.length - 1), k = tot ? (x1 - x0) / tot : 1;
  let x = x0;
  l.words = ts.map((t, i) => { const w = { t, x0: x, x1: x + W[i] * k, c: 1 }; x = w.x1 + sp * k; return w; });
  return l;
}
export const doubtful = (r) => (r ? r.lines.filter((l) => !l.hidden && (l.q || l.words.some((w) => w.q))) : []);

const n = (v) => Math.round(v * 100) / 100;
const vector = (g, i) => `<div class="g" data-g="${i}" style="left:${g.box[0]}px;top:${g.box[1]}px;width:${g.box[2] - g.box[0]}px;height:${g.box[3] - g.box[1]}px">${g.shapes.map((s) => `<i style="left:${n(s.b[0] - g.box[0])}px;top:${n(s.b[1] - g.box[1])}px;width:${n(s.b[2] - s.b[0])}px;height:${n(s.b[3] - s.b[1])}px;background:${s.c}"></i>`).join('')}</div>`;
// url(blob, id) devolve o endereço da figura. Usado na tela e no EPUB de layout fixo.
export function pageHtml(r, view, url, image) {
  const fac = view === 'facsimile', o = [];
  if (fac) o.push(`<img class="pg" src="${url(image, 'page')}" alt="" style="left:0;top:0;width:${r.w}px;height:${r.h}px"/>`);
  else r.graphics.forEach((g, i) => o.push(g.shapes ? vector(g, i) : `<img class="g" data-g="${i}" src="${url(g.blob, 'g' + i)}" alt="${g.photo ? 'Figura' : ''}" style="left:${g.box[0]}px;top:${g.box[1]}px;width:${g.box[2] - g.box[0]}px;height:${g.box[3] - g.box[1]}px"/>`));
  for (const l of r.lines) {
    const ghost = fac || l.hidden, q = l.q || l.words.some((w) => w.q);
    if (l.math && l.crop) {
      const m = l.img || l.crop, b = m.box, st = `left:${b[0]}px;top:${b[1]}px;width:${b[2] - b[0]}px;height:${b[3] - b[1]}px`;
      o.push(fac ? `<div class="l m ghost" data-l="${l.id}" style="${st}"></div>` : `<img class="l m${q ? ' q' : ''}" data-l="${l.id}" src="${url(m.blob, 'm' + l.id)}" alt="${esc(l.text)}" style="${st}"/>`);
      continue;
    }
    const ws = placed(l).map((p) => {
      const s = `left:${n(p.x)}px;${Math.abs(p.k - 1) > 0.004 ? `transform:scaleX(${n(p.k * 100) / 100});` : ''}${p.b !== !!l.bold ? `font-weight:${p.b ? 700 : 400};` : ''}${p.i !== !!l.italic ? `font-style:${p.i ? 'italic' : 'normal'};` : ''}`;
      return `<span${p.w.q ? ' class="q"' : ''} style="${s}">${esc(p.t)} </span>`;
    }).join('');
    o.push(`<div class="l${ghost ? ' ghost' : ''}${l.q ? ' q' : ''}" data-l="${l.id}" style="top:${n(topOf(l))}px;font:${l.italic ? 'italic ' : ''}${l.bold ? '700 ' : ''}${l.size}px/1 '${css(l.fam)}','fo-fallback',serif;color:${l.color || '#1a1a1a'}">${ws}</div>`);
  }
  return o.join('\n');
}
export const PAGE_CSS = `.page{position:relative;overflow:hidden;background:#fff}.page img{position:absolute;display:block;max-width:none}.page .g,.page .g i{position:absolute;display:block}.page .l{position:absolute;left:0;height:1em;white-space:pre}.page .l span{position:absolute;top:0;transform-origin:0 0;white-space:pre}.page .ghost,.page .ghost span{color:transparent!important}`;

export const pageNumber = (r) => {
  for (const b of r.blocks) if (b.label === 'Page-Footer' || b.label === 'Page-Header') for (const id of b.lines) {
    const m = r.lines.find((l) => l.id === id)?.text.match(/^[\s\-–—|]*(\d{1,4}|[ivxlc]{1,7})[\s\-–—|]*$/i);
    if (m) return m[1];
  }
  return '';
};
