import { expect, test } from '@playwright/test';
import { collectErrors, newGame, shot } from './helpers';

test('标题 → 新游戏 → 经营各页无报错', async ({ page }, info) => {
  const errs = collectErrors(page);
  await page.goto('/');
  await expect(page.locator('.logo')).toHaveText('终场哨响');
  await shot(page, `${info.project.name}-title`);
  await newGame(page);
  await shot(page, `${info.project.name}-hub`);
  for (const tab of ['阵容', '战术', '赛程排名', '交易', '自由市场', '选秀', '财务', '历史', '存档']) {
    await page.locator('.tab', { hasText: tab }).click();
    await expect(page.locator('.hub-body')).not.toBeEmpty();
  }
  await page.locator('.tab', { hasText: '阵容' }).click();
  await shot(page, `${info.project.name}-roster`);
  expect(errs).toEqual([]);
});

test('开始常规赛并模拟一周，战绩更新', async ({ page }) => {
  const errs = collectErrors(page);
  await newGame(page);
  await page.getByRole('button', { name: '开始常规赛' }).click();
  await page.getByRole('button', { name: '更多信息' }).click(); // 点开抽屉，周进度等快进操作在里面；信息带手机上隐藏了，这个入口始终在
  await page.getByRole('button', { name: '模拟一周' }).click();
  await expect(page.locator('.modal-bg')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator('.hub-head')).toContainText(/战绩 \d+-\d+/);
  const rec = await page.locator('.hub-head .pill').first().innerText();
  expect(rec).not.toContain('0-0');
  expect(errs).toEqual([]);
});

test('体验模式有标记，正式存档没有体验页', async ({ page }) => {
  await newGame(page, { experience: true });
  await expect(page.locator('.exp-bar')).toBeVisible();
  await expect(page.locator('.tab', { hasText: '体验' })).toBeVisible();
  await page.goto('/');
  await newGame(page);
  await expect(page.locator('.exp-bar')).toHaveCount(0);
  await expect(page.locator('.tab', { hasText: '体验' })).toHaveCount(0);
});

test('自定义名单：改队名 → 用它开局 → 经营界面显示新队名；注入内容被当作纯文本', async ({ page }) => {
  const errs = collectErrors(page);
  await page.goto('/?q=low&px=0.3');
  await page.getByRole('button', { name: /^自定义名单/ }).click();
  await expect(page.getByRole('heading', { name: '自定义名单' })).toBeVisible();
  const city = page.locator('input[type=text]').first();
  await city.fill('<b>测试城');
  await city.dispatchEvent('change');
  await expect(city).not.toHaveValue(/[<>]/);
  await page.getByRole('button', { name: '用这个名单开始新游戏' }).click();
  await expect(page.locator('.card').first()).toContainText('使用自定义名单');
  await page.getByRole('button', { name: /^以/ }).click();
  await page.waitForSelector('.hub');
  await expect(page.locator('.hub-head')).toContainText('测试城');
  await expect(page.locator('.hub img')).toHaveCount(0);
  expect(errs).toEqual([]);
});

test('生涯球员：选秀夜完整走一遍（试训、预测顺位、逐个报名、念到名字、加盟球队）', async ({ page }) => {
  test.setTimeout(300_000);   // 念名字的 3D 舞台首次搭场景在无头软件渲染下可能要几十秒
  const errs = collectErrors(page);
  await page.goto('/?q=low&px=0.3');
  await page.getByRole('button', { name: /^生涯球员/ }).click();
  await page.getByRole('button', { name: /^开始生涯/ }).click();
  await expect(page.getByRole('heading', { name: '试训日' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.draftnight')).toContainText('摸高');
  await page.getByRole('button', { name: /^看球探报告/ }).click();
  await expect(page.getByRole('heading', { name: '选秀夜前瞻' })).toBeVisible();
  await expect(page.locator('.draftnight')).toContainText(/第 \d+–\d+ 顺位/);
  await page.getByRole('button', { name: /^选秀夜开始/ }).click();
  await expect(page.getByRole('heading', { name: '选秀夜' })).toBeVisible();
  await expect(page.locator('.draft-row', { hasText: '#1' })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.draft-row.me')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.dncall-team')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: /^欢迎加入/ })).toBeVisible({ timeout: 180_000 });
  await page.getByRole('button', { name: '进入球队' }).click();
  await page.waitForSelector('.hub', { timeout: 30_000 });
  await expect(page.locator('.hub-head')).toContainText('生涯模式');
  expect(errs).toEqual([]);
});

test('生涯球员：创建新秀 → 选秀 → 进入他的第一个赛季 → 开赛并模拟一周', async ({ page }) => {
  test.setTimeout(240_000);
  const errs = collectErrors(page);
  await page.goto('/?q=low&px=0.3');
  await page.getByRole('button', { name: /^生涯球员/ }).click();
  await expect(page.getByRole('heading', { name: /生涯球员/ })).toBeVisible();
  const name = page.locator('input[type=text]').first();
  await name.fill('<i>周凌'); await name.dispatchEvent('change');
  await page.getByRole('button', { name: /^开始生涯/ }).click();
  await expect(page.getByRole('heading', { name: '试训日' })).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: /^跳过选秀夜/ }).click();
  await page.waitForSelector('.hub', { timeout: 30_000 });
  await expect(page.locator('.hub-head')).toContainText('生涯模式');
  await expect(page.locator('.hub-head')).toContainText('周凌');
  await expect(page.locator('.hub img, .hub-head i')).toHaveCount(0);
  for (const tab of ['训练', '数据', '合同转会', '球队', '赛程排名', '历史', '存档']) { await page.locator('.tab', { hasText: tab }).click(); await expect(page.locator('.hub-body')).not.toBeEmpty(); }
  await page.locator('.tab', { hasText: '生涯' }).click();
  await page.getByRole('button', { name: '开始常规赛' }).click();
  await page.getByRole('button', { name: '模拟一周' }).click();
  await expect(page.locator('.modal-bg')).toHaveCount(0, { timeout: 90_000 });
  await expect(page.locator('.hub-head')).toContainText(/战绩 \d+-\d+/);
  // 亲自上场：只控制自己，比赛画面能起来，菜单里没有换人/战术
  const play = page.getByRole('button', { name: /^亲自上场/ });
  if (await play.count()) {
    await play.click(); await page.getByRole('button', { name: '开赛' }).click();
    await page.waitForFunction(() => (window as unknown as { __fb?: { g: { sides: { ctlMode: string }[] } } }).__fb?.g.sides.some((x) => x.ctlMode === 'single'), null, { timeout: 120_000 });
    const skipTutorial = page.getByRole('button', { name: '跳过教学' });
    if (await skipTutorial.isVisible().catch(() => false)) await skipTutorial.click();   // 第一次「亲自上场」会先过一遍简短教学
    await page.getByRole('button', { name: '开始比赛' }).click();
    await page.waitForTimeout(400);
    await page.locator('.pause-btn').click();
    await expect(page.getByRole('heading', { name: '暂停' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^换人/ })).toHaveCount(0);
  }
  expect(errs).toEqual([]);
});
