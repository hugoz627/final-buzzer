import { Rng, clamp } from './rng';
import { type Pos, type RatingKey, type Ratings, type SeasonLength } from './constants';
import { createLeague } from './league';
import { makeRatings, ovr } from './player';
import { bestAvailable, makePick, prospectIds, scoutMid, scoutView } from './draft';
import { advanceDay, finishDraftPhase, rngOf, saveRng, startCamp, startNextSeason } from './season';
import { applyCareerRole } from './career-day';
import { cleanText } from './roster-io';
import { RATING_LABEL } from './constants';
import { emptyStat, type GameSave, type Look, type Player, type Settings } from './types';

/**
 * 生涯球员：自建一名新秀（位置、身材、打法、外貌），参加选秀，被某队选中，之后只打自己的比赛。
 * 创建流程：生成联盟 → 打完第一个赛季（短赛季，得到战绩与乐透）→ 选秀（他一定会被选中）→ 进入他的第一个赛季。
 */
export type Archetype = 'sniper' | 'slasher' | 'playmaker' | 'lockdown' | 'rim' | 'allround';
export const ARCH_LABEL: Record<Archetype, string> = { sniper: '神射手', slasher: '突破手', playmaker: '组织者', lockdown: '防守悍将', rim: '内线支柱', allround: '全能型' };
const ARCH_OFFS: Record<Archetype, Partial<Record<RatingKey, number>>> = {
  sniper: { mid: 10, thr: 14, ft: 8, hnd: 2, spd: 1, fin: -4, idef: -6, reb: -6 },
  slasher: { spd: 8, jmp: 8, fin: 12, hnd: 6, thr: -6, mid: -2, end: 3, pdef: -2 },
  playmaker: { hnd: 12, pas: 14, iq: 10, thr: 2, str: -6, reb: -6, blk: -6 },
  lockdown: { pdef: 14, stl: 12, spd: 5, end: 6, iq: 5, thr: -4, fin: -3 },
  rim: { idef: 12, blk: 12, reb: 12, str: 8, fin: 6, spd: -6, thr: -12, hnd: -8, pas: -6 },
  allround: { iq: 6, pas: 3, hnd: 2, mid: 3, pdef: 3, reb: 3 },
};
export type Build = 'slim' | 'normal' | 'strong';
export const BUILD_LABEL: Record<Build, string> = { slim: '偏瘦（更快更灵）', normal: '匀称', strong: '壮实（更强壮）' };
export type PointGroup = 'shoot' | 'finish' | 'handle' | 'defense' | 'athletic' | 'rebound';
export const POINT_LABEL: Record<PointGroup, string> = { shoot: '投射', finish: '终结', handle: '组织', defense: '防守', athletic: '身体', rebound: '篮板' };
export const POINT_KEYS: Record<PointGroup, RatingKey[]> = {
  shoot: ['mid', 'thr', 'ft'], finish: ['fin'], handle: ['hnd', 'pas', 'iq'], defense: ['pdef', 'idef', 'stl', 'blk'], athletic: ['spd', 'jmp', 'end', 'str'], rebound: ['reb', 'str'],
};
export const MAX_POINTS = 12;
export const HEIGHT_RANGE: Record<Pos, [number, number]> = { PG: [178, 195], SG: [186, 202], SF: [194, 208], PF: [200, 214], C: [206, 224] };

export interface CareerSpec {
  name: string; pos: Pos; height: number; build: Build; arch: Archetype; num: number; look: Look;
  points: Partial<Record<PointGroup, number>>;
}
export const defaultLook = (): Look => ({ skin: 3, hair: 1, hairColor: 0x15110f, face: { w: 1, h: 1, d: 1, brow: 0.6, browT: 0.5 } });
export const defaultSpec = (): CareerSpec => ({ name: '林远', pos: 'SG', height: 196, build: 'normal', arch: 'allround', num: 7, look: defaultLook(), points: { shoot: 4, athletic: 4, defense: 4 } });

