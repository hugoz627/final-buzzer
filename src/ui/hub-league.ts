import { h, clear } from './dom';
import type { HubCtx } from './hub';
import { teamName } from '../core/league';
import { standings } from '../core/season';
import { CONF_NAME } from '../core/names';
import type { Player, SeriesRec, Team } from '../core/types';
import { fmt1, logo, pct, table } from './widgets';

export function renderSchedule(ctx: HubCtx): HTMLElement {
  const { s } = ctx; const me = s.teams[s.user];
  const wrap = h('div', { class: 'grid' });
  let view: 'conf' | 'league' = 'conf';
  const stand = h('div', { class: 'card', style: { gridColumn: '1 / -1' } });
  const drawStand = () => {
    clear(stand);
    stand.appendChild(h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, '积分榜'), h('button', { class: `chip ${view === 'conf' ? 'on' : ''}`, onclick: () => { view = 'conf'; drawStand(); } }, '分区'), h('button', { class: `chip ${view === 'league' ? 'on' : ''}`, onclick: () => { view = 'league'; drawStand(); } }, '全联盟')));
    const cols = (list: Team[]) => table<Team>([
      { head: '#', get: (t) => list.indexOf(t) + 1 }, { head: '球队', get: (t) => h('span', null, logo(t, 18), ' ', teamName(t)) },
      { head: '胜', get: (t) => t.rec.w }, { head: '负', get: (t) => t.rec.l }, { head: '胜率', get: (t) => (t.rec.w + t.rec.l ? pct(t.rec.w / (t.rec.w + t.rec.l)) : '-') },
      { head: '场均得', get: (t) => fmt1(t.rec.pf / Math.max(1, t.rec.w + t.rec.l)) }, { head: '场均失', get: (t) => fmt1(t.rec.pa / Math.max(1, t.rec.w + t.rec.l)) }, { head: '连', get: (t) => (t.rec.streak > 0 ? `${t.rec.streak}胜` : t.rec.streak < 0 ? `${-t.rec.streak}负` : '-') },
    ], list, { rowCls: (t) => (t.id === s.user ? 'me' : '') });
    if (view === 'conf') for (const c of [0, 1] as const) { stand.appendChild(h('h4', null, CONF_NAME[c])); stand.appendChild(cols(standings(s, c))); }
    else stand.appendChild(cols(standings(s)));
  };
  drawStand(); wrap.appendChild(stand);
  // 季后赛对阵
  if (s.playoffs) {
    const po = s.playoffs;
    const card = h('div', { class: 'card', style: { gridColumn: '1 / -1' } }, h('h3', null, '季后赛 / 附加赛'));
    const label = (sr: SeriesRec) => {
      const a = s.teams[sr.hi], b = s.teams[sr.lo];
      return h('div', { class: 'kv' }, h('span', null, logo(a, 18), ' ', teamName(a), '  vs  ', logo(b, 18), ' ', teamName(b)), h('b', null, sr.winner != null ? `${teamName(s.teams[sr.winner])} 胜 ${sr.hiW}:${sr.loW}` : `${sr.hiW}:${sr.loW}`));
    };
    const rounds = [...new Set(po.series.map((x) => x.round))].sort();
    for (const r of rounds) { card.appendChild(h('h4', null, ['附加赛', '首轮', '分区半决赛', '分区决赛', '总决赛'][r])); for (const sr of po.series.filter((x) => x.round === r)) card.appendChild(label(sr)); }
    if (po.champion != null) card.appendChild(h('p', null, h('b', null, `🏆 总冠军：${teamName(s.teams[po.champion])}`)));
    wrap.appendChild(card);
  }
  // 我的赛程
  const mine = s.sched.filter((g) => g.h === s.user || g.a === s.user);
  wrap.appendChild(h('div', { class: 'card', style: { gridColumn: '1 / -1' } }, h('h3', null, '我的赛程'), table<typeof mine[number]>([
    { head: '日', get: (g) => g.day }, { head: '', get: (g) => (g.h === s.user ? '主' : '客') }, { head: '对手', get: (g) => teamName(s.teams[g.h === s.user ? g.a : g.h]) },
    { head: '结果', get: (g) => (g.hs == null ? '-' : `${(g.h === s.user ? g.hs > (g.as ?? 0) : (g.as ?? 0) > g.hs) ? '胜' : '负'} ${g.hs}-${g.as}${g.ot ? '(OT)' : ''}`) },
  ], mine.slice(Math.max(0, s.day - 3), s.day + 12), { rowCls: (g) => (g.day === s.day + 1 ? 'me' : '') })));
  void me;
  return wrap;
}

