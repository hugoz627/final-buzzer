import * as THREE from 'three';
import type { Athlete } from './athlete';

/**
 * 球员动作：站立/跑动用 Universal Animation Library 的现成动作（按速度混合、匹配步频，脚不打滑）；
 * 运球、投篮、上篮、扣篮、防守、传球、抢断这些现成动作里没有的，在同一副骨架上用关键帧 + 两段骨骼 IK 做。
 * 坐标约定（root 空间）：x 前，y 上，z 右。
 */
export type PoseMode = 'idle' | 'run' | 'defend' | 'dribble' | 'shoot' | 'finish' | 'jump' | 'pass' | 'swipe' | 'ft' | 'gather' | 'block' | 'board' | 'fall' | 'react' | 'hold';
export interface PoseIn {
  dt: number; mode: PoseMode; speed: number; vFwd: number; vSide: number; dist: number; sprint: boolean; energy: number;
  meter: number; finishK: number; dunk: boolean; follow: number; passK: number; swipeK: number; land: number; jumpK: number;
  holder: boolean; time: number; callPass: boolean; stunned: boolean; handUp: number;
  /** 投篮被逼近程度 0..1：越大后仰越明显（后撤步/高难度出手的感觉） */
  contested: number;
  /** 运球花式轮换：0 普通拍球 1 变向急停急起 2 背后运球 3 胯下运球 */
  dribStyle: 0 | 1 | 2 | 3;
  /** 0..1：庆祝/沮丧的剩余强度（由 react 倒数时长换算），reactKind 区分哪一种 */
  reactK: number; reactKind: 'cheer' | 'sad';
}
export interface PoseState {
  w: Record<string, number>; phase: number; bounce: number; init: boolean;
  foot: THREE.Vector3[]; hand: THREE.Vector3[]; lean: number; twist: number; crouch: number; ik: number;
  ball: THREE.Vector3; ballOn: boolean;
}
export const newPoseState = (): PoseState => ({
  w: { Idle_Loop: 1, Walk_Loop: 0, Jog_Fwd_Loop: 0, Sprint_Loop: 0 }, phase: 0, bounce: 0, init: false,
  foot: [new THREE.Vector3(), new THREE.Vector3()], hand: [new THREE.Vector3(), new THREE.Vector3()], lean: 0, twist: 0, crouch: 0, ik: 0,
  ball: new THREE.Vector3(), ballOn: false,
});

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const sm = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dampV = (a: THREE.Vector3, b: THREE.Vector3, k: number, dt: number) => { const f = 1 - Math.exp(-k * dt); a.x += (b.x - a.x) * f; a.y += (b.y - a.y) * f; a.z += (b.z - a.z) * f; };

// 动作的"原地速度"（米/秒，1.81 米身高时），由 dev/athlete.ts 的 measure 测得后微调
export const CLIP_SPEED: Record<string, number> = { Walk_Loop: 1.05, Jog_Fwd_Loop: 4.15, Sprint_Loop: 5.55 };   // 拟合：让着地脚的水平速度最接近 0（dev/athlete.ts 的 fit / stance）
const LEG_K = { guard: 1.09 / 1.07, wing: 1, big: 1.04 / 1.07 };   // 腿越长，同一动作每步走得越远
export const ANKLE_H = 0.106;        // 站立时踝关节离地高度（含鞋底），1.81 米身高的米
const LOCO = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'];
/** 各动作里踝关节最低点相对 ANKLE_H 的偏差（需要把模型抬高多少，1.81 米身高的米） */
export const CLIP_LIFT: Record<string, number> = { Idle_Loop: 0, Walk_Loop: 0, Jog_Fwd_Loop: 0, Sprint_Loop: 0 };

const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _D = new THREE.Vector3(), _E = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0), AX_Z = new THREE.Vector3(0, 0, 1), AX_X = new THREE.Vector3(1, 0, 0);

function setWorldQ(bone: THREE.Bone, qw: THREE.Quaternion) {
  bone.parent!.getWorldQuaternion(_q3).invert(); bone.quaternion.copy(_q3.multiply(qw)); bone.updateMatrixWorld(true);
}
/** 绕世界轴旋转骨骼（位置不动）。 */
function rotWorld(bone: THREE.Bone, axisW: THREE.Vector3, ang: number) {
  bone.getWorldQuaternion(_q); _q2.setFromAxisAngle(axisW, ang); setWorldQ(bone, _q2.multiply(_q));
}
/** 让"bone→child"的方向转向 target。 */
function swing(bone: THREE.Bone, child: THREE.Object3D, targetW: THREE.Vector3) {
  bone.getWorldPosition(_A); child.getWorldPosition(_B);
  _D.copy(_B).sub(_A).normalize(); _E.copy(targetW).sub(_A).normalize();
  _q2.setFromUnitVectors(_D, _E); bone.getWorldQuaternion(_q); setWorldQ(bone, _q2.multiply(_q));
}

type Side = 'l' | 'r';
const SIDE_OF = (i: number): Side => (i === 0 ? 'r' : 'l');
const ZOF = (i: number) => (i === 0 ? 1 : -1);

export class Motion {
  readonly ps = newPoseState();
  private readonly S: number; private readonly legK: number;
  private readonly domI: number;          // 0 = 右手
  private readonly zs: number;
  private tmpQ = new THREE.Quaternion();
  private fingerAxis = new Map<string, THREE.Vector3>();
  private hipOff: THREE.Vector3[] = [];
  private mQ: THREE.Quaternion;
  private footT = [new THREE.Vector3(), new THREE.Vector3()];
  private handT = [new THREE.Vector3(), new THREE.Vector3()];

