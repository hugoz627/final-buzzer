import { describe, expect, it } from 'vitest';
import { createLeague } from '../src/core/league';
import { createLive, stepLive } from '../src/core/live/engine';
import { liveTeamIn } from '../src/core/match';

/** AI 对 AI 的实时比赛里，球员不能扎堆：球周围 3 米内的人数、两人叠在一起的比例都有上限。 */
describe('实时比赛：球员站位拉开', () => {
  const s = createLeague({ seed: 11, userTeam: 0 });
  let sum = 0, n = 0, ge6 = 0, overlap = 0;
  for (let i = 0; i < 6; i++) {
    const g = createLive({ home: liveTeamIn(s, 3 + i), away: liveTeamIn(s, 12 + i), seed: 700 + i, rules: { quarterSec: 300 } });
    g.autoResume = true; let k = 0;
    while (!g.over && k < 400000) {
      stepLive(g, 1 / 30); k++;
      if (g.phase !== 'live' || k % 3) continue;
      const all = g.sides.flatMap((x) => x.court); const b = g.ball.holder ?? g.ball;
      const near = all.filter((p) => Math.hypot(p.x - b.x, p.y - b.y) < 3).length;
      sum += near; n++; if (near >= 6) ge6++;
      let md = 99; for (let p = 0; p < all.length; p++) for (let q = p + 1; q < all.length; q++) md = Math.min(md, Math.hypot(all[p].x - all[q].x, all[p].y - all[q].y));
      if (md < 0.7) overlap++;
    }
  }
  it('球周围 3 米内平均不超过 4.6 人（含持球人），6 人以上的时间不超过 22%', () => {
    expect(sum / n).toBeLessThan(4.6);
    expect(ge6 / n).toBeLessThan(0.22);
  });
  it('任意两人距离小于 0.7 米的时间不超过 4.5%', () => { expect(overlap / n).toBeLessThan(0.045); });
});
