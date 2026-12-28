import { HOOP_Y, COURT_L } from '../constants';
import { clamp } from '../rng';
import { aiTimingSigma, shotProb, type ShotKind } from '../ability';
import {
  attackDir, dist, hoopX, kindAt, noIntent, normalize, openness, other, spotXY, toFrame,
  type Intent, type LG, type LP,
} from './model';

// ---------- 站位表（进攻框架：u 离攻击底线距离，v 横向） ----------
const SPOTS: Record<string, [number, number]> = {
  top: [9.4, 0], wingL: [6.9, -5.3], wingR: [6.9, 5.3], cornerL: [1.9, -6.4], cornerR: [1.9, 6.4],
  slotL: [8.3, -3.3], slotR: [8.3, 3.3], hpL: [5.3, -2.5], hpR: [5.3, 2.5], lpL: [2.7, -2.3], lpR: [2.7, 2.3],
  dunkL: [2.0, -1.7], dunkR: [2.0, 1.7],
};
const BIG_SPOTS = ['lpL', 'lpR', 'hpL', 'hpR', 'dunkL', 'dunkR'];
const PERI_SPOTS = ['wingL', 'wingR', 'cornerL', 'cornerR', 'top', 'slotL', 'slotR'];

const isBig = (p: LP) => p.h >= 205 || p.pos === 'C' || p.pos === 'PF';

function diffNoise(g: LG): number { return g.rules.difficulty === 'hard' ? 0.05 : g.rules.difficulty === 'easy' ? 0.15 : 0.09; }

export function assignMarks(g: LG, offSide: number) {
  const off = g.sides[offSide].court.slice().sort((a, b) => a.h - b.h);
  const def = g.sides[other(offSide)].court.slice().sort((a, b) => a.h - b.h);
  for (let i = 0; i < off.length; i++) { off[i].mark = def[i] ?? null; if (def[i]) def[i].mark = off[i]; }
}

export function planPossession(g: LG, side: number, mode: 'transition' | 'inbound') {
  const s = g.sides[side];
  s.plan.mode = mode === 'inbound' ? 'inbound' : 'transition'; s.plan.t = 0; s.plan.screener = null; s.plan.phase = 0; s.plan.handler = null; s.shuffleT = 0;
  assignMarks(g, side);
  assignSpots(g, side);
}

function assignSpots(g: LG, side: number) {
  const s = g.sides[side];
  const holder = g.ball.holder && g.ball.holder.side === side ? g.ball.holder : null;
  const used = new Set<string>();
  const players = s.court.filter((p) => p !== holder).sort((a, b) => b.h - a.h);
  const ballV = holder ? holder.y - HOOP_Y : g.rng.pick([-3, 3]);
  const tac = s.team.tactics;
  for (const p of players) {
    const stretch = p.r.thr >= 52 && tac.threeRate > 0.45;
    const list = isBig(p) && !(stretch && g.rng.chance(0.5)) && tac.offense !== 'perimeter' ? BIG_SPOTS : isBig(p) ? [...PERI_SPOTS.slice(0, 4), 'hpL', 'hpR'] : PERI_SPOTS;
    let best = '', bd = 1e9;
    for (const name of list) {
      if (used.has(name)) continue;
      const [u, v] = SPOTS[name]; const pt = spotXY(g, side, u, v);
      let d = dist(p, pt);
      // 偏好：弱侧小个子站角落，强侧站翼
      if (name.startsWith('corner') && Math.sign(v) === Math.sign(ballV)) d += 1.5;
      if (isBig(p) && name.startsWith('lp') && Math.sign(v) === Math.sign(ballV)) d += 1.2;
      d += g.rng.float(0, 1.6);
      if (d < bd) { bd = d; best = name; }
    }
    if (!best) best = 'top';
    used.add(best); p.ai.spot = best;
  }
  if (holder) holder.ai.spot = '';
}

