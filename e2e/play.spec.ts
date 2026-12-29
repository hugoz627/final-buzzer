import { expect, test } from '@playwright/test';
import { collectErrors, newGame, shot } from './helpers';

async function enterGame(page: import('@playwright/test').Page) {
  await newGame(page);
  await page.getByRole('button', { name: '开始常规赛' }).click();
  await page.getByRole('button', { name: '亲自上场' }).click();
  await page.getByRole('button', { name: '开赛' }).click();
  await page.waitForSelector('.play-canvas');
  const skipTutorial = page.getByRole('button', { name: '跳过教学' });
  if (await skipTutorial.isVisible().catch(() => false)) await skipTutorial.click();   // 第一次「亲自上场」会先过一遍简短教学
}

test('亲自上场：键盘移动、投篮、暂停菜单', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '键盘用例只在桌面跑');
  test.setTimeout(240_000);   // 无头浏览器软件渲染 3D，比真机慢很多
  const errs = collectErrors(page);
  await enterGame(page);
  await shot(page, 'desktop-intro');
  await page.getByRole('button', { name: '开始比赛' }).click();
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => { const g = (window as unknown as { __fb: { g: { ball: { x: number }; t: number } } }).__fb.g; return { t: g.t }; });
  await page.keyboard.down('KeyD'); await page.keyboard.down('ShiftLeft');
  await page.waitForTimeout(2500);
  await shot(page, 'desktop-play');
  await page.keyboard.up('KeyD'); await page.keyboard.up('ShiftLeft');
  for (let i = 0; i < 5; i++) { await page.keyboard.down('KeyJ'); await page.waitForTimeout(520); await page.keyboard.up('KeyJ'); await page.waitForTimeout(1200); }
  // 软件渲染很慢，比赛时钟靠真实帧推进：最多等 60 秒看到时钟走动
  await page.waitForFunction((t0) => { const g = (window as unknown as { __fb: { g: { t: number; q: number } } }).__fb.g; return g.t < t0 || g.q > 1; }, before.t, { timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: '暂停' })).toBeVisible();
  await shot(page, 'desktop-pause');
  await page.getByRole('button', { name: '继续' }).click();
  expect(errs).toEqual([]);
});

test('亲自上场：触屏控件可见并可点按（手机横屏）', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-landscape', '仅手机横屏');
  const errs = collectErrors(page);
  await enterGame(page);
  await page.getByRole('button', { name: '开始比赛' }).click();
  await expect(page.locator('.tb-a')).toBeVisible();
  await expect(page.locator('.tb-b')).toBeVisible();
  await expect(page.locator('.joy-zone')).toBeVisible();
  await page.waitForTimeout(1500);
  await shot(page, 'phone-landscape-play');
  const box = await page.locator('.tb-a').boundingBox();
  expect(box).toBeTruthy();
  await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.waitForTimeout(1200);
  expect(errs).toEqual([]);
});

test('手机竖屏：经营界面可用，比赛提示横屏', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-portrait', '仅手机竖屏');
  const errs = collectErrors(page);
  await newGame(page);
  await page.getByRole('button', { name: '开始常规赛' }).click();
  await shot(page, 'phone-portrait-hub');
  await page.locator('.tab', { hasText: '阵容' }).click();
  await shot(page, 'phone-portrait-roster');
  const sw = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
  expect(sw).toBeTruthy();
  await page.locator('.tab', { hasText: '总览' }).click();
  await page.getByRole('button', { name: '亲自上场' }).click();
  await page.getByRole('button', { name: '开赛' }).click();
  const skipTutorial = page.getByRole('button', { name: '跳过教学' });
  if (await skipTutorial.isVisible().catch(() => false)) await skipTutorial.click();   // 第一次「亲自上场」会先过一遍简短教学
  await page.getByRole('button', { name: '开始比赛' }).click();
  await expect(page.locator('.portrait-tip')).toBeVisible();
  await shot(page, 'phone-portrait-play');
  expect(errs).toEqual([]);
});

test('三分大赛：3D 画面里从头打到结束（25 球，总分 ≤30）', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '小游戏只在桌面跑一遍');
  test.setTimeout(420_000);
  const errs = collectErrors(page);
  await page.goto('/?q=low&px=0.2');
  await page.getByRole('button', { name: /^小游戏/ }).click();
  await page.getByRole('button', { name: '开始' }).click();
  await page.waitForFunction(() => (window as unknown as { __mini?: { stage: () => unknown } }).__mini?.stage(), null, { timeout: 90_000 });
  for (let i = 0; i < 25; i++) {
    await page.evaluate(() => (window as unknown as { __mini: { shoot: (m: number) => void } }).__mini.shoot(0.9));
    await page.waitForFunction(() => { const m = (window as unknown as { __mini: { busy: () => boolean; advance: (d: number) => void } }).__mini; if (m.busy()) { for (let k = 0; k < 10; k++) m.advance(0.05); } return !m.busy(); }, null, { timeout: 60_000, polling: 100 });
  }
  const res = await page.evaluate(() => { const m = (window as unknown as { __mini: { state: () => { made: number; att: number; ended: boolean }; contest: () => { score: number; done: boolean } } }).__mini; return { s: m.state(), c: m.contest() }; });
  expect(res.s.att).toBe(25); expect(res.c.done).toBe(true); expect(res.c.score).toBeGreaterThan(0); expect(res.c.score).toBeLessThanOrEqual(30);
  expect(errs).toEqual([]);
});
