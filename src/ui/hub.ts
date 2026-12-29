import { h, clear } from './dom';
import type { App } from './app';
import { OWNER_GOAL_LABEL } from '../core/finance';
import { payroll, rosterOf, teamName } from '../core/league';
import { PHASE_LABEL, type GameSave, type Player, type SchedGame, type Team } from '../core/types';
import { ovr } from '../core/player';
import { SALARY_CAP, TAX_LINE } from '../core/constants';
import { mountHubStage, type HubFrameSpec, type HubStageHandle } from './hubstage';
import { advanceDay, finishDay, finishDraftPhase, rngOf, rosterIssues, standings, startCamp, startNextSeason, userGameToday, userSeriesToday, saveRng } from '../core/season';
import { applyEventChoice } from '../core/events';
import { createLive, type LiveGame } from '../core/live/engine';
import { boxFromLive, liveTeamIn } from '../core/match';
import { mountPlay } from './screens/play';
import { fmtMoney, kv, logo, modal, playerCard, pill, table, toast } from './widgets';
import { renderRoster, renderTactics, renderFinance } from './hub-team';
import { renderSchedule, renderHistory } from './hub-league';
import { renderTrade, renderFA, renderDraft } from './hub-market';
import { renderExperience } from './hub-exp';
import { renderSystem } from './hub-system';
import { renderCareerContract, renderCareerOverview, renderCareerStats, renderCareerTeam, renderCareerTrain } from './hub-career';
import { autoFillUser, faDay } from '../core/market';
import { jumpTo } from '../core/experience';

export interface HubCtx {
  app: App; s: GameSave; refresh(): void; go(tab: string): void; persist(): void;
  busy(label: string, step: () => boolean, done?: () => void): void;
  openPlayer(pid: string, opts?: { scouted?: boolean }): void;
  launchLive(mode: 'play' | 'coach'): void;
}
export const CAREER_TABS: [string, string][] = [['overview', '生涯'], ['train', '训练'], ['stats', '数据'], ['contract', '合同转会'], ['team', '球队'], ['schedule', '赛程排名'], ['history', '历史'], ['system', '存档']];
export const TABS: [string, string][] = [['overview', '总览'], ['roster', '阵容'], ['tactics', '战术'], ['schedule', '赛程排名'], ['trade', '交易'], ['fa', '自由市场'], ['draft', '选秀'], ['finance', '财务'], ['history', '历史'], ['system', '存档']];