export function cleanSpec(spec: CareerSpec): CareerSpec {
  const pos = (['PG', 'SG', 'SF', 'PF', 'C'] as Pos[]).includes(spec.pos) ? spec.pos : 'SG';
  const [lo, hi] = HEIGHT_RANGE[pos];
  const points: CareerSpec['points'] = {}; let left = MAX_POINTS;
  for (const k of Object.keys(POINT_KEYS) as PointGroup[]) { const v = clamp(Math.round(spec.points[k] ?? 0), 0, 8); const use = Math.min(v, left); if (use > 0) points[k] = use; left -= use; }
  const l = spec.look;
  return {
    name: cleanText(spec.name, 12) || '新秀', pos, height: clamp(Math.round(spec.height), lo, hi), build: (['slim', 'normal', 'strong'] as Build[]).includes(spec.build) ? spec.build : 'normal',
    arch: (Object.keys(ARCH_LABEL) as Archetype[]).includes(spec.arch) ? spec.arch : 'allround', num: clamp(Math.round(spec.num), 0, 99), points,
    look: { skin: clamp(Math.round(l.skin), 0, 7), hair: clamp(Math.round(l.hair), 0, 5), hairColor: clamp(Math.round(l.hairColor) >>> 0, 0, 0xffffff), face: { w: clamp(l.face.w, 0.9, 1.1), h: clamp(l.face.h, 0.94, 1.07), d: clamp(l.face.d, 0.94, 1.06), brow: clamp(l.face.brow, 0, 1), browT: clamp(l.face.browT, 0, 1) } },
  };
}

/** 按设定生成球员（不放进联盟）：基础水平 + 位置 + 打法 + 体型 + 分配点数。 */
export function buildCareerRatings(spec: CareerSpec, rng: Rng): Ratings {
  const r = makeRatings(rng, spec.pos, 38, 1.2);
  const add = (k: RatingKey, v: number) => { r[k] = clamp(Math.round(r[k] + v), 15, 99); };
  for (const [k, v] of Object.entries(ARCH_OFFS[spec.arch])) add(k as RatingKey, v);
  if (spec.build === 'slim') { add('spd', 4); add('jmp', 2); add('str', -6); } else if (spec.build === 'strong') { add('str', 7); add('spd', -3); add('reb', 2); }
  const tall = (spec.height - 190) / 10; add('blk', tall * 2); add('reb', tall * 1.5); add('idef', tall * 1.2); add('hnd', -tall * 1.5); add('spd', -tall);
  for (const [g, pts] of Object.entries(spec.points) as [PointGroup, number][]) for (const k of POINT_KEYS[g]) add(k, pts * 2.2);
  return r;
}
export function previewCareer(spec: CareerSpec): { r: Ratings; ovr: number } {
  const sp = cleanSpec(spec); const r = buildCareerRatings(sp, new Rng(1));
  return { r, ovr: ovr({ r, height: sp.height } as Player) };
}

export interface CareerOpts { seed: number; name: string; spec: CareerSpec; seasonLength?: SeasonLength; difficulty?: Settings['difficulty'] }

/** 选秀夜一次播报：真实顺位、球队、入选者姓名（供界面逐个念出）。 */
export interface DraftNightPick { pick: number; tid: number; name: string; isYou: boolean }
export interface DraftNightInfo {
  picks: DraftNightPick[];                 // 到你被选中为止的逐条顺位（含你）
  mockLo: number; mockHi: number;          // 选秀夜前专家的预测顺位区间
  combine: { reach: number; vert: number; sprint: number };
  scoutNote: string;                       // 球探对你的试训评语
  yourPick: DraftNightPick;
  /** 选秀夜当晚（训练营成长之前）的快照：试训/预测/念名字这几屏都该看这份，不是赛季开打后已经成长过的数值。 */
  atDraft: { age: number; ovr: number; r: Ratings };
}
function scoutNoteFor(r: Ratings): string {
  const entries = (Object.entries(r) as [RatingKey, number][]).sort((a, b) => b[1] - a[1]);
  const strong = entries.slice(0, 2).map(([k]) => RATING_LABEL[k]);
  const weak = entries.slice(-2).map(([k]) => RATING_LABEL[k]);
  return `试训中 ${strong.join('、')} 给人留下印象；${weak.join('、')}还需要打磨。`;
}

