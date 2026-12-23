// Roda o motor Indra portado no Node, para comparar com o pacote original.
import { createRequire } from 'module';
import fs from 'fs';
import { PNG } from 'pngjs';
import { Indra } from '../src/engine/indra.js';
import { MathReader } from '../src/engine/math.js';
import { TableReader } from '../src/engine/table.js';
import { fromRGBA, rot90, rotate } from '../src/engine/img.js';
const ort = createRequire(import.meta.url)('onnxruntime-web/wasm');
ort.env.wasm.numThreads = 1;
const D = process.argv[2], J = (f) => JSON.parse(fs.readFileSync(`${D}/${f}.json`, 'utf8'));
const s = (f) => ort.InferenceSession.create(new Uint8Array(fs.readFileSync(`${D}/${f}.onnx`)));
const S = { det: await s('det'), rec: await s('rec'), order: await s('order'), orient: await s('orient') };
const math = new MathReader(ort, { cls: await s('mathcls'), enc: await s('math_enc'), init: await s('math_dec_init'), step: await s('math_dec_step_kv') }, J('math_meta'), J('math_gate'), J('math_accept'));
const table = new TableReader(ort, { rel: await s('tsr_rel'), split: await s('tsr_split'), refine: await s('tsr_refine') });
const eng = new Indra(ort, S, JSON.parse(J('meta').vocab).chars, { math, table });
for (const n of process.argv.slice(3)) {
  const png = PNG.sync.read(fs.readFileSync(`tests/pages/${n}.png`));
  let g = fromRGBA(png.data, png.width, png.height), t = Date.now();
  const { quarter, skew } = await eng.findTurn(g);
  g = rot90(g, -quarter); if (skew) g = rotate(g, skew);
  const r = await eng.read(g);
  console.log('==', n, (Date.now() - t) / 1000, 's rot', quarter * 90, 'skew', skew);
  for (const b of r.blocks) for (const l of b.lines) console.log(JSON.stringify(l.box.map(Math.round)), l.conf.toFixed(3), l.text);
  console.log(JSON.stringify(r.blocks.map((b) => [b.label, b.bbox.map(Math.round)])));
  for (const b of r.blocks) if (b.table) console.log(b.table.rows, b.table.cols, b.table.head, b.table.cells.map((c) => `${c.r},${c.c}${c.cs > 1 ? 'x' + c.cs : ''}:${c.text}`).join(' | '), 'fora:', b.table.outside);
  console.log('sem leitura', r.unread.length);
}
