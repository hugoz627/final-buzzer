// 镜头修复验证：手动把受控球员传送到离球很远处（长轴+宽轴都拉开），截图看球和受控球员是否同框，或边缘箭头是否出现。
// node dev/camtest.mjs <url> <W> <H> <输出目录>
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [url, W, H, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: +W, height: +H } })).newPage();
p.setDefaultTimeout(240000);
p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
await p.goto(url + (url.includes('?') ? '&' : '?') + 'seed=7');
await p.getByRole('button', { name: '快速比赛' }).click();
await p.getByRole('button', { name: '开赛' }).click();
await p.waitForFunction(() => window.__fb, null, { timeout: 120000 });
const skip = p.getByRole('button', { name: '跳过教学' });
if (await skip.isVisible().catch(() => false)) await skip.click();
await p.evaluate(() => window.__fb.start());
await p.evaluate(() => { window.__fbFreeze = true; });
for (let i = 0; i < 60; i++) await p.evaluate(() => window.__fb.frame(1 / 60, false));

const tag = `${W}x${H}`;
// 场景 A：受控球员在球场另一端、宽轴另一侧——制造很大的分离；锁定 s.ctl，
// 避免引擎在结算几帧时把「被控」自动切给离球更近的人，掩盖了真实场景。
await p.evaluate(() => {
  const f = window.__fb, g = f.g, s = g.sides[0];
  const q = s.court.find((x) => x.id === s.ctl);
  const hold = g.ball.holder ?? { x: g.ball.x, y: g.ball.y };
  q.x = hold.x > 14 ? 2 : 26; q.y = hold.y > 7.5 ? 1 : 14; q.vx = 0; q.vy = 0;
  for (let i = 0; i < 40; i++) { f.frame(1 / 60, false); s.ctl = q.id; }
  f.frame(0.0001, true);
});
await p.screenshot({ path: `${out}/${tag}-cam-far.png` });
console.log('shot cam-far', await p.evaluate(() => window.__fb.court.ctlOffscreen));

// 场景 B：受控球员离球适中距离——应已完全入画，不该出箭头
await p.evaluate(() => {
  const f = window.__fb, g = f.g, s = g.sides[0];
  const q = s.court.find((x) => x.id === s.ctl);
  const hold = g.ball.holder ?? { x: g.ball.x, y: g.ball.y };
  q.x = hold.x + 6; q.y = hold.y + 2; q.vx = 0; q.vy = 0;
  for (let i = 0; i < 40; i++) { f.frame(1 / 60, false); s.ctl = q.id; }
  f.frame(0.0001, true);
});
await p.screenshot({ path: `${out}/${tag}-cam-mid.png` });
console.log('shot cam-mid', await p.evaluate(() => window.__fb.court.ctlOffscreen));

await b.close();