export function renderHub(app: App) {
  const s = app.save as GameSave;
  let tab = (app as unknown as { _tab?: string })._tab ?? 'overview';
  const root = h('div', { class: 'hub' });
  const canvas = h('canvas', { class: 'hub-stage' }) as HTMLCanvasElement;
  const main = h('div', { class: 'hub-main' });
  const head = h('div', { class: 'hub-head' });
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const body = h('div', { class: 'hub-body' });
  main.append(head, tabs, body);
  root.append(canvas, main);
  app.root.appendChild(root);

  // 3D 主场大厅背景：用当前阵容里能力最高的球员当常驻人像，切 tab 不重建，只换镜头构图
  const t0 = s.teams[s.user];
  const roster0 = rosterOf(s, t0).filter((p) => !p.inj || p.inj.games <= 0);
  const byOvr0 = [...roster0].sort((a, b) => ovr(b) - ovr(a));
  const star0 = byOvr0[0];
  let hubStage: HubStageHandle | null = null;
  // 总览用较近的半身构图当门面；其余都是表格/列表为主的页面，人像必须收到不挡数据的远景——
  // 阵容页原先用样张那套近景人像，实测在真实的全列数据表上方会把行文字糊住（截图里号码"47"
  // 整个盖住好几行），表格宽度和样张那套简化列表完全不是一个量级，不能照搬近景构图。
  const frameResolver = (aspect: number): HubFrameSpec => (tab === 'overview' ? { mode: 'half', sideBias: aspect < 0.9 ? 0 : -1 }
    : { mode: 'full', sideBias: 1 });
  // 中低画质（含手机默认档）退回静态背景：经营页会连续两次建 3D 场景（先大厅、进比赛前再建一次），
  // 软件渲染下两次 shader 编译叠在一起很容易把加载时间顶到十几秒以上，拖慢的是经营功能而不是比赛体验，
  // 所以只在高画质时才挂常驻人像，中低画质用 CSS 静态背景（见 styles.css 的 .hub 渐变兜底）。
  if (star0 && app.prefs.quality === 'high') {
    const mates0: [Player, Player] = [byOvr0[1] ?? star0, byOvr0[2] ?? star0];
    hubStage = mountHubStage(canvas, app, { colors: t0.colors, short: t0.abbr, star: star0, mates: mates0 }, frameResolver);
  }
  (window as unknown as { __hubDispose?: () => void }).__hubDispose = () => hubStage?.dispose();

  const ctx: HubCtx = {
    app, s,
    refresh: () => draw(),
    go: (t) => { tab = t; (app as unknown as { _tab?: string })._tab = t; draw(); },
    persist: () => app.persist(),
    busy(label, step, done) {
      const bg = h('div', { class: 'modal-bg' }, h('div', { class: 'card' }, h('h3', null, label), h('p', { class: 'muted' }, '请稍候……')));
      document.body.appendChild(bg);
      let n = 0;
      const tick = () => {
        const t0 = performance.now();
        try {
          while (performance.now() - t0 < 40) { if (step() || n++ > 5000) { bg.remove(); app.persist(); done?.(); draw(); return; } }
        } catch (e) { bg.remove(); toast(`出错：${(e as Error).message}`, 5000); console.error(e); draw(); return; }
        setTimeout(tick, 0);
      };
      setTimeout(tick, 10);
    },
    openPlayer(pid, opts) { const p = s.players[pid]; if (p) modal(p.name, playerCard(s, p, opts), [{ label: '关闭' }]); },
    launchLive: (mode) => launchLive(ctx, mode),
  };

  function draw() {
    clear(head); clear(tabs); clear(body);
    const t = s.teams[s.user];
    const pay = payroll(s, t);
    if (s.career) {
      const cp = s.players[s.career.pid];
      head.append(
        h('button', { class: 'btn small', onclick: () => { app.persist(); app.go('title'); } }, '☰ 主菜单'),
        h('span', { class: 'tm-badge', style: { background: t.colors[0] } }),
        h('div', null, h('b', { style: { fontSize: '17px' } }, `${cp.name} · ${teamName(t)}`), h('div', { class: 'muted', style: { fontSize: '12px' } }, `${s.y} 赛季 · ${PHASE_LABEL[s.phase]}${s.phase === 'regular' ? ` 第 ${Math.min(s.day + 1, seasonLenOf(s))} 天` : ''} · 生涯模式`)),
        h('span', { class: 'pill' }, `战绩 ${t.rec.w}-${t.rec.l}`), h('span', { class: 'pill' }, `教练信任 ${Math.round(s.career.coachEval)}`), h('span', { class: 'pill' }, cp.contract ? `合同 ${fmtMoney(cp.contract.salary)} × ${cp.contract.years}年` : '无合同'), h('span', { class: 'grow' }));
    } else head.append(
      h('button', { class: 'btn small', onclick: () => { app.persist(); app.go('title'); } }, '☰ 主菜单'),      h('span', { class: 'tm-badge', style: { background: t.colors[0] } }),
      h('div', null, h('b', { style: { fontSize: '17px' } }, teamName(t)), h('div', { class: 'muted', style: { fontSize: '12px' } }, `${s.y} 赛季 · ${PHASE_LABEL[s.phase]}${s.phase === 'regular' ? ` 第 ${Math.min(s.day + 1, s.sched.length ? seasonLenOf(s) : 0)}/${seasonLenOf(s)} 天` : ''}`)),
      h('span', { class: 'pill' }, `战绩 ${t.rec.w}-${t.rec.l}`),
      h('span', { class: `pill ${pay > TAX_LINE ? 'red' : pay > SALARY_CAP ? 'warn' : ''}`, title: `工资帽 ${fmtMoney(SALARY_CAP)}，奢侈税线 ${fmtMoney(TAX_LINE)}` }, `薪资 ${fmtMoney(pay)} / 帽 ${fmtMoney(SALARY_CAP)}`),
      h('span', { class: 'pill' }, `资金 ${fmtMoney(t.fin.cash)}`),
      h('span', { class: 'badge-exp', style: { display: s.mode === 'experience' ? '' : 'none' } }, '体验模式'),
      h('span', { class: 'grow' }));
    const list = s.career ? CAREER_TABS : s.mode === 'experience' ? [...TABS.slice(0, 9), ['exp', '体验'] as [string, string], TABS[9]] : TABS;
    for (const [k, label] of list) tabs.appendChild(h('div', { class: `tab ${tab === k ? 'on' : ''}`, role: 'tab', onclick: () => ctx.go(k) }, label));
    const view = s.career ? ({ overview: renderCareerOverview, train: renderCareerTrain, stats: renderCareerStats, contract: renderCareerContract, team: renderCareerTeam, schedule: renderSchedule, history: renderHistory, system: renderSystem } as Record<string, (c: HubCtx) => HTMLElement>)[tab] ?? renderCareerOverview : { overview: renderOverview, roster: renderRoster, tactics: renderTactics, schedule: renderSchedule, trade: renderTrade, fa: renderFA, draft: renderDraft, finance: renderFinance, history: renderHistory, system: renderSystem, exp: renderExperience }[tab] ?? renderOverview;
    body.appendChild(view(ctx));
    hubStage?.setResolver(frameResolver);
    app.expBar();
  }
  draw();
}

