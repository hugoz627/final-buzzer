import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { COURT_L, COURT_W, HOOP_X_LEFT, HOOP_X_RIGHT, HOOP_Y } from '../../core/constants';
import type { LiveGame } from '../../core/live/engine';
import { attackDir, hoopX, type LP } from '../../core/live/model';
import { buildAthlete, type Athlete, type AthleteAsset, type AthleteSpec } from './athlete';
import { Motion, type PoseIn, type PoseMode, type PoseState } from './motion';
import { FLOOR, makeFloorTexture } from './floortex';
import { stepCameraFrame } from './camframe';

export type Quality = 'high' | 'medium' | 'low';
export interface Draw3D {
  dt: number; time: number; ctlIds: Set<string>; passHint: string | null; netAnim: [number, number]; replay?: null;
  /** 人像舞台专用：这些球员站定抱球展示，不是比赛里接球的瞬间姿势 */
  heroHold?: Set<string>;
}

const SKINS = [0xf1c6a0, 0xe0a97c, 0xc68b5b, 0xa46a3f, 0x7d4b2a, 0x5a3520];
const HAIRS = [0x15110f, 0x2a1d14, 0x0e0e12, 0x3a2a1a, 0x4a3320, 0x6b4a2b, 0x8a6a3a, 0x9a9a9a, 0x5a2a1a, 0x1c1c22];
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const hr = (h: number, k: number) => ((Math.imul(h ^ (h >>> 15), 2246822519 + k * 7919) >>> 0) % 1000) / 1000;   // 每个球员稳定的伪随机数
const skinOf = (h: number) => Math.floor(hr(h, 1) * 8);
const faceOf = (h: number) => ({ w: 0.92 + hr(h, 2) * 0.15, h: 0.95 + hr(h, 3) * 0.11, d: 0.95 + hr(h, 4) * 0.10, brow: 0.25 + hr(h, 5) * 0.75, browT: hr(h, 6) });
const hexNum = (s: string) => parseInt(s.slice(1), 16);
const lum = (n: number) => { const c = new THREE.Color(n); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
function colorDist(a: number, b: number) { const x = new THREE.Color(a), y = new THREE.Color(b); return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b); }

interface PlayerView { rig: Athlete; mo: Motion; ps: PoseState; yaw: number; lastX: number; lastZ: number; ring: THREE.Mesh | null; init: boolean; vx: number; vz: number }

