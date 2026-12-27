import { createLeague } from '../src/core/league';
import { createLive, runToEnd } from '../src/core/live/engine';
import { liveTeamIn } from '../src/core/match';
const s = createLeague({ seed: 7, userTeam: 0 });
const g = createLive({ home: liveTeamIn(s, 3), away: liveTeamIn(s, 10), seed: 5, rules: { quarterSec: 300 } });
runToEnd(g, 1 / 30);
const c: Record<string, number> = {};
for (const e of g.events) { const k = e.k === 'turnover' ? 'tov:' + e.why : e.k === 'foul' ? 'foul:' + e.why : e.k === 'shot' ? 'shot:' + e.kind : e.k; c[k] = (c[k] ?? 0) + 1; }
console.log(c, 'time', g.time.toFixed(0), 'gt', g.gt.toFixed(0));
