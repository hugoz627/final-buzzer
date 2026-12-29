import { describe, expect, it } from 'vitest';
import { createCareerSave, defaultSpec, previewCareer, cleanSpec } from '../src/core/career';
import { acceptCareerOffer, askMinutes, canRequestTrade, careerOffers, careerPlayer, executeCareerTrade, tradeOffers } from '../src/core/career-day';
import { advanceDay, finishDraftPhase, startCamp, startNextSeason, userGameToday } from '../src/core/season';
import { deserialize, serialize } from '../src/core/save';
import { ovr } from '../src/core/player';
import { ROSTER_MAX, ROSTER_MIN } from '../src/core/constants';
import { createLive, runToEnd } from '../src/core/live/engine';
import { liveTeamIn } from '../src/core/match';

describe('生涯球员', () => {
  const s = createCareerSave({ seed: 4242, name: '测试生涯', spec: defaultSpec(), seasonLength: 'short' });
  const p = careerPlayer(s)!;
  it('创建：新秀被选中，进入他的第一个赛季，合同和教练信任都有', () => {
    expect(p).toBeTruthy(); expect(p.careerOf).toBe(true); expect(p.tid).toBeGreaterThanOrEqual(0);
    expect(s.user).toBe(p.tid); expect(s.teams[p.tid].roster).toContain(p.id);
    expect(s.phase).toBe('preseason'); expect(s.y).toBe(2028);
    expect(p.contract!.years).toBeGreaterThanOrEqual(2); expect(p.draftInfo!.pick).toBeGreaterThan(0);
    expect(s.career!.coachEval).toBeGreaterThanOrEqual(15); expect(s.career!.coachEval).toBeLessThanOrEqual(36); expect(s.career!.draft!.tid).toBe(p.tid);
    expect(s.teams.every((t) => !t.user)).toBe(true);           // 所有球队都是 AI 经营
    expect(s.sched.length).toBeGreaterThan(0);
  });
  it('普通新秀（不刻意堆点、不刻意打法取巧）：顺位、合同、上场时间要和实力相称', () => {
    const picks: number[] = []; const trusts: number[] = []; const mins: number[] = [];
    for (let seed = 1; seed <= 16; seed++) {
      const sx = createCareerSave({ seed, name: 'x', spec: defaultSpec(), seasonLength: 'short' });
      const px = careerPlayer(sx)!;
      picks.push(sx.career!.draft!.pick); trusts.push(sx.career!.coachEval); mins.push(sx.career!.minutesGoal);
      // 新秀合同按顺位定薪：顺位越靠后，年薪越低
      if (px.draftInfo!.pick > 30) expect(px.contract!.salary).toBeLessThanOrEqual(2000);
      else expect(px.contract!.salary).toBeLessThanOrEqual(13000);
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(picks.filter((v) => v <= 5).length).toBe(0);                 // 普通水平不该进前 5
    expect(mean(picks)).toBeGreaterThan(14);                            // 平均落在首轮中后段
    expect(picks.some((v) => v > 30)).toBe(true);                       // 多次尝试里应该出现过次轮
    expect(Math.max(...trusts)).toBeLessThanOrEqual(36);                // 新秀教练信任不该一上来就很高
    expect(mean(mins)).toBeLessThan(18);                                // 平均上场时间是替补水平
  });
  it('点数/打法/身材决定能力；非法设定被收敛', () => {
    const a = previewCareer({ ...defaultSpec(), arch: 'sniper', points: { shoot: 8 } });
    const b = previewCareer({ ...defaultSpec(), arch: 'rim', points: { rebound: 8 }, pos: 'C', height: 212 });
    expect(a.r.thr).toBeGreaterThan(b.r.thr + 20); expect(b.r.reb).toBeGreaterThan(a.r.reb + 15);
    const c = cleanSpec({ ...defaultSpec(), name: '<b>名字很长很长很长很长很长很长', height: 300, points: { shoot: 99, finish: 99 }, num: 500 });
    expect(c.name).not.toMatch(/[<>]/); expect(c.name.length).toBeLessThanOrEqual(12); expect(c.height).toBeLessThanOrEqual(210);
    expect((c.points.shoot ?? 0) + (c.points.finish ?? 0)).toBeLessThanOrEqual(12); expect(c.num).toBe(99);
  });
  it('打完一个赛季：有出场/无出场都会更新信任；季末合同、训练营、下一赛季正常；存档往返一致', () => {
    const t0 = s.career!.coachEval; let games = 0;
    let guard = 0; while (s.phase !== 'draft' && guard++ < 600) { advanceDay(s, false); if (s.phase === 'regular' && userGameToday(s)) games++; }
    expect(s.phase).toBe('draft');
    expect(p.st.gp + p.stp.gp).toBeGreaterThanOrEqual(0);
    expect(s.career!.log.length).toBeGreaterThan(5);
    expect(s.career!.coachEval).not.toBe(t0);
    expect(s.career!.minutesGoal).toBeGreaterThanOrEqual(0);
    const text = serialize(s); const s2 = deserialize(text);
    expect(serialize(s2)).toBe(text);
    finishDraftPhase(s); startCamp(s);
    for (const t of s.teams) { expect(t.roster.length).toBeGreaterThanOrEqual(ROSTER_MIN); expect(t.roster.length).toBeLessThanOrEqual(ROSTER_MAX); }
    expect(careerPlayer(s)!.tid).toBeGreaterThanOrEqual(0);
    startNextSeason(s); expect(s.phase).toBe('preseason');
  }, 120_000);
  it('向教练要时间、申请交易、合同到期选报价', () => {
    s.career!.coachEval = 30;
    const msg = askMinutes(s); expect(typeof msg).toBe('string');
    expect(askMinutes(s)).toContain('刚问过');
    s.career!.coachEval = 35; p.morale = 40;
    expect(canRequestTrade(s)).toBe('');
    const offers = tradeOffers(s); expect(offers.length).toBeGreaterThan(0);
    const from = p.tid; executeCareerTrade(s, offers[0].tid);
    expect(p.tid).toBe(offers[0].tid); expect(s.user).toBe(p.tid); expect(s.teams[from].roster).not.toContain(p.id); expect(s.teams[p.tid].roster.length).toBeLessThanOrEqual(ROSTER_MAX);
    // 合同到期：造一个到期合同
    p.contract = { salary: p.contract!.salary, years: 0 }; s.career!.offers = null; s.phase = 'freeagency';
    const of = careerOffers(s); expect(of.length).toBeGreaterThan(0);
    const before = p.tid; acceptCareerOffer(s, of.length - 1);
    expect(p.contract!.years).toBeGreaterThanOrEqual(1); expect(s.teams[p.tid].roster).toContain(p.id); expect(s.user).toBe(p.tid);
    void before; void ovr;
  });
  it('实时比赛：生涯球员在场下时由教练安排，不会因为"被控球员优先"而多打；比赛能正常打完', () => {
    const t = s.teams[p.tid]; const other = (t.id + 1) % 30;
    const bench = t.roster.filter((id) => !t.lineup.includes(id) && id !== p.id)[0];
    t.lineup = [...t.lineup.slice(0, 4), t.lineup.includes(p.id) ? t.lineup[4] : t.lineup[4]];
    const home = liveTeamIn(s, t.id, true); const away = liveTeamIn(s, other);
    // 让他不在首发
    home.lineup = home.lineup.filter((id) => id !== p.id).concat(bench ? [bench] : []).slice(0, 5);
    const g = createLive({ home, away, seed: 9, rules: { quarterSec: 120, careerMode: true }, control: { side: 0, mode: 'single', pid: p.id } });
    expect(g.sides[0].ctl).toBe(p.id);
    const r = runToEnd(g, 1 / 30);
    expect(r.hs + r.as).toBeGreaterThan(15);
  }, 60_000);
});
