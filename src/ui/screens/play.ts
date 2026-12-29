import { h, clear } from '../dom';
import { Court3D, type Quality } from '../render3d/court3d';
import { loadAthleteAsset, type AthleteAsset } from '../render3d/athlete';
import { Hud, type Popup } from '../render3d/hud';
import { WebInput } from '../../platform/web/input';
import type { AudioSink } from '../../platform/types';
import { callTimeout, pauseGame, requestSub, resumePlay, setHumanIntent, stepLive, switchPlayer, type LiveGame } from '../../core/live/engine';
import { controlled, intentFromControl, labelsFor } from '../../core/live/control';
import { bestPassTarget, chooseInboundTarget } from '../../core/live/ai';
import type { LP, LiveEvent } from '../../core/live/model';
import { commentary } from '../commentary';
import { ovrOf } from '../../core/ability';
import { crestEl } from '../teamcrest';

export interface PlayOpts {
  g: LiveGame; mode: 'play' | 'coach' | 'watch'; ctlSide: 0 | 1 | null; audio: AudioSink; touch: boolean;
  userSide: 0 | 1; career?: boolean; quality?: Quality; title?: string; onExit: (finished: boolean) => void;
  onTip?: () => void;
  /** 是否还没看过「亲自上场」教学（只在第一次开打时显示一遍） */
  tutorial?: boolean; onTutorialSeen?: () => void;
}

const fmtTime = (t: number) => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;

/** 先异步载入球员模型，再启动比赛画面。 */
export function mountPlay(root: HTMLElement, o: PlayOpts): () => void {
  clear(root);
  root.appendChild(h('div', { class: 'screen' }, h('div', { class: 'center' }, h('p', { class: 'muted' }, '正在载入球场与球员…'))));
  let inner: (() => void) | null = null; let gone = false;
  loadAthleteAsset().then((asset) => { if (!gone) inner = mountPlayReady(root, o, asset); }).catch((e) => {
    if (gone) return; clear(root);
    root.appendChild(h('div', { class: 'screen' }, h('div', { class: 'center' }, h('h2', null, '无法载入球员模型'), h('p', { class: 'muted' }, String((e as Error).message)), h('button', { class: 'btn primary', onclick: () => o.onExit(false) }, '返回'))));
  });
  return () => { gone = true; inner?.(); };
}

