import { COURT_L, HOOP_X_LEFT, HOOP_X_RIGHT, HOOP_Y, THREE_R, THREE_CORNER, type Pos, type Ratings } from '../constants';
import type { Rng } from '../rng';
import type { Player, StatLine, Tactics } from '../types';

export interface Intent {
  mx: number; my: number; sprint: boolean;
  shoot: boolean;          // 电平：按住
  pass: number;            // 目标场上序号，-1 无（边沿触发由引擎处理，AI 与玩家都直接置位一帧）
  steal: boolean;          // 抢断（边沿）
  jump: boolean;           // 起跳：封盖/干扰/抢篮板（电平）
  move: boolean;           // 变向（边沿）
  screen: boolean;         // 站桩掩护
  callPass: boolean;       // 要球
  releaseAt: number;       // AI：蓄力条到达该值时松手
}
export const noIntent = (): Intent => ({ mx: 0, my: 0, sprint: false, shoot: false, pass: -1, steal: false, jump: false, move: false, screen: false, callPass: false, releaseAt: 0.9 });

export type Act = 'none' | 'shoot' | 'finish' | 'jump' | 'ft';
export interface LP {
  p: Player; id: string; side: 0 | 1; idx: number; // idx：在球队全部球员中的序号
  name: string; num: number; pos: Pos; r: Ratings; h: number;
  x: number; y: number; vx: number; vy: number; fx: number; fy: number;
  energy: number; onCourt: boolean; fouls: number; out: boolean;
  st: StatLine; minF: number;
  act: Act; actT: number; actDur: number; meter: number; shotKind: 'three' | 'mid' | 'close' | 'dunk'; prevShoot: boolean; shotTarget: number;
  stun: number; slow: number; burst: number; jumpT: number; jumpCd: number; stealCd: number; moveCd: number; carryT: number;
  mark: LP | null; hist: { x: number; y: number }[];
  ai: { t: number; spot: string; cutT: number; stealT: number; dec: number; pnr: number; wantT: number };
  intent: Intent;
  asstFrom: { pid: string; t: number } | null;
  pm: number; sub: boolean; face: number; stride: number;
  spotX: number; spotY: number;
  anim: { follow: number; pass: number; swipe: number; land: number };
  /** 纯展示用：进球/抢断后短暂庆祝，丢球/被断/投丢后短暂沮丧；不影响任何判定 */
  react: number; reactKind: 'cheer' | 'sad';
}

export interface SideTeam {
  id: number; name: string; abbr: string; short: string; colors: [string, string]; tactics: Tactics; user: boolean;
}
export interface Side {
  team: SideTeam; all: LP[]; court: LP[]; timeouts: number; fouls: number; run: number; autoSubs: boolean;
  plan: { mode: 'transition' | 'half' | 'pnr' | 'inbound'; t: number; screener: LP | null; handler: LP | null; phase: number; side: number };
  subQueue: [string, string][]; ctl: string | null; ctlMode: 'team' | 'single' | 'none'; ctlLock: number;
  qs: number[]; shuffleT: number; timeoutsUsed: number;
}

export type BallMode = 'held' | 'pass' | 'shot' | 'rebound' | 'loose' | 'dead';
export interface ShotInfo {
  shooter: LP; kind: 'three' | 'mid' | 'close' | 'dunk'; made: boolean; blocked: boolean; foul: boolean; and1: boolean;
  t: number; dur: number; fx: number; fy: number; tx: number; ty: number; peak: number; timing: number; open: number; pts: number; dist: number; blocker: LP | null; fromX: number; fromY: number;
}
export interface Ball {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; mode: BallMode; holder: LP | null;
  passer: LP | null; target: LP | null; passT: number; passDur: number; fromX: number; fromY: number; shot: ShotInfo | null;
  reb: { t: number; x: number; y: number; side: number } | null; lastTouch: LP | null; bounce: number; icpt: LP | null; err: boolean;
}

export type Phase = 'tip' | 'inbound' | 'live' | 'ft' | 'timeout' | 'break' | 'ended' | 'paused';
export interface FtState { shooter: LP; n: number; i: number; t: number; made: number; and1: boolean; releaseT: number; meter: number; shooting: boolean }

export interface LiveRules {
  quarters: number; quarterSec: number; otSec: number; shotClock: number; difficulty: 'easy' | 'normal' | 'hard';
  shotAssist: boolean; autoDefense: boolean; slowdown: boolean; fatigue: boolean; foulsOn: boolean; timeouts: number;
  /** 生涯模式：被控球员的上场时间完全由教练（目标分钟）决定，不给「被控球员优先上场」的偏置 */
  careerMode?: boolean;
  /** 模式：game 正式；shoot 练习（无防守无计时）由 minigames 处理 */
}
export const defaultRules = (): LiveRules => ({ quarters: 4, quarterSec: 300, otSec: 300, shotClock: 24, difficulty: 'normal', shotAssist: false, autoDefense: false, slowdown: false, fatigue: true, foulsOn: true, timeouts: 5 });

