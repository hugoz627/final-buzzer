import * as THREE from 'three';
import { COURT_L, COURT_W, HOOP_X_LEFT, HOOP_X_RIGHT, HOOP_Y, LANE_L, LANE_W, THREE_CORNER, THREE_R, GAME_NAME } from '../../core/constants';

/** 地板贴图覆盖的世界范围（米） */
export const FLOOR = { x0: -4, x1: COURT_L + 4, z0: -3.2, z1: COURT_W + 3.2 };
const PPM = 62;

function rng(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

export function makeFloorTexture(primary: string, secondary: string, nick: string, quality = 1): THREE.CanvasTexture {
  const ppm = Math.round(PPM * quality);
  const W = Math.round((FLOOR.x1 - FLOOR.x0) * ppm), Hh = Math.round((FLOOR.z1 - FLOOR.z0) * ppm);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh; const c = cv.getContext('2d')!;
  const X = (x: number) => (x - FLOOR.x0) * ppm, Z = (z: number) => (z - FLOOR.z0) * ppm;
  const r = rng(11);
  // 木地板：沿场长方向的条板
  const plank = 0.19 * ppm;
  for (let y = 0; y < Hh; y += plank) {
    const tone = 0.95 + r() * 0.08;
    const base = `rgb(${Math.round(190 * tone)},${Math.round(132 * tone)},${Math.round(70 * tone)})`;
    c.fillStyle = base; c.fillRect(0, y, W, plank);
    // 条板接缝（错缝）：线很淡，远处缩小时不会发花
    c.fillStyle = 'rgba(60,32,12,0.16)'; c.fillRect(0, y + plank - 1, W, 1);
    for (let x = -r() * 3 * ppm; x < W; x += (2.4 + r() * 2.4) * ppm) { c.fillStyle = 'rgba(60,32,12,0.14)'; c.fillRect(x, y, 1, plank); }
    // 木纹
    c.strokeStyle = `rgba(110,62,24,${0.03 + r() * 0.03})`; c.lineWidth = 1;
    for (let k = 0; k < 4; k++) { const yy = y + r() * plank; c.beginPath(); c.moveTo(0, yy); for (let x = 0; x < W; x += 80) c.lineTo(x, yy + Math.sin(x * 0.01 + k) * 1.2); c.stroke(); }
  }
  // 场外一圈压暗（边线外的木地板）
  c.fillStyle = 'rgba(40,22,8,0.34)';
  c.fillRect(0, 0, W, Z(0)); c.fillRect(0, Z(COURT_W), W, Hh - Z(COURT_W)); c.fillRect(0, Z(0), X(0), Z(COURT_W) - Z(0)); c.fillRect(X(COURT_L), Z(0), W - X(COURT_L), Z(COURT_W) - Z(0));
  // 油漆区
  for (const left of [true, false]) {
    const x0 = left ? 0 : COURT_L - LANE_L, x1 = left ? LANE_L : COURT_L;
    c.fillStyle = primary; c.globalAlpha = 0.9; c.fillRect(X(x0), Z(HOOP_Y - LANE_W / 2), X(x1) - X(x0), LANE_W * ppm); c.globalAlpha = 1;
    // 端线外的底色区域（带队名）
    c.fillStyle = primary; c.globalAlpha = 0.78; c.fillRect(left ? 0 : X(COURT_L), Z(0), left ? X(0) : W - X(COURT_L), COURT_W * ppm); c.globalAlpha = 1;
    c.save(); c.translate(left ? X(-1.9) : X(COURT_L + 1.9), Z(HOOP_Y)); c.rotate(left ? -Math.PI / 2 : Math.PI / 2);
    c.fillStyle = secondary; c.font = `900 ${Math.round(1.05 * ppm)}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(nick, 0, 0); c.restore();
  }
  // 中圈
  c.fillStyle = primary; c.globalAlpha = 0.92; c.beginPath(); c.arc(X(COURT_L / 2), Z(HOOP_Y), 1.8 * ppm, 0, 6.283); c.fill(); c.globalAlpha = 1;
  c.fillStyle = secondary; c.beginPath(); c.arc(X(COURT_L / 2), Z(HOOP_Y), 1.35 * ppm, 0, 6.283); c.fill();
  // 原创中圈标志：球 + 哨子圆环
  c.save(); c.translate(X(COURT_L / 2), Z(HOOP_Y)); c.fillStyle = primary;
  c.beginPath(); c.arc(0, -0.05 * ppm, 0.62 * ppm, 0, 6.283); c.fill(); c.strokeStyle = secondary; c.lineWidth = 0.05 * ppm;
  c.beginPath(); c.arc(0, -0.05 * ppm, 0.62 * ppm, 0, 6.283); c.moveTo(-0.62 * ppm, -0.05 * ppm); c.lineTo(0.62 * ppm, -0.05 * ppm); c.moveTo(0, -0.67 * ppm); c.lineTo(0, 0.57 * ppm); c.stroke();
  c.fillStyle = primary; c.font = `900 ${Math.round(0.34 * ppm)}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(GAME_NAME, 0, 0.78 * ppm);
  c.restore();
  // 线条
  c.strokeStyle = '#f6f3ea'; c.lineWidth = 0.05 * ppm; c.lineCap = 'butt';
  c.strokeRect(X(0), Z(0), COURT_L * ppm, COURT_W * ppm);
  c.beginPath(); c.moveTo(X(COURT_L / 2), Z(0)); c.lineTo(X(COURT_L / 2), Z(COURT_W)); c.stroke();
  c.beginPath(); c.arc(X(COURT_L / 2), Z(HOOP_Y), 1.8 * ppm, 0, 6.283); c.stroke();
  for (const left of [true, false]) {
    const dir = left ? 1 : -1; const bx = left ? 0 : COURT_L; const hx = left ? HOOP_X_LEFT : HOOP_X_RIGHT;
    c.strokeRect(X(left ? 0 : COURT_L - LANE_L), Z(HOOP_Y - LANE_W / 2), LANE_L * ppm, LANE_W * ppm);
    c.beginPath(); c.arc(X(bx + dir * LANE_L), Z(HOOP_Y), 1.8 * ppm, left ? -Math.PI / 2 : Math.PI / 2, left ? Math.PI / 2 : Math.PI * 1.5); c.stroke();
    c.save(); c.setLineDash([0.26 * ppm, 0.26 * ppm]); c.beginPath(); c.arc(X(bx + dir * LANE_L), Z(HOOP_Y), 1.8 * ppm, left ? Math.PI / 2 : -Math.PI / 2, left ? Math.PI * 1.5 : Math.PI / 2); c.stroke(); c.restore();
    const cx = Math.sqrt(THREE_R * THREE_R - THREE_CORNER * THREE_CORNER);
    c.beginPath(); c.moveTo(X(bx), Z(HOOP_Y - THREE_CORNER)); c.lineTo(X(hx + dir * cx), Z(HOOP_Y - THREE_CORNER)); c.moveTo(X(bx), Z(HOOP_Y + THREE_CORNER)); c.lineTo(X(hx + dir * cx), Z(HOOP_Y + THREE_CORNER)); c.stroke();
    const a0 = Math.asin(THREE_CORNER / THREE_R); c.beginPath();
    for (let i = 0; i <= 40; i++) { const a = -a0 + (2 * a0 * i) / 40; const px = X(hx + dir * Math.cos(a) * THREE_R), pz = Z(HOOP_Y + Math.sin(a) * THREE_R); if (i === 0) c.moveTo(px, pz); else c.lineTo(px, pz); } c.stroke();
    c.beginPath(); c.arc(X(hx), Z(HOOP_Y), 1.25 * ppm, left ? -Math.PI / 2 : Math.PI / 2, left ? Math.PI / 2 : Math.PI * 1.5); c.stroke();
    // 罚球线两侧标记
    for (const s of [-1, 1]) for (const off of [1.8, 2.7, 3.6]) { c.beginPath(); c.moveTo(X(bx + dir * off), Z(HOOP_Y + s * LANE_W / 2)); c.lineTo(X(bx + dir * off), Z(HOOP_Y + s * (LANE_W / 2 + 0.2))); c.stroke(); }
  }
  // 清漆高光层：整体略微泛亮
  const g = c.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(255,255,255,0.05)'); g.addColorStop(0.5, 'rgba(255,255,255,0.0)'); g.addColorStop(1, 'rgba(255,255,255,0.05)'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
