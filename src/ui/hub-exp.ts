import { h } from './dom';
import type { HubCtx } from './hub';
import { giveUserStars, jumpStep, maxAllProspects, maxPlayer, maxTeam, setFatigue, setFirstPick, setInjuries, setScoutAll, setUnlimitedMoney, type JumpTarget } from '../core/experience';
import { rosterOf } from '../core/league';
import { ovr } from '../core/player';
import { toast } from './widgets';

export function renderExperience(ctx: HubCtx): HTMLElement {
  const { s } = ctx;
  const wrap = h('div', { class: 'grid' });
  const act = (label: string, fn: () => void, hint = '') => h('button', { class: 'btn', title: hint, onclick: () => { try { fn(); ctx.persist(); ctx.refresh(); } catch (e) { toast((e as Error).message, 3500); } } }, label);
  const tgl = (label: string, get: () => boolean, set: (v: boolean) => void) => h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(get() ? { checked: true } : {}), onchange: (e: Event) => { try { set((e.target as HTMLInputElement).checked); ctx.persist(); } catch (er) { toast((er as Error).message); } } }), label);
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '资源与开关'), h('div', { class: 'tgls' },
    tgl('资金与工资帽不限', () => !!s.flags.godFinance, (v) => setUnlimitedMoney(s, v)), tgl('球探全开（选秀完全可见）', () => !!s.flags.scoutAll, (v) => setScoutAll(s, v)),
    tgl('伤病开启', () => !s.flags.noInjury, (v) => setInjuries(s, v)), tgl('体力消耗开启', () => !s.flags.noFatigue, (v) => setFatigue(s, v))),
    h('p', { class: 'muted' }, '体验模式的存档与正式存档完全隔离：这些功能只存在于体验槽，核心函数在正式存档里会直接拒绝。')));
  const sel = h('select', { id: 'maxsel' }, ...rosterOf(s, s.user).sort((a, b) => ovr(b) - ovr(a)).map((p) => h('option', { value: p.id }, `${p.pos} ${p.name} (${ovr(p)})`)));
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '球员'), h('div', { class: 'row' },
    act('我方全队满级', () => maxTeam(s, s.user)), act('抢来联盟最强 3 人', () => giveUserStars(s, 3)), act('选秀候选全部拉满', () => maxAllProspects(s))),
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('label', null, '单个球员一键满级 ', sel), act('满级', () => maxPlayer(s, (sel as HTMLSelectElement).value)))));
  const jump = (label: string, tg: JumpTarget) => h('button', { class: 'btn', onclick: () => { let n = 0; ctx.busy(`跳转：${label}`, () => { try { return jumpStep(s, tg, 6) || n++ > 800; } catch (e) { toast((e as Error).message); return true; } }); } }, label);
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '任意跳转'), h('p', { class: 'muted' }, '直接模拟到某个节点（其间比赛按快速模拟）。'), h('div', { class: 'row' },
    jump('到常规赛结束', 'regularEnd'), jump('到季后赛第一轮', 'playoffs'), jump('到总决赛', 'finals'), jump('到选秀', 'draft'), jump('到自由市场', 'freeagency'))));
  const pick = h('select', { id: 'firstsel' }, ...Object.values(s.players).filter((p) => p.tid === -2).sort((a, b) => b.pot - a.pot).slice(0, 30).map((p) => h('option', { value: p.id }, `${p.pos} ${p.name} 潜力${p.pot}`)));
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '选秀'), h('p', { class: 'muted' }, '在选秀阶段，可以把状元签送给自己并指定状元人选。'),
    h('div', { class: 'row' }, h('label', null, '指定状元 ', pick), act('设为状元并归我方', () => { setFirstPick(s, (pick as HTMLSelectElement).value, true); toast('已设置'); }))));
  return wrap;
}
