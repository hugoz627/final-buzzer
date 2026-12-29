import { COURT_L, COURT_W, HOOP_Y, RIM_H, FT_DIST } from '../constants';
import { Rng, clamp } from '../rng';
import {
  accelOf, aiTimingSigma, blockProb, dribbleLoseProb, fatigueMult, interceptProb, ovrOf, passErrorProb, reboundWeight,
  shootingFoulProb, shotProb, sprintSpeed, stealProb,
} from '../ability';
import { emptyStat, type Player, type Tactics } from '../types';
import {
  attackDir, defaultRules, dist, hoopX, isThreeAt, noIntent, normalize, openness, other, spotXY,
  type Ball, type Intent, type LG, type LP, type LiveRules, type Side, type SideTeam, type ShotInfo,
} from './model';
import { aiIntent, chooseInboundTarget, planPossession } from './ai';

export interface LiveTeamIn {
  id: number; name: string; abbr: string; short?: string; colors: [string, string]; tactics: Tactics;
  players: Player[]; lineup: string[]; user?: boolean; minutes?: Record<string, number>;
}
export interface LiveOpts {
  home: LiveTeamIn; away: LiveTeamIn; seed: number; rules?: Partial<LiveRules>;
  control?: { side: 0 | 1; mode: 'team' | 'single'; pid?: string } | null;
  autoResume?: boolean;
}
export interface LiveGame extends LG { autoResume: boolean; humanIntent: [Intent, Intent]; gt: number; minutesPlan: [Record<string, number>, Record<string, number>]; }

const GAME_QSEC = 720;

function mkLP(p: Player, side: 0 | 1, idx: number): LP {
  return {
    p, id: p.id, side, idx, name: p.name, num: p.num, pos: p.pos, r: p.r, h: p.height,
    x: 0, y: 0, vx: 0, vy: 0, fx: side === 0 ? 1 : -1, fy: 0, energy: 100, onCourt: false, fouls: 0, out: false,
    st: emptyStat(), minF: 0, act: 'none', actT: 0, actDur: 0, meter: 0, shotKind: 'mid', prevShoot: false, shotTarget: 0,
    stun: 0, slow: 0, burst: 0, jumpT: 0, jumpCd: 0, stealCd: 0, moveCd: 0, carryT: 0, mark: null, hist: [],
    ai: { t: 0, spot: '', cutT: 0, stealT: 0, dec: 0, pnr: 0, wantT: 0 }, intent: noIntent(), asstFrom: null, pm: 0, sub: false, face: 0, stride: 0, spotX: 0, spotY: 0, anim: { follow: 0, pass: 0, swipe: 0, land: 0 },
    react: 0, reactKind: 'cheer',
  };
}
export const ovrLP = (p: LP) => ovrOf(p.r, p.h);

export function createLive(o: LiveOpts): LiveGame {
  const rules = { ...defaultRules(), ...(o.rules ?? {}) };
  const rng = new Rng(o.seed);
  const mkSide = (t: LiveTeamIn, si: 0 | 1): Side => {
    const team: SideTeam = { id: t.id, name: t.name, abbr: t.abbr, short: t.short ?? t.abbr, colors: t.colors, tactics: { ...t.tactics }, user: !!t.user };
    const all = t.players.filter((p) => !p.inj || p.inj.games <= 0).map((p, i) => mkLP(p, si, i));
    const starters = t.lineup.map((id) => all.find((l) => l.id === id)).filter(Boolean) as LP[];
    for (const l of all) if (starters.length < 5 && !starters.includes(l)) starters.push(l);
    for (const l of starters.slice(0, 5)) { l.onCourt = true; l.sub = false; }
    return {
      team, all, court: starters.slice(0, 5), timeouts: rules.timeouts, fouls: 0, run: 0, autoSubs: true,
      plan: { mode: 'half', t: 0, screener: null, handler: null, phase: 0, side: 1 }, subQueue: [], ctl: null, ctlMode: 'none', ctlLock: 0, qs: [], shuffleT: 0, timeoutsUsed: 0,
    };
  };
  const clockRate = GAME_QSEC / rules.quarterSec;
  const sides: [Side, Side] = [mkSide(o.home, 0), mkSide(o.away, 1)];
  const ball: Ball = { x: COURT_L / 2, y: HOOP_Y, z: 1, vx: 0, vy: 0, vz: 0, mode: 'dead', holder: null, passer: null, target: null, passT: 0, passDur: 0, fromX: 0, fromY: 0, shot: null, reb: null, lastTouch: null, bounce: 0, icpt: null, err: false };
  const g: LiveGame = {
    rng, rules, clockRate, sides, q: 1, t: rules.quarters > 0 ? GAME_QSEC : 0, sc: rules.shotClock, scOn: false, score: [0, 0], off: 0, phase: 'tip', phaseT: 0, ball, ft: null,
    events: [], time: 0, ot: 0, over: false, winner: -1, inbound: null, resume: null, pendingQuarterEnd: false, lastScoreT: 0, tipSide: 0, possCount: [0, 0], clockStopped: true,
    foulBonusAt: 5, teamPoss: 0, paused: false, shotsInAir: 0, slowT: 0, stats: { poss: 0 }, autoResume: o.autoResume ?? false,
    humanIntent: [noIntent(), noIntent()], gt: 0, minutesPlan: [o.home.minutes ?? {}, o.away.minutes ?? {}],
  };
  if (o.control) {
    const sd = sides[o.control.side];
    sd.ctlMode = o.control.mode;
    sd.ctl = o.control.pid && (sd.court.some((l) => l.id === o.control!.pid) || (rules.careerMode && sd.all.some((l) => l.id === o.control!.pid))) ? o.control.pid : sd.court[0].id;
  }
  g.tipSide = rng.chance(0.5) ? 0 : 1;
  for (const s of sides) s.qs = [0];
  startPeriod(g, true);
  return g;
}

// =============== 阶段辅助 ===============
export function emit(g: LG, e: LG['events'][number]) { g.events.push(e); }

function placeFormation(g: LG, offSide: 0 | 1) {
  const off = g.sides[offSide], def = g.sides[other(offSide)];
  const spots: [number, number][] = [[10, 0], [8.5, -5], [8.5, 5], [11, -3], [11, 3]];
  off.court.forEach((p, i) => { const s = spotXY(g, offSide, spots[i][0] + 3, spots[i][1]); p.x = s.x; p.y = s.y; p.vx = p.vy = 0; p.act = 'none'; p.actT = 0; });
  const dspots: [number, number][] = [[9, 0], [7, -4], [7, 4], [4, -2], [4, 2]];
  def.court.forEach((p, i) => { const s = spotXY(g, offSide, dspots[i][0] + 2, dspots[i][1]); p.x = s.x; p.y = s.y; p.vx = p.vy = 0; p.act = 'none'; p.actT = 0; });
}

function startPeriod(g: LiveGame, first: boolean) {
  g.sides.forEach((s) => { s.fouls = 0; s.plan.mode = 'half'; });
  let off: 0 | 1;
  if (first) off = g.tipSide;
  else if (g.q === 2 || g.q === 3) off = other(g.tipSide); else if (g.q === 4) off = g.tipSide; else off = g.rng.chance(0.5) ? 0 : 1;
  g.off = off;
  placeFormation(g, off);
  g.ball.holder = null; g.ball.mode = 'dead'; g.ball.shot = null; g.ball.reb = null;
  g.ft = null; g.pendingQuarterEnd = false; g.shotsInAir = 0;
  processSubs(g, true);
  if (first) emit(g, { k: 'tip' });
  beginInbound(g, off, 'side', COURT_L / 2, g.rng.chance(0.5) ? 0.2 : COURT_W - 0.2);
  g.phase = 'break'; g.resume = 'inbound'; g.phaseT = 0;
  if (g.autoResume) resumePlay(g);
}