export type LiveEvent =
  | { k: 'shot'; p: LP; kind: string; three: boolean }
  | { k: 'score'; p: LP; pts: number; kind: string; and1: boolean; assist: LP | null }
  | { k: 'miss'; p: LP; kind: string }
  | { k: 'block'; p: LP; by: LP }
  | { k: 'steal'; p: LP; from: LP }
  | { k: 'turnover'; p: LP; why: string }
  | { k: 'rebound'; p: LP; off: boolean }
  | { k: 'foul'; p: LP; on: LP | null; why: string; shooting: boolean; ft: number }
  | { k: 'ft'; p: LP; made: boolean; i: number; n: number }
  | { k: 'quarter'; q: number } | { k: 'end' } | { k: 'buzzer' } | { k: 'whistle' }
  | { k: 'timeout'; side: number } | { k: 'sub'; side: number; inP: LP; outP: LP }
  | { k: 'dunk'; p: LP } | { k: 'pass'; from: LP; to: LP } | { k: 'bounce'; p: LP } | { k: 'run'; side: number; pts: number }
  | { k: 'violation'; side: number; why: string } | { k: 'tip' } | { k: 'swish' } | { k: 'rim' } | { k: 'crossover'; p: LP; beat: boolean };

export interface LG {
  rng: Rng; rules: LiveRules; clockRate: number;
  sides: [Side, Side]; q: number; t: number; sc: number; scOn: boolean;
  score: [number, number]; off: 0 | 1; phase: Phase; phaseT: number; ball: Ball; ft: FtState | null;
  events: LiveEvent[]; time: number; ot: number; over: boolean; winner: number;
  inbound: { x: number; y: number; who: LP | null; t: number; passTo: LP | null; kind: 'baseline' | 'side' } | null;
  resume: Phase | null; pendingQuarterEnd: boolean; lastScoreT: number; tipSide: 0 | 1; possCount: [number, number]; clockStopped: boolean;
  foulBonusAt: number; teamPoss: number; paused: boolean; shotsInAir: number; slowT: number; stats: { poss: number };
}

// ---------- 几何 ----------
export const hypot = Math.hypot;
export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
/** 本节该方进攻方向：+1 向右（x 增大） */
export function attackDir(g: LG, side: number): 1 | -1 {
  const second = g.q > 2;
  return ((side === 0) !== second ? 1 : -1) as 1 | -1;
}
export function hoopX(g: LG, atkSide: number): number { return attackDir(g, atkSide) > 0 ? HOOP_X_RIGHT : HOOP_X_LEFT; }
/** 进攻框架坐标：u 离被攻篮筐所在底线的距离，v 横向偏移 */
export function spotXY(g: LG, atkSide: number, u: number, v: number): { x: number; y: number } {
  const dir = attackDir(g, atkSide);
  return { x: dir > 0 ? COURT_L - u : u, y: HOOP_Y + v };
}
export function toFrame(g: LG, atkSide: number, x: number, y: number): { u: number; v: number } {
  const dir = attackDir(g, atkSide);
  return { u: dir > 0 ? COURT_L - x : x, v: y - HOOP_Y };
}
export function isThreeAt(hx: number, x: number, y: number): boolean {
  const dx = Math.abs(x - hx), dy = Math.abs(y - HOOP_Y);
  return Math.hypot(dx, dy) >= THREE_R || dy >= THREE_CORNER;
}
export const other = (s: number): 0 | 1 => (s === 0 ? 1 : 0);
export function kindAt(hx: number, x: number, y: number): 'three' | 'mid' | 'close' {
  const d = Math.hypot(x - hx, y - HOOP_Y);
  if (d <= 2.7) return 'close';
  return isThreeAt(hx, x, y) ? 'three' : 'mid';
}
export function normalize(x: number, y: number): [number, number] { const l = Math.hypot(x, y); return l < 1e-6 ? [0, 0] : [x / l, y / l]; }

/** 空位程度：只算「在投手前方」的防守者 */
export function openness(g: LG, shooter: LP, x: number, y: number): { open: number; d: LP | null; dd: number } {
  const hx = hoopX(g, shooter.side);
  const [hxn, hyn] = normalize(hx - x, HOOP_Y - y);
  let best: LP | null = null, bd = 99;
  for (const o of g.sides[other(shooter.side)].court) {
    const dx = o.x - x, dy = o.y - y;
    let d = Math.hypot(dx, dy);
    const front = dx * hxn + dy * hyn;
    if (front < -0.3) d += 1.2;                // 在身后
    if (o.jumpT > 0) d -= 0.5;
    if (o.stun > 0) d += 0.8;
    if (d < bd) { bd = d; best = o; }
  }
  return { open: Math.max(0, Math.min(1, (bd - 0.65) / 2.1)), d: best, dd: bd };
}
