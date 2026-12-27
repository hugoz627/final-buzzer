import { clamp } from './rng';
import { autoLineup, rosterOf, teamName } from './league';
import { ovr } from './player';
import { CAREER_ROLE_LABEL, type BoxScore, type CareerRole, type GameSave, type Player } from './types';

/**
 * 生涯球员的日常：教练信任（决定首发与上场时间）、赛后更新、阵容与分钟安排。
 * 这个文件只依赖 league / player，供 season.ts 在每场比赛、每天结束时调用（避免循环依赖）。
 */
export const careerPlayer = (s: GameSave): Player | null => (s.career && !s.career.retired ? s.players[s.career.pid] ?? null : null);

export function roleOf(rankEff: number): CareerRole { return rankEff < 1 ? 'core' : rankEff < 5 ? 'starter' : rankEff < 8 ? 'rotation' : rankEff < 10 ? 'bench' : 'out'; }
const MINUTES_BY_RANK: number[] = [35, 33, 31, 29, 26, 22, 19, 15, 11, 7, 3, 0, 0, 0, 0];

/** 教练眼里的有效实力 = 实力 + 信任修正；在球队里排第几 */
export function careerRank(s: GameSave, p: Player): number {
  const c = s.career!; const t = s.teams[p.tid];
  const eff = ovr(p) + (c.coachEval - 50) * 0.18;
  return rosterOf(s, t).filter((x) => x.id !== p.id && !(x.inj && x.inj.games > 0) && ovr(x) > eff).length;
}

/** 每天结束后：按信任设定首发和目标分钟（球队其余人由 AI 照常安排）。 */
export function applyCareerRole(s: GameSave): void {
  const p = careerPlayer(s); const c = s.career; if (!p || !c || p.tid < 0) return;
  const t = s.teams[p.tid]; s.user = t.id;
  const rank = careerRank(s, p);
  const injured = !!(p.inj && p.inj.games > 0);
  let line = autoLineup(t, s.players);
  if (!injured) {
    if (rank < 5 && !line.includes(p.id)) {
      const cand = line.map((id) => s.players[id]).sort((a, b) => ovr(a) - ovr(b));
      const same = cand.find((x) => (x.pos === 'PG' || x.pos === 'SG') === (p.pos === 'PG' || p.pos === 'SG') && (x.pos === 'C' || x.pos === 'PF') === (p.pos === 'C' || p.pos === 'PF')) ?? cand[0];
      line = line.map((id) => (id === same.id ? p.id : id));
    } else if (rank >= 5 && line.includes(p.id)) {
      const bench = rosterOf(s, t).filter((x) => !line.includes(x.id) && !(x.inj && x.inj.games > 0)).sort((a, b) => ovr(b) - ovr(a))[0];
      if (bench) line = line.map((id) => (id === p.id ? bench.id : id));
    }
  }
  t.lineup = line;
  const goal = injured ? 0 : clamp(Math.round((MINUTES_BY_RANK[Math.min(rank, MINUTES_BY_RANK.length - 1)] ?? 0) + (c.coachEval - 50) * 0.08), rank < 10 ? 2 : 0, 38);
  c.minutesGoal = goal;
  if (goal > 0) t.minutes[p.id] = goal; else delete t.minutes[p.id];
}