/** 暂停/节间/暂停后继续 */
export function resumePlay(g: LiveGame) {
  if (g.phase === 'break' || g.phase === 'timeout' || g.phase === 'paused' || g.phase === 'tip') {
    if (g.phase !== 'paused') processSubs(g, true);
    g.phase = g.resume ?? 'live'; g.resume = null; g.phaseT = 0;
    if (g.phase === 'inbound' && g.inbound) { g.inbound.t = 0; }
  }
}
export function pauseGame(g: LiveGame) { if (g.phase === 'live' || g.phase === 'inbound' || g.phase === 'ft') { g.resume = g.phase; g.phase = 'paused'; } }

export function beginInbound(g: LiveGame, side: 0 | 1, kind: 'baseline' | 'side', x?: number, y?: number) {
  g.off = side; g.phase = 'inbound'; g.phaseT = 0; g.scOn = false; g.sc = g.rules.shotClock;
  const dir = attackDir(g, side);
  let ix: number, iy: number;
  if (kind === 'baseline') { ix = dir > 0 ? 0.2 : COURT_L - 0.2; iy = HOOP_Y + (g.rng.chance(0.5) ? -1 : 1) * 1.2; }
  else { ix = clamp(x ?? COURT_L / 2, 1.5, COURT_L - 1.5); iy = (y ?? 0.2) < HOOP_Y ? 0.2 : COURT_W - 0.2; }
  const sd = g.sides[side];
  // 选发球人：离发球点最近的非大个子优先
  const cands = sd.court.filter((p) => !p.out);
  cands.sort((a, b) => dist(a, { x: ix, y: iy }) - dist(b, { x: ix, y: iy }));
  const who = cands.find((p) => p.pos !== 'C') ?? cands[0];
  who.x = ix; who.y = iy; who.vx = who.vy = 0;
  g.ball.holder = who; g.ball.mode = 'held'; g.ball.x = ix; g.ball.y = iy; g.ball.shot = null; g.ball.reb = null;
  g.inbound = { x: ix, y: iy, who, t: 0, passTo: null, kind };
  g.sides.forEach((s) => { for (const p of s.court) { p.act = 'none'; p.actT = 0; p.stun = 0; p.jumpT = 0; } });
  planPossession(g, side, 'inbound');
}

// =============== 犯规/罚球 ===============
function foul(g: LiveGame, fouler: LP, victim: LP | null, why: string, shooting: boolean, ft: number, x?: number, y?: number) {
  fouler.fouls++; fouler.st.pf++;
  const fs = g.sides[fouler.side];
  fs.fouls++;
  emit(g, { k: 'whistle' });
  emit(g, { k: 'foul', p: fouler, on: victim, why, shooting, ft });
  if (fouler.fouls >= 6) { fouler.out = true; }
  const offSide = other(fouler.side);
  if (shooting && victim) { startFt(g, victim, ft, false); return; }
  const bonus = fs.fouls >= g.foulBonusAt;
  if (bonus && victim) { startFt(g, victim, 2, false); return; }
  g.ball.holder = null;
  beginInbound(g, offSide, 'side', x ?? victim?.x ?? COURT_L / 2, y ?? victim?.y ?? 0.2);
  processSubs(g, false);
}

function startFt(g: LiveGame, shooter: LP, n: number, and1: boolean) {
  g.phase = 'ft'; g.phaseT = 0; g.scOn = false;
  const offSide = shooter.side;
  const dir = attackDir(g, offSide);
  const hx = hoopX(g, offSide);
  g.ball.holder = shooter; g.ball.mode = 'held'; g.ball.shot = null; g.ball.reb = null;
  g.ft = { shooter, n, i: 0, t: 0, made: 0, and1, releaseT: 0, meter: 0, shooting: false };
  processSubs(g, false, shooter);
  // 站位：罚球线 + 禁区两侧
  shooter.x = hx - dir * FT_DIST; shooter.y = HOOP_Y; shooter.vx = shooter.vy = 0;
  const offOthers = g.sides[offSide].court.filter((p) => p !== shooter);
  const defs = g.sides[other(offSide)].court;
  const slotsDef: [number, number][] = [[1.8, -2.5], [1.8, 2.5], [3.2, -2.5], [3.2, 2.5], [4.2, 0]];
  const slotsOff: [number, number][] = [[4.6, -2.5], [4.6, 2.5], [6.5, -3.5], [6.5, 3.5]];
  defs.forEach((p, i) => { const s = spotXY(g, offSide, slotsDef[i][0] + 0.4, slotsDef[i][1]); p.x = s.x; p.y = s.y; p.vx = p.vy = 0; p.act = 'none'; p.jumpT = 0; });
  offOthers.forEach((p, i) => { const s = spotXY(g, offSide, slotsOff[i][0] + 0.5, slotsOff[i][1]); p.x = s.x; p.y = s.y; p.vx = p.vy = 0; p.act = 'none'; p.jumpT = 0; });
  shooter.act = 'ft'; shooter.actT = 0; shooter.meter = 0;
  g.ball.x = shooter.x; g.ball.y = shooter.y;
}

function stepFt(g: LiveGame, dt: number) {
  const f = g.ft!; const p = f.shooter; const ctl = g.sides[p.side].ctl === p.id && g.sides[p.side].ctlMode !== 'none';
  const hi = g.humanIntent[p.side];
  f.t += dt;
  if (!f.shooting) {
    const ready = f.t > (ctl ? 0.6 : 1.1);
    if (ctl ? (ready && hi.shoot) || f.t > 9 : ready) { f.shooting = true; f.releaseT = 0; f.meter = 0; p.prevShoot = true; p.intent = noIntent(); p.intent.releaseAt = clamp(0.9 + g.rng.normal(0, aiSigma(g, p)), 0.3, 1.1); }
    return;
  }
  f.releaseT += dt;
  const dur = 0.72 - 0.0008 * p.r.ft;
  f.meter = f.releaseT / dur; p.meter = f.meter;
  let release = false;
  if (ctl) release = (!hi.shoot && f.releaseT > 0.1) || f.meter >= 1.1;
  else release = f.meter >= p.intent.releaseAt;
  if (!release) return;
  const timing = timingQuality(g, p, f.meter);
  const prob = shotProb('ft', p.r, { open: 1, defRating: 0, heightDiff: 0, energy: p.energy, timing, moving: false });
  const made = g.rng.chance(prob);
  p.st.fta++; if (made) { p.st.ftm++; p.st.pts++; addScore(g, p.side, 1, p); f.made++; }
  f.i++;
  emit(g, { k: 'ft', p, made, i: f.i, n: f.n });
  g.ball.mode = 'shot';
  const hx = hoopX(g, p.side);
  g.ball.shot = { shooter: p, kind: 'mid', made, blocked: false, foul: false, and1: false, t: 0, dur: 0.75, fx: p.x, fy: p.y, tx: hx, ty: HOOP_Y, peak: 1.4, timing, open: 1, pts: 1, dist: FT_DIST, blocker: null, fromX: p.x, fromY: p.y };
  g.ball.holder = null; f.shooting = false; f.t = 0; p.prevShoot = false; p.meter = 0;
}

