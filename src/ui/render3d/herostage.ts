import * as THREE from 'three';
import { COURT_L, HOOP_Y } from '../../core/constants';
import { createLive, type LiveGame } from '../../core/live/engine';
import type { LP } from '../../core/live/model';
import { defaultTactics, type Player } from '../../core/types';
import type { AthleteAsset } from './athlete';
import { Court3D, type Quality } from './court3d';

/** mates 留空会把主队阵容缩到只剩 1 人，首帧渲染会变得极慢（实测单机上卡到 10+ 分钟才出第二帧）；
 * 没有真正队友可摆时，用两个占位球员（随便什么 id，反正会被雾效糊掉）传进来，不要留空。 */
export interface HeroSpec { colors: [string, string]; short: string; star: Player; mates?: [Player, Player] }

/**
 * 球队主场大厅的 3D 人像舞台：复用比赛同一个球场/球员模型，
 * 只摆 3 个人站定不动（当家球星 + 两名队友虚化在后），不跑比赛逻辑，每帧手动摆镜头。
 */
export class HeroStage {
  readonly court: Court3D;
  private readonly g: LiveGame;
  private readonly star: LP;
  private readonly holdSet: Set<string>;
  private t = 0;
  readonly starHeight: number;

  constructor(canvas: HTMLCanvasElement, quality: Quality, asset: AthleteAsset, spec: HeroSpec) {
    this.court = new Court3D(canvas, quality, asset);
    this.court.setHeroMode(true);
    const mk = (id: number, abbr: string, colors: [string, string], players: Player[], lineup: string[]) =>
      ({ id, name: abbr, abbr, short: abbr, colors, tactics: defaultTactics(), players, lineup });
    const mates = spec.mates ?? [];
    const home = mk(0, spec.short, spec.colors, [spec.star, ...mates], [spec.star.id, ...mates.map((m) => m.id)]);
    const filler: Player = { ...spec.star, id: 'hero-away-filler' };
    const away = mk(1, 'OPP', ['#2a2d36', '#cfd3dc'], [filler], [filler.id]);
    this.g = createLive({ home, away, seed: 3, rules: { quarterSec: 600 } });
    for (const s of this.g.sides) for (const p of s.court) { p.x = -30; p.y = -30; }
    this.g.phase = 'inbound'; this.g.off = 0; this.g.q = 1;
    const star = this.g.sides[0].court.find((l) => l.id === spec.star.id)!;
    const [m1, m2] = mates.map((m) => this.g.sides[0].court.find((l) => l.id === m.id)!);
    this.star = star; this.starHeight = star.h / 100; this.holdSet = new Set([star.id]);
    const cx = COURT_L * 0.47, cy = HOOP_Y;
    star.x = cx; star.y = cy; star.face = -Math.PI * 0.75; star.fx = Math.cos(star.face); star.fy = Math.sin(star.face);
    this.g.ball.holder = star; this.g.ball.mode = 'held';
    // 队友摆在球星「身后」——镜头现在沿长边（x 方向）后退取景，所以纵深是 x，不是 y
    if (m1) { m1.x = cx + 7.6; m1.y = cy - 1.3; m1.face = Math.PI; }
    if (m2) { m2.x = cx + 8.6; m2.y = cy + 1.9; m2.face = Math.PI; }
    this.court.camOverride = this.frame(16 / 9, 'full', 0);
    this.buildHeroLights(cx, cy, spec.colors[0]);
  }

  /** 正面暖光把人照亮、背后一盏冷色轮廓光把人和背景分开、脚下一圈光斑点出"这里有聚光灯"。 */
  private buildHeroLights(cx: number, cy: number, teamColor: string) {
    const scene = this.court.scene; const H = this.starHeight;
    const key = new THREE.SpotLight(0xfff2da, 190, 26, 0.65, 0.55, 1.4);
    key.position.set(cx - 3.2, H * 2.6, cy - 4.6); key.target.position.set(cx, H * 0.55, cy); scene.add(key, key.target);
    const rim = new THREE.SpotLight(0xbfe3ff, 120, 26, 0.7, 0.5, 1.4);
    rim.position.set(cx + 2.4, H * 2.8, cy + 2.6); rim.target.position.set(cx, H * 0.9, cy); scene.add(rim, rim.target);
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const c = cv.getContext('2d')!;
    const grad = c.createRadialGradient(64, 64, 4, 64, 64, 64); grad.addColorStop(0, teamColor + 'aa'); grad.addColorStop(0.6, teamColor + '33'); grad.addColorStop(1, teamColor + '00');
    c.fillStyle = grad; c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const pool = new THREE.Mesh(new THREE.CircleGeometry(3.2, 32), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(cx, 0.02, cy); scene.add(pool);
  }

  /**
   * 计算镜头：aspect 画布宽高比；half 为手机半身构图；sideBias<0 把球星推向画面左侧；focus 缺省时用球星当前位置（用于固定镜头等他走入画面）。
   * 镜头沿球场长边（篮筐方向）后退取景，不是沿宽边——沿宽边退后背景只有空地板，看不出是主场；
   * 沿长边退后，篮筐/篮板/立柱会自然地在人像背后，一眼能看出是球馆。
   */
  frame(aspect: number, mode: 'full' | 'half', sideBias: number, focus?: { x: number; y: number }) {
    const H = this.starHeight;
    const fov = 32;   // 比纯肖像用的长焦稍宽，露出一点看台/灯带背景，不是纯黑一片
    // 手机半身构图拉到腰部以上（不是只露脸），留出边距让手上的球完整入画
    const fracV = mode === 'half' ? 0.68 : 0.62;
    const span = mode === 'half' ? H * 0.62 : H;
    const midY = mode === 'half' ? H * 0.74 : H * 0.53;
    const d = span / (2 * fracV * Math.tan((fov * Math.PI) / 360));
    const camY = Math.max(0.75, midY - H * 0.22);
    const gx = focus?.x ?? this.star.x, gz = focus?.y ?? this.star.y;
    const px = gx - d, pz = gz;
    const lx = gx + H * 0.5;
    const lz = gz - sideBias * (mode === 'half' ? 0 : H * 0.62);
    void aspect;
    return { px, py: camY, pz, lx, ly: midY, lz, fov };
  }

  applyFrame(aspect: number, mode: 'full' | 'half', sideBias: number, focus?: { x: number; y: number }) { this.court.camOverride = this.frame(aspect, mode, sideBias, focus); }
  /** 现场改球星朝向角 / 位置（选秀夜「走出来」动画用） */
  setFace(v: number) { this.star.face = v; this.star.fx = Math.cos(v); this.star.fy = Math.sin(v); }
  setPos(x: number, y: number) { this.star.x = x; this.star.y = y; }

  update(dt: number, render = true) {
    this.t += dt;
    this.court.draw(this.g, { dt, time: this.t, ctlIds: new Set(), passHint: null, netAnim: [9, 9], heroHold: this.holdSet }, render);
  }

  resize(w: number, h: number) { this.court.resize(w, h); }
  dispose() { this.court.dispose(); }
}
