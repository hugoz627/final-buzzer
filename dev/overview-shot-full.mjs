// 开发用：球队总览样张整页截图（含滚动内容）。node dev/overview-shot-full.mjs <url> <输出文件> <W> <H>
import { chromium } from '@playwright/test';
const [url, out, W, H] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: +W, height: +H } }); p.setDefaultTimeout(60000);
  p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  await p.goto(`${url}?screen=overview-sample&q=low`);
  await p.locator('.ovw-secondary').waitFor({ timeout: 30000 });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: out, fullPage: true });
} finally { await b.close(); }
