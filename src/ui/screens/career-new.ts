import { h, clear } from '../dom';
import type { App } from '../app';
import { POSITIONS, RATING_KEYS, RATING_LABEL, SEASON_LENGTH_LABEL, type Pos, type SeasonLength } from '../../core/constants';
import { ARCH_LABEL, BUILD_LABEL, HEIGHT_RANGE, MAX_POINTS, POINT_LABEL, cleanSpec, createCareerSaveWithNight, defaultSpec, previewCareer, type Archetype, type Build, type CareerSpec, type PointGroup } from '../../core/career';
import { SLOTS, slotMeta, type SlotId } from '../../core/save';
import { loadAthleteAsset } from '../render3d/athlete';
import { AthletePreview } from '../render3d/preview';
import { modal, ovrBadge, ratingColor, toast } from '../widgets';
import { bar } from '../widgets';

const SKIN_SW = ['#f6dcc6', '#e9bd9a', '#d29c6e', '#b97c4e', '#a06a49', '#865440', '#6a4132', '#4a2d24'];
const HAIR_LABEL = ['光头', '板寸', '偏分', '板寸+胡须', '偏分+胡须', '光头+胡须'];
const HAIR_COLORS = [0x15110f, 0x2a1d14, 0x4a3320, 0x6b4a2b, 0x8a6a3a, 0x5a2a1a, 0x9a9a9a, 0x1c1c22];
const ARCH_NOTE: Record<Archetype, string> = { sniper: '三分和中投突出，终结与篮板偏弱', slasher: '速度弹跳好，擅长突破和上篮，三分一般', playmaker: '运球传球球商高，身体对抗偏弱', lockdown: '外防抢断强，进攻手段单一', rim: '内线防守、盖帽、篮板强，外线几乎没有', allround: '各项均衡，没有明显短板也没有杀手锏' };
const POS_NOTE: Record<Pos, string> = { PG: '控卫', SG: '分卫', SF: '小前锋', PF: '大前锋', C: '中锋' };

