// 样片取样：node dev/sample.mjs <url> <W> <H> <输出目录> <stills|video|closeup> [种子]
// 用固定种子 + 脚本操作的球员，逻辑步进不渲染，只在需要的那一帧渲染并截图。
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const [url, W, H, out, mode, seed = '7'] = process.argv.slice(2);
mkdirSync(out + '/frames', { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const BOT = () => {
  window.__bot = { holdT: 0, n: 0 };
  window.__botStep = (dt) => {
    const f = window.__fb, g = f.g, s = g.sides[0]; const it = g.humanIntent[0]; Object.assign(it, { mx: 0, my: 0, sprint: false, shoot: false, pass: -1, steal: false, jump: false, move: false, screen: false, callPass: false });
    const p = s.court.find((q) => q.id === s.ctl); if (!p || g.phase === 'break' || g.phase === 'ft') return; const bot = window.__bot; bot.n++;
    const dir = (g.q > 2) ? -1 : 1; const hx = dir > 0 ? 26.425 : 1.575; const hold = g.ball.holder === p;
    if (g.off === 0) {
      if (hold) { const dx = hx - p.x, dy = 7.5 - p.y; const d = Math.hypot(dx, dy) || 1; it.mx = dx / d; it.my = (dy / d) * 0.7; it.sprint = d > 8;
        if (bot.n % 200 === 120) it.move = true;
        if (d < 7.4 && p.act === 'none' && g.phase === 'live') { bot.holdT += dt; it.shoot = bot.holdT < 0.6; if (bot.holdT > 0.9) bot.holdT = 0; } else if (p.act === 'shoot') { it.shoot = p.meter < 0.88; } else bot.holdT = 0;
        if (d < 3.2) it.shoot = true;
      } else { const dx = (hx - dir * 6) - p.x, dy = 3 - p.y; const d = Math.hypot(dx, dy) || 1; it.mx = dx / d * Math.min(1, d / 2); it.my = dy / d * Math.min(1, d / 2); }
    } else { const h = g.ball.holder ?? { x: g.ball.x, y: g.ball.y }; const dx = h.x - p.x, dy = h.y - p.y; const d = Math.hypot(dx, dy) || 1; it.mx = dx / d * Math.min(1, d / 1.4); it.my = dy / d * Math.min(1, d / 1.4); it.sprint = d > 4; if (h.act === 'shoot' && d < 2.2) it.jump = true; }
  };
};
async function open() {
  const p = await (await b.newContext({ viewport: { width: +W, height: +H }, hasTouch: +H < 500, isMobile: +H < 500 })).newPage();
  p.setDefaultTimeout(240000);
  p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  const u = url + (url.includes('?') ? '&' : '?') + `seed=${seed}`;
  await p.goto(u);
  await p.getByRole('button', { name: '快速比赛' }).click();
  await p.getByRole('button', { name: '开赛' }).click();
  await p.waitForFunction(() => window.__fb, null, { timeout: 120000 });
  await p.evaluate(() => window.__fb.start());
  await p.evaluate(() => { window.__fbFreeze = true; });
  await p.evaluate(BOT);
  return p;
}
const tag = `${W}x${H}`;
try {
  if (mode === 'stills') {
    const p = await open();
    const want = (process.env.WANT ?? 'dribble,shoot,finish,defend').split(','); const got = new Set();
    for (let i = 0; i < 20000 && got.size < want.length; i++) {
      const hit = await p.evaluate(() => { for (let k = 0; k < 2; k++) { window.__botStep(1 / 60); window.__fb.frame(1 / 60, false); } const g = window.__fb.g; let r = null; let md = 99; const all = g.sides.flatMap((s) => s.court); for (let a = 0; a < all.length; a++) for (let c = a + 1; c < all.length; c++) md = Math.min(md, Math.hypot(all[a].x - all[c].x, all[a].y - all[c].y));
        for (const s of g.sides) for (const q of s.court) { const sp = Math.hypot(q.vx, q.vy);
          if (q.act === 'finish' && q.actT / q.actDur > 0.5 && q.shotKind === 'dunk') r = 'dunk';
          else if (q.act === 'shoot' && q.meter > 0.9) r = r ?? 'shoot'; else if (q.act === 'finish' && q.actT / q.actDur > 0.5) r = r ?? 'finish';
          else if (q.jumpT > 0 && g.off !== q.side && g.ball.mode === 'shot') r = r ?? 'block';
          else if (g.ball.mode === 'shot' && !q.jumpT && q.anim.follow <= 0 && Math.hypot((g.ball.shot?.tx ?? 0) - q.x, (g.ball.shot?.ty ?? 0) - q.y) < 4.2) r = r ?? 'board';
          else if (q.stun > 0.3) r = r ?? 'fall';
          else if (q.react > 0.3) r = r ?? (q.reactKind === 'cheer' ? 'cheer' : 'sad');
          else if (g.ball.holder === q && q.burst > 0 && q.act === 'none') r = r ?? 'crossover';
          else if (g.ball.holder === q && sp > 3.2 && q.act === 'none' && g.phase === 'live' && md > 0.9) r = r ?? 'dribble';
          else if (g.off !== q.side && sp < 3 && sp > 1.2 && g.ball.holder && g.phase === 'live' && window.__bot.n > 1200 && md > 1.15) r = r ?? 'defend'; }
        return r; });
      if (hit && want.includes(hit) && !got.has(hit)) { got.add(hit); await p.evaluate(() => window.__fb.frame(0.0001, true)); await p.screenshot({ path: `${out}/${tag}-${hit}.png`, timeout: 240000 }); console.log('shot', hit, i); }
    }
    console.log('got', [...got]);
  } else if (mode === 'timed') {
    // 同一种子、同一比赛时刻（固定步数）、同一画面：用来对比改动前后
    const p = await open(); let at = 0;
    for (const t of (process.env.STEPS ?? '900,1800,2700,3600').split(',').map(Number)) {
      await p.evaluate((n) => { for (let i = 0; i < n; i++) { window.__botStep(1 / 60); window.__fb.frame(1 / 60, false); } }, t - at); at = t;
      await p.evaluate(() => window.__fb.frame(0.0001, true)); await p.screenshot({ path: `${out}/${tag}-t${String(t).padStart(5, '0')}.png`, timeout: 240000 }); console.log('shot', t);
    }
  } else if (mode === 'closeup') {
    const p = await open();
    let done = false;
    for (let i = 0; i < 6000 && !done; i++) {
      done = await p.evaluate(() => { for (let k = 0; k < 2; k++) { window.__botStep(1 / 60); window.__fb.frame(1 / 60, false); } const f = window.__fb, g = f.g; const q = g.ball.holder; if (!q || q.side !== 0 || Math.hypot(q.vx, q.vy) < 3.4 || q.act !== 'none' || g.phase !== 'live') return false;
        for (let k = 0; k < 6; k++) { window.__botStep(1 / 60); f.frame(1 / 60, false); }
        const d = f.court.disp.get(q.id); f.court.soloId = q.id; f.court.camOverride = { px: d.x + 1.0, py: 1.3, pz: d.z + 3.5, lx: d.x + 0.3, ly: 0.95, lz: d.z, fov: 36 }; f.frame(0.0001, true); return true; });
    }
    await p.screenshot({ path: `${out}/${tag}-closeup-dribble.png`, timeout: 240000 });
    // 再取一张跑动近景（换角度看球鞋和球衣背面）
    await p.evaluate(() => { const f = window.__fb; const q = f.g.ball.holder; if (!q) return; const d = f.court.disp.get(q.id); f.court.camOverride = { px: d.x - 2.0, py: 1.1, pz: d.z + 3.2, lx: d.x + 0.2, ly: 0.85, lz: d.z, fov: 40 }; f.frame(0.0001, true); });
    await p.screenshot({ path: `${out}/${tag}-closeup-back.png`, timeout: 240000 });
  } else {
    // 视频：先静默找出"第一次出手/上篮"的时刻，再从头重放，录最后约 10 秒（固定时间步，15 帧/秒）
    const FPS = 15, SECS = 10, SUB = 4;                                       // 每帧 4 个 1/60 秒步
    let p = await open();
    // 候选：一次出手/上篮，且此前 9 秒比赛一直在进行；挑"球员最不挤"的那一次（窗口内两两最近距离的平均值最大）
    const tShot = await p.evaluate(() => { let lastDead = 0; const mds = []; let best = { i: -1, sc: -1 }; let lastCand = -9999;
      for (let i = 0; i < 60 * 260; i++) { window.__botStep(1 / 60); window.__fb.frame(1 / 60, false); const g = window.__fb.g; if (g.phase !== 'live') lastDead = i;
        let md = 99; const all = g.sides.flatMap((s) => s.court); for (let a = 0; a < all.length; a++) for (let c = a + 1; c < all.length; c++) md = Math.min(md, Math.hypot(all[a].x - all[c].x, all[a].y - all[c].y)); mds.push(md);
        for (const q of g.sides[0].court) if ((q.act === 'shoot' && q.meter > 0.9) || (q.act === 'finish' && q.actT / q.actDur > 0.6)) if (i - lastDead > 60 * 9 && i - lastCand > 120) { lastCand = i; let sum = 0; for (let k = i - 510; k <= i; k++) sum += mds[k]; const sc = sum / 511; if (sc > best.sc) best = { i, sc }; } }
      window.__vsc = best.sc; return best.i; });
    console.log('shot step', tShot); await p.close();
    p = await open();
    const start = Math.max(0, tShot - Math.round(SECS * 60 * 0.85));
    await p.evaluate((n) => { for (let i = 0; i < n; i++) { window.__botStep(1 / 60); window.__fb.frame(1 / 60, false); } }, start);
    const N = FPS * SECS; const t0 = Date.now(); const msf = [];
    for (let i = 0; i < N; i++) {
      const data = await p.evaluate((sub) => { for (let k = 0; k < sub - 1; k++) { window.__botStep(1 / 60); window.__fb.frame(1 / 60, false); } window.__botStep(1 / 60); return window.__fb.snap(1 / 60); }, SUB);
      const t1 = Date.now(); writeFileSync(`${out}/frames/f${String(i).padStart(4, '0')}.jpg`, Buffer.from(data.split(',')[1], 'base64')); msf.push(Date.now() - t1);
      if (i % 15 === 0) console.log('frame', i, 'elapsed s', ((Date.now() - t0) / 1000).toFixed(0));
    }
    console.log('video frames', N, 'avg screenshot ms', Math.round(msf.reduce((a, c) => a + c, 0) / msf.length));
  }
} finally { await b.close(); }
