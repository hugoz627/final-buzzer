import { h, clear } from '../dom';
import type { App } from '../app';
import type { DraftNightInfo, DraftNightPick } from '../../core/career';
import { COURT_L, HOOP_Y, RATING_KEYS, RATING_LABEL } from '../../core/constants';
import type { SlotId } from '../../core/save';
import type { GameSave, Player } from '../../core/types';
import { bar, kv, logo, ovrBadge, ratingColor } from '../widgets';
import { loadAthleteAsset } from '../render3d/athlete';
import { HeroStage } from '../render3d/herostage';

export interface DraftNightCtx { save: GameSave; night: DraftNightInfo; slot: SlotId }

/**
 * 选秀夜：试训评价 → 预测顺位 → 逐个报名（可快进/跳过）→ 念到你的名字 → 加盟球队。
 * 展示用的 save/night 在创建生涯时已经一次性算好（见 core/career.ts），这里只是把结果按顺序回放，
 * 不会改变任何结果——跳过和看完得到的是同一个存档。
 */
export function renderDraftNight(app: App) {
  const ctx = app.pendingCareerNight!; const { save: s, night } = ctx;
  const p = s.players[s.career!.pid];
  let step: 'combine' | 'mock' | 'reveal' | 'join' = 'combine';
  let revealIdx = 0; let timer = 0; let killed = false;
  const root = h('div', { class: 'screen draftnight' });
  app.root.appendChild(root);

  function finish() {
    killed = true; window.clearTimeout(timer);
    app.pendingCareerNight = null; app.save = s; app.slot = ctx.slot; app.persist(); app.go('hub');
  }
  const skipBtn = () => h('button', { class: 'btn small', style: { position: 'absolute', top: '10px', right: '10px' }, onclick: finish }, '跳过选秀夜 ›');

  function drawCombine() {
    clear(root);
    root.append(skipBtn(), h('div', { class: 'center', style: { maxWidth: '620px', margin: '0 auto' } },
      h('h2', null, '试训日'), h('p', { class: 'muted' }, `${p.name} · ${p.pos} · ${p.height}cm`),
      h('div', { class: 'card', style: { width: '100%' } },
        h('div', { class: 'row', style: { justifyContent: 'space-around', textAlign: 'center' } },
          h('div', null, h('div', { class: 'muted' }, '摸高'), h('b', { style: { fontSize: '20px' } }, `${night.combine.reach}cm`)),
          h('div', null, h('div', { class: 'muted' }, '垂直弹跳'), h('b', { style: { fontSize: '20px' } }, `${night.combine.vert}cm`)),
          h('div', null, h('div', { class: 'muted' }, '冲刺（¾ 场）'), h('b', { style: { fontSize: '20px' } }, `${night.combine.sprint}s`))),
        h('p', { style: { marginTop: '10px' } }, night.scoutNote),
        h('div', { style: { marginTop: '8px' } }, ...RATING_KEYS.map((k) => h('div', { class: 'rating' }, h('span', { class: 'muted' }, RATING_LABEL[k]), bar(night.atDraft.r[k], 100, ratingColor(night.atDraft.r[k])), h('b', { style: { color: ratingColor(night.atDraft.r[k]) } }, String(night.atDraft.r[k])))))),
      h('button', { class: 'btn primary big', onclick: () => { step = 'mock'; drawMock(); } }, '看球探报告 →')));
  }
  function drawMock() {
    clear(root);
    root.append(skipBtn(), h('div', { class: 'center', style: { maxWidth: '560px', margin: '0 auto' } },
      h('h2', null, '选秀夜前瞻'), h('div', { class: 'hint-box' }, h('b', null, `多数专家预测：第 ${night.mockLo}–${night.mockHi} 顺位`), h('p', { class: 'muted', style: { margin: '6px 0 0' } }, '实际结果要看各队的真实判断，有时会和预测有出入。')),
      h('div', { class: 'card', style: { width: '100%', marginTop: '10px' } }, kv('综合评分', ovrBadge(night.atDraft.ovr)), kv('位置', p.pos), kv('年龄', `${night.atDraft.age} 岁`)),
      h('button', { class: 'btn primary big', onclick: () => { step = 'reveal'; startReveal(); } }, '选秀夜开始 →')));
  }
  function startReveal() { revealIdx = 0; drawReveal(); tick(240); }
  function tick(delay: number) {
    timer = window.setTimeout(() => {
      if (revealIdx >= night.picks.length) return;
      revealIdx++;
      const atYou = night.picks[revealIdx - 1]?.isYou;
      drawReveal();
      if (atYou) {
        // 先让列表里亮出自己这一行停一拍，再切到 3D 念名字舞台，不是悄无声息地直接跳场景
        timer = window.setTimeout(() => {
          startCallScene(night.picks[revealIdx - 1], () => {
            if (killed) return;
            if (revealIdx < night.picks.length) { drawReveal(); tick(140); } else window.setTimeout(() => { step = 'join'; drawJoin(); }, 300);
          });
        }, 700);
        return;
      }
      if (revealIdx < night.picks.length) tick(revealIdx > night.picks.length - 4 ? 650 : 140);
      else window.setTimeout(() => { step = 'join'; drawJoin(); }, 1100);
    }, delay);
  }
  /** 念到你的名字：3D 舞台单人出场——聚光灯下穿新球衣走出，定格后打出顺位与队名大字。 */
  function startCallScene(pick: DraftNightPick, cont: () => void) {
    clear(root);
    const t = s.teams[pick.tid];
    const canvas = h('canvas', { class: 'ovw-stage' }) as HTMLCanvasElement;
    // 人物站在画面右三分之一，文字全部放左侧（顺位最大、队名其次、球员名字最小但仍清楚可读），互不遮挡
    const info = h('div', { class: 'dncall-overlay' },
      h('div', { class: 'dncall-textstack' },
        h('div', { class: 'dncall-pick' }, h('span', { class: 'ovw-num' }, `第 ${pick.pick} 顺位`)),
        h('h1', { class: 'dncall-team' }, `${t.city}${t.nick}`),
        h('div', { class: 'dncall-name' }, p.name)));
    const backdrop = h('div', { class: 'dncall-backdrop', style: { background: `linear-gradient(180deg, ${t.colors[0]}55, ${t.colors[0]}22 55%, transparent 85%)` } });
    root.append(canvas, backdrop, info, skipBtn());
    let stage: HeroStage | null = null; let raf = 0; let last = performance.now(); let dead = false; let walkedIn = false; let t0 = 0; let endTimer = 0;
    const cx = COURT_L * 0.47, cy = HOOP_Y; const startX = cx - 5.5; const dur = 1.25; const hold = 8;
    const resize = () => {
      const r = canvas.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
      stage?.resize(r.width, r.height);
      const aspect = r.width / r.height; stage?.applyFrame(aspect, aspect < 0.9 ? 'half' : 'full', 1, { x: cx, y: cy });
    };
    const ro = new ResizeObserver(resize); ro.observe(canvas);
    const end = () => { if (dead) return; dead = true; window.clearTimeout(endTimer); cancelAnimationFrame(raf); ro.disconnect(); stage?.dispose(); if (!killed) cont(); };
    // 走位进度按真实流逝时间算（不用每帧 dt 累加），这样渲染再慢也不会被拖成"一直在走"。
    const frame = (now: number) => {
      if (dead) return;
      if (killed) { dead = true; window.clearTimeout(endTimer); ro.disconnect(); stage?.dispose(); return; }
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (!stage) return;
      const elapsed = (now - t0) / 1000;
      if (elapsed < dur) { const k = elapsed / dur; const ek = 1 - (1 - k) * (1 - k); stage.setPos(startX + (cx - startX) * ek, cy); }
      else if (!walkedIn) {
        walkedIn = true; stage.setPos(cx, cy); stage.setFace(Math.PI);
        // 位置是整帧跳过去的，瞬时速度会被算得很大，姿势会像还在跑——真实设备上几帧（几十毫秒）就收敛掉了，
        // 这里直接用小步长连续推几十步模拟出同样的收敛，不必等渲染慢的设备再出好几个真实帧才站稳。
        for (let i = 0; i < 24; i++) stage.update(0.05, false);
        (window as unknown as { __dnWalkedIn?: boolean }).__dnWalkedIn = true;   // 调试/截图用：走位到位（已站稳）后置 true
        endTimer = window.setTimeout(end, hold * 1000);
      }
      stage.update(dt);
    };
    // 建 3D 场景是重同步活，先让浏览器把刚插进去的顺位/队名文字这一帧画出来，不然这段时间屏幕会看着像卡住了
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (dead || killed) return;
      loadAthleteAsset().then((asset) => {
        if (dead || killed) return;
        // 队友只是垫场的占位人形（见 herostage.ts 里关于 mates 不能留空的说明），但不能和主角穿同一个号码，
        // 不然看着像复制人——借主角的号码错开算两个不会撞上、也不会和主角相同的号码
        const m1Num = ((p.num + 10) % 99) + 1, m2Num = ((p.num + 36) % 99) + 1;
        const mates: [Player, Player] = [{ ...p, id: 'dncall-m1', num: m1Num }, { ...p, id: 'dncall-m2', num: m2Num }];
        try { stage = new HeroStage(canvas, app.prefs.quality, asset, { colors: t.colors, short: t.abbr, star: p, mates }); }
        catch { end(); return; }
        stage.setPos(startX, cy); stage.setFace(0);
        resize(); t0 = performance.now(); last = t0; raf = requestAnimationFrame(frame);
      }).catch(() => end());
    }));
  }
  function drawReveal() {
    clear(root);
    const shown = night.picks.slice(0, revealIdx);
    const log = h('div', { class: 'card draft-log', style: { maxHeight: '360px', overflowY: 'auto' } },
      ...shown.map((x, i) => h('div', { class: `draft-row ${x.isYou ? 'me' : ''}`, style: { padding: '6px 4px', borderBottom: i < shown.length - 1 ? '1px solid var(--line,#2a3347)' : undefined, display: 'flex', alignItems: 'center', gap: '8px' } },
        h('b', { style: { width: '34px' } }, `#${x.pick}`), logo(s.teams[x.tid], 20), h('span', { class: 'muted', style: { width: '90px' } }, s.teams[x.tid].city + s.teams[x.tid].nick), h('span', null, x.name))));
    root.append(skipBtn(), h('div', { style: { maxWidth: '640px', margin: '0 auto', padding: '16px' } },
      h('h2', { style: { textAlign: 'center' } }, '选秀夜'),
      h('p', { class: 'muted', style: { textAlign: 'center' } }, `第 ${shown.length} / ${night.picks.length} 顺位`),
      log));
    log.scrollTop = log.scrollHeight;   // 一直滚动到最新一条报名，不然选到自己时看不出"逐个"的过程
  }
  function drawJoin() {
    clear(root);
    const t = s.teams[night.yourPick.tid];
    root.append(h('div', { class: 'center', style: { maxWidth: '520px', margin: '0 auto' } },
      logo(t, 64),
      h('h2', null, `欢迎加入 ${t.city}${t.nick}！`),
      h('p', { class: 'muted' }, `第 ${night.yourPick.pick} 顺位 · ${p.contract ? `合同 ${p.contract.salary} × ${p.contract.years} 年` : ''}`),
      h('div', { class: 'card', style: { width: '100%' } }, kv('教练信任', `${Math.round(s.career!.coachEval)}（新秀，需要慢慢打出来）`), kv('目标上场时间', `${s.career!.minutesGoal} 分钟/场`)),
      h('button', { class: 'btn primary big', onclick: finish }, '进入球队')));
  }
  if (step === 'combine') drawCombine();
}
