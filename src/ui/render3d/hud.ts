import type { LiveGame } from '../../core/live/engine';
import { timingWindow } from '../../core/live/engine';
import type { LP } from '../../core/live/model';
import type { Court3D } from './court3d';

export interface Popup { x: number; y: number; z: number; text: string; t: number; color: string; big?: boolean }
export interface HudOpts { ctlIds: Set<string>; banner: { text: string; sub?: string; t: number } | null; popups: Popup[]; label?: string | null; inboundHint?: string | null }

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif';

/** 转播风格的 2D 叠层：比分牌、字幕条、飘字、蓄力条、球员名牌。 */
export class Hud {
  w = 800; h = 450; dpr = 1;
  constructor(private cv: HTMLCanvasElement, private ctx: CanvasRenderingContext2D) {}
  resize(cssW: number, cssH: number, dpr: number) { this.w = cssW; this.h = cssH; this.dpr = dpr; this.cv.width = Math.round(cssW * dpr); this.cv.height = Math.round(cssH * dpr); }

  draw(g: LiveGame, court: Court3D, o: HudOpts) {
    const c = this.ctx; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, this.w, this.h);
    const pt: [number, number] = [0, 0];
    // 名牌与控制标记
    for (const side of g.sides) for (const p of side.court) {
      const ctl = o.ctlIds.has(p.id); const holder = g.ball.holder === p; if (!ctl && !holder) continue;
      if (!court.projectPlayer(p, p.h / 100 + 0.35 + (p.act === 'finish' ? 0.6 : 0), pt)) continue;
      if (ctl) { c.fillStyle = '#ffe066'; c.beginPath(); c.moveTo(pt[0], pt[1] + 2); c.lineTo(pt[0] - 7, pt[1] - 10); c.lineTo(pt[0] + 7, pt[1] - 10); c.closePath(); c.fill(); }
      if (ctl && (p.act === 'shoot' || (g.ft && g.ft.shooter === p && g.ft.shooting))) this.meter(g, p, pt[0], pt[1] - 22);
    }
    // 名牌：只给受控球员和持球人，互相错开不遮挡
    const used: { x: number; y: number; w: number }[] = [];
    for (const side of g.sides) for (const p of side.court) {
      if (!o.ctlIds.has(p.id) && g.ball.holder !== p) continue; if (!court.projectPlayer(p, court.liftOf(p), pt)) continue;
      let ty = pt[1] + 16; const tw = 150; for (let k = 0; k < 4; k++) { const hit = used.find((u) => Math.abs(u.x - pt[0]) < (u.w + tw) / 2 && Math.abs(u.y - ty) < 24); if (!hit) break; ty = hit.y + 25; }
      used.push({ x: pt[0], y: ty, w: tw }); this.tag(p, pt[0], ty, side.team.colors[0]);
    }
    this.popups(court, o.popups);
    this.offscreenArrow(court);
    this.board(g);
    this.banner(o.banner);
    if (o.inboundHint) this.inboundHint(o.inboundHint);
    if (o.label) { c.fillStyle = 'rgba(8,10,18,.8)'; rr(c, 14, this.h - 52, 210, 36, 8); c.fill(); c.fillStyle = '#ff7a59'; c.font = `800 18px ${FONT}`; c.textAlign = 'left'; c.fillText(`● ${o.label}`, 28, this.h - 27); }
  }
  /** 边线/底线发球：提示按哪个键发球，一直显示到球发出去为止（不像 banner 那样自动淡出）。 */
  private inboundHint(text: string) {
    const c = this.ctx; const s = Math.max(0.7, Math.min(1.25, this.w / 1000));
    const bw = Math.min(this.w * 0.7, 360 * s), bh = 40 * s, x = this.w / 2 - bw / 2, y = this.h * 0.68 - bh / 2;
    c.fillStyle = 'rgba(10,13,22,.88)'; rr(c, x, y, bw, bh, 10 * s); c.fill(); c.strokeStyle = 'rgba(255,213,90,.6)'; c.lineWidth = 1.5; c.stroke();
    c.textAlign = 'center'; c.fillStyle = '#ffd55a'; c.font = `800 ${16 * s}px ${FONT}`; c.fillText(text, this.w / 2, y + bh / 2 + 6 * s);
  }

  private tag(p: LP, x: number, y: number, col: string) {
    const c = this.ctx; const s = Math.max(0.8, Math.min(1.2, this.w / 1000)); c.font = `700 ${Math.round(13 * s)}px ${FONT}`; const txt = `${p.num}  ${p.name}`; const tw = c.measureText(txt).width + 16;
    c.fillStyle = 'rgba(8,10,18,.78)'; rr(c, x - tw / 2, y, tw, 20 * s, 5); c.fill(); c.fillStyle = col; c.fillRect(x - tw / 2, y, 4, 20 * s);
    c.fillStyle = '#f3f6ff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, x + 2, y + 10.5 * s); c.textBaseline = 'alphabetic';
  }
  private meter(g: LiveGame, p: LP, x: number, y: number) {
    const c = this.ctx; const w = Math.max(90, this.w * 0.09), h = 9; const W = timingWindow(g, p); const m = g.ft && g.ft.shooter === p ? g.ft.meter : p.meter;
    c.fillStyle = 'rgba(8,10,18,.82)'; rr(c, x - w / 2 - 3, y - h - 3, w + 6, h + 6, 4); c.fill(); c.fillStyle = '#2a3347'; c.fillRect(x - w / 2, y - h, w, h);
    c.fillStyle = '#42d37c'; c.fillRect(x - w / 2 + w * (0.9 - W), y - h, w * 2 * W, h); c.fillStyle = '#c8ffd9'; c.fillRect(x - w / 2 + w * (0.9 - W * 0.4), y - h, w * W * 0.8, h);
    c.fillStyle = '#fff'; c.fillRect(x - w / 2 + w * Math.min(1.1, Math.max(0, m)) - 1.5, y - h - 3, 3, h + 6);
  }
  /** 受控球员离球太远被镜头裁出画面时，在屏幕边缘画指向箭头 + 距离 */
  private offscreenArrow(court: Court3D) {
    const o = court.ctlOffscreen; if (!o) return;
    const c = this.ctx; const cx = this.w / 2, cy = this.h / 2;
    const dx = Math.cos(o.ang), dy = Math.sin(o.ang);
    const margin = 34; const hw = Math.max(1, this.w / 2 - margin), hh = Math.max(1, this.h / 2 - margin);
    const s = Math.min(Math.abs(dx) > 1e-4 ? hw / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-4 ? hh / Math.abs(dy) : Infinity);
    const ax = cx + dx * s, ay = cy + dy * s;
    c.save(); c.translate(ax, ay); c.rotate(o.ang);
    c.fillStyle = '#ffd55a'; c.strokeStyle = 'rgba(8,10,18,.85)'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(14, 0); c.lineTo(-10, -9); c.lineTo(-10, 9); c.closePath(); c.stroke(); c.fill();
    c.restore();
    const label = `${Math.round(o.dist)}m`;
    c.font = `800 13px ${FONT}`; c.textAlign = 'center'; c.lineWidth = 4; c.strokeStyle = 'rgba(8,10,18,.9)'; c.fillStyle = '#fff';
    const lx = ax - dx * 24, ly = ay - dy * 24;
    c.strokeText(label, lx, ly); c.fillText(label, lx, ly);
  }
  private popups(court: Court3D, list: Popup[]) {
    const c = this.ctx; const pt: [number, number] = [0, 0];
    for (const p of list) {
      if (!court.project(p.x, p.y, p.z + p.t * 0.9, pt)) continue; c.globalAlpha = Math.max(0, 1 - p.t / 1.3);
      c.font = `900 ${Math.round((p.big ? 34 : 22) * Math.max(0.8, Math.min(1.3, this.w / 1000)))}px ${FONT}`; c.textAlign = 'center'; c.lineWidth = 5; c.strokeStyle = 'rgba(8,10,18,.85)'; c.strokeText(p.text, pt[0], pt[1]); c.fillStyle = p.color; c.fillText(p.text, pt[0], pt[1]);
    }
    c.globalAlpha = 1;
  }
  private board(g: LiveGame) {
    const c = this.ctx; const s = Math.max(0.62, Math.min(1.25, Math.min(this.w / 980, this.h / 540)));
    const bw = 430 * s, bh = 56 * s, x0 = this.w / 2 - bw / 2, y0 = 8;
    const grad = c.createLinearGradient(0, y0, 0, y0 + bh); grad.addColorStop(0, 'rgba(18,22,36,.96)'); grad.addColorStop(1, 'rgba(8,10,18,.96)');
    c.fillStyle = grad; rr(c, x0, y0, bw, bh, 10 * s); c.fill(); c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 1; c.stroke();
    const side = (i: 0 | 1) => {
      const t = g.sides[i].team; const left = i === 0; const px = left ? x0 + 10 * s : x0 + bw - 10 * s;
      c.fillStyle = t.colors[0]; c.fillRect(left ? x0 : x0 + bw - 8 * s, y0 + 6 * s, 8 * s, bh - 12 * s);
      c.fillStyle = t.colors[1]; c.fillRect(left ? x0 + 8 * s : x0 + bw - 10 * s, y0 + 6 * s, 2 * s, bh - 12 * s);
      c.textAlign = left ? 'left' : 'right'; c.fillStyle = '#e8eefc'; c.font = `800 ${17 * s}px ${FONT}`; c.fillText(t.short, px + (left ? 10 * s : -10 * s), y0 + 24 * s);
      c.font = `900 ${34 * s}px ${FONT}`; c.fillText(String(g.score[i]), left ? x0 + 118 * s : x0 + bw - 118 * s, y0 + 46 * s - 0);
      c.textAlign = left ? 'left' : 'right'; c.font = `${10.5 * s}px ${FONT}`; c.fillStyle = g.sides[i].fouls >= 5 ? '#ff8a6b' : '#8d97b3'; c.fillText(`犯规 ${g.sides[i].fouls}${g.sides[i].fouls >= 5 ? ' · 罚球线' : ''}  暂停 ${g.sides[i].timeouts}`, px + (left ? 10 * s : -10 * s), y0 + 46 * s);
      if (g.off === i) { c.fillStyle = '#ffd55a'; c.beginPath(); const ax = left ? x0 + 104 * s : x0 + bw - 104 * s; c.moveTo(ax, y0 + 36 * s); c.lineTo(ax + (left ? -9 : 9) * s, y0 + 31 * s); c.lineTo(ax + (left ? -9 : 9) * s, y0 + 41 * s); c.closePath(); c.fill(); }
    };
    side(0); side(1);
    c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = `800 ${24 * s}px ui-monospace,Menlo,Consolas,monospace`;
    const sec = Math.max(0, g.t); c.fillText(`${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`, this.w / 2, y0 + 28 * s);
    c.font = `${11.5 * s}px ${FONT}`; c.fillStyle = '#9fb0d8'; c.fillText(g.q > g.rules.quarters ? `加时 ${g.q - g.rules.quarters}` : `第 ${g.q} 节`, this.w / 2 - 28 * s, y0 + 47 * s);
    c.fillStyle = g.sc <= 5 && g.scOn ? '#ff6b57' : '#ffd55a'; c.font = `800 ${17 * s}px ui-monospace,Menlo,Consolas,monospace`; c.fillText(g.scOn ? String(Math.max(0, Math.ceil(g.sc))) : String(g.rules.shotClock), this.w / 2 + 28 * s, y0 + 48 * s);
  }
  private banner(b: HudOpts['banner']) {
    if (!b) return; const c = this.ctx; const s = Math.max(0.7, Math.min(1.25, this.w / 1000)); const a = Math.min(1, b.t * 4, (2.4 - b.t) * 2); c.globalAlpha = Math.max(0, a);
    const bw = Math.min(this.w * 0.82, 560 * s), bh = (b.sub ? 66 : 48) * s, x = this.w / 2 - bw / 2, y = this.h * 0.8 - bh / 2;
    const grad = c.createLinearGradient(x, 0, x + bw, 0); grad.addColorStop(0, 'rgba(10,13,22,.94)'); grad.addColorStop(1, 'rgba(10,13,22,.7)');
    c.fillStyle = grad; rr(c, x, y, bw, bh, 10 * s); c.fill(); c.fillStyle = '#ffd55a'; c.fillRect(x, y, 5 * s, bh);
    c.textAlign = 'left'; c.fillStyle = '#fff'; c.font = `800 ${24 * s}px ${FONT}`; c.fillText(b.text, x + 18 * s, y + (b.sub ? 30 : 32) * s);
    if (b.sub) { c.fillStyle = '#9fb0d8'; c.font = `${13 * s}px ${FONT}`; c.fillText(b.sub, x + 18 * s, y + 52 * s); }
    c.globalAlpha = 1;
  }
}
