// Trabalhador: prepara fotos e lê páginas sem travar a interface. Nada sai do aparelho.
import * as ort from 'onnxruntime-web/wasm';
import { Indra, wordsOf } from './indra.js';
import { MathReader } from './math.js';
import { TableReader } from './table.js';
import { fromRGBA, rot90 } from './img.js';
import { findQuad, findGutter, quadSize, warp, flatten, measureLine, findGraphics, cutGraphic } from './page.js';

const HF = 'https://huggingface.co/datalab-to/indra-ocr/resolve/v1.2.0/';
const MAX = 2600;
let base = '', engine = null, state = null;

const post = (m, t) => self.postMessage(m, t || []);

async function pixels(blob, max = 5000) {
  const bmp = await createImageBitmap(blob), s = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close();
  return { d: ctx.getImageData(0, 0, w, h).data, w, h };
}

async function encode(d, w, h, type = 'image/jpeg', quality = 0.88) {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').putImageData(new ImageData(d, w, h), 0, 0);
  return c.convertToBlob({ type, quality });
}

async function model(name, note) {
  const url = HF + name, cache = await caches.open('folio-modelos-v1.2.0').catch(() => null);
  let r = await cache?.match(url);
  if (!r) {
    note(name);
    r = await fetch(url);
    if (!r.ok) throw new Error(`Não foi possível baixar o modelo ${name} (${r.status}).`);
    await cache?.put(url, r.clone()).catch(() => {});
  }
  return r;
}

async function load(opts, note) {
  if (!engine) {
    ort.env.wasm.wasmPaths = base + 'ort/';
    ort.env.wasm.numThreads = opts.threads;
    engine = { S: {} };
  }
  const get = async (f) => ort.InferenceSession.create(new Uint8Array(await (await model(f + '.onnx', note)).arrayBuffer()), { enableCpuMemArena: false });
  const json = async (f) => (await model(f + '.json', note)).json();
  if (!engine.indra) {
    const [meta, ...s] = await Promise.all([json('meta'), get('det'), get('rec'), get('order'), get('orient'), get('tsr_rel'), get('tsr_split'), get('tsr_refine')]);
    engine.indra = new Indra(ort, { det: s[0], rec: s[1], order: s[2], orient: s[3] }, JSON.parse(meta.vocab).chars, { table: new TableReader(ort, { rel: s[4], split: s[5], refine: s[6] }) });
  }
  if (opts.math && !engine.math) {
    const [meta, gate, acc, cls, enc, init, step] = await Promise.all([json('math_meta'), json('math_gate'), json('math_accept'), get('mathcls'), get('math_enc'), get('math_dec_init'), get('math_dec_step_kv')]);
    engine.math = new MathReader(ort, { cls, enc, init, step }, meta, gate, acc);
  }
  engine.indra.math = opts.math ? engine.math : null;
  return engine.indra;
}

// Gira a imagem colorida: quartos de volta e depois a inclinação fina.
async function straighten(p, quarter, skew) {
  if (!quarter && !skew) return p;
  const bmp = await createImageBitmap(new ImageData(p.d, p.w, p.h)), odd = quarter % 2, w = odd ? p.h : p.w, h = odd ? p.w : p.h;
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const e = (3 * p.w + 5) * 4;
  ctx.fillStyle = `rgb(${p.d[e]},${p.d[e + 1]},${p.d[e + 2]})`; ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2); ctx.rotate((quarter * Math.PI) / 2 - (skew * Math.PI) / 180);
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, -p.w / 2, -p.h / 2); bmp.close();
  return { d: ctx.getImageData(0, 0, w, h).data, w, h };
}

