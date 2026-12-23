import { html, useData, useQueue, useState, Icon, Img, go, pick, Dialog, save, ask } from './kit.js';
import * as db from '../lib/store.js';
import { addFiles, start, pause } from '../lib/ocr.js';
import { doubtful } from '../lib/render.js';
import { loadFonts } from '../lib/fonts.js';

const time = (s) => (s < 60 ? 'menos de 1 minuto' : `cerca de ${Math.round(s / 60)} min`);
export function Project({ id }) {
  const pr = useData(() => db.project(id), [id]), pages = useData(() => db.pages(id), [id]), q = useQueue();
  const [dlg, setDlg] = useState(''), [msg, setMsg] = useState(''), [err, setErr] = useState('');
  if (pr === undefined && pages) return html`<main class="about"><h1>Livro não encontrado</h1><a class="b" href="#/">Voltar à biblioteca</a></main>`;
  if (!pr || !pages) return null;
  const n = (s) => pages.filter((p) => p.state === s).length, wait = n('queue'), crop = n('crop'), done = n('done'), mine = q.pid === id;
  const set = (o) => db.saveProject({ ...pr, ...o });
  const files = async () => { const f = await pick('image/*,application/pdf,.pdf', true); if (!f.length) return; setErr(''); setMsg('Abrindo arquivos…'); const e = await addFiles(id, f, setMsg); setMsg(''); setErr(e.join(' ')); if ((await db.pages(id)).some((p) => p.state === 'crop')) go(`/p/${id}/recorte`); };
  const act = async (pg, v) => {
    const i = pages.indexOf(pg);
    if (v === 'up' && i > 0) await db.savePage({ ...pg, pos: ((pages[i - 2]?.pos ?? pages[i - 1].pos - 1) + pages[i - 1].pos) / 2 });
    if (v === 'down' && pages[i + 1]) await db.savePage({ ...pg, pos: (pages[i + 1].pos + (pages[i + 2]?.pos ?? pages[i + 1].pos + 1)) / 2 });
    if (v === 'cover') { for (const p of pages) if (p.cover) await db.savePage({ ...p, cover: false, state: p.state === 'done' ? 'queue' : p.state }); await db.savePage({ ...pg, cover: true, pos: pages[0].pos - 1, state: pg.state === 'crop' ? 'crop' : 'queue' }); }
    if (v === 'again') await db.savePage({ ...pg, state: 'queue', result: null });
    if (v === 'crop') await db.savePage({ ...pg, state: 'crop', src: pg.src || pg.blob, crop: { quad: [[0, 0], [1, 0], [1, 1], [0, 1]], spread: false, gutter: 0.5, turn: 0 } }).then(() => go(`/p/${id}/recorte`));
    if (v === 'del' && (await ask('Excluir esta página?', 'Não dá para desfazer.'))) await db.dropPage(pg.id);
  };
  const avg = q.secs.length ? q.secs.reduce((a, b) => a + b, 0) / q.secs.length : 0;
  return html`<header class="bar"><a class="b t" href="#/" aria-label="Voltar à biblioteca"><${Icon} n="back"/><span class="hm">Biblioteca</span></a><span class="sp"/>
    <button class="b t" aria-label="Ajustes" onClick=${() => setDlg('cfg')}><${Icon} n="cog"/><span class="hm">Ajustes</span></button><button class="b" disabled=${!done} onClick=${() => setDlg('exp')}><${Icon} n="out"/>Exportar</button></header>
  <main><div class="head"><div><input class="ti" aria-label="Título" placeholder="Título do livro" value=${pr.title} onChange=${(e) => set({ title: e.target.value.trim() })}/><input class="au" aria-label="Autor" placeholder="Autor" value=${pr.author} onChange=${(e) => set({ author: e.target.value.trim() })}/></div>
    <div class="row"><a class="b" href=${`#/p/${id}/camera`}><${Icon} n="cam"/>Câmera</a><button class="b" onClick=${files} disabled=${!!msg}><${Icon} n="file"/>Importar</button></div></div>
    ${msg && html`<div class="note" role="status">${msg}</div>`}${(err || q.error) && html`<div class="note err" role="alert"><div>${err || q.error}</div></div>`}
    ${crop > 0 && html`<div class="note"><div><b>${crop} ${crop === 1 ? 'foto aguarda' : 'fotos aguardam'} recorte.</b> Confira as bordas antes da leitura.</div><a class="b p" href=${`#/p/${id}/recorte`}>Conferir recortes</a></div>`}
    ${mine ? html`<div class="note" role="status"><div><b>${q.stage}</b> · ${q.left} ${q.left === 1 ? 'página restante' : 'páginas restantes'}${avg ? `, ${time(avg * q.left)}` : ''}<progress max="1" value=${q.p || undefined}/></div><button class="b" onClick=${pause} disabled=${q.stop}><${Icon} n="pause"/>${q.stop ? 'Pausando…' : 'Pausar'}</button></div>`
    : wait > 0 && html`<div class="note"><div><b>${wait} ${wait === 1 ? 'página pronta' : 'páginas prontas'} para leitura.</b> ${q.pid ? 'Outro livro está sendo lido agora.' : 'Mantenha o app aberto enquanto lê.'}</div><button class="b p" disabled=${!!q.pid} onClick=${() => start(id)}><${Icon} n="play"/>Ler ${wait === 1 ? 'página' : 'páginas'}</button></div>`}
    ${pages.length ? html`<div class="grid">${pages.map((p, i) => { const d = doubtful(p.result).length, cls = q.page === p.id ? 'on' : ''; return html`<div class="pg" key=${p.id}>
      ${p.state === 'done' ? html`<a class=${cls} href=${`#/p/${id}/editar/${p.id}`} aria-label=${`Revisar página ${i + 1}`}><${Img} blob=${p.thumb} alt=""/></a>` : html`<button class=${cls} onClick=${() => p.state === 'crop' && go(`/p/${id}/recorte`)} aria-label=${`Página ${i + 1}`}><${Img} blob=${p.thumb} alt=""/></button>`}
      <footer><span>${p.cover ? 'Capa' : p.num ? `p. ${p.num}` : i + 1} <span class=${'st ' + (p.state === 'done' && d ? 'q' : p.state === 'error' ? 'e' : '')}>${{ crop: 'recortar', queue: q.page === p.id ? 'lendo' : 'na fila', error: 'falhou', done: d ? `${d} a rever` : 'lida' }[p.state]}</span></span><span class="dots" aria-hidden="true">···</span></footer>
      <select aria-label=${`Ações da página ${i + 1}`} value="" disabled=${q.page === p.id} onChange=${(e) => { const v = e.target.value; e.target.value = ''; act(p, v); }}><option value="" disabled hidden/><option value="up">Mover para trás</option><option value="down">Mover para frente</option>${!p.cover && html`<option value="cover">Usar como capa</option>`}<option value="crop">Recortar de novo</option>${p.state !== 'crop' && html`<option value="again">Ler de novo</option>`}<option value="del">Excluir</option></select></div>`; })}</div>`
    : html`<div class="empty"><h2>Comece pela capa</h2><p class="mut">Abra a câmera para fotografar a capa e as páginas em sequência, ou importe fotos e PDFs.</p></div>`}
  </main>
  ${dlg === 'cfg' && html`<${Settings} pr=${pr} set=${set} close=${() => setDlg('')}/>`}${dlg === 'exp' && html`<${Export} pr=${pr} pages=${pages.filter((p) => p.blob)} set=${set} close=${() => setDlg('')}/>`}`;
}

function Settings({ pr, set, close }) {
  const [busy, setBusy] = useState(false);
  return html`<${Dialog} title="Ajustes" close=${close}>
    <label class="f"><span>Largura da página, em centímetros</span><input type="number" min="4" max="60" step="0.5" value=${pr.width} onChange=${(e) => { const v = +e.target.value; if (v >= 4 && v <= 60) set({ width: v }); }}/></label>
    <p class="mut">Meça o livro com uma régua para o PDF sair no tamanho real. PDFs importados mantêm o tamanho deles.</p>
    <label class="op"><input type="checkbox" checked=${pr.math} onChange=${(e) => set({ math: e.target.checked })}/><span><b>Ler fórmulas matemáticas</b><small>Deixa a leitura mais lenta. Vale para as próximas leituras.</small></span></label>
    <div class="end" style="justify-content:space-between"><button class="b bad" onClick=${async () => { if (await ask(`Excluir “${pr.title || 'Sem título'}”?`, 'Todas as páginas deste livro serão apagadas. Não dá para desfazer.')) { await db.dropProject(pr.id); go('/'); } }}>Excluir livro</button>
    <button class="b" disabled=${busy} onClick=${async () => { setBusy(true); try { save(await db.backup(pr.id), `${pr.title || 'livro'}.folio.zip`); } finally { setBusy(false); } }}>${busy ? 'Salvando…' : 'Salvar cópia'}</button><button class="b p" onClick=${(e) => e.target.closest('dialog').close()}>Pronto</button></div></>`;
}

const FORMATS = [['pdf', 'PDF pesquisável', 'Mantém posição e aparência em qualquer aparelho.'], ['fixo', 'EPUB de layout fixo', 'E-book com cada elemento no lugar original.'], ['fluido', 'EPUB refluível', 'O texto se ajusta à tela e a letra pode crescer. Mostra o número de cada página original.'], ['docx', 'Word', 'Editável, com posições aproximadas.']];
export async function build(kind, pr, pages, on) {
  await loadFonts();
  if (kind === 'pdf') return (await import('../export/pdf.js')).makePdf(pr, pages, on);
  if (kind === 'docx') return (await import('../export/docx.js')).makeDocx(pr, pages, on);
  const m = await import('../export/epub.js');
  return kind === 'fixo' ? m.makeFixed(pr, pages, on) : m.makeReflow(pr, pages, on);
}
function Export({ pr, pages, set, close }) {
  const [k, setK] = useState('pdf'), [a, setA] = useState(1), [b, setB] = useState(pages.length), [p, setP] = useState(null), [err, setErr] = useState('');
  const sel = pages.slice(a - 1, b), raw = sel.filter((x) => !x.result).length, d = sel.reduce((s, x) => s + doubtful(x.result).length, 0);
  const run = async () => {
    setErr(''); setP(0);
    try { const f = await build(k, pr, sel, setP), part = sel.length < pages.length ? ` (${a}-${b})` : ''; save(f, `${(pr.title || 'livro').replace(/[\\/:*?"<>|]/g, '')}${part}${k === 'fluido' ? '' : k === 'fixo' ? ' - layout fixo' : ''}.${{ pdf: 'pdf', docx: 'docx' }[k] || 'epub'}`); setP(null); }
    catch (e) { console.error(e); setP(null); setErr(`Não foi possível gerar o arquivo. Tente um intervalo menor de páginas. (${e.message})`); }
  };
  return html`<${Dialog} title="Exportar" close=${close}>
    ${FORMATS.map(([v, t, s]) => html`<label class="op"><input type="radio" name="fmt" checked=${k === v} onChange=${() => setK(v)}/><span><b>${t}</b><small>${s}</small></span></label>`)}
    ${k !== 'fluido' && html`<label class="f"><span>Aparência das páginas</span><select value=${pr.view} onChange=${(e) => set({ view: e.target.value })}><option value="recriada">Recriada: texto nítido e fundo limpo</option><option value="facsimile">Fac-símile: a foto original com texto selecionável</option></select></label>`}
    <div class="row"><label class="f" style="flex:1"><span>Da página</span><input type="number" min="1" max=${b} value=${a} onChange=${(e) => setA(Math.max(1, Math.min(b, +e.target.value || 1)))}/></label><label class="f" style="flex:1"><span>até</span><input type="number" min=${a} max=${pages.length} value=${b} onChange=${(e) => setB(Math.max(a, Math.min(pages.length, +e.target.value || pages.length)))}/></label></div>
    ${raw > 0 && html`<p class="mut">${raw} ${raw === 1 ? 'página ainda não foi lida e sairá' : 'páginas ainda não foram lidas e sairão'} só como imagem.</p>`}${d > 0 && html`<p class="mut">${d} ${d === 1 ? 'trecho incerto ainda não foi revisado' : 'trechos incertos ainda não foram revisados'}.</p>`}
    ${err && html`<div class="note err" role="alert">${err}</div>`}${p !== null && html`<progress max="1" value=${p}/>`}
    <div class="end"><button class="b" onClick=${(e) => e.target.closest('dialog').close()}>Fechar</button><button class="b p" disabled=${p !== null} onClick=${run}>${p !== null ? 'Gerando…' : 'Gerar arquivo'}</button></div></>`;
}
