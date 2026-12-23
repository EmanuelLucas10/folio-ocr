// Baixa, assim que o site abre, tudo o que o app usa: modelos do Indra, Tesseract, PDF, fontes e exportadores.
import { simd, relaxedSimd } from 'wasm-feature-detect';
const HF = 'https://huggingface.co/datalab-to/indra-ocr/resolve/v1.2.0/', BOX = 'folio-modelos-v1.2.0', base = new URL('./', document.baseURI).href;
// Tamanhos em bytes, para o progresso ser real desde o início.
const READ = { 'meta.json': 212035, 'det.onnx': 389948, 'rec.onnx': 5040846, 'order.onnx': 3025760, 'orient.onnx': 371802, 'tsr_rel.onnx': 5632014, 'tsr_split.onnx': 1521197, 'tsr_refine.onnx': 472688 };
const MATH = { 'math_meta.json': 29820, 'math_gate.json': 332, 'math_accept.json': 661, 'mathcls.onnx': 191005, 'math_enc.onnx': 9889575, 'math_dec_init.onnx': 1356364, 'math_dec_step_kv.onnx': 13307265 };

export const load = { state: 'check', got: 0, total: 0, read: false }; // state: check, get, ok, err
const subs = new Set(), ping = () => subs.forEach((f) => f());
export const onLoad = (f) => { subs.add(f); return () => subs.delete(f); };

async function get(url, size, keep) {
  let mine = 0;
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status} em ${url}`);
      const rd = r.body.getReader(), parts = [];
      for (let t = 0; ;) {
        const { done, value } = await rd.read();
        if (done) break;
        if (keep) parts.push(value);
        const n = Math.min(value.length, size - mine); mine += n; load.got += n;
        if (performance.now() - t > 200) { t = performance.now(); ping(); }
      }
      if (keep) await keep.put(url, new Response(new Blob(parts), { headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } }));
      load.got += size - mine; ping();
      return;
    } catch (e) {
      load.got -= mine; mine = 0; ping();
      if (k >= 2 || !navigator.onLine) throw e;
      await new Promise((s) => setTimeout(s, 1500 * (k + 1)));
    }
  }
}
const pool = async (jobs, n) => { const q = jobs.slice(); await Promise.all(Array.from({ length: n }, async () => { while (q.length) await q.shift()(); })); };

let run = null, first = null;
export function preload() {
  if (run) return run;
  let ready, fail; first = new Promise((a, b) => { ready = a; fail = b; }); first.catch(() => {});
  return (run = (async () => {
    Object.assign(load, { state: 'check', got: 0, total: 0 }); ping();
    try {
      const box = await caches.open(BOX), have = new Set((await box.keys()).map((r) => r.url)), hf = (o) => Object.entries(o).filter(([f]) => !have.has(HF + f)).map(([f, s]) => ({ url: HF + f, size: s, keep: box }));
      const read = hf(READ), math = hf(MATH); let app = [];
      if (navigator.serviceWorker?.controller) {
        const list = await fetch(base + 'app.json').then((r) => (r.ok ? r.json() : [])).catch(() => []), core = `tess/tesseract-core${(await relaxedSimd()) ? '-relaxedsimd' : (await simd()) ? '-simd' : ''}-lstm.wasm.js`;
        const mine = new Set((await (await caches.open('folio-app-1')).keys()).map((r) => r.url));
        app = list.filter(([f]) => !mine.has(base + f) && (!f.startsWith('tess/tesseract-core') || f === core)).map(([f, s]) => ({ url: base + f, size: s }));
      }
      load.total = [...read, ...math, ...app].reduce((s, f) => s + f.size, 0);
      load.read = !read.length;
      if (load.total) { load.state = 'get'; navigator.storage?.persist?.().catch(() => {}); }
      ping();
      const job = (f) => () => get(f.url, f.size, f.keep), need = app.filter((f) => f.url.includes('/ort/'));
      await pool([...read, ...need].sort((a, b) => b.size - a.size).map(job), 4);
      load.read = true; ready(); ping();
      await pool([...app.filter((f) => !need.includes(f)), ...math].sort((a, b) => b.size - a.size).map(job), 4);
      load.state = 'ok';
    } catch (e) { console.warn('Download dos modelos interrompido', e); load.state = 'err'; run = null; fail(e); }
    ping();
  })());
}
// A leitura espera só pelo que ela usa; com fórmulas, pelo pacote inteiro.
export async function ready(math) {
  if (load.state === 'ok') return;
  const p = preload();
  await first;
  if (math) await p;
}
addEventListener('online', () => { if (load.state === 'err') preload(); });
