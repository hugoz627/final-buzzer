import type { KeyValueStore } from '../types';

/** localStorage 实现；不可用（隐私模式/文件协议）时退回内存。 */
export function createStore(): KeyValueStore {
  try {
    const t = '__fb_probe__';
    localStorage.setItem(t, '1'); localStorage.removeItem(t);
    return {
      get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v), remove: (k) => localStorage.removeItem(k),
      keys: (prefix) => { const o: string[] = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(prefix)) o.push(k); } return o; },
    };
  } catch {
    return memoryStore();
  }
}
export function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v), remove: (k) => void m.delete(k), keys: (p) => [...m.keys()].filter((k) => k.startsWith(p)) };
}
