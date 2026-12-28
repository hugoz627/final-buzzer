import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { numberPanel, torsoTable } from '../src/ui/render3d/garments';

/** 给 numberPanel 的最小假躯干：每个高度半宽/前后面都是常数，不需要真的身体网格。 */
function fakeTorso(): ReturnType<typeof torsoTable> {
  return { w: () => 0.14, zf: () => 0.12, zb: () => -0.1 };
}
function fakeBones(): THREE.Bone[] {
  const names = ['pelvis', 'spine_01', 'spine_02', 'neck_01'];
  return names.map((n) => { const b = new THREE.Bone(); b.name = n; return b; });
}

/** 按行取出 (x, u) 和 (y, v)，用来检查「从左到右」「从下到上」是否单调对应、
 * 不会在面片中间突然反方向——这正是号码上下颠倒/左右镜像这类 bug 的根因：
 * 某个轴的屏幕方向和贴图坐标方向对不上。 */
function sampleRow(geo: THREE.BufferGeometry, segX: number, j: number) {
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  const row: { x: number; u: number }[] = [];
  for (let i = 0; i <= segX; i++) { const idx = j * (segX + 1) + i; row.push({ x: pos.getX(idx), u: uv.getX(idx) }); }
  return row;
}
function sampleCol(geo: THREE.BufferGeometry, segX: number, segY: number, i: number) {
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  const col: { y: number; v: number }[] = [];
  for (let j = 0; j <= segY; j++) { const idx = j * (segX + 1) + i; col.push({ y: pos.getY(idx), v: uv.getY(idx) }); }
  return col;
}
const monotonic = (vals: number[]) => vals.every((v, k) => k === 0 || v >= vals[k - 1]) || vals.every((v, k) => k === 0 || v <= vals[k - 1]);

describe('号码贴花面片：UV 映射不能上下颠倒或左右镜像', () => {
  const tt = fakeTorso(); const bones = fakeBones();
  const segX = 12, segY = 10;

  it('正面（front=true）：横坐标从左到右，贴图横坐标 u 单调——不会出现贴图中间突然反方向', () => {
    const g = numberPanel(true, tt, bones);
    const row = sampleRow(g, segX, 5);
    expect(monotonic(row.map((r) => r.x))).toBe(true);
    expect(monotonic(row.map((r) => r.u))).toBe(true);
  });

  it('背面（front=false）：同样单调，且和正面的 u 方向相反——背后号码要和正面的字一样正着读，不是正面的镜像', () => {
    const gF = numberPanel(true, tt, bones), gB = numberPanel(false, tt, bones);
    const rowF = sampleRow(gF, segX, 5), rowB = sampleRow(gB, segX, 5);
    expect(monotonic(rowB.map((r) => r.u))).toBe(true);
    // 同一个 x（左右位置）取样：正反两面 u 应该相反方向变化
    const duF = rowF[rowF.length - 1].u - rowF[0].u;
    const duB = rowB[rowB.length - 1].u - rowB[0].u;
    expect(Math.sign(duF)).not.toBe(Math.sign(duB));
  });

  it('纵坐标从下到上（y 增大），贴图纵坐标 v 要单调递增——这是实际 bug 的根因：CanvasTexture 默认 flipY=true，\n' +
    '      v=1 对应画布图像第 0 行（字形顶部），v=0 对应画布最后一行（字形底部）；v 如果和 j 反着走，\n' +
    '      身体上高处就会贴到字形的底部、低处贴到字形顶部，整个数字上下颠倒（比如「2」倒过来看着像「5」）。', () => {
    const g = numberPanel(true, tt, bones);
    const col = sampleCol(g, segX, segY, 6);
    expect(monotonic(col.map((c) => c.y))).toBe(true);
    const vs = col.map((c) => c.v);
    expect(monotonic(vs)).toBe(true);
    // 低处（y 最小）必须是 v=0（画布底部=字形下巴），高处（y 最大）必须是 v=1（画布顶部=字形头顶）
    expect(vs[0]).toBeCloseTo(0, 5);
    expect(vs[vs.length - 1]).toBeCloseTo(1, 5);
  });
});
