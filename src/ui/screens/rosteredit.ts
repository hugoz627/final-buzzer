import { h, clear } from '../dom';
import type { App } from '../app';
import { POSITIONS, RATING_KEYS, RATING_LABEL, type Pos } from '../../core/constants';
import { createLeague, teamName } from '../../core/league';
import { ovr } from '../../core/player';
import { applyRoster, cleanText, exportRoster, parseRoster } from '../../core/roster-io';
import { clamp } from '../../core/rng';
import type { GameSave, Player, Team } from '../../core/types';
import { logo, modal, ovrBadge, toast } from '../widgets';

/** 自定义名单已保存到本机（浏览器）的键。内容就是导出的 JSON，导入时同样经过校验。 */
export const CUSTOM_ROSTER_KEY = 'fb:custom-roster';

/**
 * 自定义名单编辑器：改队名、缩写、配色、球员名字/位置/年龄/身高/号码/潜力/16 项能力；
 * 本机保存、JSON 导入导出（导入走 core/roster-io 的校验与清洗，界面一律 textContent）。
 * 编辑的是一个"待开局联盟"，点「用这个名单开始新游戏」后在选队页使用。
 */
export function renderRosterEditor(app: App) {
  const s: GameSave = app.pendingLeague ?? createLeague({ seed: (Date.now() ^ 0x2545f491) >>> 0, userTeam: 0 });
  if (!app.pendingLeague) {
    const saved = app.store.get(CUSTOM_ROSTER_KEY);
    if (saved) { try { applyRoster(s, parseRoster(saved).file); } catch { /* 保存的文件损坏就忽略 */ } }
  }
  let ti = 0; let pi: string | null = null; let dirty = false;
  const body = h('div');
  const note = (m: string) => toast(m, 3200);
  // 输入框的 change 事件发生在失焦过程中，此时重建 DOM 会和点击按钮引起的页面切换冲突，所以延后一拍重绘
  const redraw = () => setTimeout(() => draw(), 0);

  const numInput = (v: number, lo: number, hi: number, on: (n: number) => void, w = 58) => {
    const i = h('input', { type: 'number', value: v, min: lo, max: hi, style: { width: `${w}px` } }) as HTMLInputElement;
    i.addEventListener('change', () => { const n = clamp(Math.round(Number(i.value)), lo, hi); i.value = String(n); on(n); dirty = true; });
    return i;
  };
  const textInput = (v: string, max: number, on: (t: string) => void, w = 120) => {
    const i = h('input', { type: 'text', value: v, maxlength: max, style: { width: `${w}px` } }) as HTMLInputElement;
    i.addEventListener('change', () => { const t = cleanText(i.value, max); i.value = t; if (t) { on(t); dirty = true; } else { i.value = v; note('名称不能为空，也不能只有符号。'); } });
    return i;
  };

  function teamPanel(t: Team) {
    const abbr = h('input', { type: 'text', value: t.abbr, maxlength: 4, style: { width: '56px', textTransform: 'uppercase' } }) as HTMLInputElement;
    abbr.addEventListener('change', () => { const a = cleanText(abbr.value, 4).toUpperCase().replace(/[^A-Z0-9]/g, ''); if (a.length >= 2) { t.abbr = a; dirty = true; } abbr.value = t.abbr; });
    const color = (idx: 0 | 1) => { const i = h('input', { type: 'color', value: t.colors[idx] }) as HTMLInputElement; i.addEventListener('change', () => { t.colors[idx] = i.value; dirty = true; redraw(); }); return i; };
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, logo(t, 34), h('b', null, teamName(t))),
      h('div', { class: 'row', style: { marginTop: '8px' } },
        h('label', null, '城市 ', textInput(t.city, 8, (v) => { t.city = v; redraw(); }, 90)), h('label', null, '队名 ', textInput(t.nick, 8, (v) => { t.nick = v; redraw(); }, 90)),
        h('label', null, '缩写 ', abbr), h('label', null, '主色 ', color(0)), h('label', null, '副色 ', color(1))));
  }

  function playerRows(t: Team) {
    const ps = t.roster.map((id) => s.players[id]);
    return h('div', { class: 'card', style: { marginTop: '10px' } }, h('h4', null, '阵容（点姓名展开能力）'),
      ...ps.map((p) => {
        const open = pi === p.id;
        return h('div', { style: { borderTop: '1px solid var(--line, #2a3347)', padding: '6px 0' } },
          h('div', { class: 'row' },
            h('button', { class: 'btn small', onclick: () => { pi = open ? null : p.id; draw(); } }, open ? '收起' : '展开'),
            textInput(p.name, 24, (v) => { p.name = v; }, 170),
            h('select', { onchange: (e: Event) => { p.pos = (e.target as HTMLSelectElement).value as Pos; dirty = true; } }, ...POSITIONS.map((x) => h('option', { value: x, ...(x === p.pos ? { selected: true } : {}) }, x))),
            h('label', null, '年龄 ', numInput(p.age, 18, 42, (n) => { p.age = n; })), h('label', null, '身高 ', numInput(p.height, 170, 230, (n) => { p.height = n; }, 64)),
            h('label', null, '号码 ', numInput(p.num, 0, 99, (n) => { p.num = n; })), h('label', null, '潜力 ', numInput(p.pot, 20, 99, (n) => { p.pot = Math.max(n, ovr(p)); })),
            h('span', null, '综合 ', ovrBadge(ovr(p)))),
          open ? ratingGrid(p) : null);
      }));
  }

  function ratingGrid(p: Player) {
    const shown = h('b', null, String(ovr(p)));
    return h('div', { class: 'row', style: { flexWrap: 'wrap', marginTop: '6px', gap: '8px' } },
      ...RATING_KEYS.map((k) => h('label', { style: { display: 'inline-flex', gap: '4px', alignItems: 'center' } }, RATING_LABEL[k],
        numInput(p.r[k], 15, 99, (n) => { p.r[k] = n; p.pot = Math.max(p.pot, ovr(p)); shown.textContent = String(ovr(p)); }, 52))),
      h('span', { class: 'muted' }, '综合 ', shown));
  }

  function draw() {
    clear(body);
    const t = s.teams[ti];
    body.append(
      h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px', marginBottom: '8px' } },
        ...s.teams.map((x) => h('button', { class: `chip ${x.id === ti ? 'on' : ''}`, onclick: () => { ti = x.id; pi = null; draw(); }, title: teamName(x) }, x.abbr))),
      teamPanel(t), playerRows(t));
  }

  function doExport() {
    const blob = new Blob([JSON.stringify(exportRoster(s), null, 1)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'final-buzzer-roster.json' }); document.body.appendChild(a); a.click(); a.remove();
  }
  function doImport() {
    const inp = h('input', { type: 'file', accept: '.json,application/json' }) as HTMLInputElement;
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      try {
        const { file, warnings } = parseRoster(await f.text());
        applyRoster(s, file); dirty = true; pi = null; draw();
        if (warnings.length) modal('已导入，但有些内容被忽略', h('ul', null, ...warnings.slice(0, 12).map((w) => h('li', null, w))), [{ label: '知道了' }]); else note('已导入名单。');
      } catch (e) { modal('导入失败', h('p', null, (e as Error).message), [{ label: '关闭' }]); }
    };
    inp.click();
  }
  function saveLocal() {
    try { app.store.set(CUSTOM_ROSTER_KEY, JSON.stringify(exportRoster(s))); dirty = false; note('名单已保存在本机。'); } catch (e) { note(`保存失败：${(e as Error).message}`); }
  }

  draw();
  app.root.appendChild(h('div', { class: 'screen' }, h('div', { style: { maxWidth: '1060px', margin: '0 auto', padding: '14px' } },
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { if (dirty) modal('放弃未保存的修改？', h('p', null, '修改还没有保存。'), [{ label: '放弃并返回', cls: 'danger', fn: () => app.go('title') }, { label: '继续编辑' }]); else app.go('title'); } }, '← 返回'), h('h2', { style: { margin: 0 } }, '自定义名单')),
    h('p', { class: 'muted' }, '联盟、球队与球员均为虚构。可以改成任何你喜欢的名字和数值；导入的文件会经过校验，超长、非法或带标签的内容会被丢弃。格式说明见 docs/roster-format.md。'),
    h('div', { class: 'row', style: { margin: '8px 0' } },
      h('button', { class: 'btn', onclick: doImport }, '导入 JSON'), h('button', { class: 'btn', onclick: doExport }, '导出 JSON'), h('button', { class: 'btn', onclick: saveLocal }, '保存到本机'),
      h('button', { class: 'btn', onclick: () => modal('重新生成联盟？', h('p', null, '当前所有修改会丢失。'), [{ label: '重新生成', cls: 'danger', fn: () => { app.pendingLeague = null; app.store.remove(CUSTOM_ROSTER_KEY); app.go('roster'); } }, { label: '取消' }]) }, '重新生成'),
      h('span', { class: 'grow', style: { flex: 1 } }),
      h('button', { class: 'btn primary big', onclick: () => { saveLocal(); app.pendingLeague = s; app.go('new'); } }, '用这个名单开始新游戏')),
    body)));
}
