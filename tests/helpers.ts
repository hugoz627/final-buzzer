import { aiTimingSigma, timingDelta } from '../src/core/ability';
import { timingQuality } from '../src/core/live/engine';
import { Rng } from '../src/core/rng';
import { RATING_KEYS, type Ratings } from '../src/core/constants';

/** 数值估算 AI 出手时机的平均加成：用与 AI 相同的 sigma 公式抽样。 */
export function aiSigmaForTest(): number {
  const rng = new Rng(9);
  let tot = 0, n = 0;
  for (const iq of [40, 55, 70, 85]) for (const skill of [45, 60, 75]) {
    const r = Object.fromEntries(RATING_KEYS.map((k) => [k, k === 'iq' ? iq : skill])) as Ratings;
    const g = { rules: { shotAssist: false, difficulty: 'normal' }, sides: [{ ctl: null }, { ctl: null }] } as never;
    const p = { r, side: 0, id: 'x' } as never;
    const sigma = aiTimingSigma(iq, "normal");
    for (let i = 0; i < 4000; i++) { const m = Math.min(1.1, Math.max(0.25, 0.9 + rng.normal(0, sigma))); tot += timingDelta(timingQuality(g, p, m)); n++; }
  }
  return tot / n;
}
