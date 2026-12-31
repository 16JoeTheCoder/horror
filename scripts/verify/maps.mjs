// Gate 4h, from CS07 on: all four maps in one session. Every tour stop with the horde, its boss and the storm (budget, pace, no late
// shader, a picture), then the things in them with real keys: Mule, bell, water, locker, flare, grenade, collapse, trolley,
// lift. Rules are in server/tests; this checks what a player gets. Usage: maps.mjs [tag]
import { boot, create, look, me, root, sleep } from '../../client/qa/lib.mjs';
import { Bot } from './bot.mjs';

const tag = process.argv[2] ?? 'dev', q = await boot({ seed: 7 }), shot = n => `${root}/qa/${tag}_${n}.png`; let passed = 0, failed = 0, nurse;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`); return ok; };
const until = async (f, ms = 8000) => { const t = performance.now(); for (;;) { const v = await f(); if (v) return v; if (performance.now() - t > ms) return null; await sleep(40); } };
const r2 = v => Math.round(v * 100) / 100, gpu = process.env.REQUIRE_GPU === '1';
/** Which way to look at each stop, from TOUR in server/src/maps. */
const YAW = { pinefall: [], site09: [0.3, 0, 1.57, 2.4, 0, 0.2, 3.14, 3.14, 3.14, 3.14, 0.8, 0.05], endless: [], st_jude: [0, 0, 0, 1.57, 1.57, 0, 3.14, 3.14, -1.57, -1.57, -1.57, 1.57] }, STOPS = { endless: 8 }, BOSS = { pinefall: 'matriarch', site09: 'abomination', endless: 'matriarch' }, PITCH = { site093: -0.75 };
if (gpu) check('WebGL runs on a hardware GPU', q.gpu.hardware, q.gpu.renderer);
try {
  const a = await q.page('Paul', { w: 1280, h: 720 }), k = a.keyboard, game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind);
  const code = await create(a), b = new Bot(`${q.url.replace('http', 'ws')}/ws`, 'Bot'); b.drive = () => ({ yaw: 1, flashlight: true }); await b.join(code);
  await a.click('[data-qa=start]'); await until(() => game(() => window.__game.mode === 'playing'), 15000);
  const thing = (kind, key) => game(([k, y]) => window.__game.world.interacts.find(t => t.kind === k && (!y || t.key === y)), [kind, key]);
  const face = (x, y, z) => game(([x, y, z]) => { const g = window.__game, c = g.camera.position; g.input.yaw = Math.atan2(x - c.x, z - c.z); g.input.pitch = Math.atan2(y - c.y, Math.hypot(x - c.x, z - c.z)); }, [x, y, z]);
  const walk = async (x, z, near = 0.4, ms = 9000) => { await k.down('KeyW'); const ok = await until(() => game(([x, z, n]) => { const g = window.__game, f = g.fps.feet, dx = x - f.x, dz = z - f.z; g.input.yaw = Math.atan2(dx, dz); return Math.hypot(dx, dz) < n; }, [x, z, near]), ms); await k.up('KeyW'); await sleep(150); return ok; };
  const heard = kind => b.events.filter(e => e.kind === kind), stats = () => game(() => ({ ...window.__game.fps.pred.stats })), calm = async () => { await dev('calm'); await dev('clear_enemies'); await dev('heal'); };
  /** Two seconds of frames: worst draw calls and triangles, median and 95th percentile of the pace. */
  const pace = () => game(async () => { const g = window.__game, d = []; let calls = 0, tris = 0, last = await new Promise(requestAnimationFrame); for (let i = 0; i < 110; i++) { const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; calls = Math.max(calls, g.renderer.info.render.calls); tris = Math.max(tris, g.renderer.info.render.triangles); } d.sort((x, y) => x - y); return { calls, tris, mid: d[55], p95: d[104] }; });
  const programs = () => game(() => window.__game.renderer.info.programs.length);

  for (const map of process.env.ONLY ? [process.env.ONLY] : ['pinefall', 'site09', 'endless', 'st_jude']) {
    const stops = STOPS[map] ?? 12;
    await dev(map === 'st_jude' ? 'map_watch' : `map_${map}`); check(`${map} loads`, await until(() => game(m => window.__game.mode === 'playing' && window.__game.world.map_id === m, map), 20000)); await sleep(1500); await dev('storm');
    nurse = setInterval(() => { void dev('heal').catch(() => {}); b.send({ type: 'DevAction', kind: 'heal' }); }, 400);
    const all = []; let first = 0; for (let i = 0; i < stops; i++) {
      await dev(`tour_${i}`); await sleep(350); if (YAW[map][i] !== undefined) await look(a, YAW[map][i], PITCH[map + i] ?? -0.03); await sleep(450); await a.screenshot({ path: shot(`${map}_${String(i).padStart(2, '0')}`) });
      if (BOSS[map]) await dev(`spawn_${BOSS[map]}`); await dev('horde'); await sleep(500); all.push({ i, ...await pace(), n: await game(() => window.__game.interp.enemies.length) }); await dev('clear_enemies'); if (!i) first = await programs();
    }
    clearInterval(nurse); const top = f => all.reduce((x, y) => f(y) > f(x) ? y : x), c = top(s => s.calls), t = top(s => s.tris), m = top(s => s.mid), p = top(s => s.p95);
    check('  under 120 draw calls at every stop', c.calls < 120, `worst ${c.calls} at ${c.i}`); check('  under 600k triangles', t.tris < 600e3, `worst ${Math.round(t.tris / 1000)}k at ${t.i}, horde ${Math.max(...all.map(s => s.n))}`);
    check('  60 fps with horde and storm', !gpu || m.mid < 17.5 && p.p95 < 30, `median ${r2(m.mid)} ms at ${m.i}, 95% ${r2(p.p95)} ms at ${p.i}`); check('  no shader compiled on the way', await programs() - first <= 1, `${first} to ${await programs()}`);

    if (map === 'pinefall') {
      await dev('tour_0'); await calm(); await sleep(500); const cart = await game(() => window.__game.snap.vehicles[0]); await walk(cart.p[0] + 1.9, cart.p[2], 0.5, 12000); await face(cart.p[0], cart.p[1], cart.p[2]); await sleep(250);
      await k.press('KeyF', { delay: 60 }); check('F boards the Mule', await until(async () => (await me(a)).vehicle, 2500)); const s0 = await stats(), from = (await me(a)).p; await k.down('KeyW'); await sleep(2200); await a.screenshot({ path: shot('mule') }); await k.up('KeyW'); const to = (await me(a)).p, s1 = await stats();
      check('  it drives, and the view rides along without a snap', Math.hypot(to[0] - from[0], to[2] - from[2]) > 4 && s1.snaps === s0.snaps, `${r2(Math.hypot(to[0] - from[0], to[2] - from[2]))} m`); await until(async () => { const v = await game(() => window.__game.snap.vehicles[0].v); return Math.hypot(...v) < 0.4; }, 6000); await k.press('KeyF', { delay: 60 }); check('  F gets off', await until(async () => !(await me(a)).vehicle, 3000));
    } else if (map === 'endless') {
      // --- a late night on the hill: the bell, then the boss at arm's length ---
      await dev('night_5'); await dev('tour_0'); await calm(); await sleep(400); await dev('spawn_matriarch'); const boss = () => game(() => window.__game.interp.enemies.find(m => m.kind === 'matriarch')); check('the Matriarch stands on the hill', await until(boss, 3000));
      const say = b.events.filter(e => e.kind === 'boss').length; await until(async () => { await dev('heal'); const m = await boss(); if (m) await face(m.p[0], m.p[1] + 2, m.p[2]); return b.events.filter(e => e.kind === 'boss' && e.what === 'slam').length; }, 25000); await a.screenshot({ path: shot('matriarch') });
      check('  she says where she will hit before she does', b.events.filter(e => e.kind === 'boss').length > say && b.events.filter(e => e.kind === 'boss' && ['slam', 'throw'].includes(e.what)).every(e => e.t > 0.3 && e.r > 0), [...new Set(b.events.filter(e => e.kind === 'boss').map(e => e.what))].join(' '));
    } else if (map === 'st_jude') {
      // --- the desk: both screens live, a door from the booth, and the crank that opens it from the wrong side ---
      await dev('tour_0'); await calm(); await sleep(900); const w = () => game(() => window.__game.watch()), cams = () => game(() => [...window.__game.shift.cams]); check('the desk is yours', (await cams()).every(n => n > 0), (await cams()).join(' ')); const c0 = await cams(); await k.press('KeyZ', { delay: 60 }); await sleep(200); check('  Z steps the left screen', (await cams())[0] !== c0[0] && (await me(a)).roll_t <= 0);
      await a.screenshot({ path: shot('desk') }); const sw = await thing('switch', 'door_1'), leaf = await game(() => window.__game.world.breakables.filter(b => b.kind === 'shutter').sort((x, y) => Math.hypot(x.p[0] - 17.36, x.p[2]) - Math.hypot(y.p[0] - 17.36, y.p[2]))[0].id), shut = () => a.evaluate(id => window.__game.snap.breakables?.find(x => x.id === id)?.on, leaf);
      await walk(sw.p[0] - 0.9, sw.p[2], 0.35, 11000); await face(...sw.p); await sleep(250); await k.press('KeyF', { delay: 60 }); check('F shuts wing B', await until(async () => await shut() === false, 3500)); check('  and it costs power', (await w()).power < 100, r2((await w()).power));
      await dev('tour_4'); const cr = await thing('crank', 'crank_1'); await sleep(400); await walk(cr.p[0] + Math.sin(cr.yaw) * 0.9, cr.p[2] + Math.cos(cr.yaw) * 0.9, 0.35, 11000); await face(...cr.p); await sleep(250); await k.down('KeyF'); await sleep(2500); await a.screenshot({ path: shot('crank') }); check('the crank turns while F is held', (await w()).holds.some(h => h.id === cr.id && h.k > 0.2)); const up = await until(async () => await shut() === true, 6500); await k.up('KeyF'); check('  six seconds, and the door is up', !!up);
      await dev('tour_10'); b.send({ type: 'DevAction', kind: 'tour_10' }); await dev('watch_dark'); await sleep(500); check('the dark comes', ((await w()).flags & 1) === 1); await a.screenshot({ path: shot('dark') });
    } else {
      // --- the hall: lockers ---
      await dev('tour_5'); await calm(); await sleep(500); const at = (await me(a)).p, lock = await game(p => window.__game.world.interacts.filter(t => t.kind === 'locker').sort((x, y) => Math.hypot(x.p[0] - p[0], x.p[2] - p[2]) - Math.hypot(y.p[0] - p[0], y.p[2] - p[2]))[0], at);
      const front = d => [lock.p[0] + Math.sin(lock.yaw) * d, lock.p[2] + Math.cos(lock.yaw) * d]; await walk(...front(1.5), 0.4, 18000); await face(...lock.p); await sleep(250); await k.press('KeyF', { delay: 60 });
      check('F opens a locker and you are in it', await until(async () => (await me(a)).locker === lock.id, 2500)); await sleep(500); await a.screenshot({ path: shot('locker') }); await k.press('KeyF', { delay: 60 }); check('  and out again', await until(async () => !(await me(a)).locker, 2500));
      // --- one grenade, three timbers, one tunnel ---
      await dev('tour_8'); await calm(); await sleep(400); const n0 = (await me(a)).nades; await look(a, 3.14, 0.02); await k.press('KeyZ', { delay: 60 }); check('Z throws a flare', await until(async () => (await me(a)).nades[0] === n0[0] - 1, 2000)); await sleep(900); await a.screenshot({ path: shot('flare') });
      const rock = await game(() => { const g = window.__game, p = g.fps.feet; return g.world.breakables.filter(b => b.kind === 'rockfall').sort((x, y) => Math.hypot(x.p[0] - p.x, x.p[2] - p.z) - Math.hypot(y.p[0] - p.x, y.p[2] - p.z))[0]; }); await look(a, 3.14, -0.36); await k.press('KeyX', { delay: 60 });
      check('a grenade brings the tunnel down', await until(() => heard('collapse').some(e => e.id === rock.id && e.done), 8000), heard('explosion').map(e => e.p.join(' ')).join(', ')); await sleep(300); await a.screenshot({ path: shot('collapse') }); await sleep(900); const s0 = await stats(); await walk(rock.p[0], rock.p[2], 0.6, 2500); const wall = await game(z => Math.abs(window.__game.fps.feet.z - z), rock.p[2]), s1 = await stats();
      check('  and the rock stops you, prediction agrees', wall > 1.4 && s1.snaps === s0.snaps, `${r2(wall)} m from its middle`);
      // --- the trolley ---
      await dev('tour_7'); await calm(); await sleep(400); const tr = await game(() => window.__game.snap.trolleys[0]); await walk(tr.p[0] + Math.sin(tr.yaw) * -1.3, tr.p[2] - Math.cos(tr.yaw) * 1.3, 0.5, 12000); await look(a, tr.yaw); await k.down('KeyW'); await sleep(2500); await k.up('KeyW'); const moved = await game(() => window.__game.snap.trolleys[0]); check('hands push the trolley', Math.hypot(moved.p[0] - tr.p[0], moved.p[2] - tr.p[2]) > 1.5, `${r2(Math.hypot(moved.p[0] - tr.p[0], moved.p[2] - tr.p[2]))} m`); await a.screenshot({ path: shot('trolley') });
      // --- the lift: thirty-five seconds in which nothing may move you ---
      const stage = () => game(() => window.__game.snap.match.stage); for (let i = 0; i < 8 && await stage() !== 'lift'; i++) { await dev('stage_clear'); await sleep(250); } await dev('tour_9'); b.send({ type: 'DevAction', kind: 'tour_9' }); await calm(); await sleep(500); const sw = await thing('switch', 'lift'); let bot = b.me;
      b.drive = () => { bot = b.me; const dx = 77.4 - bot.p[0], dz = -85 - bot.p[2]; return { yaw: Math.atan2(dx, dz), move_z: Math.hypot(dx, dz) > 0.5 ? 1 : 0 }; }; await walk(sw.p[0] - 0.9, sw.p[2], 0.4, 14000); await until(() => Math.hypot(b.me.p[0] - 77.4, b.me.p[2] + 85) < 1.2, 14000); await face(...sw.p); await sleep(200); await k.press('KeyF', { delay: 60 });
      check('the lift starts with everybody inside', await until(() => game(() => window.__game.snap.env.lift > 0), 2500)); await game(() => { Object.assign(window.__game.fps.pred.stats, { corrections: 0, snaps: 0, worst: 0 }); }); const p0 = (await me(a)).p, l0 = await stats(); await sleep(12000); await a.screenshot({ path: shot('lift') }); await until(async () => await stage() !== 'lift', 40000); const p1 = (await me(a)).p, l1 = await stats();
      check('  nothing moves you: no snap, no correction', Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) < 0.05 && l1.snaps === l0.snaps && l1.corrections === l0.corrections, `stage ${await stage()}, moved ${r2(Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]))} m, ${l1.snaps - l0.snaps} snaps, ${l1.corrections - l0.corrections} corrections, worst so far ${l0.worst.toFixed(4)} and then ${l1.worst.toFixed(4)} m`);
    }
    await calm();
  }
  b.close?.(); check('zero console errors', q.errors.length === 0, q.errors.slice(0, 4).join(' | '));
} catch (e) { check('no exception', false, e.stack ?? e.message); }
clearInterval(nurse); await q.close(); console.log(`MAPS ${failed ? 'FAIL' : 'PASS'}: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
