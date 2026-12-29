import { Rng, clamp } from './rng';
import { genPlayer, ovr } from './player';
import { ovrOf } from './ability';
import type { DraftState, GameSave, Player } from './types';
import { salaryFor } from './player';

function hash(str: string): number { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

export const prospectValue = (p: Player) => p.pot * 0.62 + ovr(p) * 0.38;

/** 生成新一届选秀候选（62 人）。 */
export function generateProspects(s: GameSave, rng: Rng, _y: number): void {
  const used = new Set(Object.values(s.players).map((p) => p.name));
  for (let i = 0; i < 62; i++) {
    const id = `p${s.nextId++}`;
    const tier = i < 5 ? 0 : i < 14 ? 1 : i < 30 ? 2 : 3;
    const base = [rng.normal(52, 4), rng.normal(46, 4), rng.normal(41, 4), rng.normal(37, 4)][tier];
    const age = rng.int(18, 22);
    const boost = [rng.float(18, 32), rng.float(12, 26), rng.float(7, 20), rng.float(2, 14)][tier];
    const p = genPlayer(rng, id, used, { ovr: Math.round(clamp(base, 28, 62)), age, potBoost: boost, exp: 0 });
    p.tid = -2; p.contract = null;
    p.prospect = {
      combine: { reach: Math.round(p.height + 8 + rng.normal(0, 4) + (p.pos === 'C' ? 6 : 0)), vert: Math.round(clamp(60 + p.r.jmp * 0.45 + rng.normal(0, 4), 55, 115)), sprint: Math.round((3.6 - p.r.spd * 0.0065 + rng.normal(0, 0.05)) * 100) / 100 },
      scoutPts: 0, country: rng.chance(0.18) ? '海外' : undefined,
    };
    s.players[id] = p;
  }
  if (s.draft) s.draft.prospects = prospectIds(s);
}
export const prospectIds = (s: GameSave): string[] => Object.values(s.players).filter((p) => p.tid === -2).map((p) => p.id);

export interface ScoutView { ovrLo: number; ovrHi: number; potLo: number; potHi: number; exact: boolean }
/** 球探视角：带固定偏差的区间；球探部等级与单人投入越高越准，但不会为零。 */
export function scoutView(s: GameSave, p: Player, userScoutLevel: number): ScoutView {
  if (s.flags.scoutAll) return { ovrLo: ovr(p), ovrHi: ovr(p), potLo: p.pot, potHi: p.pot, exact: true };
  const pts = p.prospect?.scoutPts ?? 0;
  const sd = Math.max(1.5, 9.5 - userScoutLevel * 1.1 - pts * 1.2) * (p.prospect?.trial ? 0.65 : 1);
  const u = (hash(p.id + ':' + s.seed) % 10007) / 10007, v = (hash(s.seed + ':' + p.id) % 10009) / 10009;
  const z1 = (u - 0.5) * 2 * 1.2, z2 = (v - 0.5) * 2 * 1.2;
  const co = (p.prospect?.trial ? 1.0 : 1);
  const oc = ovr(p) + z1 * sd * co, pc = p.pot + z2 * sd * 1.3;
  const w = sd * 1.2 + 1;
  return { ovrLo: Math.round(oc - w), ovrHi: Math.round(oc + w), potLo: Math.round(pc - w * 1.3), potHi: Math.round(clamp(pc + w * 1.3, 0, 99)), exact: false };
}
export const scoutMid = (v: ScoutView) => (v.ovrLo + v.ovrHi) * 0.38 + (v.potLo + v.potHi) * 0.62;

// 乐透权重（14 支未进季后赛球队，战绩越差权重越高）
const LOTTERY_W = [140, 140, 140, 125, 105, 90, 75, 60, 45, 30, 20, 15, 10, 5];

export function qualifiedTeams(s: GameSave): Set<number> {
  const q = new Set<number>();
  for (const sr of s.playoffs?.series ?? []) if (sr.round === 1) { q.add(sr.hi); q.add(sr.lo); }
  return q;
}
export const winPct = (s: GameSave, id: number) => { const r = s.teams[id].rec; return r.w + r.l === 0 ? 0.5 : r.w / (r.w + r.l); };

export function runLottery(s: GameSave, rng: Rng): number[] {
  const q = qualifiedTeams(s);
  let lot = s.teams.filter((t) => !q.has(t.id)).map((t) => t.id).sort((a, b) => winPct(s, a) - winPct(s, b) || a - b);
  if (lot.length > 14) lot = lot.slice(0, 14);
  const pool = lot.slice();
  const top: number[] = [];
  for (let k = 0; k < 4 && pool.length; k++) {
    const idx = rng.weighted(pool.map((_, i) => i), (i) => LOTTERY_W[lot.indexOf(pool[i])] ?? 1);
    top.push(pool[idx]); pool.splice(idx, 1);
  }
  const rest = lot.filter((id) => !top.includes(id));
  const playoff = s.teams.filter((t) => q.has(t.id) || !lot.includes(t.id)).map((t) => t.id).sort((a, b) => winPct(s, a) - winPct(s, b) || a - b);
  return [...top, ...rest, ...playoff.filter((id) => !top.includes(id) && !rest.includes(id))];
}

export function startDraft(s: GameSave, rng: Rng): DraftState {
  const lottery = runLottery(s, rng);
  const order: number[] = [];
  for (const rd of [1, 2] as const) {
    const base = rd === 1 ? lottery : s.teams.map((t) => t.id).sort((a, b) => winPct(s, a) - winPct(s, b) || a - b);
    for (const orig of base) {
      const pk = s.picks.find((k) => k.y === s.y && k.round === rd && k.orig === orig);
      order.push(pk ? pk.owner : orig);
    }
  }
  const d: DraftState = { y: s.y, order, pickIdx: 0, lottery, prospects: prospectIds(s), picks: [], done: false };
  s.draft = d;
  return d;
}

export function bestAvailable(s: GameSave, tid: number, rng: Rng | null): Player | null {
  const d = s.draft; if (!d) return null;
  const avail = d.prospects.map((id) => s.players[id]).filter((p) => p.tid === -2);
  if (!avail.length) return null;
  const lvl = s.teams[tid].fin.scout;
  const top = avail.map((p) => ({ p, v: scoutMid(scoutView(s, p, lvl)) + (rng ? rng.normal(0, 2.5) : 0) })).sort((a, b) => b.v - a.v);
  return top[0].p;
}

export function makePick(s: GameSave, pid: string): void {
  const d = s.draft; if (!d || d.done) throw new Error('选秀未进行');
  const p = s.players[pid];
  if (!p || p.tid !== -2) throw new Error('该球员不可选');
  const tid = d.order[d.pickIdx];
  const round = (d.pickIdx < 30 ? 1 : 2) as 1 | 2;
  const pickNo = d.pickIdx + 1;
  p.tid = tid; p.draftInfo = { y: d.y, pick: pickNo, tid };
  const sal = round === 1 ? Math.round(salaryFor(40 + (31 - Math.min(pickNo, 30)) * 0.9, 20) * 1.15 / 50) * 50 : 1500;
  p.contract = { salary: Math.max(1500, sal), years: round === 1 ? 3 : 2 };
  p.prospect = undefined;
  s.teams[tid].roster.push(pid);
  d.picks.push({ pick: pickNo, tid, pid, round });
  d.pickIdx++;
  if (d.pickIdx >= d.order.length) d.done = true;
}

/** AI 选到轮到用户的签位（含）前一位；若 until=null，则全部选完 */
export function simDraft(s: GameSave, rng: Rng, stopAtUser: boolean): void {
  const d = s.draft; if (!d) return;
  while (!d.done) {
    const tid = d.order[d.pickIdx];
    if (stopAtUser && tid === s.user) return;
    const forced = d.pickIdx === 0 && d.forced && s.players[d.forced]?.tid === -2 ? s.players[d.forced] : null;
    const p = forced ?? bestAvailable(s, tid, rng);
    if (!p) { d.done = true; break; }
    makePick(s, p.id);
  }
}

/** 选秀结束：未被选中的人变自由球员，二轮秀按需要裁剪由赛季流程处理 */
export function finishDraft(s: GameSave): void {
  for (const p of Object.values(s.players)) if (p.tid === -2) { p.tid = -1; p.ask = 1500; p.prospect = undefined; p.contract = null; }
}
export { ovrOf };
