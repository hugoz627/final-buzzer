import { describe, expect, it } from 'vitest';
import { stepCameraFrame, type CamFrameState, type CamFrameInput } from '../src/ui/render3d/camframe';
import { COURT_L } from '../src/core/constants';

function settle(state: CamFrameState, make: (t: number) => CamFrameInput, seconds = 6) {
  let s = stepCameraFrame(state, make(0)); let t = 0.02; const dt = 0.02;
  for (; t < seconds; t += dt) s = stepCameraFrame(s, make(t));
  return s;
}

describe('stepCameraFrame：球与受控球员需同时入画', () => {
  it('两者相距不远时，镜头收窄（整体拉近）', () => {
    const base = { camX: COURT_L / 2, camZ: 6.3, zoomW: 14 };
    const input = { ballX: 14, ballZ: 6.3, ctl: { x: 14, z: 6.3 }, centroidX: 14, attackOffset: 0, small: false, aspect: 16 / 9, fov: 31, courtL: COURT_L, dt: 0.02 };
    const r = settle(base, () => input);
    expect(r.zoomW).toBeLessThan(14); // 比旧版默认更紧凑
    expect(r.halfW).toBeGreaterThan(3);
  });

  it('受控球员跑到离球较远处时，镜头拉远到能同时覆盖两者', () => {
    const base = { camX: 14, camZ: 6.3, zoomW: 10 };
    const input = { ballX: 5, ballZ: 6.3, ctl: { x: 18, z: 6.3 }, centroidX: 11, attackOffset: 0, small: false, aspect: 16 / 9, fov: 31, courtL: COURT_L, dt: 0.02 };
    const r = settle(base, () => input);
    // 球和受控球员都应落在 [camX-halfW, camX+halfW] 内
    expect(input.ballX).toBeGreaterThanOrEqual(r.camX - r.halfW - 0.05);
    expect(input.ballX).toBeLessThanOrEqual(r.camX + r.halfW + 0.05);
    expect(input.ctl.x).toBeGreaterThanOrEqual(r.camX - r.halfW - 0.05);
    expect(input.ctl.x).toBeLessThanOrEqual(r.camX + r.halfW + 0.05);
  });

  it('宽度方向（球场宽轴）分得越开，景深越大，便于两者都不被竖直裁切', () => {
    const base = { camX: 14, camZ: 6.3, zoomW: 10 };
    const near = settle(base, () => ({ ballX: 14, ballZ: 6.3, ctl: { x: 14, z: 7 }, centroidX: 14, attackOffset: 0, small: false, aspect: 16 / 9, fov: 31, courtL: COURT_L, dt: 0.02 }));
    const far = settle(base, () => ({ ballX: 14, ballZ: 1, ctl: { x: 14, z: 13 }, centroidX: 14, attackOffset: 0, small: false, aspect: 16 / 9, fov: 31, courtL: COURT_L, dt: 0.02 }));
    expect(far.dist).toBeGreaterThan(near.dist);
  });

  it('极端全场分离时，镜头拉远有上限（超出后由 HUD 边缘箭头兜底，而不是无限拉远）', () => {
    const base = { camX: 14, camZ: 6.3, zoomW: 10 };
    const r = settle(base, () => ({ ballX: 1, ballZ: 1, ctl: { x: 27, z: 14 }, centroidX: 14, attackOffset: 0, small: false, aspect: 16 / 9, fov: 31, courtL: COURT_L, dt: 0.02 }));
    expect(r.dist).toBeLessThanOrEqual(36);
  });

  it('无受控球员（如观战/转播）时退回旧的固定宽轴取景中心，不受影响', () => {
    const base = { camX: 14, camZ: 6.3, zoomW: 10 };
    const r = settle(base, () => ({ ballX: 14, ballZ: 2, ctl: null, centroidX: 14, attackOffset: 0, small: false, aspect: 16 / 9, fov: 31, courtL: COURT_L, dt: 0.02 }));
    expect(r.camZ).toBeCloseTo(6.3, 1);
  });

  it('边线发球：额外的候选接球点即使没有 ctl 也要被同时框进取景宽度和宽轴范围内', () => {
    const base = { camX: 20, camZ: 6.3, zoomW: 10 };
    const extraPts = [{ x: 18, z: 4 }, { x: 15, z: 7 }, { x: 13, z: 10 }];
    const r = settle(base, () => ({ ballX: 24.5, ballZ: 0.2, ctl: null, centroidX: 17, attackOffset: 0, small: false, aspect: 16 / 9, fov: 31, courtL: COURT_L, dt: 0.02, extraPts }));
    for (const p of [{ x: 24.5, z: 0.2 }, ...extraPts]) {
      expect(p.x).toBeGreaterThanOrEqual(r.camX - r.halfW - 0.05);
      expect(p.x).toBeLessThanOrEqual(r.camX + r.halfW + 0.05);
    }
    // 宽轴取景中心不再死钉在 6.3，而是在发球人和接球点之间，不会让镜头正对着边线外的看台
    expect(r.camZ).toBeGreaterThan(0.2);
    expect(r.camZ).toBeLessThan(10);
  });
});
