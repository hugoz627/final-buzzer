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
