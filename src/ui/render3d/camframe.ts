/** 比赛镜头取景的纯数学部分：不含 three.js 调用，方便单测验证「球和受控球员是否都在取景宽度内」。 */
export interface CamFrameState { camX: number; camZ: number; zoomW: number }
export interface CamFrameInput {
  ballX: number; ballZ: number;
  ctl: { x: number; z: number } | null;
  centroidX: number; attackOffset: number;
  small: boolean; aspect: number; fov: number; courtL: number; dt: number;
  /** 边线发球这类需要同时框住好几个人的场景：额外的必入画点（比如候选接球队友）。
   *  没有 ctl 也没有 extraPts 时完全退回旧的固定宽轴取景中心，不影响普通回合/观战镜头。 */
  extraPts?: { x: number; z: number }[];
}
export interface CamFrameResult extends CamFrameState { dist: number; halfW: number; target: number }

export function stepCameraFrame(state: CamFrameState, i: CamFrameInput): CamFrameResult {
  const bx0 = i.ballX + i.attackOffset;
  const extra = i.extraPts ?? [];
  const haveFocus = !!i.ctl || extra.length > 0;
  let target = i.small ? bx0 * 0.85 + i.centroidX * 0.15 : bx0 * 0.7 + i.centroidX * 0.3;
  let lo = bx0, hi = bx0;
  if (i.ctl) { lo = Math.min(lo, i.ctl.x); hi = Math.max(hi, i.ctl.x); }
  for (const p of extra) { lo = Math.min(lo, p.x); hi = Math.max(hi, p.x); }
  if (haveFocus) {
    // 球和受控球员（或额外必入画点）分得越开，取景中心越要往正中间靠，否则即便拉远镜头也未必能同时盖住
    const mid = (lo + hi) / 2; const sep = hi - lo; const pull = Math.min(1, sep / 10);
    target = target * (1 - pull) + mid * pull;
  }
  // 半宽至少要能盖住 lo..hi，不管取景中心偏向哪一侧
  const reach = Math.max(target - lo, hi - target, 3.5);
  const wantW = i.small ? Math.max(7, Math.min(21, reach * 2 + 1.5)) : Math.max(9, Math.min(28, reach * 2 + 2));
  const zoomW = state.zoomW + (wantW - state.zoomW) * (1 - Math.exp(-2.6 * i.dt));
  const halfW = zoomW / 2; const hf = Math.atan(Math.tan((i.fov * Math.PI) / 360) * i.aspect);
  let dist = Math.max(10, Math.min(36, halfW / Math.tan(hf)));
  let wlo = i.ballZ, whi = i.ballZ;
  if (i.ctl) { wlo = Math.min(wlo, i.ctl.z); whi = Math.max(whi, i.ctl.z); }
  for (const p of extra) { wlo = Math.min(wlo, p.z); whi = Math.max(whi, p.z); }
  const widthTarget = haveFocus ? (wlo + whi) / 2 : 6.3;
  const widthSep = haveFocus ? whi - wlo : 0;
  const camZ = state.camZ + (widthTarget - state.camZ) * (1 - Math.exp(-2.4 * i.dt));
  const vf = (i.fov * Math.PI) / 360;
  if (widthSep > 3) dist = Math.max(dist, Math.min(36, (widthSep * 0.5 + 1) / Math.tan(vf * 0.75)));
  const lim = Math.max(halfW - 0.5, 4); const tx = Math.max(lim, Math.min(i.courtL - lim, target));
  const camX = state.camX + (tx - state.camX) * (1 - Math.exp(-3.2 * i.dt));
  return { camX, camZ, zoomW, dist, halfW, target: tx };
}
