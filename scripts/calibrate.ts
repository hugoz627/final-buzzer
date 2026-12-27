import { createLeague } from '../src/core/league';
import { simGame } from '../src/core/sim';
import { Rng } from '../src/core/rng';
import { createLive, runToEnd } from '../src/core/live/engine';
import { liveTeamIn } from '../src/core/match';

const nSim = Number(process.argv[2] ?? 200);
const nLive = Number(process.argv[3] ?? 0);
const s = createLeague({ seed: 11, userTeam: 0 });
const rng = new Rng(99);
function stats(label: string, rows: { st: Record<string, number>[] ; pts: number }[]) {
  const a = { pts: 0, fga: 0, fgm: 0, tpa: 0, tpm: 0, fta: 0, ftm: 0, reb: 0, orb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0 };
  for (const r of rows) for (const p of r.st) { a.fga += p.fga; a.fgm += p.fgm; a.tpa += p.tpa; a.tpm += p.tpm; a.fta += p.fta; a.ftm += p.ftm; a.reb += p.orb + p.drb; a.orb += p.orb; a.ast += p.ast; a.tov += p.tov; a.stl += p.stl; a.blk += p.blk; a.pf += p.pf; }
  const n = rows.length; const pts = rows.reduce((x, r) => x + r.pts, 0) / n;
  const f = (v: number) => (v / n).toFixed(1);
  const poss = (a.fga - a.orb + a.tov + 0.44 * a.fta) / n;
  console.log(`${label}: n=${n} pts ${pts.toFixed(1)} FGA ${f(a.fga)} FG% ${(a.fgm / a.fga * 100).toFixed(1)} 3PA ${f(a.tpa)} 3P% ${(a.tpm / a.tpa * 100).toFixed(1)} FTA ${f(a.fta)} FT% ${(a.ftm / a.fta * 100).toFixed(1)} REB ${f(a.reb)} ORB% ${(a.orb / (a.orb + (a.reb - a.orb)) * 100).toFixed(0)} AST ${f(a.ast)} TOV ${f(a.tov)} STL ${f(a.stl)} BLK ${f(a.blk)} PF ${f(a.pf)} poss~${poss.toFixed(0)}`);
}
const simRows: { st: Record<string, number>[]; pts: number }[] = [];
const t0 = Date.now();
for (let i = 0; i < nSim; i++) {
  const a = rng.int(0, 29); let b = rng.int(0, 29); if (b === a) b = (a + 1) % 30;
  const box = simGame(s, { home: a, away: b, rng, y: 2027, day: 1 });
  for (const side of [0, 1] as const) simRows.push({ st: box.players[side].map((p) => p.st as unknown as Record<string, number>), pts: side === 0 ? box.hs : box.as });
}
console.log('sim ms/game', (Date.now() - t0) / nSim);
stats('SIM ', simRows);
if (nLive > 0) {
  const liveRows: typeof simRows = [];
  for (let i = 0; i < nLive; i++) {
    const a = rng.int(0, 29); let b = rng.int(0, 29); if (b === a) b = (a + 1) % 30;
    const g = createLive({ home: liveTeamIn(s, a), away: liveTeamIn(s, b), seed: 500 + i, rules: { quarterSec: 300 } });
    const r = runToEnd(g, 1 / 30);
    for (const side of [0, 1] as const) liveRows.push({ st: r.players[side].map((p) => p.st as unknown as Record<string, number>), pts: side === 0 ? r.hs : r.as });
  }
  stats('LIVE', liveRows);
}