// =============== 得分/回合 ===============
function addScore(g: LiveGame, side: number, pts: number, scorer: LP | null) {
  g.score[side] += pts;
  g.sides[side].qs[g.sides[side].qs.length - 1] += pts;
  g.sides[side].run += pts; g.sides[other(side)].run = 0;
  for (const s of g.sides) for (const p of s.court) p.pm += s.team === g.sides[side].team ? pts : -pts;
  g.lastScoreT = g.gt; void scorer;
}

function endPossessionScore(g: LiveGame, scoredSide: 0 | 1) {
  // 进球后：对方底线发球
  g.ball.holder = null; g.ball.mode = 'dead';
  beginInbound(g, other(scoredSide), 'baseline');
  processSubs(g, false);
}

// =============== 换人 ===============
export function requestSub(g: LiveGame, side: 0 | 1, outId: string, inId: string) {
  const s = g.sides[side];
  s.subQueue = s.subQueue.filter(([o]) => o !== outId);
  s.subQueue.push([outId, inId]);
  if (g.phase === 'timeout' || g.phase === 'break' || g.phase === 'paused' || g.phase === 'inbound' || g.phase === 'ft') applySubs(g, side, g.phase === 'ft' ? g.ft?.shooter : undefined);
}
function applySubs(g: LiveGame, side: 0 | 1, protect?: LP) {
  const s = g.sides[side];
  const q = s.subQueue; s.subQueue = [];
  for (const [o, i] of q) {
    const out = s.court.find((p) => p.id === o), inn = s.all.find((p) => p.id === i && !p.onCourt && !p.out);
    if (!out || !inn || out === protect) { if (out === protect) s.subQueue.push([o, i]); continue; }
    swap(g, s, out, inn);
  }
}
function swap(g: LiveGame, s: Side, out: LP, inn: LP) {
  const k = s.court.indexOf(out);
  s.court[k] = inn; out.onCourt = false; inn.onCourt = true;
  inn.x = out.x; inn.y = out.y; inn.vx = out.vx; inn.vy = out.vy; inn.act = 'none'; inn.actT = 0; inn.stun = 0; inn.hist = [];
  if (g.ball.holder === out) g.ball.holder = inn;
  if (s.ctl === out.id && s.ctlMode === 'team') s.ctl = inn.id;
  if (g.inbound?.who === out) g.inbound.who = inn;
  out.act = 'none';
  emit(g, { k: 'sub', side: s.team.id === g.sides[0].team.id ? 0 : 1, inP: inn, outP: out });
}
function playScore(p: LP, g: LiveGame, s: Side): number {
  const mins = g.minutesPlan[s === g.sides[0] ? 0 : 1];
  const target = mins[p.id] ?? -1;
  const played = p.st.min;
  let sc = ovrLP(p) * (0.55 + 0.45 * fatigueMult(p.energy) * 1.0 + 0) + (p.energy - 60) * 0.12;
  if (s.ctlMode === 'single' && s.ctl === p.id && !g.rules.careerMode) sc += 14;
  if (p.fouls >= 5) sc -= 18; else if (p.fouls === 4 && g.q < 4) sc -= 6;
  if (target >= 0) sc += (target * (g.q - 1 + (1 - g.t / GAME_QSEC)) / 4 - played) * 0.5; // 按目标分钟偏向
  return sc;
}
export function processSubs(g: LiveGame, force: boolean, protect?: LP) {
  for (const si of [0, 1] as const) {
    const s = g.sides[si];
    // 犯满离场
    for (const p of s.court.slice()) if (p.out) {
      const rep = s.all.filter((x) => !x.onCourt && !x.out).sort((a, b) => playScore(b, g, s) - playScore(a, g, s))[0];
      if (rep) swap(g, s, p, rep);
    }
    applySubs(g, si, protect);
    if (!s.autoSubs) continue;
    for (let it = 0; it < 3; it++) {
      const bench = s.all.filter((x) => !x.onCourt && !x.out);
      if (!bench.length) break;
      const inn = bench.sort((a, b) => playScore(b, g, s) - playScore(a, g, s))[0];
      const outs = s.court.filter((x) => x !== protect).sort((a, b) => playScore(a, g, s) - playScore(b, g, s));
      const out = outs[0];
      if (!out) break;
      const margin = force ? 3 : 6;
      // 位置平衡：不让阵容只剩大个子/只有后卫
      const after = s.court.map((x) => (x === out ? inn : x));
      const bigs = after.filter((x) => x.pos === 'C' || x.pos === 'PF').length;
      const guards = after.filter((x) => x.pos === 'PG' || x.pos === 'SG').length;
      if (bigs > 3 || bigs < 1 || guards < 1 || guards > 3) { const alt = bench.find((b) => { const a2 = s.court.map((x) => (x === out ? b : x)); const bg = a2.filter((x) => x.pos === 'C' || x.pos === 'PF').length; const gu = a2.filter((x) => x.pos === 'PG' || x.pos === 'SG').length; return bg >= 1 && bg <= 3 && gu >= 1 && gu <= 3; }); if (!alt) break; if (playScore(alt, g, s) > playScore(out, g, s) + margin) swap(g, s, out, alt); else break; continue; }
      if (playScore(inn, g, s) > playScore(out, g, s) + margin) swap(g, s, out, inn); else break;
    }
  }
}

// =============== 暂停 ===============
export function callTimeout(g: LiveGame, side: 0 | 1): boolean {
  const s = g.sides[side];
  if (s.timeouts <= 0 || g.over) return false;
  if (g.phase !== 'live' && g.phase !== 'inbound' && g.phase !== 'ft' && g.phase !== 'paused') return false;
  if (g.phase === 'live' && g.ball.mode !== 'held') return false;
  s.timeouts--; s.timeoutsUsed++; s.run = 0; g.sides[other(side)].run = 0;
  g.resume = g.phase === 'paused' ? (g.resume ?? 'live') : g.phase; g.phase = 'timeout'; g.phaseT = 0;
  for (const sd of g.sides) for (const p of sd.court) { p.energy = Math.min(100, p.energy + 7); p.vx = p.vy = 0; }
  emit(g, { k: 'timeout', side });
  emit(g, { k: 'whistle' });
  if (g.autoResume) { processSubs(g, true); resumePlay(g); }
  return true;
}

export function switchPlayer(g: LiveGame, side: 0 | 1) {
  const s = g.sides[side];
  if (s.ctlMode !== 'team') return;
  const ref = g.ball.holder ?? { x: g.ball.x, y: g.ball.y };
  const cur = s.ctl;
  const ordered = s.court.filter((p) => p.id !== cur).sort((a, b) => dist(a, ref) - dist(b, ref));
  if (ordered[0]) { s.ctl = ordered[0].id; s.ctlLock = 1.6; }
}
export function setControlTo(g: LiveGame, side: 0 | 1, pid: string) { const s = g.sides[side]; if (s.court.some((p) => p.id === pid)) { s.ctl = pid; s.ctlLock = 1.6; } }
export function setHumanIntent(g: LiveGame, side: 0 | 1, it: Intent) { g.humanIntent[side] = it; }

