import { h, clear } from './dom';
import type { HubCtx } from './hub';
import { advanceDay, finishDraftPhase, startCamp, startNextSeason, userGameToday, userSeriesToday } from '../core/season';
import { rosterOf, teamName } from '../core/league';
import { ovr } from '../core/player';
import { acceptCareerOffer, askMinutes, canRequestTrade, careerOffers, careerPlayer, careerRank, executeCareerTrade, retireCareer, roleOf, trustLabel, tradeOffers } from '../core/career-day';
import { rngOf } from '../core/season';
import { CAREER_ROLE_LABEL, PHASE_LABEL, TRAIN_LABEL, type CareerOffer, type TrainFocus } from '../core/types';
import { fmtMoney, fmt1, kv, logo, modal, ovrBadge, pill, playerCard, table, toast, bar, ratingColor } from './widgets';
import { RATING_KEYS, RATING_LABEL } from '../core/constants';

/** 生涯模式的界面：只围绕"你这名球员"。比赛、联盟、历史、存档复用经营模式的页面。 */
export function renderCareerOverview(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const c = s.career!; const p = s.players[c.pid];
  if (c.retired) return retiredCard(ctx);
  const t = s.teams[p.tid]; const injured = !!(p.inj && p.inj.games > 0);
  const rank = careerRank(s, p); const role = roleOf(rank);
  const box = h('div', { class: 'grid' });
  box.appendChild(h('div', { class: 'card' }, h('h3', null, `${p.name} · ${p.pos} · ${p.age} 岁`),
    h('div', { class: 'row' }, logo(t, 30), h('b', null, teamName(t)), pill(`#${p.num}`), ovrBadge(ovr(p)), pill(`潜力 ?`), injured ? pill(`${p.inj!.name} ${p.inj!.games}场`, 'red') : null),
    kv('球队地位', CAREER_ROLE_LABEL[role]), kv('教练信任', h('span', null, `${Math.round(c.coachEval)}（${trustLabel(c.coachEval)}）`)), h('div', null, bar(c.coachEval, 100, ratingColor(c.coachEval))),
    kv('目标上场时间', injured ? '伤病缺阵' : `${c.minutesGoal} 分钟/场`), kv('合同', p.contract ? `${fmtMoney(p.contract.salary)} × ${p.contract.years}年` : '-'), kv('士气', `${Math.round(p.morale)}`),
    s.career!.draft ? kv('选秀', `${c.draft!.y} 年第 ${c.draft!.pick} 顺位（${teamName(s.teams[c.draft!.tid])}）`) : null));
  box.appendChild(actionCard(ctx));
  box.appendChild(h('div', { class: 'card' }, h('h3', null, '最近的比赛'), ...(c.log.slice(0, 8).map((l) => h('div', { class: 'news-item' }, l))), c.log.length ? null : h('p', { class: 'muted' }, '还没有比赛记录。')));
  box.appendChild(h('div', { class: 'card' }, h('h3', null, '新闻'), ...(s.news.slice(0, 8).map((n) => h('div', { class: 'news-item' }, h('span', { class: 'muted' }, `${n.y}·${n.day} `), n.text)))));
  return box;
}

