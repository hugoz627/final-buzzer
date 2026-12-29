import { h, clear } from '../dom';
import type { App } from '../app';
import { createLeague } from '../../core/league';
import { simGame } from '../../core/sim';
import { Rng } from '../../core/rng';
import { createLive } from '../../core/live/engine';
import { liveTeamIn } from '../../core/match';
import { mountPlay } from './play';
import { teamName } from '../../core/league';
import { modal, table, ovrBadge } from '../widgets';
import { ovr } from '../../core/player';

export function renderQuickGame(app: App) {
  // ?seed=123 可固定联盟与比赛种子（截图、复现问题用）
  const qs = Number(new URLSearchParams(location.search).get('seed')); const fixed = Number.isFinite(qs) && qs > 0 ? qs >>> 0 : null;
  const s = createLeague({ seed: fixed ?? ((Date.now() ^ 0xabcdef) >>> 0), userTeam: 0, mode: 'normal' });
  let a = 0, b = 15; let mode: 'play' | 'coach' | 'sim' = 'play'; let ctl: 'team' | 'single' = app.prefs.ctlMode; const prefs = app.prefs;
  const body = h('div');
  const draw = () => {
    clear(body);
    const sel = (val: number, on: (n: number) => void) => h('select', { onchange: (e: Event) => { on(Number((e.target as HTMLSelectElement).value)); draw(); } }, ...s.teams.map((t) => h('option', { value: t.id, ...(t.id === val ? { selected: true } : {}) }, teamName(t))));
    body.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('label', null, '主队 ', sel(a, (n) => { a = n; })), h('label', null, '客队 ', sel(b, (n) => { b = n; }))),
      h('div', { class: 'row', style: { marginTop: '10px' } }, h('span', null, '参与方式：'), ...([['play', '亲自上场（控制主队）'], ['coach', '场边执教'], ['sim', '快速模拟']] as const).map(([k, t]) => h('button', { class: `chip ${mode === k ? 'on' : ''}`, onclick: () => { mode = k; draw(); } }, t))),
      mode === 'play' ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: `chip ${ctl === 'team' ? 'on' : ''}`, onclick: () => { ctl = 'team'; draw(); } }, '控制全队'), h('button', { class: `chip ${ctl === 'single' ? 'on' : ''}`, onclick: () => { ctl = 'single'; draw(); } }, '只控制一人（主队最强球员）')) : null,
      h('div', { class: 'row', style: { marginTop: '8px' } }, h('label', null, '每节 ', h('select', { onchange: (e: Event) => { prefs.quarterMin = Number((e.target as HTMLSelectElement).value); } }, ...[1, 2, 3, 5, 8, 12].map((m) => h('option', { value: m, ...(m === prefs.quarterMin ? { selected: true } : {}) }, `${m} 分钟`)))),
        h('label', null, '难度 ', h('select', { onchange: (e: Event) => { prefs.difficulty = (e.target as HTMLSelectElement).value as 'easy' | 'normal' | 'hard'; } }, ...([['easy', '轻松'], ['normal', '标准'], ['hard', '硬核']] as const).map(([k, t]) => h('option', { value: k, ...(k === prefs.difficulty ? { selected: true } : {}) }, t)))),
        h('label', null, '画质 ', h('select', { onchange: (e: Event) => { prefs.quality = (e.target as HTMLSelectElement).value as 'high' | 'medium' | 'low'; app.savePrefs(); } }, ...([['high', '高'], ['medium', '中'], ['low', '低（省电）']] as const).map(([k, t]) => h('option', { value: k, ...(k === prefs.quality ? { selected: true } : {}) }, t)))),
        ...([['shotAssist', '时机辅助'], ['autoDefense', '自动防守'], ['slowdown', '降速']] as const).map(([k, t]) => h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(prefs[k] ? { checked: true } : {}), onchange: (e: Event) => { prefs[k] = (e.target as HTMLInputElement).checked; } }), t))),
      h('div', { style: { marginTop: '12px' } }, h('button', { class: 'btn primary big', onclick: start }, '开赛'))),
      h('div', { class: 'card', style: { marginTop: '10px' } }, h('h4', null, '首发对比'), h('div', { class: 'row', style: { alignItems: 'flex-start' } },
        ...[a, b].map((id) => h('div', { style: { flex: 1 } }, h('b', null, teamName(s.teams[id])), ...s.teams[id].lineup.map((pid) => h('div', { class: 'kv' }, h('span', null, `${s.players[pid].pos} ${s.players[pid].name}`), ovrBadge(ovr(s.players[pid]))))))))
    );
  };
  function start() {
    if (a === b) { modal('提示', h('p', null, '请选择两支不同的球队。')); return; }
    app.prefs.ctlMode = ctl; app.savePrefs();
    if (mode === 'sim') {
      const box = simGame(s, { home: a, away: b, rng: new Rng(Date.now() >>> 0), y: 2027, day: 1, ignoreInjuries: true });
      const tbl = (i: 0 | 1) => h('div', { style: { flex: '1 1 300px' } }, h('h4', null, `${teamName(s.teams[i === 0 ? a : b])} ${i === 0 ? box.hs : box.as}`), table([{ head: '球员', get: (p) => p.name }, { head: '分钟', get: (p) => p.st.min.toFixed(0) }, { head: '分', get: (p) => p.st.pts }, { head: '板', get: (p) => p.st.orb + p.st.drb }, { head: '助', get: (p) => p.st.ast }, { head: '投', get: (p) => `${p.st.fgm}/${p.st.fga}` }, { head: '三', get: (p) => `${p.st.tpm}/${p.st.tpa}` }], box.players[i].slice().sort((x, y) => y.st.pts - x.st.pts).slice(0, 9)));
      modal(`终场 ${box.hs} : ${box.as}`, h('div', { class: 'row', style: { alignItems: 'flex-start' } }, tbl(0), tbl(1)), [{ label: '关闭' }]);
      return;
    }
    const players = s.teams[a].roster.map((id) => s.players[id]).sort((x, y) => y.r.fin + y.r.thr + y.r.hnd - (x.r.fin + x.r.thr + x.r.hnd));
    const g = createLive({ home: liveTeamIn(s, a, true), away: liveTeamIn(s, b), seed: fixed ?? (Date.now() >>> 0), rules: { quarterSec: prefs.quarterMin * 60, difficulty: prefs.difficulty, shotAssist: prefs.shotAssist, autoDefense: prefs.autoDefense, slowdown: prefs.slowdown }, control: mode === 'play' ? { side: 0, mode: ctl, pid: players[0].id } : null });
    clear(app.root);
    const stop = mountPlay(app.root, {
      g, mode, ctlSide: mode === 'play' ? 0 : null, userSide: 0, audio: app.audio, touch: app.touch, quality: app.prefs.quality, title: '快速比赛',
      tutorial: mode === 'play' && !app.prefs.seenPlayTutorial, onTutorialSeen: () => { app.prefs.seenPlayTutorial = true; app.savePrefs(); },
      onExit: () => { stop(); app.go('quick'); },
    });
  }
  draw();
  app.root.appendChild(h('div', { class: 'screen' }, h('div', { style: { maxWidth: '900px', margin: '0 auto', padding: '14px' } }, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => app.go('title') }, '← 返回'), h('h2', { style: { margin: 0 } }, '快速比赛')), body)));
}
