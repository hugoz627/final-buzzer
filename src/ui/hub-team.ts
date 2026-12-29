import { h, clear } from './dom';
import type { HubCtx } from './hub';
import { autoLineup, payroll, rosterOf } from '../core/league';
import { ovr } from '../core/player';
import { TRAIN_LABEL, type Player, type TrainFocus } from '../core/types';
import { SALARY_CAP, TAX_LINE, ROSTER_MAX } from '../core/constants';
import { arenaCapacity, attendance, staffCost, ticketRevenuePerGame, upgradeCost, OWNER_GOAL_LABEL } from '../core/finance';
import { askFor, releasePlayer, reSign, requiredSalary } from '../core/market';
import { fmt1, fmtMoney, injPill, kv, modal, ovrBadge, pill, playerCard, table, toast, bar } from './widgets';

export function renderRoster(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const t = s.teams[s.user];
  const wrap = h('div', { class: 'card' });
  const ps = rosterOf(s, t).sort((a, b) => ovr(b) - ovr(a));
  const pay = payroll(s, t);
  wrap.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } },
    h('b', null, `阵容 ${ps.length}/${ROSTER_MAX}`), pill(`薪资 ${fmtMoney(pay)}`, pay > TAX_LINE ? 'red' : pay > SALARY_CAP ? 'warn' : ''),
    h('button', { class: 'btn small', onclick: () => { t.lineup = autoLineup(t, s.players); ctx.persist(); ctx.refresh(); } }, '自动首发')));
  wrap.appendChild(table<Player>([
    { head: '首发', get: (p) => (t.lineup.includes(p.id) ? '★' : ''), cls: 'c' },
    { head: '位', get: (p) => p.pos, sort: (p) => ['PG', 'SG', 'SF', 'PF', 'C'].indexOf(p.pos) },
    { head: '姓名', get: (p) => h('span', null, p.name, ' ', injPill(p)) },
    { head: '龄', get: (p) => p.age, sort: (p) => p.age },
    { head: '综合', get: (p) => ovrBadge(ovr(p)), sort: (p) => ovr(p) },
    { head: '潜力', get: (p) => p.pot, sort: (p) => p.pot },
    { head: '合同', get: (p) => (p.contract ? `${fmtMoney(p.contract.salary)}×${p.contract.years}` : '-'), sort: (p) => p.contract?.salary ?? 0 },
    { head: '士气', get: (p) => Math.round(p.morale), sort: (p) => p.morale },
    { head: '场均', get: (p) => (p.st.gp ? `${fmt1(p.st.pts / p.st.gp)}分 ${fmt1(p.st.min / p.st.gp)}′` : '-') },
    { head: '成长', get: (p) => (p.growth ? `${p.growth.delta >= 0 ? '+' : ''}${p.growth.delta}` : '') },
  ], ps, { onRow: (p) => openPlayer(ctx, p) }));
  return wrap;
}

function openPlayer(ctx: HubCtx, p: Player) {
  const { s } = ctx; const t = s.teams[s.user];
  const body = h('div');
  body.appendChild(playerCard(s, p));
  const ctl = h('div', { class: 'row', style: { marginTop: '10px' } });
  ctl.append(
    h('label', null, '训练计划 ', h('select', { onchange: (e: Event) => { p.train = (e.target as HTMLSelectElement).value as TrainFocus; ctx.persist(); } }, ...(Object.keys(TRAIN_LABEL) as TrainFocus[]).map((k) => h('option', { value: k, ...(p.train === k ? { selected: true } : {}) }, TRAIN_LABEL[k])))),
    h('label', null, '出场目标(分钟) ', h('input', { type: 'number', min: '0', max: '40', style: { width: '64px' }, value: String(t.minutes[p.id] ?? ''), placeholder: '自动', onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v === '') delete t.minutes[p.id]; else t.minutes[p.id] = Math.max(0, Math.min(40, Number(v))); ctx.persist(); } })));
  const mentors = rosterOf(s, t).filter((x) => x.age >= 28 && x.id !== p.id);
  if (p.age <= 23 && mentors.length) ctl.append(h('label', null, '导师 ', h('select', { onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; p.mentor = v || undefined; ctx.persist(); } }, h('option', { value: '' }, '无'), ...mentors.map((m) => h('option', { value: m.id, ...(p.mentor === m.id ? { selected: true } : {}) }, `${m.name}（球商${m.r.iq}）`)))));
  body.appendChild(ctl);
  const btns: { label: string; cls?: string; fn?: () => void | false }[] = [];
  if (s.phase === 'freeagency' || s.phase === 'regular' || s.phase === 'preseason' || s.phase === 'camp') {
    if ((p.contract?.years ?? 9) <= 1) btns.push({ label: '续约谈判', fn: () => { setTimeout(() => negotiate(ctx, p), 0); } });
  }
  btns.push({ label: '裁掉', cls: 'danger', fn: () => { modal('确认裁掉？', h('p', null, `${p.name} 的剩余合同将补偿约 35%。`), [{ label: '裁掉', cls: 'danger', fn: () => { const r = releasePlayer(s, p.id); toast(r.ok ? '已裁掉' : r.reason ?? ''); ctx.persist(); ctx.refresh(); } }, { label: '取消' }]); } });
  btns.push({ label: '关闭' });
  modal(p.name, body, btns);
}

