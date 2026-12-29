import { createLeague } from '../src/core/league';
import { createLive, runToEnd } from '../src/core/live/engine';
import { liveTeamIn } from '../src/core/match';

const n = Number(process.argv[2] ?? 4);
const qmin = Number(process.argv[3] ?? 300);
const s = createLeague({ seed: 7, userTeam: 0 });
let agg = { pts: 0, fga: 0, fgm: 0, tpa: 0, tpm: 0, fta: 0, ftm: 0, reb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0, ot: 0, games: 0 };
const t0 = Date.now();
for (let i = 0; i < n; i++) {
  const a = (i * 2) % 30, b = (i * 2 + 7) % 30;
  const g = createLive({ home: liveTeamIn(s, a), away: liveTeamIn(s, b), seed: 100 + i, rules: { quarterSec: qmin } });
  const r = runToEnd(g, 1 / 30);
  for (const side of r.players) for (const p of side) {
    agg.fga += p.st.fga; agg.fgm += p.st.fgm; agg.tpa += p.st.tpa; agg.tpm += p.st.tpm; agg.fta += p.st.fta; agg.ftm += p.st.ftm;
    agg.reb += p.st.orb + p.st.drb; agg.ast += p.st.ast; agg.tov += p.st.tov; agg.stl += p.st.stl; agg.blk += p.st.blk; agg.pf += p.st.pf;
  }
  agg.pts += r.hs + r.as; agg.ot += r.ot; agg.games++;
  console.log(`game ${i}: ${r.hs}-${r.as} ot=${r.ot} qs=${r.qs[0]} / ${r.qs[1]} poss=${g.possCount}`);
}
const T = agg.games * 2;
console.log('per team: pts', (agg.pts / T).toFixed(1), 'FGA', (agg.fga / T).toFixed(1), 'FG%', (agg.fgm / agg.fga * 100).toFixed(1), '3PA', (agg.tpa / T).toFixed(1), '3P%', (agg.tpm / agg.tpa * 100).toFixed(1), 'FTA', (agg.fta / T).toFixed(1), 'FT%', (agg.ftm / agg.fta * 100).toFixed(1), 'REB', (agg.reb / T).toFixed(1), 'AST', (agg.ast / T).toFixed(1), 'TOV', (agg.tov / T).toFixed(1), 'STL', (agg.stl / T).toFixed(1), 'BLK', (agg.blk / T).toFixed(1), 'PF', (agg.pf / T).toFixed(1));
console.log('ms/game', (Date.now() - t0) / n);
