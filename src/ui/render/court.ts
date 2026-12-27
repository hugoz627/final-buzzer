import { COURT_L, COURT_W, HOOP_X_LEFT, HOOP_X_RIGHT, HOOP_Y, LANE_L, LANE_W, THREE_CORNER, THREE_R, FT_DIST, GAME_NAME_EN } from '../../core/constants';
import type { LiveGame } from '../../core/live/engine';
import type { LP } from '../../core/live/model';
import { timingWindow } from '../../core/live/engine';

export interface Popup { x: number; y: number; z: number; text: string; t: number; color: string; big?: boolean }
export interface DrawOpts {
  time: number; ctlIds: Set<string>; passHint: string | null; banner: { text: string; sub?: string; t: number } | null; showHud: boolean;
  hudNames: [string, string]; paused?: boolean; popups: Popup[]; netAnim: [number, number];
}

const FLOOR_A = '#c98f52', FLOOR_B = '#b97d43';
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const SKINS = ['#f1c6a0', '#e0a97c', '#c68b5b', '#a46a3f', '#7d4b2a', '#5a3520'];

export class CourtRenderer {
  private camX = COURT_L / 2;
  private W = 800; private H = 450; private ppm = 60; private floorTop = 100; private floorH = 300;
  private trail: { x: number; y: number; z: number }[] = [];
  private crowd: { x: number; y: number; c: string; r: number }[] = [];
  constructor(private ctx: CanvasRenderingContext2D) { this.genCrowd(); }

  private genCrowd() {
    let s = 7;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const pal = ['#2b3a55', '#46324f', '#593a3a', '#33503f', '#4a4a5c', '#6b5a3a', '#2d4a5a'];
    for (let i = 0; i < 900; i++) this.crowd.push({ x: rnd(), y: rnd(), c: pal[Math.floor(rnd() * pal.length)], r: 0.6 + rnd() * 0.6 });
  }

  resize(w: number, h: number) {
    this.W = w; this.H = h;
    this.floorTop = h * 0.3; this.floorH = h * 0.52;
    const vis = w / h > 1.5 ? 19 : 16;
    this.ppm = w / vis;
  }
  /** 世界 → 屏幕 */
  proj(x: number, y: number, z = 0): [number, number, number] {
    const d = Math.max(-0.3, Math.min(1.6, y / COURT_W));
    const sc = 0.74 + 0.26 * d;
    const sx = this.W / 2 + (x - this.camX) * this.ppm * sc;
    const sy = this.floorTop + this.floorH * (d * (0.74 + 0.26 * d)) - z * this.ppm * sc;
    return [sx, sy, this.ppm * sc];
  }
  private path(pts: [number, number][], z = 0, close = false) {
    const c = this.ctx; c.beginPath();
    pts.forEach(([x, y], i) => { const [sx, sy] = this.proj(x, y, z); if (i === 0) c.moveTo(sx, sy); else c.lineTo(sx, sy); });
    if (close) c.closePath();
  }

  draw(g: LiveGame, o: DrawOpts) {
    const c = this.ctx;
    // 摄像机：跟随球（或持球人），平滑
    const b = g.ball;
    const fx = b.mode === 'held' && b.holder ? b.holder.x + b.holder.fx * 1.5 : b.x;
    const vis = this.W / this.ppm;
    const target = Math.max(vis / 2 - 1.2, Math.min(COURT_L - vis / 2 + 1.2, fx));
    this.camX += (target - this.camX) * 0.1;
    c.save();
    c.clearRect(0, 0, this.W, this.H);
    this.drawArena(g, o);
    this.drawFloor(g, o);
    this.drawHoop(HOOP_X_LEFT, 0, o.netAnim[0]);
    this.drawHoop(HOOP_X_RIGHT, 1, o.netAnim[1]);
    // 实体按深度排序
    const ents: { y: number; fn: () => void }[] = [];
    const all = [...g.sides[0].court, ...g.sides[1].court];
    for (const p of all) ents.push({ y: p.y, fn: () => this.drawPlayer(p, g, o) });
    this.trail.push({ x: b.x, y: b.y, z: b.z }); if (this.trail.length > 7) this.trail.shift();
    ents.push({ y: b.y + 0.01, fn: () => this.drawBall(g, o) });
    ents.sort((a, b2) => a.y - b2.y);
    // 阴影先画
    for (const p of all) this.drawShadow(p, g);
    this.drawBallShadow(g);
    for (const e of ents) e.fn();
    this.drawNets(g, o);
    this.drawPopups(o);
    if (o.showHud) this.drawHud(g, o);
    c.restore();
  }

