/**
 * 原创球队队标：纯手绘矢量路径（viewBox 0 0 64 64），不取材任何真实球队或游戏素材。
 * 每个队标固定用动物本身的自然体色（不用球队随机配色，否则「赤狐」可能被染成青绿色），
 * 球队配色只用在一小块强调色上，做图层：深色描边（stroke）+ 主色 + 暗部/亮部图案 + 眼鼻细节。
 */
export interface CrestDef {
  name: string;
  /** 主体轮廓（描边 + 主色填充） */
  body: string;
  primary: string;
  outline: string;
  /** 暗部图案（叠加在主体上，比主色深一些，做出体块层次） */
  shade?: string;
  shadeColor?: string;
  /** 亮部/浅色块（口鼻、胸口等） */
  light?: string;
  lightColor?: string;
  /** 五官细节（眼睛、鼻头），用描边色或更深的颜色 */
  detail?: string;
  detailColor?: string;
  /** 用球队强调色的一小块（可选，做队伍归属感） */
  teamBit?: string;
}

export const CRESTS: Record<string, CrestDef> = {
  // 雷鸟 Thunderbird：正面展翅猛禽，鸟头居中有喙，闪电融进翅膀的负形里
  YCT: {
    name: '雷鸟',
    primary: '#2b2f3a', outline: '#14161c',
    body: 'M32 6 L37 15 L59 29 L52 34 L41 29 L36 40 L32 48 L28 40 L23 29 L12 34 L5 29 L27 15 Z',
    shade: 'M32 10 L35 16 L48 25 L44 28 L37 25 L34 33 L32 38 L30 33 L27 25 L20 28 L16 25 L29 16 Z', shadeColor: '#1b1d24',
    light: 'M32 16 L34 22 L32 30 L30 22 Z', lightColor: '#ffd84a',
    detail: 'M28 19 L24 30 L29 28 L26 40 L36 24 L31 26 Z', detailColor: '#ffe98a',
    teamBit: 'M32 44 L35 50 L32 56 L29 50 Z',
  },
  // 赤狐 Red Fox：正脸狐头，主色固定赤橙（不随机染色），白色口鼻斑，深色鼻头和眼睛
  RCF: {
    name: '赤狐',
    primary: '#d6531f', outline: '#5c2408',
    body: 'M14 2 L24 20 L32 13 L40 20 L50 2 L54 28 C54 41 45 52 32 60 C19 52 10 41 10 28 Z',
    shade: 'M14 2 L24 20 L20 27 L10 28 Z M50 2 L40 20 L44 27 L54 28 Z', shadeColor: '#a53e15',
    light: 'M32 32 C40 32 43 40 40 46 C38 50 35 53 32 55 C29 53 26 50 24 46 C21 40 24 32 32 32 Z', lightColor: '#fbead8',
    detail: 'M32 44 L34 48 L32 52 L30 48 Z M22 24 A2.6 2.6 0 1 1 22 24.2 Z M42 24 A2.6 2.6 0 1 1 42 24.2 Z', detailColor: '#3a1708',
    teamBit: 'M14 2 L10 11 L18 10 Z M50 2 L54 11 L46 10 Z',
  },
  // 海豚 Dolphin：跃起侧身，长吻、背鳍、分叉尾鳍，自然青灰体色、白色腹部
  YSD: {
    name: '海豚',
    primary: '#5b7b8c', outline: '#263640',
    body: 'M4 34 L14 28 L22 20 L28 18 L32 6 L36 18 L46 22 L54 28 L62 20 L54 32 L62 40 L50 34 L38 36 L26 38 L14 38 Z',
    shade: 'M28 18 L32 6 L36 18 L46 22 L40 22 Z', shadeColor: '#3f5866',
    light: 'M4 34 L14 28 L18 32 L14 38 Z', lightColor: '#eef4f6',
    detail: 'M23 22 A1.6 1.6 0 1 1 23 22.2 Z M5 33 L8 34 L5 36 Z', detailColor: '#1c262c',
    teamBit: 'M46 22 L54 28 L50 30 L44 25 Z',
  },
  // 北狼 Wolf：正脸窄长口鼻，耳朵更竖更靠拢，露出獠牙，自然灰白体色
  XYW: {
    name: '北狼',
    primary: '#9a9d9f', outline: '#232321',
    body: 'M17 4 L25 22 L32 16 L39 22 L47 4 L51 29 C51 45 42 57 32 63 C22 57 13 45 13 29 Z',
    shade: 'M17 4 L25 22 L21 28 L12 27 Z M47 4 L39 22 L43 28 L52 27 Z', shadeColor: '#67696a',
    light: 'M32 36 C39 36 42 44 39 50 C37 54 34 58 32 60 C30 58 27 54 25 50 C22 44 25 36 32 36 Z', lightColor: '#f5f3ef',
    detail: 'M24 25 A1.6 1.6 0 1 1 24 25.2 Z M40 25 A1.6 1.6 0 1 1 40 25.2 Z M28 52 L31 48 L31 55 Z M36 52 L33 48 L33 55 Z', detailColor: '#1c1b19',
    teamBit: 'M17 4 L13 13 L21 12 Z M47 4 L51 13 L43 12 Z',
  },
};

function svgPath(d: string, fill: string, stroke?: string): string {
  return `<path d="${d}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="1.6"` : ''}/>`;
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
  const parts = [svgPath(def.body, def.primary, def.outline)];
  if (def.shade) parts.push(svgPath(def.shade, def.shadeColor!));
  if (def.light) parts.push(svgPath(def.light, def.lightColor!));
  if (def.teamBit) parts.push(svgPath(def.teamBit, secondary));
  if (def.detail) parts.push(svgPath(def.detail, def.detailColor!));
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
  const path = (d: string, fill: string, stroke?: string) => {
    const p = document.createElementNS(SVG_NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', fill);
    if (stroke) { p.setAttribute('stroke', stroke); p.setAttribute('stroke-width', '1.6'); }
    return p;
  };
  if (!def) {
    const circle = document.createElementNS(SVG_NS, 'circle'); circle.setAttribute('cx', '32'); circle.setAttribute('cy', '32'); circle.setAttribute('r', '30'); circle.setAttribute('fill', primary);
    const text = document.createElementNS(SVG_NS, 'text'); text.setAttribute('x', '32'); text.setAttribute('y', '39'); text.setAttribute('text-anchor', 'middle'); text.setAttribute('font-size', '22'); text.setAttribute('font-weight', '700'); text.setAttribute('fill', secondary); text.setAttribute('font-family', 'system-ui,sans-serif');
    text.textContent = (name ?? abbr).slice(0, 2);
    svg.append(circle, text); return svg;
  }
  svg.appendChild(path(def.body, def.primary, def.outline));
  if (def.shade) svg.appendChild(path(def.shade, def.shadeColor!));
  if (def.light) svg.appendChild(path(def.light, def.lightColor!));
  if (def.teamBit) svg.appendChild(path(def.teamBit, secondary));
  if (def.detail) svg.appendChild(path(def.detail, def.detailColor!));
  return svg;
}
