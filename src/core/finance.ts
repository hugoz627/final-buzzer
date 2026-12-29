import { Rng, clamp } from './rng';
import { TAX_LINE } from './constants';
import { payroll } from './league';
import type { GameSave, Team } from './types';
import { SEASON_LENGTHS } from './constants';

export const TV_REVENUE = 85_000;
export const arenaCapacity = (t: Team) => 16_500 + 1_500 * (t.fin.arena - 1);
export const staffCost = (t: Team) => 3_000 + 2_600 * t.fin.coach + 1_300 * t.fin.scout + 2_400 * t.fin.arena;
export const upgradeCost = (level: number) => 12_000 + level * 9_000;

export function winPct(t: Team): number { const g = t.rec.w + t.rec.l; return g ? t.rec.w / g : 0.5; }
export function attendance(t: Team): number {
  return clamp(0.52 + t.fin.fans / 220 + (winPct(t) - 0.5) * 0.4 - (t.fin.ticket - 50) * 0.0075, 0.25, 1);
}
export const ticketRevenuePerGame = (t: Team) => (arenaCapacity(t) * attendance(t) * t.fin.ticket * 2.6) / 1000;

export function applyFinanceGame(s: GameSave, H: Team, A: Team, _rng: Rng, playoff = false) {
  const games = SEASON_LENGTHS[s.settings.seasonLength];
  const scale = 82 / games; // 短赛季每场收入放大，使全年收支与完整赛季同量级
  const fanF = (t: Team) => 0.6 + (t.fin.fans / 100) * 0.8;
  for (const t of [H, A]) {
    if (!playoff) {
      const perGame = ((TV_REVENUE + 25_000 * fanF(t) + 15_000 * (t.fin.fans / 50)) / 82) * scale;
      t.fin.rev += perGame;
      t.fin.exp += ((payroll(s, t) + staffCost(t) + 20_000) / 82) * scale;
    }
  }
  H.fin.rev += ticketRevenuePerGame(H) * (playoff ? 1.6 : scale);
  if (s.flags.godFinance) for (const t of [H, A]) t.fin.cash = Math.max(t.fin.cash, 1_000_000);
}

export function closeFinanceYear(s: GameSave) {
  for (const t of s.teams) {
    const pay = payroll(s, t);
    const tax = Math.max(0, pay - TAX_LINE) * 1.5;
    t.fin.exp += tax;
    t.fin.lastRev = Math.round(t.fin.rev); t.fin.lastExp = Math.round(t.fin.exp);
    t.fin.lastProfit = t.fin.lastRev - t.fin.lastExp;
    if (s.flags.godFinance) t.fin.cash = Math.max(t.fin.cash, 1_000_000); else t.fin.cash += t.fin.lastProfit;
    t.fin.rev = 0; t.fin.exp = 0;
    const wp = winPct(t);
    const champ = s.playoffs?.champion === t.id;
    const inPo = !!s.playoffs?.series.some((x) => x.round === 1 && (x.hi === t.id || x.lo === t.id));
    t.fin.fans = clamp(t.fin.fans + (wp - 0.5) * 14 + (inPo ? 1.5 : -1) + (champ ? 8 : 0) - (t.fin.ticket - 50) * 0.03, 10, 100);
    if (t.user) ownerReview(s, t, wp, inPo, champ);
    else t.fin.cash = Math.max(t.fin.cash, 0);
  }
}

function ownerReview(s: GameSave, t: Team, wp: number, inPo: boolean, champ: boolean) {
  const g = t.owner.goal; let d = 0;
  if (g === 'title') d = champ ? 24 : inPo ? -3 : -14;
  else if (g === 'playoffs') d = inPo ? 9 : -12;
  else if (g === 'profit') d = t.fin.lastProfit > 0 ? 9 : -9;
  else d = wp > 0.4 ? 6 : -4;
  if (t.fin.lastProfit < -25_000 && g !== 'profit') d -= 3;
  t.owner.trust = clamp(t.owner.trust + d, 0, 100);
  if (s.mode === 'normal' && s.settings.fired && t.owner.trust < 15) s.flags.fired = true;
  // 新赛季目标
  const sorted = s.teams.slice().sort((a, b) => winPct(b) - winPct(a));
  const rank = sorted.findIndex((x) => x.id === t.id);
  t.owner.goal = rank < 4 ? 'title' : rank < 16 ? 'playoffs' : t.fin.cash < 0 ? 'profit' : 'develop';
}

export const OWNER_GOAL_LABEL = { title: '夺冠', playoffs: '打进季后赛', profit: '实现盈利', develop: '培养年轻球员' } as const;