  private drawArena(g: LiveGame, o: DrawOpts) {
    const c = this.ctx; const W = this.W;
    const grad = c.createLinearGradient(0, 0, 0, this.floorTop + 30);
    grad.addColorStop(0, '#07090f'); grad.addColorStop(1, '#141a2a');
    c.fillStyle = grad; c.fillRect(0, 0, W, this.floorTop + 40);
    // 观众席
    const ph = this.floorTop - 34;
    for (const d of this.crowd) {
      const x = ((d.x * W * 1.6 - this.camX * 6) % (W * 1.6) + W * 1.6) % (W * 1.6) - W * 0.3;
      const y = 6 + d.y * ph * 0.92;
      const sway = Math.sin(o.time * 2 + d.x * 40) * 0.6;
      c.fillStyle = d.c; c.globalAlpha = 0.5 + 0.35 * d.y; c.beginPath(); c.arc(x, y + sway, 3.2 * d.r * (this.W / 900), 0, 6.283); c.fill();
    }
    c.globalAlpha = 1;
    // 灯带
    const lg = c.createLinearGradient(0, ph - 6, 0, ph + 4); lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(255,255,255,0.08)');
    c.fillStyle = lg; c.fillRect(0, ph - 6, W, 10);
    // LED 广告牌
    const bh = 26 * (this.H / 450);
    c.fillStyle = '#0b0d14'; c.fillRect(0, this.floorTop - bh - 4, W, bh);
    c.fillStyle = g.sides[0].team.colors[0]; c.fillRect(0, this.floorTop - bh - 4, W, 2);
    c.font = `bold ${Math.round(bh * 0.55)}px system-ui, sans-serif`; c.textBaseline = 'middle';
    const txt = `${GAME_NAME_EN.toUpperCase()}   ·   ${g.sides[0].team.abbr} vs ${g.sides[1].team.abbr}   ·   `;
    const tw = c.measureText(txt).width; const off = -((o.time * 40 + this.camX * 20) % tw);
    c.fillStyle = '#7fd1ff';
    for (let x = off; x < W; x += tw) c.fillText(txt, x, this.floorTop - bh / 2 - 4);
  }

