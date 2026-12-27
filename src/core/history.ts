import { Rng } from './rng';
import { ovr } from './player';
import { teamName } from './league';
import { SEASON_LENGTHS } from './constants';
import type { BoxScore, GameSave, HofEntry, Player, SeasonSummary } from './types';

const eff = (p: Player) => { const s = p.st, g = Math.max(1, s.gp); return (s.pts + 1.15 * (s.orb + s.drb) + 1.5 * s.ast + 2 * s.stl + 1.8 * s.blk - 0.7 * (s.fga - s.fgm) - 0.4 * (s.fta - s.ftm) - 1.4 * s.tov) / g; };
const per = (p: Player, k: 'pts' | 'ast') => p.st.pts && p.st.gp ? (k === 'pts' ? p.st.pts : p.st.ast) / p.st.gp : 0;
const rebs = (p: Player) => (p.st.gp ? (p.st.orb + p.st.drb) / p.st.gp : 0);

export function computeAwards(s: GameSave) {
  const total = SEASON_LENGTHS[s.settings.seasonLength];
  const elig = Object.values(s.players).filter((p) => p.tid >= 0 && p.st.gp >= Math.max(5, total * 0.5));
  const tw = (p: Player) => { const t = s.teams[p.tid]; const g = t.rec.w + t.rec.l; return 1 + ((g ? t.rec.w / g : 0.5) - 0.5) * 0.7; };
  const mvp = elig.slice().sort((a, b) => eff(b) * tw(b) - eff(a) * tw(a))[0];
  const dpoy = elig.slice().sort((a, b) => (b.st.stl * 2 + b.st.blk * 2.2 + b.st.drb * 0.5) / b.st.gp - (a.st.stl * 2 + a.st.blk * 2.2 + a.st.drb * 0.5) / a.st.gp)[0];
  const roy = elig.filter((p) => p.exp <= 1).sort((a, b) => eff(b) - eff(a))[0];
  const champ = s.playoffs?.champion;
  const fin = Object.values(s.players).filter((p) => p.tid === champ && p.stp.gp > 0).sort((a, b) => b.stp.pts / b.stp.gp + b.stp.ast / b.stp.gp + (b.stp.orb + b.stp.drb) / b.stp.gp - (a.stp.pts / a.stp.gp + a.stp.ast / a.stp.gp + (a.stp.orb + a.stp.drb) / a.stp.gp))[0];
  const best = (f: (p: Player) => number): [string, number] => { const p = elig.slice().sort((a, b) => f(b) - f(a))[0]; return p ? [p.name, Math.round(f(p) * 10) / 10] : ['-', 0]; };
  const all = elig.slice().sort((a, b) => eff(b) * tw(b) - eff(a) * tw(a)).slice(0, 5);
  const award = (p: Player | undefined, label: string) => { if (p) { (p.awards ??= []).push(`${s.y} ${label}`); } };
  award(mvp, 'MVP'); award(dpoy, '最佳防守球员'); award(roy, '最佳新秀'); award(fin, '总决赛MVP'); all.forEach((p) => award(p, '年度最佳阵容'));
  const sorted = s.teams.slice().sort((a, b) => b.rec.w - a.rec.w);
  const sum: SeasonSummary = {
    y: s.y, champion: champ ?? -1, runnerUp: runnerUp(s), mvp: mvp?.name ?? '-', mvpTeam: mvp ? s.teams[mvp.tid].abbr : '-', roy: roy?.name, dpoy: dpoy?.name, finalsMvp: fin?.name,
    leaders: { pts: best((p) => per(p, 'pts')), reb: best(rebs), ast: best((p) => per(p, 'ast')) },
    userRec: `${s.teams[s.user].rec.w}-${s.teams[s.user].rec.l}`, userResult: userResult(s), allLeague: all.map((p) => p.name),
  };
  void sorted;
  s.summaries.push(sum);
  if (s.summaries.length > 60) s.summaries.shift();
  if (mvp) addRecord(s, 'MVP 赛季得分（场均）', mvp.name, per(mvp, 'pts'));
}
function runnerUp(s: GameSave): number { const f = s.playoffs?.series.find((x) => x.id === 'FIN'); return f ? (f.winner === f.hi ? f.lo : f.hi) : -1; }
function userResult(s: GameSave): string {
  const u = s.user; const po = s.playoffs; if (!po) return '-';
  if (po.champion === u) return '总冠军';
  let best = -1;
  for (const sr of po.series) if (sr.round >= 1 && (sr.hi === u || sr.lo === u)) best = Math.max(best, sr.round);
  if (best < 0) return '未进季后赛';
  const sr = po.series.find((x) => x.round === best && (x.hi === u || x.lo === u))!;
  const lost = sr.winner !== u;
  return ['', '首轮', '分区半决赛', '分区决赛', '总决赛'][best] + (lost ? '出局' : '');
}