// ---------- 通用移动 ----------
function moveTo(it: Intent, p: LP, tx: number, ty: number, sprintFar = 3.0, arrive = 0.5) {
  const dx = tx - p.x, dy = ty - p.y; const d = Math.hypot(dx, dy);
  if (d < 0.12) { it.mx = it.my = 0; return; }
  const m = clamp(d / arrive, 0.0, 1);
  it.mx = (dx / d) * m; it.my = (dy / d) * m;
  it.sprint = d > sprintFar;
}
function lagged(p: LP, lag: number, frames = 60): { x: number; y: number } {
  const n = Math.round(lag * frames);
  const h = p.hist; if (!h.length) return p;
  return h[Math.max(0, h.length - 1 - n)];
}
const diffLag = (g: LG) => (g.rules.difficulty === 'hard' ? 0.07 : g.rules.difficulty === 'easy' ? 0.22 : 0.14);

// ---------- 期望得分估计 ----------
function shotValue(g: LG, shooter: LP, x: number, y: number, moving = false): number {
  const hx = hoopX(g, shooter.side);
  const kind = kindAt(hx, x, y);
  const o = openness(g, shooter, x, y);
  const d = o.d;
  const defR = d ? (kind === 'three' ? d.r.pdef : kind === 'mid' ? 0.55 * d.r.pdef + 0.45 * d.r.idef : 0.7 * d.r.idef + 0.3 * d.r.blk) : 0;
  const k: ShotKind = kind;
  let p = shotProb(k, shooter.r, { open: o.open, defRating: defR, heightDiff: d ? d.h - shooter.h : 0, energy: shooter.energy, timing: 0, moving });
  const rim = Math.hypot(x - hx, y - HOOP_Y);
  // 远距离小惩罚（太远的三分）
  if (kind === 'three' && rim > 8.2) p *= 0.9;
  const pts = kind === 'three' ? 3 : 2;
  const tac = g.sides[shooter.side].team.tactics;
  let v = p * pts + (kind === 'close' ? 0.04 : kind === 'mid' ? 0.04 : 0.02);
  if (kind === 'three') v *= 1.015 * (0.9 + 0.2 * tac.threeRate + (tac.offense === 'perimeter' ? 0.05 : 0) + (shooter.p.tend.three - 0.4) * 0.12);
  if (kind === 'close') v *= tac.offense === 'inside' ? 1.06 : 1;
  return v;
}

function passLaneRisk(g: LG, from: LP, to: LP): number {
  let risk = 0.025;
  const ax = to.x - from.x, ay = to.y - from.y; const l2 = ax * ax + ay * ay || 1;
  for (const o of g.sides[other(from.side)].court) {
    const t = clamp(((o.x - from.x) * ax + (o.y - from.y) * ay) / l2, 0, 1);
    const dd = Math.hypot(o.x - (from.x + ax * t), o.y - (from.y + ay * t));
    if (dd < 1.4 && t > 0.1 && t < 0.95) risk += (1.4 - dd) * 0.09 * (o.r.stl / 60);
  }
  return Math.min(0.5, risk + Math.sqrt(l2) * 0.0035);
}

export function bestPassTarget(g: LG, p: LP, mx: number, my: number): number {
  const s = g.sides[p.side];
  const mag = Math.hypot(mx, my);
  let best = -1, bs = -1e9;
  s.court.forEach((t, i) => {
    if (t === p) return;
    const dx = t.x - p.x, dy = t.y - p.y; const d = Math.hypot(dx, dy) || 1;
    const risk = passLaneRisk(g, p, t);
    const val = shotValue(g, t, t.x, t.y);
    let sc = val * 1.2 - risk * 1.5 - d * 0.01;
    if (mag > 0.35) {
      const cos = (dx * mx + dy * my) / (d * mag);
      if (cos < 0.25) return;
      sc = cos * 2.2 + sc * 0.6;
    }
    if (sc > bs) { bs = sc; best = i; }
  });
  return best;
}

