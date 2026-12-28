import { h } from '../dom';
import type { App } from '../app';
import { createLeague, configureNewGame, payroll, rosterOf, teamOvr } from '../../core/league';
import { advanceDay, standings } from '../../core/season';
import { ovr } from '../../core/player';
import { SALARY_CAP, TAX_LINE } from '../../core/constants';
import { CONF_NAME } from '../../core/names';
import { fmtMoney } from '../widgets';
import { loadAthleteAsset } from '../render3d/athlete';
import { HeroStage } from '../render3d/herostage';
import { crestEl } from '../teamcrest';
import type { GameSave, Team } from '../../core/types';

/**
 * 「球队总览」重做样张：不接入正式导航，只能通过 ?screen=overview-sample（可加 &ovwTeam=11 换球队）打开。
 * 整屏是比赛同一个 3D 球场当主场大厅，信息直接压在画面上（半透明渐变托底），不做卡片堆砌。
 */
const GOAL_LABEL: Record<Team['owner']['goal'], string> = { title: '夺冠', playoffs: '打进季后赛', profit: '控制薪资', develop: '培养新人' };

function buildSampleLeague(userTeam: number): GameSave {
  const s = createLeague({ seed: 20261227 + userTeam, userTeam, mode: 'normal' });
  configureNewGame(s, { user: userTeam });
  for (let i = 0; i < 20 && s.phase === 'preseason'; i++) advanceDay(s, false);
  for (let i = 0; i < 20 && s.phase === 'regular' && s.day < 20; i++) advanceDay(s, false);
  return s;
}

function nextGameOf(s: GameSave, t: Team) {
  return s.sched.find((g) => (g.h === t.id || g.a === t.id) && g.hs == null) ?? null;
}

