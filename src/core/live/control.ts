import { noIntent, type Intent, type LP } from './model';
import { bestPassTarget } from './ai';
import type { LiveGame } from './engine';

export interface ControlFrame { mx: number; my: number; sprint: boolean; a: boolean; bPressed: boolean; cPressed: boolean }

export function controlled(g: LiveGame, side: 0 | 1): LP | null {
  const s = g.sides[side];
  return s.ctlMode === 'none' ? null : s.court.find((p) => p.id === s.ctl) ?? null;
}

/** 把一帧输入翻译成被控球员的意图（纯函数，可单测）。 */
export function intentFromControl(g: LiveGame, side: 0 | 1, f: ControlFrame): Intent {
  const it = noIntent();
  const p = controlled(g, side);
  if (!p) return it;
  it.mx = f.mx; it.my = f.my; it.sprint = f.sprint;
  const holder = g.ball.holder === p;
  const offense = g.off === side;
  if (offense) {
    if (holder) {
      it.shoot = f.a;
      if (f.bPressed) it.pass = bestPassTarget(g, p, f.mx, f.my);
      if (f.cPressed) it.move = true;
    } else {
      it.callPass = f.a || f.bPressed;
      it.jump = false;
    }
  } else {
    it.jump = f.a;
    if (f.bPressed) it.steal = true;
  }
  // 篮板球：按住 A 起跳
  if (g.ball.mode === 'rebound' || g.ball.mode === 'shot') it.jump = f.a;
  return it;
}

export type ButtonLabels = { a: string; b: string; c: string };
export function labelsFor(g: LiveGame, side: 0 | 1): ButtonLabels {
  const p = controlled(g, side);
  const holder = p && g.ball.holder === p;
  if (g.off === side) return holder ? { a: '投篮', b: '传球', c: '变向' } : { a: '要球', b: '要球', c: '换人' };
  return { a: '封盖', b: '抢断', c: '换人' };
}