/** 一场比赛打完后：用他的表现更新教练信任。 */
export function careerAfterGame(s: GameSave, box: BoxScore): void {
  const p = careerPlayer(s); const c = s.career; if (!p || !c) return;
  const side: 0 | 1 | null = box.players[0].some((b) => b.id === p.id) ? 0 : box.players[1].some((b) => b.id === p.id) ? 1 : null;
  if (side == null) return;
  const bp = box.players[side].find((b) => b.id === p.id)!; const st = bp.st; const m = st.min;
  const won = (side === 0 ? box.hs > box.as : box.as > box.hs);
  const opp = s.teams[side === 0 ? box.away : box.home];
  let delta = 0; let line = '';
  const injured = !!(p.inj && p.inj.games > 0);
  if (m >= 1) {
    const perf = st.pts + 0.8 * (st.orb + st.drb) + 1.1 * st.ast + 1.6 * (st.stl + st.blk) - 1.3 * st.tov - 0.55 * Math.max(0, st.fga - st.fgm) - 0.4 * st.pf;
    const eff36 = (perf / Math.max(m, 6)) * 36; const expect = 6 + (ovr(p) - 40) * 0.55;
    delta = clamp((eff36 - expect) * 0.07, -2.2, 2.2) * (m >= 8 ? 1 : m / 8) + (won ? 0.25 : -0.15);
    line = `对 ${teamName(opp)} ${won ? '胜' : '负'}：${Math.round(m)} 分钟 ${st.pts} 分 ${st.orb + st.drb} 板 ${st.ast} 助，教练信任 ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`;
  } else if (!injured) { delta = -0.12; line = `对 ${teamName(opp)} ${won ? '胜' : '负'}：未获得出场时间`; }
  // 向"实力应有的位置"缓慢回归：实力明显高于轮换第 7 人则信任会慢慢升
  const t = s.teams[p.tid]; const ps = rosterOf(s, t).map(ovr).sort((a, b) => b - a); const ref = ps[6] ?? 45;
  const target = clamp(45 + (ovr(p) - ref) * 1.6, 12, 92);
  c.coachEval = clamp(c.coachEval + delta + (target - c.coachEval) * 0.012, 0, 100);
  if (line) { c.log.unshift(`${s.y}·第${s.day + 1}天 ${line}`); if (c.log.length > 30) c.log.length = 30; }
  p.morale = clamp(p.morale + (m >= 20 ? 0.3 : m < 5 ? -0.6 : 0), 5, 100);
}

export const trustLabel = (v: number): string => (v >= 80 ? '深受信任' : v >= 62 ? '信任' : v >= 45 ? '一般' : v >= 30 ? '存疑' : '失去信任');
export const roleLabel = (r: CareerRole) => CAREER_ROLE_LABEL[r];

// ---------------- 合同与转会 ----------------
import { Rng } from './rng';
import { MAX_SALARY, MIN_SALARY, ROSTER_MAX, SALARY_CAP } from './constants';
import { askFor } from './market';
import { payroll } from './league';
import { retirePlayer } from './history';
import type { CareerOffer, Team } from './types';

const hash = (str: string): number => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rnd = (s: GameSave, key: string) => (hash(`${s.seed}:${s.y}:${key}`) % 10007) / 10007;

/** 他在某支球队里的位置（按教练信任 50 的中性假设估算） */
function roleOn(s: GameSave, p: Player, t: Team, trust = 50): CareerRole {
  const eff = ovr(p) + (trust - 50) * 0.18;
  return roleOf(rosterOf(s, t).filter((x) => x.id !== p.id && ovr(x) > eff).length);
}
/** 这支球队有多想要他（0..1）：他比球队第 8 人强多少 */
function need(s: GameSave, p: Player, t: Team): number {
  const o = rosterOf(s, t).filter((x) => x.id !== p.id).map(ovr).sort((a, b) => b - a);
  return clamp(((ovr(p) + Math.max(0, p.pot - ovr(p)) * 0.25) - (o[7] ?? 40)) / 12 + 0.25, 0, 1);
}
const yearsFor = (p: Player, r: number) => clamp(p.age <= 23 ? 3 + Math.round(r * 2) : p.age <= 28 ? 2 + Math.round(r * 3) : 1 + Math.round(r * 2), 1, 5);

/** 合同到期：生成各队报价（含现球队）。只在自由市场阶段生成一次并缓存。 */
export function careerOffers(s: GameSave): CareerOffer[] {
  const c = s.career!; if (c.offers) return c.offers;
  const p = s.players[c.pid]; const fair = askFor(p); const out: CareerOffer[] = [];
  for (const t of s.teams) {
    const mine = t.id === p.tid; const n = need(s, p, t); const r = rnd(s, `offer${t.id}`);
    if (mine) {
      if (c.coachEval < 22 && n < 0.3) continue;
      const sal = clamp(Math.round((fair * (0.9 + c.coachEval / 450 + n * 0.1)) / 50) * 50, MIN_SALARY, MAX_SALARY);
      const role = roleOn(s, p, t, c.coachEval);
      out.push({ tid: t.id, salary: sal, years: yearsFor(p, r), role, note: `续约：教练信任 ${Math.round(c.coachEval)}，预计${CAREER_ROLE_LABEL[role]}` });
      continue;
    }
    if (n < 0.2) continue;
    const sal = clamp(Math.round((fair * (0.86 + n * 0.3 + (r - 0.5) * 0.08)) / 50) * 50, MIN_SALARY, MAX_SALARY);
    if (payroll(s, t) - (t.id === p.tid ? (p.contract?.salary ?? 0) : 0) + sal > SALARY_CAP && sal > MIN_SALARY * 1.6) continue;
    const role = roleOn(s, p, t, 48);
    out.push({ tid: t.id, salary: sal, years: yearsFor(p, r), role, note: `预计${CAREER_ROLE_LABEL[role]}` });
  }
  out.sort((a, b) => b.salary * (1 + (['core', 'starter', 'rotation', 'bench', 'out'].indexOf(b.role) < 2 ? 0.1 : 0)) - a.salary * (1 + (['core', 'starter', 'rotation', 'bench', 'out'].indexOf(a.role) < 2 ? 0.1 : 0)));
  const mine = out.find((o) => o.tid === p.tid);
  const top = out.filter((o) => o !== mine).slice(0, 3);
  c.offers = mine ? [mine, ...top] : top;
  if (!c.offers.length) c.offers = [{ tid: p.tid >= 0 ? p.tid : 0, salary: MIN_SALARY, years: 1, role: 'bench', note: '只有最低薪的一年合同' }];
  return c.offers;
}

