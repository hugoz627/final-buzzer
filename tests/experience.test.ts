import { describe, expect, it } from 'vitest';
import { createLeague } from '../src/core/league';
import * as X from '../src/core/experience';
import { ovr } from '../src/core/player';
import { rosterOf } from '../src/core/league';

describe('体验模式隔离', () => {
  const normal = createLeague({ seed: 1, userTeam: 0, settings: { seasonLength: 'short' } });
  const exp = X.createExperienceLeague({ seed: 1, userTeam: 0, settings: { seasonLength: 'short' } });
  it('所有体验功能在正式存档里都被拒绝', () => {
    const pid = normal.teams[0].roster[0];
    const calls: (() => void)[] = [
      () => X.setUnlimitedMoney(normal, true), () => X.setScoutAll(normal, true), () => X.setInjuries(normal, false), () => X.setFatigue(normal, false),
      () => X.maxPlayer(normal, pid), () => X.maxTeam(normal, 0), () => X.maxAllProspects(normal), () => X.giveUserStars(normal, 2),
      () => X.jumpStep(normal, 'draft'), () => X.jumpTo(normal, 'draft'), () => X.setFirstPick(normal, pid),
    ];
    for (const c of calls) expect(c).toThrow(/体验模式/);
    // 状态没有被改动
    expect(normal.flags.godFinance).toBeUndefined();
    expect(ovr(normal.players[pid])).toBeLessThan(99);
  });
  it('体验模式里这些功能可用：满级、资金不限、跳转到选秀', () => {
    const t = rosterOf(exp, 0);
    X.maxTeam(exp, 0);
    expect(t.every((p) => ovr(p) >= 95)).toBe(true);
    expect(exp.flags.godFinance).toBe(true);
    X.jumpTo(exp, 'draft');
    expect(exp.phase).toBe('draft');
    const first = Object.values(exp.players).filter((p) => p.tid === -2)[3];
    X.setFirstPick(exp, first.id, true);
    expect(exp.draft!.order[0]).toBe(exp.user);
    expect(exp.draft!.forced).toBe(first.id);
  }, 120_000);
  it('体验模式的存档带标记', () => { expect(exp.mode).toBe('experience'); expect(normal.mode).toBe('normal'); });
});
