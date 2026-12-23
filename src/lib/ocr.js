// Fila de leitura: Indra lê a página, Tesseract confere os trechos incertos.
import * as db from './store.js';
import { loadFonts, styleLines } from './fonts.js';
import { pageNumber } from './render.js';
import { harmonize, mathImage, raster, tidy } from './clean.js';
import { ready, load, onLoad } from './models.js';

const base = new URL('./', document.baseURI).href;
export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const threads = () => (self.crossOriginIsolated && !isIOS ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1);

function spawn() {
  const w = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' }), wait = new Map();
  let n = 0;
  w.onmessage = ({ data: d }) => {
    const p = wait.get(d.id);
    if (!p) return;
    if (d.progress) return p.on?.(d.progress);
    wait.delete(d.id);
    d.error ? p.no(new Error(d.error)) : p.ok(d.ok);
  };
  w.onerror = (e) => { for (const p of wait.values()) p.no(new Error(e.message || 'O motor de leitura parou.')); wait.clear(); };
  const call = (op, a = {}, on, move = []) => new Promise((ok, no) => { const id = ++n; wait.set(id, { ok, no, on }); w.postMessage({ op, id, ...a }, move); });
  call('init', { base });
  return { call, kill: () => w.terminate() };
}
let photo, reader, tess;
export const photoTool = () => (photo ||= spawn());

async function second() {
  if (!tess) tess = (async () => {
    const { createWorker } = (await import('tesseract.js')).default;
    const w = await createWorker(['por', 'eng'], 1, { workerPath: base + 'tess/worker.min.js', corePath: base + 'tess', langPath: base + 'tess', gzip: true, cacheMethod: 'none' });
    await w.setParameters({ tessedit_pageseg_mode: '7' });
    return w;
  })().catch((e) => { tess = null; throw e; });
  return tess;
}
const flat = (s) => s.replace(/\s+/g, '').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-');

// Junta as duas leituras. O que diverge fica marcado (q) com a alternativa (alt).
export function merge(l, data) {
  const ws = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((x) => x.words))).filter((w) => w.text.trim());
  const text = ws.map((w) => w.text).join(' '), conf = ws.length ? ws.reduce((s, w) => s + w.confidence, 0) / ws.length / 100 : 0;
  if (!l.text) {
    if (conf < 0.75 || (text.match(/[\p{L}\p{N}]/gu) || []).length < 2) return false;
    const e = ws[ws.length - 1].bbox.x1 - ws[0].bbox.x0, k = (l.box[2] - l.box[0]) / Math.max(1, e), o = ws[0].bbox.x0;
    l.text = text; l.conf = conf * 0.8;
    l.words = ws.map((w) => ({ t: w.text, x0: l.box[0] + (w.bbox.x0 - o) * k, x1: l.box[0] + (w.bbox.x1 - o) * k, c: conf * 0.8, q: true }));
    return true;
  }
  if (flat(text) === flat(l.text)) { l.conf = Math.max(l.conf, 0.95); l.words.forEach((w) => { w.c = Math.max(w.c, 0.95); }); return true; }
  if (ws.length === l.words.length) l.words.forEach((w, i) => {
    const t = ws[i], c = t.confidence / 100;
    if (flat(t.text) === flat(w.t)) { w.c = Math.max(w.c, 0.95); return; }
    if (w.c < 0.55 && c > 0.88) { w.alt = w.t; w.t = t.text; w.q = true; }
    else if (w.c < 0.85 && c > 0.5) { w.alt = t.text; w.q = true; }
    else if (w.c < 0.45) w.q = true;
  });
  else {
    if (l.conf < 0.85 && conf > 0.6) { l.q = true; l.alt = text; }
    l.words.forEach((w) => { if (w.c < 0.45) w.q = true; });
  }
  l.text = l.words.map((w) => w.t).join(' ');
  return true;
}

