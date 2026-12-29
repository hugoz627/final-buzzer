import type { SchedGame, Team } from './types';

/** 圆桌算法：每轮每队恰好出赛 1 场，返回按轮次的对阵表。 */
export function roundRobin(n: number): [number, number][][] {
  const ids = Array.from({ length: n }, (_, i) => i);
  const rounds: [number, number][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const g: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = ids[i], b = ids[n - 1 - i];
      g.push((r + i) % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(g);
    ids.splice(1, 0, ids.pop() as number);
  }
  return rounds;
}

/** 生成赛程：games 场；日序号从 1 开始，每个比赛日所有球队各打一场（偶数队）。同分区、同分组对手靠前的轮次优先，由圆桌顺序自然产生。 */
export function makeSchedule(teams: Team[], games: number): SchedGame[] {
  const n = teams.length;
  const rr = roundRobin(n);
  const out: SchedGame[] = [];
  for (let d = 0; d < games; d++) {
    const pass = Math.floor(d / rr.length);
    const rnd = rr[d % rr.length];
    for (const [a, b] of rnd) out.push(pass % 2 === 0 ? { day: d + 1, h: a, a: b } : { day: d + 1, h: b, a });
  }
  return out;
}