// =============== 时机 ===============
export function aiSigma(g: LG, p: LP): number { return aiTimingSigma(p.r.iq, g.rules.difficulty); }
const IDEAL = 0.9;
export function timingWindow(g: LG, p: LP): number {
  return 0.07 + 0.012 * (p.r.mid + p.r.thr) / 100 * 2 + (g.rules.shotAssist && g.sides[p.side].ctl === p.id ? 0.06 : 0);
}
/** 蓄力条 → 时机质量 [-1,1] */
export function timingQuality(g: LG, p: LP, meter: number): number {
  const W = timingWindow(g, p);
  const e = Math.abs(meter - IDEAL);
  if (e <= W * 0.4) return 1;
  if (e <= W) return 1 - (e - 0.4 * W) / (0.6 * W);
  return -Math.min(1, (e - W) / 0.45);
}

// =============== 主循环 ===============
const FIXED = 1 / 60;
export function stepLive(g: LiveGame, dtReal: number) {
  let left = dtReal;
  while (left > 1e-6) { const d = Math.min(left, FIXED * 1.01); stepOnce(g, d); left -= d; }
}

function stepOnce(g: LiveGame, dtr: number) {
  if (g.over) return;
  if (g.phase === 'break' || g.phase === 'timeout' || g.phase === 'paused' || g.phase === 'ended') {
    if (g.autoResume && g.phase !== 'ended' && g.phase !== 'paused') resumePlay(g);
    return;
  }
  const dt = g.rules.slowdown ? dtr * 0.7 : dtr;
  g.time += dt; g.phaseT += dt;
  const gdt = dt * g.clockRate;
  updateControl(g, dt);
  // 意图
  for (const s of g.sides) {
    for (const p of s.court) {
      const human = s.ctl === p.id && s.ctlMode !== 'none';
      if (human) {
        const hi = g.humanIntent[p.side];
        p.intent = { ...hi };
        if (g.rules.autoDefense && g.off !== p.side && Math.hypot(hi.mx, hi.my) < 0.1 && !hi.steal && !hi.jump) { p.intent = aiIntent(g, p, dt); }
      } else p.intent = aiIntent(g, p, dt);
    }
  }
  const run = g.phase === 'live';
  // 阶段逻辑
  if (g.phase === 'inbound') stepInbound(g, dt);
  else if (g.phase === 'ft') stepFt(g, dt);
  // 移动与动作
  for (const s of g.sides) for (const p of s.court) { actions(g, p, dt); }
  for (const s of g.sides) for (const p of s.court) move(g, p, dt, gdt, run || g.phase === 'inbound');
  separate(g);
  screens(g, dt);
  ballStep(g, dt);
  // 体力恢复（板凳）
  for (const s of g.sides) for (const p of s.all) if (!p.onCourt) p.energy = Math.min(100, p.energy + 0.16 * gdt * (g.phase === 'live' ? 1 : 0.5));
  // 时钟
  if (g.phase === 'live') {
    g.gt += gdt; g.t -= gdt;
    if (g.scOn && g.ball.mode !== 'shot' && g.ball.mode !== 'rebound') g.sc -= gdt;
    for (const s of g.sides) for (const p of s.court) p.st.min += gdt / 60;
    if (g.sc <= 0 && g.scOn) shotClockViolation(g);
    if (g.t <= 0) {
      g.t = 0;
      if (!shotPending(g)) endPeriod(g); else g.pendingQuarterEnd = true;
    }
  } else if (g.pendingQuarterEnd && !shotPending(g)) { g.pendingQuarterEnd = false; endPeriod(g); }
  for (const hi of g.humanIntent) { hi.pass = -1; hi.steal = false; hi.move = false; }
}

function shotPending(g: LiveGame): boolean {
  if (g.ball.mode === 'shot' || g.ball.mode === 'rebound') return true;
  for (const s of g.sides) for (const p of s.court) if (p.act === 'shoot' || p.act === 'finish') return true;
  return false;
}

function shotClockViolation(g: LiveGame) {
  const h = g.ball.holder;
  if (!h) { g.scOn = false; return; }
  emit(g, { k: 'violation', side: h.side, why: '24秒违例' });
  emit(g, { k: 'whistle' });
  emit(g, { k: 'turnover', p: h, why: '24秒' });
  h.st.tov++; h.react = 0.6; h.reactKind = 'sad';
  g.possCount[h.side]++;
  g.ball.holder = null; h.act = 'none';
  beginInbound(g, other(h.side), 'side', h.x, h.y);
  processSubs(g, false);
}

function endPeriod(g: LiveGame) {
  emit(g, { k: 'buzzer' });
  g.ball.holder = g.ball.holder; g.scOn = false;
  const final = g.q >= g.rules.quarters;
  if (final && g.score[0] !== g.score[1]) {
    g.over = true; g.phase = 'ended'; g.winner = g.score[0] > g.score[1] ? 0 : 1; emit(g, { k: 'end' });
    for (const s of g.sides) for (const p of s.court) p.act = 'none';
    return;
  }
  g.q++;
  if (g.q > g.rules.quarters) { g.ot++; g.t = g.rules.otSec; for (const s of g.sides) s.timeouts = Math.min(s.timeouts + 1, 3); }
  else g.t = GAME_QSEC;
  // 节间恢复
  const rest = g.q === 3 ? 22 : 7;
  for (const s of g.sides) { for (const p of s.all) p.energy = Math.min(100, p.energy + rest); s.qs.push(0); }
  emit(g, { k: 'quarter', q: g.q });
  startPeriod(g, false);
}

function updateControl(g: LiveGame, dt: number) {
  for (const si of [0, 1] as const) {
    const s = g.sides[si];
    if (s.ctlMode === 'none') continue;
    s.ctlLock = Math.max(0, s.ctlLock - dt);
    if (s.ctlMode === 'single') { if (s.ctl && !s.court.some((p) => p.id === s.ctl)) { /* 被换下：保持，待重新上场 */ } continue; }
    if (!s.court.some((p) => p.id === s.ctl)) s.ctl = s.court[0].id;
    if (s.ctlLock > 0) continue;
    const b = g.ball;
    if (b.mode === 'held' && b.holder && b.holder.side === si) { if (s.ctl !== b.holder.id) s.ctl = b.holder.id; }
    else if (b.mode === 'pass' && b.target && b.target.side === si) { s.ctl = b.target.id; }
    else if (g.off !== si || b.mode === 'rebound') {
      const ref = b.mode === 'rebound' && b.reb ? { x: b.reb.x, y: b.reb.y } : b.holder ?? { x: b.x, y: b.y };
      let best = s.court[0], bd = 1e9;
      for (const p of s.court) { const d = dist(p, ref) + (p.id === s.ctl ? -0.6 : 0); if (d < bd) { bd = d; best = p; } }
      s.ctl = best.id;
    }
  }
}

