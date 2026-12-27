import { h } from '../dom';
import type { App } from '../app';
export function renderMini(app: App) { app.root.appendChild(h('div', { class: 'screen' }, h('div', { class: 'center' }, h('h2', null, '小游戏'), h('button', { class: 'btn', onclick: () => app.go('title') }, '返回')))); }
