import { POSITIONS, RATING_KEYS, type Pos, type Ratings } from './constants';
import { clamp } from './rng';
import { ovr } from './player';
import type { GameSave } from './types';

export const ROSTER_FORMAT = 'final-buzzer-roster';
export interface RosterPlayer { name: string; pos: Pos; age?: number; height?: number; num?: number; pot?: number; ratings?: Partial<Ratings> }
export interface RosterTeam { city?: string; nick?: string; abbr?: string; colors?: [string, string]; players?: RosterPlayer[] }
export interface RosterFile { format: typeof ROSTER_FORMAT; version: 1; name?: string; teams: RosterTeam[] }

/** 清洗用户文本：去掉控制字符、零宽/双向控制字符、尖括号；截断长度。显示时仍然只用 textContent。 */
export function cleanText(v: unknown, max = 24): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}
const COLOR = /^#[0-9a-fA-F]{6}$/;
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d);

export function parseRoster(text: string): { file: RosterFile; warnings: string[] } {
  if (text.length > 2_000_000) throw new Error('文件过大。');
  let raw: unknown; try { raw = JSON.parse(text); } catch { throw new Error('不是有效的 JSON。'); }
  const o = raw as Partial<RosterFile> | null;
  if (!o || typeof o !== 'object' || o.format !== ROSTER_FORMAT) throw new Error('这不是名单文件（缺少 format: "final-buzzer-roster"）。');
  if (o.version !== 1) throw new Error(`不支持的名单版本 ${String(o.version)}。`);
  if (!Array.isArray(o.teams) || o.teams.length === 0) throw new Error('名单里没有球队。');
  const warnings: string[] = [];
  if (o.teams.length > 30) warnings.push('球队超过 30 支，多余的被忽略。');
  const teams: RosterTeam[] = o.teams.slice(0, 30).map((t, ti) => {
    const rt: RosterTeam = {};
    const city = cleanText(t?.city, 8), nick = cleanText(t?.nick, 8);
    if (city) rt.city = city; if (nick) rt.nick = nick;
    const abbr = cleanText(t?.abbr, 4).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (abbr.length >= 2) rt.abbr = abbr; else if (t?.abbr != null) warnings.push(`第 ${ti + 1} 队缩写无效（需要 2–4 位字母/数字）。`);
    if (Array.isArray(t?.colors) && t.colors.length === 2 && t.colors.every((c) => typeof c === 'string' && COLOR.test(c))) rt.colors = [t.colors[0], t.colors[1]];
    else if (t?.colors != null) warnings.push(`第 ${ti + 1} 队配色无效（需要两个 #rrggbb）。`);
    if (Array.isArray(t?.players)) {
      if (t.players.length > 15) warnings.push(`第 ${ti + 1} 队球员超过 15 人，多余的被忽略。`);
      rt.players = t.players.slice(0, 15).flatMap((p, pi): RosterPlayer[] => {
        const name = cleanText(p?.name, 24);
        if (name.length < 2) { warnings.push(`第 ${ti + 1} 队第 ${pi + 1} 人姓名无效，已跳过。`); return []; }
        const pos = (POSITIONS as readonly string[]).includes(p?.pos as string) ? (p.pos as Pos) : 'SF';
        const rp: RosterPlayer = { name, pos };
        if (p.age != null) rp.age = num(p.age, 18, 42, 26);
        if (p.height != null) rp.height = num(p.height, 170, 230, 198);
        if (p.num != null) rp.num = num(p.num, 0, 99, 0);
        if (p.pot != null) rp.pot = num(p.pot, 20, 99, 60);
        if (p.ratings && typeof p.ratings === 'object') { rp.ratings = {}; for (const k of RATING_KEYS) { const v = (p.ratings as Record<string, unknown>)[k]; if (v != null) rp.ratings[k] = num(v, 15, 99, 50); } }
        return [rp];
      });
    }
    return rt;
  });
  return { file: { format: ROSTER_FORMAT, version: 1, name: cleanText(o.name, 30) || undefined, teams }, warnings };
}

/** 把名单应用到存档（按球队序号、球员顺序对应）。 */
export function applyRoster(s: GameSave, f: RosterFile): void {
  f.teams.forEach((rt, i) => {
    const t = s.teams[i]; if (!t) return;
    if (rt.city) t.city = rt.city; if (rt.nick) t.nick = rt.nick; if (rt.abbr) t.abbr = rt.abbr; if (rt.colors) t.colors = rt.colors;
    rt.players?.forEach((rp, j) => {
      const p = s.players[t.roster[j]]; if (!p) return;
      p.name = rp.name; p.pos = rp.pos;
      if (rp.age) p.age = rp.age; if (rp.height) p.height = rp.height; if (rp.num != null) p.num = rp.num;
      if (rp.ratings) for (const k of RATING_KEYS) if (rp.ratings[k] != null) p.r[k] = rp.ratings[k] as number;
      p.pot = Math.max(rp.pot ?? p.pot, ovr(p));
    });
  });
  // 重名处理
  const seen = new Set<string>();
  for (const p of Object.values(s.players)) { let n = p.name; let k = 2; while (seen.has(n)) n = `${p.name} ${k++}`; p.name = n; seen.add(n); }
}

export function exportRoster(s: GameSave): RosterFile {
  return { format: ROSTER_FORMAT, version: 1, name: s.name, teams: s.teams.map((t) => ({ city: t.city, nick: t.nick, abbr: t.abbr, colors: t.colors, players: t.roster.map((id) => { const p = s.players[id]; return { name: p.name, pos: p.pos, age: p.age, height: p.height, num: p.num, pot: p.pot, ratings: { ...p.r } }; }) })) };
}
