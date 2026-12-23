import JSZip from 'jszip';
import katex from 'katex';
import { esc, pageHtml, PAGE_CSS } from '../lib/render.js';
import { raster, shapeBlob } from '../lib/clean.js';
import { css } from '../lib/fonts.js';
import { fontBytes, usedFonts, shrink, viewOf, runs, linesOf, items, paragraphs, align, breathe } from './common.js';

const face = (pg, pr) => (pg.result && viewOf(pg, pr) !== 'facsimile' ? raster(pg.result, 1600) : shrink(pg.blob, 1600));
const doc = (title, head, body, attr = '') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="pt-BR" xml:lang="pt-BR"><head><meta charset="utf-8"/><title>${esc(title)}</title>${head}</head><body${attr}>
${body}
</body></html>`;

function book(pr, fixed) {
  const z = new JSZip(), man = [], spine = [];
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const add = (path, data, type, props = '') => { z.file('OEBPS/' + path, data, /image|font/.test(type) ? { compression: 'STORE' } : { compression: 'DEFLATE' }); man.push(`<item id="i${man.length}" href="${path}" media-type="${type}"${props ? ` properties="${props}"` : ''}/>`); return `i${man.length - 1}`; };
  const xhtml = (path, data, props) => spine.push(`<itemref idref="${add(path, data, 'application/xhtml+xml', props)}"/>`);
  const finish = (toc, list) => {
    const li = (a) => a.map((t) => `<li><a href="${t.href}">${esc(t.t)}</a></li>`).join('\n');
    add('nav.xhtml', doc('Sumário', '', `<nav epub:type="toc"><h1>Sumário</h1><ol>${li(toc)}</ol></nav><nav epub:type="page-list" hidden="hidden"><h2>Páginas</h2><ol>${li(list)}</ol></nav>`), 'application/xhtml+xml', 'nav');
    const t = pr.title || 'Sem título';
    z.file('OEBPS/book.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="pt-BR" prefix="rendition: http://www.idpf.org/vocab/rendition/#"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:folio:${pr.id}-${fixed ? 'f' : 'r'}</dc:identifier><dc:title>${esc(t)}</dc:title>${pr.author ? `<dc:creator>${esc(pr.author)}</dc:creator>` : ''}<dc:language>pt-BR</dc:language><meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta>${fixed ? '<meta property="rendition:layout">pre-paginated</meta><meta property="rendition:orientation">auto</meta><meta property="rendition:spread">auto</meta>' : ''}${cover ? `<meta name="cover" content="${cover}"/>` : ''}</metadata>
<manifest>${man.join('\n')}</manifest><spine>${spine.join('\n')}</spine></package>`, { compression: 'DEFLATE' });
    return z.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
  };
  let cover = '';
  return { add, xhtml, finish, setCover: (b) => { cover = add('img/capa.jpg', b, 'image/jpeg', 'cover-image'); } };
}
async function faces(b, pages, extra = {}) {
  const used = { ...usedFonts(pages), ...extra };
  let s = '';
  for (const [n, [f, x]] of Object.entries(used)) { b.add(`fonts/${n}.ttf`, await fontBytes(f, x), 'font/ttf'); s += `@font-face{font-family:'${css(f)}';src:url(fonts/${n}.ttf);font-weight:${x.includes('b') ? 700 : 400};font-style:${x.includes('i') ? 'italic' : 'normal'}}\n`; }
  b.add('fonts/fallback.ttf', await fontBytes('fallback', 'r'), 'font/ttf');
  return s + "@font-face{font-family:'fo-fallback';src:url(fonts/fallback.ttf)}\n";
}
const headOf = (r) => r?.blocks.find((b) => b.label === 'Section-Header' && linesOf(r, b).some((l) => !l.hidden));
const label = (pg, i) => (pg.cover ? 'Capa' : pg.num || String(i + 1));

export async function makeFixed(pr, pages, on) {
  const b = book(pr, true), toc = [], list = [];
  b.add('page.css', (await faces(b, pages)) + `html,body{margin:0;padding:0}` + PAGE_CSS, 'text/css');
  const cv = pages.find((p) => p.cover) || pages[0];
  b.setCover(await face(cv, pr));
  for (const [i, pg] of pages.entries()) {
    on?.(i / pages.length);
    const r = pg.result || { w: pg.w, h: pg.h, lines: [], graphics: [], blocks: [] }, view = pg.result ? viewOf(pg, pr) : 'facsimile', href = `p${i + 1}.xhtml`, img = view === 'facsimile' ? await shrink(pg.blob) : null;
    const html = pageHtml(r, view, (blob, id) => { const png = blob.type === 'image/png', f = `img/p${i + 1}-${id}.${png ? 'png' : 'jpg'}`; b.add(f, blob, png ? 'image/png' : 'image/jpeg'); return f; }, img).replace(/ data-\w="[^"]*"| class="q"/g, '');
    b.xhtml(href, doc(label(pg, i), `<meta name="viewport" content="width=${r.w}, height=${r.h}"/><link rel="stylesheet" href="page.css"/>`, `<div class="page" style="width:${r.w}px;height:${r.h}px">${html}</div>`));
    const h = headOf(r);
    if (h) toc.push({ href, t: linesOf(r, h).map((l) => l.text).join(' ') });
    list.push({ href, t: label(pg, i) });
    await breathe();
  }
  on?.(1);
  return b.finish(toc.length ? toc : list, list);
}

