// Gate 4e, from CS06 on. Camp Endless in a live browser: the ghost obeys the server's rules, building with real keys,
// a night survived, and the frame rate with 80 structures and the horde. Usage: survival.mjs [tag]
import { boot, create, me, root, sleep } from '../../client/qa/lib.mjs';
import { Bot } from './bot.mjs';

const tag = process.argv[2] ?? 'dev', q = await boot({ seed: 7 }), shot = n => `${root}/qa/${tag}_${n}.png`; let passed = 0, failed = 0, nurse;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`); return ok; };
const until = async (f, ms = 8000) => { const t = performance.now(); for (;;) { const v = await f(); if (v) return v; if (performance.now() - t > ms) return null; await sleep(50); } };
const r2 = v => Math.round(v * 100) / 100, bots = [];
if (process.env.REQUIRE_GPU === '1') check('WebGL runs on a hardware GPU', q.gpu.hardware, q.gpu.renderer);
try {
  const a = await q.page('Paul', { w: 1280, h: 720 }), k = a.keyboard, game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind);
  const code = await create(a);
  for (let i = 0; i < 4; i++) { const b = new Bot(`${q.url.replace('http', 'ws')}/ws`, `Bot ${i}`); b.goal = null; b.drive = () => { const p = b.me?.p, f = { flashlight: true }; if (b.goal && p) { const x = b.goal[0] - p[0], z = b.goal[1] - p[2]; if (Math.hypot(x, z) > 0.4) { f.yaw = Math.atan2(x, z); f.move_z = 1; } } return f; }; await b.join(code); bots.push(b); }
  await a.click('[data-qa=mode-endless]'); check('the host picks Camp Endless, everyone sees it', await until(() => bots[0].snap?.mode === 'survival', 3000)); await a.click('[data-qa=start]');
  check('a day begins on its own map', await until(() => game(() => window.__game.mode === 'playing' && window.__game.world.map_id === 'endless' && window.__game.snap.match.stage === 'day'), 15000)); await sleep(1500); await a.screenshot({ path: shot('day') });
  const match = () => game(() => window.__game.snap.match), built = () => game(() => window.__game.built.length), text = () => game(() => window.__game.survivalHud.root.textContent);
  check('the clock and the scrap are on screen', /12/.test(await text()), (await text()).slice(0, 90));

  // --- building by hand ---
  await dev('scrap'); await sleep(300);
  const n0 = await built(), ammo = (await me(a)).ammo[0]; await k.press('KeyB', { delay: 60 }); check('B opens build mode', await until(() => game(() => window.__game.build.active), 1500)); await game(() => { const g = window.__game, f = g.fps.feet; g.input.yaw = Math.atan2(f.x, f.z); g.input.pitch = -0.35; }); await sleep(400); await a.screenshot({ path: shot('ghost') });
  await a.mouse.down(); await sleep(60); await a.mouse.up(); check('  a click builds a wall', await until(async () => await built() > n0, 2000)); check('  and never fires the gun', (await me(a)).ammo[0] === ammo); await sleep(300); await a.screenshot({ path: shot('wall') });
  const pred = () => game(() => ({ ...window.__game.fps.pred.stats })), fresh = () => game(() => { window.__game.fps.pred.stats.worst = 0; });
  await k.press('KeyB', { delay: 60 }); await sleep(300); await fresh(); const s0 = await pred(); await k.down('KeyW'); await sleep(1500); await k.up('KeyW'); const s1 = await pred(); check('  that stops you, as predicted', s1.snaps === s0.snaps && s1.worst < 0.3, `${s1.corrections - s0.corrections} corrections, worst ${r2(s1.worst)} m`);
  // A platform, on open ground to the left: walk into it and you are on top of it.
  await dev('scrap'); await game(() => { window.__game.input.yaw += Math.PI / 2; window.__game.input.pitch = 0; }); await k.down('KeyW'); await sleep(500); await k.up('KeyW'); await k.press('KeyB', { delay: 60 }); await k.press('Digit3', { delay: 60 }); await sleep(300); await a.screenshot({ path: shot('platform_ghost') }); const n1 = await built(); await a.mouse.down(); await sleep(60); await a.mouse.up();
  check('a platform goes up', await until(async () => await built() > n1, 2000), await game(() => window.__game.build.root.textContent.slice(0, 60))); await k.press('KeyB', { delay: 60 }); await fresh(); const y0 = (await me(a)).p[1]; await k.down('KeyW'); const top = await until(async () => { const p = await me(a); return p.grounded && p.p[1] > y0 + 2.2; }, 4000); await k.up('KeyW'); const s2 = await pred(); check('  and walking into it climbs it, as predicted', !!top && s2.snaps === s1.snaps && s2.worst < 0.3, `worst ${r2(s2.worst)} m`); await a.screenshot({ path: shot('platform') });

  // --- the same rules on both sides ---
  // A bot asks for 200 things in random places; the browser says beforehand what the server will answer.
  const b = bots[0]; let same = 0, yes = 0, wrong = []; for (let i = 0; i < 5; i++) b.send({ type: 'DevAction', kind: 'scrap' });
  for (let n = 0; n < 200; n++) {
    if (n % 40 === 0) { for (let i = 0; i < 4; i++) b.send({ type: 'DevAction', kind: 'scrap' }); await sleep(120); }
    const kind = ['barricade', 'spikes', 'platform', 'floodlight', 'bench', 'boards'][n % 6], p = b.me.p, w = { kind, p: [p[0] + (Math.random() - 0.5) * 11, p[1], p[2] + (Math.random() - 0.5) * 11], yaw: Math.random() * 6.28 };
    const no = await game(([w, id]) => window.__game.wouldBuild(w.kind, w.p, w.yaw, id), [w, b.id]), before = b.events.length; b.send({ type: 'Build', ...w });
    const at = performance.now(); let done = false; while (performance.now() - at < (no === null ? 600 : 90) && !done) { done = b.events.slice(before).some(e => e.kind === 'structure_built' && e.by === b.id); if (!done) await sleep(10); }
    if (done === (no === null)) same++; else wrong.push(`${kind}:${no}@${(await match()).stage} ${Math.round((await match()).timer)}`); yes += done;
    if (done) await sleep(60); if (n % 50 === 49) { b.goal = [Math.sin(n) * 9, Math.cos(n) * 9]; await sleep(1600); b.goal = null; await sleep(250); }
  }
  check('200 wishes: ghost and server agree on every one', same === 200, `${yes} built, ${200 - same} differ ${wrong.slice(0, 5).join(' ')}`); check('  and both answers happen', yes > 15 && yes < 185);

  // --- a night ---
  nurse = setInterval(() => { void dev('heal').catch(() => {}); for (const x of bots) x.send({ type: 'DevAction', kind: 'heal' }); }, 400);
  if ((await match()).stage === 'day') await dev('skip'); check('dusk falls', await until(async () => (await match()).stage === 'night', 3000)); await sleep(5200); await a.screenshot({ path: shot('night') });
  check('monsters come for the camp', await until(() => game(() => window.__game.snap.enemies?.length > 2), 25000));
  await dev('fort'); await dev('horde'); await sleep(2500); const load = await game(async () => { const g = window.__game, d = []; let worst = 0, last = await new Promise(requestAnimationFrame); for (let i = 0; i < 420; i++) { g.input.yaw += 0.015; const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; worst = Math.max(worst, g.renderer.info.render.calls); } d.sort((a, b) => a - b); return { fps: 1000 / d[d.length >> 1], p95: d[Math.floor(d.length * 0.95)], worst, n: g.built.length }; });
  await a.screenshot({ path: shot('siege') }); check('a full fort stands', load.n > 60, load.n); check('under 120 draw calls with the fort, the horde and the storm', load.worst < 120, `worst ${load.worst}`);
  const pace = `${Math.round(load.fps)} fps median, p95 ${r2(load.p95)} ms`; if (process.env.REQUIRE_GPU === '1') check('60 fps at 1280x720 in the siege', load.fps >= 58 && load.p95 < 25, pace); else console.log(`INFO  ${pace}`);
  await dev('skip'); check('dawn burns them, and it is day 2', await until(async () => { const m = await match(); return m.stage === 'day' && m.night === 2; }, 4000)); await sleep(5000); await a.screenshot({ path: shot('dawn') });
  check('nobody is left dead', await game(() => window.__game.snap.players.every(p => !p.dead))); check('zero console errors and page errors', !q.errors.length, q.errors.slice(0, 3).join(' | '));
} catch (e) { failed++; console.log('FAIL  crashed:', e.message.split('\n')[0]); }
clearInterval(nurse); for (const b of bots) b.close(); await q.close();
console.log(`SURVIVAL ${passed} passed, ${failed} failed on ${q.gpu.renderer}`); process.exit(failed ? 1 : 0);