function addRecord(s: GameSave, label: string, who: string, v: number) {
  const r = s.records.find((x) => x.label === label);
  const val = Math.round(v * 10) / 10;
  if (!r) s.records.push({ label, who, v: val, y: s.y }); else if (val > r.v) { r.who = who; r.v = val; r.y = s.y; }
}
export function updateRecords(s: GameSave, box: BoxScore) {
  for (const side of [0, 1] as const) for (const bp of box.players[side]) {
    addRecord(s, '单场得分', bp.name, bp.st.pts);
    addRecord(s, '单场篮板', bp.name, bp.st.orb + bp.st.drb);
    addRecord(s, '单场助攻', bp.name, bp.st.ast);
    addRecord(s, '单场三分命中', bp.name, bp.st.tpm);
    addRecord(s, '单场抢断', bp.name, bp.st.stl);
    addRecord(s, '单场盖帽', bp.name, bp.st.blk);
  }
  addRecord(s, '球队单场得分', `${s.teams[box.home].abbr}`, box.hs); addRecord(s, '球队单场得分', `${s.teams[box.away].abbr}`, box.as);
}

export function careerTotals(p: Player) {
  let gp = 0, pts = 0, reb = 0, ast = 0;
  for (const h of p.hist) { gp += h.gp; pts += h.pts * h.gp; reb += h.reb * h.gp; ast += h.ast * h.gp; }
  return { gp, pts, reb, ast, seasons: p.hist.length };
}
export function hofScore(p: Player): number {
  let sc = 0;
  for (const h of p.hist) sc += (h.pts + 0.7 * h.reb + 0.9 * h.ast) * (h.gp / 60) * 0.5 + Math.max(0, h.ovr - 60) * 0.5;
  for (const a of p.awards ?? []) sc += a.includes('MVP') && !a.includes('总决赛') ? 14 : a.includes('总决赛') ? 8 : a.includes('最佳阵容') ? 4 : 3;
  return sc;
}
export function retirePlayer(s: GameSave, p: Player, rng: Rng) {
  const c = careerTotals(p);
  const titles = s.champions.filter((ch) => p.hist.some((h) => h.y === ch.y && s.teams[ch.tid]?.abbr === h.t)).length;
  const mvps = (p.awards ?? []).filter((a) => a.endsWith('MVP') && !a.includes('总决赛')).length;
  const tm = p.hist.length ? p.hist[p.hist.length - 1].t : '-';
  s.retired.push({ id: p.id, name: p.name, pos: p.pos, gp: c.gp, pts: Math.round(c.pts), reb: Math.round(c.reb), ast: Math.round(c.ast), seasons: c.seasons, last: s.y });
  if (s.retired.length > 400) s.retired.splice(0, s.retired.length - 400);
  if (c.seasons >= 6 && hofScore(p) >= 95) {
    const e: HofEntry = { name: p.name, pos: p.pos, y: s.y, pts: Math.round(c.pts), reb: Math.round(c.reb), ast: Math.round(c.ast), seasons: c.seasons, titles, mvps, retiredAt: tm };
    s.hof.push(e); addNewsHof(s, p.name);
  }
  // 为老牌球星退役球衣（仅当其效力过的最后球队是玩家球队）
  if (c.seasons >= 8 && hofScore(p) >= 70 && p.tid === s.user) s.retiredJerseys.push({ tid: s.user, name: p.name, num: p.num, y: s.y });
  void rng;
}
function addNewsHof(s: GameSave, name: string) { s.news.unshift({ y: s.y, day: s.day, text: `${name} 入选名人堂！` }); }
export { ovr, teamName };
