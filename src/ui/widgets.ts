import { h, clear } from './dom';
import { RATING_KEYS, RATING_LABEL } from '../core/constants';
import type { GameSave, Player, Team } from '../core/types';
import { PERSONALITY_LABEL, TRAIN_LABEL } from '../core/types';
import { ovr } from '../core/player';
import { teamName } from '../core/league';

export const fmtMoney = (k: number): string => (Math.abs(k) >= 1000 ? `${(k / 1000).toFixed(1)}M` : `${Math.round(k)}k`);
export const fmt1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '-');
export const pct = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '-');

export function toast(msg: string, ms = 2400) {
  const el = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.appendChild(el); setTimeout(() => el.remove(), ms);
}

export function modal(title: string, body: Node | Node[], buttons: { label: string; cls?: string; fn?: () => void | false }[] = [{ label: '关闭' }]): () => void {
  const bg = h('div', { class: 'modal-bg' });
  const close = () => bg.remove();
  const card = h('div', { class: 'card modal' }, h('h3', null, title), ...(Array.isArray(body) ? body : [body]),
    h('div', { class: 'row', style: { marginTop: '12px', justifyContent: 'flex-end' } }, ...buttons.map((b) => h('button', { class: `btn ${b.cls ?? ''}`, onclick: () => { const r = b.fn?.(); if (r !== false) close(); } }, b.label))));
  bg.appendChild(card); bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  document.body.appendChild(bg);
  return close;
}

export interface Col<T> { head: string; get: (r: T) => string | number | Node; cls?: string; sort?: (r: T) => number; title?: string }
export function table<T>(cols: Col<T>[], rows: T[], o: { onRow?: (r: T) => void; rowCls?: (r: T) => string; sortable?: boolean } = {}): HTMLElement {
  const wrap = h('div', { class: 'tbl-wrap' });
  let sortIdx = -1, dir = -1;
  const render = () => {
    clear(wrap);
    let rs = rows.slice();
    if (sortIdx >= 0) { const c = cols[sortIdx]; const f = c.sort ?? ((r: T) => { const v = c.get(r); return typeof v === 'number' ? v : typeof v === 'string' ? v.charCodeAt(0) : 0; }); rs = rs.sort((a, b) => dir * (f(a) - f(b))); }
    wrap.appendChild(h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, ...cols.map((c, i) => h('th', { class: c.cls, title: c.title, style: o.sortable !== false && c.sort !== undefined ? { cursor: 'pointer' } : undefined, onclick: () => { if (c.sort) { if (sortIdx === i) dir = -dir; else { sortIdx = i; dir = -1; } render(); } } }, c.head)))),
      h('tbody', null, ...rs.map((r) => h('tr', { class: `${o.onRow ? 'click' : ''} ${o.rowCls?.(r) ?? ''}`, onclick: o.onRow ? () => o.onRow!(r) : undefined }, ...cols.map((c) => h('td', { class: c.cls }, c.get(r))))))));
  };
  render();
  return wrap;
}

export const kv = (k: string, v: string | number | Node) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('span', null, v));
export const bar = (v: number, max = 100, color = 'var(--acc2)') => h('div', { class: 'bar' }, h('i', { style: { width: `${Math.max(0, Math.min(100, (v / max) * 100))}%`, background: color } }));
export const pill = (t: string, cls = '') => h('span', { class: `pill ${cls}` }, t);
export const logo = (t: Team, size = 26) => h('span', { class: 'logo-mini', style: { width: `${size}px`, height: `${size}px`, background: t.colors[0], borderColor: t.colors[1], color: t.colors[1] } }, t.abbr.slice(0, 2));
export function ratingColor(v: number): string { return v >= 80 ? '#ffd55a' : v >= 70 ? '#42d37c' : v >= 55 ? '#4fc3ff' : v >= 40 ? '#8d97b3' : '#ff8a6b'; }
export const ovrBadge = (v: number) => h('b', { style: { color: ratingColor(v) } }, String(v));

export function injPill(p: Player): Node | null { return p.inj && p.inj.games > 0 ? pill(`${p.inj.name} ${p.inj.games}场`, 'red') : null; }

export function playerCard(s: GameSave, p: Player, opts: { editable?: boolean; onChange?: () => void; scouted?: boolean } = {}): HTMLElement {
  const t = p.tid >= 0 ? s.teams[p.tid] : null;
  const o = ovr(p);
  const st = p.st;
  const g = Math.max(1, st.gp);
  const root = h('div', null,
    h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, `${p.name}`), pill(p.pos), pill(`${p.age}岁`), pill(`${p.height}cm`), t ? pill(teamName(t)) : pill(p.tid === -1 ? '自由球员' : '选秀候选'), injPill(p)),
    h('div', { class: 'grid', style: { marginTop: '8px' } },
      h('div', null,
        ...RATING_KEYS.map((k) => h('div', { class: 'rating' }, h('span', { class: 'muted' }, RATING_LABEL[k]), bar(p.r[k], 100, ratingColor(p.r[k])), h('b', { style: { color: ratingColor(p.r[k]) } }, String(p.r[k]))))),
      h('div', null,
        kv('综合', ovrBadge(o)), kv('潜力', opts.scouted === false ? '?' : String(p.pot)), kv('性格', PERSONALITY_LABEL[p.pers]), kv('士气', `${Math.round(p.morale)}`),
        p.contract ? kv('合同', `${fmtMoney(p.contract.salary)} × ${p.contract.years}年`) : kv('合同', p.ask ? `要价 ${fmtMoney(p.ask)}` : '-'),
        kv('训练计划', TRAIN_LABEL[p.train]),
        p.growth ? kv(`${p.growth.y} 成长`, `${p.growth.delta >= 0 ? '+' : ''}${p.growth.delta}（年龄 ${p.growth.age >= 0 ? '+' : ''}${p.growth.age} / 训练 ${p.growth.train >= 0 ? '+' : ''}${p.growth.train} / 出场 ${p.growth.play >= 0 ? '+' : ''}${p.growth.play} / 导师 ${p.growth.mentor} / 运气 ${p.growth.luck >= 0 ? '+' : ''}${p.growth.luck}）`) : null,
        p.awards?.length ? kv('荣誉', p.awards.slice(-4).join('、')) : null,
        st.gp ? h('div', { style: { marginTop: '6px' } }, h('b', null, '本季'), kv('场次', st.gp), kv('场均', `${fmt1(st.pts / g)}分 ${fmt1((st.orb + st.drb) / g)}板 ${fmt1(st.ast / g)}助 ${fmt1(st.min / g)}分钟`), kv('命中率', `${pct(st.fgm / Math.max(1, st.fga))} / 三分 ${pct(st.tpm / Math.max(1, st.tpa))} / 罚球 ${pct(st.ftm / Math.max(1, st.fta))}`)) : null)),
    p.hist.length ? h('div', { style: { marginTop: '8px' } }, h('b', null, '生涯'), table([
      { head: '赛季', get: (r) => r.y }, { head: '队', get: (r) => r.t }, { head: '场', get: (r) => r.gp }, { head: '分', get: (r) => fmt1(r.pts) }, { head: '板', get: (r) => fmt1(r.reb) }, { head: '助', get: (r) => fmt1(r.ast) }, { head: 'FG%', get: (r) => pct(r.fg) }, { head: '评分', get: (r) => r.ovr },
    ], p.hist.slice(-8))) : null);
  return root;
}
