import { Rng } from '../src/core/rng';
import { contestShot, newContest } from '../src/core/minigames';
import { RATING_KEYS, type Ratings } from '../src/core/constants';

export function minimalPairs() {
  const r = Object.fromEntries(RATING_KEYS.map((k) => [k, 99])) as Ratings;
  const c = newContest(); const rng = new Rng(3);
  while (!c.done) contestShot(c, r, 0.9, rng, true);
  // 理论最大：每个点位 4×1 + 钱球 2 = 6，共 5 个点位
  return { shots: c.shots.length, maxScore: 5 * (4 + 2) };
}