export function chooseInboundTarget(g: LG, p: LP): LP {
  const s = g.sides[p.side];
  const hx = hoopX(g, p.side);
  let best = s.court.find((t) => t !== p) as LP, bs = -1e9;
  for (const t of s.court) {
    if (t === p) continue;
    const o = openness(g, t, t.x, t.y);
    const sc = o.open * 2 - Math.abs(dist(t, p) - 7) * 0.08 + (t.pos === 'PG' ? 0.5 : 0) + t.r.hnd * 0.006 - Math.abs(t.x - hx) * 0.01;
    if (sc > bs) { bs = sc; best = t; }
  }
  return best;
}

// ---------- 主入口 ----------
export function aiIntent(g: LG, p: LP, dt: number): Intent {
  const it = noIntent();
  const s = g.sides[p.side];
  s.plan.t += dt / Math.max(1, s.court.length) * 0; // 每队每帧更新一次见下
  p.ai.dec -= dt; p.ai.stealT -= dt; p.ai.cutT -= dt;
  const first = s.court[0] === p;
  if (first) {
    s.plan.t += dt; s.shuffleT += dt;
    if (s.shuffleT > 3.4 && g.off === p.side) { s.shuffleT = 0; assignSpots(g, p.side); if (g.rng.chance(0.25)) { const c = s.court.filter((x) => x !== g.ball.holder && !isBig(x)); if (c.length) g.rng.pick(c).ai.cutT = 1.4; } }
  }
  if (g.phase === 'ft' || g.phase === 'break' || g.phase === 'timeout') { return it; }
  const ball = g.ball;
  if (p.act === 'ft') return it;
  // 投篮/上篮过程：保持
  if (p.act === 'shoot') { it.shoot = p.meter < p.intent.releaseAt; it.releaseAt = p.intent.releaseAt; return it; }
  if (p.act === 'finish') { it.shoot = true; return it; }

  const offense = g.off === p.side;
  if (g.phase === 'inbound') {
    if (g.inbound?.who === p) return it;
    if (offense) offBall(g, p, it); else defend(g, p, it, dt);
    return it;
  }
  if (ball.mode === 'shot' || ball.mode === 'rebound') { reboundBehavior(g, p, it); return it; }
  if (ball.mode === 'pass' && ball.target === p) { moveTo(it, p, ball.x, ball.y, 99, 0.2); return it; }
  if (offense) {
    if (ball.holder === p) handler(g, p, it, dt);
    else offBall(g, p, it);
  } else defend(g, p, it, dt);
  keepApart(g, p, it);
  return it;
}

/** 彼此保持间距：对近处的队友和"不是自己盯的/盯自己的"对手产生轻微排斥，避免叠在一起。 */
function keepApart(g: LG, p: LP, it: Intent) {
  let px = 0, py = 0;
  for (const sd of g.sides) for (const q of sd.court) {
    if (q === p || q === p.mark || q.mark === p) continue;
    const dx = p.x - q.x, dy = p.y - q.y; const d = Math.hypot(dx, dy);
    const R = q.side === p.side ? 2.6 : 1.8; if (d >= R) continue;
    const w = (R - d) / R * (q.side === p.side ? 1.3 : 1) * (q === g.ball.holder ? 0.5 : 1); const k = d > 0.01 ? 1 / d : 0;
    px += (k ? dx * k : 1) * w; py += (k ? dy * k : 0) * w;
  }
  if (!px && !py) return;
  it.mx += px * 0.7; it.my += py * 0.7;
  const m = Math.hypot(it.mx, it.my); if (m > 1) { it.mx /= m; it.my /= m; }
}

