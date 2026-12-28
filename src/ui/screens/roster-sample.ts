import { h } from '../dom';
import type { App } from '../app';
import { createLeague, configureNewGame, rosterOf } from '../../core/league';
import { advanceDay } from '../../core/season';
import { ovr } from '../../core/player';
import { loadAthleteAsset } from '../render3d/athlete';
import { HeroStage } from '../render3d/herostage';
import { crestEl } from '../teamcrest';
import { ovrBadge } from '../widgets';
import type { GameSave, Player, Team } from '../../core/types';

/**
 * 「阵容」重做样张：和总览同一套 3D 主场大厅背景，球星+两名队友虚化站在画面右侧当布景，
 * 左侧是球员列表（首发/替补）。只能通过 ?screen=roster-sample（可加 &ovwTeam=11 换球队）打开，
 * 不接入正式导航，和 overview-sample.ts 是同一批「样张」。
 */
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

export function renderRosterSample(app: App) {
  const qTeam = Number(new URLSearchParams(location.search).get('ovwTeam'));
  const userTeam = qTeam >= 0 && qTeam < 30 ? qTeam : 7;
  const s = buildSampleLeague(userTeam);
  const t: Team = s.teams[s.user];
  const roster = rosterOf(s, t).filter((p) => !p.inj || p.inj.games <= 0);
  const byOvr = [...roster].sort((a, b) => ovr(b) - ovr(a));
  const star = byOvr[0]; const mates: [Player, Player] = [byOvr[1] ?? byOvr[0], byOvr[2] ?? byOvr[0]];
  const starters = new Set(t.lineup);
  const sorted = [...roster].sort((a, b) => Number(starters.has(b.id)) - Number(starters.has(a.id)) || ovr(b) - ovr(a));
  const ng = nextGameOf(s, t);
  const opp = ng ? s.teams[ng.h === t.id ? ng.a : ng.h] : null;

  const root = h('div', { class: 'screen ovw2' });
  app.root.appendChild(root);
  root.appendChild(h('button', { class: 'btn small ovw-back2', onclick: () => app.go('title') }, '← 返回（样张）'));

  const canvas = h('canvas', { class: 'ovw-stage' }) as HTMLCanvasElement;
  root.appendChild(canvas);

  const row = (p: Player) => h('div', { class: `rst-row ${starters.has(p.id) ? 'starter' : ''}` },
    h('span', { class: 'rst-num' }, String(p.num)),
    h('span', { class: 'rst-name' }, p.name),
    h('span', { class: 'rst-pos' }, p.pos),
    h('span', { class: 'rst-meta' }, `${p.height}cm · ${p.age}岁`),
    ovrBadge(ovr(p)));

  const overlay = h('div', { class: 'ovw-overlay' },
    h('div', { class: 'ovw-topnav' },
      h('span', null, '总览'), h('span', { class: 'on' }, '阵容'), h('span', null, '赛程'), h('span', null, '交易'), h('span', null, '球探')));
  root.appendChild(overlay);

  const panel = h('div', { class: 'rst-panel' },
    h('div', { class: 'rst-head' }, crestEl(t.abbr, t.colors, 36, t.nick), h('b', null, `${t.city}${t.nick}`), h('span', { class: 'muted' }, `共 ${roster.length} 人`)),
    h('div', { class: 'rst-sub' }, '首发'),
    ...sorted.filter((p) => starters.has(p.id)).map(row),
    h('div', { class: 'rst-sub' }, '替补'),
    ...sorted.filter((p) => !starters.has(p.id)).map(row));
  root.appendChild(panel);

  let stage: HeroStage | null = null; let raf = 0; let last = performance.now(); let dead = false; let frameN = 0;
  const resize = () => {
    const r = canvas.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
    stage?.resize(r.width, r.height);
    // 手机上阵容列表占屏幕下半块（比总览的「下一场」浮层高得多），球星用更紧的头肩特写，
    // 不用总览那套「腰部以上」的 half 构图，不然人会被列表压住
    const aspect = r.width / r.height; const mode = aspect < 0.9 ? 'bust' : 'full';
    stage?.applyFrame(aspect, mode, mode === 'bust' ? 0 : 1);
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  const frame = (now: number) => {
    if (dead) return; raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    stage?.update(dt);
    frameN++; if (frameN === 2) (window as unknown as { __rstReady?: boolean }).__rstReady = true;
  };
  loadAthleteAsset().then((asset) => {
    if (dead) return;
    try { stage = new HeroStage(canvas, app.prefs.quality, asset, { colors: t.colors, short: t.abbr, star, mates, oppShort: opp?.abbr }); }
    catch { return; }
    (window as unknown as { __rstStage?: HeroStage }).__rstStage = stage;
    resize(); raf = requestAnimationFrame(frame);
  }).catch(() => {});
  (window as unknown as { __rstDispose?: () => void }).__rstDispose = () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); stage?.dispose(); };
}
