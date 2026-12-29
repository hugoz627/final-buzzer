import { RATING_KEYS } from './constants';
import { ovr } from './player';
import { autoLineup, rosterOf, createLeague, type NewGameOpts } from './league';
import { advanceDay, rngOf, saveRng, startPostseason, finishDraftPhase, startCamp, startNextSeason } from './season';
import { askFor } from './market';
import type { GameSave } from './types';

/** 体验模式的全部作弊/跳转功能都在这个文件里，并且每个入口都会断言存档模式。 */
export function assertExperience(s: GameSave): void {
  if (s.mode !== 'experience') throw new Error('该功能仅限体验模式；正式存档中不可用。');
}

export function createExperienceLeague(o: Omit<NewGameOpts, 'mode'>): GameSave {
  const s = createLeague({ ...o, mode: 'experience', name: o.name ?? '体验模式' });
  s.flags.godFinance = true; s.flags.capFree = true; s.flags.scoutAll = true;
  s.teams[s.user].fin.cash = 1_000_000;
  return s;
}

export function setUnlimitedMoney(s: GameSave, on: boolean) { assertExperience(s); s.flags.godFinance = on; s.flags.capFree = on; if (on) s.teams[s.user].fin.cash = Math.max(s.teams[s.user].fin.cash, 1_000_000); }
export function setScoutAll(s: GameSave, on: boolean) { assertExperience(s); s.flags.scoutAll = on; }
export function setInjuries(s: GameSave, on: boolean) { assertExperience(s); s.flags.noInjury = !on; s.settings.injuries = on; if (!on) for (const p of Object.values(s.players)) p.inj = null; }
export function setFatigue(s: GameSave, on: boolean) { assertExperience(s); s.flags.noFatigue = !on; s.settings.fatigue = on; }

export function maxPlayer(s: GameSave, pid: string) {
  assertExperience(s);
  const p = s.players[pid]; if (!p) return;
  for (const k of RATING_KEYS) p.r[k] = 99;
  p.pot = 99; p.inj = null; p.morale = 100;
}
export function maxTeam(s: GameSave, tid: number) { assertExperience(s); for (const p of rosterOf(s, tid)) maxPlayer(s, p.id); }
export function maxAllProspects(s: GameSave) { assertExperience(s); for (const p of Object.values(s.players)) if (p.tid === -2) { for (const k of RATING_KEYS) p.r[k] = Math.max(p.r[k], 85); p.pot = 99; } }
export function setFirstPick(s: GameSave, pid: string, giveToUser = true) {
  assertExperience(s);
  if (!s.draft) throw new Error('当前不是选秀阶段');
  if (s.players[pid]?.tid !== -2) throw new Error('该球员不在选秀池');
  s.draft.forced = pid;
  if (giveToUser) s.draft.order[0] = s.user;
}

export type JumpTarget = 'regularEnd' | 'playoffs' | 'finals' | 'draft' | 'freeagency' | 'nextSeason';

/** 任意跳转：每次调用推进有限天数，返回是否已到达（界面据此分片执行，避免卡顿）。 */
export function jumpStep(s: GameSave, target: JumpTarget, maxDays = 6): boolean {
  assertExperience(s);
  const reached = (): boolean => {
    switch (target) {
      case 'regularEnd': case 'playoffs': return s.phase === 'playin' || s.phase === 'playoffs' || s.phase === 'draft' || s.phase === 'freeagency' || s.phase === 'camp';
      case 'finals': return s.phase === 'draft' || s.phase === 'freeagency' || s.phase === 'camp' || (s.phase === 'playoffs' && s.playoffs?.round === 4);
      case 'draft': return s.phase === 'draft';
      case 'freeagency': return s.phase === 'freeagency';
      case 'nextSeason': return s.phase === 'preseason' && s.draft == null && s.day === 0 && s.played === 0 && s.y > 0 && false;
    }
  };
  if (target === 'playoffs' && s.phase === 'regular') { /* 一路模拟到季后赛第 1 轮 */ }
  for (let i = 0; i < maxDays; i++) {
    if (reached() && target !== 'playoffs') return true;
    if (target === 'playoffs' && s.phase === 'playoffs' && s.playoffs?.round === 1) return true;
    if (s.phase === 'preseason') s.phase = 'regular';
    if (s.phase === 'regular' || s.phase === 'playin' || s.phase === 'playoffs') advanceDay(s, false);
    else if (s.phase === 'draft') { if (target === 'draft') return true; finishDraftPhase(s); }
    else if (s.phase === 'freeagency') { if (target === 'freeagency') return true; startCamp(s); }
    else if (s.phase === 'camp') { startNextSeason(s); }
  }
  return reached() && target !== 'playoffs';
}

/** 一键：把当前赛季直接推进到季后赛/总决赛（带进度回调）。 */
export function jumpTo(s: GameSave, target: JumpTarget, onProgress?: () => void) {
  assertExperience(s);
  let guard = 0;
  while (!jumpStep(s, target, 10) && guard++ < 400) onProgress?.();
}

export function giveUserStars(s: GameSave, n = 3) {
  assertExperience(s);
  const pool = Object.values(s.players).filter((p) => p.tid >= 0 && p.tid !== s.user).sort((a, b) => ovr(b) - ovr(a)).slice(0, n);
  const me = s.teams[s.user];
  for (const p of pool) { const from = s.teams[p.tid]; from.roster = from.roster.filter((x) => x !== p.id); p.tid = s.user; me.roster.push(p.id); p.contract = { salary: askFor(p), years: 3 }; }
  me.lineup = autoLineup(me, s.players);
}
export { startPostseason, rngOf, saveRng };
