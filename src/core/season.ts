import { Rng, clamp } from './rng';
import { SEASON_LENGTHS, ROSTER_MAX, ROSTER_MIN } from './constants';
import { autoLineup, emptyRec, payroll, rosterOf, strategyOf, teamName } from './league';
import { simGame } from './sim';
import { ovr } from './player';
import { makeSchedule } from './schedule';
import { generateProspects, startDraft, simDraft, finishDraft } from './draft';
import { applyFinanceGame, closeFinanceYear } from './finance';
import { maybeEvents } from './events';
import { computeAwards, updateRecords } from './history';
import { runAiOffseason, aiDailyMoves, askFor, autoFillUser } from './market';
import { progressAll } from './progression';
import { applyCareerRole, careerAfterGame, careerCampEnd, resolveCareerContract } from './career-day';
import type { BoxScore, GameSave, Player, PlayoffState, SchedGame, SeriesRec, StatLine, Team } from './types';
import { emptyStat } from './types';

export const rngOf = (s: GameSave) => new Rng(s.rng);
export const saveRng = (s: GameSave, r: Rng) => { s.rng = r.state(); };

export function addNews(s: GameSave, text: string) { s.news.unshift({ y: s.y, day: s.day, text }); if (s.news.length > 60) s.news.length = 60; }

export const gamesPerSeason = (s: GameSave) => SEASON_LENGTHS[s.settings.seasonLength];

// ---------- 排名 ----------
export function standings(s: GameSave, conf?: 0 | 1): Team[] {
  const ts = s.teams.filter((t) => conf == null || t.conf === conf);
  return ts.sort((a, b) => {
    const pa = a.rec.w + a.rec.l ? a.rec.w / (a.rec.w + a.rec.l) : 0, pb = b.rec.w + b.rec.l ? b.rec.w / (b.rec.w + b.rec.l) : 0;
    return pb - pa || (b.rec.pf - b.rec.pa) - (a.rec.pf - a.rec.pa) || a.id - b.id;
  });
}

// ---------- 统计记录 ----------
function addStat(into: StatLine, st: StatLine) {
  for (const k of Object.keys(into) as (keyof StatLine)[]) into[k] += st[k];
}

export function recordGame(s: GameSave, sg: SchedGame | null, box: BoxScore, rng: Rng) {
  const po = !!box.playoff;
  const H = s.teams[box.home], A = s.teams[box.away];
  if (sg) { sg.hs = box.hs; sg.as = box.as; sg.ot = box.ot; }
  if (!po) {
    for (const [t, own, opp, home] of [[H, box.hs, box.as, true], [A, box.as, box.hs, false]] as const) {
      const r = t.rec; r.pf += own; r.pa += opp;
      const win = own > opp;
      if (win) { r.w++; r.streak = r.streak > 0 ? r.streak + 1 : 1; } else { r.l++; r.streak = r.streak < 0 ? r.streak - 1 : -1; }
      if (home) { if (win) r.hw++; else r.hl++; }
      const opponent = home ? A : H; if (opponent.conf === t.conf) { if (win) r.cw++; else r.cl++; }
      r.last10.push(win ? 1 : 0); if (r.last10.length > 10) r.last10.shift();
    }
  }
  for (const side of [0, 1] as const) {
    const t = side === 0 ? H : A;
    for (const bp of box.players[side]) {
      const p = s.players[bp.id]; if (!p) continue;
      addStat(po ? p.stp : p.st, bp.st);
      // 伤病
      if (s.settings.injuries && !s.flags.noInjury && bp.st.min > 0) {
        const prob = 0.0105 * (bp.st.min / 30) * (p.age > 31 ? 1.25 : 1) * (p.careerOf && s.career?.intensity === 'heavy' ? 1.35 : p.careerOf && s.career?.intensity === 'light' ? 0.8 : 1);
        if (rng.chance(prob)) {
          const dur = Math.max(1, Math.round(rng.weighted([2, 4, 8, 15, 30, 60], (d) => 1 / d) * rng.float(0.7, 1.4)));
          const names = dur < 4 ? '轻微扭伤' : dur < 10 ? '肌肉拉伤' : dur < 25 ? '韧带损伤' : '严重伤病';
          p.inj = { games: dur, name: names };
          if (t.user || dur >= 15) addNews(s, `${p.name}（${teamName(t)}）${names}，预计缺阵 ${dur} 场`);
        }
      }
      // 士气：随输赢与出场微调
      const won = (side === 0 ? box.hs > box.as : box.as > box.hs);
      p.morale = clamp(p.morale + (won ? 0.6 : -0.6) + (bp.st.min >= 18 ? 0.2 : bp.st.min < 6 ? -0.5 : 0), 5, 100);
    }
  }
  if (!po) { applyFinanceGame(s, H, A, rng); s.played++; } else applyFinanceGame(s, H, A, rng, true);
  updateRecords(s, box);
  if (s.career) careerAfterGame(s, box);
  s.box = box.home === s.user || box.away === s.user ? box : s.box;
}

