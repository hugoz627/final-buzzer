import { h, clear } from './dom';
import { WebAudio } from '../platform/web/audio';
import { createStore } from '../platform/web/storage';
import type { AudioSink, KeyValueStore } from '../platform/types';
import { GAME_NAME, GAME_NAME_EN, SEASON_LENGTH_LABEL, type SeasonLength } from '../core/constants';
import { configureNewGame, createLeague, rosterOf, teamOvr, teamName } from '../core/league';
import { userGameToday } from '../core/season';
import { ovr } from '../core/player';
import { createExperienceLeague } from '../core/experience';
import { applyRoster, exportRoster } from '../core/roster-io';
import { SLOTS, deleteSlot, exportSave, importSave, loadSlot, saveSlot, slotMeta, type SlotId } from '../core/save';
import type { GameSave, Player } from '../core/types';
import { modal, toast, logo, table } from './widgets';
import { renderHub } from './hub';
import { mountHubStage, type HubStageHandle } from './hubstage';
import { renderQuickGame } from './screens/quick';
import { renderMini } from './screens/mini';
import { renderRosterEditor } from './screens/rosteredit';
import { renderCareerNew } from './screens/career-new';
import { renderDraftNight } from './screens/draftnight';
import { renderOverviewSample } from './screens/overview-sample';
import { renderRosterSample } from './screens/roster-sample';

export interface Prefs { quality: 'high' | 'medium' | 'low'; muted: boolean; ctlMode: 'team' | 'single'; shotAssist: boolean; autoDefense: boolean; slowdown: boolean; quarterMin: number; difficulty: 'easy' | 'normal' | 'hard'; seenPlayTutorial?: boolean }
export interface App {
  root: HTMLElement; store: KeyValueStore; audio: AudioSink; touch: boolean;
  save: GameSave | null; slot: SlotId | null; prefs: Prefs;
  /** 自定义名单编辑器做好的待开局联盟；选队页会用它代替随机联盟 */
  pendingLeague: GameSave | null;
  /** 生涯球员创建完成后、进入球队前的选秀夜回放数据 */
  pendingCareerNight: { save: GameSave; night: import('../core/career').DraftNightInfo; slot: SlotId } | null;
  go(screen: 'title' | 'new' | 'hub' | 'quick' | 'mini' | 'roster' | 'saves' | 'career' | 'draftnight' | 'overview-sample' | 'roster-sample'): void;
  persist(): void; expBar(): void; savePrefs(): void;
}

export function startApp(root: HTMLElement) {
  const store = createStore();
  const audio = new WebAudio();
  const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  let prefs: Prefs = { quality: touch ? 'medium' : 'high', muted: false, ctlMode: 'team', shotAssist: false, autoDefense: false, slowdown: false, quarterMin: 5, difficulty: 'normal' };
  try { const p = store.get('fb:prefs'); if (p) prefs = { ...prefs, ...JSON.parse(p) }; } catch { /* 忽略 */ }
  const qp = new URLSearchParams(location.search).get('q'); if (qp === 'high' || qp === 'medium' || qp === 'low') prefs.quality = qp;
  audio.setMuted(prefs.muted);
  const app: App = {
    root, store, audio, touch, save: null, slot: null, prefs, pendingLeague: null, pendingCareerNight: null,
    go(screen) { (window as unknown as { __hubDispose?: () => void }).__hubDispose?.(); (window as unknown as { __hubDispose?: () => void }).__hubDispose = undefined; clear(root); screens[screen](app); app.expBar(); },
    persist() { if (app.save && app.slot) { try { saveSlot(store, app.slot, app.save); } catch (e) { toast(`存档失败：${(e as Error).message}`); } } },
    savePrefs() { store.set('fb:prefs', JSON.stringify(app.prefs)); audio.setMuted(app.prefs.muted); },
    expBar() { document.querySelectorAll('.exp-bar').forEach((e) => e.remove()); if (app.save?.mode === 'experience' && document.querySelector('.hub, .play-root')) document.body.appendChild(h('div', { class: 'exp-bar' }, '体验模式 · 与正式存档隔离 · 作弊功能已启用')); },
  };
  const screens = { title: renderTitle, new: renderNew, hub: renderHub, quick: renderQuickGame, mini: renderMini, roster: renderRosterEditor, saves: renderSaves, career: renderCareerNew, draftnight: renderDraftNight, 'overview-sample': renderOverviewSample, 'roster-sample': renderRosterSample };
  window.addEventListener('pointerdown', () => audio.unlock(), { once: false });
  // 样张预览：?screen=overview-sample / roster-sample 直接打开对应重做样张，不接入正常导航（见对应文件注释）
  const devScreen = new URLSearchParams(location.search).get('screen');
  app.go(devScreen === 'overview-sample' ? 'overview-sample' : devScreen === 'roster-sample' ? 'roster-sample' : 'title');
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !('__SINGLE_FILE__' in window)) navigator.serviceWorker.register('./sw.js').catch(() => { /* 离线缓存失败不影响游玩 */ });
  (window as unknown as { __app: App }).__app = app;
}

