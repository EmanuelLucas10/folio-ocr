import { h, render } from 'preact';
import { useEffect, useRef, useState, useMemo } from 'preact/hooks';
import htm from 'htm';
import * as db from '../lib/store.js';
import { queue, onQueue } from '../lib/ocr.js';
export const html = htm.bind(h);
export { useEffect, useRef, useState, useMemo };
const P = { back: 'M15 5l-7 7 7 7', cam: 'M3 8h4l2-3h6l2 3h4v11H3zM12 17a4 4 0 100-8 4 4 0 000 8z', file: 'M6 3h8l4 4v14H6zM14 3v4h4M12 18v-7M9 13l3-3 3 3', play: 'M7 4l12 8-12 8z', pause: 'M8 5v14M16 5v14', out: 'M12 3v12M7 10l5 5 5-5M4 20h16', cog: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6', turn: 'M20 12a8 8 0 11-3-6.200M20 3v5h-5', bin: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', next: 'M9 5l7 7-7 7', up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7', one: 'M6 3h12v18H6z', two: 'M2 5h20v14H2zM12 5v14', bolt: 'M13 2L5 14h6l-1 8 8-12h-6z', hand: 'M12 21V9M7 14l5-5 5 5M5 4h14', ok: 'M5 13l5 5L20 6', undo: 'M8 5L3 10l5 5M3 10h11a6 6 0 010 12h-3', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14' };
export const Icon = ({ n }) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true"><path d=${P[n]}/></svg>`;
export const go = (p) => { location.hash = p; };
export function useData(fn, deps) {
  const [v, set] = useState(undefined);
  useEffect(() => { let on = true, t = 0; const f = () => fn().then((x) => on && set(x)), later = () => { clearTimeout(t); t = setTimeout(f, 60); }; f(); const off = db.onChange(later); return () => { on = false; clearTimeout(t); off(); }; }, deps);
  return v;
}
export function useQueue() { const [, f] = useState(0); useEffect(() => onQueue(() => f((n) => n + 1)), []); return queue; }
export function useUrl(blob) { const u = useMemo(() => (blob ? URL.createObjectURL(blob) : ''), [blob]); useEffect(() => () => u && URL.revokeObjectURL(u), [u]); return u; }
export const Img = ({ blob, ...p }) => { const u = useUrl(blob); return u ? html`<img src=${u} ...${p}/>` : null; };
export function Dialog({ title, close, children }) {
  const r = useRef();
  useEffect(() => { const t = r.current.querySelector('h2'); t.setAttribute('autofocus', ''); r.current.showModal(); t.focus(); }, []); // o foco vai para o título: nenhum campo abre o teclado sozinho
  return html`<dialog ref=${r} onClose=${close} onClick=${(e) => e.target === r.current && r.current.close()} aria-label=${title}><div><h2 tabindex="-1">${title}</h2>${children}</div></dialog>`;
}
// Pergunta dentro do app, no lugar do aviso do navegador (que mostra o endereço do site).
export const ask = (title, text, yes = 'Excluir') => new Promise((ok) => {
  const at = document.createElement('div'); let v = false;
  const end = () => { render(null, at); at.remove(); ok(v); }, shut = (e, r) => { v = r; e.target.closest('dialog').close(); };
  document.body.append(at);
  render(html`<${Dialog} title=${title} close=${end}>${text && html`<p>${text}</p>`}<div class="end"><button class="b" onClick=${(e) => shut(e, false)}>Cancelar</button><button class="b bad" onClick=${(e) => shut(e, true)}>${yes}</button></div></>`, at);
});
export function pick(accept, multiple, capture) {
  return new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; if (capture) i.capture = 'environment'; i.onchange = () => ok([...i.files]); i.oncancel = () => ok([]); i.click(); });
}
export function save(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