  constructor(readonly a: Athlete) {
    this.legK = LEG_K[a.spec.build]; this.S = a.dims.scale; this.domI = a.spec.lefty ? 1 : 0; this.zs = ZOF(this.domI);
    this.mQ = a.model.quaternion.clone();
    for (const n of LOCO) { const act = a.actions[n]; act.reset(); act.play(); act.setEffectiveWeight(n === 'Idle_Loop' ? 1 : 0.0001); act.time = Math.random() * act.getClip().duration; }
    this.buildFingerAxes();
    const pel = a.restPos.get('pelvis')!;
    for (const s of ['r', 'l'] as const) this.hipOff.push(a.restPos.get('thigh_' + s)!.clone().sub(pel).applyQuaternion(this.mQ));
  }
  private get root() { return this.a.root; }

  // ---------- 手指 ----------
  private buildFingerAxes() {
    const { bones, restQ, restPos } = this.a;
    for (const side of ['l', 'r']) for (const f of ['index', 'middle', 'ring', 'pinky']) for (const j of ['01', '02', '03']) {
      const n = `${f}_${j}_${side}`; const b = bones[n]; if (!b || !b.children[0]) continue;
      const dir = restPos.get(b.children[0].name)!.clone().sub(restPos.get(n)!).normalize();
      const axisM = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, -1, 0)).normalize();
      this.fingerAxis.set(n, axisM.applyQuaternion(restQ.get(n)!.clone().invert()));
    }
  }
  /** 手型：0 放松 → 1 抓球。 */
  private curl(side: Side, k: number) {
    const { bones, handPose } = this.a;
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      const spread = f === 'index' ? 0.9 : f === 'middle' ? 1.0 : f === 'ring' ? 0.95 : 0.85;
      for (const [j, w] of [['01', 0.35], ['02', 0.55], ['03', 0.35]] as const) {
        const n = `${f}_${j}_${side}`; const b = bones[n]; const ax = this.fingerAxis.get(n); if (!b || !ax) continue;
        const base = handPose.get(n); if (base) b.quaternion.copy(base);
        b.quaternion.multiply(this.tmpQ.setFromAxisAngle(ax, (0.18 + 0.85 * k) * w * spread));
      }
    }
  }

  // ---------- IK ----------
  private w(v: THREE.Vector3) { return v.clone().applyMatrix4(this.root.matrixWorld); }
  private twoBone(up: THREE.Bone, lo: THREE.Bone, end: THREE.Bone, targetRoot: THREE.Vector3, poleRoot: THREE.Vector3) {
    const A = up.getWorldPosition(new THREE.Vector3()), B = lo.getWorldPosition(new THREE.Vector3()), C = end.getWorldPosition(new THREE.Vector3());
    const L1 = A.distanceTo(B), L2 = B.distanceTo(C);
    const T = this.w(targetRoot); const pole = poleRoot.clone().transformDirection(this.root.matrixWorld);
    const to = T.clone().sub(A); let d = to.length(); d = clamp(d, Math.abs(L1 - L2) + 0.02, (L1 + L2) * 0.998); to.normalize();
    const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    const perp = pole.clone().addScaledVector(to, -pole.dot(to)); if (perp.lengthSq() < 1e-6) perp.set(0, 0, 1); perp.normalize();
    const mid = A.clone().addScaledVector(to, cosA * L1).addScaledVector(perp, sinA * L1);
    const tgt = A.clone().addScaledVector(to, d);
    swing(up, lo, mid); swing(lo, end, tgt);
  }
  /** 手的朝向：以 root 空间的"绑定朝向"（掌心向下、手指指向身体外侧）为基准，依次转 yaw（绕 y）、roll（绕 x）、pitch（绕 z）。 */
  private handQ(side: Side, yaw: number, pitch: number, roll: number): THREE.Quaternion {
    const rest = this.mQ.clone().multiply(this.a.restQ.get('hand_' + side)!);
    const r = new THREE.Quaternion().setFromAxisAngle(AX_Z, pitch).multiply(new THREE.Quaternion().setFromAxisAngle(AX_X, roll)).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    return this.root.quaternion.clone().multiply(r).multiply(rest);
  }
  private footQ(side: Side, toeDown: number, yaw = 0): THREE.Quaternion {
    const rest = this.mQ.clone().multiply(this.a.restQ.get('foot_' + side)!);
    const r = new THREE.Quaternion().setFromAxisAngle(AX_Z, -toeDown).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    return this.root.quaternion.clone().multiply(r).multiply(rest);
  }
  private shoulder(side: Side) { return this.root.worldToLocal(this.a.bones['upperarm_' + side].getWorldPosition(new THREE.Vector3())); }

  // ---------- 主更新 ----------
  update(p: PoseIn) {
    const { a, ps, S } = this; const dt = Math.min(0.05, p.dt);
    const u = p.speed / (S * this.legK);                      // 折算成 1.81 米身高、标准腿长时的速度
    const sw = CLIP_SPEED.Walk_Loop, sj = CLIP_SPEED.Jog_Fwd_Loop, ss = CLIP_SPEED.Sprint_Loop;
    const tw: Record<string, number> = { Idle_Loop: 0, Walk_Loop: 0, Jog_Fwd_Loop: 0, Sprint_Loop: 0 };
    if (u < 0.25) tw.Idle_Loop = 1;
    else if (u < sw) { const k = sm((u - 0.25) / (sw - 0.25)); tw.Idle_Loop = 1 - k; tw.Walk_Loop = k; }
    else if (u < sw + 1.2) { const k = sm((u - sw) / 1.2); tw.Walk_Loop = 1 - k; tw.Jog_Fwd_Loop = k; }
    else if (u < sj) tw.Jog_Fwd_Loop = 1;
    else if (u < ss) { const k = sm((u - sj) / (ss - sj)); tw.Jog_Fwd_Loop = 1 - k; tw.Sprint_Loop = k; }
    else tw.Sprint_Loop = 1;
    let tot = 0, lift = 0;
    // 减速比加速快：急停时让高速步频动作更快让位给慢速/站定动作，否则脚会在地上滑一下才跟上
    for (const n of LOCO) { ps.w[n] = damp(ps.w[n], tw[n], tw[n] < ps.w[n] ? 24 : 14, dt); tot += ps.w[n]; }
    const dom = LOCO.reduce((m, n) => (ps.w[n] > ps.w[m] ? n : m), 'Idle_Loop');
    const rate = dom === 'Idle_Loop' ? 1 : clamp(u / CLIP_SPEED[dom], 0.6, 1.6);
    for (const n of LOCO) { const act = a.actions[n]; act.setEffectiveWeight(Math.max(0.0001, ps.w[n])); act.setEffectiveTimeScale(n === 'Idle_Loop' ? 1 : rate); lift += CLIP_LIFT[n] * ps.w[n] / tot; }
    const dAct = a.actions[dom]; const phase = (dAct.time / dAct.getClip().duration) % 1;
    for (const n of ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop']) if (n !== dom && ps.w[n] > 0.001) { const act = a.actions[n]; act.time = phase * act.getClip().duration; }
    a.mixer.update(dt);
    void lift;
    // 地面修正：任何动作里最低的那只脚都不能陷进地里（只往上抬，不往下压，腾空时保持原样）
    a.model.position.y = 0; this.root.updateMatrixWorld(true);
    const ay = Math.min(a.bones.foot_l.getWorldPosition(new THREE.Vector3()).y, a.bones.foot_r.getWorldPosition(new THREE.Vector3()).y) - this.root.position.y;
    const need = Math.max(0, ANKLE_H * S - ay);
    this.groundLift = need > this.groundLift ? need : damp(this.groundLift, need, 30, dt);
    a.model.position.y = this.groundLift;
    this.root.updateMatrixWorld(true);
    this.applyMode(p, dt);
  }

  private applyMode(p: PoseIn, dt: number) {
    const { a, ps, S } = this; const B = a.bones; const H = a.spec.height;
    const domI = this.domI, zs = this.zs, oI = 1 - domI;
    ps.ballOn = false;
    let lean = 0, twist = 0, crouch = 0, legsIK = false, hipPitch = 0, headUp = 0;
    const ikH = [false, false]; const curl = [0.15, 0.15]; const hYaw = [0, 0], hPitch = [0, 0], hRoll = [0, 0];
    const toe = [0, 0]; const footT = this.footT, handT = this.handT; let footRate = 22;
    let ballT: THREE.Vector3 | null = null;
    const A = clamp(p.speed / 6.4, 0, 1);
    const hipHalf = Math.abs(this.hipOff[0].z);
    const fy = ANKLE_H * S;                       // 平地上踝关节高度
    const sh = [this.shoulder('r'), this.shoulder('l')];
    const stance = (xd: number, xo: number, wid: number) => { footT[domI].set(xd, fy, ZOF(domI) * (hipHalf + wid)); footT[oI].set(xo, fy, ZOF(oI) * (hipHalf + wid)); };
    // 保存跑动层的结果，用于和 IK 结果混合
    const blendBones = ['thigh_r', 'calf_r', 'foot_r', 'thigh_l', 'calf_l', 'foot_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'upperarm_l', 'lowerarm_l', 'hand_l'];
    const clipQ = new Map<string, THREE.Quaternion>(); for (const n of blendBones) clipQ.set(n, B[n].quaternion.clone());
    const clipPelvis = B['pelvis'].position.clone();
    const footNow = [0, 1].map((i) => this.root.worldToLocal(B['foot_' + SIDE_OF(i)].getWorldPosition(new THREE.Vector3())));
    const handNow = [0, 1].map((i) => this.root.worldToLocal(B['hand_' + SIDE_OF(i)].getWorldPosition(new THREE.Vector3())));

    switch (p.mode) {
      case 'idle': case 'run': {
        lean = 0.02 + 0.12 * A;
        // 要球手势：手臂向前侧伸出，手在肩高、掌心朝传球人，不是把手直直举过头
        if (p.callPass || p.handUp > 0) { ikH[domI] = true; handT[domI].set(sh[domI].x + 0.2 * H, sh[domI].y - 0.02 * H, ZOF(domI) * 0.2 * H); hYaw[domI] = zs * Math.PI / 2; hRoll[domI] = zs * 0.9; hPitch[domI] = 0.5; curl[domI] = 0.1; }
        break;
      }
      case 'dribble': {
        lean = 0.12 + 0.14 * A; twist = -zs * 0.08;
        ps.bounce += dt * (2.2 + p.speed * 0.28); const uu = ps.bounce % 1;
        const ay = Math.abs(Math.cos(Math.PI * uu));
        const by0 = 0.12 + (H * 0.5 - 0.12) * ay;
        if (p.dribStyle === 1) {
          // 变向急停急起：球贴地快速扫向另一侧，手跟着换边
          const cph = (ps.bounce * 0.45) % 1; const sweep = Math.sin(Math.PI * cph);
          const toOther = sm(cph); const bx = H * (0.18 + 0.08 * A); const bz = zs * H * 0.2 * (1 - 2 * toOther);
          const by = 0.1 + (H * 0.22 - 0.1) * Math.abs(sweep); const domNow = cph < 0.5 ? domI : oI, othNow = 1 - domNow;
          lean += 0.08; twist -= zs * 0.1 * Math.sin(Math.PI * 2 * cph);
          ballT = new THREE.Vector3(bx, by, bz); ps.ballOn = true;
          ikH[domNow] = true; handT[domNow].set(bx - 0.02, clamp(by + 0.1, H * 0.2, H * 0.5), bz); hYaw[domNow] = ZOF(domNow) * Math.PI / 2; curl[domNow] = 0.7;
          ikH[othNow] = true; handT[othNow].set(sh[othNow].x + H * 0.1, sh[othNow].y - H * 0.1, ZOF(othNow) * H * 0.12); hYaw[othNow] = ZOF(othNow) * Math.PI / 2 * 0.6; curl[othNow] = 0.3;
        } else if (p.dribStyle === 2) {
          // 背后运球：球从身前绕到身后再换手，身体略转
          const cph = (ps.bounce * 0.4) % 1; const behind = Math.sin(Math.PI * cph);
          const bx = H * (0.18 - 0.38 * behind); const bz = zs * H * (0.17 - 0.3 * behind);
          const by = 0.1 + (H * 0.34 - 0.1) * ay; const domNow = cph < 0.5 ? domI : oI, othNow = 1 - domNow;
          twist += zs * 0.12 * behind; lean += 0.05;
          ballT = new THREE.Vector3(bx, by, bz); ps.ballOn = true;
          ikH[domNow] = true; handT[domNow].set(bx - 0.02, clamp(by + 0.11, H * 0.22, H * 0.5), bz); hYaw[domNow] = ZOF(domNow) * Math.PI / 2; curl[domNow] = 0.7;
          ikH[othNow] = true; handT[othNow].set(sh[othNow].x + H * 0.14, sh[othNow].y - H * 0.08, ZOF(othNow) * H * 0.15); hYaw[othNow] = ZOF(othNow) * Math.PI / 2 * 0.6; curl[othNow] = 0.3;
        } else if (p.dribStyle === 3) {
          // 胯下运球：球贴地从一侧膝下穿到另一侧，双手低位交替
          const cph = (ps.bounce * 0.5) % 1; const cross = sm(cph);
          const bx = H * 0.1; const bz = zs * H * 0.14 * (1 - 2 * cross); const by = 0.08 + (H * 0.16 - 0.08) * ay;
          const domNow = cph < 0.5 ? domI : oI, othNow = 1 - domNow;
          crouch += 0.05;
          ballT = new THREE.Vector3(bx, by, bz); ps.ballOn = true;
          ikH[domNow] = true; handT[domNow].set(bx, clamp(by + 0.09, H * 0.1, H * 0.3), bz); hYaw[domNow] = ZOF(domNow) * Math.PI / 2; curl[domNow] = 0.7;
          ikH[othNow] = true; handT[othNow].set(sh[othNow].x + H * 0.08, sh[othNow].y - H * 0.15, ZOF(othNow) * H * 0.08); hYaw[othNow] = ZOF(othNow) * Math.PI / 2 * 0.5; curl[othNow] = 0.3;
        } else {
          const bx = H * (0.2 + 0.1 * A), bz = zs * H * 0.17;
          ballT = new THREE.Vector3(bx, by0, bz); ps.ballOn = true;
          ikH[domI] = true; handT[domI].set(bx - 0.02, clamp(by0 + 0.13, H * 0.36, H * 0.54), bz); hYaw[domI] = zs * Math.PI / 2; curl[domI] = 0.7;
          ikH[oI] = true; handT[oI].set(sh[oI].x + H * 0.16, sh[oI].y - H * 0.05, ZOF(oI) * H * 0.19); hYaw[oI] = ZOF(oI) * Math.PI / 2 * 0.7; curl[oI] = 0.35;
        }
        break;
      }
      case 'gather': {
        lean = 0.08; ballT = new THREE.Vector3(H * 0.2, H * 0.72, 0); ps.ballOn = true;
        for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(H * 0.2, H * 0.72, ZOF(i) * H * 0.065); hYaw[i] = ZOF(i) * Math.PI / 2; hRoll[i] = ZOF(i) * Math.PI / 2 * 0.0; hPitch[i] = 0.2; curl[i] = 0.8; }
        break;
      }
      case 'hold': {
        // 仅展示用（总览/选秀夜人像舞台）：挺直脊背、骨盆不前倾，重心放在惯用手同侧腿（支撑腿收窄居中，
        // 另一条腿放松前伸外展）；单手把球夹在同侧髋部外侧，不挡胸前号码；另一只手不额外做 IK，
        // 沿用待机动作自然下垂（避免像双手抓球那样在肩部网格上叠加应力，产生破绽）。
        lean = 0.015; crouch = 0.03; legsIK = true; footRate = 10;
        footT[domI].set(-0.015 * H, fy, ZOF(domI) * (hipHalf + 0.018 * H));
        footT[oI].set(0.065 * H, fy, ZOF(oI) * (hipHalf + 0.07 * H));
        const bx = H * 0.12, by = H * 0.56, bz = zs * H * 0.16;
        ballT = new THREE.Vector3(bx, by, bz); ps.ballOn = true;
        // 持球手：手不摆在球心（那样指尖会从球里穿出来），而是贴在球的外下方球面上，
        // 像从外侧下方托住；手腕卷起，手指顺着球面弯曲（curl 调低一点，不是死死攥紧）
        const BR = 0.115;
        ikH[domI] = true; handT[domI].set(bx + zs * BR * 0.2, by - BR * 0.62, bz + zs * BR * 0.68);
        hYaw[domI] = zs * Math.PI / 2 * 0.8; hPitch[domI] = 0.75; hRoll[domI] = zs * 0.3; curl[domI] = 0.58;
        // 另一只手明确摆到身侧自然下垂：手腕放直、掌心转向朝大腿（不是沿用待机姿势「掌心朝下」的基准朝向，
        // 那样看着像手掌按在桌面上）——用大幅 roll 把手从「掌心向下」转成「掌心向内」
        ikH[oI] = true; handT[oI].set(H * 0.004, H * 0.365, ZOF(oI) * H * 0.125);
        hYaw[oI] = ZOF(oI) * Math.PI / 2 * 0.1; hRoll[oI] = ZOF(oI) * Math.PI * 0.46; hPitch[oI] = -0.08; curl[oI] = 0.22;
        break;
      }
      case 'pass': {
        const k = Math.sin(clamp(p.passK, 0, 1) * Math.PI);
        lean = 0.08 + 0.05 * k; ballT = new THREE.Vector3(H * (0.2 + 0.3 * k), H * 0.72, 0); ps.ballOn = p.passK < 0.6;
        for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(H * (0.2 + 0.3 * k), H * 0.72, ZOF(i) * H * (0.065 + 0.02 * k)); hYaw[i] = ZOF(i) * Math.PI / 2; hPitch[i] = 0.2; curl[i] = 0.8 - 0.5 * k; }
        break;
      }
      case 'swipe': {
        const k = Math.sin(clamp(p.swipeK, 0, 1) * Math.PI);
        lean = 0.2 + 0.18 * k;
        ikH[domI] = true; handT[domI].set(sh[domI].x + H * (0.14 + 0.3 * k), H * 0.5, ZOF(domI) * H * 0.1); hYaw[domI] = zs * Math.PI / 2; curl[domI] = 0.1;
        ikH[oI] = true; handT[oI].set(H * 0.05, H * 0.55, ZOF(oI) * H * 0.3); curl[oI] = 0.2;
        break;
      }
      case 'defend': {
        legsIK = true; footRate = 40;
        const vm = Math.hypot(p.vFwd, p.vSide); const mix = clamp(vm / 1.0, 0, 1);
        const Sv = clamp(0.3 + 0.08 * vm, 0.3, 0.65) * H / 1.9;
        ps.phase += (p.dist * 0.6) / Sv;
        const dx = vm > 0.05 ? p.vFwd / vm : 0, dz = vm > 0.05 ? p.vSide / vm : 0;
        const wid = 0.105 * H;
        for (let i = 0; i < 2; i++) {
          const ph = (((ps.phase + 0.5 * i) % 1) + 1) % 1; let rel: number, lift = 0;
          if (ph < 0.6) rel = (0.5 - ph / 0.6) * Sv; else { const t = (ph - 0.6) / 0.4; rel = (-0.5 + t) * Sv; lift = Math.sin(Math.PI * t) * 0.05 * H; }
          footT[i].set((i === domI ? 0.07 : -0.07) * H + dx * rel * mix, fy + lift * mix, ZOF(i) * (hipHalf + wid) + dz * rel * mix);
        }
        crouch = 0.2 + 0.03 * A; lean = 0.1; hipPitch = 0.16; headUp = 0.12;
        const sway = Math.sin(p.time * 5.5) * 0.015 * H;
        for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(0.3 * H, 0.52 * H + (i === 0 ? sway : -sway), ZOF(i) * 0.3 * H); hYaw[i] = ZOF(i) * Math.PI / 2 * 0.8; hPitch[i] = 0.5; curl[i] = 0.1; }
        if (p.handUp > 0) { handT[domI].set(0.27 * H, 1.04 * H, zs * 0.13 * H); hPitch[domI] = 1.3; hYaw[domI] = zs * Math.PI / 2 * 0.8; }
        break;
      }
      case 'shoot': case 'ft': {
        legsIK = true;
        const m = clamp(p.meter, 0, 1.1); const dip = sm(m / 0.55), rise = sm((m - 0.55) / 0.4);
        const rel = p.follow > 0;
        crouch = 0.05 + 0.2 * dip * (1 - rise); lean = 0.04 + 0.04 * dip - 0.02 * rise - 0.16 * p.contested * (1 - rise); twist = zs * 0.08;
        stance(0.07 * H - 0.05 * H * p.contested, -0.05 * H - 0.05 * H * p.contested, 0.045 * H);
        if (rise > 0.3 || rel) { for (let i = 0; i < 2; i++) { footT[i].y = fy + 0.04 * H * (rel ? 1 : rise); toe[i] = 0.7 * (rel ? 1 : rise); } }
        const hold = (rel ? 1 : 0);
        const by = H * (0.62 + 0.30 * sm(m / 0.7) + 0.28 * rise), bx = H * (0.19 + 0.05 * rise);
        const bz = zs * H * 0.035;
        ballT = new THREE.Vector3(bx, by, bz); ps.ballOn = !rel;
        ikH[domI] = true; ikH[oI] = true;
        if (!rel) {
          handT[domI].set(bx - 0.01, by - 0.085, bz); hYaw[domI] = zs * Math.PI / 2; hRoll[domI] = Math.PI * zs; hPitch[domI] = 0.7; curl[domI] = 0.65;
          handT[oI].set(bx, by - 0.005, bz - zs * 0.118); hYaw[oI] = ZOF(oI) * Math.PI / 2; hRoll[oI] = -zs * Math.PI / 2; hPitch[oI] = 1.2; curl[oI] = 0.55;
        } else {
          const f = sm(clamp(0.5 - p.follow * 1.2 + 0.2, 0, 1));
          handT[domI].set(H * 0.30, H * (1.30 - 0.05 * f), bz); hYaw[domI] = zs * Math.PI / 2; hRoll[domI] = Math.PI * zs; hPitch[domI] = -0.5 - 0.7 * f; curl[domI] = 0.2;
          handT[oI].set(H * 0.2, H * 1.08, bz - zs * 0.13 * H); hYaw[oI] = ZOF(oI) * Math.PI / 2; hRoll[oI] = -zs * Math.PI / 2; hPitch[oI] = 1.2; curl[oI] = 0.1;
        }
        void hold; headUp = 0.1 * dip;
        break;
      }
      case 'finish': {
        const k = clamp(p.finishK, 0, 1);
        const take = sm((k - 0.26) / 0.3), up = sm((k - 0.4) / 0.4), flick = sm((k - 0.78) / 0.15);
        if (k < 0.24) {   // 接近：持球跑
          lean = 0.15; ballT = new THREE.Vector3(H * 0.24, H * 0.62, zs * H * 0.08); ps.ballOn = true;
          ikH[domI] = true; handT[domI].set(H * 0.24, H * 0.62 - 0.09, zs * H * 0.1); hYaw[domI] = zs * Math.PI / 2; hRoll[domI] = Math.PI * zs; hPitch[domI] = 0.5; curl[domI] = 0.6;
          ikH[oI] = true; handT[oI].set(H * 0.24, H * 0.62, -zs * H * 0.04); hYaw[oI] = ZOF(oI) * Math.PI / 2; hRoll[oI] = -zs * Math.PI / 2; hPitch[oI] = 1.2; curl[oI] = 0.5;
          break;
        }
        legsIK = true; footRate = 26;
        crouch = 0.16 * (1 - take); lean = 0.12 - 0.08 * take;
        // 起跳脚（非持球手一侧）蹬地、持球手一侧的膝盖上提
        footT[oI].set(-0.03 * H * (1 - take) , fy + 0.12 * H * take, ZOF(oI) * (hipHalf + 0.02 * H)); toe[oI] = 0.9 * take;
        footT[domI].set(0.22 * H * take + 0.04 * H * (1 - take), fy + 0.46 * H * take * (p.dunk ? 0.8 : 1), ZOF(domI) * (hipHalf + 0.03 * H)); toe[domI] = 0.5 * take;
        // 上篮/扣篮找哪只手完成：按切入方向的侧向速度决定，不固定用惯用手
        const fDom = Math.abs(p.vSide) > 0.55 ? (p.vSide > 0 ? oI : domI) : domI;
        if (p.dunk) {
          const down = sm((k - 0.72) / 0.18);
          const by = H * (0.80 + 0.32 * up - 0.14 * down), bx = H * (0.22 + 0.06 * up);
          ballT = new THREE.Vector3(bx, by, 0); ps.ballOn = k < 0.93;
          const oneHand = Math.round(H * 131) % 3 === 0;   // 每名球员固定是单手还是双手扣（按身高算个稳定花样，不逐次变）
          if (oneHand) {
            ikH[fDom] = true; handT[fDom].set(bx, by, 0); hYaw[fDom] = ZOF(fDom) * Math.PI / 2; hPitch[fDom] = 0.15; curl[fDom] = 0.75;
            const oth = 1 - fDom; ikH[oth] = true; handT[oth].set(sh[oth].x + H * 0.05, sh[oth].y + H * 0.3, ZOF(oth) * H * 0.1); hYaw[oth] = ZOF(oth) * Math.PI / 2; hPitch[oth] = 0.6; curl[oth] = 0.2;
            if (down > 0.3) handT[fDom].y -= 0.05 * H;
          } else {
            for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(bx, by + (i === domI ? 0.02 : -0.0) + 0.0, ZOF(i) * H * 0.075); hYaw[i] = ZOF(i) * Math.PI / 2; hPitch[i] = 0.2; hRoll[i] = ZOF(i) * Math.PI / 2 * 0.0; curl[i] = 0.7; }
            if (down > 0.3) { for (let i = 0; i < 2; i++) handT[i].y -= 0.05 * H; }
          }
        } else {
          const by = H * (0.66 + 0.46 * up), bx = H * (0.2 + 0.12 * take + 0.06 * flick);
          const fz = ZOF(fDom);
          ballT = new THREE.Vector3(bx, by, fz * H * 0.04); ps.ballOn = k < 0.93;
          ikH[fDom] = true; handT[fDom].set(bx - 0.01, by - 0.085 + 0.1 * flick, fz * H * 0.04); hYaw[fDom] = fz * Math.PI / 2; hRoll[fDom] = Math.PI * fz; hPitch[fDom] = 0.9 - 1.4 * flick; curl[fDom] = 0.65 - 0.5 * flick;
          const fOth = 1 - fDom; ikH[fOth] = true; handT[fOth].set(lerp(H * 0.2, H * 0.16, up), lerp(H * 0.62, H * 0.98, up), lerp(-fz * H * 0.05, -fz * H * 0.2, up)); hYaw[fOth] = ZOF(fOth) * Math.PI / 2; hRoll[fOth] = -fz * Math.PI / 2; hPitch[fOth] = 1.0; curl[fOth] = 0.3;
        }
        break;
      }
      case 'jump': {
        legsIK = true;
        crouch = 0.18; lean = 0.0;
        for (let i = 0; i < 2; i++) { footT[i].set((i === 0 ? 0.04 : -0.03) * H, fy + 0.1 * H, ZOF(i) * (hipHalf + 0.03 * H)); toe[i] = 0.6; }
        for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(0.06 * H, 1.33 * H, ZOF(i) * 0.11 * H); hYaw[i] = ZOF(i) * Math.PI / 2; hPitch[i] = 1.45; curl[i] = 0.05; }
        break;
      }
      case 'block': {
        // 封盖：单臂全力向上向前挥出去盖球，另一臂收在身侧保持平衡，起跳动作比普通争抢板更冲
        legsIK = true; const k2 = clamp(p.jumpK, 0, 1); const swat = sm(clamp((k2 - 0.25) / 0.5, 0, 1));
        crouch = 0.14 * (1 - k2); lean = 0.1 * swat;
        for (let i = 0; i < 2; i++) { footT[i].set((i === 0 ? 0.03 : -0.02) * H, fy + 0.14 * H * k2, ZOF(i) * (hipHalf + 0.02 * H)); toe[i] = 0.7 * k2; }
        ikH[domI] = true; handT[domI].set(H * (0.14 + 0.1 * swat), H * (1.18 + 0.22 * swat), zs * H * 0.08); hYaw[domI] = zs * Math.PI / 2; hPitch[domI] = 1.3 + 0.3 * swat; curl[domI] = 0.1;
        ikH[oI] = true; handT[oI].set(-H * 0.02, H * 0.78, ZOF(oI) * H * 0.22); hYaw[oI] = ZOF(oI) * Math.PI / 2; hPitch[oI] = 0.6; curl[oI] = 0.3;
        break;
      }
      case 'board': {
        // 卡位抢板：球在空中时提前占住位置，重心压低、两臂张开顶住对方
        legsIK = true; footRate = 14; crouch = 0.22; lean = 0.05; hipPitch = 0.1;
        stance(0.02 * H, -0.04 * H, 0.09 * H);
        for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(sh[i === domI ? domI : oI].x + H * 0.1, H * 0.56, ZOF(i) * H * 0.3); hYaw[i] = ZOF(i) * Math.PI / 2 * 0.7; hPitch[i] = 0.6; curl[i] = 0.2; }
        break;
      }
      case 'fall': {
        // 倒地/踉跄：被晃开或冲撞后短暂失衡，手臂张开找平衡、身体明显前倾摇晃
        legsIK = true; footRate = 10; const wob = Math.sin(p.time * 16) * 0.12 + Math.sin(p.time * 7.3) * 0.08;
        crouch = 0.1; lean = 0.22 + wob; twist = wob * 0.6;
        stance(0.1 * H, -0.08 * H, 0.1 * H);
        for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(sh[i].x + H * 0.08, H * (0.55 + 0.1 * Math.sin(p.time * 11 + i)), ZOF(i) * H * 0.38); hYaw[i] = ZOF(i) * Math.PI / 2 * 0.5; hPitch[i] = 0.3; curl[i] = 0.15; }
        break;
      }
      case 'react': {
        const rk = clamp(p.reactK, 0, 1); const cheer = p.reactKind === 'cheer';
        if (cheer) {
          headUp = 0.25 * rk; lean = -0.08 * rk;
          for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(H * 0.04, H * (1.28 + 0.08 * Math.sin(p.time * 9)), ZOF(i) * H * 0.16); hYaw[i] = ZOF(i) * Math.PI / 2; hPitch[i] = 1.3; curl[i] = 0.75; }
        } else {
          crouch = 0.1 * rk; lean = 0.14 * rk; headUp = -0.18 * rk;
          for (let i = 0; i < 2; i++) { ikH[i] = true; handT[i].set(H * 0.1, H * (0.95 + 0.05 * i), ZOF(i) * H * 0.1); hYaw[i] = ZOF(i) * Math.PI / 2 * 0.6; hPitch[i] = 0.9; curl[i] = 0.2; }
        }
        break;
      }
    }
    // 原地站着/运球/持球时，现成的站姿动作两脚分得太开：用 IK 把两脚收到与肩同宽，轻微屈膝
    if (!legsIK && p.speed < 0.35 && (p.mode === 'idle' || p.mode === 'run' || p.mode === 'dribble' || p.mode === 'gather' || p.mode === 'pass')) {
      legsIK = true; footRate = 12; crouch = 0.035 + (p.mode === 'dribble' ? 0.05 : 0); stance(0.035 * H, -0.03 * H, 0.012 * H);
    }

    // ---- 腿：IK 权重平滑，目标从当前脚位置过渡 ----
    ps.ik = damp(ps.ik, legsIK ? 1 : 0, legsIK ? 16 : 10, dt);
    for (let i = 0; i < 2; i++) {
      if (!ps.init || ps.ik < 0.02) ps.foot[i].copy(footNow[i]);
      else dampV(ps.foot[i], legsIK ? footT[i] : footNow[i], footRate, dt);
    }
    ps.init = true;
    ps.lean = damp(ps.lean, lean, 10, dt); ps.twist = damp(ps.twist, twist, 10, dt); ps.crouch = damp(ps.crouch, crouch, 12, dt);
    const latW = AX_Z.clone().transformDirection(this.root.matrixWorld);
    if (ps.ik > 0.001) {
      // 骨盆位置：保证两脚够得着，再按 crouch 压低
      const reach = (a.dims.thigh + a.dims.calf) * 0.985;
      let need = 1e9, fyAvg = 0;
      const px = (ps.foot[0].x + ps.foot[1].x) * 0.5 - (this.hipOff[0].x);
      for (let i = 0; i < 2; i++) {
        const dx = ps.foot[i].x - (px + this.hipOff[i].x), dz = ps.foot[i].z - this.hipOff[i].z;
        need = Math.min(need, ps.foot[i].y + Math.sqrt(Math.max(0.04, reach * reach - dx * dx - dz * dz))); fyAvg = Math.min(i ? fyAvg : 1e9, ps.foot[i].y);
      }
      const hipY = fyAvg + (need - fyAvg) * (1 - ps.crouch);
      const target = new THREE.Vector3(px - hipPitch * 0.0, hipY - this.hipOff[0].y, 0);
      const wpos = this.root.localToWorld(target); const pl = B['pelvis'].parent!.worldToLocal(wpos);
      B['pelvis'].position.lerpVectors(clipPelvis, pl, ps.ik);
      this.root.updateMatrixWorld(true);
      rotWorld(B['pelvis'], latW, -hipPitch * ps.ik);
    }
    for (const [n, k] of [['spine_01', 0.3], ['spine_02', 0.35], ['spine_03', 0.35]] as const) { rotWorld(B[n], latW, -ps.lean * k); rotWorld(B[n], UP, ps.twist * k); }
    rotWorld(B['neck_01'], latW, ps.lean * 0.3 + headUp * 0.5); rotWorld(B['Head'], latW, ps.lean * 0.3 + headUp * 0.5);
    this.root.updateMatrixWorld(true);
    if (ps.ik > 0.001) {
      for (let i = 0; i < 2; i++) {
        const side = SIDE_OF(i);
        this.twoBone(B['thigh_' + side], B['calf_' + side], B['foot_' + side], ps.foot[i], new THREE.Vector3(1, 0, ZOF(i) * 0.25));
        setWorldQ(B['foot_' + side], this.footQ(side, toe[i]));
        for (const n of ['thigh_', 'calf_', 'foot_']) { const b = B[n + side]; const t = b.quaternion.clone(); b.quaternion.copy(clipQ.get(n + side)!).slerp(t, ps.ik); }
      }
      this.root.updateMatrixWorld(true);
    }

    if (ps.ik < 0.05) this.footLock(dt, clipQ);
    // ---- 手臂 ----
    for (let i = 0; i < 2; i++) {
      const side = SIDE_OF(i);
      const wTarget = ikH[i] ? 1 : 0;
      this.handW[i] = damp(this.handW[i], wTarget, wTarget ? 22 : 14, dt);
      if (this.handW[i] < 0.01) { ps.hand[i].copy(handNow[i]); this.curl(side, curl[i]); continue; }
      if (ikH[i]) dampV(ps.hand[i], handT[i], 30, dt); else dampV(ps.hand[i], handNow[i], 30, dt);
      this.twoBone(B['upperarm_' + side], B['lowerarm_' + side], B['hand_' + side], ps.hand[i], new THREE.Vector3(-0.35, -1, ZOF(i) * 0.6));
      if (ikH[i]) setWorldQ(B['hand_' + side], this.handQ(side, hYaw[i], hPitch[i], hRoll[i]));
      for (const n of ['upperarm_', 'lowerarm_', 'hand_']) { const b = B[n + side]; const t = b.quaternion.clone(); b.quaternion.copy(clipQ.get(n + side)!).slerp(t, this.handW[i]); }
      this.curl(side, curl[i]);
    }
    this.root.updateMatrixWorld(true);
    if (ballT) ps.ball.copy(ballT);
  }
  /** 着地脚锁定：脚在地面上时把它钉在世界坐标里，用腿 IK 抵消动作与实际移动速度的细小差别，脚就不会打滑。 */
  private footLock(dt: number, clipQ: Map<string, THREE.Quaternion>) {
    const { a, S } = this; const B = a.bones; const v = new THREE.Vector3();
    for (let i = 0; i < 2; i++) {
      const side = SIDE_OF(i); const L = this.lock[i];
      B['foot_' + side].getWorldPosition(v); const h = v.y - this.root.position.y - ANKLE_H * S; (L as { h?: number }).h = h;
      if (!L.on && h < 0.02 * S) { L.on = true; L.x = v.x; L.z = v.z; }
      else if (L.on && h > 0.05 * S) L.on = false;
      L.w = damp(L.w, L.on ? 1 : 0, L.on ? 40 : 14, dt);
      if (L.w < 0.02) continue;
      const tgt = this.root.worldToLocal(new THREE.Vector3(L.x, v.y, L.z));
      this.twoBone(B['thigh_' + side], B['calf_' + side], B['foot_' + side], tgt, new THREE.Vector3(1, 0, ZOF(i) * 0.25));
      for (const n of ['thigh_', 'calf_']) { const b = B[n + side]; const t = b.quaternion.clone(); b.quaternion.copy(clipQ.get(n + side)!).slerp(t, L.w); }
      // 脚掌保持动作原本的朝向
      B['foot_' + side].quaternion.copy(clipQ.get('foot_' + side)!);
      B['thigh_' + side].updateMatrixWorld(true);
    }
  }
  private handW = [0, 0];
  private groundLift = 0;
  private lock = [{ on: false, x: 0, z: 0, w: 0 }, { on: false, x: 0, z: 0, w: 0 }];
}
