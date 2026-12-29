import { h, clear } from '../dom';
import type { App } from '../app';
import { createLeague, teamName } from '../../core/league';
import { Rng } from '../../core/rng';
import { CONTEST_SPOTS, PRACTICE_SPOTS, contestShot, meterWindow, newContest, takeShot, type Contest, type MiniSpot } from '../../core/minigames';
import type { Player } from '../../core/types';
import { ovr } from '../../core/player';
import { ShotStage } from '../render3d/shotstage';
import { loadAthleteAsset } from '../render3d/athlete';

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
  const canvas = h('canvas', { class: 'play-canvas' }) as HTMLCanvasElement;
  const hud = h('canvas', { class: 'play-canvas hud-canvas', style: { position: 'absolute', inset: '0', pointerEvents: 'none' } }) as HTMLCanvasElement;
  const wrap = h('div', { class: 'play-root' }, canvas, hud);
  root.appendChild(wrap);
  const loading = h('div', { class: 'center', style: { position: 'absolute', inset: '0', zIndex: 4 } }, h('p', { class: 'muted' }, '正在载入球场与球员…'));
  wrap.appendChild(loading);
  const contest: Contest = newContest();
  let spotIdx = 0; let holding = false; let meter = 0; let toast = ''; let busy = false;
  let made = 0, att = 0; let raf = 0; let last = performance.now(); let dead = false; let ended = false;
  const dur = 0.62 - 0.0009 * Math.max(who.r.thr, who.r.mid);
  const W = meterWindow(who.r, assist);
  const spots: MiniSpot[] = mode === 'contest' ? CONTEST_SPOTS : PRACTICE_SPOTS;
  let stage: ShotStage | null = null; const hc = hud.getContext('2d')!;
  const curSpot = () => spots[mode === 'contest' ? Math.min(contest.rack, spots.length - 1) : spotIdx];
  const resize = () => { const r = wrap.getBoundingClientRect(); const d = Math.min(2, devicePixelRatio || 1); hud.width = Math.round(r.width * d); hud.height = Math.round(r.height * d); stage?.resize(Math.max(320, r.width), Math.max(200, r.height)); };
  const ro = new ResizeObserver(resize); ro.observe(wrap);
  const down = () => { if (!busy && !ended && stage) { holding = true; meter = 0; app.audio.unlock(); } };
  const up = () => { if (!holding) return; holding = false; shoot(); };
  const kd = (e: KeyboardEvent) => { if (e.code === 'Space' || e.code === 'KeyJ') { e.preventDefault(); if (!e.repeat) down(); } if (mode === 'practice' && /Digit[1-9]/.test(e.code) && !busy) { spotIdx = Math.min(spots.length - 1, Number(e.code.slice(5)) - 1); stage?.setSpot(curSpot()); } if (e.code === 'Escape') exit(); };
  const ku = (e: KeyboardEvent) => { if (e.code === 'Space' || e.code === 'KeyJ') up(); };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  const shootBtn = h('div', { class: 'tbtn tb-a', style: { display: app.touch ? '' : 'none', pointerEvents: 'auto' } }, h('span', null, '投篮'));
  shootBtn.addEventListener('touchstart', (e) => { e.preventDefault(); down(); }, { passive: false }); shootBtn.addEventListener('touchend', (e) => { e.preventDefault(); up(); });
  shootBtn.addEventListener('mousedown', down); window.addEventListener('mouseup', up);
  wrap.appendChild(shootBtn);
  wrap.appendChild(h('button', { class: 'icon-btn', style: { position: 'absolute', top: '8px', right: '8px', zIndex: 5 }, onclick: () => exit() }, '✕'));
  if (mode === 'practice') {
    wrap.appendChild(h('div', { style: { position: 'absolute', left: '8px', top: '8px', display: 'flex', gap: '4px', flexWrap: 'wrap', zIndex: 5, maxWidth: '70%' } },
      ...spots.map((sp, i) => h('button', { class: 'chip', onclick: () => { if (!busy) { spotIdx = i; stage?.setSpot(curSpot()); } } }, `${i + 1} ${sp.name}`))));
  }
  function shoot() {
    if (!stage || busy) return;
    const sp = curSpot();
    const res = mode === 'contest' ? contestShot(contest, who.r, meter, rng, assist) : takeShot(who.r, sp, meter, rng, assist);
    att++; if (res.made) made++;
    const q = res.timing >= 1 ? '完美出手' : res.timing > 0 ? '时机不错' : res.timing > -0.4 ? '略早/略晚' : '时机很差';
    const text = `${q} · 命中率 ${(res.prob * 100).toFixed(0)}%${res.made ? ' · 命中' : ' · 不中'}${res.money ? '（钱球 +2）' : ''}`;
    busy = true; stage.release(res.made, sp); app.audio.play('pass');
    stage.onLanded = () => {
      toast = text; app.audio.play(res.made ? 'swish' : 'rim'); if (res.made) app.audio.play('cheer', 0.4);
      setTimeout(() => { if (dead) return; busy = false; if (mode === 'contest' && contest.done) ended = true; else stage?.setSpot(curSpot()); }, 450);
    };
  }
  function exit() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('mouseup', up); stage?.dispose(); back(); }

  const drawHud = () => {
    const c = hc; const d = hud.width / Math.max(1, wrap.getBoundingClientRect().width); c.setTransform(d, 0, 0, d, 0, 0);
    const w = hud.width / d, hh = hud.height / d; c.clearRect(0, 0, w, hh);
    const mw = Math.min(w * 0.5, 360), mx = w / 2 - mw / 2, my = hh - 54;
    c.fillStyle = 'rgba(8,10,18,.8)'; c.fillRect(mx - 4, my - 4, mw + 8, 26); c.fillStyle = '#2a3347'; c.fillRect(mx, my, mw, 18);
    c.fillStyle = '#42d37c'; c.fillRect(mx + mw * (0.9 - W), my, mw * 2 * W, 18); c.fillStyle = '#c8ffd9'; c.fillRect(mx + mw * (0.9 - W * 0.4), my, mw * W * 0.8, 18);
    c.fillStyle = '#fff'; c.fillRect(mx + mw * Math.min(1.1, meter) - 2, my - 5, 4, 28);
    const sc = Math.min(w, hh) / 17;
    c.fillStyle = 'rgba(8,10,18,.72)'; c.fillRect(0, hh - 100, w, 34);
    c.fillStyle = '#e8eefc'; c.textAlign = 'left'; c.font = `bold ${Math.max(14, sc * 0.6)}px system-ui`;
    const info = mode === 'contest' ? `三分大赛 · ${who.name} · 得分 ${contest.score}/30 · 点位 ${Math.min(contest.rack + 1, 5)}/5 球 ${contest.ball + 1}/5` : `投篮练习 · ${who.name} · ${made}/${att}${att ? ` (${((made / att) * 100).toFixed(0)}%)` : ''} · 数字键 1-9 换点`;
    c.fillText(info, 12, hh - 78); c.fillStyle = '#ffd55a'; c.fillText(toast, 12, hh - 108);
    if (ended) { c.fillStyle = 'rgba(5,8,16,.82)'; c.fillRect(0, 0, w, hh); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `800 ${sc * 1.5}px system-ui`; c.fillText(`总分 ${contest.score} / 30`, w / 2, hh / 2); c.font = `${sc * 0.6}px system-ui`; c.fillText(`${contest.shots.filter((x) => x.made).length}/${contest.shots.length} 命中 · 点击退出`, w / 2, hh / 2 + sc); hud.style.pointerEvents = 'auto'; hud.onclick = () => exit(); }
  };
  const frame = (now: number) => {
    if (dead) return; raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (holding) { meter += dt / dur; if (meter > 1.12) { holding = false; shoot(); } }
    if (stage) { stage.charging(holding ? meter : null); stage.update(dt); }
    drawHud();
  };
  loadAthleteAsset().then((asset) => {
    if (dead) return;
    try { stage = new ShotStage(canvas, app.prefs.quality, asset, who); }
    catch (e) { loading.replaceChildren(h('h3', null, '无法启动 3D 画面'), h('p', { class: 'muted', style: { maxWidth: '480px' } }, `你的浏览器或设备不支持 WebGL（${(e as Error).message}）。请更换最新版浏览器或开启硬件加速。`), h('button', { class: 'btn', onclick: () => exit() }, '返回')); return; }
    loading.remove(); resize(); stage.setSpot(curSpot()); raf = requestAnimationFrame(frame);
  }).catch((e) => { loading.replaceChildren(h('p', { class: 'bad' }, `载入失败：${(e as Error).message}`), h('button', { class: 'btn', onclick: () => exit() }, '返回')); });
  (window as unknown as { __mini?: unknown }).__mini = { contest: () => contest, state: () => ({ made, att, ended }), stage: () => stage, shoot: (m: number) => { meter = m; shoot(); }, busy: () => busy, advance: (dt: number) => stage?.update(dt, false) };
}
