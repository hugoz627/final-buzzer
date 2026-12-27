import { h, clear } from './dom';
import type { HubCtx } from './hub';
import { payroll, rosterOf, teamName } from '../core/league';
import { ovr } from '../core/player';
import { counterOffer, evaluateTrade, executeTrade, requiredSalary, signFreeAgent, tradeWindowOpen, canSign, askFor, type Assets } from '../core/market';
import { makePick, scoutMid, scoutView, simDraft, bestAvailable } from '../core/draft';
import { rngOf, saveRng } from '../core/season';
import type { Player } from '../core/types';
import { SALARY_CAP, MIN_SALARY } from '../core/constants';
import { fmtMoney, injPill, kv, modal, ovrBadge, pill, table, toast, playerCard } from './widgets';
import { negotiate } from './hub-team';

export function renderTrade(ctx: HubCtx): HTMLElement {
  const { s } = ctx;
  const wrap = h('div');
  let aiTid = (s.user + 1) % 30;
  const give: Assets = { players: [], picks: [] }, get: Assets = { players: [], picks: [] };
  const result = h('div', { class: 'hint-box', style: { marginTop: '10px' } }, '选择交易内容后点击「评估」。');
  const draw = () => {
    clear(wrap);
    if (!tradeWindowOpen(s)) { wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '交易窗口已关闭'), h('p', { class: 'muted' }, s.phase === 'regular' ? '交易截止日已过，等赛季结束后再谈。' : '季后赛期间不能交易。'))); return; }
    const ai = s.teams[aiTid]; const me = s.teams[s.user];
    wrap.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('b', null, '交易对象：'), h('select', { onchange: (e: Event) => { aiTid = Number((e.target as HTMLSelectElement).value); get.players = []; get.picks = []; draw(); } },
      ...s.teams.filter((t) => t.id !== s.user).map((t) => h('option', { value: t.id, ...(t.id === aiTid ? { selected: true } : {}) }, `${teamName(t)}（${t.rec.w}-${t.rec.l}，${t.strategy === 'contend' ? '争冠' : t.strategy === 'rebuild' ? '重建' : '中游'}）`))),
      pill(`对方薪资 ${fmtMoney(payroll(s, ai))}`), pill(`我方薪资 ${fmtMoney(payroll(s, me))}`)));
    const col = (title: string, team: typeof me, assets: Assets) => {
      const c = h('div', { class: 'card', style: { flex: '1 1 320px' } }, h('h4', null, title));
      for (const p of rosterOf(s, team).sort((a, b) => ovr(b) - ovr(a))) {
        c.appendChild(h('label', { class: 'tgl', style: { padding: '3px 0' } }, h('input', { type: 'checkbox', ...(assets.players.includes(p.id) ? { checked: true } : {}), onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; assets.players = on ? [...assets.players, p.id] : assets.players.filter((x) => x !== p.id); result.textContent = '内容已更改，请重新评估。'; } }),
          h('span', null, `${p.pos} `, h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); ctx.openPlayer(p.id); } }, p.name), ` · ${p.age}岁 · `, ovrBadge(ovr(p)), ` · 潜${p.pot} · ${p.contract ? `${fmtMoney(p.contract.salary)}×${p.contract.years}` : '-'} `, injPill(p))));
      }
      const picks = s.picks.filter((k) => k.owner === team.id).sort((a, b) => a.y - b.y || a.round - b.round);
      c.appendChild(h('h4', null, '选秀权'));
      for (const k of picks) c.appendChild(h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(assets.picks.includes(k.id) ? { checked: true } : {}), onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; assets.picks = on ? [...assets.picks, k.id] : assets.picks.filter((x) => x !== k.id); result.textContent = '内容已更改，请重新评估。'; } }), `${k.y} 第${k.round}轮${k.orig !== team.id ? `（原属 ${s.teams[k.orig].abbr}）` : ''}`));
      return c;
    };
    wrap.appendChild(h('div', { class: 'row', style: { alignItems: 'flex-start' } }, col('我方送出', me, give), col('对方送出', ai, get)));
    wrap.appendChild(result);
    wrap.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } },
      h('button', { class: 'btn', onclick: () => { const r = evaluateTrade(s, aiTid, give, get); result.textContent = r.ok ? '对方愿意接受这笔交易。' : `不行：${r.reason}`; result.className = `hint-box ${r.ok ? 'good' : 'bad'}`; } }, '评估'),
      h('button', { class: 'btn', onclick: () => { const c = counterOffer(s, aiTid, give, get); if (!c) { result.textContent = '对方想不出能让双方都接受的还价。'; return; } give.players = c.players; give.picks = c.picks; result.textContent = '对方提出了还价：他们还想要你再加一份资产（已勾选）。'; draw(); wrap.appendChild(result); } }, '请对方还价'),
      h('button', { class: 'btn primary', onclick: () => { const r = executeTrade(s, aiTid, give, get); if (r.ok) { toast('交易完成'); give.players = []; give.picks = []; get.players = []; get.picks = []; ctx.persist(); ctx.refresh(); } else { result.textContent = `交易失败：${r.reason}`; result.className = 'hint-box bad'; } } }, '提交交易')));
  };
  draw();
  return wrap;
}