function moveTo(s: GameSave, p: Player, tid: number) {
  const from = p.tid >= 0 ? s.teams[p.tid] : null; const to = s.teams[tid];
  if (from) { from.roster = from.roster.filter((x) => x !== p.id); from.lineup = from.lineup.filter((x) => x !== p.id); delete from.minutes[p.id]; }
  p.tid = tid; to.roster.push(p.id);
  s.user = tid;
}
const trustFor = (r: CareerRole) => ({ core: 66, starter: 56, rotation: 48, bench: 40, out: 34 }[r]);

/** 接受某个报价：留队续约或加盟别队（别队满员时对方裁掉最弱的非生涯球员）。 */
export function acceptCareerOffer(s: GameSave, idx: number): string {
  const c = s.career!; const p = s.players[c.pid]; const o = c.offers?.[idx]; if (!o) return '报价不存在。';
  const stay = o.tid === p.tid;
  if (!stay) {
    const to = s.teams[o.tid];
    if (to.roster.length >= ROSTER_MAX) { const w = rosterOf(s, to).filter((x) => !x.careerOf).sort((a, b) => ovr(a) - ovr(b))[0]; if (w) { to.roster = to.roster.filter((x) => x !== w.id); to.lineup = to.lineup.filter((x) => x !== w.id); w.tid = -1; w.contract = null; w.ask = askFor(w); } }
    moveTo(s, p, o.tid); c.coachEval = trustFor(o.role);
    s.news.unshift({ y: s.y, day: s.day, text: `${p.name} 与 ${teamName(to)} 签下 ${o.years} 年合同（年薪 ${o.salary}）。` });
  } else { c.coachEval = clamp(c.coachEval + 3, 0, 100); s.news.unshift({ y: s.y, day: s.day, text: `${p.name} 与 ${teamName(s.teams[p.tid])} 续约 ${o.years} 年（年薪 ${o.salary}）。` }); }
  p.contract = { salary: o.salary, years: o.years }; p.morale = clamp(p.morale + 8, 5, 100); c.offers = null;
  c.log.unshift(`${s.y}：${stay ? '续约' : '加盟 ' + teamName(s.teams[o.tid])}，${o.years} 年 ${o.salary}。`);
  applyCareerRole(s);
  return '';
}

/** 进训练营前：到期且没选报价的，默认和现球队续约（没有就接最好的报价）。 */
export function resolveCareerContract(s: GameSave): void {
  const p = careerPlayer(s); const c = s.career; if (!p || !c || !p.contract || p.contract.years > 0) return;
  careerOffers(s);
  const i = c.offers!.findIndex((o) => o.tid === p.tid);
  acceptCareerOffer(s, i >= 0 ? i : 0);
}

