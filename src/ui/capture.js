import { html, useData, useEffect, useRef, useState, Icon, Img, go, pick, ask } from './kit.js';
import * as db from '../lib/store.js';
import { addPhoto, confirmCrop, photoTool } from '../lib/ocr.js';
import { proj } from '../engine/find.js';

const HOLD = 1000; // tempo parado e em foco antes do disparo automático
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem('cam-' + k); localStorage.setItem('cam-' + k, v); } catch { return null; } };

export function Camera({ id }) {
  const v = useRef(), st = useRef({}), [err, setErr] = useState(''), [hit, setHit] = useState(null), [busy, setBusy] = useState(0), [dim, setDim] = useState([3, 4]);
  const [two, setTwo] = useState(pref('two') === '1'), [auto, setAuto] = useState(pref('auto') === '1'), [hold, setHold] = useState(0), [say, setSay] = useState('');
  const pages = useData(() => db.pages(id), [id]);
  const cover = pages && !pages.some((p) => p.cover), last = pages?.filter((p) => p.state === 'crop').at(-1);
  Object.assign(st.current, { two, auto, cover });
  useEffect(() => {
    let on = true, t = 0, t2 = 0;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem câmera');
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } } });
        if (!on) return s.getTracks().forEach((k) => k.stop());
        const S = st.current; S.s = s; v.current.srcObject = s; await v.current.play(); setDim([v.current.videoWidth, v.current.videoHeight]);
        const tr = s.getVideoTracks()[0]; tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        if (window.ImageCapture) S.ic = new ImageCapture(tr);
        const big = document.createElement('canvas'), tiny = document.createElement('canvas'); tiny.width = 64; tiny.height = 48;
        // Procura a folha (ou o livro aberto) e mede o foco.
        const look = async () => {
          const e = v.current;
          if (!on || !e) return;
          if (e.videoWidth && !S.busy) try {
            const k = 480 / Math.max(e.videoWidth, e.videoHeight); big.width = e.videoWidth * k; big.height = e.videoHeight * k;
            big.getContext('2d').drawImage(e, 0, 0, big.width, big.height);
            const bitmap = await createImageBitmap(big), cov = S.cover, mode = S.two, a = await photoTool().call('analyze', { bitmap, fast: true, cover: cov, pages: cov ? 1 : mode ? 2 : 1 }, null, [bitmap]);
            if (on) {
              const ok = a.found && (a.score ?? 0) > 0.42, was = S.hit;
              S.near = !!(ok && was && a.quad.every((p, i) => Math.hypot(p[0] - was.quad[i][0], p[1] - was.quad[i][1]) < 0.035));
              S.best = Math.max((S.best || 0) * 0.985, a.focus); S.sharp = a.focus > 0.6 * S.best;
              S.hit = ok ? a : null; setHit(S.hit); setDim([e.videoWidth, e.videoHeight]);
            }
          } catch (x) { console.warn(x); }
          t = setTimeout(look, S.auto ? 120 : 300);
        };
        // Dez vezes por segundo: a imagem está parada? A página já mudou desde a última foto?
        const watch = () => {
          if (!on) return;
          t2 = setTimeout(watch, 100);
          const e = v.current;
          if (!S.auto || !e?.videoWidth) { S.since = 0; return; }
          if (S.busy) { S.prev = null; return; }
          const x = tiny.getContext('2d', { willReadFrequently: true }); x.drawImage(e, 0, 0, 64, 48);
          const d = x.getImageData(0, 0, 64, 48).data, g = new Float32Array(3072), now = performance.now(); let m = 0;
          for (let i = 0; i < 3072; i++) { g[i] = d[i * 4 + 1]; m += g[i] / 3072; }
          const far = (o) => { let s = 0; for (let i = 0; i < 3072; i++) s += Math.abs(g[i] - o.g[i] * (m / o.m)); return s / 3072; }, cur = { g, m: Math.max(1, m) };
          const move = S.prev ? far(S.prev) : 99; S.prev = cur;
          if (S.shot === true) S.shot = cur;
          if (S.shot && far(S.shot) > 13) S.shot = null; // a folha foi virada
          const flat = S.two && !S.cover && e.videoHeight > e.videoWidth, still = move < 3.2, good = S.hit && S.near && S.sharp && !S.shot && !flat;
          if (!still || !good) S.since = 0; else S.since ||= now;
          setHold(S.since ? Math.min(1, (now - S.since) / HOLD) : 0);
          setSay(S.shot ? 'Vire a página' : !S.hit ? '' : !still ? 'Segure firme' : !S.sharp ? 'Ajustando o foco' : S.since ? 'Parado… fotografando' : '');
          if (S.since && now - S.since >= HOLD) { S.since = 0; S.fire(); }
        };
        look(); watch();
      } catch (e) { if (on) setErr(e.name === 'NotAllowedError' ? 'O acesso à câmera foi negado. Libere a câmera nas permissões do site ou use a câmera do aparelho.' : 'Não foi possível abrir a câmera aqui. Use a câmera do aparelho.'); }
    })();
    return () => { on = false; clearTimeout(t); clearTimeout(t2); st.current.s?.getTracks().forEach((k) => k.stop()); screen.orientation?.unlock?.(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  }, []);
  const store = async (blob, c, p) => { try { await addPhoto(id, blob, c, p); } catch (e) { setErr(e.name === 'QuotaExceededError' ? 'O aparelho está sem espaço para novas fotos.' : 'A foto não pôde ser salva. Tente de novo.'); } };
  const shoot = async () => {
    const S = st.current;
    if (S.busy) return;
    S.busy = true; setBusy(1); setHold(0);
    try {
      let b = null;
      if (S.ic?.takePhoto) b = await Promise.race([S.ic.takePhoto().catch(() => null), new Promise((r) => setTimeout(r, 4000))]);
      if (!b) { const e = v.current, c = document.createElement('canvas'); c.width = e.videoWidth; c.height = e.videoHeight; c.getContext('2d').drawImage(e, 0, 0); b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.93)); }
      navigator.vibrate?.(30);
      await store(b, S.cover, S.two ? 2 : 1); S.cover = false;
      S.shot = true;
    } finally { S.busy = false; setBusy(0); }
  };
  st.current.fire = shoot;
  const native = async () => { let c = cover; for (const f of await pick('image/*', true, true)) { await store(f, c, two ? 2 : 1); c = false; } };
  // No Android a tela gira junto; no iPhone o aviso pede para girar.
  const mode = async (x) => { setTwo(x); pref('two', x ? '1' : '0'); st.current.hit = null; setHit(null); st.current.since = 0; if (matchMedia('(pointer:coarse)').matches) try { if (x) { await document.documentElement.requestFullscreen(); await screen.orientation.lock('landscape'); } else { screen.orientation.unlock(); if (document.fullscreenElement) await document.exitFullscreen(); } } catch {} };
  const flash = (x) => { setAuto(x); pref('auto', x ? '1' : '0'); setHold(0); setSay(''); st.current.shot = null; };
  const n = pages?.filter((p) => p.state === 'crop').length || 0, end = () => go(n ? `/p/${id}/recorte` : `/p/${id}`), px = (p) => p.map((k, i) => k * dim[i]), pts = (q) => q.map((p) => px(p).join(',')).join(' '), stand = two && !cover && dim[1] > dim[0];
  const cut = hit?.spread && [proj(hit.quad, hit.gutter, 0), proj(hit.quad, hit.gutter, 1)].map(px);
  return html`<div class="cam" onContextMenu=${(e) => e.preventDefault()}><div class="v"><video ref=${v} playsinline muted/>${hit && html`<svg class="q" viewBox=${`0 0 ${dim[0]} ${dim[1]}`}><polygon points=${pts(hit.quad)} fill="#5f70ff33" stroke=${hold ? '#FFE27A' : '#8d9aff'} stroke-width=${dim[0] / 180}/>${cut && html`<path d=${`M${cut[0].join(' ')}L${cut[1].join(' ')}`} stroke="#fff" stroke-width=${dim[0] / 220} stroke-dasharray=${`${dim[0] / 60} ${dim[0] / 90}`}/>`}</svg>`}
    <div class="msg" role="status">${busy ? 'Salvando…' : say || (cover ? 'Fotografe a capa' : two ? (hit ? 'Livro aberto encontrado' : 'Enquadre o livro aberto') : n ? 'Próxima página' : 'Fotografe a primeira página')}</div>
    ${stand && !err && html`<div class="turn" role="status">Vire o celular na horizontal para fotografar as duas páginas.</div>`}
    ${err && html`<div class="note err" style="position:absolute;left:16px;right:16px;top:35%;background:#fff" role="alert"><div>${err}</div><button class="b" style="color:#15181E;border-color:#15181E" onClick=${native}>Câmera do aparelho</button></div>`}</div>
    <div class="side"><div class="opt"><div class="seg" role="group" aria-label="Páginas por foto"><button class="b" aria-pressed=${!two} onClick=${() => mode(false)}><${Icon} n="one"/>1 página</button><button class="b" aria-pressed=${two} onClick=${() => mode(true)}><${Icon} n="two"/>2 páginas</button></div>
      <div class="seg" role="group" aria-label="Disparo"><button class="b" aria-pressed=${!auto} onClick=${() => flash(false)}>Manual</button><button class="b" aria-pressed=${auto} onClick=${() => flash(true)} title="Fotografa sozinho quando a folha fica parada e em foco por 1 segundo"><${Icon} n="bolt"/>Flash</button></div></div>
    <div class="ct"><div>${last && html`<${Img} blob=${last.thumb} class="last" alt="Última foto"/>`}</div><button class="shut" aria-label="Fotografar" disabled=${!!busy || !!err} onClick=${shoot}>${auto && html`<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" stroke-dasharray="289" stroke-dashoffset=${289 * (1 - hold)}/></svg>`}</button><div style="text-align:right"><button class="b" onClick=${end}>${n ? `Pronto (${n})` : 'Sair'}</button></div></div></div></div>`;
}