// ---------- 日程推进 ----------
export function gamesOnDay(s: GameSave, day: number): SchedGame[] { return s.sched.filter((g) => g.day === day); }
export const userGameToday = (s: GameSave): SchedGame | null => {
  if (s.phase !== 'regular') return null;
  const g = s.sched.find((x) => x.day === s.day + 1 && (x.h === s.user || x.a === s.user) && x.hs == null);
  return g ?? null;
};

export function seasonDone(s: GameSave): boolean { return s.day >= gamesPerSeason(s); }

/** 日末维护：伤病恢复、AI 阵容、事件。 */
export function endOfDay(s: GameSave, rng: Rng) {
  s.day++;
  for (const p of Object.values(s.players)) if (p.tid >= 0 && p.inj) { p.inj.games--; if (p.inj.games <= 0) p.inj = null; }
  for (const t of s.teams) {
    if (!t.user) t.lineup = autoLineup(t, s.players);
    else {
      // 玩家球队：只替换受伤首发
      const hurt = t.lineup.filter((id) => s.players[id]?.inj && s.players[id].tid === t.id);
      if (hurt.length || t.lineup.some((id) => s.players[id]?.tid !== t.id)) {
        const keep = t.lineup.filter((id) => s.players[id]?.tid === t.id && !s.players[id].inj);
        const rest = autoLineup(t, s.players).filter((id) => !keep.includes(id));
        t.lineup = [...keep, ...rest].slice(0, 5);
      }
    }
  }
  if (s.career) applyCareerRole(s);
  if (s.day % 5 === 0) aiDailyMoves(s, rng);
  if (s.day % 7 === 0) for (const t of s.teams) t.strategy = strategyOf(s, t);
  maybeEvents(s, rng);
}

export interface DayResult { userGame: SchedGame | null; boxes: BoxScore[] }

/** 模拟下一天。live=true 时，若玩家球队有比赛，则不打该场并返回，由界面打完后调用 finishDay。 */
export function advanceDay(s: GameSave, live = false): DayResult {
  const rng = rngOf(s);
  const out: DayResult = { userGame: null, boxes: [] };
  if (s.phase === 'preseason') { s.phase = 'regular'; }
  if (s.phase === 'regular') {
    const day = s.day + 1;
    for (const g of gamesOnDay(s, day)) {
      if (g.hs != null) continue;
      if (live && (g.h === s.user || g.a === s.user)) { out.userGame = g; continue; }
      const box = simGame(s, { home: g.h, away: g.a, rng, y: s.y, day, noInjury: !!s.flags.noInjury });
      recordGame(s, g, box, rng); out.boxes.push(box);
    }
    if (!out.userGame) { endOfDay(s, rng); checkRegularEnd(s, rng); }
  } else if (s.phase === 'playin' || s.phase === 'playoffs') {
    const r = playoffDay(s, rng, live);
    out.userGame = r.pending; out.boxes = r.boxes;
  }
  saveRng(s, rng);
  return out;
}

