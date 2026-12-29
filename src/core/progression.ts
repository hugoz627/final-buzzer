import { Rng, clamp } from './rng';
import { RATING_KEYS, type RatingKey } from './constants';
import { ovr, genPlayer } from './player';
import { retirePlayer } from './history';
import { emptyStat, type GameSave, type Player, type TrainFocus } from './types';
import { rosterOf } from './league';
import { SEASON_LENGTHS } from './constants';

/** 年龄曲线：该年龄的期望综合评分变化 */
export function ageDelta(age: number): number {
  const tbl: Record<number, number> = { 18: 5, 19: 4.6, 20: 4, 21: 3.2, 22: 2.4, 23: 1.7, 24: 1.0, 25: 0.4, 26: 0, 27: -0.1, 28: -0.4, 29: -0.9, 30: -1.4, 31: -1.9, 32: -2.5, 33: -3.1, 34: -3.7 };
  return tbl[age] ?? (age < 18 ? 5 : -4.3);
}
const GROUPS: Record<TrainFocus, RatingKey[]> = {
  balanced: [], shooting: ['mid', 'thr', 'ft'], handling: ['hnd', 'pas', 'iq'], defense: ['pdef', 'idef', 'stl', 'blk'], physical: ['spd', 'str', 'jmp', 'end'], inside: ['fin', 'reb', 'idef'],
};
const PHYS: RatingKey[] = ['spd', 'str', 'jmp', 'end'];
const SKILL: RatingKey[] = ['iq', 'thr', 'mid', 'ft', 'pas', 'hnd'];

export interface GrowthResult { delta: number; parts: { age: number; train: number; play: number; mentor: number; luck: number } }

/** 对单个球员做一年成长，返回成分明细（可解释）。 */
export function growPlayer(p: Player, rng: Rng, o: { coach: number; mpg: number; mentorBonus: number; intensity?: number }): GrowthResult {
  const youthScale = p.age <= 24 ? clamp((p.pot - ovr(p)) / 9, 0.35, 1.7) : 1;
  const age = ageDelta(p.age) * (ageDelta(p.age) > 0 ? youthScale : 1);
  const train = (p.train === 'balanced' ? 0.1 : 0.55) * (p.pers === 'grinder' ? 1.5 : p.pers === 'playful' ? 0.6 : 1) * (p.age <= 29 ? 1 : 0.5) * (o.intensity ?? 1) + (o.coach - 55) / 80;
  const play = p.age <= 24 ? clamp((o.mpg - 12) / 24, -0.5, 0.8) : p.age >= 31 ? 0 : clamp((o.mpg - 8) / 60, -0.2, 0.2);
  const luck = rng.normal(0, 1.35);
  const parts = { age, train, play, mentor: o.mentorBonus, luck };
  const total = age + train + play + o.mentorBonus + luck;
  const focus = GROUPS[p.train];
  for (const k of RATING_KEYS) {
    let w = 1;
    if (p.age >= 28) w = PHYS.includes(k) ? 1.45 : SKILL.includes(k) ? 0.55 : 1;
    else if (p.age <= 24) w = 1;
    if (focus.includes(k)) w *= total > 0 ? 1.5 : 0.6;
    if (k === 'iq' && o.mentorBonus > 0) w *= 1.4;
    const d = total * w + rng.normal(0, 0.9);
    p.r[k] = clamp(Math.round(p.r[k] + d), 15, 99);
  }
  if (p.age <= 22 && rng.chance(0.4)) p.height += 0; // 身高不再变化（预留）
  p.pot = Math.max(ovr(p), clamp(Math.round(p.pot + rng.normal(0, 1.2) - (p.age >= 24 ? 1.5 : 0)), 20, 98));
  return { delta: total, parts };
}

/** 训练营：全员成长一岁，退役，合同到期者离队。 */
export function progressAll(s: GameSave, rng: Rng) {
  const total = SEASON_LENGTHS[s.settings.seasonLength];
  const noteFor = (p: Player, before: number, gr: GrowthResult) => {
    p.growth = { y: s.y + 1, delta: ovr(p) - before, age: Math.round(gr.parts.age * 10) / 10, train: Math.round(gr.parts.train * 10) / 10, play: Math.round(gr.parts.play * 10) / 10, luck: Math.round(gr.parts.luck * 10) / 10, mentor: Math.round(gr.parts.mentor * 10) / 10 };
  };
  const retireIds: string[] = [];
  for (const p of Object.values(s.players)) {
    if (p.tid === -3) continue;
    const t = p.tid >= 0 ? s.teams[p.tid] : null;
    const mpg = p.st.gp > 0 ? p.st.min / p.st.gp : 0;
    const coach = t ? (t.coachRating + (t.fin.coach - 1) * 4) : 50;
    const mentor = p.mentor && s.players[p.mentor]?.tid === p.tid ? 0.5 : 0;
    p.age++; p.exp++;
    const before = ovr(p);
    const gr = growPlayer(p, rng, { coach, mpg, mentorBonus: mentor, intensity: p.careerOf && s.career ? ({ light: 0.55, normal: 1, heavy: 1.5 } as const)[s.career.intensity ?? 'normal'] : 1 });
    noteFor(p, before, gr);
    if (!s.settings.injuries || true) if (p.inj && p.inj.games < 80) p.inj = null;
    p.morale = clamp(70 + (p.morale - 70) * 0.4, 30, 100);
    if (p.tid === -1) p.ask = undefined;
    // 退役
    const o = ovr(p);
    const pr = p.age >= 33 ? clamp((p.age - 32) * 0.16 + Math.max(0, (55 - o) * 0.025), 0, 0.95) : p.age >= 30 && o < 42 ? 0.3 : 0;
    if (pr > 0 && rng.chance(pr) && !(p.careerOf && s.career)) retireIds.push(p.id);
    if (p.tid === -1 && (o < 38 && p.age > 26)) retireIds.push(p.id);
    void total;
  }
  for (const id of new Set(retireIds)) {
    const p = s.players[id]; if (!p) continue;
    const t = p.tid >= 0 ? s.teams[p.tid] : null;
    if (t) { t.roster = t.roster.filter((x) => x !== id); t.lineup = t.lineup.filter((x) => x !== id); delete t.minutes[id]; }
    retirePlayer(s, p, rng);
    if (t?.user) s.news.unshift({ y: s.y, day: 0, text: `${p.name}（${p.age} 岁）宣布退役。` });
    delete s.players[id];
  }
  // 自由球员池只保留较强的 70 人，其余视为离开联盟
  const fa = Object.values(s.players).filter((p) => p.tid === -1).sort((a, b) => ovr(b) - ovr(a));
  for (const p of fa.slice(70)) delete s.players[p.id];
  // 每年补充一批无选秀权的新人（保证自由市场有人可签）
  const used = new Set(Object.values(s.players).map((q) => q.name));
  const faLeft = Object.values(s.players).filter((q) => q.tid === -1).length;
  for (let i = 0; i < Math.max(18, 48 - faLeft); i++) {
    const id = `p${s.nextId++}`;
    const q = genPlayer(rng, id, used, { ovr: Math.round(rng.normal(41, 3.5)), age: rng.int(20, 27) });
    q.tid = -1; q.ask = 1500; s.players[id] = q;
  }
  void rosterOf; void emptyStat;
}