function reboundBehavior(g: LG, p: LP, it: Intent) {
  const b = g.ball;
  const shotSide = b.shot ? b.shot.shooter.side : b.reb ? b.reb.side : g.off;
  const tx = b.reb ? b.reb.x : b.shot ? b.shot.tx : b.x, ty = b.reb ? b.reb.y : b.shot ? b.shot.ty : b.y;
  const mine = p.side === shotSide;
  const d = Math.hypot(tx - p.x, ty - p.y);
  // 抢板名额：每队只有"离篮板落点最近 + 篮板能力好"的几个人去，进攻方 2 人，防守方 3 人（含卡位）
  const key = (q: LP) => Math.hypot(tx - q.x, ty - q.y) - (isBig(q) ? 1.6 : 0) - (q.r.reb + q.h * 0.3 - 90) * 0.04;
  const rank = g.sides[p.side].court.slice().sort((x, y) => key(x) - key(y)).indexOf(p);
  if (!mine) { // 防守方：卡位 + 抢板
    if (rank < 3 && d < 9) { moveTo(it, p, tx, ty, 2.5, 0.3); it.jump = b.reb ? d < 2.2 && b.reb.t < 0.35 : false; }
    else defendLoose(p, it);
  } else {
    const crash = (p.r.reb + p.h * 0.3) > 90 || isBig(p);
    if (rank < 2 && crash && d < 8) { moveTo(it, p, tx, ty, 2.5, 0.3); it.jump = b.reb ? d < 2.2 && b.reb.t < 0.35 : false; }
    else retreat(g, p, it);
  }
}
function defendLoose(p: LP, it: Intent) { const m = p.mark; if (m) moveTo(it, p, m.x, m.y, 3, 0.4); }
function retreat(g: LG, p: LP, it: Intent) {
  const hx = hoopX(g, other(p.side));
  const dir = attackDir(g, other(p.side));
  moveTo(it, p, hx - dir * 6, p.y * 0.6 + HOOP_Y * 0.4, 2.0, 0.5);
}

// ---------- 无球进攻 ----------
function offBall(g: LG, p: LP, it: Intent) {
  const side = g.sides[p.side];
  const holder = g.ball.holder && g.ball.holder.side === p.side ? g.ball.holder : null;
  const plan = side.plan;
  // 掩护人
  if (plan.mode === 'pnr' && plan.screener === p && holder) {
    pnrScreener(g, p, it, holder); return;
  }
  // 转换进攻：沿边线冲
  const name = p.ai.spot || 'top';
  let [u, v] = SPOTS[name] ?? SPOTS.top;
  if (p.ai.cutT > 0) { u = 1.7; v = (p.y < HOOP_Y ? -1 : 1) * 0.6; }
  // 快攻/退防还没到前场时，按最终半场落位的左右侧分左中右三条车道跑，不要大家都往同一个方向挤成一团——
  // 车道用半场落位 v 的符号来定，和后面真正站定的半场位置同侧，不会快到前场突然横跳一下换边
  const hx = hoopX(g, p.side);
  if (plan.mode === 'transition' && Math.abs(p.x - hx) > 9) {
    const lane = Math.abs(v) < 1.5 ? 0 : v > 0 ? 1 : -1;
    const laneY = clamp(HOOP_Y + lane * 5.8, 1.2, 13.8);
    const aheadX = clamp(p.x + Math.sign(hx - p.x) * 6, 0.8, COURT_L - 0.8);
    moveTo(it, p, aheadX, laneY, 4.2, 0.8); it.sprint = true;
    return;
  }
  const pt = spotXY(g, p.side, u, v);
  // 防止堆在持球人身旁
  if (holder && dist(holder, pt) < 4.0) { const [nx, ny] = normalize(pt.x - holder.x, pt.y - holder.y); pt.x = holder.x + nx * 4.3; pt.y = holder.y + ny * 4.3; }
  moveTo(it, p, clamp(pt.x, 0.8, COURT_L - 0.8), clamp(pt.y, 0.8, 14.2), 3.2, 0.6);
  // 无球空位：要球
  const o = openness(g, p, p.x, p.y);
  if (o.open > 0.7 && holder) it.callPass = true;
}

