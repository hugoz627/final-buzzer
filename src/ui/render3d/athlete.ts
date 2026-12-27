import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import glbUrl from './assets/athlete.glb?url';

/**
 * 球员人体：Quaternius「Universal Base Characters」男体（CC0）+ 「Universal Animation Library」动作，
 * 见 docs/credits.md。球衣、短裤、球袜、球鞋由代码从身体网格上"裁出来"并外扩，带同一套蒙皮权重，随骨骼变形。
 */
export type Build = 'guard' | 'wing' | 'big';
export interface AthleteSpec {
  height: number;            // 米，3D 里按此缩放
  build: Build;
  bulk: number;              // -1..1 在体型基础上微调肩宽/围度
  skin: number;              // SKIN_TONES 下标
  jersey: number; shorts: number; trim: number; shoe: number; sock: number; // 0xRRGGBB
  hair: number;              // 0 光头 1 板寸 2 偏分 3 板寸+胡须 4 偏分+胡须
  hairColor: number;
  lefty: boolean;
  number: number;
}
export const SKIN_TONES: { dark: boolean; tint: number }[] = [
  { dark: false, tint: 0xffffff }, { dark: false, tint: 0xf0c9a8 }, { dark: false, tint: 0xd9a37a },
  { dark: true, tint: 0xffffff }, { dark: true, tint: 0xc9a089 }, { dark: true, tint: 0x9a7a66 },
];
export type ClipName = 'A_TPose' | 'Idle_Loop' | 'Walk_Loop' | 'Jog_Fwd_Loop' | 'Sprint_Loop' | 'Jump_Start' | 'Jump_Loop' | 'Jump_Land' | 'Crouch_Idle_Loop' | 'Crouch_Fwd_Loop' | 'Hit_Chest';

export interface AthleteAsset { scene: THREE.Group; clips: THREE.AnimationClip[]; darkMap: THREE.Texture }
let assetPromise: Promise<AthleteAsset> | null = null;
export function loadAthleteAsset(): Promise<AthleteAsset> {
  assetPromise ??= (async () => {
    const buf = await (await fetch(glbUrl)).arrayBuffer();
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; });
    const ref = gltf.scene.getObjectByName('dark_ref') as THREE.Mesh;
    const darkMap = (ref.material as THREE.MeshStandardMaterial).map!; ref.removeFromParent();
    return { scene: gltf.scene, clips: gltf.animations, darkMap };
  })();
  return assetPromise;
}

const BODY_H = 1.81;                 // 原始模型身高（米）
export interface Dims { H: number; thigh: number; calf: number; upper: number; fore: number; hipY: number; shoulderY: number; scale: number }
export interface Athlete {
  root: THREE.Group; model: THREE.Group; bones: Record<string, THREE.Bone>; skeleton: THREE.Skeleton;
  mixer: THREE.AnimationMixer; actions: Record<string, THREE.AnimationAction>;
  /** 绑定姿态（T 字）下各骨骼的世界朝向（相对 model），用于"让手/脚保持某个朝向" */
  restQ: Map<string, THREE.Quaternion>; restPos: Map<string, THREE.Vector3>;
  dims: Dims; spec: AthleteSpec; handPose: Map<string, THREE.Quaternion>;
  dispose(): void;
}

// ---------------- 衣物：从身体网格裁出 ----------------
interface VInfo { x: number; y: number; z: number; bone: string; n: THREE.Vector3 }
interface RawV { p: THREE.Vector3; n: THREE.Vector3; uv: [number, number]; si: number[]; sw: number[]; bone: string }
const sstep = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * 从身体网格裁一块衣物：domain 先按骨骼归属筛三角形，再用连续的 field（>=0 保留）精确切边（沿边插值出新顶点，边缘光滑），
 * 最后 shape 外扩/变形，color 给顶点上色。蒙皮权重沿用身体，所以随骨骼变形。
 */
