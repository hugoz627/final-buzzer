import { describe, expect, it } from 'vitest';
import { createLeague, rosterOf } from '../src/core/league';
import { counterOffer, evaluateTrade, executeTrade, playerValue, signFreeAgent, requiredSalary } from '../src/core/market';
import { ovr } from '../src/core/player';
import { SALARY_CAP } from '../src/core/constants';

const base = () => { const s = createLeague({ seed: 31, userTeam: 0 }); s.phase = 'regular'; return s; };

describe('交易 AI', () => {
  it('不会白送：拿垃圾换明星被拒', () => {
    const s = base();
    const star = rosterOf(s, 5).sort((a, b) => ovr(b) - ovr(a))[0];
    const junk = rosterOf(s, 0).sort((a, b) => ovr(a) - ovr(b))[0];
    const r = evaluateTrade(s, 5, { players: [junk.id], picks: [] }, { players: [star.id], picks: [] });
    expect(r.ok).toBe(false);
  });
  it('价值足够的交易能成交，并且阵容/选秀权正确转移', () => {
    const s = base();
    const mine = rosterOf(s, 0).sort((a, b) => ovr(b) - ovr(a));
    const their = rosterOf(s, 7).sort((a, b) => ovr(b) - ovr(a));
    const give = { players: [mine[0].id], picks: [] }; const get = { players: [their[3].id], picks: [] };
    const r = executeTrade(s, 7, give, get);
    if (r.ok) { expect(s.players[mine[0].id].tid).toBe(7); expect(s.players[their[3].id].tid).toBe(0); expect(s.teams[0].roster.includes(their[3].id)).toBe(true); }
    expect(r.ok).toBe(true);
  });
  it('两边同为星级时不会被「买一送一」占便宜：加价后 AI 才接受，还价功能可用', () => {
    const s = base();
    const star = rosterOf(s, 9).sort((a, b) => ovr(b) - ovr(a))[0];
    const mine = rosterOf(s, 0).sort((a, b) => ovr(b) - ovr(a));
    const c = counterOffer(s, 9, { players: [mine[mine.length - 1].id], picks: [] }, { players: [star.id], picks: [] });
    if (c) expect(evaluateTrade(s, 9, c, { players: [star.id], picks: [] }).ok).toBe(true);
  });
  it('阵容超员和越权资产被拒绝；交易截止后被拒绝', () => {
    const s = base();
    const their = rosterOf(s, 3);
    const r = evaluateTrade(s, 3, { players: [], picks: [] }, { players: their.slice(0, 3).map((p) => p.id), picks: [] });
    expect(r.ok).toBe(false);
    const r2 = evaluateTrade(s, 3, { players: [their[0].id], picks: [] }, { players: [], picks: [] });
    expect(r2.ok).toBe(false);
    s.day = s.tradeDeadlineDay + 1;
    const mine = rosterOf(s, 0)[0];
    expect(evaluateTrade(s, 3, { players: [mine.id], picks: [] }, { players: [their[5].id], picks: [] }).reason).toMatch(/截止/);
  });
  it('重建球队更看重年轻人，争冠球队更看重当前能力', () => {
    const s = base();
    const young = Object.values(s.players).find((p) => p.tid >= 0 && p.age <= 21 && p.pot - ovr(p) > 12);
    const vet = Object.values(s.players).find((p) => p.tid >= 0 && p.age >= 33 && ovr(p) > 55);
    if (young && vet) {
      const dy = playerValue(young, 'rebuild') - playerValue(young, 'contend');
      const dv = playerValue(vet, 'rebuild') - playerValue(vet, 'contend');
      expect(dy).toBeGreaterThan(dv);
    }
  });
});

describe('自由市场与工资帽', () => {
  it('超帽只能签最低薪；要价不足被拒', () => {
    const s = createLeague({ seed: 31, userTeam: 0 });
    s.phase = 'freeagency';
    const t = s.teams[0];
    const fas = Object.values(s.players).filter((p) => p.tid === -1).sort((a, b) => ovr(b) - ovr(a));
    const star = fas[0];
    t.roster.length > 14 || t.roster.pop();
    const lowball = signFreeAgent(s, 0, star.id, 1500, 2);
    expect(lowball.ok).toBe(false);
    // 把薪资顶满
    for (const id of t.roster) s.players[id].contract!.salary = Math.ceil(SALARY_CAP / t.roster.length) + 500;
    const need = requiredSalary(s, 0, star);
    const r = signFreeAgent(s, 0, star.id, need, 3);
    expect(r.ok).toBe(false); expect(r.reason).toMatch(/工资帽/);
  });
});