function pnrSpot(g: LG, h: LP): { x: number; y: number; sg: number } {
  const hx = hoopX(g, h.side);
  const [dx, dy] = normalize(hx - h.x, HOOP_Y - h.y);
  const sg = h.y < HOOP_Y ? 1 : -1;
  const px = -dy * sg, py = dx * sg;
  return { x: h.x + dx * 1.9 + px * 0.5, y: h.y + dy * 1.9 + py * 0.5, sg };
}
function pnrScreener(g: LG, p: LP, it: Intent, h: LP) {
  const plan = g.sides[p.side].plan;
  const sp = pnrSpot(g, h);
  const hx = hoopX(g, p.side);
  if (plan.phase === 0) {
    moveTo(it, p, sp.x, sp.y, 2, 0.3);
    if (dist(p, sp) < 0.55 || plan.t > 2.4) { plan.phase = 1; plan.t = 0; }
  } else if (plan.phase === 1) {
    it.screen = true; // 站定掩护
    if (dist(h, p) < 1.3 || plan.t > 2.0) { /* 持球人经过后顺下 */ }
    const hd = Math.hypot(h.x - hx, h.y - HOOP_Y), sd = Math.hypot(p.x - hx, p.y - HOOP_Y);
    if (hd < sd - 0.4 || plan.t > 2.6) { plan.phase = 2; plan.t = 0; }
  } else if (plan.phase === 2) {
    const pt = spotXY(g, p.side, 1.9, plan.side * 0.9);
    moveTo(it, p, pt.x, pt.y, 1.5, 0.3);
    if (plan.t > 2.2) { plan.mode = 'half'; plan.phase = 0; plan.screener = null; p.ai.cutT = 0; }
  }
}

// ---------- 持球进攻 ----------
function handler(g: LG, p: LP, it: Intent, dt: number) {
  const side = g.sides[p.side], plan = side.plan;
  const hx = hoopX(g, p.side);
  const toRim = Math.hypot(hx - p.x, HOOP_Y - p.y);
  const fr = toFrame(g, p.side, p.x, p.y);
  const back = fr.u > 15; // 后场
  const elapsed = g.rules.shotClock - g.sc;
  const noise = diffNoise(g);
  const opp = g.sides[other(p.side)].court;

  // PNR 触发
  if (!back && plan.mode !== 'pnr' && p.ai.pnr <= 0 && g.rng.chance(dt * 0.9) && elapsed > 3 && (side.team.tactics.offense === 'pnr' || g.rng.chance(0.35))) {
    const bigs = side.court.filter((x) => x !== p && isBig(x)).sort((a, b) => dist(a, p) - dist(b, p));
    if (bigs[0] && toRim > 5.5) { plan.mode = 'pnr'; plan.screener = bigs[0]; plan.phase = 0; plan.t = 0; plan.handler = p; plan.side = p.y < HOOP_Y ? -1 : 1; p.ai.pnr = 7; }
  }
  p.ai.pnr -= dt;

  // 决策
  if (p.ai.dec <= 0) {
    p.ai.dec = (g.rules.difficulty === 'hard' ? 0.22 : 0.3) + g.rng.float(0, 0.14);
    const thr0 = 1.13 - 0.55 * Math.pow(clamp(elapsed / (g.rules.shotClock - 3), 0, 1), 1.35);
    const appetite = (p.p.tend.shoot - 0.5) * 0.3 + (isStar(side, p) ? 0.06 + (side.team.tactics.usageBias - 0.5) * 0.25 : -(side.team.tactics.usageBias - 0.5) * 0.12);
    const must = g.sc < 4.6 && g.scOn;
    const sv = shotValue(g, p, p.x, p.y, Math.hypot(p.vx, p.vy) > 2.5) + g.rng.normal(0, noise);
    // 传球候选
    let bestPass = -1, bpv = -9;
    side.court.forEach((t, i) => {
      if (t === p) return;
      const v = shotValue(g, t, t.x, t.y) * (1 - passLaneRisk(g, p, t)) + 0.03 + g.rng.normal(0, noise) + (t.ai.cutT > 0 ? 0.05 : 0) + (t.ai.wantT > 0 ? 0.22 : 0);
      if (v > bpv) { bpv = v; bestPass = i; }
    });
    // 突破路线
    let driveV = -9;
    if (toRim > 3.0) {
      const [dx, dy] = normalize(hx - p.x, HOOP_Y - p.y);
      let blocked = 0;
      for (const o of opp) {
        const rx = o.x - p.x, ry = o.y - p.y; const along = rx * dx + ry * dy; const lat = Math.abs(rx * -dy + ry * dx);
        if (along > 0.3 && along < toRim + 0.5 && lat < 1.3) blocked += (1.3 - lat) * (1 + (o.r.idef - 50) * 0.01) * (o.r.spd > p.r.spd ? 1.15 : 0.9);
      }
      const finV = 2 * (0.5 + 0.0034 * p.r.fin) * (1 - 0.18 * Math.min(2, blocked)) + 0.18;
      driveV = (finV - 0.05 * Math.max(0, toRim - 6)) * (0.8 + p.p.tend.drive * 0.4) + g.rng.normal(0, noise);
    }
    const thr = must ? -1 : thr0 - appetite;
    const mode = p.ai.spot === '' ? '' : '';
    void mode;
    if (back && sv < 1.35) { if (!must) { /* 推进 */ } }
    else if (sv >= thr && sv >= bpv - 0.02 && (sv >= driveV - 0.05 || toRim < 3.4)) { startShoot(g, p, it); p.ai.dec = 0.1; p.ai.spot = 'shoot'; }
    else if (bpv > Math.max(thr * 0.93, sv + 0.02) && bpv >= driveV - 0.08 && bestPass >= 0 && p.carryT > 0.25) { it.pass = bestPass; p.ai.dec = 0.3; return handlerMove(g, p, it, toRim, back); }
    else if (driveV > thr * 1.02 && toRim > 3.0 && g.rng.chance(0.7)) { p.ai.spot = 'drive'; p.ai.t = 1.6; if (g.rng.chance(0.25)) it.move = true; }
    else if (p.ai.spot === 'drive' && toRim < 6) { /* 保持 */ }
    else p.ai.spot = '';
  }
  if (p.ai.spot === 'shoot' && p.act === 'none') { startShoot(g, p, it); }
  handlerMove(g, p, it, toRim, back);
}