function mountPlayReady(root: HTMLElement, o: PlayOpts, asset: AthleteAsset): () => void {
  const g = o.g;
  clear(root);
  const wrap = h('div', { class: 'play-root' });
  const canvas = h('canvas', { class: 'play-canvas' }) as HTMLCanvasElement;
  wrap.appendChild(canvas);
  const overlay = h('div', { class: 'play-overlay' });
  wrap.appendChild(overlay);
  root.appendChild(wrap);
  const hudCv = h('canvas', { class: 'play-canvas hud-canvas', style: { position: 'absolute', inset: '0', pointerEvents: 'none' } }) as HTMLCanvasElement;
  wrap.appendChild(hudCv);
  let rend: Court3D;
  try { rend = new Court3D(canvas, o.quality ?? 'medium', asset); }
  catch (e) {
    clear(root);
    root.appendChild(h('div', { class: 'screen' }, h('div', { class: 'center' }, h('h2', null, '无法启动 3D 比赛画面'), h('p', { class: 'muted', style: { maxWidth: '480px', textAlign: 'center' } }, `你的浏览器或设备不支持 WebGL（${(e as Error).message}）。请更换最新版 Chrome / Safari / Edge，或在浏览器设置里开启「硬件加速」。经营与快速模拟仍然可用。`), h('button', { class: 'btn primary', onclick: () => o.onExit(false) }, '返回'))));
    return () => {};
  }
  const hud = new Hud(hudCv, hudCv.getContext('2d')!);
  const input = new WebInput(wrap, { touch: o.touch && o.mode === 'play' });
  let dead = false;
  let state: 'intro' | 'run' | 'menu' | 'break' | 'timeout' | 'ended' | 'panel' = 'intro';
  let speed = 1; let ffQuarter = -1;
  let banner: { text: string; sub?: string; t: number } | null = null;
  const popups: Popup[] = [];
  const netAnim: [number, number] = [0, 0];
  let evSeed = 1; let passHint: string | null = null; let inboundHint: string | null = null;
  let last = performance.now(); let raf = 0;
  let lastBounce = 0;

  const resize = () => {
    const r = wrap.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1);
    rend.resize(Math.max(320, r.width), Math.max(200, r.height)); hud.resize(Math.max(320, r.width), Math.max(200, r.height), dpr);
  };
  const tip = h('div', { class: 'portrait-tip' }, h('span', null, '📱 请把手机横过来，获得更大的球场和更顺手的按键'));
  wrap.appendChild(tip);
  const resizeTip = () => { const r = wrap.getBoundingClientRect(); tip.style.display = r.height > r.width ? '' : 'none'; };
  const ro = new ResizeObserver(() => { resize(); resizeTip(); }); ro.observe(wrap); resize(); resizeTip();

  const ctlIds = () => { const s = new Set<string>(); for (const side of [0, 1] as const) { const p = controlled(g, side); if (p) s.add(p.id); } return s; };
  const nm = (p: LP) => p.name;

  // ---------- 覆盖层 ----------
  const setOverlay = (...kids: Node[]) => { clear(overlay); kids.forEach((k) => overlay.appendChild(k)); overlay.classList.toggle('active', kids.length > 0); };
  const btn = (label: string, fn: () => void, cls = '') => h('button', { class: `btn ${cls}`, onclick: () => { o.audio.unlock(); o.audio.play('click'); fn(); } }, label);

  function topBar() {
    const els: Node[] = [];
    els.push(h('button', { class: 'icon-btn pause-btn', 'aria-label': '暂停', onclick: () => openMenu() }, '⏸'));
    if (o.mode !== 'play') {
      const sp = h('div', { class: 'speed-group' },
        ...[1, 2, 4].map((s) => h('button', { class: `chip ${speed === s ? 'on' : ''}`, onclick: () => { speed = s; refreshTop(); } }, `${s}×`)),
        h('button', { class: 'chip', onclick: () => { ffQuarter = g.q; } }, '快进本节'),
      );
      els.push(sp);
    }
    return els;
  }
  const topEl = h('div', { class: 'play-top' });
  wrap.appendChild(topEl);
  function refreshTop() { clear(topEl); topBar().forEach((e) => topEl.appendChild(e)); }
  refreshTop();

  function introView() {
    if (o.mode === 'play' && o.tutorial) { tutorialView(0); return; }
    const a = g.sides[0].team, b = g.sides[1].team;
    const hint = o.mode === 'play'
      ? (o.touch ? '左侧摇杆移动；右侧按键：投篮（按住蓄力，在绿区松开）· 传球 · 变向 · 冲刺' : 'WASD / 方向键移动 · Shift 冲刺 · J 或空格 投篮（按住蓄力，绿区松开）· K 传球/抢断 · L 变向 · Q 切换球员 · T 暂停 · Esc 菜单')
      : '你是场边教练：暂停可换人、叫暂停、改战术；右上角可加速或快进本节。';
    setOverlay(h('div', { class: 'card intro' },
      h('div', { class: 'intro-teams' },
        h('div', { class: 'tm', style: { borderColor: a.colors[0] } }, h('b', null, a.name), h('span', null, a.abbr)),
        h('div', { class: 'vs' }, 'VS'),
        h('div', { class: 'tm', style: { borderColor: b.colors[0] } }, h('b', null, b.name), h('span', null, b.abbr))),
      h('p', { class: 'muted' }, o.title ?? ''),
      h('p', { class: 'hint' }, hint),
      btn('开始比赛', () => { o.audio.unlock(); o.audio.play('whistle'); startRun(); }, 'primary big')));
  }
  // 第一次「亲自上场」前的简短教学：移动→投篮→传球/抢断/切换，3 步，可跳过
  const TUTORIAL_STEPS: { title: string; body: string }[] = [
    { title: '移动', body: o.touch ? '左侧摇杆推动方向，松开摇杆就停下来。' : '用 WASD 或方向键移动；按住 Shift 冲刺（消耗体力）。' },
    { title: '投篮', body: o.touch ? '按住右下角「投篮」键蓄力，进度条到绿区时松手最准。' : '按住 J 或空格蓄力，进度条到绿区时松手最准；蓄力太久或太短都会偏。' },
    { title: '传球 / 抢断 / 切换球员', body: o.touch ? '其余按键依次是传球、抢断（没球时）、变向、切换球员。' : 'K 传球给队友（没球时变抢断）· L 变向晃防守 · Q 切换到离球最近的队友。' },
  ];
  function tutorialView(step: number) {
    const s = TUTORIAL_STEPS[step]; const last = step === TUTORIAL_STEPS.length - 1;
    const skip = () => { o.onTutorialSeen?.(); o.tutorial = false; introView(); };
    setOverlay(h('div', { class: 'card intro' },
      h('h3', null, `上场教学 ${step + 1}/${TUTORIAL_STEPS.length}`),
      h('h4', null, s.title), h('p', { class: 'hint' }, s.body),
      h('div', { class: 'row' },
        btn('跳过教学', skip),
        btn(last ? '开始比赛' : '下一步', () => {
          if (last) { o.onTutorialSeen?.(); o.audio.unlock(); o.audio.play('whistle'); startRun(); } else tutorialView(step + 1);
        }, 'primary big'))));
  }
  function startRun() { setOverlay(); state = 'run'; resumePlay(g); }

  function openMenu() {
    if (state === 'ended' || state === 'intro') return;
    if (state === 'run') pauseGame(g);
    state = 'menu';
    const side = o.ctlSide ?? o.userSide;
    const tgl = (label: string, get: () => boolean, set: (v: boolean) => void) => h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(get() ? { checked: true } : {}), onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), label);
    setOverlay(h('div', { class: 'card menu' },
      h('h3', null, '暂停'),
      btn('继续', () => closeMenu(), 'primary'),
      o.career ? null : btn('换人 / 战术', () => openCoach(side, 'menu')),
      o.career ? null : btn(`叫暂停（剩 ${g.sides[side].timeouts}）`, () => { closeMenu(true); callTimeout(g, side); if (g.phase === 'timeout') openTimeout(side); }),
      o.mode === 'play' ? h('div', { class: 'tgls' },
        tgl('投篮时机辅助（放宽绿区）', () => g.rules.shotAssist, (v) => { g.rules.shotAssist = v; }),
        tgl('自动防守', () => g.rules.autoDefense, (v) => { g.rules.autoDefense = v; }),
        tgl('降速（慢动作比赛）', () => g.rules.slowdown, (v) => { g.rules.slowdown = v; }),
        o.career ? null : tgl('自动换人', () => g.sides[side].autoSubs, (v) => { g.sides[side].autoSubs = v; })) : tgl('自动换人', () => g.sides[side].autoSubs, (v) => { g.sides[side].autoSubs = v; }),
      tgl('静音', () => false, (v) => o.audio.setMuted(v)),
      btn('放弃比赛并退出', () => { if (confirm('比赛结果将不会记录，确定退出吗？')) o.onExit(false); }, 'danger')));
  }
  function closeMenu(keepPaused = false) { setOverlay(); state = 'run'; if (!keepPaused) { if (g.phase === 'paused') resumePlay(g); } }

  function openTimeout(side: 0 | 1) {
    state = 'timeout';
    const tm = g.sides[side].team;
    setOverlay(h('div', { class: 'card broadcast' },
      h('div', { class: 'bc-banner', style: { background: `linear-gradient(90deg, ${tm.colors[0]}, ${tm.colors[0]}00)` } },
        crestEl(tm.abbr, tm.colors, 44, tm.name), h('b', null, 'TIMEOUT'), h('span', null, `${tm.name} 请求暂停`)),
      h('p', { class: 'muted' }, '可以换人和调整战术。'),
      btn('换人 / 战术', () => openCoach(side, 'timeout')), btn('继续比赛', () => { setOverlay(); state = 'run'; resumePlay(g); }, 'primary')));
  }

  function openCoach(side: 0 | 1, back: 'menu' | 'timeout' | 'break') {
    state = 'panel';
    const sd = g.sides[side];
    let selOut: string | null = null;
    const body = h('div', { class: 'coach' });
    const render = () => {
      clear(body);
      const row = (p: LP, bench: boolean) => h('div', { class: `prow ${selOut === p.id ? 'sel' : ''} ${p.out ? 'out' : ''}`, onclick: () => {
        if (p.out) return;
        if (!bench) { selOut = selOut === p.id ? null : p.id; render(); }
        else if (selOut) { requestSub(g, side, selOut, p.id); selOut = null; render(); }
      } },
      h('span', { class: 'pos' }, p.pos), h('span', { class: 'pname' }, `${p.num} ${nm(p)}`), h('span', { class: 'ovr' }, String(ovrOf(p.r, p.h))),
      h('span', { class: 'ebar' }, h('i', { style: { width: `${Math.round(p.energy)}%`, background: p.energy > 55 ? '#42d37c' : p.energy > 30 ? '#ffd55a' : '#ff6b57' } })),
      h('span', { class: 'st' }, `${p.st.pts}分 ${p.st.pf}犯`));
      body.appendChild(h('div', { class: 'col' }, h('h4', null, '场上（点选再点板凳球员）'), ...sd.court.map((p) => row(p, false))));
      body.appendChild(h('div', { class: 'col' }, h('h4', null, '板凳'), ...sd.all.filter((p) => !p.onCourt).map((p) => row(p, true))));
      const tac = sd.team.tactics;
      const slider = (label: string, key: 'pace' | 'threeRate' | 'usageBias') => h('label', { class: 'sl' }, h('span', null, label), h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(tac[key]), oninput: (e: Event) => { tac[key] = Number((e.target as HTMLInputElement).value); } }));
      const seg = <K extends 'offense' | 'defense'>(label: string, key: K, opts: [string, string][]) => h('div', { class: 'seg' }, h('span', null, label), ...opts.map(([v, t]) => h('button', { class: `chip ${tac[key] === v ? 'on' : ''}`, onclick: () => { (tac as unknown as Record<string, string>)[key] = v; render(); } }, t)));
      body.appendChild(h('div', { class: 'col' }, h('h4', null, '战术'), slider('节奏', 'pace'), slider('三分倾向', 'threeRate'), slider('球权倾斜核心', 'usageBias'),
        seg('进攻', 'offense', [['balanced', '均衡'], ['perimeter', '外线'], ['inside', '内线'], ['pnr', '挡拆']]), seg('防守', 'defense', [['man', '盯人'], ['zone', '联防'], ['press', '紧逼']])));
    };
    render();
    setOverlay(h('div', { class: 'card wide' }, h('h3', null, `${sd.team.name} · 换人与战术`), body,
      btn('返回', () => { if (back === 'menu') { state = 'menu'; openMenu(); } else if (back === 'timeout') openTimeout(side); else openBreak(); }, 'primary')));
  }

  function openBreak() {
    state = 'break';
    const side = o.ctlSide ?? o.userSide;
    const qLabel = g.q > g.rules.quarters ? '加时赛' : `第 ${g.q - 1} 节结束`;
    const t0 = g.sides[0].team, t1 = g.sides[1].team;
    setOverlay(h('div', { class: 'card broadcast' }, h('h3', { class: 'bc-quarter' }, qLabel),
      h('div', { class: 'bigscore' },
        h('div', { class: 'bc-team' }, crestEl(t0.abbr, t0.colors, 48, t0.name), h('span', null, t0.abbr)),
        h('b', null, `${g.score[0]} : ${g.score[1]}`),
        h('div', { class: 'bc-team' }, crestEl(t1.abbr, t1.colors, 48, t1.name), h('span', null, t1.abbr))),
      o.career ? null : btn('换人 / 战术', () => openCoach(side, 'break')),
      btn('继续', () => { setOverlay(); state = 'run'; resumePlay(g); }, 'primary')));
  }

  function openEnd() {
    state = 'ended';
    const rows = (i: 0 | 1) => g.sides[i].all.filter((p) => p.st.min > 0.5).sort((a, b) => b.st.pts - a.st.pts).slice(0, 8).map((p) =>
      h('tr', null, h('td', null, nm(p)), h('td', null, p.st.min.toFixed(0)), h('td', null, p.st.pts), h('td', null, p.st.orb + p.st.drb), h('td', null, p.st.ast), h('td', null, `${p.st.fgm}/${p.st.fga}`), h('td', null, `${p.st.tpm}/${p.st.tpa}`)));
    const tbl = (i: 0 | 1) => h('div', { class: 'boxcol' }, h('h4', null, `${g.sides[i].team.name}  ${g.score[i]}`),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ...['球员', '分钟', '得分', '篮板', '助攻', '投篮', '三分'].map((t) => h('th', null, t)))), h('tbody', null, ...rows(i))));
    const winner = g.score[0] > g.score[1] ? 0 : 1;
    const user = o.ctlSide;
    const res = user == null ? `${g.sides[winner].team.name} 获胜` : user === winner ? '胜利！' : '惜败';
    setOverlay(h('div', { class: 'card wide' }, h('h3', null, `终场 · ${res}${g.ot > 0 ? `（${g.ot > 1 ? g.ot : ''}加时）` : ''}`),
      h('div', { class: 'qscore' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, ''), ...g.sides[0].qs.map((_, i) => h('th', null, i < g.rules.quarters ? `Q${i + 1}` : `OT${i - g.rules.quarters + 1}`)), h('th', null, '总分'))),
        h('tbody', null, ...([0, 1] as const).map((i) => h('tr', null, h('td', null, g.sides[i].team.abbr), ...g.sides[i].qs.map((v) => h('td', null, v)), h('td', null, h('b', null, g.score[i]))))))),
      h('div', { class: 'boxes' }, tbl(0), tbl(1)),
      btn('完成', () => o.onExit(true), 'primary big')));
  }

  // ---------- 事件处理 ----------
  function handleEvents() {
    if (!g.events.length) return;
    const evs = g.events.splice(0, g.events.length) as LiveEvent[];
    const humanSide = o.ctlSide;
    for (const e of evs) {
      evSeed += 7;
      const c = commentary(e, evSeed);
      if (c) banner = { text: c.text, sub: c.sub, t: 0 };
      switch (e.k) {
        case 'bounce': { const now = performance.now(); if (now - lastBounce > 180) { o.audio.play('bounce', 0.5); lastBounce = now; } break; }
        case 'swish': o.audio.play('swish'); break;
        case 'rim': o.audio.play('rim'); break;
        case 'whistle': o.audio.play('whistle'); break;
        case 'buzzer': o.audio.play('buzzer'); break;
        case 'pass': o.audio.play('pass'); break;
        case 'block': o.audio.play('block'); rend.burst(e.by.x, e.by.y, 2.6, '#ff8a6b', 14, 3.5); rend.shake(1.2); popups.push({ x: e.by.x, y: e.by.y, z: 2.4, text: '盖帽!', t: 0, color: '#ff8a6b', big: true }); break;
        case 'steal': o.audio.play('steal'); popups.push({ x: e.p.x, y: e.p.y, z: 2.3, text: '抢断', t: 0, color: '#7fd1ff' }); break;
        case 'dunk': o.audio.play('dunk'); break;
        case 'crossover': o.audio.play('squeak'); if (e.beat) popups.push({ x: e.p.x, y: e.p.y, z: 2.3, text: '晃开!', t: 0, color: '#c8ffd9' }); break;
        case 'score': {
          const pop = e.pts === 3 ? '+3' : '+2';
          popups.push({ x: e.p.x, y: e.p.y, z: 2.6, text: pop, t: 0, color: e.pts === 3 ? '#ffd55a' : '#ffffff', big: e.pts === 3 });
          const hx = e.p.x < 14 ? 0 : 1; netAnim[0] = 0; netAnim[1] = 0; netAnim[hx === 0 ? 0 : 1] = 0.7;
          const rimX = hx === 0 ? 1.575 : 26.425; rend.burst(rimX, 7.5, 3, e.pts === 3 ? '#ffd55a' : '#ffffff', e.kind === 'dunk' ? 26 : 14, e.kind === 'dunk' ? 4.5 : 3); rend.pulseCrowd(e.pts === 3 || e.kind === 'dunk' ? 1 : 0.6); if (e.kind === 'dunk') rend.shake(1.6);
          const mine = humanSide == null || e.p.side === humanSide;
          o.audio.play(mine ? 'cheer' : 'groan', e.pts === 3 || e.kind === 'dunk' ? 1.2 : 0.7);
          rend.scoreCut(e.p.x, e.p.y, rimX);
          break;
        }
        case 'ft': popups.push({ x: e.p.x, y: e.p.y, z: 2.6, text: e.made ? '罚中' : '罚失', t: 0, color: e.made ? '#c8ffd9' : '#ff8a6b' }); if (e.made) o.audio.play('swish', 0.7); else o.audio.play('rim', 0.7); break;
        case 'quarter': break;
        case 'timeout': if (state === 'run' && e.side !== o.ctlSide) { openTimeoutAI(e.side as 0 | 1); } break;
        case 'end': openEnd(); break;
        default: break;
      }
    }
    if (g.phase === 'break' && state === 'run') { openBreak(); }
    if (g.phase === 'timeout' && state === 'run') openTimeout(o.ctlSide ?? o.userSide);
  }
  function openTimeoutAI(side: 0 | 1) {
    state = 'timeout';
    const tm = g.sides[side].team;
    setOverlay(h('div', { class: 'card broadcast' },
      h('div', { class: 'bc-banner', style: { background: `linear-gradient(90deg, ${tm.colors[0]}, ${tm.colors[0]}00)` } },
        crestEl(tm.abbr, tm.colors, 44, tm.name), h('b', null, 'TIMEOUT'), h('span', null, `${tm.name} 叫了暂停`)),
      btn('继续比赛', () => { setOverlay(); state = 'run'; resumePlay(g); }, 'primary')));
  }

  // ---------- 主循环 ----------
  function frame(now: number) {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    if ((window as unknown as { __fbFreeze?: boolean }).__fbFreeze) { last = now; return; }   // 取样脚本按固定时间步自己推进，保证可复现
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const f = input.poll();
    if (state === 'run') {
      if (f.pausePressed) openMenu();
      else {
        if (f.timeoutPressed && o.ctlSide != null && !o.career) { if (callTimeout(g, o.ctlSide)) openTimeout(o.ctlSide); }
        if (o.ctlSide != null) {
          if (f.switchPressed || (f.cPressed && labelsFor(g, o.ctlSide).c === '换人')) switchPlayer(g, o.ctlSide);
          setHumanIntent(g, o.ctlSide, intentFromControl(g, o.ctlSide, { mx: f.mx, my: f.my, sprint: f.sprint, a: f.a, bPressed: f.bPressed, cPressed: f.cPressed && labelsFor(g, o.ctlSide).c !== '换人' }));
          input.setLabels(labelsFor(g, o.ctlSide));
          const p = controlled(g, o.ctlSide);
          passHint = null; inboundHint = null;
          if (p && g.ball.holder === p && g.off === o.ctlSide) { const i = bestPassTarget(g, p, f.mx, f.my); if (i >= 0 && Math.hypot(f.mx, f.my) > 0.2) passHint = g.sides[o.ctlSide].court[i]?.id ?? null; }
          // 发球人是自己控制的球员时：默认接球人给个高亮提示，没有在摇摆手柄选别人时按传球键就是传给他
          if (p && g.phase === 'inbound' && g.inbound?.who === p) {
            const tgt = chooseInboundTarget(g, p);
            if (passHint == null) passHint = tgt.id;
            inboundHint = o.touch ? '点传球发球' : '按 K 发球';
          }
        }
        if (ffQuarter >= 0 && !g.over) {
          const t0 = performance.now();
          while (performance.now() - t0 < 10 && g.q === ffQuarter && !g.over && g.phase !== 'break' && g.phase !== 'timeout') stepLive(g, 1 / 20);
          if (g.q !== ffQuarter || g.over) ffQuarter = -1;
        } else stepLive(g, dt * (o.mode === 'play' ? 1 : speed));
        handleEvents();
      }
    } else if (state === 'intro' || state === 'menu' || state === 'break' || state === 'timeout' || state === 'panel' || state === 'ended') {
      if (f.pausePressed && state === 'menu') closeMenu();
      g.events.splice(0, g.events.length);
    }
    // 动画量
    if (banner) { banner.t += dt; if (banner.t > 2.4) banner = null; }
    for (let i = popups.length - 1; i >= 0; i--) { popups[i].t += dt; if (popups[i].t > 1.3) popups.splice(i, 1); }
    netAnim[0] = Math.max(0, netAnim[0] - dt); netAnim[1] = Math.max(0, netAnim[1] - dt);
    o.audio.setCrowd(state === 'run' ? 0.45 + Math.min(0.4, Math.abs(g.score[0] - g.score[1]) < 6 ? 0.3 : 0.1) : 0.15);
    rend.draw(g, { dt, time: performance.now() / 1000, ctlIds: ctlIds(), passHint, netAnim });
    hud.draw(g, rend, { ctlIds: ctlIds(), banner, popups, label: o.career && o.ctlSide != null && !controlled(g, o.ctlSide) ? '你在场下，等教练安排你上场' : null, inboundHint });
    void fmtTime;
  }
  introView();
  raf = requestAnimationFrame(frame);
  // 自动化测试钩子
  (window as unknown as { __fb?: unknown }).__fb = { frame: (dt: number, render = true) => { stepLive(g, dt); handleEvents(); for (const pp of popups) pp.t += dt; if (banner) banner.t += dt; netAnim[0] = Math.max(0, netAnim[0] - dt); netAnim[1] = Math.max(0, netAnim[1] - dt); rend.draw(g, { dt, time: g.time, ctlIds: ctlIds(), passHint, netAnim }, render); if (render) hud.draw(g, rend, { ctlIds: ctlIds(), banner, popups, inboundHint }); }, snap: (dt: number) => { (window as unknown as { __fb: { frame: (d: number, r?: boolean) => void } }).__fb.frame(dt, true); const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; const x = c.getContext('2d')!; x.drawImage(canvas, 0, 0); x.drawImage(hudCv, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.9); }, g, state: () => state, start: () => startRun(), menu: () => openMenu(), step: (dt: number) => stepLive(g, dt), court: rend };

  return () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); input.dispose(); clear(root); delete (window as unknown as { __fb?: unknown }).__fb; };
}
