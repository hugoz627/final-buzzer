import { h, clear } from '../dom';
import type { App } from '../app';
import { createLeague, teamName } from '../../core/league';
import { Rng } from '../../core/rng';
import { CONTEST_SPOTS, PRACTICE_SPOTS, contestShot, meterWindow, newContest, takeShot, type Contest, type MiniSpot } from '../../core/minigames';
import type { Player } from '../../core/types';
import { ovr } from '../../core/player';
import { COURT_W } from '../../core/constants';

export function renderMini(app: App) {
  const s = createLeague({ seed: 123, userTeam: 0 });
  const all = Object.values(s.players).filter((p) => p.tid >= 0).sort((a, b) => b.r.thr - a.r.thr);
  let who: Player = all[10]; let mode: 'practice' | 'contest' = 'contest'; let assist = app.prefs.shotAssist;
  const root = h('div', { class: 'screen' });
  app.root.appendChild(root);
  const draw = () => {
    clear(root);
    root.appendChild(h('div', { style: { maxWidth: '760px', margin: '0 auto', padding: '14px' } },
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => app.go('title') }, '← 返回'), h('h2', { style: { margin: 0 } }, '小游戏')),
      h('div', { class: 'card', style: { marginTop: '10px' } },
        h('div', { class: 'row' }, ...([['contest', '三分大赛（5 点位 × 5 球，最后一球是钱球）'], ['practice', '投篮练习（自由选点）']] as const).map(([k, t]) => h('button', { class: `chip ${mode === k ? 'on' : ''}`, onclick: () => { mode = k; draw(); } }, t))),
        h('div', { class: 'row', style: { marginTop: '8px' } }, h('label', null, '射手 ', h('select', { onchange: (e: Event) => { who = s.players[(e.target as HTMLSelectElement).value]; draw(); } }, ...all.slice(0, 40).map((p) => h('option', { value: p.id, ...(p.id === who.id ? { selected: true } : {}) }, `${p.name}（${teamName(s.teams[p.tid])} · 三分 ${p.r.thr} · 中投 ${p.r.mid} · 综合 ${ovr(p)}）`)))),
          h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(assist ? { checked: true } : {}), onchange: (e: Event) => { assist = (e.target as HTMLInputElement).checked; } }), '时机辅助')),
        h('p', { class: 'muted' }, '按住 J / 空格（或点住「投篮」）蓄力，在绿区松手。射手能力决定基础命中率，时机最多 +6 个百分点、最差 −15 个百分点。'),
        h('button', { class: 'btn primary big', onclick: () => start() }, '开始'))));
  };
  const start = () => { clear(root); play(root, app, who, mode, assist, draw); };
  draw();
}

