import type { BoxPlayer, BoxScore, GameSave, Team } from './types';
import { rosterOf } from './league';
import type { LiveTeamIn, LiveGame } from './live/engine';

export function liveTeamIn(s: GameSave, tid: number, user = false): LiveTeamIn {
  const t: Team = s.teams[tid];
  return { id: t.id, name: `${t.city}${t.nick}`, abbr: t.abbr, short: t.nick, colors: t.colors, tactics: t.tactics, players: rosterOf(s, t), lineup: t.lineup, user, minutes: t.minutes };
}

export function boxFromLive(g: LiveGame, y: number, day: number, starters: [string[], string[]], playoff = false): BoxScore {
  const side = (i: 0 | 1): BoxPlayer[] => g.sides[i].all.filter((p) => p.st.min > 0.01 || p.st.pf > 0).map((p) => ({ id: p.id, name: p.name, pos: p.pos, num: p.num, starter: starters[i].includes(p.id), st: { ...p.st, gp: 1, pm: p.pm } }));
  const pad = (a: number[]) => { const o = a.slice(); while (o.length < 4) o.push(0); return o; };
  return {
    y, day, home: g.sides[0].team.id, away: g.sides[1].team.id, hs: g.score[0], as: g.score[1], ot: g.ot,
    qs: [pad(g.sides[0].qs), pad(g.sides[1].qs)], players: [side(0), side(1)], teamFouls: [g.sides[0].fouls, g.sides[1].fouls], poss: g.stats.poss, playoff,
  };
}