const TRADE_PHASES = new Set(['preseason', 'regular', 'freeagency', 'camp']);
export function canRequestTrade(s: GameSave): string {
  const p = careerPlayer(s); const c = s.career; if (!p || !c) return '没有生涯球员。';
  if (!TRADE_PHASES.has(s.phase) || (s.phase === 'regular' && s.day >= s.tradeDeadlineDay)) return '现在不能申请交易（休赛期、季前和交易截止日前可以）。';
  const role = roleOn(s, p, s.teams[p.tid], c.coachEval);
  if (role === 'core' || (role === 'starter' && c.coachEval >= 55 && p.morale >= 50)) return '你是球队的核心/主力，教练和球队不会放人。出场机会不足或信任低时再来申请。';
  return '';
}
/** 申请交易后，有需求的球队给出的方案（最多 3 个）。 */
export function tradeOffers(s: GameSave): CareerOffer[] {
  const p = careerPlayer(s)!; const out: { o: CareerOffer; w: number }[] = [];
  for (const t of s.teams) {
    if (t.id === p.tid) continue; const n = need(s, p, t); if (n < 0.25) continue;
    const role = roleOn(s, p, t, 48);
    out.push({ o: { tid: t.id, salary: p.contract?.salary ?? MIN_SALARY, years: p.contract?.years ?? 1, role, note: `预计${CAREER_ROLE_LABEL[role]}；对方会送出一名替补球员作为交换` }, w: n + rnd(s, `tr${t.id}`) * 0.3 + (['core', 'starter', 'rotation', 'bench', 'out'].indexOf(role) <= 1 ? 0.3 : 0) });
  }
  return out.sort((a, b) => b.w - a.w).slice(0, 3).map((x) => x.o);
}
export function executeCareerTrade(s: GameSave, tid: number): string {
  const p = careerPlayer(s)!; const c = s.career!; const from = s.teams[p.tid]; const to = s.teams[tid];
  const cand = rosterOf(s, to).filter((x) => !x.careerOf).sort((a, b) => Math.abs(ovr(a) - ovr(p)) - Math.abs(ovr(b) - ovr(p)) || a.id.localeCompare(b.id));
  const swap = cand.find((x) => ovr(x) <= ovr(p) + 6 && ovr(x) >= ovr(p) - 10) ?? cand[cand.length - 1];
  const role = roleOn(s, p, to, 48);
  if (swap) { to.roster = to.roster.filter((x) => x !== swap.id); to.lineup = to.lineup.filter((x) => x !== swap.id); delete to.minutes[swap.id]; swap.tid = from.id; from.roster.push(swap.id); }
  moveTo(s, p, tid); c.coachEval = trustFor(role); c.tradeReq = false; p.morale = clamp(p.morale + 6, 5, 100);
  const sw = swap ? `，${teamName(from)} 换来 ${swap.name}` : '';
  s.news.unshift({ y: s.y, day: s.day, text: `交易：${p.name} 转投 ${teamName(to)}${sw}。` });
  c.log.unshift(`${s.y}·第${s.day + 1}天 交易到 ${teamName(to)}${sw}`);
  from.lineup = autoLineup(from, s.players); applyCareerRole(s);
  return '';
}

/** 向教练要出场时间：信任够高多半答应（接下来的信任小幅上升），否则被拒（信任下降）。 */
export function askMinutes(s: GameSave): string {
  const c = s.career!; const p = careerPlayer(s)!;
  if (c.askedDay != null && s.y * 1000 + s.day - c.askedDay < 10) return '刚问过，教练让你先在训练里证明自己（隔 10 天再问）。';
  c.askedDay = s.y * 1000 + s.day;
  const ok = c.coachEval + (rnd(s, `ask${s.day}`) - 0.5) * 24 >= 46 + Math.max(0, careerRank(s, p) - 4) * 2;
  if (ok) { c.coachEval = clamp(c.coachEval + 2.5, 0, 100); applyCareerRole(s); return `教练同意多给你一些机会（目标 ${c.minutesGoal} 分钟）。`; }
  c.coachEval = clamp(c.coachEval - 2, 0, 100); p.morale = clamp(p.morale - 3, 5, 100); applyCareerRole(s);
  return '教练说：先把防守和训练做好，机会会来的。（信任 -2，士气 -3）';
}

export function retireCareer(s: GameSave, rng: Rng): void {
  const p = careerPlayer(s); const c = s.career; if (!p || !c) return;
  const t = p.tid >= 0 ? s.teams[p.tid] : null;
  if (t) { t.roster = t.roster.filter((x) => x !== p.id); t.lineup = t.lineup.filter((x) => x !== p.id); delete t.minutes[p.id]; }
  retirePlayer(s, p, rng); c.retired = true;
  s.news.unshift({ y: s.y, day: s.day, text: `${p.name} 宣布退役，生涯结束。` });
  p.tid = -3; p.contract = null; p.careerOf = true;
}

/** 训练营结束：到了年纪或实力跌穿就退役；否则继续。 */
export function careerCampEnd(s: GameSave, rng: Rng): void {
  const p = careerPlayer(s); const c = s.career; if (!p || !c) return;
  c.seasons = (c.seasons ?? 0) + 1;
  if (p.age >= 37 || (p.age >= 33 && ovr(p) < 40)) retireCareer(s, rng);
}
