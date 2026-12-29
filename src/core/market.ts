import { Rng, clamp } from './rng';
import { MAX_SALARY, MIN_SALARY, ROSTER_MAX, ROSTER_MIN, SALARY_CAP, TAX_LINE } from './constants';
import { genPlayer, ovr, salaryFor } from './player';
import { autoLineup, payroll, rosterOf, strategyOf, teamName } from './league';
import { winPct } from './finance';
import type { GameSave, Pick, Player, Team } from './types';

export const marketSalary = (p: Player) => salaryFor(ovr(p) + Math.max(0, p.pot - ovr(p)) * (p.age <= 23 ? 0.25 : 0), p.age);
export const askFor = (p: Player) => clamp(Math.round(marketSalary(p) / 50) * 50, MIN_SALARY, MAX_SALARY);

/** 球员对 AI 与玩家球队的交易价值（任意单位）。 */
export function playerValue(p: Player, strat: Team['strategy']): number {
  const o = ovr(p);
  let v = Math.pow(Math.max(0, o - 40), 1.9) * 0.12;
  if (p.age <= 25) v += Math.max(0, p.pot - o) * (strat === 'rebuild' ? 1.5 : strat === 'contend' ? 0.35 : 0.8) * ((26 - p.age) / 5);
  if (p.age >= 30) v *= Math.max(0.35, 1 - 0.09 * (p.age - 29)) * (strat === 'rebuild' ? 0.7 : 1);
  if (strat === 'contend') v *= 1 + Math.max(0, o - 55) * 0.006;
  if (strat === 'rebuild' && p.age <= 23) v *= 1.15;
  const yrs = p.contract?.years ?? 1;
  const surplus = ((marketSalary(p) - (p.contract?.salary ?? 0)) / 1000) * Math.min(3, yrs) * 0.5;
  v += surplus;
  if (p.inj && p.inj.games > 20) v *= 0.75;
  return Math.max(0.5, v);
}
export function pickValue(s: GameSave, k: Pick, strat: Team['strategy']): number {
  const t = s.teams[k.orig];
  const g = t.rec.w + t.rec.l;
  const rank = g > 8 ? 29 - Object.values(s.teams).filter((x) => winPct(x) <= winPct(t)).length + 1 : 15;
  const base = k.round === 1 ? 22 + (1 - clamp(rank / 29, 0, 1)) * 42 : 4;
  const future = Math.pow(0.9, Math.max(0, k.y - s.y));
  return base * future * (strat === 'rebuild' ? 1.35 : strat === 'contend' ? 0.8 : 1);
}

export interface Assets { players: string[]; picks: string[] }
export interface TradeEval { ok: boolean; reason?: string; aiIn: number; aiOut: number; need: number }

function salaryOf(s: GameSave, ids: string[]): number { return ids.reduce((a, id) => a + (s.players[id]?.contract?.salary ?? 0), 0); }
export function tradeWindowOpen(s: GameSave): boolean {
  if (s.mode === 'experience') return true;
  if (s.phase === 'regular') return s.day < s.tradeDeadlineDay;
  return s.phase !== 'playin' && s.phase !== 'playoffs';
}

