// 开发用：小游戏 3D 画面截图。node dev/mini-shot.mjs <url> <输出前缀>
import { chromium } from '@playwright/test';
const [url, tag] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({ viewport: { width: 1000, height: 600 } }); p.setDefaultTimeout(120000);
  p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  await p.goto(url); await p.getByRole('button', { name: /^小游戏/ }).click(); await p.getByRole('button', { name: '开始' }).click();
  await p.waitForFunction(() => window.__mini?.stage());
  await p.waitForTimeout(1500); await p.screenshot({ path: `${tag}-0.png` });
  await p.evaluate(() => { window.__mini.shoot(0.9); for (let i = 0; i < 9; i++) window.__mini.advance(0.05); });
  await p.waitForTimeout(1500); await p.screenshot({ path: `${tag}-1.png` });
  await p.evaluate(() => { for (let i = 0; i < 12; i++) window.__mini.advance(0.05); });
  await p.waitForTimeout(1500); await p.screenshot({ path: `${tag}-2.png` });
} finally { await b.close(); }
