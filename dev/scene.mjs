// 开发用：在真实比赛画面里取样。用法：node dev/scene.mjs <W> <H> <标签> [种子] [动作:dribble,shoot,finish,defend]
import { chromium } from '@playwright/test';
const [W, H, tag, seed = '7', want = 'dribble,shoot,finish,defend'] = process.argv.slice(2);
const port = process.env.PORT ?? '5200';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
try {
  const p = await (await b.newContext({ viewport: { width: +W, height: +H }, hasTouch: +H < 500, isMobile: +H < 500 })).newPage();
  p.setDefaultTimeout(180000);
  p.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  await p.goto(`http://127.0.0.1:${port}/?q=${process.env.Q ?? "medium"}&seed=${seed}&px=${process.env.PX ?? "1"}`);
  await p.getByRole('button', { name: '快速比赛' }).click();
  await p.getByRole('button', { name: '开赛' }).click();
  await p.waitForFunction(() => window.__fb, null, { timeout: 120000 });
  await p.evaluate(() => window.__fb.start());
  await p.evaluate(() => {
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
  });
  const got = new Set(); const wanted = want.split(',');
  for (let i = 0; i < 4000 && got.size < wanted.length; i++) {
    const hit = await p.evaluate(() => { for (let k = 0; k < 2; k++) { window.__botStep(1 / 60); window.__fb.frame(1 / 60, false); } const g = window.__fb.g; let r = null;
      for (const s of g.sides) for (const q of s.court) { const sp = Math.hypot(q.vx, q.vy);
        if (q.act === 'shoot' && q.meter > 0.9) r = 'shoot'; else if (q.act === 'finish' && q.actT / q.actDur > 0.5) r = 'finish';
        else if (g.ball.holder === q && sp > 3.2 && q.act === 'none' && g.phase === 'live') r = r ?? 'dribble';
        else if (g.off !== q.side && sp < 3 && sp > 1.2 && g.ball.holder && g.phase === 'live') r = r ?? 'defend'; }
      return r; });
    if (hit && wanted.includes(hit) && !got.has(hit)) { got.add(hit); if (process.env.CLOSE) await p.evaluate((h) => { const f = window.__fb, g = f.g; let t = null; for (const sd of g.sides) for (const q of sd.court) { const sp = Math.hypot(q.vx, q.vy); if ((h === 'dribble' && g.ball.holder === q) || (h === 'shoot' && q.act === 'shoot') || (h === 'finish' && q.act === 'finish') || (h === 'defend' && g.off !== q.side && sp > 1.2 && sp < 3)) t = t ?? q; } if (t) { const d = f.court.disp.get(t.id) ?? { x: t.x, z: t.y }; f.court.soloId = t.id; const a = t.face ?? 0; f.court.camOverride = { px: d.x + 0.6, py: 1.45, pz: d.z + 3.6, lx: d.x + 0.2, ly: 1.15, lz: d.z, fov: 32 }; void a; } }, hit);
    await p.evaluate(() => window.__fb.frame(0.0001, true)); await p.screenshot({ path: `samples/${tag}-${hit}.png`, timeout: 180000 }); }
  }
  console.log('got', [...got]);
} finally { await b.close(); }
