import * as THREE from 'three';

/**
 * 衣物与球鞋：从身体网格上"裁"出球衣、短裤、球袜（沿边精确切口，蒙皮权重沿用身体，随骨骼变形），
 * 球鞋是沿脚长放样的高帮篮球鞋（鞋底、鞋帮、鞋舌）。被衣服盖住的身体三角形会被隐藏，避免穿模。
 * 所有尺寸是原始模型（身高 1.81 米、T 字绑定姿态）里的米。
 */
export interface VInfo { x: number; y: number; z: number; bone: string; n: THREE.Vector3 }
interface RawV { p: THREE.Vector3; n: THREE.Vector3; uv: [number, number]; si: number[]; sw: number[]; bone: string }
export const sstep = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const clamp = THREE.MathUtils.clamp;

/**
 * 依次按 fields（每个 >=0 保留）切出一块；domain 先按骨骼归属筛三角形；shape 变形；reskin 改蒙皮权重。
 * 切口位置用二分法在真实的场函数上求根（不是对顶点值线性插值），所以窄边条、曲线边缘也是连续光滑的。
 */
export function carve(src: THREE.BufferGeometry, bones: THREE.Bone[], domain: (v: VInfo) => boolean, fields: ((v: VInfo) => number)[],
  shape: (v: VInfo, p: THREE.Vector3) => void, reskin?: (v: VInfo, r: { si: number[]; sw: number[] }) => void): THREE.BufferGeometry {
  const pos = src.attributes.position, nor = src.attributes.normal, uv = src.attributes.uv, si = src.attributes.skinIndex, sw = src.attributes.skinWeight;
  const idx = src.index!;
  const V: RawV[] = [];
  for (let i = 0; i < pos.count; i++) {
    let best = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    V.push({ p: new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)), n: new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i)), uv: [uv.getX(i), uv.getY(i)],
      si: [0, 1, 2, 3].map((k) => si.getComponent(i, k)), sw: [0, 1, 2, 3].map((k) => sw.getComponent(i, k)), bone: bones[best]?.name ?? '' });
  }
  const vi = (r: RawV): VInfo => ({ x: r.p.x, y: r.p.y, z: r.p.z, bone: r.bone, n: r.n });
  const dom = V.map((r) => domain(vi(r)));
  let tris: number[] = [];
  for (let t = 0; t < idx.count; t += 3) { const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2); if (dom[a] && dom[b] && dom[c]) tris.push(a, b, c); }
  for (const field of fields) {
    const fv: number[] = []; const F = (i: number) => (fv[i] ??= field(vi(V[i])));
    const edge = new Map<string, number>(); const out: number[] = [];
    const cut = (a: number, b: number) => {          // a 在内（f>=0），b 在外
      const key = a < b ? `${a}_${b}` : `${b}_${a}`; const hit = edge.get(key); if (hit !== undefined) return hit;
      const A = V[a], Bv = V[b]; let lo = 0, hi = 1;     // t=0 在内，t=1 在外
      const tmp: RawV = { p: new THREE.Vector3(), n: A.n, uv: [0, 0], si: A.si, sw: A.sw, bone: A.bone };
      for (let it = 0; it < 12; it++) { const m = (lo + hi) / 2; tmp.p.lerpVectors(A.p, Bv.p, m); tmp.bone = m < 0.5 ? A.bone : Bv.bone; if (field(vi(tmp)) >= 0) lo = m; else hi = m; }
      const t = (lo + hi) / 2; const near = t < 0.5 ? A : Bv;
      const k = V.length; V.push({ p: A.p.clone().lerp(Bv.p, t), n: A.n.clone().lerp(Bv.n, t).normalize(), uv: [A.uv[0] + (Bv.uv[0] - A.uv[0]) * t, A.uv[1] + (Bv.uv[1] - A.uv[1]) * t], si: near.si, sw: near.sw, bone: near.bone });
      edge.set(key, k); return k;
    };
    for (let t = 0; t < tris.length; t += 3) {
      const v = [tris[t], tris[t + 1], tris[t + 2]];
      const ins = v.map((i) => F(i) >= 0); const n = ins.filter(Boolean).length;
      if (n === 0) continue;
      if (n === 3) { out.push(v[0], v[1], v[2]); continue; }
      const odd = n === 1 ? ins.indexOf(true) : ins.indexOf(false);
      const a = v[odd], b = v[(odd + 1) % 3], c = v[(odd + 2) % 3];
      if (n === 1) { const e1 = cut(a, b), e2 = cut(a, c); out.push(a, e1, e2); }
      else { const e1 = cut(b, a), e2 = cut(c, a); out.push(b, c, e2, b, e2, e1); }
    }
    tris = out;
  }
  // 重新编号
  const remap = new Map<number, number>(); const order: number[] = []; const tri: number[] = [];
  for (const i of tris) { let k = remap.get(i); if (k === undefined) { k = order.length; order.push(i); remap.set(i, k); } tri.push(k); }
  const n = order.length;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2), SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4);
  order.forEach((o, k) => {
    const r = V[o]; const v = vi(r); const p = r.p.clone(); shape(v, p);
    P[k * 3] = p.x; P[k * 3 + 1] = p.y; P[k * 3 + 2] = p.z; N[k * 3] = r.n.x; N[k * 3 + 1] = r.n.y; N[k * 3 + 2] = r.n.z;
    UV[k * 2] = r.uv[0]; UV[k * 2 + 1] = r.uv[1];
    const sk = { si: r.si.slice(), sw: r.sw.slice() }; reskin?.(v, sk);
    for (let j = 0; j < 4; j++) { SI[k * 4 + j] = sk.si[j]; SW[k * 4 + j] = sk.sw[j]; }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  g.setIndex(tri); g.computeVertexNormals();
  return g;
}

/** 把三角形各边取中点一分为四：衣物裁切边缘更细、法线外扩更平滑（只用于裁衣服，不用于显示的身体）。 */
export function subdivide(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const idx = src.index!; const attrs = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'] as const;
  const A = attrs.map((n) => src.attributes[n]); const cnt = src.attributes.position.count;
  const extra: number[][] = attrs.map(() => []); const mid = new Map<string, number>(); let n = cnt; const tri: number[] = [];
  const midpoint = (a: number, b: number) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`; let m = mid.get(key); if (m !== undefined) return m;
    m = n++; mid.set(key, m);
    attrs.forEach((name, k) => {
      const at = A[k]; const sz = at.itemSize;
      if (name === 'skinIndex' || name === 'skinWeight') { for (let c = 0; c < sz; c++) extra[k].push(at.getComponent(a, c)); }   // 蒙皮取一端顶点，保证索引与权重配套
      else for (let c = 0; c < sz; c++) extra[k].push((at.getComponent(a, c) + at.getComponent(b, c)) / 2);
    });
    return m;
  };
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2); const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
    tri.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const g = new THREE.BufferGeometry();
  attrs.forEach((name, k) => {
    const at = A[k]; const sz = at.itemSize; const Arr = at.array.constructor as new (n: number) => ArrayLike<number> & { set(a: ArrayLike<number>, o: number): void };
    const out = new Arr(n * sz); out.set(at.array as unknown as ArrayLike<number>, 0); out.set(extra[k], cnt * sz);
    g.setAttribute(name, new THREE.BufferAttribute(out as unknown as ArrayLike<number> as Float32Array, sz));
  });
  g.setIndex(tri); return g;
}

export interface Piece { main: THREE.BufferGeometry; trim: THREE.BufferGeometry | null; covers: (v: VInfo) => boolean }

/** 躯干宽度表：每 2 厘米一档的半宽与前后范围，用来把球衣做成从胸口直垂下来的宽松背心。 */
export interface TorsoTable { w(y: number): number; zf(y: number): number; zb(y: number): number }
export function torsoTable(body: THREE.BufferGeometry, bones: THREE.Bone[]): TorsoTable {
  const Y0 = 0.80, DY = 0.02, N = 44;
  const W = new Array(N).fill(0), ZF = new Array(N).fill(-9), ZB = new Array(N).fill(9);
  const pos = body.attributes.position, si = body.attributes.skinIndex, sw = body.attributes.skinWeight;
  for (let i = 0; i < pos.count; i++) {
    let best = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    const nm = bones[best]?.name ?? ''; if (!/^(spine_0|pelvis|clavicle_|upperarm_|neck_01)/.test(nm)) continue;
    const x = Math.abs(pos.getX(i)), y = pos.getY(i), z = pos.getZ(i); if (x > (nm.startsWith('upperarm') ? 0.19 : 0.24)) continue;
    const b = Math.round((y - Y0) / DY); if (b < 0 || b >= N) continue;
    if (x < 0.15 || !nm.startsWith('upperarm')) { ZF[b] = Math.max(ZF[b], z); ZB[b] = Math.min(ZB[b], z); } if (x < 0.185 && !nm.startsWith('upperarm') && !nm.startsWith('clavicle')) W[b] = Math.max(W[b], x);
  }
  const fill = (a: number[], bad: (v: number) => boolean) => { for (let i = 1; i < N; i++) if (bad(a[i])) a[i] = a[i - 1]; for (let i = N - 2; i >= 0; i--) if (bad(a[i])) a[i] = a[i + 1]; };
  fill(W, (v) => v === 0); fill(ZF, (v) => v < -5); fill(ZB, (v) => v > 5);
  const smooth = (a: number[], f: (x: number, y: number) => number) => { const o = a.slice(); for (let i = 0; i < N; i++) { let v = a[i]; for (let d = -2; d <= 2; d++) { const j = clamp(i + d, 0, N - 1); v = f(v, a[j]); } o[i] = v; } return o; };
  const W2 = smooth(W, Math.max), ZF2 = smooth(ZF, Math.max), ZB2 = smooth(ZB, Math.min);
  W.splice(0, N, ...W2); ZF.splice(0, N, ...ZF2); ZB.splice(0, N, ...ZB2);
  const at = (a: number[], y: number) => { const t = clamp((y - Y0) / DY, 0, N - 1.001); const i = Math.floor(t); return a[i] + (a[i + 1] - a[i]) * (t - i); };
  return { w: (y) => at(W, y), zf: (y) => at(ZF, y), zb: (y) => at(ZB, y) };
}

const TORSO_DOM = (v: VInfo) => !/^(lowerarm|hand|index|middle|ring|pinky|thumb|calf|foot|ball|Head)/.test(v.bone) && Math.abs(v.x) < 0.23;
const idxOf = (bones: THREE.Bone[], n: string) => bones.findIndex((b) => b.name === n);

/** 球衣：宽松的无袖背心，从胸口直垂，下摆塞进短裤；领口抬到锁骨，领口/袖口用等宽的滚边条。 */
export function jerseyPiece(src: THREE.BufferGeometry, bones: THREE.Bone[], tt: TorsoTable): Piece {
  const HEM = 0.985, BAND = 0.014;
  const armholeX = (y: number) => 0.182 - 0.045 * sstep(1.30, 1.50, y);
  // 领口：椭圆，前面最低到锁骨下一点（y≈1.46），后面更高
  const neckE = (x: number, y: number, z: number) => { const depth = 0.04 + 0.05 * sstep(-0.04, 0.05, z); const dy = y < 1.545 ? (1.545 - y) / depth : 0; return Math.sqrt(Math.pow(x / 0.092, 2) + dy * dy); };
  const dNeck = (v: VInfo) => (neckE(v.x, v.y, v.z) - 1) * 0.05;
  const dArm = (v: VInfo) => armholeX(v.y) - Math.abs(v.x);
  const dHem = (v: VInfo) => v.y - HEM;
  const dTop = (v: VInfo) => 1.62 - v.y;
  const body = (v: VInfo) => Math.min(dNeck(v), dArm(v), dHem(v), dTop(v));
  const inner = (v: VInfo) => Math.min(dNeck(v) - BAND, dArm(v) - BAND, dHem(v), dTop(v));
  const Wr = Math.min(tt.w(1.32) * 0.99, 0.185);
  const Dr = (tt.zf(1.32) - tt.zb(1.32)) / 2, zc = (tt.zf(1.32) + tt.zb(1.32)) / 2;
  const shapeBody = (v: VInfo, p: THREE.Vector3) => {
    const y = v.y; const chest = sstep(1.42, 1.30, y);                // 胸口以上贴身，往下从胸口直垂
    const taper = 0.78 + 0.22 * sstep(1.0, 1.3, y);                   // 往下略收，下摆塞进裤腰
    const wd = Wr * taper, dd = Dr * taper;
    const fx = 1 + (clamp(wd / Math.max(0.05, tt.w(y)), 1, 1.3) - 1) * chest, fz = 1 + (clamp(dd / Math.max(0.04, (tt.zf(y) - tt.zb(y)) / 2), 1, 1.3) - 1) * chest;
    p.x *= fx; p.z = zc + (p.z - zc) * fz;
    return 0.010 + 0.006 * chest;
  };
  const shape = (v: VInfo, p: THREE.Vector3) => { const out = shapeBody(v, p); p.x += v.n.x * out; p.z += v.n.z * out; };
  // 滚边：先套用和衣身完全一样的变形（边界顶点位置对齐），再整体多外扩 2~3 毫米，
  // 并在贴近接缝（inner→0，即将过渡回衣身）的一小段向内折一点，盖住衣身的裁切边，不漏缝。
  const shapeTrim = (v: VInfo, p: THREE.Vector3) => {
    const out = shapeBody(v, p);
    const seamT = sstep(0, BAND * 0.6, -inner(v));         // 0=贴近接缝 1=远离接缝（靠近滚边自由边）
    const extra = 0.0028 * seamT - 0.0016 * (1 - seamT);   // 自由边外扩~2.8mm，接缝处反而向内折进一点点
    p.x += v.n.x * (out + extra); p.z += v.n.z * (out + extra);
  };
  const legIdx = new Set(bones.map((b, i) => (/^(thigh_|calf_|foot_)/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const pel = idxOf(bones, 'pelvis');
  // 腋下/袖口原来整段焊死在锁骨上（大臂骨权重 100% 转给锁骨），平时好看，但举手到极限（封盖/扣篮）
  // 身体本身的蒙皮还跟着大臂转，衣服纹丝不动，两者对不上就会裂出一个洞（不是接缝裂纹，是真撕开）。
  // 改成大臂骨留一部分权重（35%）跟手臂走，其余转给锁骨——袖口不会被拽成奇怪的锥形，又不至于完全不跟手。
  const armIdx = new Map<number, number>(); for (const sd of ['l', 'r']) armIdx.set(idxOf(bones, 'upperarm_' + sd), idxOf(bones, 'clavicle_' + sd));
  const ARM_KEEP = 0.6;
  const reskin = (_v: VInfo, r: { si: number[]; sw: number[] }) => {
    for (let k = 0; k < 4; k++) if (legIdx.has(r.si[k])) r.si[k] = pel;
    for (let k = 0; k < 4; k++) {
      const cl = armIdx.get(r.si[k]); if (cl === undefined) continue;
      const give = r.sw[k] * (1 - ARM_KEEP); r.sw[k] -= give;
      let slot = -1; for (let j = 0; j < 4; j++) if (r.si[j] === cl) { slot = j; break; }
      if (slot < 0) for (let j = 0; j < 4; j++) if (r.sw[j] <= 1e-4 && j !== k) { slot = j; break; }
      if (slot >= 0) { r.si[slot] = cl; r.sw[slot] += give; } else r.sw[k] += give;
    }
  };
  return {
    main: carve(src, bones, TORSO_DOM, [inner], shape, reskin),
    // 接缝边（inner==0）要和 main 完全共用同一批顶点/权重：把它放在第一刀上，在原始三角形上直接求根，
    // 不先被 body 这一刀切过——不然滚边很窄时（armholeX 的 BAND 比网格边长还小）两刀会在同一个三角形里
    // 交叉切，各自二分出来的接缝点和权重就对不上，抬手臂一拉就裂出缝隙。
    trim: carve(src, bones, TORSO_DOM, [(v) => -inner(v), body], shapeTrim, reskin),
    covers: (v) => TORSO_DOM(v) && body(v) > 0.03,
  };
}

/** 宽松球裤：腰部一条裤腰带，裤腿向外喇叭状，裤脚一圈等宽的边。 */
export function shortsPiece(src: THREE.BufferGeometry, bones: THREE.Bone[]): Piece {
  const HEM = 0.60, WAIST = 1.048, HB = 0.032, WB = 0.045;
  const domain = (v: VInfo) => /^(pelvis|thigh_|spine_01|calf_)/.test(v.bone);
  const shape = (v: VInfo, p: THREE.Vector3) => {
    // side 在裤裆正中（x=0）平滑过渡，不是硬翻转——否则两侧紧挨着的顶点各用一个相差 0.224
    // 的轴心展开，裤裆中缝会裂出一道锯齿缝（黄色这类浅色短裤最明显）
    const side = sstep(-0.08, 0.08, p.x) * 2 - 1; const cx = side * 0.112, cz = -0.036;
    const t = clamp((0.98 - p.y) / (0.98 - HEM), 0, 1);
    const b = sstep(1.0, 0.90, p.y);                      // 腰部以下才喇叭状展开
    // 中缝附近（|x|<14cm）提前算好：这条缝两侧的顶点各用一个偏向自己那条腿的轴心（cx）展开，
    // 对离中缝很近、离轴心却还很远的顶点来说，展开（flare>1）把它往轴心方向拉，两侧拉的方向不一致，
    // 中间会被拉薄出一条缝，露出里面的身体——缝细，不如裆部那次糊成一整块黑的明显，但同一个成因。
    // 中缝附近干脆不展开（flare 退回 1），避免两侧顶点各往各的轴心走。
    const latFade = sstep(0, 0.14, Math.abs(p.x));
    const flare = 1 + (0.12 + 0.50 * t * t + 0.12 * t) * b * latFade;
    p.x = cx + (p.x - cx) * flare; p.z = cz + (p.z - cz) * (1 + (flare - 1) * 0.97);
    const out = 0.030 * (1 - b) + 0.006 * b;
    // 裤裆正中两侧的原始法线是左右两个相反方向（天然几何折痕），按法线外扩会把两侧往相反方向推开，
    // 挤出一道锯齿缝；中缝附近把法线的左右分量渐隐掉，只留前后外扩，缝隙就平了
    p.x += v.n.x * out * latFade; p.z += v.n.z * out; p.y += v.n.y * 0.004;
  };
  const body = (v: VInfo) => Math.min(v.y - HEM, WAIST - v.y);
  const inner = (v: VInfo) => Math.min(v.y - (HEM + HB), WAIST - WB - v.y);           // 中间的主体；两端各一条边
  const calfIdx = new Map<number, number>(); for (const sd of ['l', 'r']) calfIdx.set(idxOf(bones, 'calf_' + sd), idxOf(bones, 'thigh_' + sd));
  const reskin = (_v: VInfo, r: { si: number[]; sw: number[] }) => { for (let k = 0; k < 4; k++) { const m = calfIdx.get(r.si[k]); if (m !== undefined) r.si[k] = m; } };
  return {
    main: carve(src, bones, domain, [inner], shape, reskin),
    trim: carve(src, bones, domain, [body, (v) => -inner(v)], shape, reskin),
    covers: (v) => domain(v) && body(v) > 0.004,
  };
}

/** 球袜：到小腿中部，上口一圈条纹。 */
export function socksPiece(src: THREE.BufferGeometry, bones: THREE.Bone[]): Piece {
  const TOP = 0.345, SC = TOP - 0.05, SW = 0.011;
  const domain = (v: VInfo) => /^(calf_|foot_)/.test(v.bone);
  const body = (v: VInfo) => Math.min(TOP - v.y, v.y - 0.03);
  const inner = (v: VInfo) => Math.min(body(v), Math.abs(v.y - SC) - SW);
  const shape = (v: VInfo, p: THREE.Vector3) => { p.x += v.n.x * 0.007; p.z += v.n.z * 0.007; };
  return {
    main: carve(src, bones, domain, [inner], shape),
    trim: carve(src, bones, domain, [body, (v) => SW - Math.abs(v.y - SC)], shape),
    covers: (v) => /^calf_/.test(v.bone) && v.y < TOP - 0.012,
  };
}

// ---------------- 球鞋 ----------------
interface Sec { z: number; xc: number; hw: number; yb: number; yt: number }
/** 高帮篮球鞋：鞋底（厚）、鞋帮（高帮）、鞋舌；刚性绑在脚骨上，鞋头一段混合脚掌骨。 */
export function shoeGeometry(bones: THREE.Bone[], side: 'l' | 'r', c: { upper: THREE.Color; sole: THREE.Color; accent: THREE.Color }): THREE.BufferGeometry {
  const sg = side === 'l' ? 1 : -1;
  const iFoot = idxOf(bones, 'foot_' + side), iBall = idxOf(bones, 'ball_' + side);
  const Z0 = -0.178, Z1 = 0.168, NS = 22, NR = 20;
  const pos: number[] = [], col: number[] = [], idx: number[] = [], si: number[] = [], sw: number[] = [];
  const endR = (t: number) => Math.sqrt(Math.max(0.0025, 1 - Math.pow(Math.max(0, 0.08 - t) / 0.08, 2))) * Math.sqrt(Math.max(0.0025, 1 - Math.pow(Math.max(0, t - 0.90) / 0.10, 2)));
  const hwOf = (t: number) => (0.039 + 0.019 * sstep(0.05, 0.62, t)) * (1 - 0.14 * sstep(0.8, 1, t));
  const spring = (t: number) => 0.026 * sstep(0.78, 1.0, t);
  const upperTop = (t: number) => 0.160 - 0.064 * sstep(0.28, 0.46, t) - 0.046 * sstep(0.46, 0.92, t);
  const loft = (secsOf: (t: number) => Sec, t0: number, t1: number, ns: number, colorOf: (t: number, up: number) => THREE.Color, expo = 3.2) => {
    const base = pos.length / 3;
    for (let k = 0; k <= ns; k++) {
      const t = t0 + (t1 - t0) * (k / ns); const s = secsOf(t); const er = k === 0 || k === ns ? 0.04 : endR(t);
      const mid = (s.yt + s.yb) / 2, hh = ((s.yt - s.yb) / 2) * Math.sqrt(er), hw = s.hw * er;
      for (let r = 0; r < NR; r++) {
        const th = (r / NR) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th), e = 2 / expo;
        const x = s.xc + Math.sign(cs) * Math.pow(Math.abs(cs), e) * hw, y = mid + Math.sign(sn) * Math.pow(Math.abs(sn), e) * hh;
        pos.push(sg * x, y, s.z);
        const cc = colorOf(t, (y - s.yb) / Math.max(1e-4, s.yt - s.yb)); col.push(cc.r, cc.g, cc.b);
        const wb = sstep(0.58, 0.78, t); si.push(iFoot, iBall, 0, 0); sw.push(1 - wb, wb, 0, 0);
      }
    }
    for (let k = 0; k < ns; k++) for (let r = 0; r < NR; r++) {
      const a = base + k * NR + r, b = base + k * NR + (r + 1) % NR, cc = base + (k + 1) * NR + r, d = base + (k + 1) * NR + (r + 1) % NR;
      if (sg > 0) idx.push(a, b, cc, b, d, cc); else idx.push(a, cc, b, b, cc, d);
    }
  };
  const zOf = (t: number) => Z0 + (Z1 - Z0) * t;
  // 鞋底：厚，略宽，前掌翘起
  loft((t) => ({ z: zOf(t), xc: 0.131, hw: hwOf(t) + 0.005, yb: -0.026 + spring(t), yt: 0.010 + spring(t) }), 0, 1, NS, () => c.sole, 4);
  // 鞋帮：高帮；脚跟部位用点缀色
  loft((t) => ({ z: zOf(t), xc: 0.131, hw: hwOf(t), yb: 0.004 + spring(t), yt: Math.max(upperTop(t), 0.05 + spring(t)) }), 0, 1, NS, (t, up) => (t < 0.10 && up > 0.45 && up < 0.8 ? c.accent : c.upper));
  // 鞋舌：从鞋口前缘立起，用点缀色
  loft((t) => ({ z: zOf(t), xc: 0.131, hw: 0.021, yb: upperTop(t) - 0.012, yt: upperTop(t) + 0.022 }), 0.30, 0.50, 6, () => c.accent, 2.6);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** 脚部网格整体被鞋盖住，直接隐藏。 */
export const coversFoot = (v: VInfo) => /^(foot_|ball_)/.test(v.bone);

/** 隐藏被盖住的身体三角形（所有顶点都被衣物盖住才隐藏）。 */
export function hideCovered(src: THREE.BufferGeometry, bones: THREE.Bone[], covers: ((v: VInfo) => boolean)[]): THREE.BufferGeometry {
  const pos = src.attributes.position, nor = src.attributes.normal, si = src.attributes.skinIndex, sw = src.attributes.skinWeight; const idx = src.index!;
  const hid: boolean[] = [];
  for (let i = 0; i < pos.count; i++) {
    let best = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    const v: VInfo = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i), bone: bones[best]?.name ?? '', n: new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i)) };
    hid.push(covers.some((f) => f(v)));
  }
  const keep: number[] = [];
  for (let t = 0; t < idx.count; t += 3) { const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2); if (!(hid[a] && hid[b] && hid[c])) keep.push(a, b, c); }
  const g = src.clone(); g.setIndex(keep); return g;
}

/** 独立的号码贴花面片：原来直接在球衣曲面上选三角形投影 UV，低模三角形棱角会把数字边缘切成锯齿、
 * 窄的地方甚至整块缺角（抬高转身角度也只能勉强避开，治标不治本）。改成单独做一块小弯曲面片，
 * 按躯干该高度的宽度/前后轮廓弯曲、贴着球衣表面再往外偏移几毫米，UV 整张铺满，边缘干净，
 * 完全不受人体网格分辨率或转身角度影响。 */
export function numberPanel(front: boolean, tt: TorsoTable, bones: THREE.Bone[]): THREE.BufferGeometry {
  const Y0 = 1.12, Y1 = 1.40, segX = 12, segY = 10;
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let j = 0; j <= segY; j++) {
    const y = Y0 + (Y1 - Y0) * (j / segY);
    const halfW = Math.min(tt.w(y) * 0.85, 0.15);
    const zc = front ? tt.zf(y) : tt.zb(y);
    const outDir = front ? 1 : -1;
    for (let i = 0; i <= segX; i++) {
      const u = i / segX; const x = (u - 0.5) * 2 * halfW;
      const arc = Math.sin(u * Math.PI) * 0.01;      // 浅弧度贴合胸腹曲面，不是死平面贴纸
      // 贴花整体再外扩几毫米（原先 0.008 太贴身，胸口上沿一带会被身体网格本身盖住一点）；
      // 越靠上（锁骨方向，y 越接近 Y1）胸腔收得越快，额外再加一点，不然"2""9"这类数字的上沿
      // 还是会被身体网格吃掉一点
      const topExtra = sstep(1.25, Y1, y) * 0.012;
      const z = zc + outDir * (0.016 + arc + topExtra);
      // CanvasTexture 默认 flipY=true：v=1 对应画布图像第 0 行（图像顶部，字形的"头顶"），
      // v=0 对应画布图像最后一行（图像底部，字形的"下巴"）。j 从 0（人体高度低处）到 segY（高处），
      // 要让字形正着立在身上（高处=字形顶，低处=字形底），得是 v=j/segY，不是 1-j/segY——
      // 之前这里反了，整个数字是上下颠倒的，"2" 倒过来看着像"5"，被误判成"左右镜像"。
      pos.push(x, y, z); uv.push(front ? u : 1 - u, j / segY); nor.push(0, 0, outDir);
    }
  }
  for (let j = 0; j < segY; j++) for (let i = 0; i < segX; i++) {
    const a = j * (segX + 1) + i, b = a + 1, c = a + segX + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // 号码刚性绑在胸椎上：背心随呼吸/摆臂变形时，号码不被拉歪
  const sp = idxOf(bones, 'spine_02'); const n = pos.length / 3;
  const SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { SI[i * 4] = sp; SW[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  return g;
}