export function renderOverviewSample(app: App) {
  const qTeam = Number(new URLSearchParams(location.search).get('ovwTeam'));
  const userTeam = qTeam >= 0 && qTeam < 30 ? qTeam : 7;
  const s = buildSampleLeague(userTeam);
  const t = s.teams[s.user];
  const conf = standings(s, t.conf as 0 | 1); const rankInConf = conf.indexOf(t) + 1;
  const roster = rosterOf(s, t).filter((p) => !p.inj || p.inj.games <= 0);
  const byOvr = [...roster].sort((a, b) => ovr(b) - ovr(a));
  const star = byOvr[0]; const mates: [typeof star, typeof star] = [byOvr[1] ?? byOvr[0], byOvr[2] ?? byOvr[0]];
  const ng = nextGameOf(s, t);
  const opp = ng ? s.teams[ng.h === t.id ? ng.a : ng.h] : null;
  const home = ng ? ng.h === t.id : true;
  const pay = payroll(s, t);
  const rank = s.teams.map((x) => ({ id: x.id, v: teamOvr(s, x) })).sort((a, b) => b.v - a.v).findIndex((x) => x.id === t.id) + 1;
  const w10 = t.rec.last10.filter((x) => x).length;
  const hurt = rosterOf(s, t).length - roster.length;

  const root = h('div', { class: 'screen ovw2' });
  app.root.appendChild(root);
  root.appendChild(h('button', { class: 'btn small ovw-back2', onclick: () => app.go('title') }, '← 返回（样张）'));

  const canvas = h('canvas', { class: 'ovw-stage' }) as HTMLCanvasElement;
  root.appendChild(canvas);

  const overlay = h('div', { class: 'ovw-overlay' },
    h('div', { class: 'ovw-topnav' },
      h('span', { class: 'on' }, '总览'), h('span', null, '阵容'), h('span', null, '赛程'), h('span', null, '交易'), h('span', null, '球探')),
    h('div', { class: 'ovw-nameplate' },
      h('div', { class: 'tag' }, '当家球星'),
      h('h2', null, star.name),
      h('div', { class: 'sub' }, h('span', { class: 'ovw-num' }, `${star.pos} · ${star.height}cm`), ` · 综合 `, h('span', { class: 'ovw-num' }, String(ovr(star))))),
    h('div', { class: 'ovw-band' },
      h('div', null,
        h('div', { class: 'ovw-form' }, ...t.rec.last10.map((win) => h('i', { class: win ? 'win' : 'loss' }))),
        h('span', null, `近 10 场 ${w10} 胜 ${10 - w10} 负`)),
      h('div', null, h('b', null, fmtMoney(pay)), h('span', null, `薪资 / 帽 ${fmtMoney(SALARY_CAP)}${pay > TAX_LINE ? '（超奢侈税）' : pay > SALARY_CAP ? '（超帽）' : ''}`)),
      h('div', null, h('b', null, hurt > 0 ? `伤病 ${hurt} 人` : '全员健康'), h('span', null, '伤病情况')),
      h('div', null, h('b', null, GOAL_LABEL[t.owner.goal]), h('span', null, `老板目标 · 信任 ${Math.round(t.owner.trust)}`))));
  root.appendChild(overlay);

  const muTeam = (tm: Team) => h('div', { class: 'ovw-mu-team' },
    crestEl(tm.abbr, tm.colors, 52, tm.nick),
    h('b', null, `${tm.city}${tm.nick}`), h('span', { class: 'ovw-num' }, `${tm.rec.w}-${tm.rec.l}`));

  const matchup = h('div', { class: 'ovw-matchup' },
    h('div', { class: 'ovw-mu-label' }, ng ? `下一场 · 第 ${ng.day} 天 · ${home ? '主场' : '客场'}` : '本赛季已结束'),
    ng ? h('div', { class: 'ovw-mu-row' }, muTeam(t), h('div', { class: 'ovw-mu-vs' }, 'VS'), muTeam(opp!)) : null,
    ng ? h('div', { class: 'ovw-mu-sub' }, `联盟实力第 `, h('span', { class: 'ovw-num' }, String(rank)), ` · ${CONF_NAME[t.conf]}第 `, h('span', { class: 'ovw-num' }, String(rankInConf))) : null,
    h('div', { class: 'ovw-mu-actions' },
      h('button', { class: 'btn primary big' }, '亲自上场'),
      h('div', { class: 'ovw-mu-secondary' }, h('button', { class: 'btn' }, '执教'), h('button', { class: 'btn' }, '模拟'))));
  root.appendChild(matchup);

  let stage: HeroStage | null = null; let raf = 0; let last = performance.now(); let dead = false; let frameN = 0;
  const resize = () => {
    const r = canvas.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
    stage?.resize(r.width, r.height);
    const aspect = r.width / r.height; const mode = aspect < 0.9 ? 'half' : 'full';
    // 人物居中（侧偏=0）：转身角度已经减到 18 度，不需要再靠镜头侧偏去迁就号码可见度，
    // 侧偏会把人推向画面一侧——之前加了侧偏反而显侧身、贴到边缘
    stage?.applyFrame(aspect, mode, mode === 'half' ? 0 : -1);
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  const frame = (now: number) => {
    if (dead) return; raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    stage?.update(dt);
    frameN++; if (frameN === 2) (window as unknown as { __ovwReady?: boolean }).__ovwReady = true;   // 调试/截图用：首帧编译 shader 慢，等第二帧渲完再算就绪
  };
  loadAthleteAsset().then((asset) => {
    if (dead) return;
    try { stage = new HeroStage(canvas, app.prefs.quality, asset, { colors: t.colors, short: t.abbr, star, mates, oppShort: opp?.abbr }); }
    catch { return; }
    (window as unknown as { __ovwStage?: HeroStage }).__ovwStage = stage;
    resize(); raf = requestAnimationFrame(frame);
  }).catch(() => {});
  (window as unknown as { __ovwDispose?: () => void }).__ovwDispose = () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); stage?.dispose(); };
}
