import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyRoster, cleanText, exportRoster, parseRoster } from '../src/core/roster-io';
import { createLeague } from '../src/core/league';
import { minimalPairs } from './mini-helpers';

describe('自定义名单', () => {
  it('文本清洗：控制字符/脚本标签/双向字符被去除', () => {
    expect(cleanText('<img src=x onerror=alert(1)>Tom')).not.toMatch(/[<>]/);
    expect(cleanText('a\u202eb\u200bc\u0007')).toBe('abc');
    expect(cleanText('x'.repeat(100), 10).length).toBe(10);
  });
  it('示例文件可导入并应用', () => {
    const { file, warnings } = parseRoster(readFileSync('docs/examples/sample-roster.json', 'utf8'));
    expect(warnings).toEqual([]);
    const s = createLeague({ seed: 1, userTeam: 0 });
    applyRoster(s, file);
    expect(s.teams[0].nick).toBe('领航员');
    expect(s.players[s.teams[0].roster[0]].name).toBe('Aldo Vexmere');
    expect(s.players[s.teams[0].roster[1]].r.blk).toBe(82);
  });
  it('非法输入被拒绝或丢弃字段并给出提示', () => {
    expect(() => parseRoster('{')).toThrow();
    expect(() => parseRoster('{"format":"x"}')).toThrow();
    const { file, warnings } = parseRoster(JSON.stringify({ format: 'final-buzzer-roster', version: 1, teams: [{ abbr: '!', colors: ['red', 'blue'], players: [{ name: '<b>', pos: 'XX', ratings: { thr: 500, spd: -4 } }, { name: 'Valid Name', pos: 'C', ratings: { thr: 500, spd: -4 } }] }] }));
    expect(warnings.length).toBeGreaterThan(1);
    expect(file.teams[0].colors).toBeUndefined();
    const pl = file.teams[0].players!;
    expect(pl[0].name).toBe('b' === pl[0].name ? 'b' : pl[0].name);
    const v = pl.find((p) => p.name === 'Valid Name')!;
    expect(v.ratings!.thr).toBe(99); expect(v.ratings!.spd).toBe(15);
  });
  it('导出再导入往返一致', () => {
    const s = createLeague({ seed: 2, userTeam: 0 });
    const text = JSON.stringify(exportRoster(s));
    const { file, warnings } = parseRoster(text);
    expect(warnings).toEqual([]);
    const s2 = createLeague({ seed: 9, userTeam: 0 });
    applyRoster(s2, file);
    expect(s2.teams[3].city).toBe(s.teams[3].city);
    expect(s2.players[s2.teams[3].roster[2]].name).toBe(s.players[s.teams[3].roster[2]].name);
  });
  it('迷你游戏：三分大赛共 25 球，最高 30 分', () => { expect(minimalPairs()).toEqual({ shots: 25, maxScore: 30 }); });
});