const seasonLenOf = (s: GameSave) => ({ short: 22, standard: 58, full: 82 })[s.settings.seasonLength];

// ============ 总览 ============
function renderOverview(ctx: HubCtx): HTMLElement {
  const { s, app } = ctx;
  const t = s.teams[s.user];
  const box = h('div', { class: 'grid' });
  const star = [...rosterOf(s, t).filter((p) => !p.inj || p.inj.games <= 0)].sort((a, b) => ovr(b) - ovr(a))[0];
  if (star) box.appendChild(h('div', { class: 'card hero-id', style: { gridColumn: '1 / -1' } },
    h('div', { class: 'tag' }, '当家球星'), h('h2', null, star.name), h('div', { class: 'sub' }, `${star.pos} · ${star.height}cm · 综合 ${ovr(star)}`)));
  box.appendChild(actionCard(ctx));
  // 事件
  if (s.events.length) {
    box.appendChild(h('div', { class: 'card' }, h('h3', null, `更衣室事件（${s.events.length}）`), ...s.events.map((ev) => h('div', { style: { marginBottom: '12px' } },
      h('b', null, ev.title), h('p', { class: 'muted' }, ev.body),
      h('div', { class: 'col', style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, ...ev.options.map((o) => h('button', { class: 'btn', title: o.hint, onclick: () => { const m = applyEventChoice(s, ev.id, o.id); ctx.persist(); toast(m || '已处理'); ctx.refresh(); } }, h('b', null, o.label), h('div', { class: 'muted', style: { fontSize: '12px' } }, o.hint))))))));
  }
  // 老板与球队状态
  box.appendChild(h('div', { class: 'card' }, h('h3', null, '球队状态'),
    kv('老板目标', OWNER_GOAL_LABEL[t.owner.goal]), kv('老板信任', `${Math.round(t.owner.trust)}/100`), kv('球迷热度', `${Math.round(t.fin.fans)}`),
    kv('教练评级', `${t.coachRating}`), kv('近 10 场', `${t.rec.last10.filter((x) => x).length} 胜 ${t.rec.last10.filter((x) => !x).length} 负`), kv('连胜/连败', t.rec.streak >= 0 ? `${t.rec.streak} 连胜` : `${-t.rec.streak} 连败`),
    kv('上季盈亏', fmtMoney(t.fin.lastProfit)),
    (() => { const inj = rosterOf(s, t).filter((p) => p.inj); return inj.length ? h('div', { style: { marginTop: '6px' } }, h('b', null, '伤病：'), ...inj.map((p) => h('div', { class: 'muted' }, `${p.name} · ${p.inj!.name} · ${p.inj!.games} 场`))) : h('div', { class: 'muted' }, '无伤病'); })()));
  // 排名
  const conf = standings(s, t.conf).slice(0, 8);
  box.appendChild(h('div', { class: 'card' }, h('h3', null, t.conf === 0 ? '东部排名' : '西部排名'), table<Team>([
    { head: '#', get: (r) => String(conf.indexOf(r) + 1) }, { head: '球队', get: (r) => h('span', null, logo(r, 18), ' ', teamName(r)) }, { head: '胜', get: (r) => r.rec.w }, { head: '负', get: (r) => r.rec.l },
  ], conf, { rowCls: (r) => (r.id === t.id ? 'me' : '') })));
  box.appendChild(h('div', { class: 'card' }, h('h3', null, '新闻'), ...(s.news.slice(0, 10).map((n) => h('div', { class: 'news-item' }, h('span', { class: 'muted' }, `${n.y}·${n.day} `), n.text))), s.news.length ? null : h('p', { class: 'muted' }, '暂无')));
  void app;
  return box;
}

function actionCard(ctx: HubCtx): HTMLElement {
  const { s } = ctx;
  const t = s.teams[s.user];
  const card = h('div', { class: 'card', style: { gridColumn: '1 / -1' } });
  const sim = (label: string, until: () => boolean, cap = 400, cls = '') => h('button', { class: `btn ${cls}`, onclick: () => {
    let n = 0;
    ctx.busy(label, () => { if (until() || n++ >= cap) return true; advanceDay(s, false); return until(); });
  } }, label);
  const phase = s.phase;
  const userGame = userGameToday(s);
  const issues = rosterIssues(s);
  if (phase === 'preseason') {
    card.append(h('h3', null, `${s.y} 赛季季前`), h('p', { class: 'muted' }, '检查阵容、首发、战术和训练计划；准备好后开始常规赛。'),
      h('button', { class: 'btn primary big', onclick: () => { if (issues.length) { toast(issues[0]); return; } s.phase = 'regular'; ctx.persist(); ctx.refresh(); } }, '开始常规赛'));
    if (issues.length) card.appendChild(h('p', { class: 'bad' }, issues.join(' ')));
  } else if (phase === 'regular') {
    const g = userGame;
    const opp = g ? s.teams[g.h === s.user ? g.a : g.h] : null;
    card.appendChild(h('h3', null, g ? `第 ${s.day + 1} 天：${g.h === s.user ? '主场' : '客场'} ${opp ? teamName(opp) : ''}` : `第 ${s.day + 1} 天`));
    if (opp) card.appendChild(h('div', { class: 'row' }, logo(t, 34), h('b', null, 'VS'), logo(opp, 34), h('span', { class: 'muted' }, `对手战绩 ${opp.rec.w}-${opp.rec.l} · ${opp.strategy === 'contend' ? '争冠' : opp.strategy === 'rebuild' ? '重建' : '中游'}`)));
    card.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } },
      h('button', { class: 'btn primary big', onclick: () => ctx.launchLive('play') }, '亲自上场'),
      h('button', { class: 'btn big', onclick: () => ctx.launchLive('coach') }, '场边执教'),
      h('button', { class: 'btn big', onclick: () => ctx.busy('模拟中', () => { advanceDay(s, false); return true; }) }, '快速模拟本场')));
    const d0 = s.day;
    card.appendChild(h('div', { class: 'row', style: { marginTop: '8px' } },
      sim('模拟一周', () => s.phase !== 'regular' || s.day >= d0 + 7, 8),
      s.day < s.tradeDeadlineDay ? sim('模拟到交易截止日', () => s.phase !== 'regular' || s.day >= s.tradeDeadlineDay, 200) : null,
      sim('模拟到常规赛结束', () => s.phase !== 'regular', 200)));
    if (s.day < s.tradeDeadlineDay) card.appendChild(h('p', { class: 'muted' }, `交易截止日：第 ${s.tradeDeadlineDay} 天（还有 ${s.tradeDeadlineDay - s.day} 天）`)); else card.appendChild(h('p', { class: 'muted' }, '交易截止日已过。'));
    if (issues.length) card.appendChild(h('p', { class: 'bad' }, issues.join(' ')));
  } else if (phase === 'playin' || phase === 'playoffs') {
    const u = userSeriesToday(s);
    const po = s.playoffs!;
    card.appendChild(h('h3', null, phase === 'playin' ? '附加赛' : `季后赛 · ${['', '首轮', '分区半决赛', '分区决赛', '总决赛'][po.round] ?? ''}`));
    if (u) {
      const sr = u.sr; const opp = s.teams[sr.hi === s.user ? sr.lo : sr.hi];
      card.appendChild(h('p', null, `对手 ${teamName(opp)} · ${sr.need === 1 ? '单场淘汰' : `大比分 ${sr.hi === s.user ? sr.hiW : sr.loW}:${sr.hi === s.user ? sr.loW : sr.hiW}`} · 本场${u.home === s.user ? '主场' : '客场'}`));
      card.appendChild(h('div', { class: 'row' },
        h('button', { class: 'btn primary big', onclick: () => ctx.launchLive('play') }, '亲自上场'), h('button', { class: 'btn big', onclick: () => ctx.launchLive('coach') }, '场边执教'),
        h('button', { class: 'btn big', onclick: () => ctx.busy('模拟中', () => { advanceDay(s, false); return true; }) }, '快速模拟本场')));
    } else {
      card.appendChild(h('p', { class: 'muted' }, '你的球队没有比赛（已出局或未晋级）。可以继续观看联赛进程。'));
      card.appendChild(h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => ctx.busy('模拟中', () => { advanceDay(s, false); return true; }) }, '模拟一天'),
        sim('模拟到本阶段结束', () => s.phase === 'draft', 60, 'primary')));
    }
    if (u) card.appendChild(h('div', { class: 'row', style: { marginTop: '8px' } }, sim('模拟到赛季结束', () => s.phase === 'draft', 60)));
  } else if (phase === 'draft') {
    const d = s.draft;
    card.append(h('h3', null, `${s.y} 选秀`), h('p', { class: 'muted' }, d && !d.done ? '前往「选秀」页逐顺位选人，或自动完成。' : '选秀已结束。'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => ctx.go('draft') }, '进入选秀'),
        h('button', { class: 'btn', onclick: () => { finishDraftPhase(s); ctx.persist(); ctx.refresh(); } }, '自动完成选秀并进入自由市场')));
    seasonSummaryCard(ctx, card);
  } else if (phase === 'freeagency') {
    const expiring = rosterOf(s, t).filter((p) => (p.contract?.years ?? 1) <= 0);
    card.append(h('h3', null, `自由市场（第 ${s.day} 天）`),
      h('p', { class: 'muted' }, `合同到期待续约：${expiring.length} 人。到期未续约的球员在进入训练营时离队。阵容 ${t.roster.length} 人（需要 13–15）。`),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => ctx.go('fa') }, '去签约 / 续约'),
        h('button', { class: 'btn', onclick: () => simFaDays(ctx, 7) }, '模拟 7 天'),
        h('button', { class: 'btn', onclick: () => {
          const go = () => { startCamp(s); ctx.persist(); ctx.refresh(); };
          if (issues.length) modal('阵容人数异常', h('p', null, `${issues.join(' ')} 点击确认将自动处理（补签最低薪球员 / 裁掉最弱球员）。`), [{ label: '自动处理并继续', cls: 'primary', fn: () => { autoFillUser(s); go(); } }, { label: '返回' }]);
          else if (expiring.length) modal('还有合同到期球员', h('p', null, `${expiring.map((p) => p.name).join('、')} 尚未续约，进入训练营后将离队。`), [{ label: '仍然继续', fn: go }, { label: '返回' }]);
          else go();
        } }, '进入训练营')));
  } else if (phase === 'camp') {
    card.append(h('h3', null, '训练营'), h('p', { class: 'muted' }, '球员完成了一年的成长。点开球员可以看到成长的原因（年龄、训练、出场、导师、运气）。'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => ctx.go('roster') }, '查看成长'), h('button', { class: 'btn primary big', onclick: () => {
        if (s.flags.fired) { handleFired(ctx); return; }
        startNextSeason(s); ctx.persist(); ctx.go('overview');
      } }, '开始新赛季')));
  }
  return card;
}