function latestSlot(app: App): SlotId | null {
  let best: { slot: SlotId; t: number } | null = null;
  for (const sl of SLOTS) { const m = slotMeta(app.store, sl); if (m && (!best || m.savedAt > best.t)) best = { slot: sl, t: m.savedAt }; }
  return best?.slot ?? null;
}

function renderTitle(app: App) {
  const last = latestSlot(app);
  const item = (title: string, desc: string, fn: () => void, cls = '') => h('button', { class: `title-item ${cls}`, onclick: () => { app.audio.unlock(); fn(); } },
    h('div', { class: 't' }, title), h('div', { class: 'd' }, desc));
  const root = h('div', { class: 'screen title-screen3d' });
  const canvas = h('canvas', { class: 'hub-stage' }) as HTMLCanvasElement;
  const menu = h('div', { class: 'title-menu' },
    h('div', { class: 'title-logo' }, h('div', { class: 'logo' }, GAME_NAME), h('div', { class: 'sub' }, GAME_NAME_EN.toUpperCase())),
    last ? item('继续游戏', '回到上次的进度', () => { const s = loadSlot(app.store, last); if (s) { app.save = s; app.slot = last; app.go('hub'); } }, 'primary') : null,
    item('新游戏', '选一支球队，开始经营', () => app.go('new'), last ? '' : 'primary'),
    item('生涯球员', '自建新秀，选秀、训练、打自己的比赛', () => app.go('career')),
    item('快速比赛', '不建存档，直接打一场', () => app.go('quick')),
    item('体验模式', '作弊 / 跳转，与正式存档隔离', () => { const m = slotMeta(app.store, 'exp'); if (m) { const s = loadSlot(app.store, 'exp'); if (s) { modal('体验模式', h('p', null, '发现已有体验存档。'), [{ label: '继续体验', cls: 'primary', fn: () => { app.save = s; app.slot = 'exp'; app.go('hub'); } }, { label: '新建体验（覆盖）', fn: () => app.go('new') }, { label: '取消' }]); return; } } app.go('new'); }),
    item('小游戏', '投篮练习 / 三分大赛', () => app.go('mini')),
    item('自定义名单', '改队名 / 球员 / 配色 / 能力，导入导出 JSON', () => app.go('roster')),
    item('存档管理', '导入导出', () => app.go('saves')),
    item(app.prefs.muted ? '音效：关' : '音效：开', '', () => { app.prefs.muted = !app.prefs.muted; app.savePrefs(); app.go('title'); }),
    h('p', { class: 'muted', style: { fontSize: '11px', marginTop: '6px' } }, '联盟、球队与球员均为虚构。手机请横屏打球、竖屏经营；电脑键盘 WASD + J/K/L。'));
  root.append(canvas, h('div', { class: 'title-overlay' }, menu));
  app.root.appendChild(root);

  // 3D 大厅背景：有存档用最近一次存档的球队当家球星；全新安装没有存档时，现建一个不保存的临时
  // 联盟展示（随便一支队的当家球星），不要和有存档时看着不一样。要不要真的挂 3D 交给 mountHubStage
  // 统一判定（画质/预热耗时/url 开关），不挂时它自己会显示队标静态兜底。
  let stage: HubStageHandle | null = null;
  {
    const s = last ? loadSlot(app.store, last) : null;
    const showcase = s ?? (() => { const ns = createLeague({ seed: Date.now() >>> 0, userTeam: Math.floor(Math.random() * 30) }); configureNewGame(ns, { user: ns.user }); return ns; })();
    const t = showcase.teams[showcase.user];
    const roster = rosterOf(showcase, t).filter((p) => !p.inj || p.inj.games <= 0);
    const byOvr = [...roster].sort((a, b) => ovr(b) - ovr(a));
    const star = byOvr[0];
    if (star) {
      const mates: [Player, Player] = [byOvr[1] ?? star, byOvr[2] ?? star];
      const ng = userGameToday(showcase);
      const oppShort = ng ? showcase.teams[ng.h === showcase.user ? ng.a : ng.h].abbr : GAME_NAME;
      stage = mountHubStage(canvas, app, { colors: t.colors, short: t.abbr, star, mates, oppShort },
        (aspect) => (aspect < 0.9 ? { mode: 'bust', sideBias: 0 } : { mode: 'full', sideBias: 1 }));
    }
  }
  (window as unknown as { __hubDispose?: () => void }).__hubDispose = () => stage?.dispose();
}

