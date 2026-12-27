import { h } from '../dom';
import type { App } from '../app';
export function renderRosterEditor(app: App) { app.root.appendChild(h('div', { class: 'screen' }, h('div', { class: 'center' }, h('h2', null, '自定义名单'), h('button', { class: 'btn', onclick: () => app.go('title') }, '返回')))); }
