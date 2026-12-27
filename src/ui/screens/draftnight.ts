import { h, clear } from '../dom';
import type { App } from '../app';
import type { DraftNightInfo } from '../../core/career';
import { RATING_KEYS, RATING_LABEL } from '../../core/constants';
import type { SlotId } from '../../core/save';
import type { GameSave } from '../../core/types';
import { bar, kv, logo, ovrBadge, ratingColor } from '../widgets';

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
  let revealIdx = 0; let timer = 0;
  const root = h('div', { class: 'screen draftnight' });
  app.root.appendChild(root);

  function finish() {
    window.clearTimeout(timer);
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
      if (revealIdx < night.picks.length) tick(atYou ? 900 : revealIdx > night.picks.length - 4 ? 650 : 140);
      else window.setTimeout(() => { step = 'join'; drawJoin(); }, 1100);
    }, delay);
  }
  function drawReveal() {
    clear(root);
    const shown = night.picks.slice(0, revealIdx);
    const last = shown[shown.length - 1];
    const youJustCalled = last?.isYou;
    const log = h('div', { class: 'card draft-log', style: { maxHeight: '360px', overflowY: 'auto' } },
      ...shown.map((x, i) => h('div', { class: `draft-row ${x.isYou ? 'me' : ''}`, style: { padding: '6px 4px', borderBottom: i < shown.length - 1 ? '1px solid var(--line,#2a3347)' : undefined, display: 'flex', alignItems: 'center', gap: '8px' } },
        h('b', { style: { width: '34px' } }, `#${x.pick}`), logo(s.teams[x.tid], 20), h('span', { class: 'muted', style: { width: '90px' } }, s.teams[x.tid].city + s.teams[x.tid].nick), h('span', null, x.name))));
    root.append(skipBtn(), h('div', { style: { maxWidth: '640px', margin: '0 auto', padding: '16px' } },
      h('h2', { style: { textAlign: 'center' } }, '选秀夜'),
      h('p', { class: 'muted', style: { textAlign: 'center' } }, `第 ${shown.length} / ${night.picks.length} 顺位`),
      log,
      youJustCalled ? h('div', { class: 'card', style: { marginTop: '10px', textAlign: 'center', borderColor: s.teams[last.tid].colors[0] } }, h('h3', null, '🎉 念到了你的名字！'), h('p', null, `第 ${last.pick} 顺位，${s.teams[last.tid].city}${s.teams[last.tid].nick} 选择了 ${p.name}！`)) : null));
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
