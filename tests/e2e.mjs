// Percorre o app no Chrome: foto -> recorte -> leitura -> revisão -> exportação.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'fs';
const port = +(process.env.PORT || 4181), out = 'tests/out/', srv = process.env.URL ? null : await preview({ preview: { port, strictPort: true }, logLevel: 'error' });
const url = process.env.URL || `http://localhost:${port}/`, files = (process.argv[2] || 'foto.jpg').split(','), tag = process.argv[3] || 'a', math = process.argv[4] !== 'nomath';
const ctx = await chromium.launchPersistentContext(`tests/out/perfil-${tag}`, { channel: 'chrome', viewport: { width: 1320, height: 900 }, acceptDownloads: true }), p = ctx.pages()[0];
const T = Date.now(), log = (...a) => console.log(((Date.now() - T) / 1000).toFixed(1) + 's', ...a), shot = (n) => p.screenshot({ path: `${out}${tag}-${n}.png` });
await ctx.addInitScript(() => { globalThis.FOLIO_LOG = true; });
p.on('console', (m) => m.type() === 'debug' && console.log('   ', m.text()));
p.on('pageerror', (e) => log('ERRO', e.message)); p.on('console', (m) => ['error', 'warning'].includes(m.type()) && log(m.type(), m.text().slice(0, 300)));
try {
  await p.goto(url); await p.getByText('Biblioteca').first().waitFor(); log('isolado', await p.evaluate(() => crossOriginIsolated)); await shot('1-inicio');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.getByText('Converter arquivos').click()]);
  await fc.setFiles(files.map((f) => 'tests/pages/' + f));
  await p.waitForURL(/recorte|#\/p\/\w+$/); await p.waitForTimeout(600);
  if (p.url().includes('recorte')) { await shot('2-recorte'); await p.getByRole('button', { name: files.length > 1 ? /Confirmar todas/ : 'Confirmar' }).click(); await p.waitForURL(/#\/p\/\w+$/, { timeout: 30000 }); log('recortado'); }
  if (process.env.CAPA) { await p.waitForTimeout(500); await p.evaluate(() => new Promise((ok) => { const q = indexedDB.open('folio-ocr'); q.onsuccess = () => { const o = q.result.transaction('pages', 'readwrite').objectStore('pages'), g = o.getAll(); g.onsuccess = () => { const x = g.result.sort((a, b) => a.created - b.created || a.pos - b.pos).at(-1); x.cover = true; o.put(x).onsuccess = ok; }; }; })); await p.reload(); await p.waitForTimeout(500); }
  if (!math) { await p.getByText('Ajustes').click(); await p.getByText('Ler fórmulas').click(); await p.getByText('Pronto').click(); }
  await p.locator('input.ti').fill('O Relojoeiro de Olinda'); await p.locator('input.au').fill('Maria do Carmo Falcão'); await p.locator('input.au').blur();
  await p.waitForTimeout(300); await p.getByRole('button', { name: /^Ler p/ }).click();
  await p.exposeFunction('tick', (s) => log('  >', s)); await p.evaluate(() => { let l = ''; const f = () => { const t = document.querySelector('.note[role=status] b')?.textContent; if (t && t !== l) tick((l = t)); requestAnimationFrame(f); }; f(); });
  await p.waitForTimeout(1500); await shot('3-lendo');
  await p.waitForFunction(() => !document.querySelector('.note progress') && document.querySelectorAll('.st').length, null, { timeout: 75000 }); log('lido'); await p.waitForTimeout(300); await shot('4-livro');
  const id = p.url().match(/p\/(\w+)/)[1];
  const data = await p.evaluate(async (id) => { const d = await new Promise((r) => { const q = indexedDB.open('folio-ocr'); q.onsuccess = () => r(q.result); }); const g = await new Promise((r) => { const q = d.transaction('pages').objectStore('pages').getAll(); q.onsuccess = () => r(q.result); }); return g.filter((x) => x.pid === id).sort((a, b) => a.pos - b.pos).map((x) => ({ id: x.id, state: x.state, err: x.err, num: x.num, w: x.w, h: x.h, r: x.result && { blocks: x.result.blocks, graphics: x.result.graphics.map((g) => [g.photo, g.box]), lines: x.result.lines.map((l) => ({ t: l.text, c: +l.conf.toFixed(2), f: l.fam, s: l.size, b: l.bold, i: l.italic, col: l.color, h: l.hidden, q: l.q || l.words.filter((w) => w.q).map((w) => w.t + '<' + (w.alt || '')).join(','), st: l.words.filter((w) => w.b !== undefined || w.i !== undefined).map((w) => w.t).join(' '), g: l.words.filter((w) => w.gb !== undefined).map((w) => w.gb + '/' + w.gi).join(' '), ex: l.words.filter((w) => w.exact).length + '/' + l.words.length })) } })); }, id);
  fs.writeFileSync(`${out}${tag}.json`, JSON.stringify(data));
  for (const [i, x] of data.entries()) { log(`página ${i + 1}`, x.state, x.err || '', 'nº', x.num, x.w + 'x' + x.h, 'figuras', JSON.stringify(x.r?.graphics)); for (const l of x.r?.lines || []) console.log('  ', l.c, l.f, l.s, l.b ? 'N' : '', l.i ? 'I' : '', l.h ? 'oculta' : '', l.ex, l.t, l.st ? `{estilo: ${l.st}}` : '', l.q ? `[?${l.q}]` : '', l.col, l.g); }
  for (const [i, x] of data.entries()) { await p.goto(`${url}#/p/${id}/editar/${x.id}`); await p.locator('.page .l span').first().waitFor(); await p.waitForTimeout(400); await p.locator('.page').screenshot({ path: `${out}${tag}-pag${i + 1}.png` }); if (i < 2) await shot(`5-editor${i + 1}`); }
  await p.goto(`${url}#/p/${id}`); await p.getByRole('button', { name: 'Exportar' }).click(); await p.waitForTimeout(200); await shot('6-exportar');
  for (const f of ['PDF pesquisável', 'EPUB de layout fixo', 'EPUB refluível', 'Word']) { await p.getByText(f, { exact: true }).click(); const [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.getByRole('button', { name: 'Gerar arquivo' }).click()]); const n = `${out}${tag}-${f.split(' ').pop()}.${d.suggestedFilename().split('.').pop()}`; await d.saveAs(n); log(f, d.suggestedFilename(), fs.statSync(n).size); await p.waitForTimeout(200); }
} catch (e) { log('FALHOU', e.message.slice(0, 600)); await shot('falha'); process.exitCode = 1; }
await ctx.close(); await srv?.close?.(); process.exit();
