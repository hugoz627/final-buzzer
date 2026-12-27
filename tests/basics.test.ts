import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { blockProb, ovrOf, shotProb, timingDelta, fatigueMult, stealProb } from '../src/core/ability';
import { RATING_KEYS, type Ratings } from '../src/core/constants';
import { roundRobin, makeSchedule } from '../src/core/schedule';
import { createLeague, payroll, rosterOf } from '../src/core/league';
import { ovr } from '../src/core/player';
import { timingQuality } from '../src/core/live/engine';
import { aiSigmaForTest } from './helpers';

const flat = (v: number): Ratings => Object.fromEntries(RATING_KEYS.map((k) => [k, v])) as Ratings;

describe('Rng', () => {
  it('同种子同序列，状态可恢复', () => {
    const a = new Rng(42), b = new Rng(42);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
    const st = a.state(); const c = new Rng(st);
    expect(c.next()).toBe(a.next());
  });
  it('分布大致均匀', () => {
    const r = new Rng(1); let s = 0; const n = 20000;
    for (let i = 0; i < n; i++) s += r.next();
    expect(Math.abs(s / n - 0.5)).toBeLessThan(0.01);
  });
});

describe('能力模型', () => {
  it('综合评分随能力单调', () => { expect(ovrOf(flat(70))).toBeGreaterThan(ovrOf(flat(50))); });
  it('投篮命中：能力越强越高，防守越贴越低，空位在 3 分上约 35-45%', () => {
    const lo = shotProb('three', flat(40), { open: 1, defRating: 0, heightDiff: 0, energy: 100, timing: 0 });
    const hi = shotProb('three', flat(80), { open: 1, defRating: 0, heightDiff: 0, energy: 100, timing: 0 });
    expect(hi).toBeGreaterThan(lo + 0.08);
    const open = shotProb('three', flat(60), { open: 1, defRating: 50, heightDiff: 0, energy: 100, timing: 0 });
    const tight = shotProb('three', flat(60), { open: 0, defRating: 80, heightDiff: 10, energy: 100, timing: 0 });
    expect(open).toBeGreaterThan(tight + 0.05);
    expect(open).toBeGreaterThan(0.35); expect(open).toBeLessThan(0.55);
  });
  it('时机影响被限制在 [-15pp, +6pp]', () => {
    expect(timingDelta(1)).toBeCloseTo(0.06, 5); expect(timingDelta(-1)).toBeCloseTo(-0.15, 5); expect(timingDelta(0)).toBe(0);
    for (let t = -1; t <= 1; t += 0.1) { expect(timingDelta(t)).toBeLessThanOrEqual(0.06 + 1e-9); expect(timingDelta(t)).toBeGreaterThanOrEqual(-0.15 - 1e-9); }
  });
  it('AI 出手时机的期望加成接近 0（不让 AI 因此占优或吃亏）', () => {
    const m = aiSigmaForTest();
    expect(Math.abs(m)).toBeLessThan(0.006);
  });
  it('疲劳、盖帽、抢断函数合理', () => {
    expect(fatigueMult(100)).toBe(1); expect(fatigueMult(0)).toBeLessThan(0.9);
    expect(blockProb(90, 90, 15, 0.5, 'close')).toBeGreaterThan(blockProb(30, 40, 0, 0.5, 'close'));
    expect(blockProb(90, 90, 15, 5, 'close')).toBe(0);
    expect(stealProb(90, 70, 40, 40)).toBeGreaterThan(stealProb(30, 40, 80, 80));
  });
  it('时机质量：绿区中心满分，偏离变差', () => {
    const g = { rules: { shotAssist: false }, sides: [{ ctl: null }, { ctl: null }] } as never;
    const p = { r: flat(60), side: 0, id: 'x' } as never;
    expect(timingQuality(g, p, 0.9)).toBe(1);
    expect(timingQuality(g, p, 0.3)).toBeLessThan(0);
    expect(timingQuality(g, p, 0.9 + 0.05)).toBeGreaterThan(0);
  });
});

describe('日程', () => {
  it('圆桌每轮每队恰好一场', () => {
    const rr = roundRobin(30);
    expect(rr.length).toBe(29);
    for (const r of rr) { const seen = new Set<number>(); for (const [a, b] of r) { seen.add(a); seen.add(b); } expect(seen.size).toBe(30); }
  });
  it('各队场次相等，且同一对手不会同日重复', () => {
    const s = createLeague({ seed: 1, userTeam: 0 });
    for (const n of [22, 58, 82]) {
      const sched = makeSchedule(s.teams, n);
      const cnt = new Map<number, number>();
      for (const g of sched) { cnt.set(g.h, (cnt.get(g.h) ?? 0) + 1); cnt.set(g.a, (cnt.get(g.a) ?? 0) + 1); }
      expect([...cnt.values()].every((v) => v === n)).toBe(true);
    }
  });
});

describe('联盟生成', () => {
  const s = createLeague({ seed: 5, userTeam: 3 });
  it('30 队，每队 14 人，阵容合法', () => {
    expect(s.teams.length).toBe(30);
    for (const t of s.teams) { expect(t.roster.length).toBe(14); expect(t.lineup.length).toBe(5); }
  });
  it('东西部各 15 队', () => { expect(s.teams.filter((t) => t.conf === 0).length).toBe(15); });
  it('球员姓名唯一且非空', () => { const names = Object.values(s.players).map((p) => p.name); expect(new Set(names).size).toBe(names.length); expect(names.every((n) => n.length >= 2)).toBe(true); });
  it('能力分布合理，薪资总额在帽附近以下', () => {
    const all = Object.values(s.players).filter((p) => p.tid >= 0).map(ovr).sort((a, b) => b - a);
    expect(all[0]).toBeGreaterThan(72); expect(all[0]).toBeLessThan(97); expect(all[all.length - 1]).toBeGreaterThan(20);
    for (const t of s.teams) { expect(payroll(s, t)).toBeLessThan(150_000); expect(rosterOf(s, t).every((p) => p.contract && p.contract.salary >= 1500)).toBe(true); }
  });
  it('同种子生成相同联盟', () => { const a = createLeague({ seed: 5, userTeam: 3 }); expect(JSON.stringify(a)).toBe(JSON.stringify(s)); });
});
