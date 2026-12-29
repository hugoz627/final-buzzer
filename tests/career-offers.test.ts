import { describe, expect, it } from 'vitest';
import { createCareerSave, defaultSpec } from '../src/core/career';
import { acceptCareerOffer, careerOffers, careerPlayer } from '../src/core/career-day';
import { MAX_SALARY, MIN_SALARY, RATING_KEYS } from '../src/core/constants';
import type { GameSave, Player } from '../src/core/types';

/** 合同报价在极端情况下：全联盟最差/最好、带伤、35 岁以上，都要给出合理报价且不报错。 */
function fresh(seed: number): { s: GameSave; p: Player } {
  const s = createCareerSave({ seed, name: 'x', spec: defaultSpec(), seasonLength: 'short' });
  const p = careerPlayer(s)!;
  s.phase = 'freeagency';                 // 报价/签约只在这些阶段有意义，固定下来方便测试
  return { s, p };
}
function checkOffers(s: GameSave, p: Player) {
  s.career!.offers = null;
  let offers: ReturnType<typeof careerOffers> = [];
  expect(() => { offers = careerOffers(s); }).not.toThrow();
  expect(offers.length).toBeGreaterThan(0);
  for (const o of offers) {
    expect(Number.isFinite(o.salary)).toBe(true);
    expect(o.salary).toBeGreaterThanOrEqual(MIN_SALARY);
    expect(o.salary).toBeLessThanOrEqual(MAX_SALARY);
    expect(o.years).toBeGreaterThanOrEqual(1);
    expect(o.years).toBeLessThanOrEqual(5);
    expect(s.teams[o.tid]).toBeTruthy();
  }
  // 接受第一份报价不报错，签下后年限、队伍引用都合法
  expect(() => acceptCareerOffer(s, 0)).not.toThrow();
  expect(p.contract).toBeTruthy();
  expect(s.teams[p.tid].roster).toContain(p.id);
  return offers;
}

describe('合同报价：极端情况批量测试', () => {
  it('全联盟最差球员（能力全部拉到下限）：报价不报错，且都在最低薪附近', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { s, p } = fresh(seed);
      for (const k of RATING_KEYS) p.r[k] = 15;
      p.pot = 20;
      const offers = checkOffers(s, p);
      for (const o of offers) expect(o.salary).toBeLessThanOrEqual(MIN_SALARY * 3);
    }
  });
  it('全联盟最好球员（能力全部拉到上限）：报价不报错，上限不超工资帽，至少有核心定位的报价', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { s, p } = fresh(seed);
      for (const k of RATING_KEYS) p.r[k] = 99;
      p.pot = 99;
      const offers = checkOffers(s, p);
      expect(offers.some((o) => o.role === 'core')).toBe(true);
      expect(Math.max(...offers.map((o) => o.salary))).toBeGreaterThan(MIN_SALARY * 3);
    }
  });
  it('带伤在身：报价依然正常生成，不因伤病报错', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { s, p } = fresh(seed);
      p.inj = { games: 12, name: '测试伤病' };
      checkOffers(s, p);
    }
  });
  it('35 岁以上老将：报价依然正常生成，年限落在合理范围', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { s, p } = fresh(seed);
      p.age = 36;
      const offers = checkOffers(s, p);
      for (const o of offers) expect(o.years).toBeLessThanOrEqual(3);   // 35+ 老将不该拿到长约
    }
  });
});