// =============== 移动 ===============
function move(g: LiveGame, p: LP, dt: number, gdt: number, running: boolean) {
  const it = p.intent;
  p.ai.wantT = Math.max(0, p.ai.wantT - dt);
  p.anim.follow = Math.max(0, p.anim.follow - dt); p.anim.pass = Math.max(0, p.anim.pass - dt); p.anim.swipe = Math.max(0, p.anim.swipe - dt); p.anim.land = Math.max(0, p.anim.land - dt);
  p.stun = Math.max(0, p.stun - dt); p.slow = Math.max(0, p.slow - dt); p.burst = Math.max(0, p.burst - dt); p.react = Math.max(0, p.react - dt);
  p.jumpT = Math.max(0, p.jumpT - dt); p.jumpCd = Math.max(0, p.jumpCd - dt); p.stealCd = Math.max(0, p.stealCd - dt); p.moveCd = Math.max(0, p.moveCd - dt);
  let mx = it.mx, my = it.my;
  const mag = Math.hypot(mx, my);
  if (mag > 1) { mx /= mag; my /= mag; }
  const mm = Math.min(1, mag);
  let cap = sprintSpeed(p.r.spd) * (it.sprint ? 1 : 0.66);
  cap *= 0.8 + 0.2 * Math.pow(clamp(p.energy, 0, 100) / 100, 0.6);
  if (g.ball.holder === p) cap *= 0.94;
  if (p.burst > 0) cap *= 1.22;
  if (p.stun > 0) cap *= 0.25;
  if (p.slow > 0) cap *= 0.5;
  if (p.act === 'shoot') cap *= 0.12;
  if (p.act === 'ft' || g.phase === 'ft' || (g.phase === 'inbound' && g.inbound?.who === p)) cap = 0;
  let tvx = mx * cap * mm, tvy = my * cap * mm;
  if (p.act === 'finish') {
    const hx = hoopX(g, p.side); const [dx, dy] = normalize(hx - p.x, HOOP_Y - p.y);
    const d = Math.hypot(hx - p.x, HOOP_Y - p.y);
    const sp = d > 0.9 ? Math.max(5, Math.hypot(p.vx, p.vy) * 0.95) : 0.5;
    tvx = dx * sp; tvy = dy * sp;
  }
  const a = accelOf(p.r.spd, p.r.str) * (p.stun > 0 ? 0.3 : 1) * (p.act === 'finish' ? 1.8 : 1);
  let dvx = tvx - p.vx, dvy = tvy - p.vy;
  const dl = Math.hypot(dvx, dvy), lim = a * dt;
  if (dl > lim) { dvx = (dvx / dl) * lim; dvy = (dvy / dl) * lim; }
  p.vx += dvx; p.vy += dvy;
  p.x = clamp(p.x + p.vx * dt, 0.35, COURT_L - 0.35); p.y = clamp(p.y + p.vy * dt, 0.35, COURT_W - 0.35);
  const sp = Math.hypot(p.vx, p.vy);
  if (sp > 0.6) { const ang = Math.atan2(p.vy, p.vx); p.face = lerpAngle(p.face, ang, Math.min(1, dt * 12)); p.fx = Math.cos(p.face); p.fy = Math.sin(p.face); }
  p.stride += sp * dt * 1.8;
  // 轨迹缓存（防守反应延迟用）
  p.hist.push({ x: p.x, y: p.y }); if (p.hist.length > 30) p.hist.shift();
  // 体力
  if (g.rules.fatigue && running) {
    const endF = 1.35 - p.r.end / 200;
    const rate = sp > 4.6 && it.sprint ? 0.30 : sp > 1.5 ? 0.075 : 0.025;
    p.energy = Math.max(0, p.energy - rate * gdt * endF * (g.sides[p.side].team.tactics.pace > 0.6 ? 1.1 : 1));
  } else if (!running) p.energy = Math.min(100, p.energy + 0.05 * gdt);
}
function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t;
}

function separate(g: LiveGame) {
  const all = [...g.sides[0].court, ...g.sides[1].court];
  const R = 0.82;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (g.phase === 'ft') continue;
    const dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy);
    if (d < R && d > 1e-4) {
      const push = (R - d) * 0.5; const nx = dx / d, ny = dy / d;
      const wa = b.r.str + 30, wb = a.r.str + 30; const tot = wa + wb;
      a.x -= nx * push * 2 * (wa / tot) * 0.5 * 2 * 0.5; a.y -= ny * push * 2 * (wa / tot) * 0.5 * 2 * 0.5;
      b.x += nx * push * 2 * (wb / tot) * 0.5 * 2 * 0.5; b.y += ny * push * 2 * (wb / tot) * 0.5 * 2 * 0.5;
      a.x = clamp(a.x, 0.35, COURT_L - 0.35); b.x = clamp(b.x, 0.35, COURT_L - 0.35); a.y = clamp(a.y, 0.35, COURT_W - 0.35); b.y = clamp(b.y, 0.35, COURT_W - 0.35);
    }
  }
}

function screens(g: LiveGame, dt: number) {
  for (const s of g.sides) for (const sc of s.court) {
    if (!sc.intent.screen || Math.hypot(sc.vx, sc.vy) > 1.4) continue;
    for (const d of g.sides[other(sc.side)].court) {
      if (d.slow > 0.2 || dist(d, sc) > 0.95 || d === sc.mark) continue;
      if (Math.hypot(d.vx, d.vy) < 1.5) continue;
      if (g.rng.chance(dt * 6)) {
        const fight = clamp(0.30 + 0.004 * (d.r.iq - 50) + 0.004 * (d.r.str - sc.r.str) + (g.rules.difficulty === 'hard' ? 0.1 : 0), 0.05, 0.85);
        if (!g.rng.chance(fight)) d.slow = 0.7; else d.slow = 0.12;
      }
    }
  }
}