export async function readPage(pg, pr, on = () => {}) {
  if (load.state !== 'ok') {
    const tell = () => load.state === 'get' && on({ stage: 'download', p: load.got / load.total }), off = onLoad(tell);
    try { tell(); await ready(!!pr.math && !pg.cover); } catch (e) { console.warn(e); } finally { off(); } // sem Cache Storage, o motor baixa por conta própria
  }
  reader ||= spawn();
  await loadFonts();
  const opts = { math: !!pr.math && !pg.cover, cover: !!pg.cover, cropped: !!pg.cropped, threads: threads() };
  const r = await reader.call('read', { blob: pg.blob, opts }, on);
  const byId = new Map(r.lines.map((l) => [l.id, l]));
  if (r.recheck.length) {
    on({ stage: 'check', p: 0 });
    try {
      const t = await second();
      let k = 0;
      for (const c of r.recheck) { merge(byId.get(c.id), (await t.recognize(c.blob, {}, { blocks: true })).data); on({ stage: 'check', p: ++k / r.recheck.length }); }
    } catch (e) { console.warn('Segunda leitura indisponível', e); for (const c of r.recheck) byId.get(c.id).words.forEach((w) => { if (w.c < 0.6) w.q = true; }); }
  }
  // Pedaço de fórmula lido também como texto solto sai: a fórmula já o contém.
  const math = r.lines.filter((l) => l.math), within = (a, b) => { const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return w > 0 && h > 0 && w * h > 0.6 * (a[2] - a[0]) * (a[3] - a[1]); };
  let lines = r.lines.filter((l) => l.text && (l.math || !math.some((m) => within(l.box, m.box))));
  for (const l of lines) { if (l.math) l.q = true; if (l.block < 0) { r.blocks.push({ label: 'Text', lines: [l.id] }); l.block = r.blocks.length - 1; } }
  on({ stage: 'draw', p: 0 });
  const f = await reader.call('finish', { lines, opts });
  lines = f.lines;
  const fonts = styleLines(lines, r.blocks, f.maps), photo = !!pg.cropped;
  if (photo) tidy(lines, r.blocks, r.w);
  for (const l of lines) if (l.math) l.img = await mathImage(l);
  if (r.image) { pg.blob = r.image; pg.thumb = await thumb(r.image); }
  pg.w = r.w; pg.h = r.h;
  pg.result = { w: r.w, h: r.h, blocks: r.blocks, lines, graphics: f.graphics, plain: r.plain, fonts, tidy: photo };
  if (r.plain) pg.thumb = await raster(pg.result, 360);
  pg.num = pageNumber(pg.result);
  pg.state = 'done'; pg.err = '';
  return pg;
}
export async function thumb(blob) {
  const b = await createImageBitmap(blob), k = 320 / Math.max(b.width, b.height), c = document.createElement('canvas');
  c.width = Math.max(1, b.width * k); c.height = Math.max(1, b.height * k);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
}

/* ---------- fila ---------- */
export const queue = { pid: null, page: null, stage: '', p: 0, stop: false, error: '', secs: [], left: 0 };
const subs = new Set();
export const onQueue = (f) => { subs.add(f); return () => subs.delete(f); };
const ping = () => subs.forEach((f) => f());
const NAMES = { download: 'Baixando o motor de leitura (só na primeira vez)', turn: 'Endireitando a página', detect: 'Localizando o texto', read: 'Lendo', math: 'Lendo fórmulas', layout: 'Entendendo o layout', check: 'Conferindo trechos incertos', draw: 'Medindo fontes e figuras' };

export async function start(pid) {
  if (queue.pid) return;
  Object.assign(queue, { pid, stop: false, error: '', secs: [], stage: 'Preparando', p: 0 });
  ping();
  let lock = null;
  try {
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    navigator.storage?.persist?.();
    const pr = await db.project(pid);
    for (;;) {
      const todo = (await db.pages(pid)).filter((p) => p.state === 'queue');
      queue.left = todo.length;
      if (queue.stop || !todo.length) break;
      const pg = todo[0], t = performance.now();
      queue.page = pg.id; ping();
      try {
        await readPage(pg, pr, ({ stage, p }) => { queue.stage = NAMES[stage] || stage; queue.p = typeof p === 'number' ? p : 0; ping(); });
        queue.secs.push((performance.now() - t) / 1000);
      } catch (e) {
        console.error(e);
        if (!navigator.onLine || /baixar|fetch/i.test(e.message)) { queue.error = 'O motor de leitura ainda não foi baixado. Conecte-se à internet e tente de novo.'; break; }
        pg.state = 'error'; pg.err = e.message;
        reader?.kill(); reader = null;
      }
      const now = await db.page(pg.id);
      if (now) await db.savePage({ ...pg, pos: now.pos });
    }
    for (const p of harmonize(await db.pages(pid))) await db.savePage({ ...p, thumb: await raster(p.result, 360) });
  } catch (e) { queue.error = e.name === 'QuotaExceededError' ? 'O aparelho está sem espaço para salvar as páginas.' : e.message; }
  finally { lock?.release?.(); await new Promise((r) => setTimeout(r, 200)); // a tela recebe a última página antes de a fila sumir
    Object.assign(queue, { pid: null, page: null }); ping(); }
}
export const pause = () => { queue.stop = true; ping(); };

