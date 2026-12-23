import * as D from 'docx';
import { bytes, fontBytes, usedFonts, familyName, ptWidth, shrink, viewOf, linesOf, align, breathe } from './common.js';
import { placed } from '../lib/render.js';
import { shapeBlob } from '../lib/clean.js';
import { metrics } from '../lib/fonts.js';
import { tableRows } from './epub.js';

const { HorizontalPositionRelativeFrom: HR, VerticalPositionRelativeFrom: VR } = D;
export async function makeDocx(pr, pages, on) {
  const sections = [];
  for (const [n, pg] of pages.entries()) {
    on?.(n / pages.length);
    const r = pg.result, W = ptWidth(pg, pr), k = W / pg.w, tw = (v) => Math.round(v * k * 20), px = (v) => (v * k * 96) / 72, kids = [], anchor = [];
    const pic = async (blob, b, behind = true) => new D.ImageRun({
      type: blob.type === 'image/png' ? 'png' : 'jpg', data: await bytes(blob), transformation: { width: Math.max(1, px(b[2] - b[0])), height: Math.max(1, px(b[3] - b[1])) },
      floating: { horizontalPosition: { relative: HR.PAGE, offset: Math.round(b[0] * k * 12700) }, verticalPosition: { relative: VR.PAGE, offset: Math.round(b[1] * k * 12700) }, behindDocument: behind, wrap: { type: D.TextWrappingType.NONE }, allowOverlap: true },
    });
    const image = !r || viewOf(pg, pr) === 'facsimile';
    if (image) anchor.push(await pic(await shrink(pg.blob), [0, 0, pg.w, pg.h]));
    else {
      const tabs = r.blocks.filter((b) => b.table).map((b) => { const l = linesOf(r, b); return [Math.min(...l.map((q) => q.box[0])), Math.min(...l.map((q) => q.box[1])), Math.max(...l.map((q) => q.box[2])), Math.max(...l.map((q) => q.box[3]))]; });
      for (const g of r.graphics) if (!tabs.some((t) => g.box[1] < t[1] + 40 && g.box[3] > t[3] - 40 && g.box[0] < t[0] + 40)) anchor.push(await pic(g.blob || await shapeBlob(g), g.box));
      for (const l of r.lines) if (l.math && !l.hidden) { const m = l.img || l.crop; anchor.push(await pic(m.blob, m.box)); }
    }
    if (r && !image) for (const b of r.blocks) {
      const ls = linesOf(r, b).filter((l) => !l.hidden && !l.math);
      if (!ls.length) continue;
      const x0 = Math.min(...ls.map((l) => l.box[0])), x1 = Math.max(...ls.map((l) => l.box[2])), size = ls[0].size;
      const font = (l) => familyName(l.fam), run = (l, w, t) => new D.TextRun({ text: t, bold: !!(w.b ?? l.bold), italics: !!(w.i ?? l.italic), font: font(l), scale: l.k && Math.abs(l.k - 1) > 0.01 ? Math.round(l.k * 100) : undefined, size: Math.max(2, Math.round(l.size * k * 2)), color: (l.color || '#1a1a1a').slice(1) });
      if (b.table) {
        const l = ls[0], none = { style: D.BorderStyle.SINGLE, size: 4, color: '888888' };
        const X = b.table.xs, Y = b.table.ys, end = x1 + size * 1.4, ok = X?.every((v, i) => isFinite(v) && v > (X[i - 1] ?? -1)) && Y?.every((v, i) => isFinite(v) && v > (Y[i - 1] ?? -1));
        const cw = ok ? X.map((v, i) => Math.max(200, tw((X[i + 1] ?? end) - v))) : undefined, pad = tw(size * 0.6);
        const rows = tableRows(b.table).filter((c) => c.length).map((c, q) => new D.TableRow({ height: ok ? { value: tw((Y[q + 1] ?? 2 * Y[q] - (Y[q - 1] ?? Y[q] - 1.6 * size)) - Y[q]), rule: D.HeightRule.ATLEAST } : undefined, children: c.map((d) => new D.TableCell({ width: cw && { size: cw.slice(d.c, d.c + d.cs).reduce((a, v) => a + v, 0), type: D.WidthType.DXA }, verticalAlign: D.VerticalAlign.CENTER, margins: { left: pad, right: 0 }, rowSpan: d.rs, columnSpan: d.cs, borders: { top: none, bottom: none, left: none, right: none }, children: [new D.Paragraph({ children: [run({ ...l, bold: q < b.table.head, italic: false }, {}, d.text)] })] })) }));
        kids.push(new D.Table({ rows, columnWidths: cw, layout: cw ? D.TableLayoutType.FIXED : undefined, width: { size: cw ? cw.reduce((a, v) => a + v, 0) : tw(x1 - x0 + size * 2), type: D.WidthType.DXA }, float: { horizontalAnchor: D.TableAnchorType.PAGE, verticalAnchor: D.TableAnchorType.PAGE, absoluteHorizontalPosition: tw(x0 - size * 0.6), absoluteVerticalPosition: tw(Math.min(...ls.map((q) => q.box[1])) - size * 0.4) } }));
        kids.push(new D.Paragraph({ spacing: { line: 20, lineRule: D.LineRuleType.EXACT, before: 0, after: 0 }, children: [] }));
        continue;
      }
      // Colunas dentro do mesmo bloco viram quadros separados.
      const cols = ls.reduce((o, l) => { const c = o[o.length - 1]; if (c && l.base > c[c.length - 1].base + 0.5 * l.size) c.push(l); else o.push([l]); return o; }, []);
      for (const c of cols) {
        const cx = Math.min(...c.map((l) => l.box[0])), cr = Math.max(...c.map((l) => l.box[2])), al = align(c, pg.w), lead = c.length > 1 ? (c[c.length - 1].base - c[0].base) / (c.length - 1) : c[0].size * 1.2, m = metrics('x', c[0].fam);
        for (const l of c) { const p = placed(l).map((q) => [q.k, q.t.length]), t = p.reduce((a, q) => a + q[1], 0); l.k = Math.max(0.7, Math.min(1.4, p.reduce((a, q) => a + q[0] * q[1], 0) / Math.max(1, t))); }
        const kidsR = [];
        c.forEach((l, i) => { if (i) kidsR.push(new D.TextRun({ break: 1 })); l.words.forEach((w, j) => kidsR.push(run(l, w, w.t + (j < l.words.length - 1 ? ' ' : '')))); });
        const slack = 0.06 * (cr - cx) + size;
        kids.push(new D.Paragraph({
          frame: { type: 'absolute', position: { x: Math.max(1, tw(al === 'center' ? cx - slack / 2 : cx)), y: Math.max(1, tw(c[0].base - lead / 2 - ((m.fa - m.fd) / 2) * c[0].size)) }, width: tw(cr - cx + slack), height: tw(lead * c.length), anchor: { horizontal: D.FrameAnchorType.PAGE, vertical: D.FrameAnchorType.PAGE }, wrap: D.FrameWrap.NONE, rule: D.HeightRule.EXACT },
          alignment: al === 'center' ? D.AlignmentType.CENTER : D.AlignmentType.LEFT,
          indent: al !== 'center' && c.length > 1 && c[0].box[0] - cx > 0.8 * size ? { firstLine: tw(c[0].box[0] - cx) } : undefined,
          spacing: { line: Math.max(20, tw(lead)), lineRule: D.LineRuleType.EXACT, before: 0, after: 0 }, children: kidsR,
        }));
      }
    }
    sections.push({ properties: { page: { size: { width: Math.round(W * 20), height: Math.round(pg.h * k * 20) }, margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 } } }, children: [...kids, new D.Paragraph({ spacing: { line: 20, lineRule: D.LineRuleType.EXACT, before: 0, after: 0 }, children: anchor })] });
    await breathe();
  }
  on?.(1);
  // As fontes vão dentro do arquivo: o Word mostra a página certa mesmo sem elas instaladas.
  const fonts = {}, FACE = { r: 'data', b: 'bold', i: 'italic', bi: 'boldItalic' };
  for (const [f, x] of Object.values(usedFonts(pages.filter((p) => p.result && viewOf(p, pr) !== 'facsimile')))) { const o = (fonts[f] ||= { name: familyName(f), data: await fontBytes(f, 'r') }); o[FACE[x]] = await fontBytes(f, x); }
  return D.Packer.toBlob(new D.Document({ fonts: Object.values(fonts), title: pr.title || 'Sem título', creator: pr.author || 'Fólio OCR', sections }));
}