function seasonSummaryCard(ctx: HubCtx, card: HTMLElement) {
  const { s } = ctx; const sum = s.summaries[s.summaries.length - 1]; if (!sum) return;
  card.appendChild(h('div', { class: 'hint-box', style: { marginTop: '10px' } },
    h('b', null, `${sum.y} 赛季总结`), h('div', null, `总冠军：${sum.champion >= 0 ? teamName(s.teams[sum.champion]) : '-'} ｜ 你的战绩 ${sum.userRec} · ${sum.userResult}`),
    h('div', null, `MVP：${sum.mvp}（${sum.mvpTeam}） · 最佳防守：${sum.dpoy ?? '-'} · 最佳新秀：${sum.roy ?? '-'} · 总决赛 MVP：${sum.finalsMvp ?? '-'}`),
    h('div', null, `得分王 ${sum.leaders.pts[0]} ${sum.leaders.pts[1]} · 篮板王 ${sum.leaders.reb[0]} ${sum.leaders.reb[1]} · 助攻王 ${sum.leaders.ast[0]} ${sum.leaders.ast[1]}`)));
  const t = s.teams[s.user];
  card.appendChild(h('div', { class: 'row', style: { marginTop: '6px' } }, pill(`老板目标：${OWNER_GOAL_LABEL[t.owner.goal]}`), pill(`信任 ${Math.round(t.owner.trust)}`), pill(`盈亏 ${fmtMoney(t.fin.lastProfit)}`)));
}