export function renderFA(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const me = s.teams[s.user];
  const wrap = h('div', { class: 'grid' });
  const expiring = rosterOf(s, me).filter((p) => (p.contract?.years ?? 9) <= 1);
  if (expiring.length) wrap.appendChild(h('div', { class: 'card', style: { gridColumn: '1 / -1' } }, h('h3', null, s.phase === 'freeagency' ? '合同到期 / 待续约' : '合同即将到期（可提前续约）'), table<Player>([
    { head: '球员', get: (p) => p.name }, { head: '龄', get: (p) => p.age }, { head: '综合', get: (p) => ovrBadge(ovr(p)) }, { head: '合同', get: (p) => `${fmtMoney(p.contract?.salary ?? 0)}×${p.contract?.years}` }, { head: '心理价位', get: (p) => fmtMoney(requiredSalary(s, s.user, { ...p, ask: askFor(p) })) }, { head: '士气', get: (p) => Math.round(p.morale) },
    { head: '', get: (p) => h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); negotiate(ctx, p); } }, '谈续约') },
  ], expiring)));
  const fas = Object.values(s.players).filter((p) => p.tid === -1).sort((a, b) => ovr(b) - ovr(a)).slice(0, 60);
  wrap.appendChild(h('div', { class: 'card', style: { gridColumn: '1 / -1' } }, h('h3', null, `自由球员市场（${fas.length}）`), h('p', { class: 'muted' }, `工资帽 ${fmtMoney(SALARY_CAP)}，你的薪资 ${fmtMoney(payroll(s, me))}。超帽时只能签最低薪（${fmtMoney(MIN_SALARY)}）球员。每个球员的要价会因球队吸引力浮动。`),
    table<Player>([
      { head: '位', get: (p) => p.pos }, { head: '姓名', get: (p) => p.name }, { head: '龄', get: (p) => p.age, sort: (p) => p.age }, { head: '综合', get: (p) => ovrBadge(ovr(p)), sort: (p) => ovr(p) }, { head: '潜力', get: (p) => p.pot, sort: (p) => p.pot },
      { head: '对你要价', get: (p) => fmtMoney(requiredSalary(s, s.user, p)), sort: (p) => requiredSalary(s, s.user, p) }, { head: '性格', get: (p) => p.pers },
      { head: '', get: (p) => h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); signDialog(ctx, p); } }, '签约') },
    ], fas, { onRow: (p) => ctx.openPlayer(p.id) })));
  return wrap;
}

