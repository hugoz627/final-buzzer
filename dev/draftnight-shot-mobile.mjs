// 手机视口版 draftnight-shot：node dev/draftnight-shot-mobile.mjs <url> <输出前缀>
import { chromium } from '@playwright/test';
const [url, tag] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); p.setDefaultTimeout(240000);
  p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  await p.goto(url);
  await p.getByRole('button', { name: /^生涯球员/ }).click({ force: true });
  await p.getByRole('button', { name: /^开始生涯/ }).click({ force: true });
  await p.getByRole('heading', { name: '试训日' }).waitFor({ timeout: 120000 });
  await p.getByRole('button', { name: /^看球探报告/ }).click({ force: true });
  await p.getByRole('heading', { name: '选秀夜前瞻' }).waitFor();
  await p.getByRole('button', { name: /^选秀夜开始/ }).click({ force: true });
  await p.locator('.dncall-team').waitFor({ timeout: 120000 });
  await p.waitForFunction(() => window.__dnWalkedIn, null, { timeout: 120000 });
  await p.waitForTimeout(250);
  await p.screenshot({ path: `${tag}-4-called.png` });
} finally { await b.close(); }
