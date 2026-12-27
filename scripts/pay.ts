import { createLeague, payroll } from '../src/core/league';
import { ovr } from '../src/core/player';
const s = createLeague({ seed: 3, userTeam: 4 });
const pays = s.teams.map((t) => payroll(s, t)).sort((a, b) => a - b);
console.log('pay min/med/avg/max', pays[0], pays[15], Math.round(pays.reduce((a, b) => a + b, 0) / 30), pays[29]);
const all = Object.values(s.players).filter((p) => p.tid >= 0).map(ovr).sort((a, b) => b - a);
console.log('ovr top10', all.slice(0, 10).join(','), 'median', all[Math.floor(all.length / 2)], 'p90', all[Math.floor(all.length * 0.1)], 'min', all[all.length - 1]);