// =============== 动作 ===============
function actions(g: LiveGame, p: LP, dt: number) {
  const it = p.intent; const b = g.ball;
  const live = g.phase === 'live';
  const holder = b.holder === p;
  if (it.callPass && g.ball.holder !== p) p.ai.wantT = 1.2;
  // 起跳
  if (it.jump && p.jumpCd <= 0 && p.jumpT <= 0 && p.act === 'none' && (live || g.phase === 'ft')) { p.jumpT = 0.52; p.jumpCd = 0.95; p.energy = Math.max(0, p.energy - 0.8); }
  // 变向
  if (it.move && holder && p.moveCd <= 0 && live && p.act === 'none') {
    p.moveCd = 1.15; p.burst = 0.5; p.energy = Math.max(0, p.energy - 1.2);
    const d = g.sides[other(p.side)].court.slice().sort((x, y) => dist(x, p) - dist(y, p))[0];
    let beat = false;
    if (d && dist(d, p) < 2.4) {
      const pr = clamp(0.32 + 0.0075 * (p.r.hnd - d.r.pdef) + 0.003 * (p.r.spd - d.r.spd) + 0.002 * (p.r.iq - d.r.iq), 0.08, 0.8);
      if (g.rng.chance(pr)) { d.stun = 0.5; beat = true; }
    }
    emit(g, { k: 'crossover', p, beat });
  }
  // 抢断
  if (it.steal && p.stealCd <= 0 && live && p.act === 'none') {
    p.stealCd = 1.0; p.anim.swipe = 0.3;
    const h = b.holder;
    if (h && h.side !== p.side && dist(h, p) < 1.5 && h.act === 'none') {
      const toward = ((h.x - p.x) * p.fx + (h.y - p.y) * p.fy) / Math.max(0.1, dist(h, p));
      const pr = stealProb(p.r.stl, p.r.iq, h.r.hnd, h.r.iq) * (toward > 0.2 ? 1 : 0.5) * (h.stun > 0 ? 1.6 : 1) * (p.stun > 0 ? 0.3 : 1);
      if (g.rng.chance(pr)) {
        p.st.stl++; h.st.tov++; p.react = 0.5; p.reactKind = 'cheer'; h.react = 0.6; h.reactKind = 'sad';
        emit(g, { k: 'steal', p, from: h }); emit(g, { k: 'turnover', p: h, why: '被抢断' });
        b.holder = p; h.stun = 0.5; g.possCount[h.side]++;
        changePossession(g, p.side, true);
      } else if (g.rules.foulsOn && g.rng.chance(0.09 * (1.2 - p.r.iq / 150))) {
        foul(g, p, h, '打手犯规', false, 0, h.x, h.y);
      }
    }
  }
  // 传球
  if (it.pass >= 0 && holder && live && (p.act === 'none') ) { launchPass(g, p, it.pass); p.intent.pass = -1; }
  else if (it.pass >= 0 && g.phase === 'inbound' && holder) { /* 发球由 stepInbound 统一处理 */ }
  // 投篮
  const startEdge = it.shoot && !p.prevShoot;
  if (startEdge && holder && live && p.act === 'none' && p.stun <= 0.3) beginShot(g, p);
  if (p.act === 'shoot') {
    p.actT += dt; p.meter = p.actT / p.actDur;
    const release = (!it.shoot && p.actT > 0.1) || p.meter >= 1.12;
    if (release) { const m = p.meter; launchShot(g, p, timingQuality(g, p, m)); }
  } else if (p.act === 'finish') {
    p.actT += dt;
    if (p.actT >= p.actDur) { launchShot(g, p, 0); }
  } else if (p.act === 'none' && !holder) p.meter = 0;
  p.prevShoot = it.shoot;
  // 带球被断（运球失误）
  if (holder && live && p.act === 'none') {
    p.carryT += dt;
    const d = g.sides[other(p.side)].court.reduce((m, o) => Math.min(m, dist(o, p)), 9);
    if (d < 1.1) {
      const pressure = (1.1 - d) / 1.1;
      if (g.rng.chance(dribbleLoseProb(p.r.hnd, pressure) * dt)) {
        const o = g.sides[other(p.side)].court.slice().sort((x, y) => dist(x, p) - dist(y, p))[0];
        p.st.tov++; o.st.stl++; p.react = 0.6; p.reactKind = 'sad'; o.react = 0.5; o.reactKind = 'cheer';
        emit(g, { k: 'steal', p: o, from: p }); emit(g, { k: 'turnover', p, why: '运球失误' });
        b.holder = o; g.possCount[p.side]++; changePossession(g, o.side, true);
      }
    }
    // 防守犯规（压迫）与进攻犯规（冲撞）
    if (g.rules.foulsOn) {
      for (const o of g.sides[other(p.side)].court) {
        const dd = dist(o, p);
        if (dd < 1.0) {
          if (g.rng.chance(0.012 * (1.4 - o.r.iq / 100) * dt * (o.act === 'none' ? 1 : 0))) { foul(g, o, p, '防守犯规', false, 0, p.x, p.y); return; }
          const sp = Math.hypot(p.vx, p.vy);
          if (sp > 5.2 && Math.hypot(o.vx, o.vy) < 1.2 && g.rng.chance(0.2 * dt)) {
            p.st.tov++; emit(g, { k: 'turnover', p, why: '进攻犯规' }); g.possCount[p.side]++;
            foul(g, p, o, '进攻犯规', false, 0, p.x, p.y);
            if (g.phase !== 'ft') { g.ball.holder = null; beginInbound(g, other(p.side), 'side', p.x, p.y); }
            return;
          }
        }
      }
    }
  }
}

function beginShot(g: LiveGame, p: LP) {
  const hx = hoopX(g, p.side);
  const d = Math.hypot(hx - p.x, HOOP_Y - p.y);
  if (d <= 3.1) {
    // 上篮/扣篮：冲向篮筐
    const o = openness(g, p, p.x, p.y);
    const dunkP = clamp((p.r.jmp - 52) / 70 + (p.h - 192) / 70 + (p.r.fin - 55) / 150 - (1 - o.open) * 0.55, 0, 0.9);
    p.shotKind = g.rng.chance(dunkP) ? 'dunk' : 'close';
    p.act = 'finish'; p.actT = 0; p.actDur = clamp(d / 6 + 0.2, 0.3, 0.62);
  } else {
    p.shotKind = isThreeAt(hx, p.x, p.y) ? 'three' : 'mid';
    p.act = 'shoot'; p.actT = 0; p.actDur = (0.62 - 0.0009 * Math.max(p.r.thr, p.r.mid)) * (p.r.iq > 70 ? 0.96 : 1); p.meter = 0;
  }
}

function launchShot(g: LiveGame, p: LP, timing: number) {
  const hx = hoopX(g, p.side);
  const d = Math.hypot(hx - p.x, HOOP_Y - p.y);
  const finish = p.act === 'finish';
  let kind = finish ? p.shotKind : isThreeAt(hx, p.x, p.y) ? 'three' : 'mid';
  if (!finish && d <= 2.4) kind = 'close';
  const o = openness(g, p, p.x, p.y);
  const def = o.d;
  const defRating = def ? (kind === 'three' ? def.r.pdef : kind === 'mid' ? 0.55 * def.r.pdef + 0.45 * def.r.idef : 0.7 * def.r.idef + 0.3 * def.r.blk) : 0;
  const hDiff = def ? def.h - p.h : 0;
  const ctx = { open: o.open, defRating, heightDiff: hDiff, energy: p.energy, timing: finish ? 0 : timing, moving: Math.hypot(p.vx, p.vy) > 2.5 };
  let prob = shotProb(kind, p.r, ctx);
  if (!finish && kind === 'close') prob *= 0.92;
  // 盖帽
  let blocker: LP | null = null;
  for (const dd of g.sides[other(p.side)].court) {
    const dx = dist(dd, p);
    const pb = blockProb(dd.r.blk, dd.r.jmp, dd.h - p.h, dx, kind) * (dd.jumpT > 0 ? 1.8 : 0.5) * (dd.stun > 0 ? 0.2 : 1);
    if (pb > 0 && g.rng.chance(pb)) { blocker = dd; break; }
  }
  const three = kind === 'three';
  const pts = three ? 3 : 2;
  let blocked = !!blocker, made = false, foulFlag = false, and1 = false;
  if (!blocked) {
    made = g.rng.chance(prob);
    if (g.rules.foulsOn && def) {
      const pf = shootingFoulProb(kind, o.open, p.r.iq, def.r.iq) * (g.rules.difficulty === 'hard' ? 1 : 1);
      if (g.rng.chance(pf)) { if (made) { if (g.rng.chance(0.7)) { foulFlag = true; and1 = true; } } else foulFlag = true; }
    }
  } else if (g.rules.foulsOn && g.rng.chance(0.08)) foulFlag = false;
  p.st.fga += 1; if (three) p.st.tpa++;
  emit(g, { k: 'shot', p, kind, three });
  if (kind === 'dunk') emit(g, { k: 'dunk', p });
  const dur = kind === 'dunk' ? 0.3 : kind === 'close' ? 0.5 : clamp(d / 11 + 0.4, 0.62, 1.15);
  const info: ShotInfo = {
    shooter: p, kind, made, blocked, foul: foulFlag, and1, t: 0, dur, fx: p.x, fy: p.y, tx: hx, ty: HOOP_Y,
    peak: kind === 'dunk' ? 0.1 : kind === 'close' ? 0.9 : 0.9 + d * 0.1, timing, open: o.open, pts, dist: d, blocker, fromX: p.x, fromY: p.y,
  };
  g.ball.mode = 'shot'; g.ball.holder = null; g.ball.shot = info; g.ball.lastTouch = p; g.shotsInAir++;
  p.act = 'none'; p.actT = 0; p.meter = 0; p.anim.follow = 0.5; p.anim.land = 0.25;
  if (blocked && blocker) {
    blocker.st.blk++; emit(g, { k: 'block', p, by: blocker });
    // 封盖：球在近处弹开
    const ang = g.rng.float(0, Math.PI * 2); const r = g.rng.float(1.0, 2.8);
    g.ball.mode = 'rebound'; g.ball.shot = null; g.shotsInAir--;
    g.ball.reb = { t: 0.55, x: clamp(p.x + Math.cos(ang) * r, 0.6, COURT_L - 0.6), y: clamp(p.y + Math.sin(ang) * r, 0.6, COURT_W - 0.6), side: p.side };
    g.ball.fromX = p.x; g.ball.fromY = p.y;
    g.scOn = g.scOn;
  }
  // 犯规的判罚在球飞行结束后处理
}