export function renderHistory(ctx: HubCtx): HTMLElement {
  const { s } = ctx;
  const wrap = h('div', { class: 'grid' });
  // 本季数据榜
  const players = Object.values(s.players).filter((p) => p.tid >= 0 && p.st.gp >= 3);
  const leaders = (label: string, f: (p: Player) => number, fmt: (v: number) => string) => {
    const top = players.slice().sort((a, b) => f(b) - f(a)).slice(0, 8);
    return h('div', { class: 'card' }, h('h4', null, label), table<Player>([{ head: '#', get: (p) => top.indexOf(p) + 1 }, { head: '球员', get: (p) => p.name }, { head: '队', get: (p) => s.teams[p.tid].abbr }, { head: '数值', get: (p) => fmt(f(p)) }], top, { onRow: (p) => ctx.openPlayer(p.id) }));
  };
  wrap.appendChild(leaders('场均得分', (p) => p.st.pts / p.st.gp, fmt1));
  wrap.appendChild(leaders('场均篮板', (p) => (p.st.orb + p.st.drb) / p.st.gp, fmt1));
  wrap.appendChild(leaders('场均助攻', (p) => p.st.ast / p.st.gp, fmt1));
  wrap.appendChild(leaders('场均抢断', (p) => p.st.stl / p.st.gp, fmt1));
  wrap.appendChild(leaders('场均盖帽', (p) => p.st.blk / p.st.gp, fmt1));
  wrap.appendChild(h('div', { class: 'card', style: { gridColumn: '1 / -1' } }, h('h3', null, '历届冠军与奖项'), s.summaries.length ? table([
    { head: '赛季', get: (r) => r.y }, { head: '总冠军', get: (r) => (r.champion >= 0 ? teamName(s.teams[r.champion]) : '-') }, { head: 'MVP', get: (r) => `${r.mvp}（${r.mvpTeam}）` }, { head: '最佳防守', get: (r) => r.dpoy ?? '-' }, { head: '最佳新秀', get: (r) => r.roy ?? '-' }, { head: '总决赛MVP', get: (r) => r.finalsMvp ?? '-' }, { head: '你的赛季', get: (r) => `${r.userRec} ${r.userResult}` },
  ], s.summaries.slice().reverse()) : h('p', { class: 'muted' }, '还没有完成的赛季。')));
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '名人堂'), s.hof.length ? table([{ head: '姓名', get: (r) => r.name }, { head: '位', get: (r) => r.pos }, { head: '入选', get: (r) => r.y }, { head: '季', get: (r) => r.seasons }, { head: '总分', get: (r) => r.pts }, { head: '冠', get: (r) => r.titles }, { head: 'MVP', get: (r) => r.mvps }], s.hof.slice().reverse()) : h('p', { class: 'muted' }, '暂无入选者。')));
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '联盟纪录'), s.records.length ? table([{ head: '项目', get: (r) => r.label }, { head: '保持者', get: (r) => r.who }, { head: '数值', get: (r) => r.v }, { head: '赛季', get: (r) => r.y }], s.records) : h('p', { class: 'muted' }, '暂无。')));
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '退役球衣'), s.retiredJerseys.length ? h('div', null, ...s.retiredJerseys.map((j) => h('div', { class: 'kv' }, h('span', null, `#${j.num} ${j.name}`), h('span', { class: 'muted' }, `${j.y} 退役`)))) : h('p', { class: 'muted' }, '还没有球衣被退役（需生涯 ≥ 8 个赛季并达到名宿标准）。')));
  wrap.appendChild(h('div', { class: 'card' }, h('h3', null, '近期退役'), s.retired.length ? table([{ head: '姓名', get: (r) => r.name }, { head: '季', get: (r) => r.seasons }, { head: '分', get: (r) => r.pts }, { head: '板', get: (r) => r.reb }, { head: '助', get: (r) => r.ast }, { head: '退役', get: (r) => r.last }], s.retired.slice(-12).reverse()) : h('p', { class: 'muted' }, '暂无。')));
  return wrap;
}