  private drawFloor(g: LiveGame, _o: DrawOpts) {
    const c = this.ctx;
    // 地板（含场外的一圈）
    this.path([[-12, -0.01], [COURT_L + 12, -0.01], [COURT_L + 12, COURT_W + 6], [-12, COURT_W + 6]], 0, true);
    const [, y0] = this.proj(0, 0); const [, y1] = this.proj(0, COURT_W + 6);
    const fg = c.createLinearGradient(0, y0, 0, y1); fg.addColorStop(0, FLOOR_B); fg.addColorStop(0.7, FLOOR_A); fg.addColorStop(1, '#8c5a2e');
    c.fillStyle = fg; c.fill();
    c.fillStyle = 'rgba(8,10,18,0.42)';
    for (const r of [[-12, COURT_L + 12, COURT_W, COURT_W + 6], [-12, 0, -0.01, COURT_W], [COURT_L, COURT_L + 12, -0.01, COURT_W]] as const) { this.path([[r[0], r[2]], [r[1], r[2]], [r[1], r[3]], [r[0], r[3]]], 0, true); c.fill(); }
    // 球场外侧
    const out = (x0: number, y0b: number, x1: number, y1b: number) => { this.path([[x0, y0b], [x1, y0b], [x1, y1b], [x0, y1b]], 0, true); c.fill(); };
    void out;
    // 油漆区
    const [pc, sc2] = g.sides[0].team.colors;
    c.fillStyle = pc; c.globalAlpha = 0.62;
    for (const left of [true, false]) {
      const x0 = left ? 0 : COURT_L - LANE_L, x1 = left ? LANE_L : COURT_L;
      this.path([[x0, HOOP_Y - LANE_W / 2], [x1, HOOP_Y - LANE_W / 2], [x1, HOOP_Y + LANE_W / 2], [x0, HOOP_Y + LANE_W / 2]], 0, true); c.fill();
    }
    c.globalAlpha = 1;
    // 中圈标志
    c.fillStyle = pc; c.globalAlpha = 0.75; this.circle(COURT_L / 2, HOOP_Y, 1.8, true); c.globalAlpha = 1;
    c.fillStyle = sc2; c.globalAlpha = 0.9; this.circle(COURT_L / 2, HOOP_Y, 1.2, true); c.globalAlpha = 1;
    // 线
    c.strokeStyle = '#f7f4ea'; c.lineWidth = Math.max(1.5, this.ppm * 0.035);
    this.path([[0, 0], [COURT_L, 0], [COURT_L, COURT_W], [0, COURT_W]], 0, true); c.stroke();
    this.path([[COURT_L / 2, 0], [COURT_L / 2, COURT_W]]); c.stroke();
    this.circle(COURT_L / 2, HOOP_Y, 1.8, false);
    for (const left of [true, false]) {
      const dir = left ? 1 : -1; const bx = left ? 0 : COURT_L; const hx = left ? HOOP_X_LEFT : HOOP_X_RIGHT;
      // 油漆区
      this.path([[bx, HOOP_Y - LANE_W / 2], [bx + dir * LANE_L, HOOP_Y - LANE_W / 2], [bx + dir * LANE_L, HOOP_Y + LANE_W / 2], [bx, HOOP_Y + LANE_W / 2]]); c.stroke();
      // 罚球圈
      this.arc(bx + dir * LANE_L, HOOP_Y, 1.8, left ? -Math.PI / 2 : Math.PI / 2, left ? Math.PI / 2 : Math.PI * 1.5);
      // 三分线
      const ay = Math.sqrt(THREE_R * THREE_R - 0); void ay;
      const cornerX = Math.sqrt(THREE_R * THREE_R - THREE_CORNER * THREE_CORNER);
      this.path([[bx, HOOP_Y - THREE_CORNER], [hx + dir * cornerX, HOOP_Y - THREE_CORNER]]); c.stroke();
      this.path([[bx, HOOP_Y + THREE_CORNER], [hx + dir * cornerX, HOOP_Y + THREE_CORNER]]); c.stroke();
      const a0 = Math.asin(THREE_CORNER / THREE_R);
      const pts: [number, number][] = [];
      for (let i = 0; i <= 28; i++) { const a = -a0 + (2 * a0 * i) / 28; pts.push([hx + dir * Math.cos(a) * THREE_R, HOOP_Y + Math.sin(a) * THREE_R]); }
      this.path(pts); c.stroke();
      // 限制区
      const rp: [number, number][] = [];
      for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 + (Math.PI * i) / 12; rp.push([hx + dir * Math.cos(a) * 1.25, HOOP_Y + Math.sin(a) * 1.25]); }
      this.path(rp); c.stroke();
      void FT_DIST;
    }
  }
  private circle(x: number, y: number, r: number, fill: boolean) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 32; i++) { const a = (i / 32) * Math.PI * 2; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
    this.path(pts, 0, true); if (fill) this.ctx.fill(); else this.ctx.stroke();
  }
  private arc(x: number, y: number, r: number, a0: number, a1: number) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 18; i++) { const a = a0 + ((a1 - a0) * i) / 18; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
    this.path(pts); this.ctx.stroke();
  }

  private drawHoop(hx: number, _side: number, _net: number) {
    const c = this.ctx; const dir = hx < COURT_L / 2 ? -1 : 1;
    const bx = hx + dir * 0.62;
    // 立柱
    const [px0, py0] = this.proj(bx + dir * 0.6, HOOP_Y, 0); const [px1, py1] = this.proj(bx + dir * 0.2, HOOP_Y, 2.9);
    c.strokeStyle = '#2c3140'; c.lineWidth = Math.max(3, this.ppm * 0.07); c.beginPath(); c.moveTo(px0, py0); c.lineTo(px1, py1); c.stroke();
    // 篮板
    const pts = [[bx, HOOP_Y - 0.9, 2.9], [bx, HOOP_Y + 0.9, 2.9], [bx, HOOP_Y + 0.9, 3.95], [bx, HOOP_Y - 0.9, 3.95]] as const;
    c.beginPath(); pts.forEach(([x, y, z], i) => { const [sx, sy] = this.proj(x, y, z); if (i === 0) c.moveTo(sx, sy); else c.lineTo(sx, sy); }); c.closePath();
    c.fillStyle = 'rgba(235,242,255,0.55)'; c.fill(); c.strokeStyle = '#e8eefc'; c.lineWidth = 2; c.stroke();
    const inner = [[bx, HOOP_Y - 0.3, 3.05], [bx, HOOP_Y + 0.3, 3.05], [bx, HOOP_Y + 0.3, 3.5], [bx, HOOP_Y - 0.3, 3.5]] as const;
    c.beginPath(); inner.forEach(([x, y, z], i) => { const [sx, sy] = this.proj(x, y, z); if (i === 0) c.moveTo(sx, sy); else c.lineTo(sx, sy); }); c.closePath(); c.strokeStyle = '#d9533c'; c.lineWidth = 1.5; c.stroke();
    // 篮筐后半
    this.rim(hx, true);
  }
  private rim(hx: number, back: boolean) {
    const c = this.ctx; c.strokeStyle = '#f26a2e'; c.lineWidth = Math.max(2, this.ppm * 0.04);
    const pts: [number, number, number][] = [];
    const a0 = back ? Math.PI : 0, a1 = back ? Math.PI * 2 : Math.PI;
    for (let i = 0; i <= 14; i++) { const a = a0 + ((a1 - a0) * i) / 14; pts.push(this.proj(hx + Math.cos(a) * 0.23, HOOP_Y + Math.sin(a) * 0.23, 3.05)); }
    c.beginPath(); pts.forEach(([x, y], i) => { if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); }); c.stroke();
  }
  private drawNets(g: LiveGame, o: DrawOpts) {
    const c = this.ctx;
    for (const [i, hx] of [[0, HOOP_X_LEFT], [1, HOOP_X_RIGHT]] as const) {
      this.rim(hx, false);
      const sway = o.netAnim[i] > 0 ? Math.sin(o.netAnim[i] * 18) * 0.06 * Math.min(1, o.netAnim[i] * 2) : 0;
      const stretch = o.netAnim[i] > 0 ? 0.25 * Math.min(1, o.netAnim[i] * 3) : 0;
      c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 1;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const [x0, y0] = this.proj(hx + Math.cos(a) * 0.23, HOOP_Y + Math.sin(a) * 0.23, 3.05);
        const [x1, y1] = this.proj(hx + Math.cos(a + 0.6) * 0.12 + sway, HOOP_Y + Math.sin(a + 0.6) * 0.12, 2.62 - stretch);
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      }
    }
    void g;
  }

  private drawShadow(p: LP, g: LiveGame) {
    const c = this.ctx; const [sx, sy, u] = this.proj(p.x, p.y, 0);
    const lift = this.lift(p, g);
    c.fillStyle = `rgba(0,0,0,${0.32 - lift * 0.1})`; c.beginPath(); c.ellipse(sx, sy, u * 0.46 * (1 - lift * 0.15), u * 0.15, 0, 0, 6.283); c.fill();
  }
  private drawBallShadow(g: LiveGame) {
    const b = g.ball; const c = this.ctx; const [sx, sy, u] = this.proj(b.x, b.y, 0);
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(sx, sy, u * 0.16 * (1 - Math.min(0.6, b.z * 0.1)), u * 0.06, 0, 0, 6.283); c.fill();
  }
  private lift(p: LP, _g: LiveGame): number {
    if (p.act === 'finish') { const u = Math.min(1, p.actT / Math.max(0.1, p.actDur)); return Math.max(0, Math.sin(Math.PI * Math.max(0, (u - 0.25) / 0.75))) * (p.shotKind === 'dunk' ? 0.85 : 0.55); }
    if (p.act === 'shoot') return Math.min(1, p.meter) * 0.28 * (p.meter > 0.6 ? 1 : 0.4);
    if (p.jumpT > 0) return Math.sin((1 - p.jumpT / 0.52) * Math.PI) * 0.5;
    return 0;
  }

  private drawPlayer(p: LP, g: LiveGame, o: DrawOpts) {
    const c = this.ctx;
    const side = g.sides[p.side]; const [c1, c2] = side.team.colors;
    const [sx, sy0, u] = this.proj(p.x, p.y, 0);
    const lift = this.lift(p, g); const sy = sy0 - lift * u;
    const H = (p.h / 100) * u * 0.98;
    const skin = SKINS[hash(p.id) % SKINS.length];
    const face = Math.cos(p.face) >= 0 ? 1 : -1;
    const sp = Math.hypot(p.vx, p.vy);
    const ph = p.stride * 3.2;
    const hip = sy - H * 0.5; const sh = sy - H * 0.82; const headY = sy - H * 0.92;
    const jersey = p.side === 0 ? c1 : c1; const shorts = c2;
    const ctl = o.ctlIds.has(p.id);
    if (ctl) {
      c.strokeStyle = 'rgba(255,224,102,0.95)'; c.lineWidth = 2.5; c.beginPath(); c.ellipse(sx, sy0, u * 0.55, u * 0.19, 0, 0, 6.283); c.stroke();
    }
    if (o.passHint === p.id) { c.strokeStyle = 'rgba(120,255,170,0.95)'; c.lineWidth = 2.5; c.beginPath(); c.ellipse(sx, sy0, u * 0.5, u * 0.17, 0, 0, 6.283); c.stroke(); }
    c.save(); c.translate(sx, 0); c.scale(face, 1);
    const lw = Math.max(2.2, H * 0.075);
    // 腿
    const swing = Math.min(1, sp / 6) * 0.55;
    c.lineCap = 'round';
    const leg = (a: number, col: string) => {
      const fx = Math.sin(a) * H * 0.2; const kneeY = hip + H * 0.24; const footY = p.act === 'none' || lift < 0.05 ? sy : sy + H * 0.04;
      c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(0, hip); c.lineTo(fx * 0.6, kneeY); c.lineTo(fx, footY); c.stroke();
      c.strokeStyle = '#f2f2f2'; c.lineWidth = lw * 1.25; c.beginPath(); c.moveTo(fx - 0.4, footY - 1); c.lineTo(fx + H * 0.06, footY - 1); c.stroke();
    };
    const sk2 = shadeColor(skin, -18);
    leg(Math.sin(ph) * swing + (p.act === 'shoot' ? 0.1 : 0), sk2); leg(-Math.sin(ph) * swing - (p.act === 'shoot' ? 0.1 : 0), skin);
    // 短裤
    c.fillStyle = shorts; roundRect(c, -H * 0.1, hip - H * 0.06, H * 0.2, H * 0.17, H * 0.03); c.fill();
    // 躯干
    c.fillStyle = jersey; roundRect(c, -H * 0.115, sh, H * 0.23, hip - sh + H * 0.02, H * 0.05); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(-H * 0.115, sh + H * 0.02, H * 0.23, H * 0.018);
    // 号码
    c.fillStyle = c2; c.font = `bold ${Math.max(7, H * 0.1)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.save(); c.scale(face, 1); c.fillText(String(p.num), 0, sh + (hip - sh) * 0.45); c.restore();
    // 手臂
    const holder = g.ball.holder === p;
    c.strokeStyle = skin; c.lineWidth = lw * 0.85;
    const armUp = p.act === 'shoot' || p.act === 'finish' || (p.act === 'ft');
    const shX = H * 0.1;
    if (armUp) {
      const k = p.act === 'shoot' ? Math.min(1, p.meter * 1.4) : Math.min(1, p.actT / Math.max(0.1, p.actDur) * 1.6);
      for (const sgn of [-1, 1]) { c.beginPath(); c.moveTo(sgn * shX * 0.9, sh + H * 0.02); c.lineTo(sgn * H * 0.1 + H * 0.08, sh - H * 0.1 * k - H * 0.02); c.lineTo(H * 0.1 + sgn * H * 0.04, headY - H * (0.12 + 0.12 * k)); c.stroke(); }
    } else if (p.jumpT > 0) {
      for (const sgn of [-1, 1]) { c.beginPath(); c.moveTo(sgn * shX, sh + H * 0.02); c.lineTo(sgn * H * 0.16, sh - H * 0.12); c.lineTo(sgn * H * 0.14, headY - H * 0.2); c.stroke(); }
    } else if (holder) {
      // 运球手
      const bp = this.proj(g.ball.x, g.ball.y, g.ball.z);
      const bxl = (bp[0] - sx) * face; const byl = bp[1];
      c.beginPath(); c.moveTo(H * 0.1, sh + H * 0.04); c.lineTo(Math.max(H * 0.14, Math.min(H * 0.5, bxl)) * 0.7, (sh + byl) / 2); c.lineTo(Math.max(H * 0.18, Math.min(H * 0.55, bxl)), Math.min(hip, byl - 4)); c.stroke();
      c.beginPath(); c.moveTo(-H * 0.1, sh + H * 0.04); c.lineTo(-H * 0.16, sh + H * 0.2 + Math.sin(ph) * 3); c.stroke();
    } else {
      const defending = g.off !== p.side;
      for (const sgn of [-1, 1]) {
        c.beginPath(); c.moveTo(sgn * shX, sh + H * 0.03);
        if (defending && sp < 4) { c.lineTo(sgn * H * 0.24, sh + H * 0.1); c.lineTo(sgn * H * 0.3, sh - H * 0.02); }
        else { const sw = Math.sin(ph + (sgn > 0 ? Math.PI : 0)) * swing * 0.9; c.lineTo(sgn * H * 0.14 + sw * H * 0.12, sh + H * 0.12); c.lineTo(sgn * H * 0.13 + sw * H * 0.2, sh + H * 0.24); }
        c.stroke();
      }
    }
    // 头
    c.fillStyle = skin; c.beginPath(); c.arc(H * 0.02, headY, H * 0.062, 0, 6.283); c.fill();
    c.fillStyle = '#1b1b22'; c.beginPath(); c.arc(H * 0.0, headY - H * 0.015, H * 0.064, Math.PI, 0); c.fill();
    c.restore();
    // 蓄力条
    if (ctl && (p.act === 'shoot' || (g.ft && g.ft.shooter === p && g.ft.shooting))) this.drawMeter(g, p, sx, headY - H * 0.28);
    if (ctl) {
      c.fillStyle = '#ffe066'; c.beginPath(); c.moveTo(sx, headY - H * 0.14); c.lineTo(sx - 6, headY - H * 0.14 - 10); c.lineTo(sx + 6, headY - H * 0.14 - 10); c.closePath(); c.fill();
    }
    // 名牌（球场上的持球人 / 控制者）
    if (ctl || holder) {
      c.font = `600 ${Math.max(10, u * 0.2)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.fillStyle = 'rgba(8,10,18,0.7)'; const nm = `${p.num} ${p.name.split(' ')[1] ?? p.name}`; const tw = c.measureText(nm).width + 10;
      c.fillRect(sx - tw / 2, sy0 + u * 0.28, tw, u * 0.26);
      c.fillStyle = '#f3f6ff'; c.fillText(nm, sx, sy0 + u * 0.48);
    }
  }

  private drawMeter(g: LiveGame, p: LP, sx: number, sy: number) {
    const c = this.ctx; const w = this.ppm * 1.2, h = Math.max(7, this.ppm * 0.12);
    const W = timingWindow(g, p);
    const lo = 0.9 - W, hi = 0.9 + W; const m = g.ft && g.ft.shooter === p ? g.ft.meter : p.meter;
    c.fillStyle = 'rgba(8,10,18,0.78)'; roundRect(c, sx - w / 2 - 3, sy - h - 3, w + 6, h + 6, 4); c.fill();
    c.fillStyle = '#2a3347'; c.fillRect(sx - w / 2, sy - h, w, h);
    c.fillStyle = '#42d37c'; c.fillRect(sx - w / 2 + w * Math.max(0, lo), sy - h, w * (Math.min(1, hi) - Math.max(0, lo)), h);
    c.fillStyle = '#c8ffd9'; c.fillRect(sx - w / 2 + w * (0.9 - W * 0.4), sy - h, w * W * 0.8, h);
    const mx = sx - w / 2 + w * Math.max(0, Math.min(1.1, m));
    c.fillStyle = '#fff'; c.fillRect(mx - 1.5, sy - h - 3, 3, h + 6);
  }

  private drawBall(g: LiveGame, _o: DrawOpts) {
    const c = this.ctx; const b = g.ball;
    if (b.mode === 'dead' && !b.holder) return;
    const [sx, sy, u] = this.proj(b.x, b.y, b.z);
    // 轨迹
    if (b.mode === 'shot' || b.mode === 'pass') {
      for (let i = 0; i < this.trail.length - 1; i++) { const t = this.trail[i]; const [tx, ty, tu] = this.proj(t.x, t.y, t.z); c.fillStyle = `rgba(255,170,80,${(i / this.trail.length) * 0.35})`; c.beginPath(); c.arc(tx, ty, tu * 0.1 * (i / this.trail.length + 0.3), 0, 6.283); c.fill(); }
    }
    const r = u * 0.135;
    const grad = c.createRadialGradient(sx - r * 0.3, sy - r * 0.3, r * 0.2, sx, sy, r);
    grad.addColorStop(0, '#ff9a4d'); grad.addColorStop(1, '#c4521a');
    c.fillStyle = grad; c.beginPath(); c.arc(sx, sy, r, 0, 6.283); c.fill();
    c.strokeStyle = '#3a1a0c'; c.lineWidth = Math.max(1, r * 0.12);
    c.beginPath(); c.arc(sx, sy, r, 0, 6.283); c.stroke();
    c.beginPath(); c.moveTo(sx - r, sy); c.lineTo(sx + r, sy); c.moveTo(sx, sy - r); c.lineTo(sx, sy + r); c.stroke();
  }

  private drawPopups(o: DrawOpts) {
    const c = this.ctx;
    for (const p of o.popups) {
      const [sx, sy, u] = this.proj(p.x, p.y, p.z + p.t * 0.9);
      c.globalAlpha = Math.max(0, 1 - p.t / 1.3);
      c.font = `800 ${Math.round(u * (p.big ? 0.62 : 0.4))}px system-ui, sans-serif`; c.textAlign = 'center'; c.lineWidth = 4; c.strokeStyle = 'rgba(8,10,18,0.8)'; c.strokeText(p.text, sx, sy); c.fillStyle = p.color; c.fillText(p.text, sx, sy);
    }
    c.globalAlpha = 1;
  }

  private drawHud(g: LiveGame, o: DrawOpts) {
    const c = this.ctx; const W = this.W; const s = Math.max(0.6, Math.min(1.25, W / 900, this.H / 520));
    const bw = 360 * s, bh = 52 * s, bx = W / 2 - bw / 2, by = 8;
    c.fillStyle = 'rgba(10,13,22,0.9)'; roundRect(c, bx, by, bw, bh, 10 * s); c.fill();
    const team = (i: 0 | 1, x: number, align: CanvasTextAlign) => {
      const t = g.sides[i].team; c.fillStyle = t.colors[0]; c.fillRect(i === 0 ? bx + 6 * s : bx + bw - 12 * s, by + 8 * s, 6 * s, bh - 16 * s);
      c.textAlign = align; c.fillStyle = '#e8eefc'; c.font = `700 ${14 * s}px system-ui, sans-serif`; c.textBaseline = 'alphabetic'; c.fillText(t.abbr, x, by + 22 * s);
      c.font = `800 ${28 * s}px system-ui, sans-serif`; c.fillText(String(g.score[i]), x, by + 48 * s);
      c.font = `${10 * s}px system-ui, sans-serif`; c.fillStyle = g.sides[i].fouls >= 5 ? '#ff8a6b' : '#8d97b3';
      c.fillText(`犯规 ${g.sides[i].fouls}${g.sides[i].fouls >= 5 ? ' 罚球线' : ''} · 暂停 ${g.sides[i].timeouts}`, align === 'left' ? x + 46 * s : x - 46 * s, by + 46 * s);
    };
    team(0, bx + 20 * s, 'left'); team(1, bx + bw - 20 * s, 'right');
    c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = `800 ${20 * s}px ui-monospace, Menlo, monospace`;
    const sec = Math.max(0, g.t); const clock = sec >= 60 || g.t > 0 ? `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}` : '0:00';
    c.fillText(clock, W / 2, by + 24 * s);
    c.font = `${11 * s}px system-ui, sans-serif`; c.fillStyle = '#9fb0d8';
    c.fillText(g.q > g.rules.quarters ? `加时 ${g.q - g.rules.quarters}` : `第 ${g.q} 节`, W / 2, by + 40 * s);
    // 进攻时钟
    c.fillStyle = g.sc <= 5 && g.scOn ? '#ff6b57' : '#ffd55a'; c.font = `800 ${16 * s}px ui-monospace, Menlo, monospace`;
    c.fillText(g.scOn ? String(Math.max(0, Math.ceil(g.sc))) : String(g.rules.shotClock), W / 2, by + 56 * s + 2);
    // 进攻方向标记
    c.fillStyle = '#8df'; c.font = `${12 * s}px system-ui`; c.fillText(g.off === 0 ? '◀' : '▶', g.off === 0 ? bx + 62 * s : bx + bw - 62 * s, by + 22 * s);
    // 横幅
    if (o.banner) {
      const a = Math.min(1, o.banner.t * 4, (2.4 - o.banner.t) * 2);
      c.globalAlpha = Math.max(0, a);
      const bw2 = Math.min(W * 0.8, 520 * s), bh2 = (o.banner.sub ? 70 : 52) * s;
      c.fillStyle = 'rgba(10,13,22,0.88)'; roundRect(c, W / 2 - bw2 / 2, this.H * 0.82 - bh2 / 2, bw2, bh2, 12 * s); c.fill();
      c.fillStyle = '#ffd55a'; c.fillRect(W / 2 - bw2 / 2, this.H * 0.82 - bh2 / 2, 5 * s, bh2);
      c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = `800 ${24 * s}px system-ui, sans-serif`; c.fillText(o.banner.text, W / 2, this.H * 0.82 + (o.banner.sub ? -4 : 8) * s);
      if (o.banner.sub) { c.fillStyle = '#9fb0d8'; c.font = `${13 * s}px system-ui`; c.fillText(o.banner.sub, W / 2, this.H * 0.82 + 20 * s); }
      c.globalAlpha = 1;
    }
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}
function shadeColor(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16); const r = Math.max(0, Math.min(255, (n >> 16) + amt)), g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt)), b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}
