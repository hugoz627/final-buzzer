import { describe, expect, it } from 'vitest';
import { createLeague } from '../src/core/league';
import { simGame } from '../src/core/sim';
import { Rng } from '../src/core/rng';
import { createLive, runToEnd } from '../src/core/live/engine';
import { liveTeamIn } from '../src/core/match';
import type { StatLine } from '../src/core/types';

type Row = { st: StatLine[]; pts: number };
function agg(rows: Row[]) {
  const a = { fga: 0, fgm: 0, tpa: 0, tpm: 0, fta: 0, ftm: 0, reb: 0, orb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0, pts: 0 };
  for (const r of rows) { a.pts += r.pts; for (const p of r.st) { a.fga += p.fga; a.fgm += p.fgm; a.tpa += p.tpa; a.tpm += p.tpm; a.fta += p.fta; a.ftm += p.ftm; a.reb += p.orb + p.drb; a.orb += p.orb; a.ast += p.ast; a.tov += p.tov; a.stl += p.stl; a.blk += p.blk; a.pf += p.pf; } }
  const n = rows.length;
  return { pts: a.pts / n, fgp: a.fgm / a.fga, tpp: a.tpm / a.tpa, ftp: a.ftm / a.fta, fga: a.fga / n, tpa: a.tpa / n, fta: a.fta / n, reb: a.reb / n, ast: a.ast / n, tov: a.tov / n, stl: a.stl / n, blk: a.blk / n, pf: a.pf / n, poss: (a.fga - a.orb + a.tov + 0.44 * a.fta) / n };
}

const s = createLeague({ seed: 11, userTeam: 0 });
const rng = new Rng(99);
const pairs = (n: number) => Array.from({ length: n }, () => { const a = rng.int(0, 29); let b = rng.int(0, 29); if (b === a) b = (a + 1) % 30; return [a, b] as const; });

describe('比赛数据分布校准', () => {
  const simRows: Row[] = [];
  for (const [a, b] of pairs(400)) { const box = simGame(s, { home: a, away: b, rng, y: 2027, day: 1, ignoreInjuries: true }); simRows.push({ st: box.players[0].map((p) => p.st), pts: box.hs }, { st: box.players[1].map((p) => p.st), pts: box.as }); }
  const liveRows: Row[] = [];
  for (const [i, [a, b]] of pairs(16).entries()) {
    const g = createLive({ home: liveTeamIn(s, a), away: liveTeamIn(s, b), seed: 800 + i, rules: { quarterSec: 300 } });
    const r = runToEnd(g, 1 / 30);
    liveRows.push({ st: r.players[0].map((p) => p.st), pts: r.hs }, { st: r.players[1].map((p) => p.st), pts: r.as });
  }
  const A = agg(simRows), B = agg(liveRows);
  it('快速模拟落在职业篮球范围', () => {
    expect(A.pts).toBeGreaterThan(98); expect(A.pts).toBeLessThan(120);
    expect(A.fgp).toBeGreaterThan(0.43); expect(A.fgp).toBeLessThan(0.49);
    expect(A.tpp).toBeGreaterThan(0.33); expect(A.tpp).toBeLessThan(0.385);
    expect(A.ftp).toBeGreaterThan(0.72); expect(A.ftp).toBeLessThan(0.82);
    expect(A.poss).toBeGreaterThan(92); expect(A.poss).toBeLessThan(106);
    expect(A.reb).toBeGreaterThan(38); expect(A.reb).toBeLessThan(50);
    expect(A.tov).toBeGreaterThan(10); expect(A.tov).toBeLessThan(17);
    expect(A.stl).toBeGreaterThan(5); expect(A.stl).toBeLessThan(10);
    expect(A.blk).toBeGreaterThan(3); expect(A.blk).toBeLessThan(7);
    expect(A.pf).toBeGreaterThan(16); expect(A.pf).toBeLessThan(25);
  });
  it('实时比赛（AI 对 AI）落在同一范围', () => {
    expect(B.pts).toBeGreaterThan(92); expect(B.pts).toBeLessThan(125);
    expect(B.fgp).toBeGreaterThan(0.41); expect(B.fgp).toBeLessThan(0.5);
    expect(B.tpp).toBeGreaterThan(0.3); expect(B.tpp).toBeLessThan(0.4);
    expect(B.ftp).toBeGreaterThan(0.68); expect(B.ftp).toBeLessThan(0.84);
    expect(B.tov).toBeGreaterThan(9); expect(B.tov).toBeLessThan(22);
    expect(B.reb).toBeGreaterThan(36); expect(B.reb).toBeLessThan(56);
  });
  it('两种引擎的得分、命中率均值相互接近', () => {
    expect(Math.abs(A.pts - B.pts)).toBeLessThan(10);
    expect(Math.abs(A.fgp - B.fgp)).toBeLessThan(0.04);
    expect(Math.abs(A.tpp - B.tpp)).toBeLessThan(0.05);
  });
  it('强队更常赢（能力有意义）', () => {
    const ovrs = s.teams.map((t) => ({ id: t.id, v: t.roster.map((id) => s.players[id]).reduce((a, p) => a + p.r.fin + p.r.thr + p.r.hnd + p.r.pdef, 0) })).sort((a, b) => b.v - a.v);
    const strong = ovrs[0].id, weak = ovrs[29].id; let w = 0;
    const r = new Rng(5);
    for (let i = 0; i < 120; i++) { const box = i % 2 ? simGame(s, { home: strong, away: weak, rng: r, y: 1, day: 1, ignoreInjuries: true }) : simGame(s, { home: weak, away: strong, rng: r, y: 1, day: 1, ignoreInjuries: true }); const sw = i % 2 ? box.hs > box.as : box.as > box.hs; if (sw) w++; }
    expect(w / 120).toBeGreaterThan(0.7);
  });
});
