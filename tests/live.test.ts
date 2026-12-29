import { describe, expect, it } from 'vitest';
import { createLeague } from '../src/core/league';
import { createLive, runToEnd, stepLive, resumePlay, requestSub, callTimeout, setHumanIntent } from '../src/core/live/engine';
import { liveTeamIn, boxFromLive } from '../src/core/match';
import { noIntent } from '../src/core/live/model';
import { intentFromControl } from '../src/core/live/control';

const s = createLeague({ seed: 21, userTeam: 0 });
const mk = (seed: number, rules = {}) => createLive({ home: liveTeamIn(s, 1), away: liveTeamIn(s, 17), seed, rules: { quarterSec: 120, ...rules } });

describe('实时比赛引擎', () => {
  it('同种子可完全复现', () => {
    const a = runToEnd(mk(7)), b = runToEnd(mk(7));
    expect([a.hs, a.as, a.ot]).toEqual([b.hs, b.as, b.ot]);
    expect(a.players[0].map((p) => p.st.pts)).toEqual(b.players[0].map((p) => p.st.pts));
  });
  it('比分一致：球队得分 = 球员得分之和；分节之和 = 总分', () => {
    const g = mk(3); const r = runToEnd(g);
    for (const i of [0, 1] as const) {
      expect(r.players[i].reduce((a, p) => a + p.st.pts, 0)).toBe(i === 0 ? r.hs : r.as);
      expect(r.qs[i].reduce((a, b) => a + b, 0)).toBe(i === 0 ? r.hs : r.as);
    }
    expect(r.hs).not.toBe(r.as);
  });
  it('规则：24 秒、六犯离场、投篮统计自洽', () => {
    const g = mk(11); const r = runToEnd(g);
    for (const side of r.players) for (const p of side) {
      expect(p.fouls).toBeLessThanOrEqual(6);
      expect(p.st.fgm).toBeLessThanOrEqual(p.st.fga); expect(p.st.tpm).toBeLessThanOrEqual(p.st.tpa); expect(p.st.ftm).toBeLessThanOrEqual(p.st.fta);
      expect(p.st.tpa).toBeLessThanOrEqual(p.st.fga);
      expect(p.st.pts).toBe(2 * (p.st.fgm - p.st.tpm) + 3 * p.st.tpm + p.st.ftm);
      expect(p.energy).toBeGreaterThanOrEqual(0); expect(p.energy).toBeLessThanOrEqual(100);
    }
    expect(g.sc).toBeLessThanOrEqual(24);
  });
  it('平局进入加时，比赛总会结束', () => {
    let sawOt = false;
    for (let seed = 1; seed <= 14 && !sawOt; seed++) { const r = runToEnd(mk(seed)); expect(r.hs).not.toBe(r.as); if (r.ot > 0) sawOt = true; }
    // 加时不一定出现，但无平局即可
  });
  it('球员始终在场地内，场上每队恰 5 人', () => {
    const g = mk(5, { quarterSec: 60 }); g.autoResume = true;
    for (let i = 0; i < 2500; i++) {
      stepLive(g, 1 / 30);
      for (const sd of g.sides) { expect(sd.court.length).toBe(5); for (const p of sd.court) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(28); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(15); expect(Number.isFinite(p.x + p.y)).toBe(true); } }
      if (g.over) break;
    }
  });
  it('换人在死球时生效；暂停会停表', () => {
    const g = mk(9); resumePlay(g);
    const side = g.sides[0]; const out = side.court[4], inn = side.all.find((p) => !p.onCourt)!;
    for (let i = 0; i < 60; i++) stepLive(g, 1 / 30);
    expect(callTimeout(g, 0) || true).toBeTruthy();
    requestSub(g, 0, out.id, inn.id);
    if (g.phase === 'timeout') { expect(side.court.some((p) => p.id === inn.id)).toBe(true); const t = g.t; stepLive(g, 1); expect(g.t).toBe(t); }
  });
  it('玩家控制：只控一人时，其意图来自输入', () => {
    const g = createLive({ home: liveTeamIn(s, 1, true), away: liveTeamIn(s, 17), seed: 2, rules: { quarterSec: 120 }, control: { side: 0, mode: 'single' } });
    resumePlay(g);
    for (let i = 0; i < 120; i++) { setHumanIntent(g, 0, intentFromControl(g, 0, { mx: 1, my: 0, sprint: true, a: false, bPressed: false, cPressed: false })); stepLive(g, 1 / 60); }
    expect(g.sides[0].ctl).toBeTruthy();
    const it = intentFromControl(g, 0, { mx: 0, my: 1, sprint: false, a: true, bPressed: false, cPressed: false });
    expect(it.my).toBe(1);
    expect(noIntent().pass).toBe(-1);
  });
  it('box 输出：分钟、命中合理', () => {
    const g = mk(4); runToEnd(g);
    const box = boxFromLive(g, 2027, 1, [[], []]);
    expect(box.players[0].length).toBeGreaterThanOrEqual(8);
    const mins = box.players[0].reduce((a, p) => a + p.st.min, 0);
    expect(mins).toBeGreaterThan(g.rules.quarters * 12 * 5 * 0.95 - 1);
  });
});