export function evaluateTrade(s: GameSave, aiTid: number, userGive: Assets, aiGive: Assets): TradeEval {
  const ai = s.teams[aiTid], me = s.teams[s.user];
  const bad = (reason: string): TradeEval => ({ ok: false, reason, aiIn: 0, aiOut: 0, need: 0 });
  if (!tradeWindowOpen(s)) return bad('交易截止日已过（季后赛期间不能交易）。');
  if (!userGive.players.length && !userGive.picks.length && !aiGive.players.length && !aiGive.picks.length) return bad('请选择交易内容。');
  for (const id of userGive.players) if (s.players[id]?.tid !== me.id) return bad('包含不属于你球队的球员。');
  for (const id of aiGive.players) if (s.players[id]?.tid !== ai.id) return bad('包含不属于对方球队的球员。');
  for (const id of userGive.picks) if (s.picks.find((k) => k.id === id)?.owner !== me.id) return bad('包含不属于你的签位。');
  for (const id of aiGive.picks) if (s.picks.find((k) => k.id === id)?.owner !== ai.id) return bad('包含不属于对方的签位。');
  const myAfter = me.roster.length - userGive.players.length + aiGive.players.length;
  const aiAfter = ai.roster.length + userGive.players.length - aiGive.players.length;
  if (myAfter > ROSTER_MAX) return bad(`交易后你的阵容将有 ${myAfter} 人，超过 ${ROSTER_MAX} 人上限。`);
  if (aiAfter > ROSTER_MAX) return bad(`对方阵容将超过 ${ROSTER_MAX} 人。`);
  if (aiAfter < 11) return bad('对方阵容人数不足。');
  if (!s.flags.capFree) {
    const chk = (t: Team, out: string[], inn: string[]) => {
      const pay = payroll(s, t) - salaryOf(s, out) + salaryOf(s, inn);
      if (pay > SALARY_CAP && salaryOf(s, inn) > salaryOf(s, out) * 1.25 + 100) return `${teamName(t)} 超出工资帽，收入薪资不得超过送出的 125% + 10 万。`;
      return '';
    };
    const r = chk(me, userGive.players, aiGive.players) || chk(ai, aiGive.players, userGive.players);
    if (r) return bad(r);
  }
  const strat = ai.strategy;
  let aiIn = 0, aiOut = 0;
  for (const id of userGive.players) aiIn += playerValue(s.players[id], strat);
  for (const id of userGive.picks) aiIn += pickValue(s, s.picks.find((k) => k.id === id)!, strat);
  for (const id of aiGive.players) {
    const p = s.players[id]; let v = playerValue(p, strat);
    const best = rosterOf(s, ai).sort((a, b) => ovr(b) - ovr(a))[0];
    if (best === p) v *= 1.35;
    if (p.contract && p.contract.years <= 0) v *= 0.9;
    aiOut += v;
  }
  for (const id of aiGive.picks) aiOut += pickValue(s, s.picks.find((k) => k.id === id)!, strat);
  const need = aiOut * 1.12 + 1.5;
  // 薪资负担：AI 不愿接收让其超税的合同
  const payAfter = payroll(s, ai) - salaryOf(s, aiGive.players) + salaryOf(s, userGive.players);
  if (!s.flags.capFree && payAfter > TAX_LINE && payAfter > payroll(s, ai)) return { ok: false, reason: '对方不想因此支付奢侈税。', aiIn, aiOut, need };
  if (aiIn + 1e-6 < need) return { ok: false, reason: `对方认为价值不对等（他们的评估：收到 ${aiIn.toFixed(0)} / 需要 ${need.toFixed(0)}）。`, aiIn, aiOut, need };
  return { ok: true, aiIn, aiOut, need };
}

export function executeTrade(s: GameSave, aiTid: number, userGive: Assets, aiGive: Assets): TradeEval {
  const ev = evaluateTrade(s, aiTid, userGive, aiGive);
  if (!ev.ok) return ev;
  const ai = s.teams[aiTid], me = s.teams[s.user];
  const move = (id: string, from: Team, to: Team) => {
    from.roster = from.roster.filter((x) => x !== id); from.lineup = from.lineup.filter((x) => x !== id); delete from.minutes[id];
    to.roster.push(id); s.players[id].tid = to.id;
    const p = s.players[id]; if (p.mentor && s.players[p.mentor]?.tid !== to.id) p.mentor = undefined; p.tradeReq = false;
  };
  for (const id of userGive.players) move(id, me, ai);
  for (const id of aiGive.players) move(id, ai, me);
  for (const id of userGive.picks) s.picks.find((k) => k.id === id)!.owner = ai.id;
  for (const id of aiGive.picks) s.picks.find((k) => k.id === id)!.owner = me.id;
  me.lineup = autoLineup(me, s.players); ai.lineup = autoLineup(ai, s.players);
  const names = (ids: string[]) => ids.map((i) => s.players[i].name).join('、') || '签位';
  s.news.unshift({ y: s.y, day: s.day, text: `交易：${teamName(me)} 送出 ${names(userGive.players)}，换来 ${names(aiGive.players)}（${teamName(ai)}）` });
  return ev;
}

/** AI 的还价：从玩家资产里补一个最小的、能让交易成立的东西。 */
export function counterOffer(s: GameSave, aiTid: number, userGive: Assets, aiGive: Assets): Assets | null {
  const me = s.teams[s.user]; const ai = s.teams[aiTid];
  const cand: { type: 'p' | 'k'; id: string; v: number }[] = [];
  for (const id of me.roster) if (!userGive.players.includes(id)) cand.push({ type: 'p', id, v: playerValue(s.players[id], ai.strategy) });
  for (const k of s.picks) if (k.owner === me.id && !userGive.picks.includes(k.id)) cand.push({ type: 'k', id: k.id, v: pickValue(s, k, ai.strategy) });
  cand.sort((a, b) => a.v - b.v);
  for (const c of cand) {
    const g: Assets = { players: [...userGive.players], picks: [...userGive.picks] };
    (c.type === 'p' ? g.players : g.picks).push(c.id);
    if (evaluateTrade(s, aiTid, g, aiGive).ok) return g;
  }
  return null;
}

