// Gera as páginas de teste em PNG, incluindo uma foto simulada de livro aberto.
import { chromium } from 'playwright-core';
import fs from 'fs';
const b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage({ viewport: { width: 1240, height: 1754 } });
await p.goto('file:///' + process.cwd().replace(/\\/g, '/') + '/tests/pages/pages.html');
for (const id of ['capa', 'texto', 'tabela']) await p.locator('#' + id).screenshot({ path: `tests/pages/${id}.png` });
const u = (f) => 'data:image/png;base64,' + fs.readFileSync(`tests/pages/${f}.png`).toString('base64');
await p.setViewportSize({ width: 2600, height: 1950 });
await p.setContent(`<style>body{margin:0;background:radial-gradient(#5b4332,#2c1e15);height:1950px;overflow:hidden}.b{position:absolute;left:190px;top:170px;display:flex;transform:perspective(3200px) rotateX(9deg) rotateZ(-2.2deg)}
img{width:1110px;filter:sepia(.18)}.s{position:absolute;inset:0;background:linear-gradient(90deg,#0000 40%,#0006 49.6%,#0009 50%,#0006 50.4%,#0000 60%),linear-gradient(120deg,#0000 50%,#0004)}</style><div class=b><img src="${u('texto')}"><img src="${u('tabela')}"><div class=s></div></div>`);
await p.waitForTimeout(300);
await p.screenshot({ path: 'tests/pages/foto.jpg', type: 'jpeg', quality: 88 });
await b.close();
