import { PDFDocument, rgb, setTextRenderingMode, TextRenderingMode, setCharacterSqueeze, pushGraphicsState, popGraphicsState } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { placed } from '../lib/render.js';
import { suffix, metrics } from '../lib/fonts.js';
import { bytes, fontBytes, ptWidth, shrink, viewOf, breathe } from './common.js';

export async function makePdf(pr, pages, on) {
  const doc = await PDFDocument.create(), fonts = {};
  doc.registerFontkit(fontkit);
  doc.setTitle(pr.title || 'Sem título', { showInWindowTitleBar: true }); if (pr.author) doc.setAuthor(pr.author);
  doc.setLanguage('pt-BR'); doc.setCreator('Fólio OCR'); doc.setProducer('Fólio OCR');
  const font = async (f, s) => {
    const k = f + s;
    if (!fonts[k]) { const x = await doc.embedFont(await fontBytes(f, s), { subset: f === 'fallback', features: { liga: false, clig: false, dlig: false } }); fonts[k] = { x, set: new Set(x.getCharacterSet()) }; }
    return fonts[k];
  };
  const covers = (f, t) => [...t].every((c) => f.set.has(c.codePointAt(0)));
  for (const [n, pg] of pages.entries()) {
    on?.(n / pages.length);
    const r = pg.result, W = ptWidth(pg, pr), k = W / pg.w, H = pg.h * k, P = doc.addPage([W, H]), view = viewOf(pg, pr);
    if (view === 'facsimile' || !r) P.drawImage(await doc.embedJpg(await bytes(await shrink(pg.blob))), { x: 0, y: 0, width: W, height: H });
    if (!r) continue;
    const pic = async (blob, b) => { const d = await bytes(blob); P.drawImage(await (blob.type === 'image/png' ? doc.embedPng(d) : doc.embedJpg(d)), { x: b[0] * k, y: H - b[3] * k, width: (b[2] - b[0]) * k, height: (b[3] - b[1]) * k }); };
    if (view !== 'facsimile') for (const g of r.graphics) if (g.shapes) for (const s of g.shapes) P.drawRectangle({ x: s.b[0] * k, y: H - s.b[3] * k, width: (s.b[2] - s.b[0]) * k, height: (s.b[3] - s.b[1]) * k, color: rgb(...[1, 3, 5].map((i) => parseInt(s.c.slice(i, i + 2), 16) / 255)) }); else await pic(g.blob, g.box);
    for (const l of r.lines) {
      let ws, ghost = view === 'facsimile' || l.hidden, size = l.size, base = l.base;
      if (l.math) {
        if (!ghost && l.crop) { const m = l.img || l.crop; await pic(m.blob, m.box); }
        const m = metrics(l.text, 'tinos'), b = l.box;
        ghost = true; size = Math.min((b[3] - b[1]) * 0.7, 40); base = b[3] - 0.25 * (b[3] - b[1]);
        ws = [{ t: l.text, x: b[0], k: Math.max(0.2, Math.min(2, (b[2] - b[0]) / Math.max(1, m.w * size))), b: false, i: false }];
      } else ws = placed(l);
      const c = /^#(..)(..)(..)$/.exec(l.color || '#1a1a1a') || [0, '1a', '1a', '1a'], color = rgb(...[1, 2, 3].map((i) => parseInt(c[i], 16) / 255));
      P.pushOperators(pushGraphicsState(), setTextRenderingMode(ghost ? TextRenderingMode.Invisible : TextRenderingMode.Fill));
      for (const w of ws) {
        let f = await font(l.math ? 'tinos' : l.fam, suffix(w.b, w.i)), t = w.t;
        if (!covers(f, t)) { f = await font('fallback', 'r'); if (!covers(f, t)) t = [...t].map((q) => (f.set.has(q.codePointAt(0)) ? q : '?')).join(''); }
        // O PDF não aplica o ajuste entre pares de letras (kerning) que a tela aplica.
        const mw = metrics(w.t, l.math ? 'tinos' : l.fam, w.b, w.i).w, fix = Math.max(0.8, Math.min(1.2, mw / Math.max(0.01, f.x.widthOfTextAtSize(t, 1)))) || 1;
        P.pushOperators(setCharacterSqueeze(w.k * fix * 100));
        P.drawText(t + ' ', { x: w.x * k, y: H - base * k, size: size * k, font: f.x, color });
      }
      P.pushOperators(popGraphicsState());
    }
    await breathe();
  }
  on?.(1);
  return new Blob([await doc.save()], { type: 'application/pdf' });
}
