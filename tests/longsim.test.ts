import { describe, expect, it } from 'vitest';
import { createLeague, payroll, rosterOf } from '../src/core/league';
import { advanceDay, finishDraftPhase, startCamp, startNextSeason } from '../src/core/season';
import { compact, serialize } from '../src/core/save';
import { autoFillUser } from '../src/core/market';
import { ovr } from '../src/core/player';
import { ROSTER_MAX, ROSTER_MIN, SALARY_CAP, TAX_LINE } from '../src/core/constants';

/** 连续 20 季（这个种子曾在第 18 季自由球员池见底，导致某队只剩 9 人）。 */
describe('20 季稳定性', () => {
  it('阵容始终合法、工资不失控、能力分布与存档体积稳定', () => {
    const s = createLeague({ seed: 20240607, userTeam: 4, settings: { seasonLength: 'short' } });
    const rows: { pay: number; mean: number; top30: number; maxOvr: number; bytes: number }[] = [];
    for (let y = 0; y < 20; y++) {
      let guard = 0; while (s.phase !== 'draft' && guard++ < 800) advanceDay(s, false);
      expect(s.phase).toBe('draft');
      finishDraftPhase(s); startCamp(s); autoFillUser(s);
      for (const t of s.teams) {
        expect(t.roster.length, `${s.y} ${t.abbr}`).toBeGreaterThanOrEqual(ROSTER_MIN); expect(t.roster.length).toBeLessThanOrEqual(ROSTER_MAX);
        expect(new Set(t.roster).size).toBe(t.roster.length);
        for (const id of t.roster) expect(s.players[id].tid).toBe(t.id);
        const ps = rosterOf(s, t);
        expect(ps.some((p) => p.pos === 'PG' || p.pos === 'SG')).toBe(true); expect(ps.some((p) => p.pos === 'C' || p.pos === 'PF')).toBe(true);
        if (!t.user) expect(payroll(s, t)).toBeLessThan(TAX_LINE * 1.12);
      }
      const rostered = Object.values(s.players).filter((p) => p.tid >= 0).map(ovr).sort((a, b) => b - a);
      const pays = s.teams.map((t) => payroll(s, t));
      compact(s);
      rows.push({ pay: pays.reduce((a, b) => a + b, 0) / 30, mean: rostered.reduce((a, b) => a + b, 0) / rostered.length, top30: rostered.slice(0, 30).reduce((a, b) => a + b, 0) / 30, maxOvr: rostered[0], bytes: serialize(s).length });
      startNextSeason(s);
    }
    const late = rows.slice(10);
    for (const r of late) { expect(r.pay).toBeLessThan(SALARY_CAP * 1.05); expect(r.pay).toBeGreaterThan(SALARY_CAP * 0.7); expect(r.maxOvr).toBeLessThan(95); expect(r.top30).toBeGreaterThan(66); expect(r.top30).toBeLessThan(80); expect(r.mean).toBeGreaterThan(50); expect(r.mean).toBeLessThan(60); expect(r.bytes).toBeLessThan(1.2 * 1024 * 1024); }
    // 后 10 季比前 10 季没有继续漂移（均值差 < 4 分）
    const avg = (a: typeof rows, k: 'mean' | 'top30') => a.reduce((x, r) => x + r[k], 0) / a.length;
    expect(Math.abs(avg(rows.slice(15), 'mean') - avg(rows.slice(10, 15), 'mean'))).toBeLessThan(1.5);
    expect(Math.abs(avg(rows.slice(15), 'top30') - avg(rows.slice(10, 15), 'top30'))).toBeLessThan(2);
  }, 300_000);
});