function signDialog(ctx: HubCtx, p: Player) {
  const { s } = ctx;
  const need = requiredSalary(s, s.user, p);
  let sal = need, yrs = p.age < 28 ? 3 : 2;
  const why = canSign(s, s.user, need);
  const body = h('div', null, h('p', null, `${p.name}（${p.pos}，${p.age}岁，综合 ${ovr(p)}）要价 ${fmtMoney(need)}。`), why ? h('p', { class: 'bad' }, why) : null,
    h('div', { class: 'row' }, h('label', null, '年薪（k） ', h('input', { type: 'number', step: '50', value: String(sal), onchange: (e: Event) => { sal = Number((e.target as HTMLInputElement).value); } })), h('label', null, '年限 ', h('select', { onchange: (e: Event) => { yrs = Number((e.target as HTMLSelectElement).value); } }, ...[1, 2, 3, 4, 5].map((y) => h('option', { value: y, ...(y === yrs ? { selected: true } : {}) }, `${y}年`))))));
  modal('签约 · ' + p.name, body, [{ label: '报价', cls: 'primary', fn: () => { const r = signFreeAgent(s, s.user, p.id, sal, yrs); toast(r.ok ? '签约成功' : r.reason ?? '失败', 3500); if (!r.ok) return false; ctx.persist(); ctx.refresh(); return undefined; } }, { label: '取消' }]);
}

