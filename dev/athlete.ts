import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Motion, type PoseIn } from '../src/ui/render3d/motion';
import { buildAthlete, loadAthleteAsset, type AthleteSpec, type Athlete } from '../src/ui/render3d/athlete';

const cv = document.getElementById('c') as HTMLCanvasElement;
const W = innerWidth, H = innerHeight;
const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
r.setSize(W, H); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.9; r.shadowMap.enabled = true;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x6b7280);
const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.6;
const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 6, 4); key.castShadow = true; scene.add(key);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0xb98a55, roughness: 0.6 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 100); scene.add(cam);
const asset = await loadAthleteAsset();
const mk = (o: Partial<AthleteSpec>): AthleteSpec => ({ height: 1.98, build: 'wing', bulk: 0, skin: 5, face: { w: 1, h: 1, d: 1, brow: 0.6, browT: 0.5 }, jersey: 0xc8102e, shorts: 0xc8102e, trim: 0xffffff, shoe: 0xf2f2f2, sock: 0xffffff, hair: 1, hairColor: 0x1a1512, lefty: false, number: 23, ...o });
let list: Athlete[] = [];
const win = window as unknown as Record<string, unknown>;
win.setup = (specs: Partial<AthleteSpec>[], spacing = 1.2) => {
  for (const a of list) { scene.remove(a.root); a.dispose(); } list = [];
  specs.forEach((s, i) => { const a = buildAthlete(asset, mk(s)); a.root.position.x = (i - (specs.length - 1) / 2) * spacing; scene.add(a.root); list.push(a); });
};
win.pose = (clip: string, t: number) => { for (const a of list) { a.mixer.stopAllAction(); const act = a.actions[clip]; act.reset().play(); a.mixer.setTime(t); a.model.updateMatrixWorld(true); } };
win.view = (x: number, y: number, z: number, ty = 1, tx = 0, tz = 0, fov = 30) => { cam.fov = fov; cam.updateProjectionMatrix(); cam.position.set(x, y, z); cam.lookAt(tx, ty, tz); };
win.yaw = (a: number) => { for (const p of list) p.root.rotation.y = a; };
win.draw = () => { r.render(scene, cam); return list.length; };
win.A = () => list; win.THREE = THREE;
win.ready = true;
win.measure = (clip: string) => {
  const a = list[0]; a.mixer.stopAllAction(); const act = a.actions[clip]; act.reset().play();
  const d = act.getClip().duration; const N = 60; const out: number[][] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i <= N; i++) { a.mixer.setTime((i / N) * d); a.model.updateMatrixWorld(true); const l: number[] = []; for (const n of ['foot_l', 'foot_r', 'pelvis']) { a.bones[n].getWorldPosition(v); a.root.worldToLocal(v); l.push(v.x, v.y); } out.push(l); }
  // 支撑脚：脚最低的 25% 帧，在这些帧里 x 的平均速度（取负）= 动作的"原地速度"
  const res: Record<string, number> = { dur: d };
  for (const [k, name] of [[0, 'l'], [2, 'r']] as const) {
    const ys = out.map((o) => o[k + 1]); const lo = Math.min(...ys), hi = Math.max(...ys); const thr = lo + (hi - lo) * 0.3; let sum = 0, n = 0;
    for (let i = 0; i < N; i++) if (ys[i] < thr && ys[i + 1] < thr) { sum += -(out[i + 1][k] - out[i][k]) / (d / N); n++; }
    res['speed_' + name] = n ? sum / n : 0; res['footLow_' + name] = lo; res['footHigh_' + name] = hi;
  }
  res.pelvisY = out[0][5]; res.pelvisYmin = Math.min(...out.map((o) => o[5])); res.pelvisYmax = Math.max(...out.map((o) => o[5]));
  return res;
};

let motions: Motion[] = [];
const basePin = (): PoseIn => ({ dt: 1 / 60, mode: 'idle', speed: 0, vFwd: 0, vSide: 0, dist: 0, sprint: false, energy: 1, meter: 0, finishK: 0, dunk: false, follow: 0, passK: 0, swipeK: 0, land: 0, jumpK: 0, holder: false, time: 0, callPass: false, stunned: false, handUp: 0 });
win.motions = () => { motions = list.map((a) => new Motion(a)); return motions.length; };
/** 对所有球员按给定输入跑 secs 秒；沿 +x 前进 speed。 */
win.run = (pin: Partial<PoseIn>, secs: number, lift = 0) => {
  const dt = 1 / 60; const n = Math.round(secs * 60);
  for (let i = 0; i < n; i++) for (let k = 0; k < list.length; k++) {
    const a = list[k], m = motions[k]; const sp = pin.speed ?? 0; a.root.position.x += sp * dt * Math.cos(-a.root.rotation.y); a.root.position.z += sp * dt * Math.sin(-a.root.rotation.y) * 0;
    m.update({ ...basePin(), ...pin, dt, dist: sp * dt, time: i * dt });
    a.root.position.y = lift;
  }
  a_ball();
};
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), new THREE.MeshStandardMaterial({ color: 0xd9692a, roughness: 0.6 })); scene.add(ballMesh);
function a_ball() { const m = motions[0]; if (!m) return; if (m.ps.ballOn) { const w = list[0].root.localToWorld(m.ps.ball.clone()); ballMesh.position.copy(w); ballMesh.visible = true; } else ballMesh.visible = false; }
win.follow = () => { const a = list[0]; win.view((a.root.position.x), 1.3, a.root.position.z + 4.6, 1.0, a.root.position.x, a.root.position.z); };
win.M = () => motions;
import { torsoTable } from '../src/ui/render3d/garments';
win.tt = () => { const a = list[0]; const body = a.model.getObjectByName('SuperHero_Male') as THREE.SkinnedMesh; const t = torsoTable(body.geometry, a.skeleton.bones); const o: number[][] = []; for (let y = 0.9; y <= 1.6; y += 0.05) o.push([+y.toFixed(2), +t.w(y).toFixed(3), +t.zf(y).toFixed(3), +t.zb(y).toFixed(3)]); return JSON.stringify(o); };
