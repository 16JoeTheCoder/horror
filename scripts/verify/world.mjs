// Gate 4d, from CS05 on. Another map in the same room, doors, things to use, carrying in both roles, and the frame
// rate on Pinefall with the horde and flying debris. Usage: world.mjs [tag]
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
  for (let i = 0; i < 4; i++) { const b = new Bot(`${q.url.replace('http', 'ws')}/ws`, `Bot ${i}`); b.goal = null; b.press = {}; b.look = 0;
    // Walks to b.goal and holds still there; b.press is sent once.
    b.drive = () => { const p = b.me?.p, f = { yaw: b.look, flashlight: true, ...b.press }; b.press = {}; if (b.goal && p) { const x = b.goal[0] - p[0], z = b.goal[1] - p[2]; if (Math.hypot(x, z) > 0.35) { f.yaw = Math.atan2(x, z); f.move_z = 1; } } return f; };
    await b.join(code); bots.push(b); }
  await a.click('[data-qa=start]'); await until(() => game(() => window.__game.mode === 'playing'), 15000); await dev('calm'); await sleep(1200);
  const camp = await game(() => ({ geo: window.__game.renderer.info.memory.geometries, map: window.__game.world.map_id })); check('a match starts in camp', camp.map === 'camp');

  // --- another map ---
  const t0 = performance.now(); await dev('map_pinefall'); check('Pinefall loads in the same room', await until(() => game(() => window.__game.mode === 'playing' && window.__game.world.map_id === 'pinefall' && window.__game.fps.me && Math.hypot(window.__game.fps.feet.x + 92, window.__game.fps.feet.z - 84) < 12)), `${Math.round(performance.now() - t0)} ms`);
  await dev('calm'); await sleep(600); await a.screenshot({ path: shot('pinefall') });
  const door = await game(() => window.__game.world.breakables.find(b => b.kind === 'door')), out = d => [door.p[0] + Math.sin(door.yaw) * d, door.p[2] + Math.cos(door.yaw) * d];
  /** Walks the browser player there with real keys and real mouse aim. */
  const walk = async (x, z, near = 0.35, ms = 9000) => { await k.down('KeyW'); const ok = await until(() => game(([x, z, n]) => { const g = window.__game, f = g.fps.feet, dx = x - f.x, dz = z - f.z; g.input.yaw = Math.atan2(dx, dz); return Math.hypot(dx, dz) < n; }, [x, z, near]), ms); await k.up('KeyW'); await sleep(250); return !!ok; };
  const face = (x, y, z) => game(([x, y, z]) => { const g = window.__game, c = g.camera.position; g.input.yaw = Math.atan2(x - c.x, z - c.z); g.input.pitch = Math.atan2(y - c.y, Math.hypot(x - c.x, z - c.z)); }, [x, y, z]);
  const stats = () => game(() => ({ ...window.__game.fps.pred.stats }));

  // --- the door ---
  await walk(...out(1.7)); await face(door.p[0], 1.6, door.p[2]); await sleep(250); check('the prompt offers the door', /open the door/i.test(await game(() => window.__game.prompt.root.textContent)));
  const open = () => game(id => window.__game.broken.find(b => b.id === id)?.on, door.id); await k.press('KeyF', { delay: 60 }); check('  F opens it', await until(open, 2000)); await sleep(350); await a.screenshot({ path: shot('door_open') }); await k.press('KeyF', { delay: 60 }); check('  and shuts it', await until(async () => !(await open()), 2000));
  await walk(...out(3.2)); await face(door.p[0], 1.2, door.p[2]); await sleep(300); await a.screenshot({ path: shot('cabin') });
  const depth = () => game(d => (window.__game.fps.feet.x - d.p[0]) * Math.sin(d.yaw) + (window.__game.fps.feet.z - d.p[2]) * Math.cos(d.yaw), door);
  await k.down('KeyW'); await sleep(1400); check('a closed door stops you', await depth() > 0.3, `${r2(await depth())} m in front of it`);
  await k.press('Digit3', { delay: 60 }); await until(async () => (await me(a)).weapon === 3); await sleep(400); const s0 = await stats(); await game(() => { window.__game.fps.pred.stats.worst = 0; });
  await a.mouse.down(); check('five swings open it, while you lean on it', await until(() => game(id => window.__game.broken.find(b => b.id === id)?.hp === 0, door.id), 6000)); await a.screenshot({ path: shot('splinters') }); await a.mouse.up();
  check('  and you walk in', await until(async () => await depth() < -0.6, 3000)); await k.up('KeyW'); const s1 = await stats(); check('  with at most one correction, never a snap', s1.snaps === s0.snaps && s1.worst < 0.8 && (s1.worst < 0.3 || s1.corrections - s0.corrections <= 1), `worst ${r2(s1.worst)} m, ${s1.corrections - s0.corrections} corrections`);

  // --- things to use ---
  const spot = async (kind, key) => game(([k, y]) => window.__game.world.interacts.find(t => t.kind === k && (!y || t.key === y)), [kind, key]);
  const note = await spot('note', 'ranger1'); await k.press('Digit1', { delay: 60 }); await walk(note.p[0] + 0.3, note.p[2] + 1.0, 0.4, 5000); await face(...note.p); await sleep(300); check('the prompt names the note', /note/i.test(await game(() => window.__game.prompt.root.textContent)), await game(() => window.__game.prompt.root.textContent));
  await a.screenshot({ path: shot('indoors') }); await k.press('KeyF', { delay: 60 }); check('F opens it', await until(() => game(() => window.__game.note.shown), 2000)); await sleep(300); await a.screenshot({ path: shot('note') }); await k.press('KeyF', { delay: 60 }); check('  and closes it', await until(() => game(() => !window.__game.note.shown), 2000));
  const fuse = await spot('fuse'); await walk(fuse.p[0] + 0.7, fuse.p[2] - 0.5, 0.4, 5000); await face(...fuse.p); await sleep(200); await k.press('KeyF', { delay: 60 }); check('F takes the fuse, once, for everyone', await until(() => bots[0].snap.used.includes(fuse.id), 2000) && !!(await until(() => game(id => window.__game.used.includes(id), fuse.id), 2000)));

  // --- carrying ---
  await walk(...out(-0.9), 0.4, 5000); await walk(...out(3), 0.4, 5000); const [px, pz] = out(4.4); bots[0].goal = [px, pz]; await until(() => Math.hypot(bots[0].me.p[0] - px, bots[0].me.p[2] - pz) < 0.6, 12000); bots[0].goal = null; bots[0].send({ type: 'DevAction', kind: 'down' }); await until(() => bots[0].me.downed); await sleep(1700);
  await face(px, 0.5, pz); await sleep(150); check('the prompt offers to carry a friend', /carry/i.test(await game(() => window.__game.prompt.root.textContent)), await game(() => window.__game.prompt.root.textContent));
  await k.press('KeyG', { delay: 60 }); check('G lifts them', await until(async () => (await me(a)).carrying === bots[0].id, 2000)); await game(() => { window.__game.fps.pred.stats.worst = 0; }); const c0 = await stats(), from = (await me(a)).p; const t1 = performance.now(); await game(() => { window.__game.input.yaw += 0.9; }); await k.down('KeyW'); await sleep(2500); await a.screenshot({ path: shot('carrying') }); await sleep(500); await k.up('KeyW');
  const to = (await me(a)).p, sp = Math.hypot(to[0] - from[0], to[2] - from[2]) / ((performance.now() - t1) / 1000), c1 = await stats(); check('  slower, and prediction agrees', sp < 4 && c1.snaps === c0.snaps && c1.worst < 0.3, `${r2(sp)} m/s, ${c1.corrections - c0.corrections} corrections`);
  await k.press('KeyG', { delay: 60 }); check('  G puts them down', await until(async () => (await me(a)).carrying === 0 && bots[0].me.carried_by === 0, 2000)); bots[0].send({ type: 'DevAction', kind: 'stage_clear' }); await until(() => !bots[0].me.downed);
  await dev('stage_clear'); await dev('legless'); await until(async () => (await me(a)).limbs !== 0); const here = (await me(a)).p; bots[1].goal = [here[0] + 0.8, here[2] + 0.8]; await until(() => Math.hypot(bots[1].me.p[0] - here[0], bots[1].me.p[2] - here[2]) < 1.8, 12000); bots[1].goal = null; await sleep(100); bots[1].press = { carry: true };
  check('a friend carries you', await until(async () => (await me(a)).carried_by === bots[1].id, 2500)); const r0 = await stats(); bots[1].goal = [-34, 38]; await sleep(700); const ride = await game(async () => { const g = window.__game, d = []; let l = g.camera.position.clone(); for (let i = 0; i < 90; i++) { await new Promise(requestAnimationFrame); d.push(l.distanceTo(g.camera.position)); l.copy(g.camera.position); } return { worst: Math.max(...d) }; }); await a.screenshot({ path: shot('carried') });
  const r1 = await stats(); check('  smoothly: no snap, no jump of the camera', r1.snaps === r0.snaps && r1.corrections === r0.corrections && ride.worst < 0.25, `largest step in a frame ${r2(ride.worst)} m`);
  await k.press('KeyG', { delay: 60 }); check('  and G lets you climb down', await until(async () => (await me(a)).carried_by === 0, 2000)); bots[1].goal = null; await dev('heal'); await sleep(400);

  // --- the height of it ---
  nurse = setInterval(() => { void dev('heal').catch(() => {}); for (const b of bots) b.send({ type: 'DevAction', kind: 'heal' }); }, 400); await dev('storm'); await dev('horde'); await sleep(2500);
  const load = await game(async () => { const g = window.__game, d = [], boxes = g.world.breakables; let worst = 0, most = 0, last = await new Promise(requestAnimationFrame); for (let i = 0; i < 420; i++) { if (i % 60 === 0) for (const b of boxes) g.debris.burst({ ...b, p: [g.fps.feet.x + Math.sin(b.id) * 4, g.fps.feet.y, g.fps.feet.z + Math.cos(b.id) * 4] }, [Math.sin(b.id) * 4, 2, Math.cos(b.id) * 4]); g.input.yaw += 0.01; const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; worst = Math.max(worst, g.renderer.info.render.calls); most = Math.max(most, g.debris.count); } d.sort((a, b) => a - b); return { fps: 1000 / d[d.length >> 1], p95: d[Math.floor(d.length * 0.95)], worst, most, n: g.snap.enemies?.length ?? 0 }; });
  await a.screenshot({ path: shot('pinefall_horde') }); check('under 120 draw calls with the horde, the storm and debris', load.worst < 120, `worst ${load.worst}`); check('  never more than 60 pieces', load.most <= 60 && load.most > 20, load.most); const pace = `${Math.round(load.fps)} fps median, p95 ${r2(load.p95)} ms`;
  if (q.gpu.hardware) check('60 fps at 1280x720 on Pinefall', load.fps >= 55 && load.p95 <= 25, pace); else console.log(`      pacing not asserted in software: ${pace}`);

  // --- and back, five times: nothing may pile up ---
  clearInterval(nurse); for (let i = 0; i < 4; i++) { await dev(i % 2 ? 'map_pinefall' : 'map_camp'); await until(() => game(m => window.__game.world.map_id === m && window.__game.mode === 'playing', i % 2 ? 'pinefall' : 'camp')); await sleep(250); }
  await dev('map_camp'); await until(() => game(() => window.__game.world.map_id === 'camp' && window.__game.mode === 'playing')); await sleep(9000); const geo = await game(() => window.__game.renderer.info.memory.geometries); check('going back and forth leaves nothing behind', geo <= camp.geo + 25, `${camp.geo} geometries at the start, ${geo} now`);
} catch (e) { failed++; console.log(`FAIL  scenario threw: ${e.stack}`); }
clearInterval(nurse); check('zero console errors and page errors', q.errors.length === 0, q.errors.slice(0, 5).join(' | '));
for (const b of bots) b.close(); await q.close(); console.log(`WORLD ${passed} passed, ${failed} failed on ${q.gpu.renderer}`); process.exit(failed ? 1 : 0);
