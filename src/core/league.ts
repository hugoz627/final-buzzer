import { Rng, clamp } from './rng';
import { SAVE_VERSION, SEASON_LENGTHS, SALARY_CAP, MIN_SALARY, ROSTER_MAX, type Pos } from './constants';
import { TEAM_DEFS, teamColors } from './names';
import { genPlayer, ovr, salaryFor } from './player';
import { makeSchedule } from './schedule';
import { defaultTactics, type GameSave, type GameMode, type Player, type Settings, type Team, type TeamRec, type Pick } from './types';
import { generateProspects } from './draft';

export const defaultSettings = (): Settings => ({
  seasonLength: 'short', difficulty: 'normal', quarterMin: 5, fired: true, injuries: true, fatigue: true,
  assist: { shotAssist: false, autoDefense: false, slowdown: false },
});
export const emptyRec = (): TeamRec => ({ w: 0, l: 0, pf: 0, pa: 0, streak: 0, hw: 0, hl: 0, cw: 0, cl: 0, last10: [] });

export interface NewGameOpts { seed: number; userTeam: number; mode?: GameMode; name?: string; settings?: Partial<Settings> }

const SLOT_BASE = [66, 60, 56, 53, 51, 49, 47, 46, 45, 44, 43, 42, 41, 40];
const SLOT_POS: Pos[] = ['PG', 'C', 'SF', 'PF', 'SG', 'PG', 'SF', 'C', 'SG', 'PF', 'SF', 'PG', 'C', 'SG'];

export function createLeague(o: NewGameOpts): GameSave {
  const rng = new Rng(o.seed);
  const used = new Set<string>();
  const players: Record<string, Player> = {};
  let nextId = 1;
  const teams: Team[] = TEAM_DEFS.map((d, i) => ({
    id: i, city: d.city, nick: d.nick, abbr: d.abbr, colors: teamColors(i), conf: d.conf, div: d.div,
    roster: [], lineup: [], minutes: {}, tactics: defaultTactics(),
    fin: { cash: 20_000, ticket: 50, arena: 1, coach: 1, scout: 1, fans: 50, lastRev: 0, lastExp: 0, lastProfit: 0, rev: 0, exp: 0 },
    owner: { goal: 'playoffs', trust: 60 }, rec: emptyRec(), strategy: 'middle', coachRating: Math.round(rng.normal(55, 8)), logo: i % 6,
  }));
  for (const t of teams) {
    const bonus = rng.normal(0, 2.6);
    SLOT_BASE.forEach((base, s) => {
      const star = s === 0 ? rng.normal(4, 6) : s === 1 ? rng.normal(1, 4) : rng.normal(0, 2.5);
      const id = `p${nextId++}`;
      const age = clamp(Math.round(rng.normal(s < 2 ? 27 : 25.5, 3.6)), 19, 36);
      const p = genPlayer(rng, id, used, { pos: SLOT_POS[s], ovr: Math.round(clamp(base + bonus + star, 32, 90)), age });
      p.tid = t.id;
      p.contract = { salary: salaryFor(ovr(p), age), years: rng.int(1, 4) };
      p.num = pickNumber(rng, t, players);
      players[id] = p; t.roster.push(id);
    });
    t.lineup = autoLineup(t, players);
  }
  // 自由球员池
  for (let i = 0; i < 40; i++) {
    const id = `p${nextId++}`;
    const p = genPlayer(rng, id, used, { ovr: Math.round(clamp(rng.normal(44, 4), 32, 58)), age: clamp(Math.round(rng.normal(28, 4)), 20, 36) });
    p.tid = -1; p.ask = salaryFor(ovr(p), p.age);
    players[id] = p;
  }
  const y = 2027;
  const settings = { ...defaultSettings(), ...(o.settings ?? {}) } as Settings;
  const picks: Pick[] = [];
  for (let yy = y; yy < y + 4; yy++) for (const t of teams) for (const rd of [1, 2] as const) picks.push({ id: `k${yy}-${rd}-${t.id}`, y: yy, round: rd, orig: t.id, owner: t.id });
  const games = SEASON_LENGTHS[settings.seasonLength];
  teams[o.userTeam].user = true;
  const save: GameSave = {
    version: SAVE_VERSION, mode: o.mode ?? 'normal', name: o.name ?? '新存档', seed: o.seed, rng: rng.state(),
    y, phase: 'preseason', day: 0, tradeDeadlineDay: Math.floor(games * 0.65), settings, user: o.userTeam,
    teams, players, sched: makeSchedule(teams, games), playoffs: null, draft: null, picks,
    summaries: [], hof: [], retired: [], records: [], retiredJerseys: [], champions: [], news: [], events: [], box: null, nextId, flags: {}, played: 0,
  };
  for (const t of teams) { t.strategy = strategyOf(save, t); }
  generateProspects(save, rng, y);
  save.rng = rng.state();
  return save;
}