// ---------- 自由球员 ----------
export function faMood(s: GameSave, tid: number, p: Player): number {
  const t = s.teams[tid]; let m = 1;
  const wp = winPct(t); m -= (wp - 0.5) * 0.18;
  m -= (t.fin.fans - 50) * 0.0016;
  if (p.pers === 'diva') m += 0.04; if (p.pers === 'playful') m -= 0.01;
  const better = rosterOf(s, t).filter((x) => x.pos === p.pos && ovr(x) > ovr(p) + 4).length;
  m += better * 0.025;
  if (p.morale < 40 && p.tid === tid) m += 0.12;
  return clamp(m, 0.82, 1.3);
}
export function requiredSalary(s: GameSave, tid: number, p: Player): number {
  const base = p.ask ?? askFor(p);
  return clamp(Math.round((base * faMood(s, tid, p)) / 50) * 50, MIN_SALARY, MAX_SALARY);
}

export function canSign(s: GameSave, tid: number, salary: number, replacing = 0): string {
  const t = s.teams[tid];
  if (t.roster.length >= ROSTER_MAX) return `阵容已满（${ROSTER_MAX} 人）。`;
  if (s.flags.capFree) return '';
  if (salary <= MIN_SALARY) return '';
  if (payroll(s, t) - replacing + salary > SALARY_CAP) return `工资帽空间不足（帽 ${SALARY_CAP}，当前 ${payroll(s, t)}）。只能签最低薪。`;
  return '';
}

export function signFreeAgent(s: GameSave, tid: number, pid: string, salary: number, years: number): { ok: boolean; reason?: string } {
  const p = s.players[pid]; const t = s.teams[tid];
  if (!p || p.tid !== -1) return { ok: false, reason: '该球员不是自由球员。' };
  if (tid === s.user && s.phase !== 'freeagency' && s.phase !== 'regular' && s.phase !== 'preseason' && s.phase !== 'camp' && s.mode !== 'experience') return { ok: false, reason: '当前阶段不能签约。' };
  const need = requiredSalary(s, tid, p);
  if (salary < need && !s.flags.capFree) return { ok: false, reason: `他的要价是 ${need}，你只出了 ${salary}。` };
  const why = canSign(s, tid, salary); if (why) return { ok: false, reason: why };
  p.tid = tid; p.contract = { salary, years: clamp(years, 1, 5) }; p.ask = undefined; p.morale = 75;
  t.roster.push(pid);
  s.news.unshift({ y: s.y, day: s.day, text: `${teamName(t)} 签下自由球员 ${p.name}（${salary}×${years}年）` });
  return { ok: true };
}

export function releasePlayer(s: GameSave, pid: string): { ok: boolean; reason?: string } {
  const p = s.players[pid]; if (!p || p.tid < 0) return { ok: false, reason: '无法裁掉该球员。' };
  const t = s.teams[p.tid];
  const dead = Math.round(((p.contract?.salary ?? 0) * (p.contract?.years ?? 0) * 0.35));
  if (!s.flags.godFinance) t.fin.cash -= dead;
  t.roster = t.roster.filter((x) => x !== pid); t.lineup = t.lineup.filter((x) => x !== pid); delete t.minutes[pid];
  p.tid = -1; p.contract = null; p.ask = Math.max(MIN_SALARY, Math.round(askFor(p) * 0.9));
  t.lineup = autoLineup(t, s.players);
  s.news.unshift({ y: s.y, day: s.day, text: `${teamName(t)} 裁掉了 ${p.name}${dead ? `（付出补偿 ${dead}）` : ''}` });
  return { ok: true };
}

/** 续约/延期（玩家球队）。 */
export function reSign(s: GameSave, pid: string, salary: number, years: number): { ok: boolean; reason?: string } {
  const p = s.players[pid]; if (!p || p.tid !== s.user) return { ok: false, reason: '不是你的球员。' };
  if (p.morale < 25 && s.mode === 'normal') return { ok: false, reason: `${p.name} 对球队很失望，拒绝谈判。` };
  const need = requiredSalary(s, s.user, { ...p, ask: askFor(p) });
  if (salary < need && !s.flags.capFree) return { ok: false, reason: `他的要价约 ${need}。` };
  p.contract = { salary, years: clamp(years, 1, 5) }; p.morale = clamp(p.morale + 5, 5, 100);
  return { ok: true };
}

