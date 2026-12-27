import * as THREE from 'three';
import type { Rig } from './rig';

export type PoseMode = 'idle' | 'run' | 'defend' | 'dribble' | 'shoot' | 'finish' | 'jump' | 'pass' | 'swipe' | 'ft' | 'gather';
export interface PoseIn {
  dt: number; mode: PoseMode; speed: number; vFwd: number; vSide: number; dist: number; sprint: boolean; energy: number;
  meter: number; finishK: number; dunk: boolean; follow: number; passK: number; swipeK: number; land: number; jumpK: number;
  holder: boolean; time: number; callPass: boolean; stunned: boolean; handUp: number;
  /** 球相对脚底的位置（模型空间，仅在 shoot/pass/ft 之外使用） */
  rimDir: THREE.Vector3; // 模型空间中篮筐方向（单位向量，水平）
}
export interface PoseState {
  phase: number; bounce: number; foot: THREE.Vector3[]; hand: THREE.Vector3[]; hipsY: number; hipsX: number;
  crouch: number; lean: number; twist: number; tilt: number; headYaw: number; headPitch: number; init: boolean;
  ball: THREE.Vector3; ballOn: boolean;
}
export const newPoseState = (): PoseState => ({ phase: 0, bounce: 0, foot: [new THREE.Vector3(), new THREE.Vector3()], hand: [new THREE.Vector3(), new THREE.Vector3()], hipsY: 0.9, hipsX: 0, crouch: 0, lean: 0, twist: 0, tilt: 0, headYaw: 0, headPitch: 0, init: false, ball: new THREE.Vector3(), ballOn: false });

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
const dampV = (a: THREE.Vector3, b: THREE.Vector3, k: number, dt: number) => { const f = 1 - Math.exp(-k * dt); a.x += (b.x - a.x) * f; a.y += (b.y - a.y) * f; a.z += (b.z - a.z) * f; };
const sm = (x: number) => x * x * (3 - 2 * x);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);

/** 两段骨骼 IK：返回上段与下段在模型空间中的单位方向。 */
function solve(S: THREE.Vector3, T: THREE.Vector3, L1: number, L2: number, pole: THREE.Vector3, outA: THREE.Vector3, outF: THREE.Vector3) {
  _a.copy(T).sub(S); let d = _a.length(); const dmax = (L1 + L2) * 0.999, dmin = Math.abs(L1 - L2) + 0.02;
  d = clamp(d, dmin, dmax); _a.normalize();
  const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1); const sinA = Math.sqrt(1 - cosA * cosA);
  _b.copy(pole).addScaledVector(_a, -pole.dot(_a)); if (_b.lengthSq() < 1e-6) _b.set(0, 0, 1); _b.normalize();
  outA.copy(_a).multiplyScalar(cosA).addScaledVector(_b, sinA);
  _c.copy(S).addScaledVector(outA, L1);               // 肘/膝
  outF.copy(S).addScaledVector(_a, d).sub(_c).normalize();
}

/** 让骨骼的 -Y 轴指向（世界空间）方向 dir。 */
function aim(bone: THREE.Bone, dirWorld: THREE.Vector3) {
  _q.setFromUnitVectors(DOWN, dirWorld);
  bone.parent!.getWorldQuaternion(_q2).invert();
  bone.quaternion.copy(_q2.multiply(_q));
}

