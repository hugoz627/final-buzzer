// 开发用：球队总览样张截图。node dev/overview-shot-full.mjs <url> <输出文件> <W> <H> [ovwTeam] [q]
import { chromium } from '@playwright/test';
const [url, out, W, H, ovwTeam = '7', q = 'low'] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: +W, height: +H } }); p.setDefaultTimeout(120000);
  p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  await p.goto(`${url}?screen=overview-sample&ovwTeam=${ovwTeam}&q=${q}`);
  await p.waitForFunction(() => window.__ovwReady, null, { timeout: 120000 });
  await p.waitForTimeout(400);
  await p.screenshot({ path: out });
} finally { await b.close(); }
