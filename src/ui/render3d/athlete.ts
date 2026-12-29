import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import glbUrl from './assets/athlete.glb?url';
import { carve as _carve, coversFoot, hideCovered, jerseyPiece, numberPanel, shoeGeometry, shortsPiece, socksPiece, subdivide, torsoTable, type Piece } from './garments';
void _carve;

/**
 * 球员人体：Quaternius「Universal Base Characters」男体（CC0）+ 「Universal Animation Library」动作，
 * 见 docs/credits.md。球衣、短裤、球袜、球鞋由代码从身体网格上"裁出来"并外扩，带同一套蒙皮权重，随骨骼变形。
 */
export type Build = 'guard' | 'wing' | 'big';
export interface AthleteSpec {
  height: number;            // 米，3D 里按此缩放
  build: Build;
  bulk: number;              // -1..1 在体型基础上微调肩宽/围度
  skin: number;              // SKIN_TONES 下标（0..7，由浅到深）
  face: { w: number; h: number; d: number; brow: number; browT: number }; // 脸型缩放、眉毛上扬与粗细（0..1）
  jersey: number; shorts: number; trim: number; shoe: number; sock: number; // 0xRRGGBB
  hair: number;              // 0 光头 1 板寸 2 偏分 3 板寸+胡须 4 偏分+胡须 5 光头+胡须
  hairColor: number;
  lefty: boolean;
  number: number;
}
export const SKIN_TONES: { dark: boolean; tint: number }[] = [
  { dark: false, tint: 0xffffff }, { dark: false, tint: 0xf3d3b8 }, { dark: false, tint: 0xe3b289 }, { dark: false, tint: 0xcd9566 },
  { dark: true, tint: 0xf2dccb }, { dark: true, tint: 0xd2ad94 }, { dark: true, tint: 0xb48d74 }, { dark: true, tint: 0x8c6a55 },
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

const numTexCache = new Map<string, THREE.CanvasTexture>();
function numberTexture(n: number, fg: string, edge: string): THREE.CanvasTexture {
  const key = `${n}|${fg}|${edge}`; const hit = numTexCache.get(key); if (hit) return hit;
  const W = 512; const cv = document.createElement('canvas'); cv.width = W; cv.height = W; const c = cv.getContext('2d')!;
  const s = String(n);
  // 两位数字号比个位数小一档，留出描边的余量；画布提到 512px，数字本身现在画在独立的平面贴花上
  // （不再投影到球衣曲面），这里的分辨率只影响清晰度，不会再有边缘被网格棱角切掉的问题。
  const size = s.length > 1 ? 280 : 368;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  c.lineWidth = s.length > 1 ? 28 : 40; c.strokeStyle = edge; c.strokeText(s, W / 2, W / 2 + 16); c.fillStyle = fg; c.fillText(s, W / 2, W / 2 + 16);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; numTexCache.set(key, t); return t;
}

let eyeTexCache: THREE.CanvasTexture | null = null;
/** 原始眼部贴图的眼白范围偏大、正对镜头看着像瞪人；叠一层以虹膜为中心的径向渐变压暗眼白，
 * 虹膜本身不受影响（内圈半径之内不压暗），看起来像有眼睑阴影收着，不用动模型几何。 */
function dimSclera(base: THREE.Texture): THREE.CanvasTexture {
  if (eyeTexCache) return eyeTexCache;
  const img = base.image as HTMLImageElement | HTMLCanvasElement; const w = img.width, h = img.height;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d')!;
  c.drawImage(img, 0, 0);
  const cx = w * 0.51, cy = h * 0.55, r0 = w * 0.2, r1 = w * 0.46;
  const grad = c.createRadialGradient(cx, cy, r0, cx, cy, r1);
  grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(40,24,18,.4)');
  c.globalCompositeOperation = 'multiply'; c.fillStyle = grad; c.beginPath(); c.arc(cx, cy, r1, 0, Math.PI * 2); c.fill();
  c.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; eyeTexCache = t; return t;
}

interface GarmentSet { jersey: Piece; shorts: Piece; socks: Piece; bodyGeo: THREE.BufferGeometry; numF: THREE.BufferGeometry; numB: THREE.BufferGeometry }
const garmentCache = new WeakMap<AthleteAsset, GarmentSet>();
function garmentSet(asset: AthleteAsset, body: THREE.SkinnedMesh, bones: THREE.Bone[]): GarmentSet {
  let g = garmentCache.get(asset); if (g) return g;
  const bg = body.geometry; const tt = torsoTable(bg, bones);
  const fine = subdivide(bg);                      // 裁衣服用细分过的网格，边缘更平滑
  const jersey = jerseyPiece(fine, bones, tt), shorts = shortsPiece(fine, bones), socks = socksPiece(fine, bones);
  g = { jersey, shorts, socks, bodyGeo: hideCovered(bg, bones, [jersey.covers, shorts.covers, socks.covers, coversFoot]), numF: numberPanel(true, tt, bones), numB: numberPanel(false, tt, bones) };
  garmentCache.set(asset, g); return g;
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

  // ---- 脸：脸型缩放、眉毛 ----
  { const f = spec.face; const ax = axisOf('Head', X), ay = axisOf('Head', Y), az = axisOf('Head', Zv); const sv = [1, 1, 1]; sv[ax] = f.w; sv[ay] = f.h; sv[az] = f.d; sc('Head', sv[0], sv[1], sv[2]); }
  { const bm = parts['Eyebrows']; const g = bm.geometry.clone(); bm.geometry = g; const P = g.attributes.position;
    const mean = { l: [0, 0, 0], r: [0, 0, 0] }; for (let i = 0; i < P.count; i++) { const m = P.getX(i) > 0 ? mean.l : mean.r; m[0] += Math.abs(P.getX(i)); m[1] += P.getY(i); m[2]++; }
    const thick = 0.62 + 0.5 * spec.face.browT, tilt = Math.tan((spec.face.brow - 0.5) * 0.9);
    for (let i = 0; i < P.count; i++) { const m = P.getX(i) > 0 ? mean.l : mean.r; const xm = m[0] / m[2], ym = m[1] / m[2]; const ax2 = Math.abs(P.getX(i)); P.setY(i, ym + (P.getY(i) - ym) * thick + tilt * (ax2 - xm)); }
    P.needsUpdate = true; }

  // ---- 材质 ----
  const tone = SKIN_TONES[spec.skin % SKIN_TONES.length];
  const skinMat = (body.material as THREE.MeshStandardMaterial).clone();
  if (tone.dark) skinMat.map = asset.darkMap;
  skinMat.color.setHex(tone.tint); skinMat.envMapIntensity = 0.7;
  body.material = skinMat;
  const hairMat = (parts['hair_buzzed'].material as THREE.MeshStandardMaterial).clone(); hairMat.color.setHex(spec.hairColor); hairMat.roughness = 0.75;
  const browMat = hairMat.clone(); browMat.color.setHex(spec.hairColor).multiplyScalar(0.78);
  parts['Eyebrows'].material = browMat;
  if (parts['Eyes']) { const em = (parts['Eyes'].material as THREE.MeshStandardMaterial).clone(); if (em.map) em.map = dimSclera(em.map); parts['Eyes'].material = em; }
  for (const k of ['hair_buzzed', 'hair_simpleparted', 'hair_beard']) parts[k].material = hairMat;
  const hs = spec.hair;
  const showHair: Record<string, boolean> = { hair_buzzed: hs === 1 || hs === 3, hair_simpleparted: hs === 2 || hs === 4, hair_beard: hs === 3 || hs === 4 || hs === 5 };
  for (const k of Object.keys(showHair)) parts[k].visible = showHair[k];

  // ---- 衣物与球鞋（衣物几何按资源缓存，所有球员共用）----
  const sbones = skeleton.bones;
  const gs = garmentSet(asset, body, sbones);
  body.geometry = gs.bodyGeo;
  const fabric = (c: number, rough = 0.78) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: 0, envMapIntensity: 0.55 });
  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string) => { const m = new THREE.SkinnedMesh(geo, mat); m.name = name; m.bind(skeleton, body!.bindMatrix); m.frustumCulled = false; m.castShadow = true; body!.parent!.add(m); return m; };
  mk(gs.jersey.main, fabric(spec.jersey), 'jersey'); if (gs.jersey.trim) mk(gs.jersey.trim, fabric(spec.trim), 'jerseyTrim');
  mk(gs.shorts.main, fabric(spec.shorts), 'shorts'); if (gs.shorts.trim) mk(gs.shorts.trim, fabric(spec.trim), 'shortsTrim');
  mk(gs.socks.main, fabric(spec.sock, 0.9), 'socks'); if (gs.socks.trim) mk(gs.socks.trim, fabric(spec.trim, 0.9), 'socksTrim');
  const shoeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, envMapIntensity: 0.6 });
  const shoeCols = { upper: new THREE.Color(spec.shoe), sole: new THREE.Color(0xe6e6e6), accent: new THREE.Color(spec.trim) };
  for (const sd of ['l', 'r'] as const) mk(shoeGeometry(sbones, sd, shoeCols), shoeMat, 'shoe_' + sd);
  const jl = lum(spec.jersey), tl = lum(spec.trim);
  const numFg = Math.abs(jl - tl) > 0.25 ? '#' + new THREE.Color(spec.trim).getHexString() : jl > 0.5 ? '#14161c' : '#ffffff';
  const numEdge = lum(parseInt(numFg.slice(1), 16)) > 0.5 ? '#14161c' : '#ffffff';
  // 加一点自发光（跟着字色走，不是纯白光），比赛内灯光弱的角度/低画质下号码也不会显得发暗发灰——
  // 自发光不受场景光照强弱影响，是稳定的下限亮度，不是靠调大灯光去补
  const decMat = () => new THREE.MeshStandardMaterial({ map: numberTexture(spec.number, numFg, numEdge), transparent: true, roughness: 0.8, side: THREE.DoubleSide, emissive: new THREE.Color(numFg), emissiveIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
  if (gs.numF.index!.count > 0) mk(gs.numF, decMat(), 'numF');
  if (gs.numB.index!.count > 0) mk(gs.numB, decMat(), 'numB');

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
    dispose() { mixer.stopAllAction(); for (const n of ['shoe_l', 'shoe_r', 'Eyebrows']) (parts[n] ?? model.getObjectByName(n) as THREE.Mesh | undefined)?.geometry.dispose(); },
  };
}
