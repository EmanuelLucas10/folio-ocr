import { html, useData, useEffect, useRef, useState, Icon, Img, go, pick } from './kit.js';
import * as db from '../lib/store.js';
import { addPhoto, confirmCrop, photoTool } from '../lib/ocr.js';

export function Camera({ id }) {
  const v = useRef(), st = useRef({}), [err, setErr] = useState(''), [quad, setQuad] = useState(null), [busy, setBusy] = useState(0), [dim, setDim] = useState([3, 4]);
  const pages = useData(() => db.pages(id), [id]);
  const cover = pages && !pages.some((p) => p.cover), last = pages?.filter((p) => p.state === 'crop').at(-1);
  useEffect(() => {
    let on = true, t = 0;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem câmera');
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } } });
        if (!on) return s.getTracks().forEach((k) => k.stop());
        st.current.s = s; v.current.srcObject = s; await v.current.play(); setDim([v.current.videoWidth, v.current.videoHeight]);
        const tr = s.getVideoTracks()[0]; tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        if (window.ImageCapture) st.current.ic = new ImageCapture(tr);
        const look = async () => {
          const e = v.current;
          if (!on || !e) return;
          if (e.videoWidth && !st.current.busy) { const k = 480 / Math.max(e.videoWidth, e.videoHeight), c = document.createElement('canvas'); c.width = e.videoWidth * k; c.height = e.videoHeight * k; c.getContext('2d').drawImage(e, 0, 0, c.width, c.height); const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.7)); try { const a = await photoTool().call('analyze', { blob: b }); if (on) { setQuad(a.found ? a : null); setDim([e.videoWidth, e.videoHeight]); } } catch {} }
          t = setTimeout(look, 350);
        };
        look();
      } catch (e) { if (on) setErr(e.name === 'NotAllowedError' ? 'O acesso à câmera foi negado. Libere a câmera nas permissões do site ou use a câmera do aparelho.' : 'Não foi possível abrir a câmera aqui. Use a câmera do aparelho.'); }
    })();
    return () => { on = false; clearTimeout(t); st.current.s?.getTracks().forEach((k) => k.stop()); };
  }, []);
  const store = async (blob, c) => { try { await addPhoto(id, blob, c); } catch (e) { setErr(e.name === 'QuotaExceededError' ? 'O aparelho está sem espaço para novas fotos.' : 'A foto não pôde ser salva. Tente de novo.'); } };
  const shoot = async () => {
    if (st.current.busy) return;
    st.current.busy = true; setBusy(1);
    try {
      let b = null;
      if (st.current.ic?.takePhoto) b = await Promise.race([st.current.ic.takePhoto().catch(() => null), new Promise((r) => setTimeout(r, 4000))]);
      if (!b) { const e = v.current, c = document.createElement('canvas'); c.width = e.videoWidth; c.height = e.videoHeight; c.getContext('2d').drawImage(e, 0, 0); b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.93)); }
      navigator.vibrate?.(30);
      await store(b, cover);
    } finally { st.current.busy = false; setBusy(0); }
  };
  const native = async () => { let c = cover; for (const f of await pick('image/*', true, true)) { await store(f, c); c = false; } };
  const n = pages?.filter((p) => p.state === 'crop').length || 0, end = () => go(n ? `/p/${id}/recorte` : `/p/${id}`), pts = (q) => q.map(([x, y]) => `${x * dim[0]},${y * dim[1]}`).join(' ');
  return html`<div class="cam"><div class="v"><video ref=${v} playsinline muted/>${quad && html`<svg class="q" viewBox=${`0 0 ${dim[0]} ${dim[1]}`}><polygon points=${pts(quad.quad)} fill="#5f70ff33" stroke="#8d9aff" stroke-width=${dim[0] / 180}/></svg>`}
    <div class="msg" role="status">${busy ? 'Salvando…' : cover ? 'Fotografe a capa' : quad?.spread ? 'Duas páginas detectadas' : n ? 'Próxima página' : 'Fotografe a primeira página'}</div>
    ${err && html`<div class="note err" style="position:absolute;left:16px;right:16px;top:35%;background:#fff" role="alert"><div>${err}</div><button class="b" style="color:#15181E;border-color:#15181E" onClick=${native}>Câmera do aparelho</button></div>`}</div>
    <div class="ct"><div>${last && html`<${Img} blob=${last.thumb} class="last" alt="Última foto"/>`}</div><button class="shut" aria-label="Fotografar" disabled=${!!busy || !!err} onClick=${shoot}/><div style="text-align:right"><button class="b" onClick=${end}>${n ? `Pronto (${n})` : 'Sair'}</button></div></div></div>`;
}

