// 多赛季稳定性检查：分批模拟，状态存在文件里，下一批接着跑。
// 用法：npm run longsim -- <每批赛季数=5> [状态文件=tmp/longsim.json] [赛季长度=short|standard|full] [--reset]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createLeague, payroll, rosterOf } from '../src/core/league';
import { advanceDay, finishDraftPhase, startCamp, startNextSeason } from '../src/core/season';
import { compact, deserialize, serialize } from '../src/core/save';
import { autoFillUser } from '../src/core/market';
import { ovr } from '../src/core/player';
import { ROSTER_MAX, ROSTER_MIN, TAX_LINE, SALARY_CAP, type SeasonLength } from '../src/core/constants';

const per = Number(process.argv[2] ?? 5);
const file = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : 'tmp/longsim.json';
const len = (['short', 'standard', 'full'].includes(process.argv[4] ?? '') ? process.argv[4] : 'short') as SeasonLength;
const metricsFile = file.replace(/\.json$/, '-metrics.json');
mkdirSync(dirname(file), { recursive: true });
let s = !process.argv.includes('--reset') && existsSync(file) ? deserialize(readFileSync(file, 'utf8')) : createLeague({ seed: 20240607, userTeam: 4, settings: { seasonLength: len } });
const metrics: Record<string, number>[] = existsSync(metricsFile) && !process.argv.includes('--reset') ? JSON.parse(readFileSync(metricsFile, 'utf8')) : [];
const problems: string[] = [];

for (let k = 0; k < per; k++) {
  const t0 = Date.now();
  let guard = 0; while (s.phase !== 'draft' && guard++ < 800) advanceDay(s, false);
  if (s.phase !== 'draft') { problems.push(`${s.y}: 赛季没能打到选秀`); break; }
  const yPlayed = s.y;
  finishDraftPhase(s); startCamp(s); autoFillUser(s);
  const pays = s.teams.map((t) => payroll(s, t)); const sizes = s.teams.map((t) => t.roster.length);
  const rostered = Object.values(s.players).filter((p) => p.tid >= 0);
  const ovrs = rostered.map(ovr).sort((a, b) => b - a);
  const all = Object.values(s.players); const fa = all.filter((p) => p.tid === -1).length;
  for (const t of s.teams) {
    if (t.roster.length < ROSTER_MIN || t.roster.length > ROSTER_MAX) problems.push(`${yPlayed}: ${t.abbr} 人数 ${t.roster.length}`);
    if (new Set(t.roster).size !== t.roster.length) problems.push(`${yPlayed}: ${t.abbr} 阵容有重复球员`);
    for (const id of t.roster) if (s.players[id]?.tid !== t.id) problems.push(`${yPlayed}: ${t.abbr} 阵容引用错乱 ${id}`);
    const ps = rosterOf(s, t);
    if (!ps.some((p) => p.pos === 'PG' || p.pos === 'SG')) problems.push(`${yPlayed}: ${t.abbr} 没有后卫`);
    if (!ps.some((p) => p.pos === 'C' || p.pos === 'PF')) problems.push(`${yPlayed}: ${t.abbr} 没有内线`);
    if (!t.user && payroll(s, t) > TAX_LINE * 1.12) problems.push(`${yPlayed}: ${t.abbr} 工资 ${payroll(s, t)} 超过税线 12%`);
    if (t.lineup.length !== 5) problems.push(`${yPlayed}: ${t.abbr} 首发 ${t.lineup.length} 人`);
  }
  const text = serialize((compact(s), s));
  const m = {
    y: yPlayed, ms: Date.now() - t0, maxPay: Math.max(...pays), meanPay: Math.round(pays.reduce((a, b) => a + b, 0) / 30), overCap: pays.filter((v) => v > SALARY_CAP).length, overTax: pays.filter((v) => v > TAX_LINE).length,
    minRoster: Math.min(...sizes), maxRoster: Math.max(...sizes), maxOvr: ovrs[0], top30: +(ovrs.slice(0, 30).reduce((a, b) => a + b, 0) / 30).toFixed(1), meanOvr: +(ovrs.reduce((a, b) => a + b, 0) / ovrs.length).toFixed(1),
    ge80: ovrs.filter((v) => v >= 80).length, ge70: ovrs.filter((v) => v >= 70).length, meanAge: +(rostered.reduce((a, p) => a + p.age, 0) / rostered.length).toFixed(1), players: all.length, fa, bytes: text.length,
    champ: s.champions[s.champions.length - 1]?.tid ?? -1,
  };
  metrics.push(m);
  console.log(Object.entries(m).map(([k2, v]) => `${k2}=${v}`).join(' '));
  startNextSeason(s);
}
writeFileSync(file, serialize((compact(s), s))); writeFileSync(metricsFile, JSON.stringify(metrics));
console.log(`已模拟到 ${s.y} 赛季季前（累计 ${metrics.length} 季），存档 ${(readFileSync(file).length / 1024).toFixed(0)} KB，问题 ${problems.length} 个`);
for (const p of problems.slice(0, 30)) console.log('  ✗', p);
if (problems.length) process.exitCode = 1;
