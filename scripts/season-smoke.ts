import { createLeague, payroll, rosterOf } from '../src/core/league';
import { advanceDay, finishDraftPhase, startCamp, startNextSeason } from '../src/core/season';
import { serialize } from '../src/core/save';
const s = createLeague({ seed: 3, userTeam: 4, settings: { seasonLength: 'short' } });
const seasons = Number(process.argv[2] ?? 3);
const t0 = Date.now();
for (let y = 0; y < seasons; y++) {
  let guard = 0;
  while ((s.phase === 'preseason' || s.phase === 'regular' || s.phase === 'playin' || s.phase === 'playoffs') && guard++ < 400) advanceDay(s, false);
  if (s.phase !== 'draft') { console.log('stuck in', s.phase, s.day); break; }
  finishDraftPhase(s); startCamp(s);
  const pays = s.teams.map((t) => payroll(s, t)); const sizes = s.teams.map((t) => t.roster.length);
  console.log(`y${s.y} champ=${s.champions[s.champions.length - 1]?.tid} pay ${Math.min(...pays)}-${Math.max(...pays)} roster ${Math.min(...sizes)}-${Math.max(...sizes)} players=${Object.keys(s.players).length} bytes=${serialize(s).length} news=${s.news.length}`);
  startNextSeason(s);
}
console.log('ms', Date.now() - t0, 'user', rosterOf(s, s.user).length);
