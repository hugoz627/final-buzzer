/** 比赛镜头取景的纯数学部分：不含 three.js 调用，方便单测验证「球和受控球员是否都在取景宽度内」。 */
export interface CamFrameState { camX: number; camZ: number; zoomW: number }
export interface CamFrameInput {
  ballX: number; ballZ: number;
  ctl: { x: number; z: number } | null;
  centroidX: number; attackOffset: number;
  small: boolean; aspect: number; fov: number; courtL: number; dt: number;
}
export interface CamFrameResult extends CamFrameState { dist: number; halfW: number; target: number }

export function stepCameraFrame(state: CamFrameState, i: CamFrameInput): CamFrameResult {
  const bx0 = i.ballX + i.attackOffset;
  let target = i.small ? bx0 * 0.85 + i.centroidX * 0.15 : bx0 * 0.7 + i.centroidX * 0.3;
  const lo = Math.min(bx0, i.ctl ? i.ctl.x : bx0), hi = Math.max(bx0, i.ctl ? i.ctl.x : bx0);
  if (i.ctl) {
    // 球和受控球员分得越开，取景中心越要往两者正中间靠，否则即便拉远镜头也未必能同时盖住两者
    const mid = (lo + hi) / 2; const sep = hi - lo; const pull = Math.min(1, sep / 10);
    target = target * (1 - pull) + mid * pull;
  }
  // 半宽至少要能盖住 lo..hi（球与受控球员所在区间），不管取景中心偏向哪一侧
  const reach = Math.max(target - lo, hi - target, 3.5);
  const wantW = i.small ? Math.max(7, Math.min(15, reach * 2 + 1.5)) : Math.max(9, Math.min(21, reach * 2 + 2));
  const zoomW = state.zoomW + (wantW - state.zoomW) * (1 - Math.exp(-2.6 * i.dt));
  const halfW = zoomW / 2; const hf = Math.atan(Math.tan((i.fov * Math.PI) / 360) * i.aspect);
  let dist = Math.max(10, Math.min(34, halfW / Math.tan(hf)));
  const widthTarget = i.ctl ? (i.ctl.z + i.ballZ) / 2 : 6.3;
  const widthSep = i.ctl ? Math.abs(i.ctl.z - i.ballZ) : 0;
  const camZ = state.camZ + (widthTarget - state.camZ) * (1 - Math.exp(-2.4 * i.dt));
  const vf = (i.fov * Math.PI) / 360;
  if (widthSep > 3) dist = Math.max(dist, Math.min(34, (widthSep * 0.5 + 1) / Math.tan(vf * 0.75)));
  const lim = Math.max(halfW - 0.5, 4); const tx = Math.max(lim, Math.min(i.courtL - lim, target));
  const camX = state.camX + (tx - state.camX) * (1 - Math.exp(-3.2 * i.dt));
  return { camX, camZ, zoomW, dist, halfW, target: tx };
}