export function negotiate(ctx: HubCtx, p: Player) {
  const { s } = ctx;
  const need = requiredSalary(s, s.user, { ...p, ask: askFor(p) });
  let sal = need; let yrs = 3;
  const out = h('div');
  const draw = () => { clear(out); out.append(h('p', null, `${p.name}（综合 ${ovr(p)}，${p.age} 岁，士气 ${Math.round(p.morale)}）的心理价位约 ${fmtMoney(need)}。`),
    h('div', { class: 'row' }, h('label', null, '年薪（k） ', h('input', { type: 'number', value: String(sal), step: '50', min: '1500', onchange: (e: Event) => { sal = Number((e.target as HTMLInputElement).value); } })), h('label', null, '年限 ', h('select', { onchange: (e: Event) => { yrs = Number((e.target as HTMLSelectElement).value); } }, ...[1, 2, 3, 4, 5].map((y) => h('option', { value: y, ...(y === yrs ? { selected: true } : {}) }, `${y}年`)))))); };
  draw();
  modal('续约 · ' + p.name, out, [{ label: '提出报价', cls: 'primary', fn: () => { const r = reSign(s, p.id, sal, yrs); toast(r.ok ? '续约成功' : r.reason ?? '失败', 3500); if (r.ok) { ctx.persist(); ctx.refresh(); } else return false; } }, { label: '取消' }]);
}

export function renderTactics(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const t = s.teams[s.user];
  const wrap = h('div', { class: 'grid' });
  const ps = rosterOf(s, t).sort((a, b) => ovr(b) - ovr(a));
  const lineCard = h('div', { class: 'card' });
  const drawLine = () => {
    clear(lineCard); lineCard.appendChild(h('h3', null, '首发五人'));
    const ids = new Set(t.lineup);
    lineCard.appendChild(h('p', { class: 'muted' }, '点击球员加入/移出首发（必须 5 人）。'));
    for (const p of ps) {
      lineCard.appendChild(h('div', { class: `prow ${ids.has(p.id) ? 'sel' : ''}`, style: { gridTemplateColumns: '30px 1fr 30px 70px' }, onclick: () => {
        if (p.inj) { toast('受伤球员不能首发'); return; }
        if (ids.has(p.id)) t.lineup = t.lineup.filter((x) => x !== p.id); else if (t.lineup.length < 5) t.lineup.push(p.id); else { toast('首发已满 5 人，先移出一人'); return; }
        ctx.persist(); drawLine();
      } }, h('span', { class: 'pos' }, p.pos), h('span', null, p.name, ' ', injPill(p)), ovrBadge(ovr(p)), h('span', { class: 'muted' }, ids.has(p.id) ? '首发' : '板凳')));
    }
    if (t.lineup.length !== 5) lineCard.appendChild(h('p', { class: 'bad' }, `当前首发 ${t.lineup.length} 人，比赛会自动补足。`));
  };
  drawLine(); wrap.appendChild(lineCard);
  const tac = t.tactics;
  const sl = (label: string, key: 'pace' | 'threeRate' | 'usageBias', lo: string, hi: string) => h('div', { style: { marginBottom: '10px' } }, h('div', { class: 'row' }, h('b', null, label), h('span', { class: 'muted' }, `${lo} ← → ${hi}`)),
    h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(tac[key]), style: { width: '100%' }, oninput: (e: Event) => { tac[key] = Number((e.target as HTMLInputElement).value); }, onchange: () => ctx.persist() }));
  const seg = (label: string, key: 'offense' | 'defense', opts: [string, string][]) => h('div', { style: { marginBottom: '10px' } }, h('b', null, label), h('div', { class: 'row', style: { marginTop: '4px' } }, ...opts.map(([v, tx]) => h('button', { class: `chip ${tac[key] === v ? 'on' : ''}`, onclick: () => { (tac as unknown as Record<string, string>)[key] = v; ctx.persist(); ctx.refresh(); } }, tx))));
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '战术'), sl('节奏', 'pace', '慢', '快'), sl('三分倾向', 'threeRate', '少投', '多投'), sl('球权向核心倾斜', 'usageBias', '均分', '集中'),
    seg('进攻体系', 'offense', [['balanced', '均衡'], ['perimeter', '外线'], ['inside', '内线'], ['pnr', '挡拆']]), seg('防守体系', 'defense', [['man', '盯人'], ['zone', '联防 2-3'], ['press', '全场紧逼']]),
    h('p', { class: 'muted' }, '战术同时影响快速模拟与实时比赛；比赛中也可以暂停调整。紧逼更容易造成失误，但消耗更多体力。')));
  return wrap;
}