function resolveShot(g: LiveGame, s: ShotInfo) {
  const p = s.shooter;
  g.shotsInAir = Math.max(0, g.shotsInAir - 1);
  const three = s.kind === 'three';
  if (s.made) {
    p.st.fgm++; p.st.pts += s.pts; if (three) p.st.tpm++;
    let assist: LP | null = null;
    if (p.asstFrom && g.time - p.asstFrom.t < 2.6) {
      const a = g.sides[p.side].all.find((x) => x.id === p.asstFrom!.pid);
      if (a && a !== p) { a.st.ast++; assist = a; }
    }
    addScore(g, p.side, s.pts, p);
    p.react = s.kind === 'dunk' || three ? 1.0 : 0.7; p.reactKind = 'cheer';
    emit(g, { k: 'score', p, pts: s.pts, kind: s.kind, and1: s.and1, assist });
    emit(g, { k: 'swish' });
    g.possCount[p.side]++;
    if (s.foul && s.and1) { const def = openness(g, p, s.fromX, s.fromY).d ?? g.sides[other(p.side)].court[0]; foul(g, def, p, '投篮犯规 (+1)', true, 1); return; }
    endPossessionScore(g, p.side);
  } else {
    if (s.foul) {
      const def = openness(g, p, s.fromX, s.fromY).d ?? g.sides[other(p.side)].court[0];
      emit(g, { k: 'miss', p, kind: s.kind });
      foul(g, def, p, '投篮犯规', true, three ? 3 : 2);
      return;
    }
    p.react = 0.4; p.reactKind = 'sad';
    emit(g, { k: 'miss', p, kind: s.kind }); emit(g, { k: 'rim' });
    // 球弹出，进入篮板争抢
    const dirOut = attackDir(g, p.side) * -1; // 朝场内
    const ang = g.rng.float(-1.3, 1.3);
    const far = s.kind === 'three' ? g.rng.float(2.2, 6.0) : s.kind === 'mid' ? g.rng.float(1.2, 4.2) : g.rng.float(0.5, 2.6);
    const rx = clamp(s.tx + dirOut * Math.cos(ang) * far, 0.7, COURT_L - 0.7);
    const ry = clamp(HOOP_Y + Math.sin(ang) * far * (s.kind === 'three' ? 0.9 : 1.0), 0.7, COURT_W - 0.7);
    g.ball.mode = 'rebound'; g.ball.shot = null;
    g.ball.reb = { t: 0.5 + far * 0.07, x: rx, y: ry, side: p.side };
    g.ball.fromX = s.tx; g.ball.fromY = s.ty;
  }
}

function resolveRebound(g: LiveGame) {
  const r = g.ball.reb!; g.ball.reb = null;
  const cands: { p: LP; w: number }[] = [];
  for (const s of g.sides) for (const p of s.court) {
    const d = dist(p, { x: r.x, y: r.y });
    if (d > 3.6) continue;
    const isDef = p.side !== r.side;
    let w = reboundWeight(p.r.reb, p.r.jmp, p.h, d, p.r.str, isDef) * (p.stun > 0 ? 0.3 : 1) * (isDef ? 1.45 : 1);
    if (p.jumpT > 0) w *= 1.25;
    if (g.sides[p.side].ctl === p.id && g.sides[p.side].ctlMode !== 'none') { if (p.intent.jump) w *= 1.0; }
    cands.push({ p, w });
  }
  let win: LP;
  if (!cands.length) { const all = [...g.sides[0].court, ...g.sides[1].court]; all.sort((a, b) => dist(a, { x: r.x, y: r.y }) - dist(b, { x: r.x, y: r.y })); win = all[0]; }
  else win = g.rng.weighted(cands, (c) => c.w).p;
  const off = win.side === r.side;
  if (off) win.st.orb++; else win.st.drb++;
  emit(g, { k: 'rebound', p: win, off });
  g.ball.holder = win; g.ball.mode = 'held'; win.carryT = 0; win.asstFrom = null;
  if (!off) { g.possCount[win.side]++; }
  if (g.off !== win.side) { changePossession(g, win.side, false); }
  else { g.sc = Math.max(g.sc, 14); g.scOn = true; }
  if (!off) win.vx = win.vy = 0;
}

function changePossession(g: LiveGame, side: 0 | 1, steal: boolean) {
  g.off = side; g.sc = g.rules.shotClock; g.scOn = true;
  const h = g.ball.holder; if (h) { h.asstFrom = null; h.act = 'none'; h.carryT = 0; }
  planPossession(g, side, steal ? 'transition' : 'transition');
  g.stats.poss++;
}

// =============== 球 ===============
function launchPass(g: LiveGame, p: LP, idx: number) {
  const s = g.sides[p.side];
  const target = s.court[idx];
  if (!target || target === p) return;
  const d = dist(p, target);
  const speed = 12.5 + 0.045 * p.r.pas;
  const dur = Math.max(0.14, d / speed);
  const b = g.ball;
  let intercepted: LP | null = null;
  let error = false;
  const opp = g.sides[other(p.side)].court;
  let pressure = 0;
  for (const o of opp) {
    // 点到线段的距离
    const ax = target.x - p.x, ay = target.y - p.y; const l2 = ax * ax + ay * ay || 1;
    const t = clamp(((o.x - p.x) * ax + (o.y - p.y) * ay) / l2, 0, 1);
    const px = p.x + ax * t, py = p.y + ay * t; const dd = Math.hypot(o.x - px, o.y - py);
    if (dist(o, p) < 1.4) pressure = Math.max(pressure, 1 - dist(o, p) / 1.4);
    if (dd < 1.5 && t > 0.08 && t < 0.97) {
      const pr = interceptProb(o.r.stl, o.r.iq, dd, p.r.pas, p.r.iq) * (o.stun > 0 ? 0.3 : 1);
      if (!intercepted && g.rng.chance(pr)) intercepted = o;
    }
  }
  if (!intercepted && g.rng.chance(passErrorProb(p.r.pas, p.r.iq, d, pressure))) error = true;
  b.mode = 'pass'; b.holder = null; b.passer = p; b.target = intercepted ?? target; b.passT = 0; b.passDur = dur; b.fromX = p.x; b.fromY = p.y;
  b.icpt = intercepted; b.err = error;
  b.lastTouch = p;
  p.anim.pass = 0.3;
  emit(g, { k: 'pass', from: p, to: target });
}

