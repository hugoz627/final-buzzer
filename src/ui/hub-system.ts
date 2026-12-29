import { h } from './dom';
import type { HubCtx } from './hub';
import { exportSave, SLOTS } from '../core/save';
import { modal, toast } from './widgets';

export function renderSystem(ctx: HubCtx): HTMLElement {
  const { s, app } = ctx;
  const st = s.settings;
  return h('div', { class: 'grid' },
    h('div', { class: 'card' }, h('h3', null, '存档'), h('p', { class: 'muted' }, `存档名「${s.name}」· 槽位 ${app.slot === 'exp' ? '体验' : app.slot} · 自动存档已开启`),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { app.persist(); toast('已保存'); } }, '立即保存'),
        h('button', { class: 'btn', onclick: () => { const blob = new Blob([exportSave(s)], { type: 'application/json' }); const a = h('a', { href: URL.createObjectURL(blob), download: `final-buzzer-${s.y}.json` }); document.body.appendChild(a); a.click(); a.remove(); } }, '导出存档 JSON'),
        h('button', { class: 'btn', onclick: () => { app.persist(); app.go('saves'); } }, '存档管理'))),
    h('div', { class: 'card' }, h('h3', null, '游戏设置'),
      h('div', { class: 'tgls' },
        h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(st.injuries ? { checked: true } : {}), ...(s.mode === 'normal' ? {} : {}), onchange: (e: Event) => { st.injuries = (e.target as HTMLInputElement).checked; ctx.persist(); } }), '伤病'),
        h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(st.fired ? { checked: true } : {}), onchange: (e: Event) => { st.fired = (e.target as HTMLInputElement).checked; ctx.persist(); } }), '老板可以解雇我'),
        h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(!app.prefs.muted ? { checked: true } : {}), onchange: (e: Event) => { app.prefs.muted = !(e.target as HTMLInputElement).checked; app.savePrefs(); } }), '音效')),
      h('p', { class: 'muted' }, st.fatigue ? '体力消耗：开' : '体力消耗：关（仅体验模式可调）')),
    h('div', { class: 'card' }, h('h3', null, '关于'), h('p', { class: 'muted' }, '《终场哨响》：联盟、球队、球员、美术与音效均为原创虚构内容。'),
      h('button', { class: 'btn danger', onclick: () => modal('回到主菜单', h('p', null, '当前进度已自动保存。'), [{ label: '返回主菜单', fn: () => { app.persist(); app.go('title'); } }, { label: '取消' }]) }, '返回主菜单')));
  void SLOTS;
}
