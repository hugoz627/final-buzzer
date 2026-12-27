import { describe, expect, it } from 'vitest';
import { createLeague, payroll, rosterOf } from '../src/core/league';
import { advanceDay, finishDraftPhase, startCamp, startNextSeason, standings } from '../src/core/season';
import { serialize } from '../src/core/save';
import { ovr } from '../src/core/player';
import { TAX_LINE, ROSTER_MAX, ROSTER_MIN } from '../src/core/constants';
import { autoFillUser } from '../src/core/market';

function playSeason(s: ReturnType<typeof createLeague>) {
  let guard = 0;
  while (s.phase !== 'draft' && guard++ < 500) advanceDay(s, false);
  expect(s.phase).toBe('draft');
}

describe('多赛季模拟', () => {
  const s = createLeague({ seed: 77, userTeam: 2, settings: { seasonLength: 'short' } });
  const seasons = 12;
  const stats: { maxPay: number; minRoster: number; maxRoster: number; maxOvr: number; avgTop: number; bytes: number }[] = [];
  it(`连续 ${seasons} 个赛季：阵容合法、薪资受控、能力分布不失控、存档体积受控`, () => {
    for (let y = 0; y < seasons; y++) {
      playSeason(s);
      // 常规赛场次相等
      for (const t of s.teams) expect(t.rec.w + t.rec.l).toBe(22);
      expect(s.champions.length).toBe(y + 1);
      finishDraftPhase(s); startCamp(s);
      autoFillUser(s);
      const pays = s.teams.map((t) => payroll(s, t)); const sizes = s.teams.map((t) => t.roster.length);
      const top = Object.values(s.players).filter((p) => p.tid >= 0).map(ovr).sort((a, b) => b - a);
      stats.push({ maxPay: Math.max(...pays), minRoster: Math.min(...sizes), maxRoster: Math.max(...sizes), maxOvr: top[0], avgTop: top.slice(0, 30).reduce((a, b) => a + b, 0) / 30, bytes: serialize(s).length });
      for (const t of s.teams) {
        expect(t.roster.length).toBeGreaterThanOrEqual(ROSTER_MIN); expect(t.roster.length).toBeLessThanOrEqual(ROSTER_MAX);
        expect(new Set(t.roster).size).toBe(t.roster.length);
        for (const id of t.roster) expect(s.players[id].tid).toBe(t.id);
        // 五个位置能组成阵
        const ps = rosterOf(s, t);
        expect(ps.filter((p) => p.pos === 'PG' || p.pos === 'SG').length).toBeGreaterThanOrEqual(1);
        expect(ps.filter((p) => p.pos === 'C' || p.pos === 'PF').length).toBeGreaterThanOrEqual(1);
        if (!t.user) expect(payroll(s, t)).toBeLessThan(TAX_LINE * 1.12);
      }
      startNextSeason(s);
    }
    const first = stats[0], last = stats[stats.length - 1];
    expect(last.avgTop).toBeGreaterThan(first.avgTop - 8); expect(last.avgTop).toBeLessThan(first.avgTop + 8);
    expect(last.maxOvr).toBeLessThan(99);
    expect(last.bytes).toBeLessThan(4 * 1024 * 1024);
    expect(last.bytes).toBeLessThan(first.bytes * 2.2);
  }, 240_000);
  it('排名与冠军：每年都有冠军、赛季总结', () => {
    expect(s.summaries.length).toBe(seasons);
    expect(s.summaries.every((x) => x.champion >= 0 && x.mvp !== '-')).toBe(true);
    expect(new Set(s.champions.map((c) => c.tid)).size).toBeGreaterThan(2);
    expect(standings(s)[0].rec.w).toBe(0);
  });
});

describe('选秀', () => {
  it('乐透：非季后赛队伍在前 14 位，总顺位 60', () => {
    const s = createLeague({ seed: 5, userTeam: 0, settings: { seasonLength: 'short' } });
    playSeason(s);
    const d = s.draft!;
    expect(d.order.length).toBe(60);
    const po = new Set(s.playoffs!.series.filter((x) => x.round === 1).flatMap((x) => [x.hi, x.lo]));
    expect(d.order.slice(0, 14).every((tid) => !po.has(tid))).toBe(true);
    finishDraftPhase(s);
    expect(s.phase).toBe('freeagency');
    expect(Object.values(s.players).filter((p) => p.tid === -2).length).toBe(0);
  });
});
