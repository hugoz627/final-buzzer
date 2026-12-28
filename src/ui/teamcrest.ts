/** 原创球队队标：纯手绘矢量路径（viewBox 0 0 64 64），不取材任何真实球队或游戏素材。 */
export interface CrestDef {
  name: string;
  /** 主体轮廓（填主色） */
  body: string;
  /** 次色细节（可选，叠加在主体之上） */
  accent?: string;
}

export const CRESTS: Record<string, CrestDef> = {
  // 雷鸟 Thunderbird：展翅俯冲的猛禽，胸口一道闪电负形
  YCT: {
    name: '雷鸟',
    body:
      'M32 6 L38 16 L58 30 L50 34 L40 29 L34 40 L30 40 L24 29 L14 34 L6 30 L26 16 Z ' +
      'M27 40 L32 54 L37 40 Z',
    accent: 'M33 17 L25 33 L31 32 L27 43 L39 26 L32 28 Z',
  },
  // 赤狐 Red Fox：正脸狐头，尖耳嵌在头形里，下巴收尖
  RCF: {
    name: '赤狐',
    body:
      'M14 2 L24 20 L32 13 L40 20 L50 2 L54 28 C54 41 45 52 32 60 C19 52 10 41 10 28 Z',
    accent: 'M32 34 L40 44 L32 57 L24 44 Z',
  },
  // 海豚 Dolphin：低多边形跃起侧身海豚
  YSD: {
    name: '海豚',
    body:
      'M8 36 L16 24 L26 14 L30 16 L34 4 L38 16 L46 14 L54 20 L62 14 L54 26 L62 34 ' +
      'L52 28 L42 34 L30 40 L18 42 Z',
  },
  // 北狼 Wolf：低多边形仰首侧脸狼头
  XYW: {
    name: '北狼',
    body:
      'M6 54 L10 32 L18 8 L28 24 L46 18 L60 24 L46 30 L34 34 L26 46 L18 56 Z',
  },
};

function svgPath(d: string, fill: string): string {
  return `<path d="${d}" fill="${fill}"/>`;
}

/** 生成队标 SVG 字符串，仅用于 dev-only 静态预览页（不接触用户文本）。正式界面用 crestEl。 */
export function crestSvg(abbr: string, colors: [string, string], size: number, name?: string): string {
  const [primary, secondary] = colors;
  const def = CRESTS[abbr];
  if (!def) {
    const label = (name ?? abbr).slice(0, 2);
    return (
      `<svg width="${size}" height="${size}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">` +
      `<circle cx="32" cy="32" r="30" fill="${primary}"/>` +
      `<text x="32" y="39" text-anchor="middle" font-size="22" font-weight="700" fill="${secondary}" font-family="system-ui,sans-serif">${label}</text>` +
      `</svg>`
    );
  }
  const parts = [svgPath(def.body, primary)];
  if (def.accent) parts.push(svgPath(def.accent, secondary));
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">` +
    parts.join('') +
    `</svg>`
  );
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** 生成队标 SVG 元素（正式界面用，纯 DOM 构造，不经 innerHTML）；暂未设计的球队回退为圆形+缩写。 */
export function crestEl(abbr: string, colors: [string, string], size: number, name?: string): SVGSVGElement {
  const [primary, secondary] = colors;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size)); svg.setAttribute('viewBox', '0 0 64 64');
  const def = CRESTS[abbr];
  const path = (d: string, fill: string) => { const p = document.createElementNS(SVG_NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', fill); return p; };
  if (!def) {
    const circle = document.createElementNS(SVG_NS, 'circle'); circle.setAttribute('cx', '32'); circle.setAttribute('cy', '32'); circle.setAttribute('r', '30'); circle.setAttribute('fill', primary);
    const text = document.createElementNS(SVG_NS, 'text'); text.setAttribute('x', '32'); text.setAttribute('y', '39'); text.setAttribute('text-anchor', 'middle'); text.setAttribute('font-size', '22'); text.setAttribute('font-weight', '700'); text.setAttribute('fill', secondary); text.setAttribute('font-family', 'system-ui,sans-serif');
    text.textContent = (name ?? abbr).slice(0, 2);
    svg.append(circle, text); return svg;
  }
  svg.appendChild(path(def.body, primary));
  if (def.accent) svg.appendChild(path(def.accent, secondary));
  return svg;
}
