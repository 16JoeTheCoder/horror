// Gate 4c, from CS04 on. The storm in a real browser: flashes that compile nothing and never flicker dangerously,
// the Lightning Rod, blackouts, ammo drops, and frame rate at the height of it with the horde. Usage: storm.mjs [tag]
import { boot, create, me, root, sleep } from '../../client/qa/lib.mjs';
import { Bot } from './bot.mjs';

const tag = process.argv[2] ?? 'dev', q = await boot({ seed: 7 }), shot = n => `${root}/qa/${tag}_${n}.png`; let passed = 0, failed = 0;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`); return ok; };
const until = async (f, ms = 8000) => { const t = performance.now(); for (;;) { const v = await f(); if (v) return v; if (performance.now() - t > ms) return null; await sleep(50); } };
const r2 = v => Math.round(v * 100) / 100, bots = []; let nurse;
if (process.env.REQUIRE_GPU === '1') check('WebGL runs on a hardware GPU', q.gpu.hardware, q.gpu.renderer);
try {
  const a = await q.page('Paul', { w: 1280, h: 720 }), k = a.keyboard, game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind);
  const code = await create(a); for (let i = 0; i < 4; i++) { const b = new Bot(`${q.url.replace('http', 'ws')}/ws`, `Bot ${i}`); b.drive = t => ({ yaw: t * 0.5 + i, flashlight: true }); await b.join(code); bots.push(b); }
  await a.click('[data-qa=start]'); await until(() => game(() => window.__game.mode === 'playing'), 15000); await dev('calm'); await sleep(2500);
  await dev('storm'); check('the storm reaches the client', await until(() => game(() => { const e = window.__game.snap.env; return e.storm > 0.95 && e.rain > 0.9; }))); await sleep(800); await a.screenshot({ path: shot('storm') });

  // --- ten flashes ---
  /** Brightness of the flash per frame until it is over. */
  const flash = () => game(async () => { const g = window.__game, l = []; g.net.send({ type: 'DevAction', kind: 'strike' }); const t0 = performance.now(); let on = false; while (performance.now() - t0 < 2600) { await new Promise(requestAnimationFrame); l.push(g.storm.light); on ||= g.storm.light > 0; if (on && !g.storm.light) break; } return l; });
  const peaks = l => l.filter((v, i) => v > 0.05 && v > (l[i - 1] ?? 0) && v >= (l[i + 1] ?? 0)).length, calm = () => game(() => { const g = window.__game; return { programs: g.renderer.info.programs.length, moon: g.forest.moon.intensity }; });
  const before = await calm(), all = []; for (let i = 0; i < 10; i++) all.push(await flash()); const after = await calm();
  check('ten flashes light the woods', all.every(l => Math.max(...l) > 0.4), all.map(l => r2(Math.max(...l))).join(' ')); check('  with at most three flickers each', all.every(l => peaks(l) >= 1 && peaks(l) <= 3), all.map(peaks).join(' '));
  check('  and compile nothing', after.programs === before.programs && after.moon === before.moon, `${before.programs} programs before, ${after.programs} after`);
  await game(() => { window.__game.storm.gentle = true; }); const soft = await flash(); check('reduced flashes: one dim swell', peaks(soft) === 1 && Math.max(...soft) <= 0.45, `peak ${r2(Math.max(...soft))}`); await game(() => { window.__game.storm.gentle = false; });
  await dev('strike'); await until(() => game(() => window.__game.storm.light > 0.3), 1500); await a.screenshot({ path: shot('flash') });

  // --- Lightning Rod ---
  await k.press('Digit3', { delay: 60 }); await until(async () => (await me(a)).weapon === 3); bots[0].events.length = 0; await dev('strike'); check('the pipe hums first', await until(() => bots[0].events.some(e => e.kind === 'rod_hum'), 1500)); check('  and the player is warned', await until(() => game(() => window.__game.hud().humming), 400)); await sleep(250); await a.screenshot({ path: shot('hum') });
  await k.press('Digit1', { delay: 60 }); await sleep(1500); check('  letting go in time saves you', !(await me(a)).downed);
  await k.press('Digit3', { delay: 60 }); await until(async () => (await me(a)).weapon === 3); await dev('strike'); check('  holding on puts you on the ground, alive', await until(async () => { const m = await me(a); return m.downed && !m.dead; }, 3000)); await sleep(80); await a.screenshot({ path: shot('struck') });
  await dev('stage_clear'); await until(async () => !(await me(a)).downed); await k.press('Digit1', { delay: 60 });

  // --- blackout ---
  const fire = () => game(() => window.__game.forest.fireLight.intensity), lit = await fire(); await dev('blackout'); check('a blackout puts the camp fire out', await until(async () => await fire() < lit * 0.15, 2500), `${r2(lit)} to ${r2(await fire())}`); await sleep(500); await a.screenshot({ path: shot('blackout') });

  // --- mercy ammo ---
  await game(() => { const g = window.__game; g.input.yaw = Math.atan2(-g.fps.feet.x, -g.fps.feet.z) + 1.2; }); await sleep(250); await dev('drop'); check('an ammo box lies on the ground', await until(() => game(() => (window.__game.snap.pickups ?? []).length > 0))); await sleep(400); await a.screenshot({ path: shot('ammo') });
  await k.down('KeyW'); check('  and walking over it fills the reserve', await until(async () => (await me(a)).ammo[1] >= 24, 5000)); await k.up('KeyW');
  check('the fire comes back', await until(async () => await fire() > lit * 0.6, 14000));

  // --- the height of it ---
  nurse = setInterval(() => { void dev('heal').catch(() => {}); for (const b of bots) b.send({ type: 'DevAction', kind: 'heal' }); }, 400); await dev('horde'); await sleep(2500);
  const comfort = await game(() => { const g = window.__game, set = v => { g.settings.softFlash = v; g.settings.onChange(g.settings); g.cut.stop(); g.cut.start(1, 2); const on = g.cut.active; g.cut.stop(); return on; }; const soft = set(true), gentle = g.storm.gentle && g.bolt.gentle && g.fx.gentle; return { soft, gentle, normal: set(false) }; });
  check('reduced flashes also stop the camera static', !comfort.soft && comfort.gentle && comfort.normal, `cut runs: ${comfort.normal} normally, ${comfort.soft} reduced`);
  const load = await game(async () => { const g = window.__game, d = []; let worst = 0, last = await new Promise(requestAnimationFrame); for (let i = 0; i < 480; i++) { if (i % 120 === 0) { g.net.send({ type: 'DevAction', kind: 'strike' }); g.input.yaw += 1.57; } const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; worst = Math.max(worst, g.renderer.info.render.calls); } d.sort((a, b) => a - b); return { fps: 1000 / d[d.length >> 1], p95: d[Math.floor(d.length * 0.95)], worst, ratio: g.renderer.getPixelRatio(), max: Math.min(devicePixelRatio, 1.75), n: g.interp.enemies.length }; });
  check('under 120 draw calls with storm, lightning and horde', load.worst < 120, `worst ${load.worst}, ${load.n} monsters`); const pace = `${Math.round(load.fps)} fps median, p95 ${r2(load.p95)} ms, ratio ${load.ratio}`;
  if (q.gpu.hardware) check('60 fps at 1280x720 at the height of the storm', load.fps >= 55 && load.p95 <= 25 && load.ratio >= load.max * 0.99, pace); else console.log(`      pacing not asserted in software: ${pace}`);
} catch (e) { failed++; console.log(`FAIL  scenario threw: ${e.stack}`); }
clearInterval(nurse); check('zero console errors and page errors', q.errors.length === 0, q.errors.slice(0, 5).join(' | '));
for (const b of bots) b.close(); await q.close(); console.log(`STORM ${passed} passed, ${failed} failed on ${q.gpu.renderer}`); process.exit(failed ? 1 : 0);