/** 玩家亲自打完比赛后调用：写回结果并完成当天。 */
export function finishDay(s: GameSave, box: BoxScore) {
  const rng = rngOf(s);
  if (s.phase === 'regular') {
    const sg = s.sched.find((x) => x.day === s.day + 1 && x.h === box.home && x.a === box.away) ?? null;
    recordGame(s, sg, box, rng);
    // 同日其余尚未打的比赛（理论上已打完）
    endOfDay(s, rng); checkRegularEnd(s, rng);
  } else if (s.phase === 'playin' || s.phase === 'playoffs') {
    box.playoff = true;
    finishPlayoffLive(s, rng, box);
  }
  saveRng(s, rng);
}

function checkRegularEnd(s: GameSave, rng: Rng) {
  if (s.phase === 'regular' && seasonDone(s)) startPostseason(s, rng);
}

// ---------- 季后赛 ----------
function mkSeries(id: string, round: number, hi: number, lo: number, conf: 0 | 1 | 2, need: number): SeriesRec {
  return { id, round, hi, lo, hiW: 0, loW: 0, games: [], conf, need };
}

export function startPostseason(s: GameSave, _rng: Rng) {
  const seeds: [number[], number[]] = [[], []];
  const series: SeriesRec[] = [];
  for (const conf of [0, 1] as const) {
    const st = standings(s, conf).map((t) => t.id);
    seeds[conf] = st.slice(0, 10);
    series.push(mkSeries(`P${conf}-78`, 0, st[6], st[7], conf, 1), mkSeries(`P${conf}-910`, 0, st[8], st[9], conf, 1));
  }
  s.playoffs = { round: 0, series, seeds };
  s.phase = 'playin';
  addNews(s, '常规赛结束，附加赛开打。');
}

const HOME_PATTERN = [1, 1, 0, 0, 1, 0, 1]; // 1 = 高排位主场
const seriesHome = (sr: SeriesRec, n: number) => (sr.need === 1 ? sr.hi : HOME_PATTERN[n] ? sr.hi : sr.lo);

function activeSeries(s: GameSave): SeriesRec[] { return (s.playoffs?.series ?? []).filter((x) => x.round === s.playoffs!.round && x.winner == null); }

function playSeriesGame(s: GameSave, sr: SeriesRec, rng: Rng, box?: BoxScore): BoxScore {
  const n = sr.games.length;
  const home = seriesHome(sr, n), away = home === sr.hi ? sr.lo : sr.hi;
  const b = box ?? simGame(s, { home, away, rng, y: s.y, day: s.day + 1, playoff: true, noInjury: !!s.flags.noInjury });
  b.playoff = true;
  recordGame(s, null, b, rng);
  sr.games.push({ h: home, a: away, hs: b.hs, as: b.as });
  const winner = b.hs > b.as ? home : away;
  if (winner === sr.hi) sr.hiW++; else sr.loW++;
  if (sr.hiW >= sr.need) sr.winner = sr.hi; else if (sr.loW >= sr.need) sr.winner = sr.lo;
  return b;
}

export function userSeriesToday(s: GameSave): { sr: SeriesRec; home: number; away: number } | null {
  if (!s.playoffs) return null;
  for (const sr of activeSeries(s)) {
    if (sr.hi === s.user || sr.lo === s.user) { const home = seriesHome(sr, sr.games.length); return { sr, home, away: home === sr.hi ? sr.lo : sr.hi }; }
  }
  return null;
}

function playoffDay(s: GameSave, rng: Rng, live: boolean): { pending: SchedGame | null; boxes: BoxScore[] } {
  const boxes: BoxScore[] = [];
  let pending: SchedGame | null = null;
  const act = activeSeries(s);
  for (const sr of act) {
    const mine = sr.hi === s.user || sr.lo === s.user;
    if (live && mine) { const u = userSeriesToday(s)!; pending = { day: s.day + 1, h: u.home, a: u.away, po: sr.id }; continue; }
    boxes.push(playSeriesGame(s, sr, rng));
  }
  if (!pending) { postPlayoffDay(s, rng); }
  return { pending, boxes };
}
function finishPlayoffLive(s: GameSave, rng: Rng, box: BoxScore) {
  const u = userSeriesToday(s); if (!u) return;
  playSeriesGame(s, u.sr, rng, box);
  postPlayoffDay(s, rng);
}