function simFaDays(ctx: HubCtx, n: number) {
  const { s } = ctx; const rng = rngOf(s);
  for (let i = 0; i < n; i++) faDay(s, rng);
  saveRng(s, rng); ctx.persist(); ctx.refresh();
}

function handleFired(ctx: HubCtx) {
  const { s } = ctx;
  const bad = s.teams.filter((t) => t.id !== s.user).sort((a, b) => a.rec.w - b.rec.w).slice(0, 3);
  modal('你被解雇了', h('div', null, h('p', null, '老板对结果失去了耐心。三支球队向你伸出了橄榄枝：'),
    ...bad.map((t) => h('button', { class: 'btn', style: { display: 'block', width: '100%', marginBottom: '6px' }, onclick: () => { s.teams[s.user].user = false; s.user = t.id; t.user = true; t.owner = { goal: 'develop', trust: 55 }; s.flags.fired = false; startNextSeason(s); ctx.persist(); document.querySelectorAll('.modal-bg').forEach((e) => e.remove()); ctx.go('overview'); } }, `${teamName(t)}（上季 ${t.rec.w}-${t.rec.l}）`))), [{ label: '取消' }]);
}

// ============ 亲自上场 / 场边执教 ============
function launchLive(ctx: HubCtx, mode: 'play' | 'coach') {
  const { s, app } = ctx;
  const prefs = app.prefs;
  const user = s.teams[s.user];
  const players = rosterOf(s, user).filter((p) => !p.inj).sort((a, b) => b.r.fin + b.r.thr + b.r.hnd - (a.r.fin + a.r.thr + a.r.hnd));
  let ctl: 'team' | 'single' = prefs.ctlMode; let pid = players[0]?.id ?? '';
  if (s.career) { ctl = 'single'; pid = s.career.pid; }
  const form = h('div', null);
  const draw = () => {
    clear(form);
    form.append(...[
      h('div', { class: 'row' }, h('label', null, '每节时长 ', h('select', { onchange: (e: Event) => { prefs.quarterMin = Number((e.target as HTMLSelectElement).value); } }, ...[1, 2, 3, 5, 8, 12].map((m) => h('option', { value: m, ...(m === prefs.quarterMin ? { selected: true } : {}) }, `${m} 分钟`)))),
        h('label', null, '难度 ', h('select', { onchange: (e: Event) => { prefs.difficulty = (e.target as HTMLSelectElement).value as 'easy' | 'normal' | 'hard'; } }, ...([['easy', '轻松'], ['normal', '标准'], ['hard', '硬核']] as const).map(([k, t]) => h('option', { value: k, ...(k === prefs.difficulty ? { selected: true } : {}) }, t))))),
      mode === 'play' ? h('div', null,
        s.career ? h('p', { class: 'muted' }, '生涯模式：你只控制自己的球员，上场时间由教练决定；你在场下时只能观看。') : h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', null, '操作方式：'), h('button', { class: `chip ${ctl === 'team' ? 'on' : ''}`, onclick: () => { ctl = 'team'; draw(); } }, '控制全队（可切人）'), h('button', { class: `chip ${ctl === 'single' ? 'on' : ''}`, onclick: () => { ctl = 'single'; draw(); } }, '只控制一名球员')),
        ctl === 'single' && !s.career ? h('div', { class: 'row', style: { marginTop: '6px' } }, h('span', null, '球员：'), h('select', { onchange: (e: Event) => { pid = (e.target as HTMLSelectElement).value; } }, ...players.map((p) => h('option', { value: p.id, ...(p.id === pid ? { selected: true } : {}) }, `${p.pos} ${p.name}`)))) : null,
        h('div', { class: 'tgls', style: { marginTop: '8px' } },
          ...([['shotAssist', '投篮时机辅助（放宽绿区）'], ['autoDefense', '自动防守'], ['slowdown', '降速']] as const).map(([k, t]) => h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(prefs[k] ? { checked: true } : {}), onchange: (e: Event) => { prefs[k] = (e.target as HTMLInputElement).checked; } }), t)))) : null].filter((x): x is HTMLDivElement => !!x));
  };
  draw();
  modal(mode === 'play' ? '亲自上场' : '场边执教', form, [{ label: '开赛', cls: 'primary', fn: () => { prefs.ctlMode = ctl; app.savePrefs(); startLive(ctx, mode, ctl, pid); } }, { label: '取消' }]);
}

