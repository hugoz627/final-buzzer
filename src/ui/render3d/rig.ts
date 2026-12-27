import * as THREE from 'three';

/** 程序化生成的带骨骼蒙皮的篮球运动员模型：全部由代码生成，没有任何外部素材。 */
export interface RigSpec {
  height: number;      // 米
  build: number;       // 体型系数 0.9–1.15
  skin: number; jersey: number; shorts: number; trim: number; shoe: number; sock: number;
  hair: number;        // 0 短发 1 爆炸头 2 光头 3 发带 4 扎辫
  hairColor: number;
  lefty: boolean;
  number: number;
}
export interface Dims {
  H: number; hip: number; thigh: number; shin: number; ankle: number; upper: number; fore: number; shoulderY: number; shoulderZ: number; head: number; hipZ: number;
}
export interface Rig {
  root: THREE.Group; mesh: THREE.SkinnedMesh; bones: Record<string, THREE.Bone>; dims: Dims; spec: RigSpec;
  dispose(): void;
}

type V3 = [number, number, number];
interface Sec { c: V3; rx: number; rz: number; col: number; w: [number, number][] }

class Builder {
  pos: number[] = []; col: number[] = []; idx: number[] = []; si: number[] = []; sw: number[] = [];
  private pushV(p: V3, c: THREE.Color, w: [number, number][]) {
    this.pos.push(...p); this.col.push(c.r, c.g, c.b);
    const ws = w.slice(0, 4); while (ws.length < 4) ws.push([0, 0]);
    const tot = ws.reduce((a, b) => a + b[1], 0) || 1;
    for (const [b, x] of ws) { this.si.push(b); this.sw.push(x / tot); }
    return this.pos.length / 3 - 1;
  }
  /** 水平截面放样（躯干/四肢）：每个截面是 XZ 平面上的椭圆环。相邻截面同位置可制造硬色边。 */
  loft(secs: Sec[], seg = 14, capTop = false, capBottom = false) {
    const rings: number[][] = [];
    for (const s of secs) {
      const ring: number[] = []; const c = new THREE.Color(s.col);
      for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; ring.push(this.pushV([s.c[0] + Math.cos(a) * s.rx, s.c[1], s.c[2] + Math.sin(a) * s.rz], c, s.w)); }
      rings.push(ring);
    }
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < seg; i++) {
      const a = rings[k][i], b = rings[k][(i + 1) % seg], c2 = rings[k + 1][i], d = rings[k + 1][(i + 1) % seg];
      this.idx.push(a, c2, b, b, c2, d);
    }
    const cap = (si: number, up: boolean) => { const s = secs[si]; const cc = this.pushV(s.c, new THREE.Color(s.col), s.w); const r = rings[si]; for (let i = 0; i < seg; i++) { const a = r[i], b = r[(i + 1) % seg]; if (up) this.idx.push(cc, b, a); else this.idx.push(cc, a, b); } };
    if (capTop) cap(secs.length - 1, true); if (capBottom) cap(0, false);
  }
  ellipsoid(c: V3, r: V3, col: number, w: [number, number][], seg = 12, rings = 8) {
    const cc = new THREE.Color(col); const base = this.pos.length / 3;
    for (let j = 0; j <= rings; j++) { const v = (j / rings) * Math.PI; for (let i = 0; i <= seg; i++) { const u = (i / seg) * Math.PI * 2; this.pushV([c[0] + Math.cos(u) * Math.sin(v) * r[0], c[1] + Math.cos(v) * r[1], c[2] + Math.sin(u) * Math.sin(v) * r[2]], cc, w); } }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = base + j * (seg + 1) + i, b = a + 1, c2 = a + seg + 1, d = c2 + 1; this.idx.push(a, b, c2, b, d, c2); }
  }
  /** 沿 X 方向拉长的鞋 */
  shoe(c: V3, len: number, w: number, hgt: number, col: number, sole: number, bone: number) {
    this.ellipsoid([c[0] + len * 0.18, c[1] + hgt * 0.1, c[2]], [len * 0.5, hgt * 0.5, w * 0.5], col, [[bone, 1]], 14, 8);
    this.ellipsoid([c[0] + len * 0.2, c[1] - hgt * 0.32, c[2]], [len * 0.52, hgt * 0.22, w * 0.5], sole, [[bone, 1]], 14, 6);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx); g.computeVertexNormals();
    return g;
  }
}

export const BONE_NAMES = ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'] as const;
export type BoneName = (typeof BONE_NAMES)[number];

export function dimsFor(height: number): Dims {
  const H = height;
  return { H, hip: H * 0.53, thigh: H * 0.245, shin: H * 0.245, ankle: H * 0.04, upper: H * 0.17, fore: H * 0.145, shoulderY: H * 0.815, shoulderZ: H * 0.14, head: H * 0.93, hipZ: H * 0.065 };
}

