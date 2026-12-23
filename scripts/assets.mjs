// Copia para public/ os arquivos que o app carrega em tempo de execução.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
const N = 'node_modules/', cp = (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.cpSync(a, b, { recursive: true }); };
for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) cp(`${N}onnxruntime-web/dist/${f}`, `public/ort/${f}`);
cp(`${N}tesseract.js/dist/worker.min.js`, 'public/tess/worker.min.js');
for (const v of ['', '-simd', '-relaxedsimd']) cp(`${N}tesseract.js-core/tesseract-core${v}-lstm.wasm.js`, `public/tess/tesseract-core${v}-lstm.wasm.js`);
for (const l of ['por', 'eng']) cp(`${N}@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, `public/tess/${l}.traineddata.gz`);
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) if (fs.existsSync(`${N}pdfjs-dist/${d}`)) cp(`${N}pdfjs-dist/${d}`, `public/pdfjs/${d}`);

// WOFF -> TTF, para usar o mesmo arquivo na tela, no PDF e no EPUB.
function ttf(b) {
  const n = b.readUInt16BE(12), out = [Buffer.alloc(12 + 16 * n)], p = 2 ** Math.floor(Math.log2(n));
  b.copy(out[0], 0, 4, 8); out[0].writeUInt16BE(n, 4); out[0].writeUInt16BE(p * 16, 6); out[0].writeUInt16BE(Math.log2(p), 8); out[0].writeUInt16BE((n - p) * 16, 10);
  let off = out[0].length;
  for (let i = 0; i < n; i++) {
    const e = 44 + i * 20, o = b.readUInt32BE(e + 4), c = b.readUInt32BE(e + 8), l = b.readUInt32BE(e + 12), raw = b.subarray(o, o + c), d = c < l ? zlib.inflateSync(raw) : raw;
    const r = 12 + i * 16;
    b.copy(out[0], r, e, e + 4); out[0].writeUInt32BE(b.readUInt32BE(e + 16), r + 4); out[0].writeUInt32BE(off, r + 8); out[0].writeUInt32BE(l, r + 12);
    const pad = (4 - (l % 4)) % 4;
    out.push(d, Buffer.alloc(pad)); off += l + pad;
  }
  return Buffer.concat(out);
}
fs.mkdirSync('public/fonts', { recursive: true });
for (const f of ['tinos', 'eb-garamond', 'libre-baskerville', 'arimo', 'source-sans-3', 'cousine'])
  for (const [w, s, o] of [[400, 'normal', 'r'], [700, 'normal', 'b'], [400, 'italic', 'i'], [700, 'italic', 'bi']])
    fs.writeFileSync(`public/fonts/${f}-${o}.ttf`, ttf(fs.readFileSync(`${N}@fontsource/${f}/files/${f}-latin-${w}-${s}.woff`)));
if (!fs.existsSync('public/fonts/fallback.ttf')) {
  const r = await fetch('https://raw.githubusercontent.com/google/fonts/main/ofl/tinos/Tinos-Regular.ttf');
  if (!r.ok) throw new Error('fallback.ttf ' + r.status);
  fs.writeFileSync('public/fonts/fallback.ttf', Buffer.from(await r.arrayBuffer()));
}
