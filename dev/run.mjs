// 开发用：无头浏览器打开页面，等待 window.ready，执行表达式并截图。用法：node dev/run.mjs <url> <out前缀> [W H] [表达式...]
import { chromium } from '@playwright/test';
const [url, tag, W = '1100', H = '620', ...exprs] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: +W, height: +H } });
  p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 400)));
  p.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver/.test(t)) console.log('CON', t.slice(0, 300)); });
  await p.goto(url);
  await p.waitForFunction(() => window.ready, null, { timeout: 90000 });
  let i = 0;
  for (const e of exprs) { const r = await p.evaluate(e); if (r !== undefined) console.log(typeof r === 'string' ? r : JSON.stringify(r)); if (e.includes('draw') || e.includes('snap')) await p.screenshot({ path: `${tag}-${i++}.png` }); }
  if (!exprs.length) console.log(JSON.stringify(await p.evaluate(() => window.info)));
} finally { await b.close(); }