function actionCard(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const c = s.career!; const p = s.players[c.pid];
  const card = h('div', { class: 'card' });
  const injured = !!(p.inj && p.inj.games > 0);
  const sim = (label: string, until: () => boolean, cap = 400, cls = '') => h('button', { class: `btn ${cls}`, onclick: () => { let n = 0; ctx.busy(label, () => { if (until() || n++ >= cap) return true; advanceDay(s, false); return until(); }); } }, label);
  const phase = s.phase; const t = s.teams[p.tid];
  if (phase === 'preseason') {
    card.append(h('h3', null, `${s.y} 赛季季前`), h('p', { class: 'muted' }, '在「训练」页设置训练计划和强度；准备好后开始常规赛。'),
      h('button', { class: 'btn primary big', onclick: () => { s.phase = 'regular'; ctx.persist(); ctx.refresh(); } }, '开始常规赛'));
  } else if (phase === 'regular') {
    const g = userGameToday(s); const opp = g ? s.teams[g.h === s.user ? g.a : g.h] : null; const d0 = s.day;
    card.appendChild(h('h3', null, g ? `第 ${s.day + 1} 天：${g.h === s.user ? '主场' : '客场'} ${opp ? teamName(opp) : ''}` : `第 ${s.day + 1} 天`));
    if (opp) card.appendChild(h('div', { class: 'row' }, logo(t, 30), h('b', null, 'VS'), logo(opp, 30), h('span', { class: 'muted' }, `对手战绩 ${opp.rec.w}-${opp.rec.l}`)));
    card.appendChild(h('div', { class: 'row', style: { marginTop: '8px' } },
      injured ? h('span', { class: 'bad' }, '你有伤在身，今天不能上场。') : h('button', { class: 'btn primary big', onclick: () => ctx.launchLive('play') }, '亲自上场（只控制你）'),
      h('button', { class: 'btn big', onclick: () => ctx.busy('模拟中', () => { advanceDay(s, false); return true; }) }, '快速模拟本场')));
    card.appendChild(h('div', { class: 'row', style: { marginTop: '8px' } }, sim('模拟一周', () => s.phase !== 'regular' || s.day >= d0 + 7, 8), sim('模拟到常规赛结束', () => s.phase !== 'regular', 200)));
  } else if (phase === 'playin' || phase === 'playoffs') {
    const u = userSeriesToday(s);
    card.appendChild(h('h3', null, phase === 'playin' ? '附加赛' : '季后赛'));
    if (u) card.appendChild(h('div', { class: 'row' }, injured ? h('span', { class: 'bad' }, '你有伤在身，今天不能上场。') : h('button', { class: 'btn primary big', onclick: () => ctx.launchLive('play') }, '亲自上场'), h('button', { class: 'btn big', onclick: () => ctx.busy('模拟中', () => { advanceDay(s, false); return true; }) }, '快速模拟本场')));
    else card.appendChild(h('p', { class: 'muted' }, '你的球队没有比赛（已出局或未晋级）。'));
    card.appendChild(h('div', { class: 'row', style: { marginTop: '8px' } }, sim('模拟到赛季结束', () => s.phase === 'draft', 60, u ? '' : 'primary')));
  } else if (phase === 'draft') {
    card.append(h('h3', null, `${s.y} 选秀`), h('p', { class: 'muted' }, '赛季结束，选秀由各队自己完成。接下来进入自由市场。'),
      h('button', { class: 'btn primary big', onclick: () => { finishDraftPhase(s); ctx.persist(); ctx.go(p.contract && p.contract.years <= 0 ? 'contract' : 'overview'); } }, '进入休赛期'));
    const sum = s.summaries[s.summaries.length - 1];
    if (sum) card.appendChild(h('div', { class: 'hint-box', style: { marginTop: '8px' } }, h('b', null, `${sum.y} 赛季总结`), h('div', null, `总冠军：${teamName(s.teams[sum.champion])} · MVP：${sum.mvp} · 最佳新秀：${sum.roy ?? '-'}`), h('div', null, `你的球队：${sum.userRec} · ${sum.userResult}`)));
  } else if (phase === 'freeagency') {
    const expiring = !!p.contract && p.contract.years <= 0;
    card.append(h('h3', null, '休赛期'), expiring ? h('p', { class: 'bad' }, '你的合同到期了：去「合同转会」页选一份报价（不选的话，进入训练营时会默认续约）。') : h('p', { class: 'muted' }, '合同还有效。可以在「合同转会」页申请交易。'),
      h('div', { class: 'row' }, expiring ? h('button', { class: 'btn primary', onclick: () => ctx.go('contract') }, '去看报价') : null, h('button', { class: `btn ${expiring ? '' : 'primary'}`, onclick: () => { startCamp(s); ctx.persist(); ctx.refresh(); } }, '进入训练营')));
  } else if (phase === 'camp') {
    const gr = p.growth;
    card.append(h('h3', null, '训练营'), gr ? h('div', null, h('p', null, `这一年你的综合评分 ${gr.delta >= 0 ? '+' : ''}${gr.delta}（年龄 ${gr.age >= 0 ? '+' : ''}${gr.age}，训练 ${gr.train >= 0 ? '+' : ''}${gr.train}，出场 ${gr.play >= 0 ? '+' : ''}${gr.play}，导师 ${gr.mentor >= 0 ? '+' : ''}${gr.mentor}，运气 ${gr.luck >= 0 ? '+' : ''}${gr.luck}）。`), h('p', { class: 'muted' }, '成长按年龄曲线、你的训练计划与强度、上场时间、导师和运气共同决定。')) : '',
      h('button', { class: 'btn primary big', onclick: () => { if (c.retired) { ctx.refresh(); return; } startNextSeason(s); ctx.persist(); ctx.go('overview'); } }, c.retired ? '查看生涯总结' : '开始新赛季'));
  }
  return card;
}

