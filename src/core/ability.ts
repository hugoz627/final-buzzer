import { clamp } from './rng';
import type { Ratings, RatingKey } from './constants';

/** 综合评分权重（和为 1）。 */
export const OVR_W: Record<RatingKey, number> = {
  spd: 0.09, str: 0.04, jmp: 0.05, end: 0.05,
  fin: 0.10, mid: 0.06, thr: 0.09, ft: 0.03,
  hnd: 0.08, pas: 0.06, iq: 0.08,
  pdef: 0.08, idef: 0.07, stl: 0.03, blk: 0.03, reb: 0.06,
};
export function ovrOf(r: Ratings, height = 198): number {
  let s = 0;
  for (const k in OVR_W) s += r[k as RatingKey] * OVR_W[k as RatingKey];
  // 身高小幅加成：对内线能力的补偿
  s += (height - 198) * 0.07;
  return Math.round(clamp(s + 3, 20, 99));
}

// ---------- 实时/快速模拟共用的概率函数 ----------
export type ShotKind = 'three' | 'mid' | 'close' | 'dunk' | 'ft';

export interface ShotCtx {
  /** 空位程度 0（贴身）–1（完全空位） */
  open: number;
  /** 防守者对应防守能力 0–99（外线/内线，视投篮类型） */
  defRating: number;
  /** 防守者身高 - 投手身高（cm） */
  heightDiff: number;
  /** 体力 0–100 */
  energy: number;
  /** 时机质量 -1..1：1 完美，0 良好，-1 很差。快速模拟固定 0 */
  timing: number;
  /** 出手前是否运动中（接球即投 vs 运球后） */
  moving?: boolean;
}

export function shotBase(kind: ShotKind, r: Ratings): number {
  switch (kind) {
    case 'three': return 0.24 + 0.0031 * r.thr;
    case 'mid': return 0.325 + 0.0031 * r.mid;
    case 'close': return 0.47 + 0.0036 * r.fin;
    case 'dunk': return 0.68 + 0.0030 * r.fin;
    case 'ft': return clamp(0.52 + 0.0050 * r.ft, 0.45, 0.97);
  }
}

/** 时机对命中率的修正（百分点）：上限 +6pp，下限 -15pp。 */
export function timingDelta(timing: number): number {
  if (timing >= 1) return 0.06;
  if (timing >= 0) return 0.06 * timing * 0.5;       // 0..1 -> 0..0.03 (良好~+0.03)
  return 0.15 * timing;                              // -1..0 -> -0.15..0
}
export function fatigueMult(energy: number): number {
  return 0.86 + 0.14 * Math.pow(clamp(energy, 0, 100) / 100, 0.7);
}
export function shotProb(kind: ShotKind, r: Ratings, c: ShotCtx): number {
  let p = shotBase(kind, r);
  if (kind !== 'ft') {
    const contest = 1 - clamp(c.open, 0, 1);
    const defQ = clamp(c.defRating / 100, 0, 1);
    const hd = clamp(c.heightDiff / 40, -0.5, 0.5);
    const pen = contest * (0.10 + 0.17 * defQ + (kind === 'three' ? 0.02 : 0.05) * hd);
    p *= 1 - pen;
    p += timingDelta(c.timing);
    if (c.moving) p -= 0.012;
  } else {
    p += timingDelta(c.timing) * 0.5;
  }
  p *= fatigueMult(c.energy);
  return clamp(p, 0.04, kind === 'ft' ? 0.98 : 0.95);
}

/** 盖帽概率（出手瞬间判定） */
export function blockProb(blkR: number, jmpR: number, hDiffCm: number, dist: number, kind: ShotKind): number {
  if (dist > 2.4) return 0;
  const reach = clamp(1 - dist / 2.4, 0, 1);
  const base = 0.008 + 0.00040 * blkR + 0.0002 * jmpR + 0.0006 * clamp(hDiffCm, -20, 30);
  const k = kind === 'three' ? 0.35 : kind === 'mid' ? 0.6 : kind === 'dunk' ? 0.6 : 1;
  return clamp(base * reach * k, 0, 0.3);
}
/** 断球概率（贴身抢断一次尝试） */
export function stealProb(stlR: number, iqR: number, handlerHnd: number, handlerIq: number): number {
  return clamp(0.024 + 0.0026 * (stlR - handlerHnd) + 0.0010 * (iqR - handlerIq) + 0.0006 * stlR, 0.01, 0.26);
}
/** 传球线上断球概率 */
export function interceptProb(stlR: number, iqR: number, dist: number, passerPas: number, passerIq: number): number {
  if (dist > 1.5) return 0;
  const near = 1 - dist / 1.5;
  return clamp((0.020 + 0.0016 * stlR + 0.0006 * iqR - 0.0010 * passerPas - 0.0005 * passerIq) * near * 0.2, 0, 0.3);
}
/** 传球失误（无防守者介入时的手滑） */
export function passErrorProb(pasR: number, iqR: number, dist: number, pressure: number): number {
  return clamp(0.009 + dist * 0.0010 - 0.00007 * (pasR + iqR) + pressure * 0.02, 0.002, 0.2);
}
/** 运球失误（每秒） */
export function dribbleLoseProb(hndR: number, pressure: number): number {
  return clamp(0.004 - 0.00004 * hndR + pressure * 0.013, 0.0003, 0.05);
}
/** 投篮犯规概率 */
export function shootingFoulProb(kind: ShotKind, open: number, shooterIq: number, defIq: number): number {
  const contest = 1 - clamp(open, 0, 1);
  const base = kind === 'three' ? 0.012 : kind === 'mid' ? 0.03 : kind === 'dunk' ? 0.12 : 0.10;
  return clamp(base * (0.4 + 1.2 * contest) * (1 + (shooterIq - defIq) * 0.004), 0, 0.4);
}
/** 篮板争抢权重 */
export function reboundWeight(reb: number, jmp: number, height: number, dist: number, str: number, isDef: boolean): number {
  const skill = 20 + reb * 0.9 + jmp * 0.25 + str * 0.15 + (height - 190) * 1.2;
  const pos = Math.exp(-dist / 1.6);
  return Math.max(1, skill) * pos * (isDef ? 1.3 : 1);
}
/** 每个身体能力对应的最高速度 m/s */
export function sprintSpeed(spd: number): number { return 4.7 + 0.0335 * spd; }
export function accelOf(spd: number, str: number): number { return 13 + 0.09 * spd + 0.02 * str; }

/** AI 出手时机的标准差（蓄力条单位）。取值使 AI 的期望时机加成约为 0，避免 AI 因此占优或吃亏。 */
export function aiTimingSigma(iq: number, difficulty: 'easy' | 'normal' | 'hard'): number {
  const sk = (iq * 0.5 + 40) / 100;
  return 0.15 * (1.3 - sk * 0.45) * (difficulty === 'hard' ? 0.9 : difficulty === 'easy' ? 1.12 : 1);
}