/** 生成联盟、打完第一季、完成选秀，返回最终存档与一份选秀夜播报（供界面回放），不改变 createCareerSave 的行为。 */
export function createCareerSaveWithNight(o: CareerOpts): { save: GameSave; night: DraftNightInfo } {
  const spec = cleanSpec(o.spec); const seasonLength = o.seasonLength ?? 'short';
  const s = createLeague({ seed: o.seed, userTeam: 0, mode: 'normal', name: o.name, settings: { seasonLength: 'short', difficulty: o.difficulty ?? 'normal', fired: false } });
  for (const t of s.teams) t.user = false;               // 所有球队都由 AI 经营，你只是一名球员
  const rng = rngOf(s);
  // ---- 建人 ----
  const r = buildCareerRatings(spec, rng.fork(77));
  const o2 = ovr({ r, height: spec.height } as Player);
  const id = `p${s.nextId++}`;
  const used = new Set(Object.values(s.players).map((p) => p.name));
  let nm = spec.name; let k = 2; while (used.has(nm)) nm = `${spec.name}${k++}`;
  // 摸高（站立摸高）按身高估出臂展：身高 × 约 1.33（真实数据里身高 cm 的 1.30～1.36 倍），长人略加、控卫略减
  const reach = Math.round(spec.height * 1.33 + (spec.pos === 'C' ? 3 : spec.pos === 'PF' ? 1 : spec.pos === 'PG' ? -3 : 0));
  const combine = { reach, vert: Math.round(clamp(60 + r.jmp * 0.45, 55, 115)), sprint: Math.round((3.6 - r.spd * 0.0065) * 100) / 100 };
  const p: Player = {
    id, name: nm, pos: spec.pos, age: 19, height: spec.height, num: spec.num, r, pot: clamp(Math.round(o2 + clamp(rng.normal(3 + Math.max(0, o2 - 40) * 0.15, 3), 0, 12)), o2 + 3, 90),
    tend: { shoot: ({ sniper: 0.62, slasher: 0.5, playmaker: 0.4, lockdown: 0.35, rim: 0.4, allround: 0.5 })[spec.arch], three: ({ sniper: 0.7, slasher: 0.25, playmaker: 0.4, lockdown: 0.35, rim: 0.05, allround: 0.4 })[spec.arch], drive: ({ sniper: 0.3, slasher: 0.75, playmaker: 0.55, lockdown: 0.4, rim: 0.3, allround: 0.5 })[spec.arch] },
    pers: 'steady', inj: null, morale: 75, contract: null, tid: -2, exp: 0, st: emptyStat(), stp: emptyStat(), hist: [], train: 'balanced', careerOf: true, look: spec.look,
    prospect: { combine, scoutPts: 0 },
  };
  s.players[id] = p;
  s.career = { pid: id, coachEval: 45, minutesGoal: 0, log: [], intensity: 'normal', seasons: 0 };
  // ---- 打完第一个赛季，得到战绩和乐透 ----
  let guard = 0; while (s.phase !== 'draft' && guard++ < 800) advanceDay(s, false);
  // ---- 选秀夜前的预测顺位：用球探视角给所有候选排一个序（和真实顺位一样会受噪声影响，所以只是"预测"）----
  const poolIds = prospectIds(s);
  const scouted = poolIds.map((pid) => ({ pid, v: scoutMid(scoutView(s, s.players[pid], 1.4)) })).sort((a, b) => b.v - a.v);
  const mockRank = scouted.findIndex((x) => x.pid === id) + 1;
  const mockLo = Math.max(1, mockRank - 4), mockHi = Math.min(poolIds.length, mockRank + 6);
  // ---- 选秀：他一定会被选中（实力太低最晚在第 41 顺位被点到），逐条记录播报用的名单 ----
  const d = s.draft!;
  const nightPicks: DraftNightPick[] = [];
  while (!d.done && p.tid === -2) {
    const tid = d.order[d.pickIdx];
    const pick = d.pickIdx >= 40 ? p : bestAvailable(s, tid, rng) ?? p;
    nightPicks.push({ pick: d.pickIdx + 1, tid, name: pick.name, isYou: pick.id === id });
    makePick(s, pick.id);
  }
  const di = p.draftInfo!;
  s.career.draft = { y: di.y, pick: di.pick, tid: di.tid, round: di.pick <= 30 ? 1 : 2 };
  // 新秀教练信任：无论顺位都很保守（新秀要用表现去换上场时间），顺位只带来小幅提前量
  s.user = di.tid; s.career.coachEval = clamp(18 + Math.max(0, 20 - Math.min(di.pick, 20)) * 0.8, 15, 34);
  s.career.log.unshift(`${di.y} 选秀：第 ${di.pick} 顺位被 ${s.teams[di.tid].city}${s.teams[di.tid].nick} 选中。`);
  const atDraft = { age: p.age, ovr: ovr(p), r: { ...p.r } };   // 选秀夜那一刻的快照：训练营成长之前
  saveRng(s, rng);
  finishDraftPhase(s);
  s.settings.seasonLength = seasonLength;               // 他的第一个赛季按选定长度打
  startCamp(s);
  startNextSeason(s);
  s.news.unshift({ y: s.y, day: 0, text: `${p.name} 以第 ${di.pick} 顺位加入 ${s.teams[di.tid].city}${s.teams[di.tid].nick}。` });
  applyCareerRole(s);
  const yourPick = nightPicks[nightPicks.length - 1];
  return { save: s, night: { picks: nightPicks, mockLo, mockHi, combine, scoutNote: scoutNoteFor(r), yourPick, atDraft } };
}

export function createCareerSave(o: CareerOpts): GameSave {
  return createCareerSaveWithNight(o).save;
}