const CORNERS = ['superior esquerdo', 'superior direito', 'inferior direito', 'inferior esquerdo'], clamp = (v) => Math.max(0, Math.min(1, v));
const WHOLE = [[0, 0], [1, 0], [1, 1], [0, 1]];
// Contorno do recorte com o topo e a base seguindo a curva da folha.
const outline = (c) => {
  const at = (k, z) => (c.curve?.[k] || [0, 0]).map((o, i, a) => proj(c.quad, i / (a.length - 1), z + o));
  return [...at('top', 0), ...at('bottom', 1).reverse()];
};

export function Confirm({ id }) {
  const pages = useData(() => db.pages(id), [id]), box = useRef(), drag = useRef(null), live = useRef(null), tick = useRef(0);
  const [c, setC0] = useState(null), [cur, setCur] = useState(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [sel, setSel] = useState(null);
  const setC = (o) => { live.current = o; setC0(o); };
  const list = pages?.filter((p) => p.state === 'crop') || [], pg = list.find((p) => p.id === cur) || list[0];
  useEffect(() => { if (pg) { setCur(pg.id); setC(pg.crop); setSel(null); } else if (pages && !busy) go(`/p/${id}`); }, [pg?.id, pages && !pg]);
  if (!pg || !c) return null;
  // Depois de mexer num canto, a curva da folha é medida de novo.
  const settle = () => { clearTimeout(tick.current); const me = pg.id; if (!pg.cover) tick.current = setTimeout(async () => { const o = live.current; try { const curve = await photoTool().call('curve', { blob: pg.src, quad: o.quad }); if (live.current.quad === o.quad && me === pg.id) setC({ ...live.current, curve }); } catch {} }, 350); };
  const corner = (i, p) => { const o = live.current; setC({ ...o, curve: null, quad: o.quad.map((q, k) => (k === i ? p.map(clamp) : q)) }); };
  const split = (x) => { const o = live.current, q = o.quad, a = (q[0][0] + q[3][0]) / 2, b = (q[1][0] + q[2][0]) / 2; setC({ ...o, gutter: Math.max(0.15, Math.min(0.85, x === null ? o.gutter : (x - a) / (b - a || 1))) }); };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const r = box.current.getBoundingClientRect(), x = clamp((e.clientX - d.dx - r.left) / r.width), y = clamp((e.clientY - d.dy - r.top) / r.height);
    if (!d.go && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return; // um toque só abre a lupa
    d.go = true;
    if (d.i === 'g') split(x); else corner(d.i, [x, y]);
  };
  const drop = () => { if (drag.current?.go && drag.current.i !== 'g') settle(); drag.current = null; };
  const grab = (i) => (e) => { const r = e.currentTarget.getBoundingClientRect(); drag.current = { i, x: e.clientX, y: e.clientY, dx: e.clientX - r.left - r.width / 2, dy: e.clientY - r.top - r.height / 2 }; e.currentTarget.setPointerCapture(e.pointerId); setSel(i); };
  const again = async (o) => { setBusy('Procurando…'); try { const a = await photoTool().call('analyze', { blob: pg.src, cover: !!pg.cover, pages: o.spread ? 2 : 1 }); setC({ ...live.current, ...a, spread: o.spread }); setSel(null); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const ok = async (all) => {
    try {
      const todo = all ? list : [pg];
      for (const [i, p] of todo.entries()) { setBusy(all ? `Recortando ${i + 1} de ${todo.length}…` : 'Recortando…'); await confirmCrop(p.id === pg.id ? { ...p, crop: live.current } : p); }
    } catch (e) { setErr('O recorte falhou: ' + e.message); } finally { setBusy(''); }
  };
  const P = (p) => [p[0] * 100, p[1] * 100], line = outline(c).map((p) => P(p).join(' ')).join('L'), g = [0, 0.5, 1].map((y) => P(proj(c.quad, c.gutter, y)));
  const spot = sel === null ? null : sel === 'g' ? proj(c.quad, c.gutter, 0.5) : c.quad[sel];
  return html`<header class="bar"><a class="b t" href=${`#/p/${id}`} aria-label="Voltar ao livro"><${Icon} n="back"/></a><h1>${pg.cover ? 'Conferir a capa' : 'Conferir recorte'}</h1><span class="sp"/><span class="mut">${list.length} ${list.length === 1 ? 'foto' : 'fotos'}</span></header>
  <div class="fix"><p class="mut">Arraste os cantos até a borda do papel. Toque num canto para abrir a lupa.${c.spread ? ' A linha tracejada separa as duas páginas.' : ''}</p>
    <div class="stage" ref=${box} onPointerMove=${move} onPointerUp=${drop} onPointerCancel=${drop} onContextMenu=${(e) => e.preventDefault()}><${Img} blob=${pg.src} alt="Foto a recortar" draggable=${false}/>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d=${`M0 0H100V100H0ZM${line}Z`} fill="#0008" fill-rule="evenodd"/><path d=${`M${line}Z`} fill="none" stroke="#5f70ff" stroke-width="2" vector-effect="non-scaling-stroke"/>${c.spread && html`<path d=${`M${g[0].join(' ')}L${g[2].join(' ')}`} stroke="#fff" stroke-width="2" stroke-dasharray="8 6" vector-effect="non-scaling-stroke"/>`}</svg>
      ${c.quad.map((p, i) => html`<${Knob} p=${P(p)} down=${grab(i)} on=${sel === i} n=${'Canto ' + CORNERS[i]}/>`)}${c.spread && html`<${Knob} p=${g[1]} down=${grab('g')} on=${sel === 'g'} n="Divisória das páginas" w/>`}
      ${spot && html`<${Loupe} box=${box} c=${c} spot=${spot} sel=${sel} go=${(p) => { if (sel === 'g') split(p[0]); else { corner(sel, p); settle(); } }} close=${() => setSel(null)}/>`}</div>
    <div class="row" style="justify-content:center">${!pg.cover && html`<button class="b" aria-pressed=${!!c.spread} disabled=${!!busy} onClick=${() => again({ spread: !c.spread })}>Duas páginas</button>`}<button class="b" onClick=${() => setC({ ...c, turn: (c.turn + 1) % 4 })}><${Icon} n="turn"/>Girar${c.turn ? ` (${c.turn * 90}°)` : ''}</button><button class="b" onClick=${() => { setSel(null); setC({ ...c, curve: null, quad: WHOLE }); }}>Foto inteira</button><button class="b bad" onClick=${async () => { if (await ask('Excluir esta foto?')) db.dropPage(pg.id); }}><${Icon} n="bin"/>Excluir</button></div>
    ${err && html`<div class="note err" role="alert">${err}</div>`}</div>
  <div class="dock">${busy ? html`<span role="status">${busy}</span>` : html`${list.length > 1 && html`<button class="b" onClick=${() => ok(true)}>Confirmar todas (${list.length})</button>`}<button class="b p" onClick=${() => ok(false)}><${Icon} n="ok"/>Confirmar</button>`}</div>`;
}
const Knob = ({ p, down, n, w, on }) => html`<button aria-label=${n} onPointerDown=${down} style=${`position:absolute;left:${p[0]}%;top:${p[1]}%;width:48px;height:48px;margin:-24px;border:0;background:none;touch-action:none;cursor:grab;padding:13px`}><span style=${`display:block;width:22px;height:22px;border-radius:50%;border:3px solid ${on ? '#FFE27A' : '#fff'};background:${w ? '#15181E' : '#2438C9'}${on ? '55' : ''}`}/></button>`;

// Janela de ajuste fino: a foto ampliada em volta do canto, com linhas de 1 pixel. Arrastar dentro dela move devagar.
function Loupe({ box, c, spot, sel, go, close }) {
  const cv = useRef(), hold = useRef(null), Z = 197, right = spot[0] < 0.5, low = spot[1] < 0.5;
  const img = () => box.current?.querySelector('img');
  // Quantos pixels da foto cabem na janela: cerca de 4 vezes mais perto do que na tela.
  const span = () => { const i = img(); return (i.naturalWidth / i.clientWidth) * (Z / 4); };
  useEffect(() => {
    const draw = () => {
      const i = img(), k = devicePixelRatio || 1, e = cv.current;
      if (!i?.naturalWidth || !e) return;
      e.width = e.height = Z * k;
      const x = e.getContext('2d'), W = i.naturalWidth, H = i.naturalHeight, s = span(), m = (Z * k) / s, ox = spot[0] * W - s / 2, oy = spot[1] * H - s / 2, at = (p) => [(p[0] * W - ox) * m, (p[1] * H - oy) * m];
      x.fillStyle = '#777'; x.fillRect(0, 0, e.width, e.height); x.imageSmoothingEnabled = m < 6;
      x.drawImage(i, -ox * m, -oy * m, W * m, H * m);
      const path = (P) => { for (const [col, w] of [['#fff', 3 * k], ['#2438C9', Math.max(1, k)]]) { x.beginPath(); P.map(at).forEach((p, n) => (n ? x.lineTo(...p) : x.moveTo(...p))); x.strokeStyle = col; x.globalAlpha = w > 2 * k ? 0.45 : 1; x.lineWidth = w; x.stroke(); } x.globalAlpha = 1; };
      if (sel === 'g') path([proj(c.quad, c.gutter, 0), proj(c.quad, c.gutter, 1)]); else { const o = outline(c); path([...o, o[0]]); }
    };
    draw();
    const i = img(); i.addEventListener('load', draw); return () => i.removeEventListener('load', draw);
  }, [c, sel]);
  const step = (dx, dy) => { const i = img(), k = Math.max(1, Math.round(i.naturalWidth / 1600)); go([clamp(spot[0] + (dx * k) / i.naturalWidth), clamp(spot[1] + (dy * k) / i.naturalHeight)]); };
  const stop = (e) => e.stopPropagation();
  return html`<div class="lupa" role="group" aria-label="Ajuste fino" style=${`${right ? 'right' : 'left'}:6px;${low ? 'bottom' : 'top'}:6px`} onPointerMove=${stop} onPointerUp=${stop}>
    <canvas ref=${cv} aria-label="Foto ampliada; arraste para ajustar" onPointerDown=${(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); hold.current = { x: e.clientX, y: e.clientY, p: spot }; }}
      onPointerMove=${(e) => { const h = hold.current; if (!h) return; const i = img(), s = span() / Z; go([clamp(h.p[0] - ((e.clientX - h.x) * s) / i.naturalWidth), clamp(h.p[1] - ((e.clientY - h.y) * s) / i.naturalHeight)]); }} onPointerUp=${() => { hold.current = null; }} onPointerCancel=${() => { hold.current = null; }}/>
    <div class="row"><button class="b" aria-label="Mover para a esquerda" onClick=${() => step(-1, 0)}><${Icon} n="back"/></button><button class="b" aria-label="Mover para cima" disabled=${sel === 'g'} onClick=${() => step(0, -1)}><${Icon} n="up"/></button><button class="b" aria-label="Mover para baixo" disabled=${sel === 'g'} onClick=${() => step(0, 1)}><${Icon} n="down"/></button><button class="b" aria-label="Mover para a direita" onClick=${() => step(1, 0)}><${Icon} n="next"/></button><button class="b ok" aria-label="Fechar a lupa" onClick=${close}><${Icon} n="ok"/></button></div></div>`;
}