function postPlayoffDay(s: GameSave, rng: Rng) {
  const po = s.playoffs as PlayoffState;
  s.day++;
  for (const p of Object.values(s.players)) if (p.tid >= 0 && p.inj) { p.inj.games--; if (p.inj.games <= 0) p.inj = null; }
  for (const t of s.teams) if (!t.user) t.lineup = autoLineup(t, s.players);
  if (activeSeries(s).length > 0) return;
  // 本轮结束，推进
  const w = (id: string) => po.series.find((x) => x.id === id)?.winner as number;
  const l = (id: string) => { const sr = po.series.find((x) => x.id === id)!; return sr.winner === sr.hi ? sr.lo : sr.hi; };
  if (po.round === 0) {
    const stageB = po.series.filter((x) => x.id.endsWith('-8'));
    if (stageB.length === 0) {
      for (const conf of [0, 1] as const) po.series.push(mkSeries(`P${conf}-8`, 0, l(`P${conf}-78`), w(`P${conf}-910`), conf, 1));
      return;
    }
    // 季后赛第 1 轮
    s.phase = 'playoffs'; po.round = 1;
    for (const conf of [0, 1] as const) {
      const seeds = po.seeds![conf]; const sd = (n: number) => seeds[n - 1];
      const seven = w(`P${conf}-78`), eight = w(`P${conf}-8`);
      const cn = (a: number, b: number, i: number) => mkSeries(`R1-${conf}-${i}`, 1, a, b, conf, 4);
      po.series.push(cn(sd(1), eight, 1), cn(sd(4), sd(5), 4), cn(sd(3), sd(6), 3), cn(sd(2), seven, 2));
    }
    addNews(s, '季后赛开始！');
    return;
  }
  if (po.round === 1) {
    po.round = 2;
    for (const conf of [0, 1] as const) {
      po.series.push(mkSeries(`R2-${conf}-1`, 2, w(`R1-${conf}-1`), w(`R1-${conf}-4`), conf, 4), mkSeries(`R2-${conf}-2`, 2, w(`R1-${conf}-2`), w(`R1-${conf}-3`), conf, 4));
    }
    fixSeeds(s);
    return;
  }
  if (po.round === 2) {
    po.round = 3;
    for (const conf of [0, 1] as const) po.series.push(mkSeries(`R3-${conf}`, 3, w(`R2-${conf}-1`), w(`R2-${conf}-2`), conf, 4));
    fixSeeds(s);
    return;
  }
  if (po.round === 3) {
    po.round = 4;
    const a = w('R3-0'), b = w('R3-1');
    const [hi, lo] = standings(s).findIndex((t) => t.id === a) < standings(s).findIndex((t) => t.id === b) ? [a, b] : [b, a];
    po.series.push(mkSeries('FIN', 4, hi, lo, 2, 4));
    addNews(s, `总决赛：${teamName(s.teams[hi])} vs ${teamName(s.teams[lo])}`);
    return;
  }
  if (po.round === 4) {
    po.champion = w('FIN');
    endSeason(s, rng);
  }
}
/** 高排位（常规赛战绩更好者）拥有主场优势 */
function fixSeeds(s: GameSave) {
  const order = new Map(standings(s).map((t, i) => [t.id, i]));
  for (const sr of s.playoffs!.series) if (sr.round === s.playoffs!.round && sr.winner == null && sr.games.length === 0 && (order.get(sr.hi) ?? 0) > (order.get(sr.lo) ?? 0)) { const x = sr.hi; sr.hi = sr.lo; sr.lo = x; }
}

// ---------- 赛季结束与休赛期 ----------
function endSeason(s: GameSave, rng: Rng) {
  const po = s.playoffs as PlayoffState;
  s.champions.push({ y: s.y, tid: po.champion as number });
  addNews(s, `${teamName(s.teams[po.champion as number])} 夺得 ${s.y} 赛季总冠军！`);
  computeAwards(s);
  closeFinanceYear(s);
  for (const p of Object.values(s.players)) {
    if (p.tid >= 0 && (p.st.gp > 0 || p.stp.gp > 0)) {
      p.hist.push({ y: s.y, t: s.teams[p.tid].abbr, gp: p.st.gp, min: p.st.gp ? p.st.min / p.st.gp : 0, pts: p.st.gp ? p.st.pts / p.st.gp : 0, reb: p.st.gp ? (p.st.orb + p.st.drb) / p.st.gp : 0, ast: p.st.gp ? p.st.ast / p.st.gp : 0, fg: p.st.fga ? p.st.fgm / p.st.fga : 0, tp: p.st.tpa ? p.st.tpm / p.st.tpa : 0, ovr: ovr(p) });
      if (p.hist.length > 25) p.hist.shift();
    }
  }
  s.phase = 'draft'; s.day = 0;
  startDraft(s, rng);
  s.user; // 玩家需要自己选秀
}

