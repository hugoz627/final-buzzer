// 实时比赛（AI 对 AI）里球员"扎堆"程度 + 比赛数据，用于改 AI 前后对比。
// 用法：npm run crowd -- [场数=24]
import { createLeague } from '../src/core/league';
import { Rng } from '../src/core/rng';
import { createLive, stepLive } from '../src/core/live/engine';
import { liveTeamIn } from '../src/core/match';
import { liveResult } from '../src/core/live/engine';

const n = Number(process.argv[2] ?? 24);
const tab: Record<string, [number, number, number]> = {}; const sit: Record<string, [number, number, number]> = {};
const s = createLeague({ seed: 11, userTeam: 0 });
const rng = new Rng(99);
const near = { sum: 0, ge5: 0, ge6: 0, n: 0 }, pair = { overlap: 0, minSum: 0, n: 0 };
const rows: { st: Record<string, number>[]; pts: number }[] = [];
let samples = 0;
for (let i = 0; i < n; i++) {
  const a = rng.int(0, 29); let b = rng.int(0, 29); if (b === a) b = (a + 1) % 30;
  const g = createLive({ home: liveTeamIn(s, a), away: liveTeamIn(s, b), seed: 500 + i, rules: { quarterSec: 300 } });
  g.autoResume = true; let k = 0;
  while (!g.over && k < 400000) {
    stepLive(g, 1 / 30); k++;
    if (k % 3 !== 0) continue;
    if (g.phase === 'inbound' && process.env.BREAKDOWN) { const all0 = g.sides.flatMap((x) => x.court); const ib = g.inbound?.who; const c0 = all0.filter((p) => Math.hypot(p.x - (ib?.x ?? g.ball.x), p.y - (ib?.y ?? g.ball.y)) < 3).length; const e0 = (sit['界外球'] ??= [0, 0, 0]); e0[0] += c0; e0[1]++; if (c0 >= 6) e0[2]++; }
    if (g.phase !== 'live') continue;
    const all = g.sides.flatMap((x) => x.court); const bx = g.ball.holder ? g.ball.holder.x : g.ball.x, by = g.ball.holder ? g.ball.holder.y : g.ball.y;
    const c3 = all.filter((p) => Math.hypot(p.x - bx, p.y - by) < 3.0).length;
    const key = `${g.ball.mode}/${g.sides[g.off].plan.mode}/${g.sides[1 - g.off].team.tactics.defense}`; const e = (tab[key] ??= [0, 0, 0]); e[0] += c3; e[1]++; if (c3 >= 6) e[2]++;
    { const hx = g.sides[g.off] && g.ball.holder ? Math.hypot(g.ball.holder.x - (g.off === 0 === (g.q <= 2) ? 26.4 : 1.6), g.ball.holder.y - 7.5) : 99; const m = g.ball.mode;
      const sk = m === 'rebound' ? '抢篮板' : m === 'shot' ? '球在空中（出手）' : m === 'pass' ? '传球中' : !g.ball.holder ? '其他' : g.ball.holder.act === 'finish' || hx < 3.5 ? '持球人在篮下 3.5 米内（突破/上篮）' : hx < 7 ? '持球人在 3.5–7 米（突破前/中距离）' : hx < 14 ? '持球人在 7–14 米（组织）' : '持球人在后场（推进/转换）';
      const e1 = (sit[sk] ??= [0, 0, 0]); e1[0] += c3; e1[1]++; if (c3 >= 6) e1[2]++; }
    near.sum += c3; near.n++; if (c3 >= 5) near.ge5++; if (c3 >= 6) near.ge6++;
    let md = 99; for (let p = 0; p < all.length; p++) for (let q = p + 1; q < all.length; q++) md = Math.min(md, Math.hypot(all[p].x - all[q].x, all[p].y - all[q].y));
    pair.n++; pair.minSum += md; if (md < 0.7) pair.overlap++;
  }
  samples += k;
  const r = liveResult(g);
  for (const side of [0, 1] as const) rows.push({ st: r.players[side].map((p) => p.st as unknown as Record<string, number>), pts: side === 0 ? r.hs : r.as });
}
const a = { fga: 0, fgm: 0, tpa: 0, tpm: 0, fta: 0, ftm: 0, orb: 0, drb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0 };
for (const r of rows) for (const p of r.st) for (const k of Object.keys(a) as (keyof typeof a)[]) a[k] += p[k];
const m = rows.length; const f = (v: number) => (v / m).toFixed(1);
console.log(`games ${n} | pts ${(rows.reduce((x, r) => x + r.pts, 0) / m).toFixed(1)} FGA ${f(a.fga)} FG% ${(a.fgm / a.fga * 100).toFixed(1)} 3PA ${f(a.tpa)} 3P% ${(a.tpm / a.tpa * 100).toFixed(1)} FTA ${f(a.fta)} REB ${f(a.orb + a.drb)} ORB% ${(a.orb / (a.orb + a.drb) * 100).toFixed(1)} AST ${f(a.ast)} TOV ${f(a.tov)} STL ${f(a.stl)} BLK ${f(a.blk)} PF ${f(a.pf)}`);
console.log(`扎堆 | 球周 3 米内平均人数 ${(near.sum / near.n).toFixed(2)} | ≥5 人占 ${(near.ge5 / near.n * 100).toFixed(1)}% | ≥6 人占 ${(near.ge6 / near.n * 100).toFixed(1)}% | 任意两人距离<0.7 米占 ${(pair.overlap / pair.n * 100).toFixed(1)}% | 两两最近距离均值 ${(pair.minSum / pair.n).toFixed(2)} 米 | 采样 ${near.n}`);
if (process.env.BREAKDOWN) for (const [k, v] of Object.entries(tab).sort((x, y) => y[1][1] - x[1][1]).slice(0, 14)) console.log(k.padEnd(28), '平均', (v[0] / v[1]).toFixed(2), '≥6占', (v[2] / v[1] * 100).toFixed(0) + '%', '样本', v[1]);
if (process.env.BREAKDOWN) { console.log('--- 按情境（占全部采样 / 平均人数 / 该情境里 ≥6 人的比例 / 占全部 ≥6 人时间的比例）'); const tot6 = Object.values(sit).reduce((a, v) => a + v[2], 0); for (const [k, v] of Object.entries(sit).sort((x, y) => y[1][2] - x[1][2])) console.log(k.padEnd(34), (v[1] / near.n * 100).toFixed(1) + '%', (v[0] / v[1]).toFixed(2), (v[2] / v[1] * 100).toFixed(0) + '%', (v[2] / Math.max(1, tot6) * 100).toFixed(0) + '%'); }
void samples;