export function renderFinance(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const t = s.teams[s.user];
  const wrap = h('div', { class: 'grid' });
  const pay = payroll(s, t);
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '收支'),
    kv('现金', fmtMoney(t.fin.cash)), kv('本季收入（累计）', fmtMoney(t.fin.rev)), kv('本季支出（累计）', fmtMoney(t.fin.exp)), kv('上季盈亏', fmtMoney(t.fin.lastProfit)),
    kv('球员薪资', fmtMoney(pay)), kv('工资帽 / 奢侈税线', `${fmtMoney(SALARY_CAP)} / ${fmtMoney(TAX_LINE)}`), kv('奢侈税（预计）', fmtMoney(Math.max(0, pay - TAX_LINE) * 1.5)),
    kv('教练组+球探+球馆维护', fmtMoney(staffCost(t))), kv('每场主场门票收入', fmtMoney(ticketRevenuePerGame(t))), kv('预计上座率', `${(attendance(t) * 100).toFixed(0)}%（容量 ${arenaCapacity(t)}）`),
    kv('球迷热度', Math.round(t.fin.fans))));
  const price = h('div', { class: 'card' }, h('h3', null, '票价'), h('p', { class: 'muted' }, '票价越高单张收入越高，但上座率和球迷热度会下降。'),
    h('div', { class: 'row' }, h('input', { type: 'range', min: '25', max: '110', step: '1', value: String(t.fin.ticket), style: { flex: 1 }, oninput: (e: Event) => { t.fin.ticket = Number((e.target as HTMLInputElement).value); lab.textContent = `${t.fin.ticket}`; }, onchange: () => { ctx.persist(); ctx.refresh(); } }), h('b', { id: 'tp' }, '')));
  const lab = price.querySelector('#tp') as HTMLElement; lab.textContent = `${t.fin.ticket}`;
  wrap.appendChild(price);
  const up = (label: string, key: 'arena' | 'coach' | 'scout', desc: string) => {
    const lv = t.fin[key]; const cost = upgradeCost(lv);
    return h('div', { class: 'kv' }, h('span', null, h('b', null, `${label} Lv${lv}`), h('div', { class: 'muted', style: { fontSize: '12px' } }, desc)),
      h('button', { class: 'btn small', ...(lv >= 5 ? { disabled: true } : {}), onclick: () => { if (!s.flags.godFinance && t.fin.cash < cost) { toast('资金不足'); return; } if (!s.flags.godFinance) t.fin.cash -= cost; t.fin[key]++; ctx.persist(); ctx.refresh(); } }, lv >= 5 ? '满级' : `升级 ${fmtMoney(cost)}`));
  };
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '设施与班底'), up('球馆', 'arena', '容量与球迷热度 +，维护费 +'), up('教练组', 'coach', '球员成长 +，战术执行 +'), up('球探部', 'scout', '选秀评估误差 −'),
    h('p', { class: 'muted' }, '升级需要现金；设施会提高每年的固定支出。')));
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '老板'), kv('目标', OWNER_GOAL_LABEL[t.owner.goal]), kv('信任', `${Math.round(t.owner.trust)}/100`), bar(t.owner.trust, 100, t.owner.trust > 50 ? 'var(--good)' : 'var(--bad)'),
    h('p', { class: 'muted' }, s.mode === 'experience' ? '体验模式不会被解雇。' : s.settings.fired ? '信任降到 15 以下，老板会解雇你。' : '解雇已关闭。')));
  return wrap;
}
void playerCard;
