import { SAVE_VERSION } from './constants';
import type { GameMode, GameSave } from './types';
import type { KeyValueStore } from '../platform/types';

export const SLOTS = ['1', '2', '3', '4', 'exp'] as const;
export type SlotId = (typeof SLOTS)[number];
export const FORMAT = 'final-buzzer-save';

/** 版本迁移：key 为「从该版本升到下一版本」。 */
export const migrations: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // 1 → 2：新增生涯球员（career / Player.look 等可选字段），旧存档无需改动
  1: (r) => r,
};

export function migrate(raw: Record<string, unknown>): GameSave {
  let v = Number(raw.version ?? 0);
  if (!Number.isFinite(v) || v < 0 || v > SAVE_VERSION) throw new Error(`存档版本 ${String(raw.version)} 不受支持（当前 ${SAVE_VERSION}）。`);
  let cur = raw;
  while (v < SAVE_VERSION) { const m = migrations[v]; cur = m ? m(cur) : cur; v++; cur.version = v; }
  return validate(cur);
}

export function validate(raw: Record<string, unknown>): GameSave {
  const need = ['teams', 'players', 'sched', 'settings', 'y', 'phase', 'user', 'mode', 'picks'];
  for (const k of need) if (!(k in raw)) throw new Error(`存档损坏：缺少 ${k}`);
  const s = raw as unknown as GameSave;
  if (!Array.isArray(s.teams) || s.teams.length !== 30) throw new Error('存档损坏：球队数量不对');
  if (s.mode !== 'normal' && s.mode !== 'experience') throw new Error('存档损坏：模式未知');
  if (typeof s.players !== 'object' || s.players == null) throw new Error('存档损坏：球员数据');
  for (const t of s.teams) for (const id of t.roster) if (!s.players[id]) throw new Error('存档损坏：阵容引用了不存在的球员');
  s.flags ??= {}; s.events ??= []; s.news ??= []; s.summaries ??= []; s.hof ??= []; s.retired ??= []; s.records ??= []; s.retiredJerseys ??= []; s.champions ??= [];
  return s;
}

/** 控制体积：压缩日志与历史。 */
export function compact(s: GameSave): void {
  if (s.news.length > 40) s.news.length = 40;
  for (const p of Object.values(s.players)) { if (p.hist.length > 20) p.hist.splice(0, p.hist.length - 20); if (p.awards && p.awards.length > 14) p.awards.splice(0, p.awards.length - 14); }
  if (s.summaries.length > 50) s.summaries.splice(0, s.summaries.length - 50);
  if (s.retired.length > 300) s.retired.splice(0, s.retired.length - 300);
  s.box = null;
  // 已完成的赛程：只保留比分，去掉空字段
  for (const g of s.sched) { if (g.ot === 0) delete g.ot; if (g.po === undefined) delete g.po; }
}

export function serialize(s: GameSave): string { return JSON.stringify(s); }
export function deserialize(text: string): GameSave {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('存档不是有效的 JSON。'); }
  if (typeof raw !== 'object' || raw == null) throw new Error('存档格式错误。');
  return migrate(raw as Record<string, unknown>);
}

export interface SlotMeta { slot: SlotId; name: string; y: number; team: string; mode: GameMode; phase: string; savedAt: number; record: string; bytes: number }
const key = (slot: SlotId) => `fb:slot:${slot}`;
const metaKey = (slot: SlotId) => `fb:meta:${slot}`;

export function saveSlot(store: KeyValueStore, slot: SlotId, s: GameSave): void {
  if ((slot === 'exp') !== (s.mode === 'experience')) throw new Error('体验模式只能存到体验槽，正式存档不能存进体验槽。');
  compact(s);
  const text = serialize(s);
  const t = s.teams[s.user];
  const meta: SlotMeta = { slot, name: s.name, y: s.y, team: `${t.city}${t.nick}`, mode: s.mode, phase: s.phase, savedAt: Date.now(), record: `${t.rec.w}-${t.rec.l}`, bytes: text.length };
  store.set(key(slot), text); store.set(metaKey(slot), JSON.stringify(meta));
}
export function loadSlot(store: KeyValueStore, slot: SlotId): GameSave | null {
  const t = store.get(key(slot)); if (!t) return null;
  const s = deserialize(t);
  if ((slot === 'exp') !== (s.mode === 'experience')) throw new Error('存档与槽位类型不匹配。');
  return s;
}
export function slotMeta(store: KeyValueStore, slot: SlotId): SlotMeta | null {
  const m = store.get(metaKey(slot)); if (!m) return null;
  try { return JSON.parse(m) as SlotMeta; } catch { return null; }
}
export function deleteSlot(store: KeyValueStore, slot: SlotId) { store.remove(key(slot)); store.remove(metaKey(slot)); }

export function exportSave(s: GameSave): string {
  compact(s);
  return JSON.stringify({ format: FORMAT, version: s.version, mode: s.mode, data: s });
}
/** 导入：体验模式文件不能进正式槽（反之亦然）。 */
export function importSave(text: string, target: SlotId): GameSave {
  let o: unknown; try { o = JSON.parse(text); } catch { throw new Error('文件不是有效的 JSON。'); }
  const w = o as { format?: string; data?: Record<string, unknown>; mode?: string };
  if (!w || w.format !== FORMAT || !w.data) throw new Error('这不是《终场哨响》存档文件。');
  const s = migrate(w.data);
  if (s.mode === 'experience' && target !== 'exp') throw new Error('体验模式存档不能导入到正式槽。');
  if (s.mode === 'normal' && target === 'exp') throw new Error('正式存档不能导入体验槽。');
  return s;
}
