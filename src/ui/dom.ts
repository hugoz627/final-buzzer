type Child = Node | string | number | null | undefined | false;
/** 构建 DOM。文本一律走 textContent，绝不解析 HTML——用户导入的名字也经此显示。 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown> | null, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v as object);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'dataset') for (const [dk, dv] of Object.entries(v as object)) el.dataset[dk] = String(dv);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  const add = (c: Child | Child[]) => { if (Array.isArray(c)) c.forEach(add); else if (c != null && c !== false) el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); };
  kids.forEach(add);
  return el;
}
export function clear(el: Element) { while (el.firstChild) el.removeChild(el.firstChild); }
export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;