const mathml = (s) => { try { return katex.renderToString(s, { output: 'mathml', throwOnError: true }).replace(/^<span class="katex">|<\/span>$/g, ''); } catch { return null; } };
export const tableRows = (t) => Array.from({ length: t.rows }, (_, r) => t.cells.filter((c) => c.r === r).sort((a, b) => a.c - b.c));

export async function makeReflow(pr, pages, on) {
  const b = book(pr, false), toc = [], list = [], count = {};
  for (const p of pages) for (const l of p.result?.lines || []) if (!l.math) count[l.fam] = (count[l.fam] || 0) + l.text.length;
  const main = Object.entries(count).sort((x, y) => y[1] - x[1])[0]?.[0] || 'tinos';
  const ff = Object.fromEntries(['r', 'b', 'i', 'bi'].map((s) => [`${main}-${s}`, [main, s]]));
  b.add('book.css', (await faces(b, [], ff)) + `body{font-family:'${css(main)}','fo-fallback',serif;line-height:1.5;margin:0 5%}p{margin:0;text-indent:1.4em;text-align:justify}p.c,figure{text-align:center;text-indent:0;margin:1em 0}p.n{text-indent:0}h2{text-align:center;line-height:1.25;margin:2em 0 1em;page-break-after:avoid}img{max-width:100%}table{border-collapse:collapse;margin:1em auto}td,th{border:1px solid #888;padding:.3em .6em;text-align:left}.pb{font-size:.68em;color:#777;font-weight:400;font-style:normal;padding:0 .4em;white-space:nowrap}aside{font-size:.85em;margin:1em 0;border-top:1px solid #aaa;padding-top:.5em}ul{list-style:none;padding-left:1.2em}.eq{text-align:center;margin:1em 0}`, 'text/css');
  const cv = pages.find((p) => p.cover);
  if (cv) { b.setCover(await face(cv, pr)); b.xhtml('capa.xhtml', doc('Capa', '', `<div style="text-align:center"><img src="img/capa.jpg" alt="Capa: ${esc(pr.title)}" style="max-height:100vh"/></div>`)); list.push({ href: 'capa.xhtml', t: 'Capa' }); }
  let html = [], open = null, file = 1, mathUsed = false;
  const flushP = () => { if (open) { html.push(`<p${open.c ? ` class="${open.c}"` : ''}>${open.h}</p>`); open = null; } };
  const close = () => { flushP(); if (html.length) { b.xhtml(`t${file}.xhtml`, doc(pr.title || 'Livro', '<link rel="stylesheet" href="book.css"/>', html.join('\n')), mathUsed ? 'mathml' : ''); file++; html = []; mathUsed = false; } };
  const inline = (ls) => runs(ls).map((r) => {
    if (r.l) return r.t.split('$').map((s, i) => { if (!(i % 2)) return esc(s); const m = mathml(s); if (m) mathUsed = true; return m || esc(s); }).join('');
    let t = esc(r.t); if (r.i) t = `<i>${t}</i>`; if (r.b) t = `<b>${t}</b>`; return t;
  }).join('');
  for (const [i, pg] of pages.entries()) {
    on?.(i / pages.length);
    if (pg === cv) continue;
    const r = pg.result, no = label(pg, i), href = () => `t${file}.xhtml#pg${i + 1}`;
    const first = r && r.blocks.find((x) => !/^Page-/.test(x.label) && linesOf(r, x).some((l) => !l.hidden));
    if (first?.label === 'Section-Header') close();
    const run = r ? r.blocks.filter((x) => /^Page-/.test(x.label)).flatMap((x) => linesOf(r, x)).map((l) => l.text).filter((t) => t.replace(/[\s\-–—|]/g, '') !== no).join(' · ') : '';
    const mark = `<span class="pb" epub:type="pagebreak" role="doc-pagebreak" id="pg${i + 1}" aria-label="${esc(no)}">[${esc(no)}${run ? ' · ' + esc(run) : ''}]</span>`;
    let used = false;
    const put = () => { if (used) return ''; used = true; return mark; };
    list.push({ href: href(), t: no });
    if (!r) { flushP(); b.add(`img/p${i}.jpg`, await shrink(pg.blob), 'image/jpeg'); html.push(`<figure>${put()}<img src="img/p${i}.jpg" alt="Página ${esc(no)}"/></figure>`); continue; }
    const el = [...r.blocks.filter((x) => !/^Page-/.test(x.label)).map((x) => { const ls = linesOf(r, x).filter((l) => !l.hidden); return ls.length && { x, ls, y: Math.min(...ls.map((l) => l.box[1])), x0: Math.min(...ls.map((l) => l.box[0])), x1: Math.max(...ls.map((l) => l.box[2])) }; }).filter(Boolean)];
    for (const [k, g] of r.graphics.entries()) {
      const w = g.box[2] - g.box[0], h = g.box[3] - g.box[1];
      if (el.some((e) => e.x?.table && g.box[1] < e.y + 40 && g.box[3] > e.y)) continue; // grade da tabela
      const at = el.findIndex((e) => e.y > (g.box[1] + g.box[3]) / 2 && Math.min(e.x1, g.box[2]) > Math.max(e.x0, g.box[0]));
      el.splice(at < 0 ? el.length : at, 0, { g, k, y: g.box[1], x0: g.box[0], x1: g.box[2], w, h });
    }
    for (const e of el) {
      if (e.g) {
        if (!e.g.photo && e.h < 0.02 * r.h && e.w > 0.1 * r.w) { flushP(); html.push('<hr/>'); continue; }
        const gb = e.g.blob || await shapeBlob(e.g), png = gb.type === 'image/png', f = `img/p${i}-${e.k}.${png ? 'png' : 'jpg'}`;
        b.add(f, gb, png ? 'image/png' : 'image/jpeg');
        const o = open; open = null; if (o) html.push(`<p${o.c ? ` class="${o.c}"` : ''}>${o.h}</p>`);
        html.push(`<figure>${put()}<img src="${f}" alt="Figura" style="width:${Math.round((e.w / r.w) * 100)}%"/></figure>`); continue;
      }
      const { x, ls } = e;
      if (x.label === 'Section-Header') {
        flushP();
        const t = ls.map((l) => l.text).join(' '), id = `s${toc.length + 1}`;
        toc.push({ href: `t${file}.xhtml#${id}`, t });
        html.push(`${used ? '' : `<p class="n">${put()}</p>`}<h2 id="${id}">${esc(t)}</h2>`);
      } else if (x.table) {
        flushP(); const p = put();
        if (p) html.push(`<p class="n">${p}</p>`);
        if (x.table.outside) html.push(`<p class="n">${esc(x.table.outside)}</p>`);
        html.push(`<table>${tableRows(x.table).map((c, q) => `<tr>${c.map((d) => { const tg = q < x.table.head ? 'th' : 'td'; return `<${tg}${d.rs > 1 ? ` rowspan="${d.rs}"` : ''}${d.cs > 1 ? ` colspan="${d.cs}"` : ''}>${esc(d.text)}</${tg}>`; }).join('')}</tr>`).join('')}</table>`);
      } else if (x.label === 'Equation') { flushP(); html.push(`<div class="eq">${put()}${inline(ls)}</div>`); }
      else if (x.label === 'List-Group') { flushP(); const p = put(); html.push(`<ul>${items(ls).map((it, q) => `<li>${q ? '' : p}${inline(it)}</li>`).join('')}</ul>`); }
      else if (x.label === 'Footnote') { const o = open; open = null; if (o) html.push(`<p>${o.h}</p>`); html.push(`<aside epub:type="footnote">${inline(ls)}</aside>`); }
      else for (const pp of paragraphs(ls)) {
        const t = pp[0].text, cont = open && !open.c && /[\p{L},;-]$/u.test(open.end) && /^\p{Ll}/u.test(t), c = cont ? '' : align(ls, r.w) === 'center' ? 'c' : '';
        const h = inline(pp), end = pp[pp.length - 1].text;
        if (cont) { const hy = /\p{L}-$/u.test(open.end); open.h = (hy ? open.h.replace(/-((?:<\/[ib]>)*)$/, '$1') : open.h) + put() + (hy ? '' : ' ') + h; open.end = end; }
        else { flushP(); open = { h: put() + h, end, c }; }
      }
    }
    if (!used) { flushP(); html.push(`<p class="n">${put()}</p>`); }
    await breathe();
  }
  close(); on?.(1);
  return b.finish(toc.length ? toc : list, list);
}
