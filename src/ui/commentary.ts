import type { LiveEvent, LP } from '../core/live/model';

const lastName = (p: LP) => p.name.split(' ').slice(1).join(' ') || p.name;
const pick = <T,>(a: T[], seed: number) => a[Math.abs(seed) % a.length];

/** 原创解说文案。返回 null 表示不值得播报。 */
export function commentary(e: LiveEvent, seed: number): { text: string; sub?: string; big?: boolean } | null {
  switch (e.k) {
    case 'score': {
      const n = lastName(e.p);
      const ast = e.assist ? `助攻：${lastName(e.assist)}` : undefined;
      if (e.kind === 'dunk') return { text: pick([`${n} 重扣！`, `${n} 空中接力，一扣到底！`, `${n} 抓框怒吼！`], seed), sub: ast, big: true };
      if (e.pts === 3) return { text: pick([`${n} 三分命中！`, `${n} 远投，空心入网！`, `${n} 弧顶冷箭！`], seed), sub: ast, big: true };
      if (e.and1) return { text: `${n} 打成 2+1！`, sub: ast };
      return null;
    }
    case 'block': return { text: `${lastName(e.by)} 封盖！`, sub: `${lastName(e.p)} 的出手被拍飞`, big: true };
    case 'steal': return { text: `${lastName(e.p)} 抢断！`, sub: `断下 ${lastName(e.from)}` };
    case 'foul': return e.shooting ? { text: `${lastName(e.p)} 犯规`, sub: `${lastName(e.on ?? e.p)} 将获得 ${e.ft} 次罚球` } : { text: `${lastName(e.p)} ${e.why}` };
    case 'violation': return { text: e.why };
    case 'timeout': return { text: '暂停' };
    case 'quarter': return { text: `第 ${e.q} 节开始` };
    case 'turnover': return e.why === '24秒' ? null : null;
    default: return null;
  }
}