const api = {
  init(a) { base = a.base; },

  async analyze({ blob }) {
    const p = await pixels(blob, 1600), g = fromRGBA(p.d, p.w, p.h), { quad, found } = findQuad(g), [qw, qh] = quadSize(quad, p.w, p.h);
    const spread = qw / qh > 1.12, W = 400, H = Math.max(50, Math.round((400 * qh) / qw));
    return { quad, found, spread, gutter: spread ? findGutter(fromRGBA(warp(p.d, p.w, p.h, quad, 0, 1, W, H), W, H)) : 0.5 };
  },

  async cut({ blob, quad, spread, gutter, turn = 0 }) {
    const p = await pixels(blob), [qw, qh] = quadSize(quad, p.w, p.h), full = quad.every(([x, y]) => (x === 0 || x === 1) && (y === 0 || y === 1));
    const out = [];
    for (const [a, b] of spread ? [[0, gutter], [gutter, 1]] : [[0, 1]]) {
      const w0 = qw * (b - a), s = Math.min(1, MAX / Math.max(w0, qh)), W = Math.round(w0 * s), H = Math.round(qh * s);
      let r = full && !spread && s === 1 ? p : { d: warp(p.d, p.w, p.h, quad, a, b, W, H), w: W, h: H };
      if (turn) r = await straighten(r, turn, 0);
      const k = 320 / Math.max(r.w, r.h), th = new OffscreenCanvas(Math.max(1, Math.round(r.w * k)), Math.max(1, Math.round(r.h * k))), bmp = await createImageBitmap(new ImageData(r.d, r.w, r.h));
      const c = th.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(bmp, 0, 0, th.width, th.height); bmp.close();
      out.push({ blob: await encode(r.d, r.w, r.h), thumb: await th.convertToBlob({ type: 'image/jpeg', quality: 0.8 }), w: r.w, h: r.h });
    }
    return out;
  },

  // Primeira leitura (Indra). Devolve as linhas em dúvida recortadas para o Tesseract.
  async read({ blob, opts, id }) {
    const note = (stage, p) => post({ id, progress: { stage, p } });
    const ind = await load(opts, (f) => note('download', f));
    let p = await pixels(blob);
    const g0 = fromRGBA(p.d, p.w, p.h);
    note('turn', 0);
    const { quarter, skew } = await ind.findTurn(g0, !opts.cover);
    const turned = quarter || skew;
    p = await straighten(p, quarter, skew);
    const flat = (!opts.cover && flatten(p.d, p.w, p.h)) || p.d, g = fromRGBA(flat, p.w, p.h);
    const { blocks, unread } = await ind.read(g, note);
    let n = 0;
    // A caixa da fórmula cresce enquanto houver tinta na borda (raízes, barras e somatórios passam do limite lido).
    const grow = (box, all) => {
      const b = box.map((v, i) => Math.round(Math.max(0, Math.min(i % 2 ? p.h : p.w, v)))), lim = Math.round(0.8 * (b[3] - b[1])), o = [...b];
      const ink = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (g.d[y * p.w + x] < 150) return true; return false; };
      const free = (d) => !all.some((q) => q.box !== box && q.box[0] < d[2] && q.box[2] > d[0] && q.box[1] < d[3] && q.box[3] > d[1] && !(q.box[0] < o[2] && q.box[2] > o[0] && q.box[1] < o[3] && q.box[3] > o[1]));
      for (let more = true; more;) {
        more = false;
        for (const s of [0, 1, 2, 3]) {
          const d = [...b], up = s > 1 ? 1 : -1; d[s] += up;
          if (d[s] < 0 || d[s] > (s % 2 ? p.h : p.w) || Math.abs(d[s] - o[s]) > lim || !free(d)) continue;
          const e = s === 0 ? [b[0], b[1], b[0] + 1, b[3]] : s === 1 ? [b[0], b[1], b[2], b[1] + 1] : s === 2 ? [b[2] - 1, b[1], b[2], b[3]] : [b[0], b[3] - 1, b[2], b[3]];
          if (ink(...e)) { b[s] = d[s]; more = true; }
        }
      }
      return b;
    };
    const lines = [], recheck = [], add = (l, b) => {
      const ln = { id: n++, block: b, box: l.box.map((v) => Math.round(v * 10) / 10), text: l.text, conf: l.conf, words: [] };
      if (!l.math && (/\$.*[\\^_]/.test(l.text) || /^\$.*\{.*\$$/.test(l.text))) l.math = true; // fórmula escrita pelo leitor comum
      if (l.math) { ln.math = true; ln.plain = l.plain; }
      else ln.words = wordsOf(l).map((w) => ({ t: w.text, x0: w.box[0], x1: w.box[2], c: Math.round(w.conf * 1000) / 1000 }));
      lines.push(ln);
      return ln;
    };
    const bl = blocks.map((b, i) => ({ label: b.label, table: b.table || undefined, lines: b.lines.map((l) => add(l, i).id) }));
    for (const l of unread) add(l, -1);
    for (const l of lines) if (l.math) l.box = grow(l.box, lines);
    for (const l of lines) if (!l.math && (l.conf < 0.93 || l.words.some((w) => w.c < 0.55))) {
      const h = l.box[3] - l.box[1], x0 = Math.max(0, Math.floor(l.box[0] - 0.3 * h)), x1 = Math.min(p.w, Math.ceil(l.box[2] + 0.3 * h)), y0 = Math.max(0, Math.floor(l.box[1] - 0.2 * h)), y1 = Math.min(p.h, Math.ceil(l.box[3] + 0.2 * h));
      if (x1 - x0 < 6 || y1 - y0 < 6) continue;
      // O Tesseract lê melhor com letras de cerca de 40 px, cercadas de branco.
      const k = Math.max(0.5, Math.min(3, 44 / h)), c = new OffscreenCanvas(Math.round((x1 - x0) * k) + 24, Math.round((y1 - y0) * k) + 24), bmp = await createImageBitmap(new ImageData(flat, p.w, p.h), x0, y0, x1 - x0, y1 - y0);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, 12, 12, c.width - 24, c.height - 24); bmp.close();
      recheck.push({ id: l.id, blob: await c.convertToBlob({ type: 'image/png' }) });
    }
    state = { id, p, flat, g };
    return { w: p.w, h: p.h, blocks: bl, lines, recheck, image: turned ? await encode(p.d, p.w, p.h) : null };
  },

  // Depois da segunda leitura: medidas das linhas e figuras.
  async finish({ lines, opts }) {
    const { p, flat, g } = state, maps = [];
    for (const l of lines) { const m = measureLine(flat, g, l); if (m) maps.push({ id: l.id, ...m }); }
    const { graphics, erase } = findGraphics(flat, p.w, p.h, lines);
    const out = [];
    for (const gr of graphics) { const c = cutGraphic(opts.cover ? p.d : flat, p.w, gr, erase); out.push({ box: gr.box, photo: gr.photo, blob: await encode(c.d, c.w, c.h, gr.photo ? 'image/jpeg' : 'image/png') }); }
    for (const l of lines) if (l.math) { const h = l.box[3] - l.box[1], q = { photo: false, box: [l.box[0] - h * 0.12, l.box[1] - h * 0.12, l.box[2] + h * 0.12, l.box[3] + h * 0.12].map((v, i) => Math.round(Math.max(0, Math.min(i % 2 ? p.h : p.w, v)))) }, c = cutGraphic(flat, p.w, q, []); l.crop = { box: q.box, blob: await encode(c.d, c.w, c.h, 'image/png') }; }
    state = null;
    return { lines, graphics: out, maps };
  },
};

self.onmessage = async ({ data }) => {
  try { post({ id: data.id, ok: await api[data.op](data) }); }
  catch (e) { console.error(e); post({ id: data.id, error: String(e?.message || e) }); }
};
