import type { App } from './app';
import { loadAthleteAsset } from './render3d/athlete';
import { HeroStage, type HeroSpec } from './render3d/herostage';
import { crestEl } from './teamcrest';

export interface HubFrameSpec { mode: 'full' | 'half' | 'bust'; sideBias: number }
export type HubFrameResolver = (aspect: number) => HubFrameSpec;

export interface HubStageHandle {
  /** 切页时调用，不重建场景，只换取景规则（按当前宽高比决定构图，和样张的手机/电脑分支一致） */
  setResolver(resolver: HubFrameResolver): void;
  dispose(): void;
}

/** 软件渲染下，场景里这批材质第一次真正被画到的那一帧要现场编译 shader，实测能卡到十几秒；
 * 一旦在这台设备上测到过一次慢，整个会话就不再尝试——没必要让用户在每个经营页都重新卡一次。
 * 预算定多高：在真机独显上实测过（Apple M3 Pro，真实 Metal 渲染），本机这套场景首次编译大约
 * 2.3 秒，2500ms 的预算只比这个数大一点点，稍慢的机器、系统负载高一点就会被误判成"太慢"而永久
 * 退回静态图——调宽到 4500ms，留出安全余量，同时仍然远低于软件渲染那十几秒的量级，不会把真正
 * 太慢的情况放过去。 */
let heroTooSlowThisSession = false;
const WARMUP_BUDGET_MS = 4500;
const RENDER_INTERVAL_MS = 110; // 人像是静态摆拍，没必要按 60fps 画，省下来的时间留给页面其它交互

/** 网址加 ?hero=off 强制不挂 3D（看静态兜底长什么样）；?hero=force 忽略画质档位和预热耗时，
 * 硬挂 3D（有独立显卡/手机 GPU 但被误判成慢、想强行验证时用）。不传按正常规则：画质为
 * 'high'（桌面默认档，触屏默认 'medium'，会跳过 3D） 且 WebGL 可用 且 本会话还没测到过慢。 */
const heroParam = () => new URLSearchParams(location.search).get('hero');

/** 3D 没挂上/还没加载完时的静态兜底：球队配色渐变 + 大号队标，不是空着一片。 */
function buildFallback(spec: HeroSpec): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'hub-stage-fallback';
  el.style.background = `radial-gradient(ellipse at 50% 30%, ${spec.colors[0]}33 0%, rgba(5,6,11,0) 60%), #05060b`;
  el.appendChild(crestEl(spec.short, spec.colors, 180, spec.short));
  return el;
}

/**
 * 经营界面的持久 3D 背景（总览/阵容/赛程排名共用同一套球队主场大厅人像舞台）。
 * 只在进入某个顶层页面时 mount 一次；切 tab 时复用同一个 canvas/HeroStage，只用 setResolver 换镜头，
 * 不重建场景——重建一次要等 shader 编译。
 * 要不要真的渲染 3D（而不是显示队标静态兜底）由这里统一判定，调用方不用关心。
 */
export function mountHubStage(canvas: HTMLCanvasElement, app: App, spec: HeroSpec, initialResolver: HubFrameResolver): HubStageHandle {
  const hp = heroParam();
  const fallback = buildFallback(spec);
  canvas.parentElement?.insertBefore(fallback, canvas);
  const showFallback = () => { canvas.style.visibility = 'hidden'; fallback.style.display = ''; };
  const showCanvas = () => { canvas.style.visibility = ''; fallback.style.display = 'none'; };
  showFallback();
  const dispose0 = () => fallback.remove();

  if (hp === 'off') return { setResolver() {}, dispose: dispose0 };
  const forced = hp === 'force';
  if (!forced && app.prefs.quality !== 'high') return { setResolver() {}, dispose: dispose0 };
  if (!forced && heroTooSlowThisSession) return { setResolver() {}, dispose: dispose0 };

  let stage: HeroStage | null = null; let raf = 0; let last = performance.now(); let dead = false;
  let resolver = initialResolver;
  let lastRenderAt = 0;
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    stage?.resize(r.width, r.height);
    const aspect = r.width / r.height;
    const f = resolver(aspect);
    stage?.applyFrame(aspect, f.mode, f.sideBias);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const frame = (now: number) => {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (document.hidden) return; // 页面不可见（切标签页/切后台）时彻底不画，省电
    const doRender = now - lastRenderAt >= RENDER_INTERVAL_MS;
    if (doRender) lastRenderAt = now;
    stage?.update(dt, doRender);
  };
  loadAthleteAsset().then((asset) => {
    if (dead) return;
    let built: HeroStage;
    try { built = new HeroStage(canvas, app.prefs.quality, asset, spec); } catch { return; }
    const warmupMs = built.warmUp();
    if (warmupMs > WARMUP_BUDGET_MS && !forced) {
      heroTooSlowThisSession = true;
      built.dispose();
      // 预热这一帧已经画到 canvas 上了：清掉，不要让一个没转到位的半成品画面定格在那——
      // 退回去就该看静态兜底，不是一张卡住的 3D 残影。
      canvas.width = canvas.width;
      return;
    }
    stage = built;
    showCanvas();
    resize();
    raf = requestAnimationFrame(frame);
  }).catch(() => { /* 低画质/无 WebGL：保留队标静态兜底，经营功能不依赖 3D */ });
  return {
    setResolver(r) { resolver = r; resize(); },
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); stage?.dispose(); fallback.remove(); },
  };
}
