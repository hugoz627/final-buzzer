// 开发用：截取选秀夜各阶段的截图。node dev/draftnight-shot.mjs <url> <输出前缀>
import { chromium } from '@playwright/test';
const [url, tag] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.setDefaultTimeout(240000);
  p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  p.on('console', (m) => { const t = m.text(); if (t.includes('DNCALL')) console.log('CON', t.slice(0, 300)); });
  await p.goto(url);
  await p.getByRole('button', { name: /^生涯球员/ }).click({ force: true });
  await p.getByRole('button', { name: /^开始生涯/ }).click({ force: true });
  await p.getByRole('heading', { name: '试训日' }).waitFor({ timeout: 120000 });
  await p.screenshot({ path: `${tag}-1-combine.png` });
  await p.getByRole('button', { name: /^看球探报告/ }).click({ force: true });
  await p.getByRole('heading', { name: '选秀夜前瞻' }).waitFor();
  await p.screenshot({ path: `${tag}-2-mock.png` });
  await p.getByRole('button', { name: /^选秀夜开始/ }).click({ force: true });
  await p.locator('.draft-row', { hasText: '#1' }).waitFor({ timeout: 10000 });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${tag}-3-reveal.png` });
  await p.locator('.dncall-team').waitFor({ timeout: 120000 });
  await p.waitForFunction(() => window.__dnWalkedIn, null, { timeout: 120000 });
  await p.waitForTimeout(250);
  await p.screenshot({ path: `${tag}-4-called.png` });
  await p.getByRole('heading', { name: /^欢迎加入/ }).waitFor({ timeout: 120000 });
  await p.screenshot({ path: `${tag}-5-join.png` });
} finally { await b.close(); }
