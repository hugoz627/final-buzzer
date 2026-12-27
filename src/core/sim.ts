import { Rng, clamp } from './rng';
import { blockProb, fatigueMult, ovrOf, passErrorProb, reboundWeight, shootingFoulProb, shotProb, stealProb, type ShotKind } from './ability';
import { emptyStat, type BoxPlayer, type BoxScore, type GameSave, type Player, type StatLine, type Tactics } from './types';
import { rosterOf } from './league';

interface SP { p: Player; st: StatLine; energy: number; fouls: number; out: boolean; on: boolean; starter: boolean; ovr: number; pm: number }
interface ST { id: number; ps: SP[]; court: SP[]; tac: Tactics; fouls: number; qs: number[]; pts: number; minutes: Record<string, number> }

function mkTeam(s: GameSave, tid: number, noInj: boolean): ST {
  const t = s.teams[tid];
  const ps = rosterOf(s, t).filter((p) => noInj || !p.inj || p.inj.games <= 0).map((p): SP => ({ p, st: emptyStat(), energy: 100, fouls: 0, out: false, on: false, starter: false, ovr: ovrOf(p.r, p.height), pm: 0 }));
  const court: SP[] = [];
  for (const id of t.lineup) { const x = ps.find((q) => q.p.id === id); if (x && court.length < 5) { court.push(x); } }
  for (const x of ps.slice().sort((a, b) => b.ovr - a.ovr)) if (court.length < 5 && !court.includes(x)) court.push(x);
  court.forEach((x) => { x.on = true; x.starter = true; });
  return { id: tid, ps, court, tac: t.tactics, fouls: 0, qs: [], pts: 0, minutes: t.minutes };
}

