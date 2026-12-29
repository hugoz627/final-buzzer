import { describe, expect, it } from 'vitest';
import { createLeague } from '../src/core/league';
import { advanceDay } from '../src/core/season';
import { deserialize, exportSave, importSave, loadSlot, saveSlot, serialize, migrate, slotMeta } from '../src/core/save';
import { SAVE_VERSION } from '../src/core/constants';
import { createExperienceLeague } from '../src/core/experience';
import { memoryStore } from '../src/platform/web/storage';

describe('存档', () => {
  const s = createLeague({ seed: 8, userTeam: 4, settings: { seasonLength: 'short' } });
  for (let i = 0; i < 6; i++) advanceDay(s, false);
  it('序列化往返完全一致，且读档后继续模拟结果与不存档一致', () => {
    const text = serialize(s);
    const back = deserialize(text);
    expect(serialize(back)).toBe(text);
    const a = deserialize(text), b = deserialize(text);
    for (let i = 0; i < 5; i++) { advanceDay(a, false); advanceDay(b, false); }
    expect(serialize(a)).toBe(serialize(b));
  });
  it('分槽存取与元数据', () => {
    const st = memoryStore();
    saveSlot(st, '1', s);
    const m = slotMeta(st, '1')!;
    expect(m.y).toBe(s.y); expect(m.mode).toBe('normal');
    expect(serialize(loadSlot(st, '1')!)).toBe(serialize(s));
    expect(loadSlot(st, '2')).toBeNull();
  });
  it('导入导出；版本过高或损坏被拒绝', () => {
    const text = exportSave(s);
    expect(importSave(text, '3').y).toBe(s.y);
    expect(() => importSave('not json', '3')).toThrow();
    expect(() => importSave(JSON.stringify({ format: 'x' }), '3')).toThrow();
    const raw = JSON.parse(serialize(s)); raw.version = 999;
    expect(() => migrate(raw)).toThrow(/版本/);
    const bad = JSON.parse(serialize(s)); delete bad.teams;
    expect(() => migrate(bad)).toThrow(/损坏/);
    const bad2 = JSON.parse(serialize(s)); bad2.teams[0].roster.push('nope');
    expect(() => migrate(bad2)).toThrow(/损坏/);
  });
  it('旧版本存档会走迁移链，迁移到当前版本且字段完整', () => {
    const raw = JSON.parse(serialize(s)); raw.version = 1; delete raw.career; delete (raw.players as Record<string, { look?: unknown }>)[Object.keys(raw.players)[0]].look;
    const migrated = migrate(raw);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.teams.length).toBe(30);
    expect(() => saveSlot(memoryStore(), '1', migrated)).not.toThrow();
  });
  it('体验存档与正式存档隔离：不能互相存/导入', () => {
    const st = memoryStore();
    const e = createExperienceLeague({ seed: 3, userTeam: 0 });
    expect(() => saveSlot(st, '1', e)).toThrow(/体验/);
    expect(() => saveSlot(st, 'exp', s)).toThrow();
    saveSlot(st, 'exp', e);
    expect(() => importSave(exportSave(e), '2')).toThrow(/体验/);
    expect(() => importSave(exportSave(s), 'exp')).toThrow(/正式/);
  });
});
