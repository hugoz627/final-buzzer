import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

export const SHOTS = process.env.SHOTS === '1';
export async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync('docs/screenshots', { recursive: true });
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
}
export async function newGame(page: Page, opts: { experience?: boolean } = {}) {
  await page.goto('/?q=low&px=0.3');   // 无头浏览器是软件渲染：用低画质、半分辨率，避免比赛画面拖慢用例
  await page.getByRole('button', { name: '新游戏' }).click();
  if (opts.experience) await page.getByLabel('体验模式').check();
  await page.getByRole('button', { name: /^以/ }).click();
  await page.waitForSelector('.hub');
}
export function collectErrors(page: Page): string[] {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
  return errs;
}
