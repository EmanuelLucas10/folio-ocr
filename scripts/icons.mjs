import { chromium } from 'playwright-core';
import fs from 'fs';
const b = await chromium.launch({ channel: 'chrome' }), svg = fs.readFileSync('public/icon.svg', 'utf8');
for (const s of [180, 192, 512]) { const p = await b.newPage({ viewport: { width: s, height: s } }); await p.setContent(`<style>*{margin:0;display:block}svg{width:${s}px;height:${s}px}</style>${svg}`); await p.screenshot({ path: `public/icon-${s}.png` }); await p.close(); }
await b.close();