function retiredCard(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const p = s.players[s.career!.pid];
  const tot = p.hist.reduce((a, r) => ({ gp: a.gp + r.gp, pts: a.pts + r.pts * r.gp, reb: a.reb + r.reb * r.gp, ast: a.ast + r.ast * r.gp }), { gp: 0, pts: 0, reb: 0, ast: 0 });
  return h('div', { class: 'card' }, h('h3', null, `${p.name} 的生涯结束了`), h('p', null, `${s.career!.seasons ?? p.hist.length} 个赛季，${tot.gp} 场，场均 ${fmt1(tot.pts / Math.max(1, tot.gp))} 分 ${fmt1(tot.reb / Math.max(1, tot.gp))} 板 ${fmt1(tot.ast / Math.max(1, tot.gp))} 助。`),
    p.awards?.length ? h('p', null, '荣誉：' + p.awards.join('、')) : null, s.hof.some((e) => e.name === p.name) ? h('p', { class: 'good' }, '🏆 入选名人堂！') : h('p', { class: 'muted' }, '没有入选名人堂。'),
    playerCard(s, p), h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => { ctx.app.persist(); ctx.app.go('career'); } }, '新建生涯'), h('button', { class: 'btn', onclick: () => ctx.app.go('title') }, '回主菜单')));
}

export function renderCareerTrain(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const c = s.career!; const p = s.players[c.pid]; if (c.retired) return retiredCard(ctx);
  const mentors = rosterOf(s, s.teams[p.tid]).filter((x) => x.id !== p.id && x.age >= 27 && ovr(x) > ovr(p)).sort((a, b) => ovr(b) - ovr(a)).slice(0, 5);
  const INT: [string, string, string][] = [['light', '轻量', '成长 ×0.55，受伤风险 ×0.8'], ['normal', '正常', '成长 ×1，正常风险'], ['heavy', '加练', '成长 ×1.5，受伤风险 ×1.35']];
  const opts = (Object.keys(TRAIN_LABEL) as TrainFocus[]);
  return h('div', { class: 'grid' },
    h('div', { class: 'card' }, h('h3', null, '训练计划'), h('p', { class: 'muted' }, '训练在每年训练营结算。专项训练让对应能力成长更快，「均衡」几乎没有额外加成。'),
      h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, ...opts.map((k) => h('button', { class: `chip ${p.train === k ? 'on' : ''}`, onclick: () => { p.train = k; ctx.persist(); ctx.refresh(); } }, TRAIN_LABEL[k]))),
      h('h4', null, '训练强度'), h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, ...INT.map(([k, t, tip]) => h('button', { class: `chip ${(c.intensity ?? 'normal') === k ? 'on' : ''}`, title: tip, onclick: () => { c.intensity = k as 'light' | 'normal' | 'heavy'; ctx.persist(); ctx.refresh(); } }, t))),
      h('p', { class: 'muted' }, INT.find((x) => x[0] === (c.intensity ?? 'normal'))![2]),
      h('h4', null, '导师'), p.mentor ? h('p', null, `当前导师：${s.players[p.mentor]?.name ?? '-'}（每年额外 +0.5 成长，球商成长更快）`) : h('p', { class: 'muted' }, '还没有导师。找一名同队的老将带你。'),
      h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, ...mentors.map((m) => h('button', { class: `chip ${p.mentor === m.id ? 'on' : ''}`, onclick: () => { p.mentor = p.mentor === m.id ? undefined : m.id; ctx.persist(); ctx.refresh(); } }, `${m.name} ${m.pos} ${m.age}岁 综合${ovr(m)}`)), mentors.length ? null : h('span', { class: 'muted' }, '队里暂时没有比你强的老将。'))),
    h('div', { class: 'card' }, h('h3', null, '你的能力'), ...RATING_KEYS.map((k) => h('div', { class: 'rating' }, h('span', { class: 'muted' }, RATING_LABEL[k]), bar(p.r[k], 100, ratingColor(p.r[k])), h('b', { style: { color: ratingColor(p.r[k]) } }, String(p.r[k])))),
      p.growth ? h('p', { class: 'muted' }, `上一年成长 ${p.growth.delta >= 0 ? '+' : ''}${p.growth.delta}：年龄 ${p.growth.age} / 训练 ${p.growth.train} / 出场 ${p.growth.play} / 导师 ${p.growth.mentor} / 运气 ${p.growth.luck}`) : null));
}

export function renderCareerStats(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const p = s.players[s.career!.pid];
  return h('div', { class: 'card' }, playerCard(s, p, { scouted: false }));
}