function isStar(side: { court: LP[] }, p: LP): boolean {
  let best = p, b = -1;
  for (const x of side.court) { const o = x.r.fin + x.r.thr + x.r.mid + x.r.hnd; if (o > b) { b = o; best = x; } }
  return best === p;
}

function startShoot(g: LG, p: LP, it: Intent) {
  it.shoot = true;
  const sigma = aiTimingSigma(p.r.iq, g.rules.difficulty);
  it.releaseAt = clamp(0.9 + g.rng.normal(0, sigma), 0.25, 1.1);
}

function handlerMove(g: LG, p: LP, it: Intent, toRim: number, back: boolean) {
  const side = g.sides[p.side], plan = side.plan;
  const hx = hoopX(g, p.side);
  if (p.ai.spot === 'drive') {
    p.ai.t -= 1 / 60;
    // 绕开挡路的防守者
    const [dx, dy] = normalize(hx - p.x, HOOP_Y - p.y);
    let ax = dx, ay = dy;
    for (const o of g.sides[other(p.side)].court) {
      const rx = o.x - p.x, ry = o.y - p.y; const along = rx * dx + ry * dy; const lat = rx * -dy + ry * dx;
      if (along > 0 && along < 3 && Math.abs(lat) < 1.2) { const sg = lat > 0 ? -1 : 1; ax += -dy * sg * 0.9; ay += dx * sg * 0.9; }
    }
    const [nx, ny] = normalize(ax, ay);
    it.mx = nx; it.my = ny; it.sprint = true;
    if (toRim < 3.0) { startShoot(g, p, it); p.ai.spot = 'shoot'; }
    if (p.ai.t <= 0) p.ai.spot = '';
    return;
  }
  if (back) {
    // 推进：沿弧顶方向，防守贴近时降速
    const pt = spotXY(g, p.side, 11, plan.mode === 'transition' ? 0 : (p.y - HOOP_Y) * 0.4);
    moveTo(it, p, pt.x, pt.y, 4, 0.6);
    return;
  }
  if (plan.mode === 'pnr' && plan.handler === p) {
    const sc = plan.screener;
    if (sc) {
      if (plan.phase <= 1) {
        const pt = spotXY(g, p.side, 9.0, plan.side * 2.2); moveTo(it, p, pt.x, pt.y, 9, 0.5);
        it.mx *= 0.5; it.my *= 0.5;
        if (plan.phase === 1 && plan.t > 0.45) { // 借掩护
          const [dx, dy] = normalize(hx - sc.x, HOOP_Y - sc.y);
          const q = { x: sc.x + dx * 2.6 + dy * plan.side * 0.0, y: sc.y + dy * 2.6 + (-plan.side) * 0.9 * 0 };
          void q;
          // 经过掩护者靠篮筐一侧
          const side2 = -plan.side;
          it.mx = dx * 0.8 + 0; it.my = dy * 0.8 + side2 * 0.0;
          const tx = sc.x + dx * 2.2, ty = sc.y + dy * 2.2 + (HOOP_Y - sc.y) * 0.1;
          moveTo(it, p, tx, ty, 99, 0.2);
        }
      } else {
        // 掩护完成后继续攻击篮筐方向
        const pt = spotXY(g, p.side, 5.2, plan.side * 1.2 * -1); moveTo(it, p, pt.x, pt.y, 3, 0.5);
      }
      return;
    }
  }
  // 半场：在弧顶附近小范围移动
  const pt = spotXY(g, p.side, 8.8, p.ai.cutT > 0 ? 3 : (Math.sin(g.time * 0.6 + p.num) * 2.4));
  moveTo(it, p, pt.x, pt.y, 4, 0.8);
  it.mx *= 0.8; it.my *= 0.8;
}

