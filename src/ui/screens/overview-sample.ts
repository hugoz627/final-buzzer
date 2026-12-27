import { h, clear } from '../dom';
import type { App } from '../app';
import { createLeague, configureNewGame, payroll, rosterOf, teamOvr } from '../../core/league';
import { advanceDay, standings } from '../../core/season';
import { ovr } from '../../core/player';
import { SALARY_CAP, TAX_LINE } from '../../core/constants';
import { CONF_NAME } from '../../core/names';
import { fmtMoney, fmt1 } from '../widgets';
import { loadAthleteAsset } from '../render3d/athlete';
import { AthletePreview } from '../render3d/preview';
import type { GameSave, Team } from '../../core/types';

/**
 * 「球队总览」重做样张：不接入正式导航，只能通过 ?screen=overview-sample 打开，用来给主人看方向。
 * 不是后台管理页的卡片堆砌，而是球队主场大厅：本队配色/队标做主视觉，下一场对阵最醒目，
 * 当家球员用现有 3D 模型出镜，关键数据一眼看懂。
 */
const hash = (str: string) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const hr = (h: number, k: number) => ((Math.imul(h ^ (h >>> 15), 2246822519 + k * 7919) >>> 0) % 1000) / 1000;
const SKIN_TONES = [{ dark: false, tint: 0xffffff }, { dark: false, tint: 0xf3d3b8 }, { dark: false, tint: 0xe3b289 }, { dark: false, tint: 0xcd9566 }, { dark: true, tint: 0xf2dccb }, { dark: true, tint: 0xd2ad94 }, { dark: true, tint: 0xb48d74 }, { dark: true, tint: 0x8c6a55 }];
const HAIRS = [0x15110f, 0x2a1d14, 0x4a3320, 0x6b4a2b, 0x8a6a3a, 0x5a2a1a, 0x9a9a9a, 0x1c1c22];
void SKIN_TONES;

function buildSampleLeague(): GameSave {
  const s = createLeague({ seed: 20261227, userTeam: 7, mode: 'normal' });
  configureNewGame(s, { user: 7 });
  for (let i = 0; i < 20 && s.phase === 'preseason'; i++) advanceDay(s, false);          // 走出季前赛
  for (let i = 0; i < 20 && s.phase === 'regular' && s.day < 20; i++) advanceDay(s, false);   // 打出一点战绩和数据
  return s;
}

function nextGameOf(s: GameSave, t: Team) {
  return s.sched.find((g) => (g.h === t.id || g.a === t.id) && g.hs == null) ?? null;
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16); const r = Math.max(0, Math.min(255, (n >> 16) + amt)), g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt)), b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