export function renderCareerTeam(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const c = s.career!; const p = s.players[c.pid]; if (p.tid < 0) return h('div', { class: 'card' }, '没有球队。');
  const t = s.teams[p.tid]; const ps = rosterOf(s, t).sort((a, b) => ovr(b) - ovr(a));
  return h('div', { class: 'card' }, h('h3', null, `${teamName(t)} 阵容`), table([
    { head: '#', get: (x) => String(ps.indexOf(x) + 1) }, { head: '球员', get: (x) => (x.id === p.id ? `${x.name}（你）` : x.name) }, { head: '位置', get: (x) => x.pos }, { head: '年龄', get: (x) => x.age },
    { head: '综合', get: (x) => ovrBadge(ovr(x)) }, { head: '首发', get: (x) => (t.lineup.includes(x.id) ? '●' : '') }, { head: '场均分钟', get: (x) => (x.st.gp ? fmt1(x.st.min / x.st.gp) : '-') }, { head: '场均分', get: (x) => (x.st.gp ? fmt1(x.st.pts / x.st.gp) : '-') },
    { head: '合同', get: (x) => (x.contract ? `${fmtMoney(x.contract.salary)}×${x.contract.years}` : '-') },
  ], ps, { rowCls: (x) => (x.id === p.id ? 'me' : '') }));
}

export function renderCareerContract(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const c = s.career!; const p = s.players[c.pid]; if (c.retired) return retiredCard(ctx);
  const wrap = h('div', { class: 'grid' });
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '合同与出场时间'), kv('当前合同', p.contract ? `${fmtMoney(p.contract.salary)} × ${p.contract.years} 年` : '-'), kv('球队', teamName(s.teams[p.tid])),
    kv('教练信任', `${Math.round(c.coachEval)}（${trustLabel(c.coachEval)}）`), kv('目标上场时间', `${c.minutesGoal} 分钟`),
    h('div', { class: 'row', style: { marginTop: '8px', flexWrap: 'wrap' } },
      h('button', { class: 'btn', onclick: () => { const m = askMinutes(s); ctx.persist(); toast(m, 4200); ctx.refresh(); } }, '向教练要出场时间'),
      h('button', { class: 'btn', onclick: () => tradeFlow(ctx) }, '申请交易'),
      h('button', { class: 'btn danger', onclick: () => modal('宣布退役？', h('p', null, `${p.name} 将结束生涯，无法恢复。`), [{ label: '退役', cls: 'danger', fn: () => { retireCareer(s, rngOf(s)); ctx.persist(); ctx.refresh(); } }, { label: '再想想' }]) }, '退役')),
    h('p', { class: 'muted' }, '信任低、出场少时可以申请交易；是主力或核心则球队不会放人。')));
  if (p.contract && p.contract.years <= 0 && (s.phase === 'freeagency' || s.phase === 'camp')) {
    const offers = careerOffers(s);
    wrap.appendChild(h('div', { class: 'card', style: { gridColumn: '1 / -1' } }, h('h3', null, '合同到期：选择一份报价'),
      table<CareerOffer>([{ head: '球队', get: (o) => h('span', null, logo(s.teams[o.tid], 18), ' ', teamName(s.teams[o.tid]), o.tid === p.tid ? '（现球队）' : '') }, { head: '年薪', get: (o) => fmtMoney(o.salary) }, { head: '年限', get: (o) => `${o.years} 年` }, { head: '预计地位', get: (o) => CAREER_ROLE_LABEL[o.role] }, { head: '说明', get: (o) => o.note },
        { head: '', get: (o) => h('button', { class: 'btn small primary', onclick: () => { const i = offers.indexOf(o); const m = acceptCareerOffer(s, i); if (m) toast(m); ctx.persist(); ctx.refresh(); } }, '签约') }], offers)));
  }
  return wrap;
}

function tradeFlow(ctx: HubCtx) {
  const { s } = ctx; const why = canRequestTrade(s);
  if (why) { modal('现在不能交易', h('p', null, why), [{ label: '知道了' }]); return; }
  const offers = tradeOffers(s);
  if (!offers.length) { modal('没有球队想要你', h('p', null, '现在没有球队愿意接收你。提升实力或换个时间再试。'), [{ label: '知道了' }]); return; }
  const close = modal('交易方案（选一个，或不动）', h('div', null, ...offers.map((o) => h('div', { class: 'card', style: { marginBottom: '6px' } }, h('div', { class: 'row' }, logo(s.teams[o.tid], 24), h('b', null, teamName(s.teams[o.tid])), pill(CAREER_ROLE_LABEL[o.role])), h('p', { class: 'muted' }, o.note),
    h('button', { class: 'btn primary', onclick: () => { close(); executeCareerTrade(s, o.tid); ctx.persist(); toast(`已交易到 ${teamName(s.teams[o.tid])}`); ctx.refresh(); } }, '同意交易')))), [{ label: '算了' }]);
}
void clear; void advanceDay; void PHASE_LABEL; void careerPlayer;
