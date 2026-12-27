import { Rng } from './rng';
import { shotProb } from './ability';
import { timingQuality, timingWindow } from './live/engine';
import type { LG, LP } from './live/model';
import type { Ratings } from './constants';

/** 投篮练习与三分大赛：与比赛共用 shotProb 与时机条，只是没有防守。 */
export interface MiniSpot { name: string; x: number; y: number; three: boolean }
// 半场坐标：x 为到底线距离（米），y 为横向（-7.5..7.5）
export const CONTEST_SPOTS: MiniSpot[] = [
  { name: '左侧底角', x: 1.9, y: -6.7, three: true }, { name: '左侧 45°', x: 5.2, y: -5.2, three: true }, { name: '弧顶', x: 8.4, y: 0, three: true },
  { name: '右侧 45°', x: 5.2, y: 5.2, three: true }, { name: '右侧底角', x: 1.9, y: 6.7, three: true },
];
export const PRACTICE_SPOTS: MiniSpot[] = [...CONTEST_SPOTS, { name: '罚球线', x: 5.8, y: 0, three: false }, { name: '左侧中投', x: 4.2, y: -3.6, three: false }, { name: '右侧中投', x: 4.2, y: 3.6, three: false }, { name: '篮下', x: 1.9, y: 1.0, three: false }];

export interface MiniShot { made: boolean; timing: number; prob: number; pts: number; money: boolean; spot: number }
export interface Contest { rack: number; ball: number; score: number; shots: MiniShot[]; done: boolean }
export const newContest = (): Contest => ({ rack: 0, ball: 0, score: 0, shots: [], done: false });

function fakeGame(assist: boolean, ratings: Ratings): { g: LG; p: LP } {
  const g = { rules: { shotAssist: assist }, sides: [{ ctl: 'me' }, { ctl: null }] } as unknown as LG;
  const p = { r: ratings, side: 0, id: 'me' } as unknown as LP;
  return { g, p };
}
export function meterWindow(r: Ratings, assist: boolean): number { const { g, p } = fakeGame(assist, r); return timingWindow(g, p); }

/** 出手：meter 为松手时蓄力条位置（0..1.1）。 */
export function takeShot(r: Ratings, spot: MiniSpot, meter: number, rng: Rng, assist: boolean, money = false, energy = 100): MiniShot {
  const { g, p } = fakeGame(assist, r);
  const timing = timingQuality(g, p, meter);
  const kind = spot.three ? 'three' : Math.hypot(spot.x - 1.575, spot.y) < 2.4 ? 'close' : 'mid';
  const prob = shotProb(kind, r, { open: 1, defRating: 0, heightDiff: 0, energy, timing, moving: false });
  const made = rng.chance(prob);
  return { made, timing, prob, pts: made ? (money ? 2 : spot.three ? 1 : 2) : 0, money, spot: -1 };
}

export function contestShot(c: Contest, r: Ratings, meter: number, rng: Rng, assist: boolean): MiniShot {
  const money = c.ball === 4;
  const shot = takeShot(r, CONTEST_SPOTS[c.rack], meter, rng, assist, money, 100 - c.shots.length * 0.6);
  shot.spot = c.rack; c.shots.push(shot); c.score += shot.pts;
  c.ball++;
  if (c.ball >= 5) { c.ball = 0; c.rack++; if (c.rack >= CONTEST_SPOTS.length) c.done = true; }
  return shot;
}