export function Confirm({ id }) {
  const pages = useData(() => db.pages(id), [id]), box = useRef(), drag = useRef(null);
  const [c, setC] = useState(null), [cur, setCur] = useState(null), [busy, setBusy] = useState(''), [err, setErr] = useState('');
  const list = pages?.filter((p) => p.state === 'crop') || [], pg = list.find((p) => p.id === cur) || list[0];
  useEffect(() => { if (pg) { setCur(pg.id); setC(pg.crop); } else if (pages && !busy) go(`/p/${id}`); }, [pg?.id, pages && !pg]);
  if (!pg || !c) return null;
  const move = (e) => {
    if (drag.current === null) return;
    const r = box.current.getBoundingClientRect(), x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    if (drag.current === 'g') { const q = c.quad, a = (q[0][0] + q[3][0]) / 2, b = (q[1][0] + q[2][0]) / 2; setC({ ...c, gutter: Math.max(0.15, Math.min(0.85, (x - a) / (b - a || 1))) }); }
    else setC({ ...c, quad: c.quad.map((p, i) => (i === drag.current ? [x, y] : p)) });
  };
  const ok = async (all) => {
    try {
      const todo = all ? list : [pg];
      for (const [i, p] of todo.entries()) { setBusy(all ? `Recortando ${i + 1} de ${todo.length}…` : 'Recortando…'); await confirmCrop(p.id === pg.id ? { ...p, crop: c } : p); }
    } catch (e) { setErr('O recorte falhou: ' + e.message); } finally { setBusy(''); }
  };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], P = (p) => [p[0] * 100, p[1] * 100], g0 = P(mix(c.quad[0], c.quad[1], c.gutter)), g1 = P(mix(c.quad[3], c.quad[2], c.gutter));
  const grab = (i) => (e) => { drag.current = i; e.currentTarget.setPointerCapture(e.pointerId); };
  return html`<header class="bar"><a class="b t" href=${`#/p/${id}`} aria-label="Voltar ao livro"><${Icon} n="back"/></a><h1>${pg.cover ? 'Conferir a capa' : 'Conferir recorte'}</h1><span class="sp"/><span class="mut">${list.length} ${list.length === 1 ? 'foto' : 'fotos'}</span></header>
  <div class="fix"><p class="mut">Arraste os cantos até a borda do papel.${c.spread ? ' A linha tracejada separa as duas páginas.' : ''}</p>
    <div class="stage" ref=${box} onPointerMove=${move} onPointerUp=${() => { drag.current = null; }}><${Img} blob=${pg.src} alt="Foto a recortar" draggable=${false}/>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d=${`M0 0H100V100H0ZM${c.quad.map((p) => P(p).join(' ')).join('L')}Z`} fill="#0008" fill-rule="evenodd"/><polygon points=${c.quad.map((p) => P(p).join(',')).join(' ')} fill="none" stroke="#5f70ff" stroke-width="3" vector-effect="non-scaling-stroke"/>${c.spread && html`<path d=${`M${g0.join(' ')}L${g1.join(' ')}`} stroke="#fff" stroke-width="3" stroke-dasharray="8 6" vector-effect="non-scaling-stroke"/>`}</svg>
      ${c.quad.map((p, i) => html`<${Knob} p=${P(p)} down=${grab(i)} n=${['superior esquerdo', 'superior direito', 'inferior direito', 'inferior esquerdo'][i]}/>`)}${c.spread && html`<${Knob} p=${mix(g0, g1, 0.5)} down=${grab('g')} n="da lombada" w/>`}</div>
    <div class="row" style="justify-content:center"><button class="b" aria-pressed=${c.spread} onClick=${() => setC({ ...c, spread: !c.spread })}>Duas páginas</button><button class="b" onClick=${() => setC({ ...c, turn: (c.turn + 1) % 4 })}><${Icon} n="turn"/>Girar${c.turn ? ` (${c.turn * 90}°)` : ''}</button><button class="b" onClick=${() => setC({ ...c, quad: [[0, 0], [1, 0], [1, 1], [0, 1]] })}>Foto inteira</button><button class="b bad" onClick=${() => confirm('Excluir esta foto?') && db.dropPage(pg.id)}><${Icon} n="bin"/>Excluir</button></div>
    ${err && html`<div class="note err" role="alert">${err}</div>`}</div>
  <div class="dock">${busy ? html`<span role="status">${busy}</span>` : html`${list.length > 1 && html`<button class="b" onClick=${() => ok(true)}>Confirmar todas (${list.length})</button>`}<button class="b p" onClick=${() => ok(false)}><${Icon} n="ok"/>Confirmar</button>`}</div>`;
}
const Knob = ({ p, down, n, w }) => html`<button aria-label=${`Canto ${n}`} onPointerDown=${down} style=${`position:absolute;left:${p[0]}%;top:${p[1]}%;width:44px;height:44px;margin:-22px;border:0;background:none;touch-action:none;cursor:grab;padding:11px`}><span style=${`display:block;width:22px;height:22px;border-radius:50%;border:3px solid #fff;background:${w ? '#15181E' : '#2438C9'}`}/></button>`;
