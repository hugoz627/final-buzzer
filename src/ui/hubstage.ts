import type { App } from './app';
import { loadAthleteAsset } from './render3d/athlete';
import { HeroStage, type HeroSpec } from './render3d/herostage';

export interface HubFrameSpec { mode: 'full' | 'half' | 'bust'; sideBias: number }
export type HubFrameResolver = (aspect: number) => HubFrameSpec;

export interface HubStageHandle {
  /** 切页时调用，不重建场景，只换取景规则（按当前宽高比决定构图，和样张的手机/电脑分支一致） */
  setResolver(resolver: HubFrameResolver): void;
  dispose(): void;
}

/** 软件渲染下，场景里这批材质第一次真正被画到的那一帧要现场编译 shader，实测能卡到十几秒；
 * 一旦在这台设备上测到过一次慢，整个会话就不再尝试——没必要让用户在每个经营页都重新卡一次。 */
let heroTooSlowThisSession = false;
const WARMUP_BUDGET_MS = 2500;
const RENDER_INTERVAL_MS = 110; // 人像是静态摆拍，没必要按 60fps 画，省下来的时间留给页面其它交互

/**
 * 经营界面的持久 3D 背景（总览/阵容/赛程排名共用同一套球队主场大厅人像舞台）。
 * 只在进入某个顶层页面时 mount 一次；切 tab 时复用同一个 canvas/HeroStage，只用 setResolver 换镜头，
 * 不重建场景——重建一次要等 shader 编译。
 */
export function mountHubStage(canvas: HTMLCanvasElement, app: App, spec: HeroSpec, initialResolver: HubFrameResolver): HubStageHandle {
  if (heroTooSlowThisSession) return { setResolver() {}, dispose() {} };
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
    if (warmupMs > WARMUP_BUDGET_MS) { heroTooSlowThisSession = true; built.dispose(); return; }
    stage = built;
    resize();
    raf = requestAnimationFrame(frame);
  }).catch(() => { /* 低画质/无 WebGL：保留静态背景，经营功能不依赖 3D */ });
  return {
    setResolver(r) { resolver = r; resize(); },
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); stage?.dispose(); },
  };
}