// ---------- AI ----------
function worstPlayer(s: GameSave, t: Team): Player | undefined { return rosterOf(s, t).filter((p) => !p.careerOf).sort((a, b) => playerValue(a, 'middle') - playerValue(b, 'middle'))[0]; }

function aiSign(_s: GameSave, t: Team, p: Player, years?: number) {
  const sal = Math.max(MIN_SALARY, p.ask ?? askFor(p));
  p.tid = t.id; p.contract = { salary: sal, years: years ?? (p.age < 28 ? 3 : p.age < 32 ? 2 : 1) }; p.ask = undefined; p.morale = 70;
  t.roster.push(p.id);
}

export function aiDailyMoves(s: GameSave, rng: Rng) {
  for (const t of s.teams) {
    if (t.user) continue;
    while (t.roster.length > ROSTER_MAX) { const w = worstPlayer(s, t)!; t.roster = t.roster.filter((x) => x !== w.id); w.tid = -1; w.contract = null; w.ask = askFor(w); }
    const injured = rosterOf(s, t).filter((p) => p.inj && p.inj.games > 10).length;
    if (t.roster.length < ROSTER_MIN || (injured >= 3 && t.roster.length < ROSTER_MAX)) {
      const pool = Object.values(s.players).filter((p) => p.tid === -1).sort((a, b) => ovr(b) - ovr(a));
      const p = pool.find((x) => (x.ask ?? askFor(x)) <= MIN_SALARY * 1.8 || payroll(s, t) + (x.ask ?? askFor(x)) <= SALARY_CAP);
      const q = p ?? (t.roster.length < ROSTER_MIN ? spawnFreeAgent(s, rng) : null);
      if (q) { q.ask = Math.min(q.ask ?? askFor(q), MIN_SALARY * 2); aiSign(s, t, q, 1); }
    }
  }
}

/** 休赛期的 AI 逻辑：合同到期处理与阵容补充 */
export function runAiOffseason(s: GameSave, rng: Rng, stage: 'start' | 'end') {
  if (stage === 'start') {
    for (const p of Object.values(s.players)) {
      if (p.tid < 0 || !p.contract) continue;
      if (p.draftInfo && p.draftInfo.y === s.y) continue;   // 刚选上的新秀合同从新赛季才开始算
      p.contract.years -= 1;
    }
    for (const t of s.teams) {
      t.strategy = strategyOf(s, t);
      if (t.user) continue;
      const ps = rosterOf(s, t).sort((a, b) => ovr(b) - ovr(a));
      for (const p of ps) {
        if (!p.contract || p.contract.years > 0 || p.careerOf) continue;
        const rank = ps.indexOf(p);
        const chance = clamp(0.25 + (rank < 3 ? 0.5 : rank < 8 ? 0.28 : 0) - (p.age > 33 ? 0.25 : 0) + (t.strategy === 'rebuild' && p.age > 29 ? -0.25 : 0), 0.05, 0.95);
        const ask = askFor(p);
        if (rng.chance(chance) && payroll(s, t) - p.contract.salary + ask <= TAX_LINE - 6000) {
          p.contract = { salary: ask, years: p.age < 28 ? rng.int(2, 4) : rng.int(1, 2) };
        } else {
          t.roster = t.roster.filter((x) => x !== p.id); t.lineup = t.lineup.filter((x) => x !== p.id);
          p.tid = -1; p.contract = null; p.ask = ask;
        }
      }
    }
  } else {
    for (const t of s.teams) {
      if (t.user) continue;
      fillTeam(s, t, rng);
    }
  }
}

/** 自由球员池见底时临时造一名最低薪球员，保证任何球队都能补到最低人数。 */
export function spawnFreeAgent(s: GameSave, rng: Rng): Player {
  const used = new Set(Object.values(s.players).map((q) => q.name));
  const id = `p${s.nextId++}`;
  const q = genPlayer(rng, id, used, { ovr: Math.round(rng.normal(38, 3)), age: rng.int(21, 30) });
  q.tid = -1; q.ask = MIN_SALARY; s.players[id] = q; return q;
}