export function renderOverviewSample(app: App) {
  const s = buildSampleLeague();
  const t = s.teams[s.user];
  const conf = standings(s, t.conf as 0 | 1); const rankInConf = conf.indexOf(t) + 1;
  const roster = rosterOf(s, t).filter((p) => !p.inj || p.inj.games <= 0);
  const star = roster.sort((a, b) => ovr(b) - ovr(a))[0];
  const ng = nextGameOf(s, t);
  const opp = ng ? s.teams[ng.h === t.id ? ng.a : ng.h] : null;
  const home = ng ? ng.h === t.id : true;
  const pay = payroll(s, t);
  const rank = s.teams.map((x) => ({ id: x.id, v: teamOvr(s, x) })).sort((a, b) => b.v - a.v).findIndex((x) => x.id === t.id) + 1;

  const root = h('div', { class: 'screen ovw-sample' });
  app.root.appendChild(root);
  root.appendChild(h('button', { class: 'btn small ovw-back', onclick: () => app.go('title') }, '← 返回（这是样张，不是正式界面）'));

  const hero = h('div', { class: 'ovw-hero', style: { background: `linear-gradient(135deg, ${t.colors[0]}, ${shade(t.colors[0], -40)} 70%)`, borderColor: t.colors[1] } },
    h('div', { class: 'ovw-id' },
      h('div', { class: 'ovw-logo', style: { borderColor: t.colors[1], color: t.colors[1] } }, t.abbr),
      h('div', null, h('div', { class: 'ovw-teamname' }, `${t.city}${t.nick}`), h('div', { class: 'ovw-record' }, `${t.rec.w}-${t.rec.l} · ${CONF_NAME[t.conf]}第 ${rankInConf} · 联盟实力第 ${rank}`))),
    ng ? h('div', { class: 'ovw-next', style: { borderColor: t.colors[1] } },
      h('div', { class: 'ovw-next-label' }, '下一场'),
      h('div', { class: 'ovw-next-main' },
        h('span', { class: 'ovw-vs-us' }, t.abbr), h('span', { class: 'ovw-vs-txt' }, home ? 'VS' : '@'), h('span', { class: 'ovw-vs-opp' }, opp!.abbr)),
      h('div', { class: 'ovw-next-sub' }, `第 ${ng.day} 天 · ${home ? '主场' : '客场'} · 对手 ${opp!.city}${opp!.nick}（${opp!.rec.w}-${opp!.rec.l}）`),
      h('button', { class: 'btn primary big' }, '亲自上场')) : h('div', { class: 'ovw-next' }, h('div', { class: 'ovw-next-label' }, '本赛季已结束')));
  root.appendChild(hero);

  const canvas = h('canvas', { class: 'ovw-player-canvas' }) as HTMLCanvasElement;
  const playerPanel = h('div', { class: 'ovw-player' },
    canvas,
    h('div', { class: 'ovw-player-info' },
      h('div', { class: 'ovw-player-tag' }, '当家球星'),
      h('h2', null, star.name), h('div', { class: 'muted' }, `${star.pos} · ${star.age} 岁 · ${star.height}cm · 综合 ${ovr(star)}`),
      h('div', { class: 'ovw-player-stats' },
        h('div', null, h('b', null, star.st.gp ? fmt1(star.st.pts / star.st.gp) : '-'), h('span', { class: 'muted' }, '场均得分')),
        h('div', null, h('b', null, star.st.gp ? fmt1((star.st.orb + star.st.drb) / star.st.gp) : '-'), h('span', { class: 'muted' }, '场均篮板')),
        h('div', null, h('b', null, star.st.gp ? fmt1(star.st.ast / star.st.gp) : '-'), h('span', { class: 'muted' }, '场均助攻')))));
  root.appendChild(playerPanel);

  root.appendChild(h('div', { class: 'ovw-secondary' },
    h('div', { class: 'ovw-block wide' }, h('h4', null, '近期走势'),
      h('div', { class: 'ovw-form' }, ...t.rec.last10.map((w) => h('span', { class: `ovw-dot ${w ? 'win' : 'loss'}` }))),
      h('div', { class: 'muted', style: { marginTop: '6px' } }, `近 10 场 ${t.rec.last10.filter((x) => x).length} 胜 ${t.rec.last10.filter((x) => !x).length} 负 · ${t.rec.streak >= 0 ? `${t.rec.streak} 连胜` : `${-t.rec.streak} 连败`}`)),
    h('div', { class: 'ovw-block' }, h('h4', null, '薪资空间'),
      h('div', { class: 'ovw-bar' }, h('i', { style: { width: `${Math.min(100, (pay / TAX_LINE) * 100)}%`, background: pay > TAX_LINE ? 'var(--bad)' : pay > SALARY_CAP ? 'var(--acc)' : 'var(--good)' } })),
      h('div', { class: 'muted' }, `${fmtMoney(pay)} / 帽 ${fmtMoney(SALARY_CAP)}`)),
    h('div', { class: 'ovw-block' }, h('h4', null, '球队状态'),
      h('div', null, `老板信任 ${Math.round(t.owner.trust)}`), h('div', null, `球迷热度 ${Math.round(t.fin.fans)}`),
      h('div', null, `伤病 ${roster.length < rosterOf(s, t).length ? rosterOf(s, t).length - roster.length : 0} 人`))));

  loadAthleteAsset().then((asset) => {
    const preview = new AthletePreview(canvas, asset);
    const build = star.pos === 'C' || star.pos === 'PF' ? 'big' : star.pos === 'PG' || star.pos === 'SG' ? 'guard' : 'wing';
    const hv = hash(star.id);
    preview.set({
      look: { skin: Math.floor(hr(hv, 1) * 8), hair: Math.floor(hr(hv, 5) * 5), hairColor: HAIRS[Math.floor(hr(hv, 17) * HAIRS.length)], face: { w: 0.92 + hr(hv, 2) * 0.15, h: 0.95 + hr(hv, 3) * 0.11, d: 0.95 + hr(hv, 4) * 0.10, brow: 0.25 + hr(hv, 5) * 0.75, browT: hr(hv, 6) } },
      pos: star.pos, height: star.height, strong: build === 'big' ? 0.5 : build === 'guard' ? -0.6 : 0,
      number: star.num, jersey: parseInt(t.colors[0].slice(1), 16), trim: parseInt(t.colors[1].slice(1), 16),
    });
    preview.setSpin(false); preview.setYaw(Math.PI * 1.5);   // 正面朝向镜头（已用多个视口尺寸核实）
    (window as unknown as { __ovwPreview?: AthletePreview }).__ovwPreview = preview;   // 调试/截图脚本用
    const r = canvas.getBoundingClientRect(); preview.resize(Math.max(200, r.width), Math.max(220, r.height));
    const ro = new ResizeObserver(() => { const rr = canvas.getBoundingClientRect(); preview.resize(Math.max(200, rr.width), Math.max(220, rr.height)); }); ro.observe(canvas);
  }).catch(() => { clear(playerPanel); playerPanel.appendChild(h('p', { class: 'muted' }, '3D 预览需要 WebGL。')); });
}
