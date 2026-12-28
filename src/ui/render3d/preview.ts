import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Pos } from '../../core/constants';
import type { Look } from '../../core/types';
import { buildAthlete, type Athlete, type AthleteAsset, type AthleteSpec } from './athlete';
import { Motion, type PoseIn } from './motion';

/** 单个球员的 3D 预览（生涯球员创建页用）：站姿，可转动，改外貌实时更新。 */
export interface PreviewInput { look: Look; pos: Pos; height: number; strong: number; number: number; jersey: number; trim: number }
const IDLE: PoseIn = { dt: 1 / 60, mode: 'idle', speed: 0, vFwd: 0, vSide: 0, dist: 0, sprint: false, energy: 1, meter: 0, finishK: 0, dunk: false, follow: 0, passK: 0, swipeK: 0, land: 0, jumpK: 0, holder: false, time: 0, callPass: false, stunned: false, handUp: 0, contested: 0, dribStyle: 0, reactK: 0, reactKind: 'cheer' };

export class AthletePreview {
  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  private ath: Athlete | null = null; private mo: Motion | null = null; private yaw = -0.5; private raf = 0; private dead = false; private last = performance.now();
  private drag: { x: number; yaw: number } | null = null;
  private spin = true;
  /** 关掉自动转动并定住一个朝向（球队总览样张用：固定在一个好看的角度，不是一直转）。 */
  setSpin(v: boolean) { this.spin = v; }
  setYaw(v: number) { this.yaw = v; if (this.ath) this.ath.root.rotation.y = v; }
  constructor(canvas: HTMLCanvasElement, private asset: AthleteAsset) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.9; this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(0x1b2030);
    const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.7; pm.dispose();
    const key = new THREE.DirectionalLight(0xffffff, 2.0); key.position.set(3, 5, 4); this.scene.add(key);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 40), new THREE.MeshStandardMaterial({ color: 0xb98a55, roughness: 0.6 })); floor.rotation.x = -Math.PI / 2; this.scene.add(floor);
    canvas.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, yaw: this.yaw }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (this.drag) this.yaw = this.drag.yaw + (e.clientX - this.drag.x) * 0.012; });
    canvas.addEventListener('pointerup', () => { this.drag = null; });
    this.raf = requestAnimationFrame(this.frame);
  }
  set(i: PreviewInput) {
    if (this.ath) { this.scene.remove(this.ath.root); this.ath.dispose(); }
    const spec: AthleteSpec = {
      height: i.height / 100, build: i.pos === 'C' || i.pos === 'PF' ? 'big' : i.pos === 'PG' || i.pos === 'SG' ? 'guard' : 'wing', bulk: i.strong, skin: i.look.skin, face: i.look.face,
      jersey: i.jersey, shorts: i.jersey, trim: i.trim, shoe: 0xf2f2f2, sock: 0xf2f2f2, hair: i.look.hair, hairColor: i.look.hairColor, lefty: false, number: i.number,
    };
    this.ath = buildAthlete(this.asset, spec); this.mo = new Motion(this.ath); this.scene.add(this.ath.root);
    const h = spec.height; this.camera.position.set(0, h * 0.62, h * 2.9); this.camera.lookAt(0, h * 0.5, 0);
  }
  resize(w: number, h: number) { this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  private frame = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    if (!this.drag && this.spin) this.yaw += dt * 0.25;
    if (this.ath && this.mo) { this.ath.root.rotation.y = this.yaw; this.mo.update({ ...IDLE, dt, time: now / 1000 }); }
    this.renderer.render(this.scene, this.camera);
  };
  dispose() { this.dead = true; cancelAnimationFrame(this.raf); this.ath?.dispose(); this.renderer.dispose(); }
}