function startLive(ctx: HubCtx, mode: 'play' | 'coach', ctl: 'team' | 'single', pid: string) {
  const { s, app } = ctx;
  const r = advanceDay(s, true);
  if (!r.userGame) { ctx.persist(); ctx.refresh(); toast('今天没有你的比赛'); return; }
  const gm: SchedGame = r.userGame;
  const userHome = gm.h === s.user;
  const rng = rngOf(s); const seed = Math.floor(rng.next() * 4294967295); saveRng(s, rng);
  const home = liveTeamIn(s, gm.h, userHome), away = liveTeamIn(s, gm.a, !userHome);
  const userSide: 0 | 1 = userHome ? 0 : 1;
  const starters: [string[], string[]] = [s.teams[gm.h].lineup.slice(), s.teams[gm.a].lineup.slice()];
  const g: LiveGame = createLive({
    home, away, seed,
    rules: { quarterSec: app.prefs.quarterMin * 60, difficulty: app.prefs.difficulty, shotAssist: app.prefs.shotAssist, autoDefense: app.prefs.autoDefense, slowdown: app.prefs.slowdown, fatigue: s.settings.fatigue && !s.flags.noFatigue, careerMode: !!s.career },
    control: mode === 'play' ? { side: userSide, mode: ctl, pid } : null,
  });
  const title = `${s.y} 赛季 · ${s.phase === 'regular' ? `第 ${s.day + 1} 天` : '季后赛'}`;
  // 不走 app.go()，手动清场前要自己释放经营界面的常驻 3D 背景——否则那个 canvas 虽然被移出 DOM，
  // rAF 循环和 WebGL 场景还在后台空转，和比赛自己的 3D 场景抢 CPU/GPU（手机竖屏软件渲染下很明显）。
  (window as unknown as { __hubDispose?: () => void }).__hubDispose?.();
  (window as unknown as { __hubDispose?: () => void }).__hubDispose = undefined;
  clear(app.root);
  const stop = mountPlay(app.root, {
    g, mode, ctlSide: mode === 'play' ? userSide : null, userSide, career: !!s.career, audio: app.audio, touch: app.touch, quality: app.prefs.quality, title,
    tutorial: mode === 'play' && !app.prefs.seenPlayTutorial, onTutorialSeen: () => { app.prefs.seenPlayTutorial = true; app.savePrefs(); },
    onExit: (finished) => {
      stop();
      if (finished) {
        const box = boxFromLive(g, s.y, s.day + 1, starters, s.phase !== 'regular');
        finishDay(s, box); ctx.persist();
      }
      app.go('hub');
    },
  });
}

void jumpTo; void kv;