function pickNumber(rng: Rng, t: Team, players: Record<string, Player>): number {
  const taken = new Set(t.roster.map((id) => players[id].num));
  for (let i = 0; i < 30; i++) { const n = rng.int(0, 55); if (!taken.has(n)) return n; }
  return rng.int(56, 99);
}

export const rosterOf = (s: GameSave, t: Team | number): Player[] => (typeof t === 'number' ? s.teams[t] : t).roster.map((id) => s.players[id]);
export const payroll = (s: GameSave, t: Team | number): number => rosterOf(s, t).reduce((a, p) => a + (p.contract?.salary ?? 0), 0);
export const teamName = (t: Team) => `${t.city}${t.nick}`;

/** 按位置均衡取最强五人作为首发 */
export function autoLineup(t: Team, players: Record<string, Player>): string[] {
  const ps = t.roster.map((id) => players[id]).filter((p) => !p.inj || p.inj.games <= 0).sort((a, b) => ovr(b) - ovr(a));
  const chosen: Player[] = [];
  const cnt = { G: 0, F: 0, B: 0 };
  const grp = (p: Player) => (p.pos === 'PG' || p.pos === 'SG' ? 'G' : p.pos === 'C' || p.pos === 'PF' ? 'B' : 'F') as 'G' | 'F' | 'B';
  const lim = { G: 3, F: 3, B: 2 };
  for (const p of ps) { if (chosen.length >= 5) break; const g = grp(p); if (cnt[g] < lim[g]) { chosen.push(p); cnt[g]++; } }
  for (const p of ps) { if (chosen.length >= 5) break; if (!chosen.includes(p)) chosen.push(p); }
  // 至少 1 名控卫型、1 名大个
  return chosen.map((p) => p.id);
}

export function teamOvr(s: GameSave, t: Team): number {
  const ps = rosterOf(s, t).filter((p) => !p.inj || p.inj.games <= 0).map(ovr).sort((a, b) => b - a);
  const w = [0.23, 0.18, 0.14, 0.12, 0.10, 0.08, 0.06, 0.05, 0.03, 0.01];
  return ps.slice(0, 10).reduce((a, v, i) => a + v * w[i], 0);
}

export function strategyOf(s: GameSave, t: Team): Team['strategy'] {
  const ps = rosterOf(s, t);
  const top = teamOvr(s, t);
  const avgAge = ps.slice(0, 8).reduce((a, p) => a + p.age, 0) / Math.max(1, Math.min(8, ps.length));
  const all = s.teams.map((x) => teamOvr(s, x)).sort((a, b) => b - a);
  const rank = all.findIndex((v) => v <= top);
  if (rank < 8) return 'contend';
  if (rank > 19 || (rank > 14 && avgAge < 25)) return 'rebuild';
  return 'middle';
}

export const FREE_ROSTER_SLOTS = (t: Team) => ROSTER_MAX - t.roster.length;
export const MIN_CONTRACT = MIN_SALARY;
export const CAP = SALARY_CAP;

/** 开局配置：选择玩家球队、赛季长度等（可在预览联盟后调用）。 */
export function configureNewGame(s: GameSave, o: { user: number; settings?: Partial<Settings>; name?: string }): void {
  s.teams.forEach((t) => { t.user = false; });
  s.user = o.user; s.teams[o.user].user = true;
  s.settings = { ...s.settings, ...(o.settings ?? {}), assist: { ...s.settings.assist, ...(o.settings?.assist ?? {}) } };
  if (o.name) s.name = o.name;
  const games = SEASON_LENGTHS[s.settings.seasonLength];
  s.sched = makeSchedule(s.teams, games);
  s.tradeDeadlineDay = Math.floor(games * 0.65);
  const order = s.teams.map((t) => ({ id: t.id, v: teamOvr(s, t) })).sort((a, b) => b.v - a.v);
  const rank = order.findIndex((x) => x.id === o.user);
  s.teams[o.user].owner.goal = rank < 5 ? 'title' : rank < 18 ? 'playoffs' : 'develop';
}
