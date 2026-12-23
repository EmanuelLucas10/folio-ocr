import { html, useData, useEffect, useMemo, useRef, useState, Icon, Img, go, useUrl } from './kit.js';
import * as db from '../lib/store.js';
import { mathImage, raster } from '../lib/clean.js';
import { FAMILIES, loadFonts } from '../lib/fonts.js';
import { pageHtml, PAGE_CSS, setText, doubtful, pageNumber } from '../lib/render.js';

export function Editor({ id, pid }) {
  const pages = useData(() => db.pages(id), [id]), [pg, setPg] = useState(null), [ok, setOk] = useState(false), [sel, setSel] = useState(null), [view, setView] = useState('recriada'), [tab, setTab] = useState('text'), [zoom, setZoom] = useState(1), [w, setW] = useState(0);
  const past = useRef([]), pane = useRef(), left = useRef(), saving = useRef(Promise.resolve());
  useEffect(() => { db.page(pid).then((p) => { setPg(p); setView(p?.cover && !p.result?.plain ? 'facsimile' : 'recriada'); }); loadFonts().then(() => setOk(true)); }, [pid]);
  useEffect(() => { if (!pane.current) return; const o = new ResizeObserver(() => { const e = [pane.current, left.current].map((x) => x?.clientWidth || 0); setW(Math.max(...e) - 24); }); o.observe(pane.current); o.observe(left.current); return () => o.disconnect(); }, [!!pg && ok]);
  const orig = useUrl(pg?.blob), urls = useRef(new Map());
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const r = pg?.result;
  const code = useMemo(() => (r && ok ? pageHtml(r, view, (b) => { if (!urls.current.has(b)) urls.current.set(b, URL.createObjectURL(b)); return urls.current.get(b); }, pg.blob) : ''), [r, view, ok]);
  const qs = doubtful(r), line = r?.lines.find((l) => 'l' + l.id === sel), gi = sel?.[0] === 'g' ? +sel.slice(1) : -1;
  useEffect(() => { const e = pane.current; if (!e) return; e.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel')); const t = sel && e.querySelector(sel[0] === 'g' ? `[data-g="${sel.slice(1)}"]` : `[data-l="${sel.slice(1)}"]`); t?.classList.add('sel'); }, [sel, code]);
  if (!pages || !pg || !ok) return null;
  if (!r) { go('/p/' + id); return null; }
  const put = (res, hist = true) => { if (hist) past.current.push(r); if (past.current.length > 60) past.current.shift(); const n = { ...pg, edited: true, result: res, num: pageNumber(res) }; setPg(n); saving.current = saving.current.then(() => raster(res, 360)).then((t) => db.savePage(res.plain ? { ...n, thumb: t } : n)); };
  const edit = (f) => put({ ...r, lines: r.lines.map((l) => { if (l !== line) return l; const c = structuredClone(l); f(c); return c; }) });
  const center = (l) => { const k = (w / r.w) * zoom; for (const p of [pane.current, left.current]) p?.scrollTo({ top: l.box[1] * k - p.clientHeight / 2.4, left: l.box[0] * k - 40, behavior: 'smooth' }); };
  const jump = (skip) => { const o = doubtful(r).filter((l) => l !== skip), i = line ? r.lines.indexOf(line) : -1, n = o.find((l) => r.lines.indexOf(l) > i) || o[0]; if (n) { setSel('l' + n.id); center(n); } else setSel(null); };
  const clear = (c) => { delete c.q; delete c.alt; c.words.forEach((x) => { delete x.q; delete x.alt; }); };
  const accept = () => { edit(clear); jump(line); };
  const useAlt = () => { edit((c) => { if (c.alt) setText(c, c.alt); else setText(c, c.words.map((x) => x.alt || x.t).join(' ')); clear(c); }); jump(line); };
  const click = (e) => { const t = e.target.closest('[data-l],[data-g]'); if (!t) return setSel(null); setSel(t.dataset.l !== undefined ? 'l' + t.dataset.l : 'g' + t.dataset.g); };
  const done = pages.filter((p) => p.state === 'done'), at = done.findIndex((p) => p.id === pid), k = (w / r.w) * zoom, alt = line && (line.alt || (line.words.some((x) => x.alt) && line.words.map((x) => x.alt || x.t).join(' ')));
  const fam = (scope, f) => put({ ...r, lines: r.lines.map((l) => (l === line || (scope === 'all' && l.fam === line.fam) ? { ...l, fam: f } : l)) });
  const undo = () => { const p = past.current.pop(); if (p) put(p, false); };
  const nudge = (dx, dy) => edit((c) => { c.box = c.box.map((v, i) => v + (i % 2 ? dy : dx)); if (c.ink) c.ink = c.ink.map((v, i) => v + (i % 2 ? dy : dx)); c.base += dy; c.words.forEach((x) => { x.x0 += dx; x.x1 += dx; }); for (const m of [c.crop, c.img]) if (m) m.box = m.box.map((v, i) => v + (i % 2 ? dy : dx)); });
  return html`<div class="ed"><style>${PAGE_CSS}</style><header class="bar"><a class="b t" href=${'#/p/' + id} aria-label="Voltar ao livro"><${Icon} n="back"/></a>
    <button class="b t i" aria-label="Página anterior" disabled=${at < 1} onClick=${() => go(`/p/${id}/editar/${done[at - 1].id}`)}><${Icon} n="back"/></button><span>${pg.cover ? 'Capa' : `p. ${pg.num || at + 1}`}</span><button class="b t i" aria-label="Próxima página" disabled=${at >= done.length - 1} onClick=${() => go(`/p/${id}/editar/${done[at + 1].id}`)}><${Icon} n="next"/></button><span class="sp"/>
    <button class="b t i hm" aria-label="Diminuir" onClick=${() => setZoom(Math.max(0.5, zoom / 1.25))}><${Icon} n="minus"/></button><button class="b t i" aria-label="Aumentar" onClick=${() => setZoom(zoom >= 3 ? 1 : zoom * 1.25)}><${Icon} n="plus"/></button><button class="b t i" aria-label="Desfazer" disabled=${!past.current.length} onClick=${undo}><${Icon} n="undo"/></button>
    <select class="b hm" aria-label="Aparência" value=${view} onChange=${(e) => setView(e.target.value)}><option value="recriada">Recriada</option><option value="facsimile">Fac-símile</option></select>
    <button class="b om" onClick=${() => setTab(tab === 'text' ? 'orig' : 'text')}>${tab === 'text' ? 'Original' : 'Texto'}</button></header>
  <div class="two"><div class=${'pane' + (tab === 'text' ? ' off' : '')} ref=${left} aria-label="Original"><div class="fit" style=${`width:${r.w * k}px;height:${r.h * k}px`}><img src=${orig} alt="Página original"/>${line && html`<div class="hl" style=${`left:${line.box[0] * k - 4}px;top:${line.box[1] * k - 4}px;width:${(line.box[2] - line.box[0]) * k + 8}px;height:${(line.box[3] - line.box[1]) * k + 8}px`}/>`}</div></div>
    <div class=${'pane' + (tab === 'orig' ? ' off' : '')} ref=${pane} onClick=${click} aria-label="Transcrição"><div class="fit" style=${`width:${r.w * k}px;height:${r.h * k}px`}><div class="page" style=${`width:${r.w}px;height:${r.h}px;transform:scale(${k})`} dangerouslySetInnerHTML=${{ __html: code }}/></div></div></div>
  <div class="tools">${line ? html`
    ${line.math && line.crop && html`<${Img} blob=${line.crop.blob} class="crop" alt="Fórmula original"/>`}
    <input class="txt" aria-label=${line.math ? 'Fórmula em LaTeX' : 'Texto da linha'} key=${line.id + line.text} value=${line.text} spellcheck="true" onChange=${(e) => { const t = e.target.value.trim(); if (t && t !== line.text) { if (line.math) { const c = { ...structuredClone(line), text: t, redo: true }; clear(c); mathImage(c).then((m) => { c.img = m; edit((o) => Object.assign(o, c)); }); } else edit((c) => { setText(c, t); clear(c); }); } }} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()}/>
    <div class="row">${qs.includes(line) && html`<button class="b p" onClick=${accept}><${Icon} n="ok"/>Está certo</button>${alt && html`<button class="b" onClick=${useAlt}>Usar “${alt.length > 46 ? alt.slice(0, 45) + '…' : alt}”</button>`}`}
      ${!line.math && html`<select aria-label="Fonte" value=${line.fam} onChange=${(e) => fam('one', e.target.value)}>${FAMILIES.map((f) => html`<option value=${f.id}>${f.name}</option>`)}</select><button class="b" onClick=${() => { const b = r.lines.filter((l) => l !== line).map((l) => l.fam).sort((x, y) => r.lines.filter((l) => l.fam === y).length - r.lines.filter((l) => l.fam === x).length)[0]; put({ ...r, lines: r.lines.map((l) => (l.fam === b || l === line ? { ...l, fam: line.fam } : l)) }); }}>Fonte em todo o texto</button>
      <input type="number" aria-label="Tamanho" step="0.5" min="4" value=${line.size} onChange=${(e) => +e.target.value > 3 && edit((c) => { c.size = +e.target.value; })}/><button class="b i" aria-label="Negrito" aria-pressed=${!!line.bold} onClick=${() => edit((c) => { c.bold = !c.bold; c.words.forEach((x) => delete x.b); })}><b>N</b></button><button class="b i" aria-label="Itálico" aria-pressed=${!!line.italic} onClick=${() => edit((c) => { c.italic = !c.italic; c.words.forEach((x) => delete x.i); })}><i>I</i></button><input type="color" aria-label="Cor" value=${line.color || '#1a1a1a'} onChange=${(e) => edit((c) => { c.color = e.target.value; })}/>`}
      <span class="seg">${[['←', -2, 0, 'esquerda'], ['→', 2, 0, 'direita'], ['↑', 0, -2, 'cima'], ['↓', 0, 2, 'baixo']].map(([s, x, y, n]) => html`<button class="b i" aria-label=${'Mover para ' + n} onClick=${() => nudge(x, y)}>${s}</button>`)}</span>
      <button class="b bad" onClick=${() => { put({ ...r, lines: r.lines.filter((l) => l !== line), blocks: r.blocks.map((b) => ({ ...b, lines: b.lines.filter((n) => n !== line.id) })).filter((b) => b.lines.length) }); setSel(null); }}><${Icon} n="bin"/>Excluir</button></div>`
    : gi >= 0 && r.graphics[gi] ? html`<div class="row"><span>${r.graphics[gi].photo ? 'Figura' : 'Desenho ou fio'}</span><button class="b bad" onClick=${() => { put({ ...r, graphics: r.graphics.filter((_, i) => i !== gi) }); setSel(null); }}><${Icon} n="bin"/>Excluir</button></div>`
    : html`<div class="row"><span>${qs.length ? `${qs.length} ${qs.length === 1 ? 'trecho incerto' : 'trechos incertos'}` : 'Nada a revisar nesta página'}</span>${qs.length ? html`<button class="b p" onClick=${() => jump()}>Revisar</button>` : at < done.length - 1 && html`<button class="b" onClick=${() => go(`/p/${id}/editar/${done[at + 1].id}`)}>Próxima página</button>`}<span class="mut hm">Toque em qualquer linha para editar.</span></div>`}</div></div>`;
}
