import * as THREE from 'three';
import { COURT_L, HOOP_Y } from '../../core/constants';
import { createLive, type LiveGame } from '../../core/live/engine';
import type { LP } from '../../core/live/model';
import { defaultTactics, type Player } from '../../core/types';
import type { AthleteAsset } from './athlete';
import { Court3D, type Quality } from './court3d';

/** mates 留空会把主队阵容缩到只剩 1 人，首帧渲染会变得极慢（实测单机上卡到 10+ 分钟才出第二帧）；
 * 没有真正队友可摆时，用两个占位球员（随便什么 id，反正会被雾效糊掉）传进来，不要留空。 */
export interface HeroSpec { colors: [string, string]; short: string; star: Player; mates?: [Player, Player]; oppShort?: string }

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
    const away = mk(1, spec.oppShort ?? 'OPP', ['#2a2d36', '#cfd3dc'], [filler], [filler.id]);
    this.g = createLive({ home, away, seed: 3, rules: { quarterSec: 600 } });
    for (const s of this.g.sides) for (const p of s.court) { p.x = -30; p.y = -30; }
    this.g.phase = 'inbound'; this.g.off = 0; this.g.q = 1;
    const star = this.g.sides[0].court.find((l) => l.id === spec.star.id)!;
    const [m1, m2] = mates.map((m) => this.g.sides[0].court.find((l) => l.id === m.id)!);
    this.star = star; this.starHeight = star.h / 100; this.holdSet = new Set([star.id]);
    const cx = COURT_L * 0.47, cy = HOOP_Y;
    // 面朝镜头、胸口朝镜头偏转约 15 度——18→28 度试过是越转越侧身（偏移方向和角度都调错了），
    // 调小回 15 度，胸前号码两位都正面朝前
    star.x = cx; star.y = cy; star.face = Math.PI + (15 * Math.PI) / 180; star.fx = Math.cos(star.face); star.fy = Math.sin(star.face);
    // 不再抱球摆拍（手部网格在抱球姿势下拇指会穿模）：球星改自然下垂站姿。
    // ball.holder 仍然指向球星——'hold' 姿势判定和面朝镜头的朝向都依赖「holder===该球员」，
    // 置空的话球星会掉回 idle 状态并转头去面朝球的方向，不再面朝镜头。
    // 球本身藏到地板以下（不显示）：脚边地板摆放会被总览底部信息带盖住一半，直接去掉更干净。
    this.g.ball.holder = star;
    this.court.ballWorldOverride = { bx: cx, by: -5, bz: cy };
    // 队友摆在球星「身后」——镜头现在沿长边（x 方向）后退取景，所以纵深是 x，不是 y
    if (m1) { m1.x = cx + 7.6; m1.y = cy - 1.3; m1.face = Math.PI; }
    if (m2) { m2.x = cx + 8.6; m2.y = cy + 1.9; m2.face = Math.PI; }
    this.court.camOverride = this.frame(16 / 9, 'full', 0);
    this.buildHeroLights(cx, cy, spec.colors[0]);
  }

  private glowTex(color: string): THREE.CanvasTexture {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const c = cv.getContext('2d')!;
    const grad = c.createRadialGradient(64, 64, 4, 64, 64, 64); grad.addColorStop(0, color + 'ff'); grad.addColorStop(0.55, color + '55'); grad.addColorStop(1, color + '00');
    c.fillStyle = grad; c.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }

  /** 正面暖光把人照亮、背后一盏冷色轮廓光把人和背景分开、脚下一圈光斑点出"这里有聚光灯"；
   * 另外加顶部光柱 + 看台零星闪光灯把上半屏填满，不是空黑一片。
   * 人物用的暖光强度刻意压低一档——太亮会把高饱和球衣（粉/紫一类）洗得发白，
   * 看台亮度改由下面新增的顶灯 + 环境光单独负责，两边互不影响。 */
  private buildHeroLights(cx: number, cy: number, teamColor: string) {
    const scene = this.court.scene; const H = this.starHeight;
    const key = new THREE.SpotLight(0xfff2da, 148, 26, 0.65, 0.55, 1.4);
    key.position.set(cx - 3.2, H * 2.6, cy - 4.6); key.target.position.set(cx, H * 0.55, cy); scene.add(key, key.target);
    const rim = new THREE.SpotLight(0xbfe3ff, 92, 26, 0.7, 0.5, 1.4);
    rim.position.set(cx + 2.4, H * 2.8, cy + 2.6); rim.target.position.set(cx, H * 0.9, cy); scene.add(rim, rim.target);
    const poolTex = this.glowTex(teamColor);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(2.6, 32), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(cx, 0.02, cy); scene.add(pool);

    // 顶部聚光灯光柱：几根半透明圆锥模拟看得见的光柱，让上半屏不是空黑
    const shaftTex = this.glowTex('#fff6e0');
    const mkShaft = (x: number, z: number, h: number, r: number, op: number) => {
      const geo = new THREE.ConeGeometry(r, h, 18, 1, true);
      const mat = new THREE.MeshBasicMaterial({ map: shaftTex, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const cone = new THREE.Mesh(geo, mat); cone.position.set(x, H * 3.6 - h / 2, z); scene.add(cone);
    };
    mkShaft(cx + 4, cy - 1, H * 2.8, 1.4, 0.22);
    mkShaft(cx + 7.5, cy + 2.8, H * 3.0, 1.7, 0.18);
    mkShaft(cx + 11, cy - 3.2, H * 3.2, 1.9, 0.14);
    // 看台零星闪光灯：小颗粒随机分布，各自相位闪烁
    const flashTex = this.glowTex('#ffffff');
    let seed = 11; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.SpriteMaterial({ map: flashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const spr = new THREE.Sprite(mat);
      const x = cx + 2 + rnd() * 22, z = cy + (rnd() - 0.5) * 20, y = 2 + rnd() * 7;
      spr.position.set(x, y, z); spr.scale.setScalar(0.22 + rnd() * 0.3); scene.add(spr);
      this.flashes.push({ spr, ph: rnd() * 6.28, speed: 1.2 + rnd() * 2.4 });
    }
  }
  private flashes: { spr: THREE.Sprite; ph: number; speed: number }[] = [];

  /**
   * 计算镜头：aspect 画布宽高比；half 为手机半身构图（腰部以上，给底部浮层留空间）、
   * bust 为更紧的头肩特写（给更高的底部浮层——比如阵容页的球员列表——留空间）；
   * sideBias<0 把球星推向画面左侧；focus 缺省时用球星当前位置（用于固定镜头等他走入画面）。
   * 镜头沿球场长边（篮筐方向）后退取景，不是沿宽边——沿宽边退后背景只有空地板，看不出是主场；
   * 沿长边退后，篮筐/篮板/立柱会自然地在人像背后，一眼能看出是球馆。
   */
  frame(aspect: number, mode: 'full' | 'half' | 'bust', sideBias: number, focus?: { x: number; y: number }) {
    const H = this.starHeight;
    const fov = 32;   // 比纯肖像用的长焦稍宽，露出一点看台/灯带背景，不是纯黑一片
    const fracV = mode === 'bust' ? 0.39 : mode === 'half' ? 0.62 : 0.86;
    const span = mode === 'bust' ? H * 0.26 : mode === 'half' ? H * 0.62 : H;
    // 'full'/'half' 把人物压低一点，头顶留一点空、脚（或腰）不贴底边；
    // 'bust' 整个往上提，露出头肩，下方给列表这类更高的浮层腾地方
    const midY = mode === 'bust' ? H * 0.78 : mode === 'half' ? H * 0.64 : H * 0.58;
    const d = span / (2 * fracV * Math.tan((fov * Math.PI) / 360));
    const camY = Math.max(0.75, midY - H * 0.22);
    const gx = focus?.x ?? this.star.x, gz = focus?.y ?? this.star.y;
    const px = gx - d, pz = gz;
    const lx = gx + H * 0.5;
    const lz = gz - sideBias * (mode === 'full' ? H * 0.62 : H * 0.26);
    void aspect;
    return { px, py: camY, pz, lx, ly: midY, lz, fov };
  }

  applyFrame(aspect: number, mode: 'full' | 'half' | 'bust', sideBias: number, focus?: { x: number; y: number }) { this.court.camOverride = this.frame(aspect, mode, sideBias, focus); }
  /** 现场改球星朝向角 / 位置（选秀夜「走出来」动画用） */
  setFace(v: number) { this.star.face = v; this.star.fx = Math.cos(v); this.star.fy = Math.sin(v); }
  setPos(x: number, y: number) { this.star.x = x; this.star.y = y; }

  update(dt: number, render = true) {
    this.t += dt;
    for (const f of this.flashes) { const k = 0.25 + 0.75 * Math.max(0, Math.sin(this.t * f.speed + f.ph)); (f.spr.material as THREE.SpriteMaterial).opacity = k * 0.85; }
    this.court.draw(this.g, { dt, time: this.t, ctlIds: new Set(), passHint: null, netAnim: [9, 9], heroHold: this.holdSet }, render);
  }

  resize(w: number, h: number) { this.court.resize(w, h); }
  /** 预热：真正画一帧。软件渲染下"第一次真正画这批材质"能卡到十几秒——renderer.compile() 测过，
   *  量不出这个代价（估计没有覆盖到蒙皮/实例化这类材质的流水线状态），只有真的 render() 一次才行。
   *  放在这里显式触发、量时间，调用方好决定太慢就整体放弃 3D，不要让用户在正常帧里撞上它。 */
  warmUp(): number {
    const t0 = performance.now();
    this.court.draw(this.g, { dt: 0.001, time: 0, ctlIds: new Set(), passHint: null, netAnim: [9, 9], heroHold: this.holdSet }, true);
    return performance.now() - t0;
  }
  dispose() { this.court.dispose(); }
}