function play(root: HTMLElement, app: App, who: Player, mode: 'practice' | 'contest', assist: boolean, back: () => void) {
  const rng = new Rng((Date.now() ^ 0x77) >>> 0);
  const canvas = h('canvas', { class: 'play-canvas', style: { background: '#0c0f19' } }) as HTMLCanvasElement;
  const wrap = h('div', { class: 'play-root' }, canvas);
  root.appendChild(wrap);
  const ctx = canvas.getContext('2d')!;
  const contest: Contest = newContest();
  let spotIdx = 0; let holding = false; let meter = 0; let flying: { t: number; made: boolean; from: MiniSpot; text: string } | null = null; let toast = '';
  let made = 0, att = 0; let raf = 0; let last = performance.now(); let dead = false; let ended = false;
  const dur = 0.62 - 0.0009 * Math.max(who.r.thr, who.r.mid);
  const W = meterWindow(who.r, assist);
  const spots: MiniSpot[] = mode === 'contest' ? CONTEST_SPOTS : PRACTICE_SPOTS;
  const resize = () => { const r = wrap.getBoundingClientRect(); const d = Math.min(2, devicePixelRatio || 1); canvas.width = r.width * d; canvas.height = r.height * d; };
  new ResizeObserver(resize).observe(wrap); resize();
  const down = () => { if (!flying && !ended) { holding = true; meter = 0; app.audio.unlock(); } };
  const up = () => { if (!holding) return; holding = false; shoot(); };
  const kd = (e: KeyboardEvent) => { if (e.code === 'Space' || e.code === 'KeyJ') { e.preventDefault(); if (!e.repeat) down(); } if (mode === 'practice' && /Digit[1-9]/.test(e.code)) { spotIdx = Math.min(spots.length - 1, Number(e.code.slice(5)) - 1); } if (e.code === 'Escape') exit(); };
  const ku = (e: KeyboardEvent) => { if (e.code === 'Space' || e.code === 'KeyJ') up(); };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  const shootBtn = h('div', { class: 'tbtn tb-a', style: { display: app.touch ? '' : 'none', pointerEvents: 'auto' } }, h('span', null, '投篮'));
  shootBtn.addEventListener('touchstart', (e) => { e.preventDefault(); down(); }, { passive: false }); shootBtn.addEventListener('touchend', (e) => { e.preventDefault(); up(); });
  shootBtn.addEventListener('mousedown', down); window.addEventListener('mouseup', up);
  wrap.appendChild(shootBtn);
  wrap.appendChild(h('button', { class: 'icon-btn', style: { position: 'absolute', top: '8px', right: '8px', zIndex: 5 }, onclick: () => exit() }, '✕'));
  if (mode === 'practice') {
    const bar = h('div', { style: { position: 'absolute', left: '8px', top: '8px', display: 'flex', gap: '4px', flexWrap: 'wrap', zIndex: 5, maxWidth: '70%' } }, ...spots.map((sp, i) => h('button', { class: 'chip', onclick: () => { spotIdx = i; } }, `${i + 1} ${sp.name}`)));
    wrap.appendChild(bar);
  }
  function shoot() {
    const sp = spots[mode === 'contest' ? contest.rack : spotIdx];
    let res;
    if (mode === 'contest') res = contestShot(contest, who.r, meter, rng, assist); else { res = takeShot(who.r, sp, meter, rng, assist); }
    att++; if (res.made) made++;
    const q = res.timing >= 1 ? '完美出手' : res.timing > 0 ? '时机不错' : res.timing > -0.4 ? '略早/略晚' : '时机很差';
    flying = { t: 0, made: res.made, from: sp, text: `${q} · 命中率 ${(res.prob * 100).toFixed(0)}%${res.made ? ' · 命中' : ' · 不中'}${res.money ? '（钱球 +2）' : ''}` };
    app.audio.play('pass');
  }
  function exit() { dead = true; cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('mouseup', up); back(); }
  const frame = (now: number) => {
    if (dead) return; raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (holding) { meter += dt / dur; if (meter > 1.12) { holding = false; shoot(); } }
    if (flying) { flying.t += dt; if (flying.t > 0.85 && !(flying as { done?: boolean }).done) { (flying as { done?: boolean }).done = true; toast = flying.text; app.audio.play(flying.made ? 'swish' : 'rim'); if (flying.made) app.audio.play('cheer', 0.4); } if (flying.t > 1.5) { flying = null; if (mode === 'contest' && contest.done) { ended = true; } } }
    const w = canvas.width, hh = canvas.height; const c = ctx; c.clearRect(0, 0, w, hh);
    const sc = Math.min(w / 17, hh / 17); const ox = w * 0.5, oy = hh * 0.1;
    // 半场（俯视）：篮筐在顶部
    const P = (x: number, y: number): [number, number] => [ox + y * sc, oy + (x - 0) * sc * 1.0];
    c.fillStyle = '#b97d43'; c.fillRect(ox - 7.5 * sc, oy - 0.2 * sc, COURT_W * sc, 14.5 * sc);
    c.fillStyle = 'rgba(160,70,40,.55)'; c.fillRect(ox - 2.45 * sc, oy - 0.2 * sc, 4.9 * sc, 6 * sc);
    c.strokeStyle = '#f7f4ea'; c.lineWidth = 2; c.strokeRect(ox - 7.5 * sc, oy - 0.2 * sc, COURT_W * sc, 14.5 * sc);
    c.strokeRect(ox - 2.45 * sc, oy - 0.2 * sc, 4.9 * sc, 5.8 * sc);
    c.beginPath(); c.arc(...P(1.575, 0), 7.24 * sc, Math.asin(6.7 / 7.24) * 0 + 0.37, Math.PI - 0.37); c.stroke();
    c.beginPath(); c.moveTo(...P(0, -6.7)); c.lineTo(...P(2.7, -6.7)); c.moveTo(...P(0, 6.7)); c.lineTo(...P(2.7, 6.7)); c.stroke();
    c.beginPath(); c.arc(...P(5.8, 0), 1.8 * sc, 0, Math.PI * 2); c.stroke();
    const [hx, hy] = P(1.575, 0); c.strokeStyle = '#f26a2e'; c.lineWidth = 3; c.beginPath(); c.arc(hx, hy, 0.23 * sc, 0, 7); c.stroke();
    const cur = spots[mode === 'contest' ? Math.min(contest.rack, spots.length - 1) : spotIdx];
    for (const sp of spots) { const [x, y] = P(sp.x, sp.y); c.fillStyle = sp === cur ? '#ffd55a' : 'rgba(255,255,255,.25)'; c.beginPath(); c.arc(x, y, 0.3 * sc, 0, 7); c.fill(); }
    const [px, py] = P(cur.x, cur.y);
    c.fillStyle = '#4fc3ff'; c.beginPath(); c.arc(px, py, 0.55 * sc, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = `bold ${sc * 0.5}px system-ui`; c.textAlign = 'center'; c.fillText(String(who.num), px, py + sc * 0.17);
    if (flying) { const k = Math.min(1, flying.t / 0.85); const [bx, by] = [px + (hx - px) * k, py + (hy - py) * k - Math.sin(Math.PI * k) * sc * 3]; c.fillStyle = '#ff9a4d'; c.beginPath(); c.arc(bx, by, 0.3 * sc, 0, 7); c.fill(); }
    // 蓄力条
    const mw = Math.min(w * 0.5, 360), mx = w / 2 - mw / 2, my = hh - 54;
    c.fillStyle = 'rgba(8,10,18,.8)'; c.fillRect(mx - 4, my - 4, mw + 8, 26); c.fillStyle = '#2a3347'; c.fillRect(mx, my, mw, 18);
    c.fillStyle = '#42d37c'; c.fillRect(mx + mw * (0.9 - W), my, mw * 2 * W, 18); c.fillStyle = '#c8ffd9'; c.fillRect(mx + mw * (0.9 - W * 0.4), my, mw * W * 0.8, 18);
    c.fillStyle = '#fff'; c.fillRect(mx + mw * Math.min(1.1, meter) - 2, my - 5, 4, 28);
    // 文字
    c.fillStyle = '#e8eefc'; c.textAlign = 'left'; c.font = `bold ${Math.max(14, sc * 0.6)}px system-ui`;
    const info = mode === 'contest' ? `三分大赛 · ${who.name} · 得分 ${contest.score}/30 · 点位 ${Math.min(contest.rack + 1, 5)}/5 球 ${contest.ball + 1}/5` : `投篮练习 · ${who.name} · ${made}/${att}${att ? ` (${((made / att) * 100).toFixed(0)}%)` : ''} · 数字键 1-9 换点`;
    c.fillText(info, 12, hh - 70 - 8 + 40 - 40 + 4); c.fillStyle = '#ffd55a'; c.fillText(toast, 12, hh - 100);
    if (ended) { c.fillStyle = 'rgba(5,8,16,.82)'; c.fillRect(0, 0, w, hh); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `800 ${sc * 1.5}px system-ui`; c.fillText(`总分 ${contest.score} / 30`, w / 2, hh / 2); c.font = `${sc * 0.6}px system-ui`; c.fillText(`${contest.shots.filter((x) => x.made).length}/${contest.shots.length} 命中 · 点击退出`, w / 2, hh / 2 + sc); canvas.onclick = () => exit(); }
  };
  raf = requestAnimationFrame(frame);
  (window as unknown as { __mini?: unknown }).__mini = { contest: () => contest, state: () => ({ made, att, ended }) };
}