function renderNew(app: App) {
  let experience = false;
  const seed = (Date.now() ^ 0x5bd1e995) >>> 0;
  const custom = !!app.pendingLeague;
  let s = app.pendingLeague ?? createLeague({ seed, userTeam: 0 });
  let sel = 0; let len: SeasonLength = 'short'; let diff: 'easy' | 'normal' | 'hard' = app.prefs.difficulty; let name = '我的球队';
  const body = h('div');
  const draw = () => {
    clear(body);
    const strengths = s.teams.map((t) => ({ t, v: teamOvr(s, t) })).sort((a, b) => b.v - a.v);
    const rank = new Map(strengths.map((x, i) => [x.t.id, i + 1]));
    body.appendChild(h('div', { class: 'card', style: { marginBottom: '10px' } },
      h('div', { class: 'row' },
        h('label', null, '存档名 ', h('input', { type: 'text', value: name, maxlength: 20, oninput: (e: Event) => { name = (e.target as HTMLInputElement).value.slice(0, 20); } })),
        h('label', null, '赛季长度 ', h('select', { onchange: (e: Event) => { len = (e.target as HTMLSelectElement).value as SeasonLength; } }, ...(['short', 'standard', 'full'] as SeasonLength[]).map((k) => h('option', { value: k, ...(k === len ? { selected: true } : {}) }, SEASON_LENGTH_LABEL[k])))),
        h('label', null, '难度 ', h('select', { onchange: (e: Event) => { diff = (e.target as HTMLSelectElement).value as 'easy' | 'normal' | 'hard'; } }, ...([['easy', '轻松'], ['normal', '标准'], ['hard', '硬核']] as const).map(([k, t]) => h('option', { value: k, ...(k === diff ? { selected: true } : {}) }, t)))),
        h('label', { class: 'tgl' }, h('input', { type: 'checkbox', ...(experience ? { checked: true } : {}), onchange: (e: Event) => { experience = (e.target as HTMLInputElement).checked; } }), h('span', null, '体验模式', h('span', { class: 'badge-exp', style: { marginLeft: '6px' } }, '隔离存档'))),
        custom ? h('span', { class: 'pill' }, '使用自定义名单') : null,
        h('button', { class: 'btn', onclick: () => { app.pendingLeague = null; s = createLeague({ seed: (Date.now() ^ 0x9e3779b1) >>> 0, userTeam: 0 }); sel = 0; if (custom) app.go('new'); else draw(); } }, custom ? '放弃自定义名单' : '重新生成联盟'))));
    for (const conf of [0, 1]) {
      body.appendChild(h('h3', null, conf === 0 ? '东部' : '西部'));
      body.appendChild(table([
        { head: '', get: (t) => logo(t, 24) }, { head: '球队', get: (t) => teamName(t) }, { head: '实力排名', get: (t) => `#${rank.get(t.id)}`, sort: (t) => -(rank.get(t.id) ?? 0) },
        { head: '核心球员', get: (t) => { const p = t.roster.map((id) => s.players[id]).sort((a, b) => b.r.fin + b.r.thr + b.r.hnd - (a.r.fin + a.r.thr + a.r.hnd))[0]; return p ? p.name : ''; } },
      ], s.teams.filter((t) => t.conf === conf), { onRow: (t) => { sel = t.id; draw(); }, rowCls: (t) => (t.id === sel ? 'me' : ''), sortable: true }));
    }
  };
  draw();
  app.root.appendChild(h('div', { class: 'screen' }, h('div', { style: { maxWidth: '980px', margin: '0 auto', padding: '14px' } },
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => app.go('title') }, '← 返回'), h('h2', { style: { margin: 0 } }, '选择你的球队')),
    body,
    h('div', { style: { position: 'sticky', bottom: 0, padding: '10px 0', background: 'linear-gradient(transparent,var(--bg) 40%)' } },
      h('button', { class: 'btn primary big', onclick: () => {
        const slot: SlotId = experience ? 'exp' : (SLOTS.find((x) => x !== 'exp' && !slotMeta(app.store, x)) ?? '1');
        const go = () => {
          app.prefs.difficulty = diff; app.savePrefs();
          let ns: GameSave;
          if (experience) { ns = createExperienceLeague({ seed: s.seed, userTeam: sel, name }); if (custom) applyRoster(ns, exportRoster(s)); configureNewGame(ns, { user: sel, settings: { seasonLength: len, difficulty: diff }, name }); ns.flags.godFinance = true; ns.flags.capFree = true; ns.flags.scoutAll = true; }
          else { ns = s; ns.mode = 'normal'; configureNewGame(ns, { user: sel, settings: { seasonLength: len, difficulty: diff }, name }); }
          if (app.pendingLeague) { ns.custom = { name: '自定义名单' }; app.pendingLeague = null; }
          app.save = ns; app.slot = slot; app.persist(); app.go('hub');
        };
        if (slotMeta(app.store, slot)) modal('覆盖存档？', h('p', null, `槽位 ${slot === 'exp' ? '体验' : slot} 已有存档，将被覆盖。`), [{ label: '覆盖', cls: 'danger', fn: go }, { label: '取消' }]); else go();
      } }, `以 ${teamName(s.teams[sel])} 开始`)))));
}