function score(x: SP, st: ST, elapsed: number): number {
  let sc = x.ovr * (0.55 + 0.45 * fatigueMult(x.energy)) + (x.energy - 60) * 0.12;
  if (x.fouls >= 5) sc -= 18; else if (x.fouls === 4) sc -= 6;
  const target = st.minutes[x.p.id];
  if (target != null) sc += (target * elapsed / 2880 - x.st.min) * 0.5;
  return sc;
}
function rotate(st: ST, elapsed: number, force: boolean) {
  for (const x of st.court.slice()) if (x.out) { const r = st.ps.filter((q) => !q.on && !q.out).sort((a, b) => score(b, st, elapsed) - score(a, st, elapsed))[0]; if (r) { st.court[st.court.indexOf(x)] = r; x.on = false; r.on = true; } }
  for (let it = 0; it < 3; it++) {
    const bench = st.ps.filter((q) => !q.on && !q.out); if (!bench.length) return;
    const inn = bench.sort((a, b) => score(b, st, elapsed) - score(a, st, elapsed))[0];
    const out = st.court.slice().sort((a, b) => score(a, st, elapsed) - score(b, st, elapsed))[0];
    const after = st.court.map((x) => (x === out ? inn : x));
    const bigs = after.filter((x) => x.p.pos === 'C' || x.p.pos === 'PF').length, gs = after.filter((x) => x.p.pos === 'PG' || x.p.pos === 'SG').length;
    if (bigs < 1 || bigs > 3 || gs < 1 || gs > 3) break;
    if (score(inn, st, elapsed) > score(out, st, elapsed) + (force ? 3 : 6)) { st.court[st.court.indexOf(out)] = inn; out.on = false; inn.on = true; } else break;
  }
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

function possession(rng: Rng, O: ST, D: ST, dur: number, bonus: boolean, log: { poss: number }): 'orb' | 'end' {
  log.poss++;
  const oc = O.court, dc = D.court;
  const oHand = avg(oc.map((x) => x.p.r.hnd * 0.4 + x.p.r.pas * 0.3 + x.p.r.iq * 0.3));
  const dDef = avg(dc.map((x) => x.p.r.pdef * 0.5 + x.p.r.idef * 0.3 + x.p.r.iq * 0.2));
  const dStl = avg(dc.map((x) => x.p.r.stl));
  // 失误
  const pTov = clamp(0.118 - (oHand - 55) * 0.0009 + (dStl - 50) * 0.0005 + (D.tac.defense === 'press' ? 0.035 : 0), 0.05, 0.25);
  if (rng.chance(pTov)) {
    const who = rng.weighted(oc, (x) => 130 - x.p.r.hnd * 0.5 - x.p.r.iq * 0.4);
    who.st.tov++;
    if (rng.chance(0.58)) { const s = rng.weighted(dc, (x) => x.p.r.stl + 15); const sp = stealProb(s.p.r.stl, s.p.r.iq, who.p.r.hnd, who.p.r.iq); if (rng.chance(clamp(sp * 3 + 0.6, 0.7, 0.98))) s.st.stl++; }
    return 'end';
  }
  // 非投篮犯规
  if (rng.chance(0.19)) {
    const f = rng.weighted(dc, (x) => (x.p.r.iq < 50 ? 1.4 : 1) + (x.out ? 0 : 0.5));
    f.fouls++; f.st.pf++; D.fouls++; if (f.fouls >= 6) f.out = true;
    if (D.fouls >= 5 || bonus) { const sh = rng.weighted(oc, (x) => x.p.r.ft + 20); ftTrip(rng, sh, 2, O, true); return 'end'; }
  }
  // 出手人
  const usageBias = O.tac.usageBias;
  const top = oc.slice().sort((a, b) => b.ovr - a.ovr)[0];
  const shooter = rng.weighted(oc, (x) => Math.pow(Math.max(10, x.ovr - 20), 2.0) * (0.6 + x.p.tend.shoot * 0.8) * (x === top ? 0.85 + usageBias * 0.5 : 1));
  const p = shooter.p;
  // 出手类型
  const pThree = clamp(p.tend.three * (0.72 + 0.55 * O.tac.threeRate) * (O.tac.offense === 'perimeter' ? 1.1 : O.tac.offense === 'inside' ? 0.85 : 1), 0.02, 0.8);
  const pClose = clamp(0.45 + (p.r.fin - 55) * 0.004 + (O.tac.offense === 'inside' ? 0.07 : 0) + p.tend.drive * 0.12 - 0.1, 0.1, 0.8);
  let kind: ShotKind;
  const r = rng.next();
  if (r < pThree) kind = 'three'; else if (rng.chance(pClose)) kind = rng.chance(clamp((p.r.jmp - 60) / 90 + (p.height - 195) / 90, 0, 0.35)) ? 'dunk' : 'close'; else kind = 'mid';
  const play = avg(oc.map((x) => x.p.r.iq * 0.4 + x.p.r.pas * 0.3 + x.p.r.hnd * 0.3));
  const open = clamp(rng.normal(0.62 + (play - dDef) * 0.006 + (O.tac.offense === 'pnr' ? 0.03 : 0) - (D.tac.defense === 'zone' && kind !== 'three' ? 0.06 : 0) + (D.tac.defense === 'zone' && kind === 'three' ? 0.03 : 0), 0.3), 0, 1);
  const dfd = rng.weighted(dc, (x) => 10 + (kind === 'three' || kind === 'mid' ? x.p.r.pdef : x.p.r.idef));
  const defR = kind === 'three' ? dfd.p.r.pdef : kind === 'mid' ? 0.55 * dfd.p.r.pdef + 0.45 * dfd.p.r.idef : 0.7 * dfd.p.r.idef + 0.3 * dfd.p.r.blk;
  const prob = shotProb(kind, p.r, { open, defRating: defR, heightDiff: dfd.p.height - p.height, energy: shooter.energy, timing: 0, moving: rng.chance(0.35) });
  // 盖帽
  const blk = rng.weighted(dc, (x) => x.p.r.blk + 5);
  const dist = rng.float(0.6, 2.4);
  const pb = blockProb(blk.p.r.blk, blk.p.r.jmp, blk.p.height - p.height, dist, kind) * (rng.chance(0.5) ? 1.8 : 0.5) * 3.4;
  shooter.st.fga++; if (kind === 'three') shooter.st.tpa++;
  const pts = kind === 'three' ? 3 : 2;
  if (rng.chance(pb)) { blk.st.blk++; return reb(rng, O, D, shooter); }
  let made = rng.chance(prob);
  let foul = false, and1 = false;
  const pf = shootingFoulProb(kind, open, p.r.iq, dfd.p.r.iq);
  if (rng.chance(pf)) { if (made) { if (rng.chance(0.7)) { foul = true; and1 = true; } } else foul = true; }
  void passErrorProb;
  if (made) {
    shooter.st.fgm++; shooter.st.pts += pts; if (kind === 'three') shooter.st.tpm++;
    O.pts += pts; for (const x of oc) x.pm += pts; for (const x of dc) x.pm -= pts;
    if (rng.chance(kind === 'dunk' ? 0.75 : kind === 'three' ? 0.82 : kind === 'close' ? 0.5 : 0.55)) { const a = rng.weighted(oc.filter((x) => x !== shooter), (x) => x.p.r.pas + 10); if (a) a.st.ast++; }
    if (foul && and1) { const f = dfd; f.fouls++; f.st.pf++; D.fouls++; if (f.fouls >= 6) f.out = true; ftTrip(rng, shooter, 1, O, true); }
    return 'end';
  }
  if (foul) { dfd.fouls++; dfd.st.pf++; D.fouls++; if (dfd.fouls >= 6) dfd.out = true; ftTrip(rng, shooter, pts, O, false, () => reb(rng, O, D, shooter)); return ftRes; }
  void dur;
  return reb(rng, O, D, shooter);
}
let ftRes: 'orb' | 'end' = 'end';
function ftTrip(rng: Rng, sh: SP, n: number, O: ST, _noReb: boolean, onLastMiss?: () => 'orb' | 'end') {
  let lastMade = true;
  for (let i = 0; i < n; i++) {
    const pr = shotProb('ft', sh.p.r, { open: 1, defRating: 0, heightDiff: 0, energy: sh.energy, timing: 0 });
    sh.st.fta++;
    const m = rng.chance(pr); lastMade = m;
    if (m) { sh.st.ftm++; sh.st.pts++; O.pts++; }
  }
  ftRes = 'end';
  if (!lastMade && onLastMiss) ftRes = onLastMiss();
}
function reb(rng: Rng, O: ST, D: ST, _shooter: SP): 'orb' | 'end' {
  const w = (x: SP, off: boolean) => reboundWeight(x.p.r.reb, x.p.r.jmp, x.p.height, off ? rng.float(1.4, 4.4) : rng.float(0.6, 2.6), x.p.r.str, !off);
  const ow = O.court.map((x) => ({ x, w: w(x, true) })), dw = D.court.map((x) => ({ x, w: w(x, false) }));
  const so = ow.reduce((a, b) => a + b.w, 0), sd = dw.reduce((a, b) => a + b.w, 0);
  if (rng.chance(so / (so + sd) * 0.92)) { rng.weighted(ow, (z) => z.w).x.st.orb++; return 'orb'; }
  rng.weighted(dw, (z) => z.w).x.st.drb++; return 'end';
}

export interface SimOpts { home: number; away: number; rng: Rng; noInjury?: boolean; playoff?: boolean; y: number; day: number; ignoreInjuries?: boolean }

/** 快速模拟一场比赛：按回合推演，输出完整技术统计。 */
export function simGame(s: GameSave, o: SimOpts): BoxScore {
  const rng = o.rng;
  const H = mkTeam(s, o.home, !!o.ignoreInjuries), A = mkTeam(s, o.away, !!o.ignoreInjuries);
  const log = { poss: 0 };
  let off: ST = rng.chance(0.5) ? H : A;
  let elapsed = 0; let q = 1; const quarters = 4; let ot = 0;
  const pace = 0.5 * (H.tac.pace + A.tac.pace);
  const meanDur = 14.4 * (1.07 - 0.14 * pace);
  const play = (qLen: number) => {
    let t = qLen; H.qs.push(0); A.qs.push(0); H.fouls = 0; A.fouls = 0;
    rotate(H, elapsed, true); rotate(A, elapsed, true);
    let sinceSub = 0; let nextShort = false;
    while (t > 0) {
      const dur = nextShort ? clamp(rng.normal(7, 2.5), 3, 14) : clamp(rng.normal(meanDur, 4.2), 4, 24);
      nextShort = false;
      const D = off === H ? A : H;
      const before = [H.pts, A.pts];
      const res = possession(rng, off, D, dur, false, log);
      t -= dur; elapsed += dur; sinceSub += dur;
      for (const st of [H, A]) {
        for (const x of st.ps) {
          if (x.on) { x.st.min += dur / 60; x.energy = Math.max(0, x.energy - dur * 0.0715 * (1.35 - x.p.r.end / 200) * (0.6 + 0.4 * (st.tac.pace + 0.5))); }
          else x.energy = Math.min(100, x.energy + dur * 0.12);
        }
      }
      H.qs[H.qs.length - 1] += H.pts - before[0]; A.qs[A.qs.length - 1] += A.pts - before[1];
      if (res === 'end') off = D; else nextShort = true;
      if (sinceSub > 150 || [...H.court, ...A.court].some((x) => x.out)) { rotate(H, elapsed, false); rotate(A, elapsed, false); sinceSub = 0; }
    }
  };
  for (; q <= quarters; q++) { play(720); if (q === 2) for (const st of [H, A]) for (const x of st.ps) if (!x.on) x.energy = Math.min(100, x.energy + 22); }
  while (H.pts === A.pts && ot < 8) { ot++; play(300); }
  const mk = (st: ST): BoxPlayer[] => st.ps.filter((x) => x.st.min > 0.01 || x.st.pf > 0).map((x) => ({ id: x.p.id, name: x.p.name, pos: x.p.pos, num: x.p.num, starter: x.starter, st: { ...x.st, gp: 1, pm: x.pm } }));
  const pad = (a: number[]) => { const c = a.slice(); while (c.length < 4) c.push(0); return c; };
  return { y: o.y, day: o.day, home: o.home, away: o.away, hs: H.pts, as: A.pts, ot, qs: [pad(H.qs), pad(A.qs)], players: [mk(H), mk(A)], teamFouls: [H.fouls, A.fouls], poss: Math.round(log.poss / 2), playoff: o.playoff };
}
