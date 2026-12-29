import { Rng, clamp } from './rng';
import { RATING_KEYS, MIN_SALARY, MAX_SALARY, type Pos, type Ratings, type RatingKey } from './constants';
import { ovrOf } from './ability';
import { emptyStat, type Personality, type Player } from './types';
import { genName } from './names';

const OFFS: Record<Pos, Partial<Record<RatingKey, number>>> = {
  PG: { spd: 8, str: -12, jmp: -2, end: 2, fin: -2, thr: 4, ft: 6, hnd: 14, pas: 14, iq: 6, pdef: 4, idef: -18, stl: 6, blk: -18, reb: -20 },
  SG: { spd: 5, str: -8, jmp: 2, end: 2, mid: 4, thr: 10, ft: 6, hnd: 4, pdef: 3, idef: -14, stl: 3, blk: -12, reb: -14 },
  SF: { spd: 2, jmp: 3, end: 2, fin: 3, mid: 2, thr: 3, hnd: -3, pas: -3, pdef: 2, idef: -4, blk: -4, reb: -6 },
  PF: { spd: -4, str: 8, jmp: 3, fin: 6, thr: -6, ft: -4, hnd: -12, pas: -8, pdef: -4, idef: 8, stl: -2, blk: 6, reb: 8 },
  C: { spd: -10, str: 14, end: -2, fin: 10, mid: -8, thr: -16, ft: -10, hnd: -20, pas: -12, pdef: -12, idef: 16, stl: -6, blk: 16, reb: 16 },
};
const HEIGHT: Record<Pos, number> = { PG: 187, SG: 195, SF: 201, PF: 207, C: 213 };
const PERS: Personality[] = ['leader', 'grinder', 'diva', 'steady', 'playful'];

export function posFromRatings(r: Ratings, height: number): Pos {
  // 简单的位置推断：看身高与组织/内线倾向
  const guard = r.hnd + r.pas + r.thr * 0.5;
  const big = r.idef + r.reb + r.blk;
  if (height >= 208 || big - guard > 70) return height >= 211 ? 'C' : 'PF';
  if (height >= 203) return 'PF';
  if (height >= 199) return 'SF';
  if (guard > 150 && height < 193) return 'PG';
  return height < 196 ? 'SG' : 'SF';
}

export function makeRatings(rng: Rng, pos: Pos, level: number, noise = 6): Ratings {
  const o = OFFS[pos];
  const r = {} as Ratings;
  for (const k of RATING_KEYS) r[k] = clamp(Math.round(level + (o[k] ?? 0) + rng.normal(0, noise)), 15, 99);
  return r;
}

export function salaryFor(ovr: number, age: number): number {
  const v = MIN_SALARY + Math.pow(Math.max(0, ovr - 44), 2) * 33;
  const ageAdj = age <= 23 ? 0.9 : 1;
  return clamp(Math.round((v * ageAdj) / 50) * 50, MIN_SALARY, MAX_SALARY);
}

export interface GenOpts { pos?: Pos; ovr: number; age?: number; potBoost?: number; exp?: number }

export function genPlayer(rng: Rng, id: string, used: Set<string>, o: GenOpts): Player {
  const pos = o.pos ?? rng.pick(['PG', 'SG', 'SF', 'PF', 'C'] as const);
  const age = o.age ?? clamp(Math.round(rng.normal(26, 3.6)), 19, 37);
  const height = Math.round(HEIGHT[pos] + rng.normal(0, 3.5));
  let level = o.ovr;
  let r = makeRatings(rng, pos, level);
  for (let i = 0; i < 10; i++) {
    const cur = ovrOf(r, height);
    if (Math.abs(cur - o.ovr) <= 1) break;
    level += (o.ovr - cur) * 0.9;
    r = makeRatings(rng.fork(i + 7), pos, level, 5);
  }
  // 重新带噪声：保持 ovr 接近目标
  const ovr = ovrOf(r, height);
  const youth = Math.max(0, 27 - age);
  const pot = clamp(Math.round(ovr + (o.potBoost ?? rng.float(0, 1) * youth * 1.8) + rng.normal(0, 1.5)), ovr, 97);
  const pers = rng.pick(PERS);
  return {
    id, name: genName(rng, used), pos, age, height, num: rng.int(0, 99),
    r, pot,
    tend: { shoot: clamp(rng.normal(0.5, 0.18), 0.1, 0.95), three: clamp(0.25 + (r.thr - 40) / 120 + (pos === 'C' || pos === 'PF' ? -0.15 : 0) + rng.normal(0, 0.08), 0.02, 0.9), drive: clamp(rng.normal(0.5, 0.2) + (r.hnd - 50) / 200, 0.05, 0.95) },
    pers, inj: null, morale: 70, contract: null, tid: -1, exp: Math.max(0, o.exp ?? age - 20),
    st: emptyStat(), stp: emptyStat(), hist: [], train: 'balanced',
  };
}

export const ovr = (p: Player): number => ovrOf(p.r, p.height);

/** 位置兼容度：用来凑阵容（0–1） */
export function posGroup(p: Pos): 'G' | 'F' | 'B' { return p === 'PG' || p === 'SG' ? 'G' : p === 'C' || p === 'PF' ? 'B' : 'F'; }
