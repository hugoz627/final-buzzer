import type { InputFrame, InputSource } from '../types';

/** 键盘 + 触屏（虚拟摇杆与按键）。触屏控件是挂在 host 里的 DOM 叠层。 */
export class WebInput implements InputSource {
  private keys = new Set<string>();
  private edge = { b: false, c: false, sw: false, pause: false, to: false };
  private joy = { id: -1, ox: 0, oy: 0, x: 0, y: 0, active: false };
  private btn = { a: false, sprint: false };
  private touchIds = new Map<number, string>();
  private readonly cleanup: (() => void)[] = [];
  private labelEls: Record<string, HTMLElement> = {};
  readonly touch: boolean;

  constructor(private host: HTMLElement, opts: { touch: boolean }) {
    this.touch = opts.touch;
    const kd = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(k)) e.preventDefault();
      if (!this.keys.has(k)) {
        if (k === 'KeyK') this.edge.b = true;
        if (k === 'KeyL') this.edge.c = true;
        if (k === 'KeyQ' || k === 'Tab') this.edge.sw = true;
        if (k === 'Escape' || k === 'KeyP') this.edge.pause = true;
        if (k === 'KeyT') this.edge.to = true;
      }
      this.keys.add(k);
    };
    const ku = (e: KeyboardEvent) => { this.keys.delete(e.code); };
    const blur = () => this.keys.clear();
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku); window.addEventListener('blur', blur);
    this.cleanup.push(() => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur); });
    if (opts.touch) this.buildTouch();
  }

  private buildTouch() {
    const root = document.createElement('div'); root.className = 'touch-layer';
    const zone = document.createElement('div'); zone.className = 'joy-zone';
    const stick = document.createElement('div'); stick.className = 'joy-base'; const knob = document.createElement('div'); knob.className = 'joy-knob'; stick.appendChild(knob);
    zone.appendChild(stick); root.appendChild(zone);
    const mk = (id: string, cls: string, label: string) => { const b = document.createElement('div'); b.className = `tbtn ${cls}`; b.dataset.k = id; const s = document.createElement('span'); s.textContent = label; b.appendChild(s); root.appendChild(b); this.labelEls[id] = s; return b; };
    mk('a', 'tb-a', '投篮'); mk('b', 'tb-b', '传球'); mk('c', 'tb-c', '变向'); mk('sprint', 'tb-s', '冲刺'); mk('sw', 'tb-sw', '换人');
    this.host.appendChild(root);

    const onStart = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        const el = document.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null;
        const btn = el?.closest('.tbtn') as HTMLElement | null;
        if (btn) {
          const k = btn.dataset.k as string; this.touchIds.set(t.identifier, k); btn.classList.add('down');
          if (k === 'a') this.btn.a = true; else if (k === 'sprint') this.btn.sprint = true;
          else if (k === 'b') this.edge.b = true; else if (k === 'c') this.edge.c = true; else if (k === 'sw') this.edge.sw = true;
          e.preventDefault();
        } else if (el?.closest('.joy-zone') && this.joy.id < 0) {
          const r = stick.parentElement!.getBoundingClientRect();
          this.joy = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: 0, y: 0, active: true };
          stick.style.left = `${t.clientX - r.left}px`; stick.style.top = `${t.clientY - r.top}px`; stick.classList.add('on');
          e.preventDefault();
        }
      }
    };
    const onMove = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.joy.id) {
          const dx = t.clientX - this.joy.ox, dy = t.clientY - this.joy.oy; const R = 52;
          const l = Math.hypot(dx, dy) || 1; const m = Math.min(1, l / R);
          this.joy.x = (dx / l) * m; this.joy.y = (dy / l) * m;
          knob.style.transform = `translate(${this.joy.x * R}px, ${this.joy.y * R}px)`;
          e.preventDefault();
        }
      }
    };
    const onEnd = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.joy.id) { this.joy = { id: -1, ox: 0, oy: 0, x: 0, y: 0, active: false }; knob.style.transform = ''; stick.classList.remove('on'); }
        const k = this.touchIds.get(t.identifier);
        if (k) {
          this.touchIds.delete(t.identifier);
          const b = root.querySelector(`.tbtn[data-k="${k}"]`); b?.classList.remove('down');
          if (k === 'a') this.btn.a = false; else if (k === 'sprint') this.btn.sprint = false;
        }
      }
    };
    root.addEventListener('touchstart', onStart, { passive: false });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd); root.addEventListener('touchcancel', onEnd);
    this.cleanup.push(() => root.remove());
  }

  setLabels(l: { a?: string; b?: string; c?: string }) {
    for (const k of ['a', 'b', 'c'] as const) { const v = l[k]; if (v && this.labelEls[k] && this.labelEls[k].textContent !== v) this.labelEls[k].textContent = v; }
  }
  setTouchVisible(v: boolean) { const r = this.host.querySelector('.touch-layer') as HTMLElement | null; if (r) r.style.display = v ? '' : 'none'; }

  poll(): InputFrame {
    const k = this.keys;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let my = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    if (this.joy.active) { mx += this.joy.x; my += this.joy.y; }
    const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
    if (l < 0.12) { mx = 0; my = 0; }
    const f: InputFrame = {
      mx, my, sprint: k.has('ShiftLeft') || k.has('ShiftRight') || this.btn.sprint || (this.joy.active && Math.hypot(this.joy.x, this.joy.y) > 0.92),
      a: k.has('KeyJ') || k.has('Space') || this.btn.a, bPressed: this.edge.b, cPressed: this.edge.c, switchPressed: this.edge.sw, pausePressed: this.edge.pause, timeoutPressed: this.edge.to,
    };
    this.edge = { b: false, c: false, sw: false, pause: false, to: false };
    return f;
  }
  dispose() { this.cleanup.forEach((f) => f()); }
}