function ballStep(g: LiveGame, dt: number) {
  const b = g.ball;
  if (b.mode === 'held' && b.holder) {
    const h = b.holder;
    const off = 0.5;
    b.x = h.x + h.fx * off; b.y = h.y + h.fy * off;
    // 运球高度（抽象正弦）
    b.bounce += dt * (3.2 + Math.hypot(h.vx, h.vy) * 0.45);
    const ph = (b.bounce % 1);
    const prevPh = ph;
    b.z = h.act === 'shoot' || h.act === 'ft' ? 2.0 + (h.meter) * 0.4 : h.act === 'finish' ? 2.3 : 0.15 + Math.abs(Math.sin(Math.PI * prevPh)) * 0.95;
    if (ph < dt * (3.2 + Math.hypot(h.vx, h.vy) * 0.45) && h.act === 'none' && g.phase === 'live') emit(g, { k: 'bounce', p: h });
    return;
  }
  if (b.mode === 'pass') {
    b.passT += dt;
    const tg = b.target!;
    const s = clamp(b.passT / b.passDur, 0, 1);
    const err = b.err;
    let tx = tg.x, ty = tg.y;
    if (err) { tx += (g.rng.next() < 0.5 ? -1 : 1) * 2.2; ty += 1.5; }
    b.x = b.fromX + (tx - b.fromX) * s; b.y = b.fromY + (ty - b.fromY) * s;
    b.z = 1.2 + Math.sin(Math.PI * s) * 0.35;
    if (s >= 1) {
      const passer = b.passer!;
      const icpt = b.icpt;
      if (err) {
        // 传球失误：球出界，对方发球
        passer.st.tov++; passer.react = 0.6; passer.reactKind = 'sad'; emit(g, { k: 'turnover', p: passer, why: '传球失误' }); g.possCount[passer.side]++;
        b.holder = null; b.mode = 'dead';
        g.phase = 'inbound';
        beginInbound(g, other(passer.side), 'side', clamp(b.x, 2, COURT_L - 2), b.y < HOOP_Y ? 0.2 : COURT_W - 0.2);
        processSubs(g, false);
        return;
      }
      if (icpt) {
        passer.st.tov++; icpt.st.stl++; passer.react = 0.6; passer.reactKind = 'sad'; icpt.react = 0.5; icpt.reactKind = 'cheer';
        emit(g, { k: 'steal', p: icpt, from: passer }); emit(g, { k: 'turnover', p: passer, why: '传球被断' });
        b.holder = icpt; b.mode = 'held'; g.possCount[passer.side]++;
        changePossession(g, icpt.side, true);
        return;
      }
      b.holder = tg; b.mode = 'held'; tg.carryT = 0;
      tg.asstFrom = { pid: passer.id, t: g.time };
      if (g.phase === 'inbound') { g.phase = 'live'; g.scOn = true; g.stats.poss += 0; planPossession(g, tg.side, 'transition'); }
    }
    return;
  }
  if (b.mode === 'shot' && b.shot) {
    const s = b.shot; s.t += dt; const u = clamp(s.t / s.dur, 0, 1);
    b.x = s.fx + (s.tx - s.fx) * u; b.y = s.fy + (s.ty - s.fy) * u;
    const z0 = 2.2;
    b.z = z0 + (RIM_H - z0) * u + 4 * s.peak * u * (1 - u);
    if (u >= 1) { b.shot = null; if (b.holder === null && g.phase === 'ft') { ftResolve(g, s); return; } resolveShot(g, s); }
    return;
  }
  if (b.mode === 'rebound' && b.reb) {
    const r = b.reb; r.t -= dt;
    const k = clamp(1 - r.t / 0.9, 0, 1);
    b.x += (r.x - b.x) * Math.min(1, dt * 5); b.y += (r.y - b.y) * Math.min(1, dt * 5);
    b.z = Math.max(0.3, 2.6 * (1 - k) + 0.9 * Math.abs(Math.sin(k * 5)) * (1 - k) + 0.2);
    if (r.t <= 0) resolveRebound(g);
    return;
  }
}

function ftResolve(g: LiveGame, s: ShotInfo) {
  const f = g.ft!;
  const p = s.shooter;
  const last = f.i >= f.n;
  if (!last) { g.ball.holder = p; g.ball.mode = 'held'; g.ball.x = p.x; g.ball.y = p.y; return; }
  // 最后一罚
  g.ft = null; p.act = 'none';
  if (s.made) {
    // 命中：对方发球（且攻防互换）。and1 同理
    g.possCount[p.side]++;
    g.ball.holder = null; g.ball.mode = 'dead';
    beginInbound(g, other(p.side), 'baseline');
    processSubs(g, false);
  } else {
    // 不中：篮板
    g.phase = 'live';
    g.ball.mode = 'rebound'; g.ball.shot = null;
    const hx = hoopX(g, p.side); const dirOut = attackDir(g, p.side) * -1;
    g.ball.reb = { t: 0.5, x: hx + dirOut * g.rng.float(0.6, 2.2), y: HOOP_Y + g.rng.float(-1.8, 1.8), side: p.side };
    g.off = p.side; g.scOn = false;
    g.ball.fromX = hx; g.ball.fromY = HOOP_Y;
    g.sc = Math.max(g.sc, 14);
  }
  void ftResolveTail;
}
const ftResolveTail = 0;

function stepInbound(g: LiveGame, dt: number) {
  const ib = g.inbound; if (!ib || !ib.who) return;
  ib.t += dt;
  const side = g.sides[ib.who.side];
  const humanInb = side.ctl === ib.who.id && side.ctlMode !== 'none';
  const wait = ib.kind === 'baseline' ? 0.9 : 0.8;
  if (ib.t >= wait && g.ball.holder === ib.who) {
    const tgt = chooseInboundTarget(g, ib.who);
    // 人类发球人：按传球键或超时自动
    if (humanInb && ib.t < 2.2 && g.humanIntent[ib.who.side].pass < 0) return;
    const idx = side.court.indexOf(tgt);
    if (idx >= 0) { launchPass(g, ib.who, humanInb && g.humanIntent[ib.who.side].pass >= 0 ? g.humanIntent[ib.who.side].pass : idx); g.humanIntent[ib.who.side].pass = -1; g.phase = 'live'; g.scOn = true; g.clockStopped = false; }
  }
}

export function currentSide(g: LiveGame): 0 | 1 { return g.off; }

export interface LiveResult {
  home: number; away: number; hs: number; as: number; ot: number; qs: [number[], number[]];
  players: [LP[], LP[]]; winner: number;
}
export function liveResult(g: LiveGame): LiveResult {
  return { home: g.sides[0].team.id, away: g.sides[1].team.id, hs: g.score[0], as: g.score[1], ot: g.ot, qs: [g.sides[0].qs.slice(), g.sides[1].qs.slice()], players: [g.sides[0].all, g.sides[1].all], winner: g.winner };
}
export function runToEnd(g: LiveGame, dt = 1 / 30, maxSteps = 400000) {
  g.autoResume = true;
  let n = 0;
  while (!g.over && n++ < maxSteps) stepLive(g, dt);
  return liveResult(g);
}