/** 生涯球员创建：位置、身材、打法、点数、外貌；右侧 3D 预览与能力预览。 */
export function renderCareerNew(app: App) {
  let spec: CareerSpec = defaultSpec(); let len: SeasonLength = 'short'; let diff: 'easy' | 'normal' | 'hard' = app.prefs.difficulty; let saveName = '我的生涯';
  const left = h('div'); const right = h('div', { class: 'card', style: { position: 'sticky', top: '8px', alignSelf: 'start' } });
  const canvas = h('canvas', { style: { width: '100%', height: '340px', borderRadius: '10px', background: '#1b2030', touchAction: 'none' } }) as HTMLCanvasElement;
  const stats = h('div');
  let preview: AthletePreview | null = null; let wantPreview = true;
  const upd = () => { spec = cleanSpec(spec); drawStats(); refreshPreview(); };
  const used = () => Object.values(spec.points).reduce((a, b) => a + (b ?? 0), 0);
  function refreshPreview() { preview?.set({ look: spec.look, pos: spec.pos, height: spec.height, strong: spec.build === 'strong' ? 0.8 : spec.build === 'slim' ? -0.8 : 0, number: spec.num, jersey: 0xc8102e, trim: 0xf5f5f5 }); }
  function drawStats() {
    clear(stats); const pv = previewCareer(spec);
    stats.append(h('div', { class: 'row' }, h('b', null, '新秀综合评分 '), ovrBadge(pv.ovr), h('span', { class: 'muted' }, '（19 岁新秀的普遍水平 35–55；潜力要打出来才知道）')),
      ...RATING_KEYS.map((k) => h('div', { class: 'rating' }, h('span', { class: 'muted' }, RATING_LABEL[k]), bar(pv.r[k], 100, ratingColor(pv.r[k])), h('b', { style: { color: ratingColor(pv.r[k]) } }, String(pv.r[k])))));
  }
  const chips = <T extends string>(items: [T, string][], cur: T, on: (v: T) => void) => h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, ...items.map(([v, t]) => h('button', { class: `chip ${cur === v ? 'on' : ''}`, onclick: () => { on(v); drawLeft(); upd(); } }, t)));
  const sw = (colors: string[], cur: number, on: (i: number) => void) => h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, ...colors.map((c, i) => h('button', { 'aria-label': `颜色 ${i + 1}`, style: { width: '30px', height: '30px', borderRadius: '50%', border: i === cur ? '3px solid #ffd55a' : '2px solid #3a4258', background: c, cursor: 'pointer' }, onclick: () => { on(i); drawLeft(); upd(); } })));
  const slider = (label: string, v: number, lo: number, hi: number, step: number, on: (n: number) => void, fmt = (n: number) => String(n)) => {
    const val = h('b', null, fmt(v)); const inp = h('input', { type: 'range', min: String(lo), max: String(hi), step: String(step), value: String(v), style: { flex: 1 }, oninput: (e: Event) => { const n = Number((e.target as HTMLInputElement).value); val.textContent = fmt(n); on(n); upd(); } });
    return h('label', { class: 'row', style: { gap: '8px' } }, h('span', { style: { width: '72px' } }, label), inp, val);
  };
  function drawLeft() {
    clear(left); const [hlo, hhi] = HEIGHT_RANGE[spec.pos]; const L = spec.look;
    left.append(
      h('div', { class: 'card' }, h('h3', null, '基本信息'),
        h('div', { class: 'row' }, h('label', null, '姓名 ', h('input', { type: 'text', value: spec.name, maxlength: 12, style: { width: '140px' }, onchange: (e: Event) => { spec.name = (e.target as HTMLInputElement).value; upd(); } })),
          h('label', null, '号码 ', h('input', { type: 'number', min: '0', max: '99', value: spec.num, style: { width: '60px' }, onchange: (e: Event) => { spec.num = Number((e.target as HTMLInputElement).value); upd(); } }))),
        h('div', { style: { marginTop: '8px' } }, '位置'), chips(POSITIONS.map((p) => [p, `${p} ${POS_NOTE[p]}`] as [Pos, string]), spec.pos, (v) => { spec.pos = v; spec.height = Math.round((HEIGHT_RANGE[v][0] + HEIGHT_RANGE[v][1]) / 2); }),
        slider('身高 cm', spec.height, hlo, hhi, 1, (n) => { spec.height = n; }),
        h('div', null, '体型'), chips(Object.entries(BUILD_LABEL) as [Build, string][], spec.build, (v) => { spec.build = v; })),
      h('div', { class: 'card', style: { marginTop: '10px' } }, h('h3', null, '打法'), chips(Object.entries(ARCH_LABEL) as [Archetype, string][], spec.arch, (v) => { spec.arch = v; }), h('p', { class: 'muted' }, ARCH_NOTE[spec.arch])),
      h('div', { class: 'card', style: { marginTop: '10px' } }, h('h3', null, `加点（${used()}/${MAX_POINTS}）`),
        ...(Object.keys(POINT_LABEL) as PointGroup[]).map((g) => h('div', { class: 'row' }, h('span', { style: { width: '48px' } }, POINT_LABEL[g]),
          h('button', { class: 'btn small', onclick: () => { spec.points[g] = Math.max(0, (spec.points[g] ?? 0) - 1); drawLeft(); upd(); } }, '−'), h('b', { style: { width: '24px', textAlign: 'center' } }, String(spec.points[g] ?? 0)),
          h('button', { class: 'btn small', onclick: () => { if (used() < MAX_POINTS) { spec.points[g] = (spec.points[g] ?? 0) + 1; drawLeft(); upd(); } } }, '＋'))),
        h('p', { class: 'muted' }, '每点给对应能力 +2。点数用不完也可以开始。')),
      h('div', { class: 'card', style: { marginTop: '10px' } }, h('h3', null, '外貌（右侧可拖动旋转）'),
        h('div', null, '肤色'), sw(SKIN_SW, L.skin, (i) => { spec.look.skin = i; }),
        h('div', { style: { marginTop: '6px' } }, '发型与胡须'), chips(HAIR_LABEL.map((t, i) => [String(i), t] as [string, string]), String(L.hair), (v) => { spec.look.hair = Number(v); }),
        h('div', { style: { marginTop: '6px' } }, '发色'), sw(HAIR_COLORS.map((c) => '#' + c.toString(16).padStart(6, '0')), Math.max(0, HAIR_COLORS.indexOf(L.hairColor)), (i) => { spec.look.hairColor = HAIR_COLORS[i]; }),
        slider('脸宽', L.face.w, 0.9, 1.1, 0.01, (n) => { spec.look.face.w = n; }, (n) => n.toFixed(2)), slider('脸长', L.face.h, 0.94, 1.07, 0.01, (n) => { spec.look.face.h = n; }, (n) => n.toFixed(2)),
        slider('眉形', L.face.brow, 0, 1, 0.05, (n) => { spec.look.face.brow = n; }, (n) => (n < 0.35 ? '凌厉' : n > 0.7 ? '温和' : '自然')), slider('眉粗', L.face.browT, 0, 1, 0.05, (n) => { spec.look.face.browT = n; }, (n) => (n < 0.35 ? '细' : n > 0.7 ? '浓' : '中'))),
      h('div', { class: 'card', style: { marginTop: '10px' } }, h('h3', null, '存档'),
        h('div', { class: 'row' }, h('label', null, '存档名 ', h('input', { type: 'text', value: saveName, maxlength: 20, style: { width: '130px' }, onchange: (e: Event) => { saveName = (e.target as HTMLInputElement).value.slice(0, 20); } })),
          h('label', null, '赛季 ', h('select', { onchange: (e: Event) => { len = (e.target as HTMLSelectElement).value as SeasonLength; } }, ...(['short', 'standard', 'full'] as SeasonLength[]).map((k) => h('option', { value: k, ...(k === len ? { selected: true } : {}) }, SEASON_LENGTH_LABEL[k])))),
          h('label', null, '难度 ', h('select', { onchange: (e: Event) => { diff = (e.target as HTMLSelectElement).value as 'easy' | 'normal' | 'hard'; } }, ...([['easy', '轻松'], ['normal', '标准'], ['hard', '硬核']] as const).map(([k, t]) => h('option', { value: k, ...(k === diff ? { selected: true } : {}) }, t)))))));
  }
  function start() {
    const slot: SlotId = SLOTS.find((x) => x !== 'exp' && !slotMeta(app.store, x)) ?? '1';
    const go = () => {
      const bg = h('div', { class: 'modal-bg' }, h('div', { class: 'card' }, h('h3', null, '生成联盟、打完第一个赛季、选秀……'), h('p', { class: 'muted' }, '大约几秒钟，请稍候。')));
      document.body.appendChild(bg);
      setTimeout(() => {
        try {
          app.prefs.difficulty = diff; app.savePrefs();
          const { save, night } = createCareerSaveWithNight({ seed: (Date.now() ^ 0x1d872b41) >>> 0, name: saveName || '我的生涯', spec, seasonLength: len, difficulty: diff });
          app.pendingCareerNight = { save, night, slot }; bg.remove(); preview?.dispose(); wantPreview = false; app.go('draftnight');
        } catch (e) { bg.remove(); modal('创建失败', h('p', null, (e as Error).message), [{ label: '关闭' }]); }
      }, 30);
    };
    if (slotMeta(app.store, slot)) modal('覆盖存档？', h('p', null, `槽位 ${slot} 已有存档，将被覆盖。`), [{ label: '覆盖', cls: 'danger', fn: go }, { label: '取消' }]); else go();
  }
  drawLeft(); drawStats();
  right.append(h('h3', { style: { marginTop: 0 } }, '预览'), canvas, h('div', { style: { marginTop: '8px' } }, stats));
  app.root.appendChild(h('div', { class: 'screen' }, h('div', { style: { maxWidth: '1060px', margin: '0 auto', padding: '14px' } },
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { wantPreview = false; preview?.dispose(); app.go('title'); } }, '← 返回'), h('h2', { style: { margin: 0 } }, '生涯球员：创建你的新秀')),
    h('p', { class: 'muted' }, '你只是一名球员：参加选秀、被某队选中，之后只打自己的比赛。教练信任决定你的首发和上场时间；训练、合同、转会都靠你自己。'),
    h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(280px,1fr) minmax(280px,1fr)', gap: '12px', alignItems: 'start' } }, left, right),
    h('div', { style: { position: 'sticky', bottom: 0, padding: '10px 0', background: 'linear-gradient(transparent,var(--bg) 40%)' } }, h('button', { class: 'btn primary big', onclick: start }, '开始生涯：进入选秀')))));
  loadAthleteAsset().then((asset) => {
    if (!wantPreview) return;
    try { preview = new AthletePreview(canvas, asset); const r = canvas.getBoundingClientRect(); preview.resize(Math.max(200, r.width), 340); refreshPreview(); } catch { toast('3D 预览需要 WebGL，不影响创建。'); }
  });
}
