// Terceira parte: versão, download inicial, Flash, 2 páginas por foto, lupa, foco dos diálogos e perguntas dentro do app.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'fs';
const two = process.argv[2] === '2', port = two ? 4191 : 4192, tag = two ? 'f2' : 'f1', out = 'tests/out/', srv = process.env.URL ? null : await preview({ preview: { port, strictPort: true }, logLevel: 'error' });
const url = process.env.URL || `http://localhost:${port}/`, T = Date.now(), log = (...a) => console.log(tag, ((Date.now() - T) / 1000).toFixed(1) + 's', ...a), must = (ok, m) => { log(ok ? 'ok' : 'FALHOU', m); if (!ok) process.exitCode = 1; };
fs.rmSync(`${out}perfil-${tag}`, { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(`${out}perfil-${tag}`, { channel: 'chrome', viewport: two ? { width: 812, height: 375 } : { width: 375, height: 812 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['camera'], args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${process.cwd()}/tests/out/flash${two ? 2 : 1}.mjpeg`] }), p = ctx.pages()[0];
p.on('dialog', (d) => { must(false, 'aviso nativo do navegador: ' + d.message()); d.dismiss(); });
p.on('pageerror', (e) => must(false, e.message)); p.on('console', (m) => ['error', 'warning'].includes(m.type()) && log(m.type(), m.text().slice(0, 300)));
const shot = async (n) => { await p.screenshot({ path: `${out}${tag}-${n}.png` }); const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); if (w[0] > w[1]) must(false, 'estoura a largura em ' + n + ' ' + w); };
const crops = (id) => p.evaluate((id) => new Promise((r) => { const q = indexedDB.open('folio-ocr'); q.onsuccess = () => { const g = q.result.transaction('pages').objectStore('pages').getAll(); g.onsuccess = () => r(g.result.filter((x) => x.pid === id).sort((a, b) => a.pos - b.pos).map((x) => ({ cover: x.cover, state: x.state, w: x.w, h: x.h, ...(x.crop || {}) }))); }; }), id);
try {
  await p.goto(url); await p.locator('.ver').waitFor(); must(/versão 1\.\d+\.\d+/.test(await p.locator('.ver').innerText()), 'versão no fim da página inicial: ' + (await p.locator('.ver').innerText()));
  await p.getByText('Preparando o app').waitFor({ timeout: 8000 }).then(() => log('ok download começou sozinho'), () => must(false, 'download não começou')); await shot('1-inicio');
  await p.getByRole('button', { name: 'Escanear livro' }).click(); await p.locator('video').waitFor(); const id = p.url().match(/p\/(\w+)/)[1];
  if (two) await p.getByRole('button', { name: '2 páginas' }).click();
  await p.getByRole('button', { name: 'Flash' }).click();
  const says = new Set(), t0 = Date.now(); let n = 0;
  while (n < 3 && Date.now() - t0 < 40000) { says.add(await p.locator('.cam .msg').innerText()); const k = +((await p.locator('.cam').innerText()).match(/Pronto \((\d+)\)/)?.[1] || 0); if (k !== n) { n = k; log('disparo automático', n); if (n < 3) await shot('2-camera' + n); } await p.waitForTimeout(60); }
  log('mensagens:', [...says].join(' | ')); must(n >= 3, `Flash tirou ${n} fotos`);
  await p.waitForTimeout(700);
  await p.getByRole('button', { name: 'Manual' }).click(); const k0 = (await crops(id)).length; await p.waitForTimeout(5000); must((await crops(id)).length === k0, 'no Manual nada dispara sozinho'); await shot('3-manual');
  const c = await crops(id); log(JSON.stringify(c.map((x) => ({ capa: x.cover, achou: x.found, duas: x.spread, div: x.gutter?.toFixed(3) }))));
  must(c.every((x) => x.found) && c.slice(1).every((x) => x.spread === two) && !c[0].spread, two ? 'cada foto separou duas páginas' : 'cada foto tem uma página');
  await p.getByRole('button', { name: /^Pronto/ }).click(); await p.getByText('Conferir a capa').waitFor(); await p.waitForTimeout(700); await shot('4-recorte');
  if (!two) {
    const knob = p.getByRole('button', { name: 'Canto superior direito' }), b = await knob.boundingBox(); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    const L = p.locator('.lupa'); await L.waitFor(); await p.waitForTimeout(300); await shot('5-lupa');
    must(JSON.stringify((await crops(id))[0].quad) && (await knob.boundingBox()).x === b.x, 'tocar no canto só abre a lupa');
    const cv = await L.locator('canvas').boundingBox(); await p.mouse.move(cv.x + 90, cv.y + 90); await p.mouse.down(); await p.mouse.move(cv.x + 50, cv.y + 90, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(100);
    const d = (await knob.boundingBox()).x - b.x; must(d > 5 && d < 15, `arrastar 40 px na lupa move ${d.toFixed(1)} px`);
    const b2 = await knob.boundingBox(); for (let i = 0; i < 8; i++) await L.getByRole('button', { name: 'Mover para baixo' }).click(); await p.waitForTimeout(100); must((await knob.boundingBox()).y > b2.y, 'setas movem o canto aos poucos');
    must(await p.evaluate(() => { const i = document.querySelector('.stage img'), s = document.querySelector('.stage'), e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); s.dispatchEvent(e); return e.defaultPrevented && getComputedStyle(i).pointerEvents === 'none' && document.elementFromPoint(...(() => { const r = i.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()) !== i; }), 'segurar o dedo na foto não abre o menu da imagem');
    await p.mouse.move(b2.x + 24, (await knob.boundingBox()).y + 24); await p.mouse.down(); await p.mouse.move(b2.x - 30, b2.y + 60, { steps: 6 }); await p.mouse.up(); must((await knob.boundingBox()).x < b2.x - 40, 'arrastar o canto direto continua funcionando');
    await L.getByRole('button', { name: 'Fechar' }).click(); must(!(await L.count()), 'lupa fecha');
    await p.getByRole('button', { name: 'Excluir' }).click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(200); await shot('6-pergunta'); await p.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click(); must((await crops(id)).length === k0, 'cancelar não exclui');
  }
  await p.getByRole('button', { name: /Confirmar todas/ }).click(); await p.waitForURL(/#\/p\/\w+$/, { timeout: 40000 }); await p.waitForTimeout(500); await shot('7-livro');
  const after = await crops(id); must(after.length === (two ? 2 * k0 - 1 : k0), `${k0} fotos viraram ${after.length} páginas: ` + after.map((x) => x.w + 'x' + x.h).join(' '));
  await p.getByRole('button', { name: 'Ajustes' }).click(); await p.waitForTimeout(300); must((await p.evaluate(() => document.activeElement.tagName)) === 'H2', 'Ajustes abre sem ir para a caixa de texto'); await shot('8-ajustes'); await p.getByRole('button', { name: 'Pronto', exact: true }).click();
  await p.getByRole('button', { name: /^Ler p/ }).click(); await p.waitForTimeout(1500); await shot('9-lendo');
  await p.waitForFunction(() => !document.querySelector('.note progress') && document.querySelectorAll('.st').length, null, { timeout: 90000 }); log('lido:', (await p.locator('.st').allInnerTexts()).join(', '));
  const text = await p.evaluate((id) => new Promise((r) => { const q = indexedDB.open('folio-ocr'); q.onsuccess = () => { const g = q.result.transaction('pages').objectStore('pages').getAll(); g.onsuccess = () => r(g.result.filter((x) => x.pid === id).sort((a, b) => a.pos - b.pos).map((x) => (x.result?.lines || []).map((l) => l.text).join(' | ').slice(0, 260) + ` [figuras ${x.result?.graphics.length}]`)); }; }), id);
  for (const t of text) console.log('   ', t); must(text.slice(1).every((t) => /relógios|oficina|Capítulo|ARTE|Sum/i.test(t)), 'todas as páginas foram lidas');
  await p.goto(url + '#/'); await p.waitForFunction(() => !document.querySelector('.note progress') && !document.querySelector('.note.err'), null, { timeout: 90000 }); log('ok tudo baixado');
  await ctx.setOffline(true); await p.reload(); await p.locator('.ver').waitFor({ timeout: 10000 }); must(!(await p.locator('.note').count()), 'abre sem internet e sem pedir download');
  await p.goto(`${url}#/p/${id}`); await p.getByRole('button', { name: 'Ajustes' }).click(); await p.getByRole('button', { name: 'Excluir livro' }).click(); await p.waitForTimeout(300); const d = p.getByRole('dialog').last(), t = await d.innerText(); must(!/github|localhost/i.test(t), 'pergunta sem o nome do site: ' + t.replace(/\n+/g, ' / ')); await shot('10-excluir'); await d.getByRole('button', { name: 'Excluir', exact: true }).click(); await p.waitForURL(/#\/$/); await p.waitForTimeout(300); must(!(await p.locator('.vol').count()), 'livro excluído');
} catch (e) { must(false, e.message.slice(0, 500)); await shot('falha').catch(() => {}); }
await ctx.close(); await srv?.close?.(); process.exit();