export function applyPose(rig: Rig, ps: PoseState, p: PoseIn) {
  const { bones: B, dims: d, root } = rig; const H = d.H; const dt = Math.min(0.05, p.dt);
  const lefty = rig.spec.lefty ? -1 : 1;
  const domI = lefty > 0 ? 0 : 1;           // 0 = R, 1 = L（惯用手索引）
  const legReach = (d.thigh + d.shin) * 0.985;
  const A = clamp(p.speed / 6.4, 0, 1);
  const stride = 1.55 + 0.36 * clamp(p.speed, 0, 8.5);                      // 一个完整步态周期的长度（米）
  const Xamp = stride / (2 * Math.PI) * 0.62;
  if (p.mode === 'run' || p.mode === 'dribble' || p.mode === 'defend' || p.mode === 'idle') {
    const dir = p.mode === 'defend' && Math.abs(p.vSide) > Math.abs(p.vFwd) ? 1 : (p.vFwd >= -0.3 ? 1 : -1);
    ps.phase += (p.dist * dir) / (stride / (2 * Math.PI));
  }
  const ph = ps.phase;
  // -------- 目标姿态 --------
  let crouch = 0.0, lean = 0.04 + 0.16 * A, twist = 0, tilt = 0, hy = 0;
  let headPitch = 0;
  const footT = [new THREE.Vector3(), new THREE.Vector3()]; const handT = [new THREE.Vector3(), new THREE.Vector3()];
  const hipZ = d.hipZ * rig.spec.build;
  const ank = d.ankle;
  const gaitFoot = (i: number, amp: number, lift: number, spread: number) => {
    const phi = ph + (i === 0 ? 0 : Math.PI); const c = Math.cos(phi), s = Math.sin(phi);
    footT[i].set(amp * c + H * 0.02, ank + Math.max(0, -s) * lift * (0.6 + 0.4 * c * c) + (s < 0 ? 0 : 0), (i === 0 ? 1 : -1) * (hipZ + spread));
  };
  let ballTarget: THREE.Vector3 | null = null;
  ps.ballOn = false;
  const swing = Math.sin(ph) * A;
  const armRun = (i: number) => { const sg = (i === 0 ? 1 : -1); const s = Math.sin(ph + (i === 0 ? 0 : Math.PI)); return new THREE.Vector3(-s * H * 0.2 * (0.35 + A) + H * 0.03, -H * (0.2 - 0.045 * A - 0.03 * Math.abs(s) * A), sg * H * 0.035); };
  const shoulderPos = (i: number, out: THREE.Vector3) => B[i === 0 ? 'armR' : 'armL'].getWorldPosition(out).sub(root.position).applyQuaternion(_q3.copy(root.quaternion).invert());

  switch (p.mode) {
    case 'idle': {
      crouch = 0.04 + 0.012 * Math.sin(p.time * 1.9); lean = 0.05; hy = 0;
      gaitFoot(0, Xamp * 0.1, 0, H * 0.02); gaitFoot(1, Xamp * 0.1, 0, H * 0.02);
      footT[0].x = H * 0.03; footT[1].x = -H * 0.02;
      for (let i = 0; i < 2; i++) handT[i].set(H * 0.01, -H * 0.3, (i === 0 ? 1 : -1) * H * 0.03);
      if (p.callPass || p.handUp > 0) { const hi = domI; handT[hi].set(H * 0.1, H * 0.16, (hi === 0 ? 1 : -1) * H * 0.06); }
      break;
    }
    case 'run': {
      crouch = 0.02 + 0.06 * A * (p.sprint ? 1 : 0.5);
      for (let i = 0; i < 2; i++) { gaitFoot(i, Xamp * (0.75 + 0.5 * A), H * (0.08 + 0.12 * A), H * 0.01); handT[i].copy(armRun(i)); }
      twist = -swing * 0.22; tilt = 0;
      break;
    }
    case 'defend': {
      crouch = 0.2; lean = 0.2 + 0.04 * A; tilt = 0;
      const lat = clamp(p.vSide / 3.2, -1, 1); const slide = Math.sin(ph) * Math.abs(lat);
      for (let i = 0; i < 2; i++) { const sg = i === 0 ? 1 : -1; gaitFoot(i, Xamp * 0.3 * Math.abs(p.vFwd) / 4, H * 0.03, H * 0.1 + Math.abs(lat) * H * 0.06 * (1 + sg * lat * slide)); footT[i].x = H * 0.0 + (i === 0 ? 1 : -1) * H * 0.05 * Math.sign(lat || 1) * (0.4 + Math.abs(slide)) + Xamp * 0.3 * Math.cos(ph + (i ? Math.PI : 0)) * Math.abs(p.vFwd) / 4; footT[i].y = ank + Math.max(0, (i === 0 ? slide : -slide)) * H * 0.04; footT[i].z = sg * (hipZ + H * 0.12 + Math.abs(lat) * H * 0.07 * (1 + sg * Math.sign(lat || 1) * 0.5)); }
      const sway = Math.sin(p.time * 5 + ph) * H * 0.012;
      handT[0].set(H * 0.1, H * 0.0 + sway, H * 0.27); handT[1].set(H * 0.08, H * 0.04 - sway, -H * 0.27);
      if (p.handUp > 0) handT[domI].set(H * 0.1, H * 0.2, (domI === 0 ? 1 : -1) * H * 0.16);
      headPitch = -0.15;
      break;
    }
    case 'dribble': {
      crouch = 0.1 + 0.05 * A; lean = 0.2 + 0.12 * A; twist = lefty * -0.1;
      for (let i = 0; i < 2; i++) { gaitFoot(i, Xamp * (0.7 + 0.45 * A), H * (0.07 + 0.1 * A), H * 0.015); }
      const hz = (domI === 0 ? 1 : -1);
      const f = 2.3 + p.speed * 0.28; ps.bounce += dt * f; const u = ps.bounce % 1;
      const ay = Math.abs(Math.cos(Math.PI * u));                // 0（触地）..1（最高）
      const top = H * 0.5, low = 0.125;
      const by = low + (top - low) * ay;
      const bx = H * (0.2 + 0.1 * A) + Math.cos(ph) * H * 0.0, bz = hz * H * (0.2 + 0.03 * Math.sin(ph));
      ballTarget = new THREE.Vector3(bx, by, bz);
      ps.ballOn = true;
      handT[domI].set(bx, clamp(by + 0.1, H * 0.4, H * 0.56), bz * 0.95);
      handT[1 - domI].set(H * 0.2, H * 0.58, -hz * H * 0.2);   // 护球手
      break;
    }
    case 'gather': {
      crouch = 0.08; lean = 0.1;
      gaitFoot(0, Xamp * 0.1, 0, H * 0.03); gaitFoot(1, Xamp * 0.1, 0, H * 0.03);
      handT[0].set(H * 0.14, H * 0.62, H * 0.06); handT[1].set(H * 0.14, H * 0.62, -H * 0.06); ballTarget = new THREE.Vector3(H * 0.2, H * 0.64, 0); ps.ballOn = true;
      break;
    }
    case 'shoot': case 'ft': {
      const m = clamp(p.meter, 0, 1.1); const dip = sm(clamp(m / 0.55, 0, 1)); const rise = sm(clamp((m - 0.55) / 0.35, 0, 1));
      crouch = 0.2 * dip * (1 - rise) + 0.03; lean = 0.08 + 0.05 * dip - 0.06 * rise; hy = 0;
      gaitFoot(0, 0, 0, H * 0.03); gaitFoot(1, 0, 0, H * 0.03); footT[0].x = H * 0.045; footT[1].x = -H * 0.035;
      if (rise > 0.5) { footT[0].y = ank + H * 0.02 * rise; footT[1].y = ank + H * 0.04 * rise; }
      const hz = domI === 0 ? 1 : -1;
      const hx = H * (0.14 + 0.07 * rise), hy2 = H * (0.66 + 0.4 * dip + 0.3 * rise);
      handT[domI].set(hx, hy2 + H * 0.03, hz * H * 0.06); handT[1 - domI].set(hx + H * 0.01, hy2 - H * 0.04, -hz * H * 0.085);
      ballTarget = new THREE.Vector3(hx + H * 0.02, hy2 + H * 0.04, hz * H * 0.02); ps.ballOn = p.follow <= 0;
      headPitch = 0.25 * dip; twist = hz * 0.12;
      break;
    }
    case 'finish': {
      const k = clamp(p.finishK, 0, 1);
      const take = sm(clamp((k - 0.28) / 0.3, 0, 1));
      crouch = k < 0.3 ? 0.18 * (k / 0.3) : 0.02; lean = 0.14 - 0.05 * take;
      const hz = domI === 0 ? 1 : -1;
      // 起跳：外侧腿蹬地，内侧腿屈膝上提
      footT[0].set(-H * 0.05 * (1 - take) + H * 0.02, ank + H * 0.06 * take, H * 0.0 + hipZ);
      footT[1].set(H * 0.1 * take + H * 0.1, ank + H * 0.26 * take, -hipZ);
      if (k < 0.3) { gaitFoot(0, Xamp, H * 0.1, 0); gaitFoot(1, Xamp, H * 0.1, 0); }
      if (p.dunk) {
        const down = sm(clamp((k - 0.72) / 0.2, 0, 1));
        handT[domI].set(H * (0.22 + 0.1 * take) * (1 - 0.0), H * (0.9 + 0.5 * take - 0.55 * down), hz * H * 0.05);
        handT[1 - domI].set(H * (0.14 + 0.06 * take), H * (0.82 + 0.35 * take) - H * 0.2 * down, -hz * H * 0.1);
        ballTarget = new THREE.Vector3(H * (0.24 + 0.1 * take), H * (0.98 + 0.5 * take - 0.55 * down), hz * H * 0.06); ps.ballOn = k < 0.9;
      } else {
        handT[domI].set(H * (0.16 + 0.12 * take), H * (0.7 + 0.5 * take), hz * H * 0.05);
        handT[1 - domI].set(H * 0.12, H * (0.55 + 0.1 * take), -hz * H * 0.12);
        ballTarget = new THREE.Vector3(H * (0.2 + 0.12 * take), H * (0.76 + 0.52 * take), hz * H * 0.05); ps.ballOn = true;
      }
      break;
    }
    case 'jump': {
      crouch = 0.03; lean = 0.0;
      footT[0].set(H * 0.02, ank + H * 0.1, hipZ); footT[1].set(-H * 0.01, ank + H * 0.13, -hipZ);
      handT[0].set(H * 0.08, H * 0.98 + H * 0.12, H * 0.12); handT[1].set(H * 0.06, H * 0.98 + H * 0.08, -H * 0.12);
      break;
    }
    case 'pass': {
      const k = Math.sin(clamp(p.passK, 0, 1) * Math.PI);
      crouch = 0.07; lean = 0.12;
      for (let i = 0; i < 2; i++) gaitFoot(i, Xamp * 0.4 * A + H * 0.04, H * 0.05, H * 0.025);
      handT[0].set(H * (0.14 + 0.26 * k), H * 0.62, H * 0.07); handT[1].set(H * (0.14 + 0.26 * k), H * 0.62, -H * 0.07);
      break;
    }
    case 'swipe': {
      const k = Math.sin(clamp(p.swipeK, 0, 1) * Math.PI);
      crouch = 0.16 + 0.05 * k; lean = 0.25 + 0.15 * k;
      for (let i = 0; i < 2; i++) { gaitFoot(i, Xamp * 0.35 + H * 0.04, H * 0.03, H * 0.07); }
      handT[domI].set(H * (0.12 + 0.34 * k), H * 0.38, (domI === 0 ? 1 : -1) * H * 0.1); handT[1 - domI].set(H * 0.05, H * 0.2, -(domI === 0 ? 1 : -1) * H * 0.28);
      break;
    }
  }
  if (p.stunned) { lean += 0.15; tilt += 0.1 * Math.sin(p.time * 20); }
  if (p.land > 0) crouch = Math.max(crouch, 0.2 * p.land);
  // -------- 平滑 --------
  const kFast = 16;
  ps.crouch = damp(ps.crouch, crouch, 12, dt); ps.lean = damp(ps.lean, lean, 10, dt); ps.twist = damp(ps.twist, twist, 10, dt); ps.tilt = damp(ps.tilt, tilt, 10, dt);
  ps.headPitch = damp(ps.headPitch, headPitch, 8, dt);
  if (!ps.init) { ps.foot[0].copy(footT[0]); ps.foot[1].copy(footT[1]); ps.init = true; }
  const quick = p.mode === 'shoot' || p.mode === 'finish' || p.mode === 'pass' || p.mode === 'swipe' || p.mode === 'ft';
  // 步态脚点要精确（防滑），不做平滑；其余姿态脚点平滑过渡
  const gait = p.mode === 'run' || p.mode === 'dribble';
  for (let i = 0; i < 2; i++) { if (gait) { dampV(ps.foot[i], footT[i], 40, dt); } else dampV(ps.foot[i], footT[i], quick ? 26 : 18, dt); }
  // -------- 骨架 --------
  const reachC = legReach * (1 - ps.crouch * 1.5);
  let hipsY = 0;
  for (let i = 0; i < 2; i++) { const dx = ps.foot[i].x - ps.hipsX, dz = ps.foot[i].z - (i === 0 ? hipZ : -hipZ); const need = ps.foot[i].y - ank + Math.sqrt(Math.max(0.05, reachC * reachC - dx * dx - dz * dz)); hipsY = Math.max(hipsY, need); }
  if (p.mode === 'finish' || p.mode === 'jump') hipsY = Math.max(hipsY, d.hip * (1 - ps.crouch));
  ps.hipsY = ps.init && ps.hipsY > 0.3 ? damp(ps.hipsY, hipsY + ank, 30, dt) : hipsY + ank;
  B.hips.position.y = ps.hipsY + hy;
  B.hips.position.x = ps.hipsX;
  const lq = (b: THREE.Bone, x: number, y: number, z: number, k = 1) => { _q.setFromEuler(new THREE.Euler(x, y, z, 'XYZ')); b.quaternion.slerp(_q, k); };
  lq(B.hips, ps.tilt * 0.3, ps.twist * 0.3, -ps.lean * 0.35);
  lq(B.spine, ps.tilt * 0.4, ps.twist * 0.4, -ps.lean * 0.4);
  lq(B.chest, ps.tilt * 0.3, ps.twist * 0.3, -ps.lean * 0.3);
  lq(B.neck, 0, ps.headYaw * 0.4, ps.lean * 0.5 - ps.headPitch * 0.4);
  lq(B.head, 0, ps.headYaw * 0.6, ps.lean * 0.3 - ps.headPitch * 0.6);
  root.updateMatrixWorld(true);
  // -------- 腿 --------
  const yawQ = _q3.copy(root.quaternion);
  const toWorldDir = (v: THREE.Vector3, o: THREE.Vector3) => o.copy(v).applyQuaternion(yawQ);
  const dA = new THREE.Vector3(), dF = new THREE.Vector3(), pole = new THREE.Vector3(1, 0, 0), S = new THREE.Vector3(), T = new THREE.Vector3(), tmp = new THREE.Vector3();
  const inv = new THREE.Quaternion();
  for (let i = 0; i < 2; i++) {
    const th = i === 0 ? B.thighR : B.thighL, sh = i === 0 ? B.shinR : B.shinL, ft = i === 0 ? B.footR : B.footL;
    th.getWorldPosition(S); root.worldToLocal(S);                          // 模型空间的髋关节位置
    T.copy(ps.foot[i]);
    solve(S, T, d.thigh, d.shin, pole.set(1, 0, i === 0 ? 0.15 : -0.15), dA, dF);
    aim(th, toWorldDir(dA, tmp)); th.updateMatrixWorld(true);
    aim(sh, toWorldDir(dF, tmp)); sh.updateMatrixWorld(true);
    // 脚：保持水平，摆动相略微脚尖下压
    const toeDown = (p.mode === 'run' || p.mode === 'dribble') ? Math.max(0, Math.sin(ph + (i ? Math.PI : 0)) * -1) * 0.5 : (p.mode === 'finish' || p.mode === 'jump' ? 0.5 : 0);
    inv.copy(root.quaternion); _q.setFromEuler(new THREE.Euler(0, 0, -toeDown)); _q.premultiply(inv.clone()); ft.parent!.getWorldQuaternion(_q2).invert(); ft.quaternion.copy(_q2.multiply(_q));
  }
  root.updateMatrixWorld(true);
  // -------- 手臂 --------
  const chestQ = B.chest.getWorldQuaternion(new THREE.Quaternion());
  const inYaw = root.quaternion.clone().invert();
  const chestModelQ = inYaw.multiply(chestQ);
  for (let i = 0; i < 2; i++) {
    const arm = i === 0 ? B.armR : B.armL, fo = i === 0 ? B.foreR : B.foreL;
    shoulderPos(i, S);
    // handT 是模型空间（相对脚底）。跑步/静止时的“相对肩”目标转为模型空间
    let tgt = handT[i];
    if (p.mode === 'run' || p.mode === 'idle') { tgt = tmp.copy(handT[i]).applyQuaternion(chestModelQ).add(S); }
    else if (p.mode === 'defend' || p.mode === 'jump') { /* 模型空间绝对 */ }
    if (i === 0 && !ps.hand[0].lengthSq()) ps.hand[0].copy(tgt);
    if (i === 1 && !ps.hand[1].lengthSq()) ps.hand[1].copy(tgt);
    dampV(ps.hand[i], tgt, quick ? 34 : kFast, dt);
    T.copy(ps.hand[i]);
    solve(S, T, d.upper, d.fore, pole.set(-0.25, -1, i === 0 ? 0.55 : -0.55), dA, dF);
    aim(arm, toWorldDir(dA, tmp)); arm.updateMatrixWorld(true);
    aim(fo, toWorldDir(dF, tmp)); fo.updateMatrixWorld(true);
    // 手掌朝向跟随前臂
    const hnd = i === 0 ? B.handR : B.handL; hnd.quaternion.identity();
  }
  root.updateMatrixWorld(true);
  // 球相对模型空间的位置
  if (ballTarget) { if (!ps.ball.lengthSq()) ps.ball.copy(ballTarget); const k = p.mode === 'dribble' ? 60 : 30; dampV(ps.ball, ballTarget, k, dt); if (p.mode === 'dribble') ps.ball.copy(ballTarget); }
  void sm; void _d; void _e;
}