function carve(src: THREE.BufferGeometry, bones: THREE.Bone[], domain: (v: VInfo) => boolean, field: (v: VInfo) => number,
  shape: (v: VInfo, p: THREE.Vector3) => void, color: (v: VInfo) => THREE.Color, reskin?: (v: VInfo, r: { si: number[]; sw: number[] }) => void): THREE.BufferGeometry {
  const pos = src.attributes.position, nor = src.attributes.normal, uv = src.attributes.uv, si = src.attributes.skinIndex, sw = src.attributes.skinWeight;
  const idx = src.index!;
  const raw: RawV[] = [];
  const mkRaw = (i: number): RawV => {
    let best = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    return { p: new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)), n: new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i)), uv: [uv.getX(i), uv.getY(i)],
      si: [0, 1, 2, 3].map((k) => si.getComponent(i, k)), sw: [0, 1, 2, 3].map((k) => sw.getComponent(i, k)), bone: bones[best]?.name ?? '' };
  };
  const base: RawV[] = []; for (let i = 0; i < pos.count; i++) base.push(mkRaw(i));
  const vi = (r: RawV): VInfo => ({ x: r.p.x, y: r.p.y, z: r.p.z, bone: r.bone, n: r.n });
  const infos = base.map(vi);
  const f = infos.map((v) => field(v));
  const newIndex = new Map<number, number>(); const edgeIdx = new Map<string, number>(); const tri: number[] = [];
  const useV = (i: number) => { let k = newIndex.get(i); if (k === undefined) { k = raw.length; raw.push(base[i]); newIndex.set(i, k); } return k; };
  const cut = (a: number, b: number) => { // a 在内，b 在外
    const key = a < b ? `${a}_${b}` : `${b}_${a}`; let k = edgeIdx.get(key); if (k !== undefined) return k;
    const t = f[a] / (f[a] - f[b]); const A = base[a], Bv = base[b]; const near = t < 0.5 ? A : Bv;
    k = raw.length; raw.push({ p: A.p.clone().lerp(Bv.p, t), n: A.n.clone().lerp(Bv.n, t).normalize(), uv: [A.uv[0] + (Bv.uv[0] - A.uv[0]) * t, A.uv[1] + (Bv.uv[1] - A.uv[1]) * t], si: near.si, sw: near.sw, bone: near.bone });
    edgeIdx.set(key, k); return k;
  };
  const dom = infos.map((v) => domain(v));
  for (let t = 0; t < idx.count; t += 3) {
    const v = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
    if (!(dom[v[0]] && dom[v[1]] && dom[v[2]])) continue;
    const ins = v.map((i) => f[i] >= 0); const n = ins.filter(Boolean).length;
    if (n === 0) continue;
    if (n === 3) { tri.push(useV(v[0]), useV(v[1]), useV(v[2])); continue; }
    // 旋转使得第 0 个顶点是"孤立的那个"（n==1 时是内点；n==2 时是外点）
    const odd = n === 1 ? ins.indexOf(true) : ins.indexOf(false);
    const a = v[odd], b = v[(odd + 1) % 3], c = v[(odd + 2) % 3];
    if (n === 1) { const e1 = cut(a, b), e2 = cut(a, c); tri.push(useV(a), e1, e2); }
    else { const e1 = cut(b, a), e2 = cut(c, a); const ub = useV(b), uc = useV(c); tri.push(ub, uc, e2, ub, e2, e1); }
  }
  const n = raw.length;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2), SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4), C = new Float32Array(n * 3);
  raw.forEach((r, k) => {
    const v = vi(r); const p = r.p.clone(); shape(v, p);
    P[k * 3] = p.x; P[k * 3 + 1] = p.y; P[k * 3 + 2] = p.z; N[k * 3] = r.n.x; N[k * 3 + 1] = r.n.y; N[k * 3 + 2] = r.n.z;
    UV[k * 2] = r.uv[0]; UV[k * 2 + 1] = r.uv[1];
    const sk = { si: r.si.slice(), sw: r.sw.slice() }; reskin?.(v, sk);
    for (let j = 0; j < 4; j++) { SI[k * 4 + j] = sk.si[j]; SW[k * 4 + j] = sk.sw[j]; }
    const c = color(v); C[k * 3] = c.r; C[k * 3 + 1] = c.g; C[k * 3 + 2] = c.b;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setIndex(tri); g.computeVertexNormals();
  return g;
}

interface Garment { main: THREE.BufferGeometry; trim: THREE.BufferGeometry }
const ONE = new THREE.Color(1, 1, 1);
const plain = () => ONE;
/** 球衣：无袖背心，下摆盖住球裤腰。 */
function jerseyGeo(src: THREE.BufferGeometry, bones: THREE.Bone[]): Garment {
  const hemY = (x: number) => 0.915 + 0.012 * Math.pow(Math.abs(x) / 0.2, 2);
  const armholeX = (y: number) => 0.186 - 0.04 * sstep(1.30, 1.50, y);
  const neck = (x: number, y: number, z: number) => { const depth = 0.045 + 0.11 * sstep(-0.05, 0.05, z); const dy = y < 1.545 ? (1.545 - y) / depth : 0; return Math.pow(x / 0.095, 2) + dy * dy - 1; };
  const domain = (v: VInfo) => !/^(lowerarm|hand|index|middle|ring|pinky|thumb|calf|foot|ball|Head)/.test(v.bone) && Math.abs(v.x) < 0.23;
  const shape = (v: VInfo, p: THREE.Vector3) => {
    const t = THREE.MathUtils.clamp((1.32 - v.y) / 0.40, 0, 1);          // 越往下越松
    const out = 0.018 + 0.018 * t;
    p.x += v.n.x * out; p.z += v.n.z * out;
    p.x *= 1 + 0.04 * t; p.z = (p.z + 0.03) * (1 + 0.04 * t) - 0.03;
  };
  const body = (v: VInfo) => Math.min(v.y - hemY(v.x), armholeX(v.y) - Math.abs(v.x), 1.62 - v.y, neck(v.x, v.y, v.z) * 0.05);
  // 滚边：下摆、袖笼、领口各一条窄带（按同一个场再切一次，与主体共用蒙皮）
  const band = (v: VInfo) => {
    const e = hemY(v.x);
    void e;
    const ah = Math.min(Math.abs(v.x) - (armholeX(v.y) - 0.026), armholeX(v.y) - Math.abs(v.x), v.y - 1.20);
    const nk = Math.min(neck(v.x, v.y, v.z), 0.34 - neck(v.x, v.y, v.z)) * 0.05;
    return Math.min(Math.max(ah, nk), body(v));
  };
  const grow = (v: VInfo, p: THREE.Vector3) => { shape(v, p); p.x += v.n.x * 0.008; p.z += v.n.z * 0.008; };
  // 球衣下摆不跟大腿走：大腿权重的顶点改绑到骨盆，下摆随骨盆摆动
  const pel = bones.findIndex((b) => b.name === 'pelvis');
  const legIdx = new Set(bones.map((b, i) => (/^(thigh_|calf_|foot_)/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const armMap = new Map<number, number>(); for (const sd of ['l', 'r']) armMap.set(bones.findIndex((b) => b.name === 'upperarm_' + sd), bones.findIndex((b) => b.name === 'clavicle_' + sd));
  const reskin = (_v: VInfo, r: { si: number[]; sw: number[] }) => { for (let k = 0; k < 4; k++) { if (legIdx.has(r.si[k])) r.si[k] = pel; const m = armMap.get(r.si[k]); if (m !== undefined) r.si[k] = m; } };
  return { main: carve(src, bones, domain, body, shape, plain, reskin), trim: carve(src, bones, domain, band, grow, plain, reskin) };
}
/** 宽松球裤：向外喇叭状，下摆在膝上。 */
function shortsGeo(src: THREE.BufferGeometry, bones: THREE.Bone[]): Garment {
  const HEM = 0.60, WAIST = 1.045;
  const domain = (v: VInfo) => /^(pelvis|thigh_|spine_01|calf_)/.test(v.bone);
  const shape = (v: VInfo, p: THREE.Vector3) => {
    const side = p.x >= 0 ? 1 : -1; const cx = side * 0.112, cz = -0.036;
    const t = THREE.MathUtils.clamp((0.98 - p.y) / (0.98 - HEM), 0, 1);       // 越往下越松
    const flare = 1.12 + 0.50 * t * t + 0.12 * t;
    if (p.y < 1.0) { p.x = cx + (p.x - cx) * flare; p.z = cz + (p.z - cz) * (flare * 0.97); } else { p.x += v.n.x * 0.016; p.z += v.n.z * 0.016; }
    p.y += v.n.y * 0.004;
  };
  const body = (v: VInfo) => Math.min(v.y - HEM, WAIST - v.y);
  const band = (v: VInfo) => Math.min(Math.min(v.y - HEM, HEM + 0.04 - v.y), body(v));
  const grow = (v: VInfo, p: THREE.Vector3) => { shape(v, p); p.x += v.n.x * 0.012; p.z += v.n.z * 0.012; };
  return { main: carve(src, bones, domain, body, shape, plain), trim: carve(src, bones, domain, band, grow, plain) };
}
function socksGeo(src: THREE.BufferGeometry, bones: THREE.Bone[]): Garment {
  const TOP = 0.34;
  const domain = (v: VInfo) => /^calf_/.test(v.bone);
  const shape = (v: VInfo, p: THREE.Vector3) => { p.x += v.n.x * 0.007; p.z += v.n.z * 0.007; p.y += v.n.y * 0.004; };
  const body = (v: VInfo) => TOP - v.y;
  const band = (v: VInfo) => Math.min(Math.min(v.y - (TOP - 0.06), TOP - 0.035 - v.y), body(v));
  const grow = (v: VInfo, p: THREE.Vector3) => { shape(v, p); p.x += v.n.x * 0.008; p.z += v.n.z * 0.008; };
  return { main: carve(src, bones, domain, body, shape, plain), trim: carve(src, bones, domain, band, grow, plain) };
}
/** 球鞋：沿脚长放样的中高帮鞋（鞋底白色、鞋面上色），刚性绑在脚骨上，鞋头一段混合脚掌骨。 */
function shoeGeo(bones: THREE.Bone[], side: 'l' | 'r', upper: THREE.Color, sole: THREE.Color): THREE.BufferGeometry {
  const sg = side === 'l' ? 1 : -1;
  const iFoot = bones.findIndex((b) => b.name === 'foot_' + side), iBall = bones.findIndex((b) => b.name === 'ball_' + side);
  const Z0 = -0.175, Z1 = 0.16, NS = 16, NR = 20;
  const sec = (t: number) => {
    const z = Z0 + (Z1 - Z0) * t;
    const taperHeel = sstep(0, 0.12, t), taperToe = 1 - sstep(0.80, 1.0, t);
    const endR = Math.sqrt(Math.max(0.02, 1 - Math.pow(Math.max(0, 0.09 - t) / 0.09, 2))) * Math.sqrt(Math.max(0.02, 1 - Math.pow(Math.max(0, t - 0.91) / 0.09, 2)));
    const hw = endR * (0.046 + 0.020 * sstep(0.1, 0.55, t)) * Math.pow(Math.min(taperHeel, taperToe) * 0.9 + 0.1, 0.55) * (1 - 0.18 * sstep(0.65, 1, t));
    const bottom = -0.022 + 0.022 * sstep(0.78, 1.0, t);
    const collar = 0.150 - 0.05 * sstep(0.18, 0.42, t);                // 鞋口/鞋舌高度
    const top = collar - 0.075 * sstep(0.40, 0.95, t) - 0.02 * sstep(0.9, 1, t);
    return { z, hw, bottom, top: Math.max(top, bottom + 0.045), xc: 0.131 };
  };
  const pos: number[] = [], col: number[] = [], idx: number[] = [], si: number[] = [], sw: number[] = [];
  for (let k = 0; k <= NS; k++) {
    const t = k / NS; const c = sec(t); const mid = (c.top + c.bottom) / 2, hh = (c.top - c.bottom) / 2;
    for (let r = 0; r < NR; r++) {
      const th = (r / NR) * Math.PI * 2; const cs = Math.cos(th), sn = Math.sin(th);
      const e = 2 / 3.2; const x = c.xc + sg * 0 + Math.sign(cs) * Math.pow(Math.abs(cs), e) * c.hw, y = mid + Math.sign(sn) * Math.pow(Math.abs(sn), e) * hh;
      const cap = k === 0 || k === NS ? 0.12 : 1;
      pos.push(sg * (c.xc + (x - c.xc) * cap), mid + (y - mid) * cap, c.z);
      const isSole = y < c.bottom + 0.034; const cc = isSole ? sole : upper; col.push(cc.r, cc.g, cc.b);
      const wBall = sstep(0.02, 0.10, c.z - 0.055); si.push(iFoot, iBall, 0, 0); sw.push(1 - wBall, wBall, 0, 0);
    }
  }
  for (let k = 0; k < NS; k++) for (let r = 0; r < NR; r++) {
    const a = k * NR + r, b = k * NR + (r + 1) % NR, c = (k + 1) * NR + r, d = (k + 1) * NR + (r + 1) % NR;
    if (sg > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** 号码贴花：取球衣前胸/后背的三角形，平面投影 UV。 */
function numberDecal(jersey: THREE.BufferGeometry, front: boolean): THREE.BufferGeometry {
  const pos = jersey.attributes.position, idx = jersey.index!;
  const keep: number[] = [];
  for (let t = 0; t < idx.count; t += 3) {
    let ok = true;
    for (let k = 0; k < 3; k++) { const i = idx.getX(t + k); const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const nz = jersey.attributes.normal.getZ(i); if (!(Math.abs(x) < 0.15 && y > 1.12 && y < 1.46 && (front ? z > -0.02 && nz > 0.2 : z < -0.02 && nz < -0.2))) ok = false; }
    if (ok) keep.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
  }
  const g = jersey.clone(); g.setIndex(keep);
  const P = g.attributes.position, UV = g.attributes.uv;
  for (let i = 0; i < P.count; i++) UV.setXY(i, 0.5 + (front ? 1 : -1) * P.getX(i) / 0.30, (P.getY(i) - 1.10) / 0.36);
  return g;
}

const numTexCache = new Map<string, THREE.CanvasTexture>();
function numberTexture(n: number, fg: string, edge: string): THREE.CanvasTexture {
  const key = `${n}|${fg}|${edge}`; const hit = numTexCache.get(key); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const c = cv.getContext('2d')!;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '900 92px "Arial Black", Impact, sans-serif';
  c.lineWidth = 10; c.strokeStyle = edge; c.strokeText(String(n), 64, 68); c.fillStyle = fg; c.fillText(String(n), 64, 68);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; numTexCache.set(key, t); return t;
}

const lum = (c: number) => { const col = new THREE.Color(c); return 0.2126 * col.r + 0.7152 * col.g + 0.0722 * col.b; };
const BUILDS: Record<Build, { lat: number; sag: number; arm: number; leg: number; limbT: number; armT: number; shoulderIn: number; head: number }> = {
  guard: { lat: 0.84, sag: 0.90, arm: 1.07, leg: 1.09, limbT: 0.88, armT: 0.80, shoulderIn: 0.034, head: 0.97 },
  wing: { lat: 0.89, sag: 0.93, arm: 1.07, leg: 1.07, limbT: 0.92, armT: 0.86, shoulderIn: 0.026, head: 0.98 },
  big: { lat: 0.97, sag: 0.99, arm: 1.06, leg: 1.04, limbT: 1.00, armT: 0.97, shoulderIn: 0.012, head: 1.0 },
};

export function buildAthlete(asset: AthleteAsset, spec: AthleteSpec): Athlete {
  const model = cloneSkinned(asset.scene) as THREE.Group;
  const root = new THREE.Group(); root.add(model);
  model.rotation.y = Math.PI / 2;                       // 模型 +Z（前）→ 引擎 +X
  const scale = spec.height / BODY_H; model.scale.setScalar(scale);
  const bones: Record<string, THREE.Bone> = {}; let body: THREE.SkinnedMesh | null = null; const parts: Record<string, THREE.SkinnedMesh> = {};
  model.traverse((o) => { if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone; if ((o as THREE.SkinnedMesh).isSkinnedMesh) { parts[o.name] = o as THREE.SkinnedMesh; } });
  body = parts['SuperHero_Male'];
  const skeleton = body.skeleton;
  model.updateMatrixWorld(true);
  // 绑定姿态记录
  const restQ = new Map<string, THREE.Quaternion>(), restPos = new Map<string, THREE.Vector3>();
  const mInv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const tmpM = new THREE.Matrix4(), tp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts = new THREE.Vector3();
  for (const [name, b] of Object.entries(bones)) { tmpM.multiplyMatrices(mInv, b.matrixWorld); tmpM.decompose(tp, tq, ts); restQ.set(name, tq.clone()); restPos.set(name, tp.clone().multiplyScalar(scale)); }

  // 手型：A_TPose 里的手指放松姿态
  const handPose = new Map<string, THREE.Quaternion>();
  const tclip = asset.clips.find((c) => c.name === 'A_TPose');
  if (tclip) for (const tr of tclip.tracks) { const m = /^(.*)\.quaternion$/.exec(tr.name); if (m && /^(index|middle|pinky|ring|thumb)_/.test(m[1])) handPose.set(m[1], new THREE.Quaternion().fromArray(tr.values, 0)); }

  for (const [n, q] of handPose) bones[n]?.quaternion.copy(q);

  // ---- 体型 ----
  const B = BUILDS[spec.build]; const bulk = 1 + spec.bulk * 0.05;
  const sc = (n: string, x: number, y: number, z: number) => { const b = bones[n]; if (b) b.scale.set(b.scale.x * x, b.scale.y * y, b.scale.z * z); };
  // 骨骼局部轴：在 T 字绑定姿态下，哪条局部轴对应世界 X / Y / Z
  const axisOf = (n: string, world: THREE.Vector3) => { const q = restQ.get(n)!.clone().invert(); const l = world.clone().applyQuaternion(q); const a = [Math.abs(l.x), Math.abs(l.y), Math.abs(l.z)]; return a.indexOf(Math.max(...a)); };
  const vec3 = (ax: number, a: number, others: number) => { const r = [others, others, others]; r[ax] = a; return r as [number, number, number]; };
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Zv = new THREE.Vector3(0, 0, 1);
  // 躯干：左右收窄、前后略薄；头不受影响
  for (const n of ['spine_02', 'spine_03']) { const ax = axisOf(n, X), az = axisOf(n, Zv); const s = [1, 1, 1]; s[ax] *= Math.pow(B.lat * bulk, n === 'spine_02' ? 0.5 : 0.5); s[az] *= Math.pow(B.sag, 0.5); sc(n, s[0], s[1], s[2]); }
  { const n = 'spine_03'; const ax = axisOf(n, X), az = axisOf(n, Zv); const s = [1, 1, 1]; s[ax] = 1 / (Math.pow(B.lat * bulk, 1) * 0.0 + Math.pow(B.lat * bulk, 1)); s[az] = 1 / B.sag; for (const h of ['neck_01']) { const hb = bones[h]; hb.scale.set(s[0] * B.head, s[1] * B.head, s[2] * B.head); } }
  // 肩：把上臂根部往里挪
  for (const side of ['l', 'r']) { const ua = bones['upperarm_' + side]; const sg = side === 'l' ? 1 : -1; const ax = axisOf('clavicle_' + side, X); const sh = B.shoulderIn / scale; const p = ua.position; const arr = [p.x, p.y, p.z]; const sign = Math.sign(arr[ax]) || 1; arr[ax] -= sign * sh * (sg > 0 ? 1 : 1); ua.position.set(arr[0], arr[1], arr[2]); }
  // 手臂、腿：加长并略收细
  for (const side of ['l', 'r']) {
    const ua = bones['upperarm_' + side]; { const al = axisOf('upperarm_' + side, X); sc('upperarm_' + side, ...vec3(al, B.arm, B.armT * bulk)); void ua; }
    const th = 'thigh_' + side; { const al = axisOf(th, Y); sc(th, ...vec3(al, B.leg, B.limbT * bulk)); }
  }

  // ---- 材质 ----
  const tone = SKIN_TONES[spec.skin % SKIN_TONES.length];
  const skinMat = (body.material as THREE.MeshStandardMaterial).clone();
  if (tone.dark) skinMat.map = asset.darkMap;
  skinMat.color.setHex(tone.tint); skinMat.envMapIntensity = 0.7;
  body.material = skinMat;
  const hairMat = (parts['hair_buzzed'].material as THREE.MeshStandardMaterial).clone(); hairMat.color.setHex(spec.hairColor); hairMat.map = hairMat.map; hairMat.roughness = 0.75;
  const browMat = hairMat.clone(); browMat.color.setHex(spec.hairColor).multiplyScalar(0.7);
  parts['Eyebrows'].material = browMat;
  for (const k of ['hair_buzzed', 'hair_simpleparted', 'hair_beard']) parts[k].material = hairMat;
  const showHair: Record<string, boolean> = { hair_buzzed: spec.hair === 1 || spec.hair === 3, hair_simpleparted: spec.hair === 2 || spec.hair === 4, hair_beard: spec.hair === 3 || spec.hair === 4 };
  for (const k of Object.keys(showHair)) parts[k].visible = showHair[k];

  // ---- 衣物 ----
  const sbones = skeleton.bones;
  const fabric = (c: number, rough = 0.78, off = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: 0, envMapIntensity: 0.55, polygonOffset: off !== 0, polygonOffsetFactor: off, polygonOffsetUnits: off });
  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string) => { const m = new THREE.SkinnedMesh(geo, mat); m.name = name; m.bind(skeleton, body!.bindMatrix); m.frustumCulled = false; m.castShadow = true; body!.parent!.add(m); return m; };
  const bg = body.geometry;
  const gJ = jerseyGeo(bg, sbones), gS = shortsGeo(bg, sbones), gK = socksGeo(bg, sbones);
  mk(gJ.main, fabric(spec.jersey), 'jersey');
  mk(gS.main, fabric(spec.shorts), 'shorts'); mk(gS.trim, fabric(spec.trim, 0.78, -3), 'shortsTrim');
  mk(gK.main, fabric(spec.sock, 0.9), 'socks'); mk(gK.trim, fabric(spec.trim, 0.9, -3), 'socksTrim');
  const shoeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, envMapIntensity: 0.6 });
  for (const sd of ['l', 'r'] as const) mk(shoeGeo(sbones, sd, new THREE.Color(spec.shoe), new THREE.Color(0xf4f4f4)), shoeMat, 'shoe_' + sd);
  const jl = lum(spec.jersey), tl = lum(spec.trim);
  const numFg = Math.abs(jl - tl) > 0.25 ? '#' + new THREE.Color(spec.trim).getHexString() : jl > 0.5 ? '#14161c' : '#ffffff';
  const numEdge = lum(parseInt(numFg.slice(1), 16)) > 0.5 ? '#14161c' : '#ffffff';
  const decMat = () => new THREE.MeshStandardMaterial({ map: numberTexture(spec.number, numFg, numEdge), transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
  const dF = numberDecal(gJ.main, true), dB = numberDecal(gJ.main, false);
  if (dF.index!.count > 0) mk(dF, decMat(), 'numF');
  if (dB.index!.count > 0) mk(dB, decMat(), 'numB');

  const mixer = new THREE.AnimationMixer(model);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const c of asset.clips) { const a = mixer.clipAction(c); actions[c.name] = a; }
  const dims: Dims = {
    H: spec.height, scale,
    thigh: bones['calf_l'].getWorldPosition(new THREE.Vector3()).distanceTo(bones['thigh_l'].getWorldPosition(new THREE.Vector3())),
    calf: bones['foot_l'].getWorldPosition(new THREE.Vector3()).distanceTo(bones['calf_l'].getWorldPosition(new THREE.Vector3())),
    upper: bones['lowerarm_l'].getWorldPosition(new THREE.Vector3()).distanceTo(bones['upperarm_l'].getWorldPosition(new THREE.Vector3())),
    fore: bones['hand_l'].getWorldPosition(new THREE.Vector3()).distanceTo(bones['lowerarm_l'].getWorldPosition(new THREE.Vector3())),
    hipY: bones['pelvis'].getWorldPosition(new THREE.Vector3()).y, shoulderY: bones['upperarm_l'].getWorldPosition(new THREE.Vector3()).y,
  };
  model.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  return {
    root, model, bones, skeleton, mixer, actions, restQ, restPos, dims, spec, handPose,
    dispose() { mixer.stopAllAction(); model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); } }); },
  };
}