function renderSaves(app: App) {
  const body = h('div');
  const draw = () => {
    clear(body);
    for (const sl of SLOTS) {
      const m = slotMeta(app.store, sl);
      body.appendChild(h('div', { class: 'card', style: { marginBottom: '8px' } }, h('div', { class: 'row' },
        h('b', null, sl === 'exp' ? '体验槽' : `槽位 ${sl}`), m?.mode === 'experience' ? h('span', { class: 'badge-exp' }, '体验') : null,
        m ? h('span', null, `${m.name} · ${m.team} · ${m.y} 赛季 · ${m.phase} · ${m.record} · ${(m.bytes / 1024).toFixed(0)}KB`) : h('span', { class: 'muted' }, '空'),
        h('span', { style: { flex: 1 } }),
        m ? h('button', { class: 'btn small', onclick: () => { const s = loadSlot(app.store, sl); if (s) { app.save = s; app.slot = sl; app.go('hub'); } } }, '读取') : null,
        m ? h('button', { class: 'btn small', onclick: () => { const s = loadSlot(app.store, sl); if (!s) return; const blob = new Blob([exportSave(s)], { type: 'application/json' }); const a = h('a', { href: URL.createObjectURL(blob), download: `final-buzzer-${sl}.json` }); document.body.appendChild(a); a.click(); a.remove(); } }, '导出') : null,
        h('button', { class: 'btn small', onclick: () => { const inp = h('input', { type: 'file', accept: '.json,application/json' }) as HTMLInputElement; inp.onchange = async () => { const f = inp.files?.[0]; if (!f) return; try { const s = importSave(await f.text(), sl); saveSlot(app.store, sl, s); toast('导入成功'); draw(); } catch (e) { toast((e as Error).message, 4000); } }; inp.click(); } }, '导入'),
        m ? h('button', { class: 'btn small danger', onclick: () => modal('删除存档？', h('p', null, '无法恢复。'), [{ label: '删除', cls: 'danger', fn: () => { deleteSlot(app.store, sl); draw(); } }, { label: '取消' }]) }, '删除') : null)));
    }
  };
  draw();
  app.root.appendChild(h('div', { class: 'screen' }, h('div', { style: { maxWidth: '860px', margin: '0 auto', padding: '14px' } },
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => app.go('title') }, '← 返回'), h('h2', { style: { margin: 0 } }, '存档管理')),
    h('p', { class: 'muted' }, '存档分槽保存在本机浏览器；可导出为 JSON 备份。体验模式存档与正式存档互相隔离，不能互相导入。'), body)));
}