// ---------- 防守 ----------
function defend(g: LG, p: LP, it: Intent, dt: number) {
  const tac = g.sides[p.side].team.tactics;
  const off = other(p.side);
  const hx = hoopX(g, off);
  const rim = { x: hx, y: HOOP_Y };
  const holder = g.ball.holder && g.ball.holder.side === off ? g.ball.holder : null;
  let m = p.mark;
  if (!m || !m.onCourt) { assignMarks(g, off); m = p.mark; if (!m) return; }
  const lag = diffLag(g) * (1.3 - p.r.iq / 150);
  const mp = lagged(m, lag);
  const dirx = rim.x - mp.x, diry = rim.y - mp.y; const [nx, ny] = normalize(dirx, diry);
  const tightBase = g.rules.difficulty === 'hard' ? 0.95 : g.rules.difficulty === 'easy' ? 1.7 : 1.25;
  const dSh = holder && holder.act !== 'none' && dist(holder, p) < 3.8;
  let tx: number, ty: number;
  const style = tac.defense;
  const isOnBall = holder === m;
  const ballRim = holder ? Math.hypot(holder.x - hx, holder.y - HOOP_Y) : 15;
  if (style === 'zone' && !(isOnBall && dist(p, m) < 2.0)) {
    // 2-3 联防：按位置分区
    const order = g.sides[p.side].court.slice().sort((a, b) => a.h - b.h);
    const rank = order.indexOf(p);
    const zs: [number, number][] = [[8.3, -3.2], [8.3, 3.2], [3.6, -5.0], [3.2, 0], [3.6, 5.0]];
    const [zu, zv] = zs[rank] ?? [5, 0];
    const bf = holder ? toFrame(g, off, holder.x, holder.y) : { u: 8, v: 0 };
    const pt = spotXY(g, off, zu + (bf.u - 8) * 0.12, zv + bf.v * 0.32);
    tx = pt.x; ty = pt.y;
    // 区域内有进攻球员：贴近
    for (const o of g.sides[off].court) { if (o === holder) continue; const f = toFrame(g, off, o.x, o.y); if (Math.hypot(f.u - zu, f.v - zv) < 1.6) { tx = o.x + (rim.x - o.x) * 0.1; ty = o.y; } }
  } else {
    let gap = isOnBall ? tightBase : (m.r.thr < 40 && toFrameU(g, off, m) < 9 ? 2.4 : tightBase + 0.3);
    if (style === 'press') gap = Math.min(gap, 1.0);
    // 球侧防传球
    let ox = 0, oy = 0;
    if (holder && !isOnBall && dist(holder, m) < 7) { const [bx, by] = normalize(holder.x - mp.x, holder.y - mp.y); ox = bx * 0.7; oy = by * 0.7; }
    tx = mp.x + nx * gap + ox; ty = mp.y + ny * gap + oy;
    // 协防
    if (holder && !isOnBall) {
      const helpers = g.sides[p.side].court.filter((x) => x !== holder.mark).sort((a, b) => dist(a, holder) - dist(b, holder)).slice(0, ballRim < 5.5 ? 2 : 1);
      const help = clamp((8.5 - ballRim) / 8.5, 0, 1) * clamp((p.r.iq + 30) / 130, 0.3, 1) * (style === 'press' ? 0.1 : 1) * (helpers.includes(p) ? 1 : 0.15);
      const weak = dist(p, holder) > 5 ? 0.55 : 0.3;
      const pt = spotXY(g, off, 2.7, clamp((m.y - HOOP_Y) * 0.35, -2, 2));
      if (ballRim < 8.5) { tx += (pt.x - tx) * help * weak * 1.15; ty += (pt.y - ty) * help * weak * 1.15; }
      // 持球人突破：最近的非主防帮防
      if (holder.ai.spot === 'drive' || (holder.act === 'finish')) {
        const cand = g.sides[p.side].court.filter((x) => x !== holder.mark).sort((a, b) => dist(a, holder) - dist(b, holder))[0];
        if (cand === p) { tx = holder.x + (rim.x - holder.x) * 0.6; ty = holder.y + (rim.y - holder.y) * 0.6; }
      }
    }
    if (style === 'press' && holder && !isOnBall && toFrameU(g, off, holder) > 15) {
      // 包夹
      const near = g.sides[p.side].court.filter((x) => x !== holder.mark).sort((a, b) => dist(a, holder) - dist(b, holder))[0];
      if (near === p) { tx = holder.x + (rim.x - holder.x) * 0.08; ty = holder.y + (HOOP_Y - holder.y) * 0.08; }
    }
  }
  // 干扰投篮
  if (holder && dSh) {
    const closest = g.sides[p.side].court.slice().sort((a, b) => dist(a, holder) - dist(b, holder))[0];
    if (closest === p) {
      const [cx, cy] = normalize(rim.x - holder.x, rim.y - holder.y);
      tx = holder.x + cx * 0.75; ty = holder.y + cy * 0.75;
      const prog = holder.act === 'shoot' ? holder.meter : holder.actT / Math.max(0.1, holder.actDur);
      const dd = dist(p, holder);
      const react = g.rules.difficulty === 'hard' ? 0.22 : g.rules.difficulty === 'easy' ? 0.5 : 0.34;
      if (dd < (holder.act === 'finish' ? 2.4 : 1.9) && prog > react * (holder.act === 'finish' ? 0.9 : 0.8) && p.jumpCd <= 0) {
        const jp = g.rules.difficulty === 'hard' ? 0.95 : g.rules.difficulty === 'easy' ? 0.45 : 0.75;
        if (g.rng.chance(jp * (holder.act === 'finish' ? (0.5 + p.r.blk / 200) : 0.8))) it.jump = true;
      }
    }
  }
  moveTo(it, p, tx, ty, 2.4, 0.5);
  if (holder && isOnBall && dist(p, holder) < 1.6) { it.sprint = Math.hypot(holder.vx, holder.vy) > 3.5; }
  // 抢断尝试
  if (isOnBall && holder && dist(p, holder) < 1.35 && p.ai.stealT <= 0 && holder.act === 'none') {
    p.ai.stealT = g.rng.float(2.4, 4.8) * (g.rules.difficulty === 'hard' ? 0.7 : g.rules.difficulty === 'easy' ? 1.6 : 1);
    if (g.rng.chance(0.09 + p.r.stl / 500)) it.steal = true;
  }
  void dt;
}
function toFrameU(g: LG, atk: number, p: LP): number { return toFrame(g, atk, p.x, p.y).u; }