export function renderDraft(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const me = s.teams[s.user];
  const wrap = h('div');
  const prospects = Object.values(s.players).filter((p) => p.tid === -2);
  const lvl = me.fin.scout;
  const budget = 6 + 4 * lvl;
  const used = prospects.reduce((a, p) => a + (p.prospect?.scoutPts ?? 0) + (p.prospect?.trial ? 2 : 0), 0);
  const d = s.draft;
  const draw = () => {
    clear(wrap);
    const pr = Object.values(s.players).filter((p) => p.tid === -2);
    const usedNow = pr.reduce((a, p) => a + (p.prospect?.scoutPts ?? 0) + (p.prospect?.trial ? 2 : 0), 0);
    if (d && !d.done) {
      const tid = d.order[d.pickIdx];
      const onClock = tid === s.user;
      wrap.appendChild(h('div', { class: 'card', style: { marginBottom: '10px' } }, h('h3', null, `选秀进行中：第 ${d.pickIdx + 1} 顺位 · ${teamName(s.teams[tid])} ${onClock ? '（轮到你！）' : ''}`),
        h('div', { class: 'row' },
          onClock ? h('button', { class: 'btn primary', onclick: () => { const p = bestAvailable(s, s.user, null); if (p) { makePick(s, p.id); ctx.persist(); draw(); } } }, '让球探推荐的选一人') : null,
          h('button', { class: 'btn', onclick: () => { const rng = rngOf(s); simDraft(s, rng, true); saveRng(s, rng); ctx.persist(); draw(); } }, onClock ? '（跳过我）' : '模拟到我的签位'),
          h('button', { class: 'btn', onclick: () => { const rng = rngOf(s); simDraft(s, rng, false); saveRng(s, rng); ctx.persist(); draw(); } }, '自动完成全部选秀'))));
      if (d.picks.length) wrap.appendChild(h('div', { class: 'card', style: { marginBottom: '10px' } }, h('h4', null, '已选'), table([{ head: '顺位', get: (r) => r.pick }, { head: '球队', get: (r) => s.teams[r.tid].abbr }, { head: '球员', get: (r) => s.players[r.pid].name }, { head: '位', get: (r) => s.players[r.pid].pos }, { head: '综合/潜力', get: (r) => `${ovr(s.players[r.pid])}/${s.players[r.pid].pot}` }], d.picks.slice(-8).reverse())));
      void onClock;
    } else if (d?.done || s.phase !== 'draft') {
      if (d?.done) wrap.appendChild(h('div', { class: 'card', style: { marginBottom: '10px' } }, h('h3', null, '选秀结束'), h('button', { class: 'btn primary', onclick: () => { ctx.go('overview'); } }, '返回总览'), table([{ head: '顺位', get: (r) => r.pick }, { head: '球队', get: (r) => s.teams[r.tid].abbr }, { head: '球员', get: (r) => s.players[r.pid].name }, { head: '位', get: (r) => s.players[r.pid].pos }], d.picks.slice(0, 30))));
    }
    const draftMode = !!d && !d.done && s.phase === 'draft';
    const onClock = draftMode && d!.order[d!.pickIdx] === s.user;
    wrap.appendChild(h('div', { class: 'card' }, h('h3', null, `${s.y} 选秀候选（${pr.length}）`), h('p', { class: 'muted' }, `球探部 Lv${lvl} · 本季球探点 ${usedNow}/${budget}。球探只能看到带误差的区间；给某个人投入更多球探点（或安排试训）会让区间更准，但永远不会完全精确。${s.flags.scoutAll ? '（体验模式：球探全开）' : ''}`),
      table<Player>([
        { head: '#', get: (p) => pr.slice().sort((a, b) => scoutMid(scoutView(s, b, lvl)) - scoutMid(scoutView(s, a, lvl))).indexOf(p) + 1 },
        { head: '位', get: (p) => p.pos }, { head: '姓名', get: (p) => p.name }, { head: '龄', get: (p) => p.age },
        { head: '身高/臂展', get: (p) => `${p.height}/${p.prospect?.combine.reach}` }, { head: '垂直', get: (p) => p.prospect?.combine.vert ?? '' }, { head: '冲刺(s)', get: (p) => p.prospect?.combine.sprint ?? '' },
        { head: '综合(估)', get: (p) => { const v = scoutView(s, p, lvl); return v.exact ? String(v.ovrLo) : `${v.ovrLo}–${v.ovrHi}`; }, sort: (p) => scoutMid(scoutView(s, p, lvl)) },
        { head: '潜力(估)', get: (p) => { const v = scoutView(s, p, lvl); return v.exact ? String(v.potLo) : `${v.potLo}–${v.potHi}`; } },
        { head: '球探', get: (p) => `${p.prospect?.scoutPts ?? 0}${p.prospect?.trial ? '+试训' : ''}` },
        { head: '', get: (p) => h('span', { class: 'row', style: { gap: '4px', flexWrap: 'nowrap' } },
          h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); if (!p.prospect) return; if (usedNow >= budget && !s.flags.scoutAll) { toast('球探点用完了'); return; } if ((p.prospect.scoutPts ?? 0) >= 4) { toast('这名球员的球探投入已达上限'); return; } p.prospect.scoutPts++; ctx.persist(); draw(); } }, '+球探'),
          h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); if (!p.prospect || p.prospect.trial) return; if (usedNow + 2 > budget && !s.flags.scoutAll) { toast('球探点不够（试训要 2 点）'); return; } p.prospect.trial = true; ctx.persist(); draw(); } }, '试训'),
          onClock ? h('button', { class: 'btn small primary', onclick: (e: Event) => { e.stopPropagation(); makePick(s, p.id); ctx.persist(); draw(); } }, '选他') : null) },
      ], pr.slice().sort((a, b) => scoutMid(scoutView(s, b, lvl)) - scoutMid(scoutView(s, a, lvl))), { onRow: (p) => ctx.openPlayer(p.id, { scouted: false }) })));
    if (d?.lottery?.length) wrap.appendChild(h('div', { class: 'card', style: { marginTop: '10px' } }, h('h4', null, '乐透结果（前 14 签）'), h('div', { class: 'row' }, ...d.lottery.slice(0, 14).map((tid, i) => pill(`${i + 1}. ${s.teams[tid].abbr}`, tid === s.user ? 'warn' : '')))));
    // 我的签位
    const mine = s.picks.filter((k) => k.owner === s.user).sort((a, b) => a.y - b.y || a.round - b.round);
    wrap.appendChild(h('div', { class: 'card', style: { marginTop: '10px' } }, h('h4', null, '我拥有的选秀权'), h('div', { class: 'row' }, ...mine.map((k) => pill(`${k.y} R${k.round}${k.orig !== s.user ? ` (${s.teams[k.orig].abbr})` : ''}`)))));
    void used; void kv; void playerCard;
  };
  draw();
  return wrap;
}
