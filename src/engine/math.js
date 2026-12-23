// Leitor de fórmulas do Indra OCR (Apache-2.0, (c) Datalab), portado para JavaScript.
import { cropLine, padBatch, widthBatches, big } from './indra.js';

const BOS = 1, EOS = 2, SPECIAL = 4;
const STYLE = /\\(?:mathrm|mathbf|mathit|mathsf|mathtt|mathcal|mathbb|boldsymbol|textbf|textit|textrm|text|operatorname)\b|\\[,;:! %#&$]|\\q?quad\b|[{}~\s]/g;
const SYMBOL = /\\(?:pm|mp|times|cdot|div|leq|geq|le|ge|neq|ne|approx|sim|simeq|equiv|rightarrow|leftarrow|to|uparrow|downarrow|longrightarrow|circ|degree|ldots|cdots|dots|prime|bullet|star|ast|mid|vert|Rightarrow|Leftarrow|Leftrightarrow|leftrightarrow)(?![A-Za-z])/g;
const ACCENT = /^\s*\\(?:hat|bar|dot|ddot|tilde|acute|grave|breve|check)\s*\{\s*\\?[A-Za-z]{1,8}\s*\}\s*$/;
const SIG = /[^0-9a-zA-Z+\-=<>()/]/g;
const alpha = (c) => /\p{L}/u.test(c);
const fold = (c) => (c.normalize('NFKD').replace(/\p{M}/gu, '')[0] || c).toLowerCase();

export const hasMath = (t) => t.split('$').some((s, i) => i % 2 && /[\\^_]/.test(s.replace(SYMBOL, '').replace(STYLE, '')));

// Blocos iguais entre duas sequências (algoritmo do difflib).
export function matches(a, b) {
  const pos = new Map();
  b.forEach((c, j) => { pos.has(c) ? pos.get(c).push(j) : pos.set(c, [j]); });
  const out = [], stack = [[0, a.length, 0, b.length]];
  while (stack.length) {
    const [a0, a1, b0, b1] = stack.pop();
    let bi = a0, bj = b0, bk = 0, prev = new Map();
    for (let i = a0; i < a1; i++) {
      const cur = new Map();
      for (const j of pos.get(a[i]) || []) {
        if (j < b0) continue;
        if (j >= b1) break;
        const k = (prev.get(j - 1) || 0) + 1;
        cur.set(j, k);
        if (k > bk) { bk = k; bi = i - k + 1; bj = j - k + 1; }
      }
      prev = cur;
    }
    if (!bk) continue;
    out.push([bi, bj, bk]);
    stack.push([a0, bi, b0, bj], [bi + bk, a1, bj + bk, b1]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}
const ratio = (a, b) => (a.length + b.length ? (2 * matches([...a], [...b]).reduce((s, m) => s + m[2], 0)) / (a.length + b.length) : 1);

function restoreAccents(reading, draft) {
  const parts = reading.split('$').map((p) => [...p]), pos = [], b = [...draft].filter(alpha);
  parts.forEach((p, k) => { if (k % 2 === 0) p.forEach((c, i) => alpha(c) && pos.push([k, i])); });
  if (!pos.length || !b.length) return reading;
  const put = (i, j) => { const [k, q] = pos[i]; if (fold(b[j]) !== b[j].toLowerCase()) parts[k][q] = b[j]; };
  let pa = 0, pb = 0;
  for (const [i, j, k] of [...matches(pos.map(([p, q]) => fold(parts[p][q])), b.map(fold)), [pos.length, b.length, 0]]) {
    if (i - pa === j - pb && i - pa <= 2) for (let t = 0; t < i - pa; t++) put(pa + t, pb + t);
    for (let t = 0; t < k; t++) put(i + t, j + t);
    pa = i + k; pb = j + k;
  }
  return parts.map((p) => p.join('')).join('$');
}

function acceptMath(reading, draft) {
  const parts = reading.split('$');
  if (parts.some((p, i) => i % 2 === 0 && /\\[A-Za-z]/.test(p))) return null;
  const accented = [...draft].some((c) => alpha(c) && fold(c) !== c.toLowerCase());
  const spans = parts.filter((p, i) => i % 2 && !(accented && ACCENT.test(p)));
  return hasMath(spans.map((s) => `$${s}$`).join('')) ? restoreAccents(reading, draft) : null;
}

function detokenize(toks) {
  let out = '', math = null;
  for (const t of toks) {
    if (t === '$') { if (math) { out += `$${math.join(' ')}$`; math = null; } else math = []; }
    else if (math) math.push(t);
    else out += t;
  }
  if (math?.length) out += `$${math.join(' ')}$`;
  return out.split(/\s+/).filter(Boolean).join(' ');
}

export class MathReader {
  constructor(ort, S, meta, gate, accept) {
    Object.assign(this, { ort, S, cfg: meta.config, gate, acc: accept, itos: ['', '', '', '', ...meta.tokens] });
  }

  async apply(g, lines, onProgress) {
    const cand = lines.map((_, i) => i);
    if (!cand.length) return;
    const crops = cand.map((i) => cropLine(g, lines[i].box, 32)), prob = new Float64Array(cand.length);
    for (const idx of widthBatches(crops.map((c) => c.w), 64)) {
      const { a, W, H, widths } = padBatch(idx.map((i) => crops[i]));
      const { p } = await this.S.cls.run({ x: new this.ort.Tensor('float32', a, [idx.length, 1, H, W]), widths: new this.ort.Tensor('int64', widths, [idx.length]) });
      idx.forEach((i, k) => { prob[i] = p.data[k]; });
    }
    let sel = cand.map((_, k) => k).filter((k) => prob[k] > 0.5);
    const pmax = Math.max(...prob), nf = sel.length;
    sel = sel.filter((k) => this.wanted(prob[k], lines[cand[k]].text, nf, pmax, cand.length));
    let done = 0;
    for (const k of sel) {
      const ln = lines[cand[k]], [text, conf] = await this.read(g, ln.box);
      const m = text && this.accept(text, conf, ln.text, ln.conf);
      if (m && m.includes('$')) Object.assign(ln, { plain: ln.text, text: m, math: true, conf: Math.max(conf, 0.9), toks: [{ c: m, x: (ln.box[0] + ln.box[2]) / 2, p: conf }] });
      onProgress?.(++done / sel.length);
    }
  }

  wanted(p, d, nf, pmax, nc) {
    const c = [...d], n = Math.max(1, c.length), count = (f) => c.filter(f).length / n;
    const x = [p, Math.log1p(c.length), count((k) => /\p{Nd}/u.test(k)), count(alpha), count((k) => '=+-*/<>^_∑∫√≤≥±×÷∂∞≈≠∈∀∃→←|'.includes(k)),
      count((k) => '$€£¥%'.includes(k)), count((k) => k === ' '), d.split(/\s+/).filter(Boolean).length, count((k) => k > '\u036f' && k < '\u0400'),
      +d.includes('='), count((k) => /\p{Lu}/u.test(k)), Math.log1p(nf), pmax, Math.log1p(nc), 1, 0];
    return this.gate.b + this.gate.w.reduce((s, w, i) => s + w * x[i], 0) >= this.gate.z_min;
  }

  accept(text, conf, draft, rconf) {
    const parts = text.split('$'), h = this.acc;
    if (parts.some((p, i) => i % 2 === 0 && /\\[A-Za-z]|[\^_{}]/.test(p))) return null;
    const kept = acceptMath(text, draft), ok = kept === null ? 0 : 1;
    const inside = parts.reduce((s, p, i) => s + (i % 2 ? p.length : 0), 0) / Math.max(1, text.replace(/\$/g, '').length);
    const agree = ratio(draft.normalize('NFKC').replace(SIG, ''), text.replace(/\\[A-Za-z]+/g, ' ').replace(SIG, ''));
    const x = [conf, rconf, ok, inside, agree, Math.log1p(text.split(/\s+/).length), ok * conf, 0];
    const z = h.w[0] + x.reduce((s, v, i) => s + (h.w[i + 1] * (v - h.mu[i])) / h.sd[i], 0);
    return 1 / (1 + Math.exp(-z)) < h.tau ? null : kept ?? text;
  }

  async read(g, box) {
    const { Tensor } = this.ort, L = this.cfg.dec_layers, hd = this.cfg.channels / this.cfg.dec_heads;
    const { a, W, H, widths } = padBatch([cropLine(g, box, this.cfg.height)]);
    const { memory, mask } = await this.S.enc.run({ x: new Tensor('float32', a, [1, 1, H, W]), widths: new Tensor('int64', widths, [1]) });
    const cross = await this.S.init.run({ memory }), feed = {}, has = new Set(this.S.step.inputNames);
    for (let i = 0; i < L; i++) for (const n of ['k', 'v']) {
      const c = cross['cross_' + n], sz = c.data.length / L;
      feed[`cross_${n}${i}`] = new Tensor('float32', c.data.slice(i * sz, (i + 1) * sz), c.dims.slice(1));
      feed[`self_${n}${i}`] = new Tensor('float32', new Float32Array(0), [1, this.cfg.dec_heads, 0, hd]);
    }
    if (has.has('mask')) feed.mask = mask;
    let tok = BOS, sum = 0, inMath = false;
    const seq = [];
    let steps = 0;
    for (let t = 0; t < this.cfg.max_tokens - 1; t++) {
      feed.token = new Tensor('int64', big([tok]), [1]);
      feed.pos = new Tensor('int64', big([t]), []);
      const o = await this.S.step.run(feed), l = o.logits.data;
      let m = -Infinity, e = 0;
      for (let i = 0; i < l.length; i++) if (l[i] > m) { m = l[i]; tok = i; }
      for (let i = 0; i < l.length; i++) e += Math.exp(l[i] - m);
      sum += 1 / e; steps++;
      if (tok === EOS) break;
      if (steps >= 8 && sum / steps < 0.8) break;
      if (tok >= SPECIAL) {
        const s = this.itos[tok];
        if (s === '$') inMath = !inMath;
        else if (!inMath && /^\\[A-Za-z]/.test(s)) return ['', 0];
        seq.push(s);
      }
      for (let i = 0; i < L; i++) { feed['self_k' + i] = o['new_k' + i]; feed['self_v' + i] = o['new_v' + i]; }
    }
    return [detokenize(seq), steps ? sum / steps : 0];
  }
}
