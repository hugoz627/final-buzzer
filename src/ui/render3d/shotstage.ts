import { COURT_L, HOOP_X_RIGHT, HOOP_Y, RIM_H } from '../../core/constants';
import { createLive, type LiveGame } from '../../core/live/engine';
import type { LP } from '../../core/live/model';
import type { MiniSpot } from '../../core/minigames';
import { defaultTactics, type Player } from '../../core/types';
import type { AthleteAsset } from './athlete';
import { Court3D, type Quality } from './court3d';

/**
 * 投篮练习 / 三分大赛的 3D 舞台：用比赛同一个球场、同一套球员模型与投篮动作，
 * 只显示射手一个人；出手后球按命中与否走一条弧线（命中穿网，不中弹框）。
 * 比赛逻辑（命中率、时机条）仍由 core/minigames 决定，这里只负责画。
 */
export class ShotStage {
  readonly court: Court3D;
  private readonly g: LiveGame;
  readonly shooter: LP;
  private net: [number, number] = [0, 0];
  private flight: { t: number; made: boolean; from: [number, number, number]; end: [number, number]; bounce: [number, number]; spot: MiniSpot } | null = null;
  private time = 0;
  /** 出手后球落地（或进网落地）的回调，一次性 */
  onLanded: (() => void) | null = null;
  private landed = false;

  constructor(canvas: HTMLCanvasElement, quality: Quality, asset: AthleteAsset, who: Player) {
    this.court = new Court3D(canvas, quality, asset);
    const mkTeam = (id: number, name: string, abbr: string, players: Player[], lineup: string[]) => ({ id, name, abbr, short: name, colors: ['#a0452a', '#f4f1e8'] as [string, string], tactics: defaultTactics(), players, lineup });
    // 射手所在队 + 一支凑数的对手（不显示）；球员只需存在，Court3D 只画 soloId 那一个
    const filler = [who, ...Array.from({ length: 4 }, (_, i) => ({ ...who, id: `mini-f${i}`, name: `陪练${i + 1}` } as Player))];
    this.g = createLive({
      home: mkTeam(0, '练习', 'LX', filler, filler.map((p) => p.id)), away: mkTeam(1, '对手', 'DS', filler.map((p, i) => ({ ...p, id: `mini-o${i}` } as Player)), filler.map((_, i) => `mini-o${i}`)),
      seed: 1, rules: { quarterSec: 600 },
    });
    this.g.q = 1; this.g.phase = 'inbound'; this.g.off = 0;
    this.shooter = this.g.sides[0].court.find((l) => l.id === who.id)!;
    this.court.soloId = who.id;
    for (const s of this.g.sides) for (const p of s.court) { p.x = -20; p.y = -20; }
  }

  setSpot(spot: MiniSpot) {
    const p = this.shooter; p.x = COURT_L - spot.x; p.y = HOOP_Y + spot.y;
    const dx = HOOP_X_RIGHT - p.x, dy = HOOP_Y - p.y; const d = Math.hypot(dx, dy) || 1; p.fx = dx / d; p.fy = dy / d; p.face = Math.atan2(dy, dx);
    this.g.ball.holder = p; this.g.ball.mode = 'held'; this.g.phase = 'inbound'; this.flight = null; this.landed = false;
    p.act = 'none'; p.anim.follow = 0;
    // 镜头：站在射手身后偏一侧，看向篮筐
    const dh = Math.hypot(HOOP_X_RIGHT - p.x, HOOP_Y - p.y);
    const back = 5.4 + Math.min(2.5, dh * 0.15);
    const bx = p.x - p.fx * back - p.fy * 1.2, by = p.y - p.fy * back + p.fx * 1.2;
    this.court.camOverride = { px: bx, py: 3.3, pz: by, lx: p.x + p.fx * (dh * 0.55), ly: 1.7, lz: p.y + p.fy * (dh * 0.55), fov: 40 };
  }
  /** 蓄力中（meter 0..1.1），false 表示没在蓄力 */
  charging(meter: number | null) {
    const p = this.shooter;
    if (this.flight) return;
    if (meter == null) { p.act = 'none'; p.meter = 0; this.g.phase = 'inbound'; } else { p.act = 'shoot'; p.meter = meter; p.shotKind = 'three'; this.g.phase = 'live'; }
  }
  release(made: boolean, spot: MiniSpot) {
    const p = this.shooter; p.act = 'none'; p.meter = 0; p.anim.follow = 0.45; this.g.phase = 'live';
    const rx = HOOP_X_RIGHT, ry = HOOP_Y;
    this.g.ball.holder = null; this.g.ball.mode = 'shot';
    const off = made ? [0, 0] : [(Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7];
    this.flight = { t: 0, made, from: [p.x + p.fx * 0.3, p.y + p.fy * 0.3, p.h / 100 + 0.45], end: [rx + (made ? 0 : off[0]), ry + (made ? 0 : off[1])], bounce: [off[0] * 3, off[1] * 3], spot };
    this.landed = false;
  }

  update(dt: number, render = true) {
    this.time += dt; const p = this.shooter; const b = this.g.ball;
    if (p.anim.follow > 0) p.anim.follow = Math.max(0, p.anim.follow - dt);
    this.net[0] = Math.max(0, this.net[0] - dt); this.net[1] = Math.max(0, this.net[1] - dt);
    const f = this.flight;
    if (f) {
      f.t += dt;
      const dist = Math.hypot(f.end[0] - f.from[0], f.end[1] - f.from[1]); const T = 0.55 + dist * 0.045;      // 飞行时间
      if (f.t < T) {
        const k = f.t / T; const peak = 1.4 + dist * 0.14;
        b.x = f.from[0] + (f.end[0] - f.from[0]) * k; b.y = f.from[1] + (f.end[1] - f.from[1]) * k;
        b.z = f.from[2] + (RIM_H - f.from[2]) * k + Math.sin(Math.PI * k) * peak;
        if (f.t + dt >= T && f.made) this.net[1] = 0.7;
      } else {
        const u = f.t - T;
        if (f.made) { b.x = f.end[0]; b.y = f.end[1]; b.z = Math.max(0.12, RIM_H - 4.9 * u * u - u * 0.6); }
        else { const e = Math.min(u, 1.2); b.x = f.end[0] + f.bounce[0] * e; b.y = f.end[1] + f.bounce[1] * e; const bounce = Math.abs(Math.cos(e * 5)) * Math.exp(-e * 2.2); b.z = Math.max(0.12, RIM_H * 0.35 * bounce + 0.12 + Math.max(0, 1 - e * 2.5) * 0.9); }
        if (!this.landed && u > (f.made ? 0.8 : 1.0)) { this.landed = true; this.onLanded?.(); }
      }
    }
    this.court.draw(this.g, { dt, time: this.time, ctlIds: new Set(), passHint: null, netAnim: this.net }, render);
  }
  resize(w: number, h: number) { this.court.resize(w, h); }
  dispose() { this.court.dispose(); }
}
void 0;