/* ---------- entrada de arquivos ---------- */
const nextPos = async (pid) => ((await db.pages(pid)).at(-1)?.pos ?? 0) + 1;
// pages: 1 = uma página por foto, 2 = livro aberto, 0 = descobrir (arquivos importados).
export async function addPhoto(pid, blob, cover = false, pages = 0) {
  const a = await photoTool().call('analyze', { blob, cover, pages: cover ? 1 : pages });
  return db.savePage({ id: db.uid(), pid, pos: cover ? 0 : await nextPos(pid), cover, state: 'crop', src: blob, crop: { quad: a.quad, spread: a.spread, gutter: a.gutter, curve: a.curve, turn: 0, found: a.found }, thumb: await thumb(blob) });
}
export async function confirmCrop(pg) {
  const parts = await photoTool().call('cut', { blob: pg.src, cover: !!pg.cover, ...pg.crop }), cropped = pg.crop.quad.some(([x, y]) => (x > 0.004 && x < 0.996) || (y > 0.004 && y < 0.996));
  const all = await db.pages(pg.pid), after = all.find((p) => p.pos > pg.pos)?.pos ?? pg.pos + 1;
  for (let i = 0; i < parts.length; i++) await db.savePage({ id: i ? db.uid() : pg.id, pid: pg.pid, pos: pg.pos + ((after - pg.pos) * i) / parts.length, cover: pg.cover && !i, state: 'queue', cropped, ...parts[i] });
}
export async function addPdf(pid, file, on) {
  const pdfjs = await import('pdfjs-dist'), url = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = url;
  let doc;
  try { doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), cMapUrl: base + 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: base + 'pdfjs/standard_fonts/', wasmUrl: base + 'pdfjs/wasm/', iccUrl: base + 'pdfjs/iccs/' }).promise; }
  catch (e) { throw new Error(e.name === 'PasswordException' ? `“${file.name}” tem senha. Remova a senha e importe de novo.` : `Não foi possível abrir “${file.name}”.`); }
  for (let i = 1; i <= doc.numPages; i++) {
    on?.(i, doc.numPages);
    const p = await doc.getPage(i), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(200 / 72, 2600 / Math.max(v0.width, v0.height)) }), c = document.createElement('canvas');
    c.width = Math.round(v.width); c.height = Math.round(v.height);
    await p.render({ canvas: c, viewport: v, background: '#fff' }).promise;
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
    await db.savePage({ id: db.uid(), pid, pos: await nextPos(pid), cover: false, state: 'queue', blob, thumb: await thumb(blob), w: c.width, h: c.height, pt: v0.width });
    c.width = 0; p.cleanup();
  }
  doc.loadingTask?.destroy?.();
}
export async function addFiles(pid, files, on) {
  const errs = [];
  let i = 0;
  for (const f of files) {
    try {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) await addPdf(pid, f, (a, b) => on?.(`${f.name}: página ${a} de ${b}`));
      else { on?.(`Foto ${++i} de ${files.length}`); await addPhoto(pid, f).catch((e) => { throw e.name === 'QuotaExceededError' ? e : new Error(`Este navegador não abre “${f.name}”. Use JPG, PNG, WebP ou PDF.`); }); }
    } catch (e) { errs.push(e.name === 'QuotaExceededError' ? 'O aparelho está sem espaço.' : e.message); }
  }
  return errs;
}