function fillTeam(s: GameSave, t: Team, rng: Rng) {
  for (let guard = 0; guard < 8 && t.roster.length < ROSTER_MIN; guard++) {
    const pool = Object.values(s.players).filter((p) => p.tid === -1).sort((a, b) => ovr(b) - ovr(a));
    const afford = pool.find((p) => payroll(s, t) + (p.ask ?? askFor(p)) <= SALARY_CAP) ?? pool[0] ?? spawnFreeAgent(s, rng);
    if (payroll(s, t) + (afford.ask ?? askFor(afford)) > SALARY_CAP) afford.ask = MIN_SALARY;
    aiSign(s, t, afford);
  }
  while (t.roster.length > ROSTER_MAX) { const w = worstPlayer(s, t)!; t.roster = t.roster.filter((x) => x !== w.id); w.tid = -1; w.contract = null; w.ask = askFor(w); }
  ensureBalance(s, t);
  void rng;
}

/** 自由市场的一天：AI 球队依次挑人；报价逐日下降。 */
export function faDay(s: GameSave, rng: Rng) {
  const order = rng.shuffle(s.teams.filter((t) => !t.user));
  for (const t of order) {
    if (t.roster.length >= ROSTER_MAX || !rng.chance(0.55)) continue;
    const roster = rosterOf(s, t);
    const floor = roster.length >= 13 ? Math.min(...roster.map(ovr)) + 2 : 0;
    const pool = Object.values(s.players).filter((p) => p.tid === -1 && ovr(p) >= floor);
    const choice = pool.filter((p) => payroll(s, t) + (p.ask ?? askFor(p)) <= SALARY_CAP || (p.ask ?? askFor(p)) <= MIN_SALARY * 1.5)
      .sort((a, b) => ovr(b) * 1.0 - (b.ask ?? 0) * 0.0004 - (ovr(a) - (a.ask ?? 0) * 0.0004))[0];
    if (choice) { aiSign(s, t, choice); if (ovr(choice) >= 62) s.news.unshift({ y: s.y, day: s.day, text: `${choice.name} 与 ${teamName(t)} 达成签约` }); }
  }
  for (const p of Object.values(s.players)) if (p.tid === -1 && p.ask) p.ask = Math.max(MIN_SALARY, Math.round((p.ask * 0.985) / 50) * 50);
  s.day++;
}

/** 玩家阵容超员/不足时自动处理（体验模式/自动存档恢复用）。 */
export function autoFillUser(s: GameSave) {
  const t = s.teams[s.user];
  const rng = new Rng(s.rng);
  while (t.roster.length > ROSTER_MAX) releasePlayer(s, worstPlayer(s, t)!.id);
  for (let i = 0; i < 15 && t.roster.length < ROSTER_MIN; i++) {
    const p = Object.values(s.players).filter((x) => x.tid === -1).sort((a, b) => ovr(b) - ovr(a))[0] ?? spawnFreeAgent(s, rng);
    p.ask = MIN_SALARY; aiSign(s, t, p, 1);
  }
  ensureBalance(s, t);
  void rng;
}

/** 保证阵容可组阵：至少 2 名后卫型（PG/SG）和 2 名大个子（PF/C）。 */
export function ensureBalance(s: GameSave, t: Team) {
  const need: [string[], string][] = [[['PG', 'SG'], '后卫'], [['PF', 'C'], '内线']];
  for (const [poss] of need) {
    for (let guard = 0; guard < 3; guard++) {
      const have = rosterOf(s, t).filter((p) => poss.includes(p.pos)).length;
      if (have >= 2) break;
      const cand = Object.values(s.players).filter((p) => p.tid === -1 && poss.includes(p.pos)).sort((a, b) => ovr(b) - ovr(a))[0];
      if (!cand) break;
      if (t.roster.length >= ROSTER_MAX) { const w = rosterOf(s, t).filter((p) => !poss.includes(p.pos)).sort((a, b) => playerValue(a, 'middle') - playerValue(b, 'middle'))[0]; if (!w) break; t.roster = t.roster.filter((x) => x !== w.id); t.lineup = t.lineup.filter((x) => x !== w.id); w.tid = -1; w.contract = null; w.ask = askFor(w); }
      cand.ask = Math.min(cand.ask ?? askFor(cand), payroll(s, t) + askFor(cand) > SALARY_CAP ? MIN_SALARY : askFor(cand));
      aiSign(s, t, cand);
    }
  }
  t.lineup = autoLineup(t, s.players);
}