let numTexCache = new Map<string, THREE.CanvasTexture>();
export function numberTexture(num: number, fg: string, bg: string): THREE.CanvasTexture {
  const key = `${num}|${fg}|${bg}`; const hit = numTexCache.get(key); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const c = cv.getContext('2d')!;
  c.clearRect(0, 0, 128, 128); c.font = '900 92px system-ui, "Arial Black", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.lineWidth = 12; c.strokeStyle = bg; c.lineJoin = 'round'; c.strokeText(String(num), 64, 70); c.fillStyle = fg; c.fillText(String(num), 64, 70);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; numTexCache.set(key, t); return t;
}

export function buildRig(spec: RigSpec): Rig {
  const d = dimsFor(spec.height); const H = d.H; const B = spec.build;
  const bones: Record<string, THREE.Bone> = {};
  const mk = (n: BoneName, parent: THREE.Object3D | null, p: V3): THREE.Bone => { const b = new THREE.Bone(); b.name = n; b.position.set(...p); if (parent) parent.add(b); bones[n] = b; return b; };
  const root = new THREE.Group();
  const bRoot = mk('root', root, [0, 0, 0]);
  const hips = mk('hips', bRoot, [0, d.hip, 0]);
  const spine = mk('spine', hips, [0, H * 0.06, 0]);
  const chest = mk('chest', spine, [0, H * 0.1, 0]);
  const neck = mk('neck', chest, [0, H * 0.155, 0]);
  mk('head', neck, [0, H * 0.075, 0]);
  const sY = d.shoulderY - (d.hip + H * 0.16);
  for (const [sd, z] of [['R', 1], ['L', -1]] as const) {
    const arm = mk(`arm${sd}` as BoneName, chest, [0, sY, z * d.shoulderZ * B]);
    const fore = mk(`fore${sd}` as BoneName, arm, [0, -d.upper, 0]);
    mk(`hand${sd}` as BoneName, fore, [0, -d.fore, 0]);
    const th = mk(`thigh${sd}` as BoneName, hips, [0, 0, z * d.hipZ * B]);
    const sh = mk(`shin${sd}` as BoneName, th, [0, -d.thigh, 0]);
    mk(`foot${sd}` as BoneName, sh, [0, -d.shin, 0]);
  }
  const names = [...BONE_NAMES]; const I = (n: BoneName) => names.indexOf(n);
  const b = new Builder();
  const S = spec.skin, J = spec.jersey, SH = spec.shorts, T = spec.trim;
  const abs = { hip: d.hip, knee: d.hip - d.thigh, ankle: d.ankle };
  // ---- 腿 ----
  for (const [sd, z] of [['R', 1], ['L', -1]] as const) {
    const zc = z * d.hipZ * B; const th = I(`thigh${sd}` as BoneName), sh = I(`shin${sd}` as BoneName), ft = I(`foot${sd}` as BoneName), hp = I('hips');
    const rT = H * 0.075 * B, rK = H * 0.052 * B, rC = H * 0.056 * B, rA = H * 0.033 * B;
    const y = (f: number) => H * f;
    b.loft([
      { c: [0, y(0.545), zc], rx: rT * 0.98, rz: rT * 1.0, col: SH, w: [[hp, 0.5], [th, 0.5]] },
      { c: [0, y(0.50), zc], rx: rT * 1.02, rz: rT * 1.0, col: SH, w: [[th, 0.85], [hp, 0.15]] },
      { c: [0, y(0.42), zc], rx: rT * 1.0, rz: rT * 0.96, col: SH, w: [[th, 1]] },
      { c: [0, y(0.355), zc], rx: rT * 1.0, rz: rT * 0.98, col: SH, w: [[th, 1]] },
      { c: [0, y(0.35), zc], rx: rT * 1.02, rz: rT * 1.0, col: T, w: [[th, 1]] },
      { c: [0, y(0.343), zc], rx: rT * 1.02, rz: rT * 1.0, col: T, w: [[th, 1]] },
      { c: [0, y(0.34), zc], rx: rT * 0.98, rz: rT * 0.95, col: S, w: [[th, 1]] },
      { c: [0, y(0.30), zc], rx: rK * 1.06, rz: rK, col: S, w: [[th, 0.7], [sh, 0.3]] },
      { c: [0, abs.knee, zc], rx: rK * 1.05, rz: rK * 0.98, col: S, w: [[th, 0.5], [sh, 0.5]] },
      { c: [0, y(0.255), zc], rx: rC * 1.0, rz: rC * 0.95, col: S, w: [[sh, 0.85], [th, 0.15]] },
      { c: [0, y(0.20), zc], rx: rC * 1.08, rz: rC * 1.0, col: S, w: [[sh, 1]] },
      { c: [0, y(0.13), zc], rx: rA * 1.25, rz: rA * 1.2, col: S, w: [[sh, 1]] },
      { c: [0, y(0.115), zc], rx: rA * 1.3, rz: rA * 1.25, col: spec.sock, w: [[sh, 1]] },
      { c: [0, y(0.06), zc], rx: rA * 1.15, rz: rA * 1.1, col: spec.sock, w: [[sh, 0.6], [ft, 0.4]] },
      { c: [0, y(0.04), zc], rx: rA * 1.2, rz: rA * 1.15, col: spec.sock, w: [[ft, 1]] },
    ], 12, false, false);
    b.shoe([H * 0.01, y(0.022), zc], H * 0.17, H * 0.075 * B, H * 0.05, spec.shoe, 0xe8e8e8, ft);
  }
  // ---- 躯干 + 颈 ----
  const tz = (f: number) => H * f * B; const ch = I('chest'), sp = I('spine'), hp = I('hips'), nk = I('neck');
  b.loft([
    { c: [0, H * 0.505, 0], rx: tz(0.075), rz: tz(0.092), col: SH, w: [[hp, 1]] },
    { c: [0, H * 0.56, 0], rx: tz(0.083), rz: tz(0.098), col: SH, w: [[hp, 0.8], [sp, 0.2]] },
    { c: [0, H * 0.595, 0], rx: tz(0.082), rz: tz(0.098), col: SH, w: [[hp, 0.5], [sp, 0.5]] },
    { c: [0, H * 0.598, 0], rx: tz(0.085), rz: tz(0.1), col: T, w: [[hp, 0.5], [sp, 0.5]] },
    { c: [0, H * 0.606, 0], rx: tz(0.085), rz: tz(0.1), col: T, w: [[hp, 0.5], [sp, 0.5]] },
    { c: [0, H * 0.61, 0], rx: tz(0.074), rz: tz(0.09), col: J, w: [[hp, 0.3], [sp, 0.7]] },
    { c: [0, H * 0.66, 0], rx: tz(0.072), rz: tz(0.1), col: J, w: [[sp, 0.7], [ch, 0.3]] },
    { c: [0, H * 0.72, 0], rx: tz(0.076), rz: tz(0.128), col: J, w: [[sp, 0.2], [ch, 0.8]] },
    { c: [0, H * 0.775, 0], rx: tz(0.075), rz: tz(0.158), col: J, w: [[ch, 1]] },
    { c: [0, H * 0.815, 0], rx: tz(0.076), rz: tz(0.14), col: J, w: [[ch, 1]] },
    { c: [0, H * 0.828, 0], rx: tz(0.05), rz: tz(0.085), col: J, w: [[ch, 0.8], [nk, 0.2]] },
    { c: [0, H * 0.832, 0], rx: tz(0.042), rz: tz(0.062), col: T, w: [[ch, 0.6], [nk, 0.4]] },
    { c: [0, H * 0.838, 0], rx: tz(0.036), rz: tz(0.042), col: S, w: [[nk, 1]] },
    { c: [0, H * 0.875, 0], rx: tz(0.032), rz: tz(0.036), col: S, w: [[nk, 0.5], [I('head'), 0.5]] },
  ], 16, false, true);
  // ---- 手臂 ----
  for (const [sd, z] of [['R', 1], ['L', -1]] as const) {
    const zc = z * d.shoulderZ * B; const ar = I(`arm${sd}` as BoneName), fo = I(`fore${sd}` as BoneName), hd = I(`hand${sd}` as BoneName);
    const sy = d.shoulderY; const rU = H * 0.04 * B, rF = H * 0.032 * B, rW = H * 0.021;
    b.ellipsoid([0, sy - H * 0.005, zc * 1.02], [H * 0.05 * B, H * 0.055, H * 0.05 * B], S, [[ar, 0.8], [I('chest'), 0.2]], 12, 8);
    b.loft([
      { c: [0, sy - H * 0.02, zc], rx: rU * 1.1, rz: rU * 1.1, col: S, w: [[ar, 0.85], [I('chest'), 0.15]] },
      { c: [0, sy - d.upper * 0.5, zc], rx: rU * 1.08, rz: rU * 1.0, col: S, w: [[ar, 1]] },
      { c: [0, sy - d.upper, zc], rx: rU * 0.82, rz: rU * 0.8, col: S, w: [[ar, 0.5], [fo, 0.5]] },
      { c: [0, sy - d.upper - d.fore * 0.35, zc], rx: rF * 1.05, rz: rF, col: S, w: [[fo, 1]] },
      { c: [0, sy - d.upper - d.fore * 0.9, zc], rx: rW * 1.2, rz: rW * 1.2, col: S, w: [[fo, 0.85], [hd, 0.15]] },
      { c: [0, sy - d.upper - d.fore * 0.96, zc], rx: rW * 1.5, rz: rW * 1.5, col: T, w: [[fo, 0.5], [hd, 0.5]] },
      { c: [0, sy - d.upper - d.fore * 1.04, zc], rx: rW * 1.5, rz: rW * 1.5, col: T, w: [[hd, 1]] },
      { c: [0, sy - d.upper - d.fore * 1.06, zc], rx: rW * 1.15, rz: rW * 1.15, col: S, w: [[hd, 1]] },
    ], 10, false, false);
    b.ellipsoid([0, sy - d.upper - d.fore - H * 0.045, zc], [H * 0.02, H * 0.04, H * 0.027], S, [[hd, 1]], 10, 8);
  }
  // ---- 头 ----
  const hd = I('head'); const hy = d.head; const skinShade = new THREE.Color(S).multiplyScalar(0.86).getHex();
  b.ellipsoid([H * 0.004, hy, 0], [H * 0.064, H * 0.074, H * 0.052], S, [[hd, 1]], 16, 12);
  b.ellipsoid([H * 0.052, hy - H * 0.004, 0], [H * 0.012, H * 0.016, H * 0.012], skinShade, [[hd, 1]], 8, 6);        // 鼻
  for (const z of [-1, 1]) {
    b.ellipsoid([H * 0.048, hy + H * 0.012, z * H * 0.02], [H * 0.006, H * 0.006, H * 0.01], 0x1a1412, [[hd, 1]], 6, 5);   // 眼
    b.ellipsoid([H * 0.044, hy + H * 0.03, z * H * 0.021], [H * 0.006, H * 0.003, H * 0.014], 0x201814, [[hd, 1]], 6, 4);  // 眉
    b.ellipsoid([H * 0.0, hy - H * 0.004, z * H * 0.046], [H * 0.01, H * 0.018, H * 0.006], skinShade, [[hd, 1]], 6, 5);   // 耳
  }
  b.ellipsoid([H * 0.044, hy - H * 0.034, 0], [H * 0.008, H * 0.003, H * 0.02], 0x7a3a34, [[hd, 1]], 6, 4);              // 嘴
  const hc = spec.hairColor;
  if (spec.hair === 0 || spec.hair === 3 || spec.hair === 4) b.ellipsoid([-H * 0.006, hy + H * 0.012, 0], [H * 0.06, H * 0.062, H * 0.051], hc, [[hd, 1]], 14, 10);
  if (spec.hair === 1) b.ellipsoid([-H * 0.008, hy + H * 0.014, 0], [H * 0.084, H * 0.086, H * 0.082], hc, [[hd, 1]], 14, 10);
  if (spec.hair === 4) { b.ellipsoid([-H * 0.07, hy + H * 0.008, 0], [H * 0.024, H * 0.03, H * 0.024], hc, [[hd, 1]], 10, 8); b.ellipsoid([-H * 0.085, hy - H * 0.02, 0], [H * 0.014, H * 0.03, H * 0.014], hc, [[hd, 1]], 8, 6); }
  if (spec.hair === 3) b.loft([{ c: [H * 0.0, hy + H * 0.026, 0], rx: H * 0.062, rz: H * 0.053, col: T, w: [[hd, 1]] }, { c: [H * 0.0, hy + H * 0.045, 0], rx: H * 0.062, rz: H * 0.053, col: T, w: [[hd, 1]] }], 16, false, false);

  const geo = b.build();
  const list = names.map((n) => bones[n]);
  const skeleton = new THREE.Skeleton(list);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.0 });
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.add(bRoot); root.add(mesh); root.updateMatrixWorld(true);
  mesh.bind(skeleton); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = false;
  // 球衣号码（胸前与背后）
  const tex = numberTexture(spec.number, '#' + new THREE.Color(spec.trim).getHexString(), '#' + new THREE.Color(spec.jersey).multiplyScalar(0.6).getHexString());
  const numMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const q = H * 0.12;
  for (const sgn of [1, -1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(q, q), numMat);
    m.position.set(sgn * (tz(0.088) + 0.004), H * 0.7 - (d.hip + H * 0.16), 0); m.rotation.y = sgn > 0 ? Math.PI / 2 : -Math.PI / 2; chest.add(m);
    // 板面在前胸或后背
  }
  return {
    root, mesh, bones, dims: d, spec,
    dispose() { geo.dispose(); mat.dispose(); numMat.dispose(); },
  };
}