/** 开始自由市场前的选秀结算 */
export function finishDraftPhase(s: GameSave) {
  const rng = rngOf(s);
  simDraft(s, rng, false);
  finishDraft(s);
  s.draft = null;
  // 选秀后：自由球员池里未选中者保留；进入自由市场
  s.phase = 'freeagency'; s.day = 0;
  runAiOffseason(s, rng, 'start');
  for (const t of s.teams) t.fin.cash = t.fin.cash;
  saveRng(s, rng);
}

/** 自由市场 → 训练营：成长、退役，然后开新赛季。 */
export function rosterIssues(s: GameSave): string[] {
  const t = s.teams[s.user]; const out: string[] = [];
  if (t.roster.length > ROSTER_MAX) out.push(`阵容 ${t.roster.length} 人，需要裁到 ${ROSTER_MAX} 人以内。`);
  if (t.roster.length < ROSTER_MIN) out.push(`阵容 ${t.roster.length} 人，至少需要 ${ROSTER_MIN} 人。`);
  return out;
}

export function startCamp(s: GameSave) {
  const rng = rngOf(s);
  if (s.career) resolveCareerContract(s);
  // 玩家球队合同到期且未续约的球员离队
  for (const p of rosterOf(s, s.user)) if (p.contract && p.contract.years <= 0) { const t = s.teams[s.user]; t.roster = t.roster.filter((x) => x !== p.id); t.lineup = t.lineup.filter((x) => x !== p.id); p.tid = -1; p.contract = null; p.ask = askFor(p); }
  s.phase = 'camp';
  progressAll(s, rng);
  if (s.career) careerCampEnd(s, rng);
  runAiOffseason(s, rng, 'end');
  if (s.teams[s.user].roster.length < ROSTER_MIN || s.teams[s.user].roster.length > ROSTER_MAX) autoFillUser(s);
  saveRng(s, rng);
}

export function startNextSeason(s: GameSave) {
  const rng = rngOf(s);
  s.y++; s.phase = 'preseason'; s.day = 0; s.played = 0; s.playoffs = null; s.draft = null;
  for (const t of s.teams) { t.rec = emptyRec(); }
  for (const p of Object.values(s.players)) { p.st = emptyStat(); p.stp = emptyStat(); }
  // 新增 4 年后的选秀权
  const ny = s.y + 3;
  for (const t of s.teams) for (const rd of [1, 2] as const) s.picks.push({ id: `k${ny}-${rd}-${t.id}`, y: ny, round: rd, orig: t.id, owner: t.id });
  s.picks = s.picks.filter((k) => k.y >= s.y);
  const g = gamesPerSeason(s);
  s.sched = makeSchedule(s.teams, g);
  s.tradeDeadlineDay = Math.floor(g * 0.65);
  generateProspects(s, rng, s.y);
  for (const t of s.teams) { t.strategy = strategyOf(s, t); t.lineup = t.user ? t.lineup.filter((id) => s.players[id]?.tid === t.id) : autoLineup(t, s.players); if (t.lineup.length < 5) t.lineup = autoLineup(t, s.players); }
  s.events = [];
  if (s.career) applyCareerRole(s);
  saveRng(s, rng);
}

export function tradeDeadlinePassed(s: GameSave): boolean { return s.phase !== 'regular' && s.phase !== 'preseason' ? true : s.day >= s.tradeDeadlineDay; }

export const userTeam = (s: GameSave): Team => s.teams[s.user];
export const userRoster = (s: GameSave): Player[] => rosterOf(s, s.user);
export { payroll };