export class Court3D {
  /** 调试用：?px=0.5 把渲染分辨率减半 */
  static pxScale = (() => { try { const v = Number(new URLSearchParams(location.search).get('px')); return v > 0.1 && v <= 1 ? v : 1; } catch { return 1; } })();
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 200);
  private players = new Map<string, PlayerView>();
  private ball!: THREE.Mesh;
  private ballShadow!: THREE.Mesh;
  private ring: THREE.Mesh;
  private hintRing: THREE.Mesh;
  private key!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private spots: THREE.SpotLight[] = [];
  private nets: { geo: THREE.BufferGeometry; base: Float32Array; hx: number }[] = [];
  private hoopGroups: THREE.Group[] = [];
  private crowd: { mesh: THREE.InstancedMesh; head: THREE.InstancedMesh; base: { x: number; y: number; z: number; ph: number; col: number }[]; } | null = null;
  private crowdPulse = 0; private crowdBob = 0;
  private ledTex!: THREE.CanvasTexture;
  private camX = COURT_L / 2; private camZ = 6.3; private shakeAmp = 0; private zoomW = 14;
  private inboundK = 0;
  private lastInboundCam: { px: number; py: number; pz: number; lx: number; ly: number; lz: number } | null = null;
  private parts: THREE.Points; private partData: { p: THREE.Vector3; v: THREE.Vector3; t: number; life: number }[] = [];
  private partPos: Float32Array; private partCol: Float32Array;
  private w = 800; private h = 450; private quality: Quality;
  private sideColors: [[number, number, number, number, number], [number, number, number, number, number]] = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
  private ballTex!: THREE.CanvasTexture;
  fps = 0; private fpsAcc = 0; private fpsN = 0;
  private lastBallPos = new THREE.Vector3();
  private teamKey = '';

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality = 'medium', private readonly asset: AthleteAsset) {
    this.quality = quality;
    const gl = canvas.getContext('webgl2', { antialias: quality !== 'low', powerPreference: 'high-performance', alpha: false }) ?? canvas.getContext('webgl', { antialias: quality !== 'low', alpha: false });
    if (!gl) throw new Error('NO_WEBGL');
    this.renderer = new THREE.WebGLRenderer({ canvas, context: gl as WebGLRenderingContext, antialias: quality !== 'low', alpha: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.82;
    this.renderer.shadowMap.enabled = quality !== 'low'; this.renderer.shadowMap.type = quality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x070a12); this.scene.fog = new THREE.Fog(0x070a12, 26, 70);
    const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.55; pm.dispose();
    this.buildLights(); this.buildArena(); this.buildHoops(); this.buildBall();
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 40), new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide })); this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; this.scene.add(this.ring);
    this.hintRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 40), new THREE.MeshBasicMaterial({ color: 0x78ffaa, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide })); this.hintRing.rotation.x = -Math.PI / 2; this.hintRing.visible = false; this.scene.add(this.hintRing);
    const N = 260; this.partPos = new Float32Array(N * 3); this.partCol = new Float32Array(N * 3);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.partPos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(this.partCol, 3));
    this.parts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.12, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); this.parts.frustumCulled = false; this.scene.add(this.parts);
  }

  // ---------------- 场馆 ----------------
  private buildLights() {
    this.hemi = new THREE.HemisphereLight(0xcfd9ff, 0x7a5430, 0.55); this.scene.add(this.hemi);
    const key = new THREE.DirectionalLight(0xfff1dc, 2.1); key.position.set(10, 20, 14); key.target.position.set(14, 0, 7.5); this.scene.add(key, key.target);
    if (this.quality !== 'low') {
      key.castShadow = true; const s = key.shadow; s.mapSize.set(this.quality === 'high' ? 2048 : 1024, this.quality === 'high' ? 2048 : 1024);
      s.camera.left = -11; s.camera.right = 11; s.camera.top = 9; s.camera.bottom = -9; s.camera.near = 4; s.camera.far = 50; s.bias = -0.0004; s.normalBias = 0.03; s.radius = 3;
    }
    this.key = key;
    for (const x of [6, 14, 22]) { const sp = new THREE.SpotLight(0xfff4e6, 520, 40, 0.95, 0.85, 2); sp.position.set(x, 15, 7.5); sp.target.position.set(x, 0, 7.5); this.scene.add(sp, sp.target); this.spots.push(sp); }
  }
  /** 人像舞台（总览/阵容/首页背景）用的像素比上限：静态摆拍不需要高清阴影贴图那一套，
   *  软件渲染下 2048 阴影贴图每帧重算代价极高，实测单机单帧能到一两秒，是经营页"卡死"的主因。 */
  private heroPxCap: number | null = null;
  /** 主场大厅/人物特写等静态展示场景：压暗整体灯光、收紧雾效，靠外部额外聚光灯打主体；
   *  关掉阴影+降分辨率上限——人物是静态摆拍，没有阴影也看不太出来，但省掉的渲染时间很可观。 */
  setHeroMode(on: boolean) {
    this.hemi.intensity = on ? 1.05 : 0.55; this.key.intensity = on ? 1.3 : 2.1;
    for (const sp of this.spots) sp.intensity = on ? 330 : 520;
    // 指数雾：近处清楚、队友那个距离明显发虚、再远的看台只是雾蒙蒙地看得出轮廓，不是纯黑一片
    this.scene.fog = on ? new THREE.FogExp2(0x05060b, 0.042) : new THREE.Fog(0x05060b, 26, 70);
    this.renderer.shadowMap.enabled = on ? false : this.quality !== 'low';
    this.heroPxCap = on ? 1 : null;
    // 人像镜头常常正对着某个篮筐那一侧：篮网是白色线段，在真机硬件渲染下会被抗锯齿描出清晰的
    // 细线，从画面上方一路连到球星头顶，像提线木偶；人像舞台本来就不需要看清篮筐细节，隐藏掉。
    for (const g of this.hoopGroups) g.visible = !on;
  }

  private buildArena() {
    this.floorTexSet('#9a3b22', '#f4efe3', '领航员');
    // 地板
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR.x1 - FLOOR.x0, FLOOR.z1 - FLOOR.z0), new THREE.MeshStandardMaterial({ map: this.floorTex, roughness: 0.34, metalness: 0.0, envMapIntensity: 1.0 }));
    plane.rotation.x = -Math.PI / 2; plane.position.set((FLOOR.x0 + FLOOR.x1) / 2, 0, (FLOOR.z0 + FLOOR.z1) / 2); plane.receiveShadow = true; this.floor = plane; this.scene.add(plane);
    // 场馆地面延伸（深色）
    const ext = new THREE.Mesh(new THREE.PlaneGeometry(220, 160), new THREE.MeshStandardMaterial({ color: 0x0d1018, roughness: 0.9 })); ext.rotation.x = -Math.PI / 2; ext.position.set(14, -0.02, 7.5); this.scene.add(ext);
    // LED 广告牌
    const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 90; this.ledCv = cv; this.ledTex = new THREE.CanvasTexture(cv); this.ledTex.wrapS = THREE.RepeatWrapping; this.ledTex.colorSpace = THREE.SRGBColorSpace; this.drawLed('终场哨响', '领航员');
    const led = new THREE.MeshBasicMaterial({ map: this.ledTex }); this.ledTex.repeat.set(3, 1);    // 36 米长 × 0.9 米高的屏：每段 12×0.9，与 1200×90 贴图同比例，文字不变形
    const mkLed = (w: number, x: number, z: number, ry: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, 0.12), [new THREE.MeshStandardMaterial({ color: 0x10131c }), new THREE.MeshStandardMaterial({ color: 0x10131c }), new THREE.MeshStandardMaterial({ color: 0x10131c }), new THREE.MeshStandardMaterial({ color: 0x10131c }), led, new THREE.MeshStandardMaterial({ color: 0x10131c })]); m.position.set(x, 0.45, z); m.rotation.y = ry; this.scene.add(m); };
    mkLed(COURT_L + 8, 14, FLOOR.z0 + 0.1, 0); mkLed(COURT_L + 8, 14, FLOOR.z1 - 0.1, Math.PI);
    // 看台（远侧 + 两端）与观众
    const stepMat = new THREE.MeshStandardMaterial({ color: 0x161b2a, roughness: 0.85 });
    const rows = 15;
    for (let r = 0; r < rows; r++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(COURT_L + 26, 0.55 + r * 0.55, 0.9), stepMat); m.position.set(14, (0.55 + r * 0.55) / 2, -4.6 - r * 0.9); this.scene.add(m);
    }
    for (const sx of [-1, 1]) for (let r = 0; r < 9; r++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55 + r * 0.55, 25), stepMat); m.position.set(sx < 0 ? -5.4 - r * 0.9 : COURT_L + 5.4 + r * 0.9, (0.55 + r * 0.55) / 2, 7.5); this.scene.add(m); }
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(130, 26), new THREE.MeshStandardMaterial({ color: 0x0a0d16, roughness: 1 })); wall.position.set(14, 12, -4.6 - rows * 0.9 - 0.5); this.scene.add(wall);
    // 顶部灯带（自发光）
    for (let i = 0; i < 6; i++) { const lb = new THREE.Mesh(new THREE.BoxGeometry(COURT_L * 0.8, 0.12, 0.5), new THREE.MeshBasicMaterial({ color: 0xfff3dc })); lb.position.set(14, 16, -4 + i * 4.4); this.scene.add(lb); }
    // 吊挂记分屏（装饰）
    const hang = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.4, 6.6), new THREE.MeshStandardMaterial({ color: 0x0c0f18, roughness: 0.5, metalness: 0.3 })); hang.position.set(14, 11.5, 7.5); this.scene.add(hang);
    for (const [rx, rz, ry] of [[0, 3.32, 0], [0, -3.32, Math.PI], [3.32, 0, Math.PI / 2], [-3.32, 0, -Math.PI / 2]] as const) { const sc = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.8), new THREE.MeshBasicMaterial({ map: this.scoreTex() })); sc.position.set(14 + rx, 11.5, 7.5 + rz); sc.rotation.y = ry; this.scene.add(sc); }
    this.buildCrowd(rows);
  }
  private floorTex!: THREE.CanvasTexture; private floor!: THREE.Mesh; private ledCv!: HTMLCanvasElement;
  private scoreCv: HTMLCanvasElement | null = null; private scoreTexV: THREE.CanvasTexture | null = null;
  private scoreTex() { if (!this.scoreTexV) { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 240; this.scoreCv = cv; this.scoreTexV = new THREE.CanvasTexture(cv); this.scoreTexV.colorSpace = THREE.SRGBColorSpace; this.paintScore('领航员', '星辰', 0, 0); } return this.scoreTexV; }
  private paintScore(a: string, b: string, sa: number, sb: number) {
    if (!this.scoreCv) return; const c = this.scoreCv.getContext('2d')!; c.fillStyle = '#05070c'; c.fillRect(0, 0, 512, 240);
    c.fillStyle = '#ffd55a'; c.font = '800 34px "Microsoft YaHei",system-ui'; c.textAlign = 'center'; c.fillText(a, 128, 60); c.fillText(b, 384, 60);
    c.fillStyle = '#fff'; c.font = '900 110px system-ui'; c.fillText(String(sa), 128, 170); c.fillText(String(sb), 384, 170); this.scoreTexV!.needsUpdate = true;
  }
  private floorTexSet(primary: string, secondary: string, nick: string) {
    this.floorTex?.dispose();
    this.floorTex = makeFloorTexture(primary, secondary, nick, this.quality === 'high' ? 1 : this.quality === 'medium' ? 0.8 : 0.55);
    this.floorTex.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    if (this.floor) (this.floor.material as THREE.MeshStandardMaterial).map = this.floorTex;
  }
  private drawLed(a: string, b: string) {
    const c = this.ledCv.getContext('2d')!; c.fillStyle = '#080b14'; c.fillRect(0, 0, 1200, 90); c.font = '800 50px "Microsoft YaHei","PingFang SC",system-ui'; c.textBaseline = 'middle'; c.fillStyle = '#6fd0ff';
    c.fillText(`${a}   ·   ${b}   ·   FINAL BUZZER   ·`, 24, 48); this.ledTex.needsUpdate = true;
  }

  private buildCrowd(rows: number) {
    const q = this.quality; const step = q === 'high' ? 0.52 : q === 'medium' ? 0.62 : 0.8;
    const base: { x: number; y: number; z: number; ph: number; col: number }[] = [];
    const pal = [0x2f3d5f, 0x5a3b52, 0x6a4545, 0x3a5a47, 0x58586e, 0x7a6a44, 0x335766, 0xb8a58a, 0x8a3f3f, 0x3c6fb4];
    let s = 3; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let r = 0; r < rows; r++) for (let x = -12; x < COURT_L + 12; x += step) base.push({ x: x + rnd() * 0.2, y: 0.55 + r * 0.55 + 0.35, z: -4.6 - r * 0.9, ph: rnd() * 6.28, col: pal[Math.floor(rnd() * pal.length)] });
    for (const sx of [-1, 1]) for (let r = 0; r < 9; r++) for (let z = -4.5; z < COURT_W + 4.5; z += step) base.push({ x: sx < 0 ? -5.4 - r * 0.9 : COURT_L + 5.4 + r * 0.9, y: 0.55 + r * 0.55 + 0.35, z: z + rnd() * 0.2, ph: rnd() * 6.28, col: pal[Math.floor(rnd() * pal.length)] });
    const n = base.length;
    const body = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.2, 0.5, 6), new THREE.MeshStandardMaterial({ roughness: 0.95, color: 0x5e5e6e }), n);
    const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.115, 7, 5), new THREE.MeshStandardMaterial({ roughness: 0.85, color: 0x8a827c }), n);
    const col = new THREE.Color(); const skins = SKINS.map((c) => new THREE.Color(c));
    base.forEach((b, i) => { body.setColorAt(i, col.setHex(b.col)); head.setColorAt(i, skins[i % skins.length]); });
    body.instanceColor!.needsUpdate = true; head.instanceColor!.needsUpdate = true;
    this.crowd = { mesh: body, head, base }; this.scene.add(body, head); this.updateCrowd(0, true);
  }
  private updateCrowd(t: number, force = false) {
    if (!this.crowd) return; const { mesh, head, base } = this.crowd; const m = new THREE.Matrix4(); const amp = 0.015 + this.crowdBob * 0.22 + this.crowdPulse * 0.5;
    const stride = this.quality === 'low' && !force ? 4 : 1; const off = Math.floor(t * 30) % stride;
    for (let i = force ? 0 : off; i < base.length; i += force ? 1 : stride) {
      const b = base[i]; const jump = Math.max(0, Math.sin(t * (4 + (i % 5)) + b.ph)) * amp * (this.crowdPulse > 0.2 ? 1 : 0.4);
      m.makeTranslation(b.x, b.y + jump, b.z); mesh.setMatrixAt(i, m); m.makeTranslation(b.x, b.y + 0.44 + jump, b.z); head.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true; head.instanceMatrix.needsUpdate = true;
  }

  private buildHoops() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x2b303d, roughness: 0.5, metalness: 0.6 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xdfeaff, transparent: true, opacity: 0.32, roughness: 0.08, metalness: 0, envMapIntensity: 1.6 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.5 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xf0561e, roughness: 0.35, metalness: 0.55 });
    for (const [hx, dir] of [[HOOP_X_LEFT, -1], [HOOP_X_RIGHT, 1]] as const) {
      const g = new THREE.Group(); const bx = hx + dir * 0.38;
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.05, 1.8), glass); board.position.set(bx, 3.5, HOOP_Y); g.add(board);
      for (const [w, h2, y, z] of [[0.06, 0.04, 4.02, 0], [0.06, 0.04, 2.98, 0]] as const) { const f = new THREE.Mesh(new THREE.BoxGeometry(w, h2, 1.84), white); f.position.set(bx, y, HOOP_Y + z); g.add(f); }
      for (const z of [-0.9, 0.9]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.09, 0.04), white); f.position.set(bx, 3.5, HOOP_Y + z); g.add(f); }
      const sq = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.59), new THREE.MeshBasicMaterial({ color: 0xe0482a, transparent: true, opacity: 0.0 })); sq.position.set(bx, 3.25, HOOP_Y); g.add(sq);
      const sqe = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.01, 0.45, 0.59)), new THREE.LineBasicMaterial({ color: 0xe0482a })); sqe.position.set(bx - dir * 0.03, 3.28, HOOP_Y); g.add(sqe);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.014, 8, 36), rimMat); rim.rotation.x = Math.PI / 2; rim.position.set(hx, 3.05, HOOP_Y); g.add(rim);
      const brk = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.12), rimMat); brk.position.set(hx + dir * 0.3, 3.05, HOOP_Y); g.add(brk);
      // 立柱与支臂
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.8, 0.22), metal); pole.position.set(hx + dir * 1.7, 1.9, HOOP_Y); g.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(hx + dir * 1.7 - bx) + 0.2, 0.14, 0.2), metal); arm.position.set((hx + dir * 1.7 + bx) / 2, 3.0, HOOP_Y); g.add(arm);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.4, 1.1), new THREE.MeshStandardMaterial({ color: 0x1b2438, roughness: 0.8 })); pad.position.set(hx + dir * 1.7, 0.7, HOOP_Y); g.add(pad);
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.2, 1.4), metal); base.position.set(hx + dir * 1.9, 0.1, HOOP_Y); g.add(base);
      // 篮网
      const seg = 12, rows2 = 5; const pts: number[] = []; const idx: number[] = [];
      for (let r = 0; r <= rows2; r++) for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2 + (r % 2) * (Math.PI / seg); const rad = 0.23 - 0.1 * (r / rows2); pts.push(hx + Math.cos(a) * rad, 3.05 - 0.42 * (r / rows2), HOOP_Y + Math.sin(a) * rad); }
      for (let r = 0; r < rows2; r++) for (let i = 0; i < seg; i++) { const a = r * seg + i, b2 = (r + 1) * seg + i, c2 = (r + 1) * seg + ((i + 1) % seg), d2 = r * seg + ((i + 1) % seg); idx.push(a, b2, b2, d2); if (r % 2 === 0) idx.push(a, c2); }
      const ng = new THREE.BufferGeometry(); const arr = new Float32Array(pts); ng.setAttribute('position', new THREE.BufferAttribute(arr, 3)); ng.setIndex(idx);
      const net = new THREE.LineSegments(ng, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })); net.frustumCulled = false; g.add(net);
      this.nets.push({ geo: ng, base: arr.slice(), hx });
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
      this.hoopGroups.push(g);
      this.scene.add(g);
    }
  }
  private animNet(i: number, t: number) {
    const n = this.nets[i]; const pos = n.geo.getAttribute('position') as THREE.BufferAttribute; const arr = pos.array as Float32Array; const seg = 12, rows2 = 5;
    for (let r = 0; r <= rows2; r++) for (let k = 0; k < seg; k++) { const j = (r * seg + k) * 3; const f = r / rows2; const sway = Math.sin(t * 22 - f * 3) * 0.05 * Math.min(1, t * 3) * Math.exp(-t * 3.2) * f; const drop = (t > 0 ? 0.12 * Math.exp(-t * 4) * Math.sin(Math.min(1, t * 6) * Math.PI) : 0) * f;
      arr[j] = n.base[j] + sway; arr[j + 1] = n.base[j + 1] - drop; arr[j + 2] = n.base[j + 2]; }
    pos.needsUpdate = true;
  }

  private buildBall() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const c = cv.getContext('2d')!;
    c.fillStyle = '#d9631f'; c.fillRect(0, 0, 256, 128); for (let i = 0; i < 400; i++) { c.fillStyle = `rgba(80,30,5,${Math.random() * 0.1})`; c.fillRect(Math.random() * 256, Math.random() * 128, 2, 2); }
    c.strokeStyle = '#1e0e06'; c.lineWidth = 3.2; c.beginPath(); c.moveTo(0, 64); c.lineTo(256, 64); c.moveTo(64, 0); c.lineTo(64, 128); c.moveTo(192, 0); c.lineTo(192, 128);
    c.moveTo(0, 22); c.quadraticCurveTo(128, 70, 256, 22); c.moveTo(0, 106); c.quadraticCurveTo(128, 58, 256, 106); c.stroke();
    this.ballTex = new THREE.CanvasTexture(cv); this.ballTex.colorSpace = THREE.SRGBColorSpace; this.ballTex.anisotropy = 4;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.121, 24, 16), new THREE.MeshStandardMaterial({ map: this.ballTex, roughness: 0.55, bumpMap: this.ballTex, bumpScale: 0.6 })); this.ball.castShadow = true; this.scene.add(this.ball);
    const sh = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false })); sh.rotation.x = -Math.PI / 2; this.ballShadow = sh; this.scene.add(sh);
  }

  // ---------------- 球员 ----------------
  private teamPalette(g: LiveGame) {
    const key = `${g.sides[0].team.colors.join()}|${g.sides[1].team.colors.join()}`;
    if (key === this.teamKey) return; this.teamKey = key;
    const [h1, h2] = g.sides[0].team.colors.map(hexNum); const [a1, a2] = g.sides[1].team.colors.map(hexNum);
    // 主队：主色球衣 + 副色描边/短裤；客队：若与主队主色接近，则改穿白色球衣、客队主色描边
    const homeJ = h1, homeS = lum(h1) > 0.55 ? 0x1a1d26 : h1, homeT = h2;
    let awayJ = a1, awayT = a2, awayS = a1;
    if (colorDist(a1, homeJ) < 0.55 || Math.abs(lum(a1) - lum(homeJ)) < 0.12) { awayJ = 0xf3f1ea; awayT = a1; awayS = 0xf3f1ea; }
    else if (colorDist(a2, homeT) < 0.25) awayT = 0xf3f1ea;
    this.sideColors = [[homeJ, homeS, homeT, 0xf2f2f2, h1], [awayJ, awayS, awayT, 0xf2f2f2, a1]];
    for (const pv of this.players.values()) { this.scene.remove(pv.rig.root); pv.rig.dispose(); }
    this.players.clear();
    this.floorTexSet('#' + new THREE.Color(h1).getHexString(), '#' + new THREE.Color(h2).getHexString(), g.sides[0].team.short);
    this.drawLed(g.sides[0].team.short, g.sides[1].team.short);
  }
  /** 显示位置：逻辑位置 + 防重叠偏移（只影响画面，不影响比赛逻辑）。 */
  /** 调试/近景截图用：只显示这一名球员 */
  soloId: string | null = null;
  readonly disp = new Map<string, { x: number; z: number; ox: number; oz: number }>();
  private separate(g: LiveGame, dt: number) {
    const list: LP[] = []; for (const s of g.sides) for (const p of s.court) list.push(p);
    for (const p of list) { let d = this.disp.get(p.id); if (!d) { d = { x: p.x, z: p.y, ox: 0, oz: 0 }; this.disp.set(p.id, d); } const k = Math.exp(-1.6 * dt); d.ox *= k; d.oz *= k; d.x = p.x + d.ox; d.z = p.y + d.oz; }
    const R = 1.25, holder = g.ball.holder;
    for (let it = 0; it < 8; it++) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = this.disp.get(list[i].id)!, b = this.disp.get(list[j].id)!; let dx = a.x - b.x, dz = a.z - b.z; let d = Math.hypot(dx, dz);
      if (d >= R) continue; if (d < 0.02) { dx = ((i * 7 + j) % 5) - 2 || 1; dz = ((i + j * 3) % 5) - 2; d = Math.hypot(dx, dz); }
      const push = (R - d) * 0.5; const wa = list[i] === holder ? 0.35 : 1, wb = list[j] === holder ? 0.35 : 1, ws = wa + wb; const nx = dx / d, nz = dz / d;
      a.ox += nx * push * 2 * wa / ws; a.oz += nz * push * 2 * wa / ws; b.ox -= nx * push * 2 * wb / ws; b.oz -= nz * push * 2 * wb / ws;
      a.x = list[i].x + a.ox; a.z = list[i].y + a.oz; b.x = list[j].x + b.ox; b.z = list[j].y + b.oz;
    }
    for (const p of list) { const d = this.disp.get(p.id)!; const m = Math.hypot(d.ox, d.oz); if (m > 2.6) { d.ox *= 2.6 / m; d.oz *= 2.6 / m; d.x = p.x + d.ox; d.z = p.y + d.oz; } }
  }
  /** 球员头顶/脚下的屏幕坐标（用显示位置，与模型对齐）。 */
  projectPlayer(p: LP, z: number, out: [number, number]): boolean { const d = this.disp.get(p.id); return this.project(d ? d.x : p.x, d ? d.z : p.y, z, out); }
  private viewOf(p: LP): PlayerView {
    let v = this.players.get(p.id); if (v) return v;
    const hs = hash(p.id); const sc = this.sideColors[p.side];
    const build = p.pos === 'C' || p.pos === 'PF' ? 'big' : p.pos === 'PG' || p.pos === 'SG' ? 'guard' : 'wing';
    const spec: AthleteSpec = {
      height: p.h / 100, build, bulk: ((hs >>> 3) % 9) / 4 - 1,
      skin: p.p.look?.skin ?? skinOf(hs), face: p.p.look?.face ?? faceOf(hs), jersey: sc[0], shorts: sc[1], trim: sc[2], shoe: [0xf2f2f2, 0x14161c, 0xff5a3c, 0x3cc4ff, 0xffd23c][(hs >>> 12) % 5], sock: sc[3],
      hair: p.p.look?.hair ?? [1, 1, 2, 2, 0, 3, 4, 5, 2, 1][(hs >>> 5) % 10], hairColor: p.p.look?.hairColor ?? HAIRS[(hs >>> 17) % HAIRS.length], lefty: (hs >>> 9) % 7 === 0, number: p.num,
    };
    const rig = buildAthlete(this.asset, spec); this.scene.add(rig.root);
    const mo = new Motion(rig);
    v = { rig, mo, ps: mo.ps, yaw: p.side === 0 ? 0 : Math.PI, lastX: p.x, lastZ: p.y, ring: null, init: false, vx: 0, vz: 0 };
    this.players.set(p.id, v); return v;
  }
  /** 运球花式轮换：大多数时间普通拍球，偶尔切到背后/胯下增加变化，被盯防逼近时不强求（由调用方决定是否采用）。 */
  private dribStyleFor(hashV: number, t: number): 0 | 1 | 2 | 3 {
    const cyc = Math.floor((t + (hashV % 100) / 10) / 2.6) % 5;
    return cyc === 0 ? 2 : cyc === 1 ? 3 : 0;
  }
  liftOf(p: LP): number {
    if (p.act === 'finish') { const u = Math.min(1, p.actT / Math.max(0.1, p.actDur)); return Math.max(0, Math.sin(Math.PI * Math.max(0, (u - 0.28) / 0.72))) * (p.shotKind === 'dunk' ? 0.95 : 0.62); }
    if (p.act === 'shoot') return p.meter > 0.78 ? Math.min(1, (p.meter - 0.78) / 0.2) * 0.3 : 0;
    if (p.jumpT > 0) return Math.sin((1 - p.jumpT / 0.52) * Math.PI) * 0.55;
    if (p.anim.follow > 0.28) return 0.28 * ((p.anim.follow - 0.28) / 0.22);
    return 0;
  }

  // ---------------- 外部接口 ----------------
  resize(cssW: number, cssH: number) {
    this.w = cssW; this.h = cssH;
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const cap = this.heroPxCap ?? (this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1);
    this.renderer.setPixelRatio(Math.min(dpr, cap) * Court3D.pxScale); this.renderer.setSize(cssW, cssH, false);
    this.camera.aspect = cssW / cssH; this.camera.updateProjectionMatrix(); this.applyViewShift();
  }
  burst(x: number, y: number, z: number, col: string, n = 16, speed = 3) {
    const c = new THREE.Color(col);
    for (let i = 0; i < n && this.partData.length < 250; i++) { const a = Math.random() * 6.283, s = speed * (0.4 + Math.random()); this.partData.push({ p: new THREE.Vector3(x, z, y), v: new THREE.Vector3(Math.cos(a) * s, 1 + Math.random() * s, Math.sin(a) * s * 0.6), t: 0, life: 0.5 + Math.random() * 0.5 }); void c; }
    this.burstCol = c;
  }
  private burstCol = new THREE.Color(0xffffff);
  shake(a: number) { this.shakeAmp = Math.max(this.shakeAmp, a); }
  pulseCrowd(v = 1) { this.crowdPulse = Math.max(this.crowdPulse, v); }
  /** 世界坐标（引擎：x,y,z）→ CSS 像素 */
  project(x: number, y: number, z: number, out: [number, number]): boolean {
    const v = new THREE.Vector3(x, z, y).project(this.camera); out[0] = (v.x * 0.5 + 0.5) * this.w; out[1] = (-v.y * 0.5 + 0.5) * this.h; return v.z < 1;
  }
  /** 画面整体下移一点，让球馆广告屏落在比分牌下面，不被比分牌盖住。 */
  private applyViewShift() { const w = this.w, h = this.h; this.camera.setViewOffset(w, h, 0, -h * (h < 480 ? 0.085 : 0.065), w, h); }
  setQuality(q: Quality) { this.quality = q; }

  draw(g: LiveGame, o: Draw3D, render = true) {
    const dt = Math.min(0.05, Math.max(0.0001, o.dt));
    this.fpsAcc += dt; this.fpsN++; if (this.fpsAcc > 1) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
    this.teamPalette(g);
    const t = o.time;
    const b = g.ball;
    // ---- 球员 ----
    this.separate(g, dt);
    const seen = new Set<string>();
    for (const side of g.sides) for (const p of side.court) {
      seen.add(p.id);
      const v = this.viewOf(p); v.rig.root.visible = !this.soloId || this.soloId === p.id;
      const vx = (p.x - v.lastX) / dt, vz = (p.y - v.lastZ) / dt; v.lastX = p.x; v.lastZ = p.y;
      if (v.init) { v.vx += (vx - v.vx) * (1 - Math.exp(-14 * dt)); v.vz += (vz - v.vz) * (1 - Math.exp(-14 * dt)); } else { v.vx = p.vx; v.vz = p.vy; v.init = true; }
      const sp = Math.hypot(v.vx, v.vz);
      const holder = b.holder === p; const defending = g.off !== p.side;
      const shotInAir = b.mode === 'shot';
      let mode: PoseMode = 'idle';
      if (p.act === 'finish') mode = 'finish'; else if (p.act === 'shoot') mode = 'shoot'; else if (p.act === 'ft' || (g.ft && g.ft.shooter === p)) mode = 'ft'; else if (p.anim.follow > 0) mode = 'shoot';
      else if (p.jumpT > 0) mode = defending && shotInAir ? 'block' : 'jump';
      else if (p.anim.pass > 0) mode = 'pass'; else if (p.anim.swipe > 0) mode = 'swipe';
      else if (p.stun > 0.3) mode = 'fall';
      else if (p.react > 0 && p.act === 'none') mode = 'react';
      else if (holder && o.heroHold?.has(p.id)) mode = 'hold';
      else if (holder && g.phase === 'inbound') mode = 'gather'; else if (holder) mode = 'dribble';
      else if (shotInAir && Math.hypot((b.shot?.tx ?? hoopX(g, p.side)) - p.x, HOOP_Y - p.y) < 4.6) mode = 'board';
      else if (defending && sp < 5.2) mode = sp > 0.15 ? 'defend' : 'defend'; else mode = sp > 0.7 ? 'run' : 'idle';
      if (g.phase === 'ft' && !(g.ft && g.ft.shooter === p)) mode = 'idle';
      // 朝向
      const hx = hoopX(g, p.side);
      let tx = Math.cos(p.face), tz = Math.sin(p.face); let rate = 9;
      if (mode === 'shoot' || mode === 'finish' || mode === 'ft') { tx = hx - p.x; tz = HOOP_Y - p.y; rate = 18; }
      else if (mode === 'block') { const hold = b.holder ?? { x: b.x, y: b.y }; tx = hold.x - p.x; tz = hold.y - p.y; rate = 20; }
      else if (mode === 'board') { const rx = b.shot?.tx ?? hx; tx = rx - p.x; tz = HOOP_Y - p.y; rate = 8; }
      else if (mode === 'defend' || (defending && sp < 1.2)) { const hold = b.holder ?? { x: b.x, y: b.y }; tx = hold.x - p.x; tz = hold.y - p.y; rate = 11; }
      else if (mode === 'idle' && !defending) { tx = (b.holder ?? { x: b.x, y: b.y }).x - p.x; tz = (b.holder ?? { x: b.x, y: b.y }).y - p.y; rate = 6; }
      else if (sp > 0.8) { tx = v.vx; tz = v.vz; rate = 12; }
      const targetYaw = -Math.atan2(tz, tx);
      // 人像舞台「摆拍」姿势（hold）不要靠插值慢慢转过去——预热只画一帧（dt 极小，几乎转不动），
      // 真机上 3D 太慢直接回退时，canvas 上会永久定格这没转到位的半转身画面；直接给目标角度。
      if (mode === 'hold') v.yaw = targetYaw;
      else { let dy = targetYaw - v.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; v.yaw += dy * (1 - Math.exp(-rate * dt)); }
      const dp = this.disp.get(p.id)!; v.rig.root.position.set(dp.x, this.liftOf(p), dp.z); v.rig.root.rotation.set(0, v.yaw, 0); v.rig.root.updateMatrixWorld(true);
      const fx = Math.cos(-v.yaw), fz = Math.sin(-v.yaw);
      const vFwd = v.vx * fx + v.vz * fz, vSide = (v.vx * -fz + v.vz * fx);
      const contested = mode === 'shoot' && p.mark ? Math.max(0, Math.min(1, 1 - (Math.hypot(p.mark.x - p.x, p.mark.y - p.y) - 0.6) / 2.0)) : 0;
      const dribStyle: 0 | 1 | 2 | 3 = mode === 'dribble' ? (p.burst > 0 ? 1 : this.dribStyleFor(hash(p.id), t)) : 0;
      const pin: PoseIn = {
        dt, mode, speed: sp, vFwd, vSide, dist: Math.hypot(dp.x - (v.rig.root.userData.px ?? dp.x), dp.z - (v.rig.root.userData.pz ?? dp.z)), sprint: p.intent.sprint, energy: p.energy,
        meter: g.ft && g.ft.shooter === p ? g.ft.meter : p.act === 'shoot' ? p.meter : p.anim.follow > 0 ? 1.1 : 0,
        finishK: p.act === 'finish' ? p.actT / Math.max(0.1, p.actDur) : 0, dunk: p.shotKind === 'dunk', follow: p.anim.follow, passK: 1 - p.anim.pass / 0.3, swipeK: 1 - p.anim.swipe / 0.3, land: p.anim.land / 0.25,
        jumpK: p.jumpT > 0 ? Math.max(0, Math.min(1, 1 - p.jumpT / 0.52)) : 0, holder, time: t, callPass: p.ai.wantT > 0 || p.intent.callPass, stunned: p.stun > 0, handUp: defending && p.mark && Math.hypot(p.mark.x - p.x, p.mark.y - p.y) < 2.2 ? 1 : 0,
        contested, dribStyle, reactK: p.react > 0 ? Math.min(1, p.react / 0.7) : 0, reactKind: p.reactKind === 'cheer' ? 'cheer' : 'sad',
      };
      v.rig.root.userData.px = dp.x; v.rig.root.userData.pz = dp.z;
      // 朝向球的头部转动
      const look = Math.atan2(b.x - p.x, b.y - p.y); void look;
      v.mo.update(pin);
    }
    for (const [id, v] of this.players) if (!seen.has(id)) v.rig.root.visible = false;
    // ---- 球 ----
    const holder = b.holder; let bx = b.x, by = Math.max(0.121, b.z), bz = b.y;
    if (holder) { const pv = this.players.get(holder.id); if (pv && pv.ps.ballOn) { const w = pv.rig.root.localToWorld(pv.ps.ball.clone()); bx = w.x; by = Math.max(0.121, w.y); bz = w.z; } else { bx = holder.x + holder.fx * 0.35; bz = holder.y + holder.fy * 0.35; by = 0.9; } }
    else if (b.mode === 'dead' && !holder) { by = -5; }
    // 人像舞台静物球（不在任何人手里，摆在地上）：覆盖掉上面按 holder/b.mode 算出来的位置
    if (this.ballWorldOverride) { bx = this.ballWorldOverride.bx; by = this.ballWorldOverride.by; bz = this.ballWorldOverride.bz; }
    this.ball.position.set(bx, by, bz); this.ball.visible = by > -1;
    const mv = this.lastBallPos.distanceTo(this.ball.position); this.ball.rotation.z -= (this.ball.position.x - this.lastBallPos.x) * 5; this.ball.rotation.x += (this.ball.position.z - this.lastBallPos.z) * 5; void mv; this.lastBallPos.copy(this.ball.position);
    this.ballShadow.visible = this.ball.visible;
    this.ballShadow.position.set(bx, 0.01, bz); const sk = Math.max(0.4, 1 - by * 0.12); this.ballShadow.scale.set(sk, sk, sk); (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = this.renderer.shadowMap.enabled ? 0.0 : 0.28 * sk;
    // ---- 环 ----
    const ctlList = [...o.ctlIds].map((id) => this.players.get(id)).filter(Boolean) as PlayerView[];
    if (ctlList[0]) { const pos = ctlList[0].rig.root.position; this.ring.position.set(pos.x, 0.02, pos.z); this.ring.visible = true; this.ring.scale.setScalar(1 + 0.05 * Math.sin(t * 6)); } else this.ring.visible = false;
    const hint = o.passHint ? this.players.get(o.passHint) : null;
    if (hint) { const pos = hint.rig.root.position; this.hintRing.position.set(pos.x, 0.025, pos.z); this.hintRing.visible = true; } else this.hintRing.visible = false;
    // ---- 篮网、粒子、观众 ----
    for (const i of [0, 1]) this.animNet(i, o.netAnim[i] > 0 ? 0.7 - o.netAnim[i] : 9);
    this.updateParticles(dt);
    this.crowdPulse *= Math.pow(0.2, dt); this.crowdBob = 0.15 + Math.min(0.5, Math.abs(g.score[0] - g.score[1]) < 8 ? 0.3 : 0.05);
    if (this.fpsN % 2 === 0) this.updateCrowd(t);
    this.ledTex.offset.x = (t * 0.03) % 1;
    // ---- 镜头 ----
    this.updateCamera(g, dt, o.ctlIds);
    // ---- 渲染 ----
    if (render) this.renderer.render(this.scene, this.camera);
  }

  private updateParticles(dt: number) {
    const n = this.partData.length; const c = this.burstCol;
    for (let i = n - 1; i >= 0; i--) { const p = this.partData[i]; p.t += dt; if (p.t > p.life) { this.partData.splice(i, 1); continue; } p.v.y -= 9 * dt; p.p.addScaledVector(p.v, dt); }
    for (let i = 0; i < 260; i++) {
      const p = this.partData[i]; if (!p) { this.partPos[i * 3 + 1] = -50; continue; }
      const a = 1 - p.t / p.life; this.partPos[i * 3] = p.p.x; this.partPos[i * 3 + 1] = p.p.y; this.partPos[i * 3 + 2] = p.p.z; this.partCol[i * 3] = c.r * a; this.partCol[i * 3 + 1] = c.g * a; this.partCol[i * 3 + 2] = c.b * a;
    }
    (this.parts.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true; (this.parts.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** 调试/回放用：覆盖镜头 */
  camOverride: { px: number; py: number; pz: number; lx: number; ly: number; lz: number; fov?: number } | null = null;
  /** 人像舞台：球不在任何人手里，直接摆在地上当静物（world 坐标，three.js 轴序 x/y/z） */
  ballWorldOverride: { bx: number; by: number; bz: number } | null = null;
  /** 受控球员被镜头裁到画面外时的指向提示（屏幕角度 + 与球的世界距离），供 Hud 画边缘箭头 */
  ctlOffscreen: { ang: number; dist: number } | null = null;
  private scoreCutT = 0;
  private scoreCutCam: { px: number; py: number; pz: number; lx: number; ly: number; lz: number } | null = null;
  /** 进球特写：硬切到篮筐侧后方的中景（膝盖以上到篮筐都在画面里），持续一小段时间后硬切回常规镜头，
   *  模拟转播导播切镜——不像发球镜头那样做平滑过渡。 */
  scoreCut(scorerX: number, scorerY: number, hoopXPos: number) {
    const sideSign = hoopXPos < COURT_L / 2 ? -1 : 1;
    const dx = scorerX - hoopXPos, dy = scorerY - HOOP_Y;
    const spread = Math.hypot(dx, dy);
    // 看点偏向投篮人本身（人是主体，篮筐是背景参照），不取中点——远距离跳投时中点会离两者都很远，
    // 人和篮筐都被推到画面边缘（实测过，参见 samples/roundQ/scorecut-real-0/2.png）。
    const lookX = scorerX * 0.72 + hoopXPos * 0.28;
    const lookY = scorerY * 0.72 + HOOP_Y * 0.28;
    const perpSign = dy >= 0 ? -1 : 1;
    const camDist = Math.min(Math.max(spread, 2.2) * 0.55 + 5.5, 10.5);
    this.scoreCutCam = {
      px: lookX - sideSign * camDist * 0.75, py: 2.2, pz: lookY + perpSign * camDist * 0.55,
      lx: lookX, ly: 2.0, lz: lookY,
    };
    this.scoreCutT = 1.35;
  }
  private updateCamera(g: LiveGame, dt: number, ctlIds: Set<string>) {
    if (this.camOverride) { const c = this.camOverride; this.camera.fov = c.fov ?? 30; this.camera.updateProjectionMatrix(); this.camera.position.set(c.px, c.py, c.pz); this.camera.lookAt(c.lx, c.ly, c.lz); this.ctlOffscreen = null; return; }
    if (this.scoreCutT > 0 && this.scoreCutCam) {
      this.scoreCutT -= dt; const c = this.scoreCutCam;
      this.camera.fov = 28; this.camera.updateProjectionMatrix();
      this.camera.position.set(c.px, c.py, c.pz); this.camera.lookAt(c.lx, c.ly, c.lz);
      this.ctlOffscreen = null; return;
    }
    const b = g.ball; const hold = b.holder;
    const dir = hold ? attackDir(g, hold.side) : 0;
    // 取场上球员的重心做轻微修正，让构图以球员为主
    let cx = 0, n = 0; for (const s of g.sides) for (const p of s.court) { cx += p.x; n++; } cx /= Math.max(1, n);
    let ctl: LP | null = null;
    outer: for (const s of g.sides) for (const p of s.court) if (ctlIds.has(p.id)) { ctl = p; break outer; }
    const small = this.h < 480;
    const aspect = this.camera.aspect; const fov = aspect < 1.3 ? 34 : aspect > 2 ? 30 : 31;
    this.camera.fov = fov; this.camera.updateProjectionMatrix(); this.applyViewShift();
    // 边线/底线发球：发球人常常贴在场边，正常镜头只会跟着发球人和球（此时二者重合），框不住任何接球队友，
    // 上半屏全是看台。发球阶段额外把发球队三个离发球人最近的队友也框进取景范围。
    let extraPts: { x: number; z: number }[] | undefined;
    const isInbound = g.phase === 'inbound' && !!g.inbound?.who;
    if (isInbound) {
      const who = g.inbound!.who!; const mates = g.sides[who.side].court.filter((p) => p !== who && !p.out);
      mates.sort((a, b2) => Math.hypot(a.x - who.x, a.y - who.y) - Math.hypot(b2.x - who.x, b2.y - who.y));
      extraPts = mates.slice(0, 3).map((p) => ({ x: p.x, z: p.y }));
    }
    const r = stepCameraFrame({ camX: this.camX, camZ: this.camZ, zoomW: this.zoomW }, {
      ballX: hold ? hold.x : b.x, ballZ: hold ? hold.y : b.y, ctl: ctl ? { x: ctl.x, z: ctl.y } : null,
      centroidX: cx, attackOffset: dir * 2.4, small, aspect, fov, courtL: COURT_L, dt, extraPts,
    });
    this.camX = r.camX; this.camZ = r.camZ; this.zoomW = r.zoomW;
    const shake = this.shakeAmp > 0.02 ? (Math.random() - 0.5) * this.shakeAmp * 0.14 : 0; this.shakeAmp *= Math.pow(0.02, dt);
    const h = 7.3 + r.dist * 0.12;
    let px = this.camX + shake, py = h, pz = this.camZ + 1.2 + r.dist * 0.96 + shake;
    let lx = this.camX, ly = 0.8, lz = this.camZ;
    // 发球镜头：按发球人+三名最近队友的实际范围直接收紧取景、加大俯角，不走常规的宽距离比例
    // （常规比例是为平视跟拍调的，缩放到发球这种需要的大 dist 时，俯角跟不上，上半屏全是看台）。
    // inboundK 快进慢出，发球传出后平滑回到常规镜头，不是硬切。
    this.inboundK += ((isInbound ? 1 : 0) - this.inboundK) * (1 - Math.exp(-(isInbound ? 7 : 2.2) * dt));
    if (isInbound) {
      const who = g.inbound!.who!; const mates = g.sides[who.side].court.filter((p) => p !== who && !p.out);
      mates.sort((a, b2) => Math.hypot(a.x - who.x, a.y - who.y) - Math.hypot(b2.x - who.x, b2.y - who.y));
      const pts = [who, ...mates.slice(0, 3)];
      let loX = who.x, hiX = who.x, loZ = who.y, hiZ = who.y;
      for (const q of pts) { loX = Math.min(loX, q.x); hiX = Math.max(hiX, q.x); loZ = Math.min(loZ, q.y); hiZ = Math.max(hiZ, q.y); }
      const cx2 = (loX + hiX) / 2, cz2 = (loZ + hiZ) / 2;
      const half = Math.max((hiX - loX) / 2, (hiZ - loZ) / 2, 3.0);
      const d2 = attackDir(g, who.side);
      this.lastInboundCam = { px: cx2 - d2 * (half * 1.5 + 3), py: half * 1.1 + 5.5, pz: cz2, lx: cx2, ly: 0.6, lz: cz2 };
    }
    if (this.inboundK > 0.002 && this.lastInboundCam) {
      const k = this.inboundK, ic = this.lastInboundCam;
      px = px + (ic.px - px) * k; py = py + (ic.py - py) * k; pz = pz + (ic.pz - pz) * k;
      lx = lx + (ic.lx - lx) * k; ly = ly + (ic.ly - ly) * k; lz = lz + (ic.lz - lz) * k;
    }
    this.camera.position.set(px, py, pz); this.camera.lookAt(lx, ly, lz);
    this.key.position.set(this.camX + 9, 22, 15); this.key.target.position.set(this.camX, 0, 7); this.key.target.updateMatrixWorld();
    // 兜底：镜头拉到极限后受控球员仍出画时，给 Hud 一个边缘箭头 + 距离提示
    this.ctlOffscreen = null;
    if (ctl) {
      const pt: [number, number] = [0, 0];
      const infront = this.project(ctl.x, ctl.y, this.liftOf(ctl) + 0.9, pt);
      const margin = 26;
      if (!infront || pt[0] < margin || pt[0] > this.w - margin || pt[1] < margin || pt[1] > this.h - margin) {
        let ddx: number, ddy: number;
        if (infront) { ddx = pt[0] - this.w / 2; ddy = pt[1] - this.h / 2; }
        else { ddx = ctl.x - this.camX; ddy = -(ctl.y - this.camZ); }
        const bx0 = hold ? hold.x : b.x, bz0 = hold ? hold.y : b.y;
        this.ctlOffscreen = { ang: Math.atan2(ddy, ddx), dist: Math.hypot(ctl.x - bx0, ctl.y - bz0) };
      }
    }
  }

  dispose() {
    for (const v of this.players.values()) v.rig.dispose();
    this.renderer.dispose(); this.floorTex?.dispose();
  }
}
