// The six pictures of CS14 and its budget at the desk: both screens live, draw calls, triangles, pace. About a minute.
// Usage: [REQUIRE_GPU=1] node client/qa/cs14.mjs   -> client/qa/out/cs14_*.png and one line of numbers
import { boot, create, look, out, sleep } from './lib.mjs';
const q = await boot({ seed: 7 }), a = await q.page('Paul', { w: 1280, h: 720 }), k = a.keyboard, gpu = process.env.REQUIRE_GPU === '1'; let bad = 0;
const game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), shot = n => a.screenshot({ path: `${out}/cs14_${n}.png` });
const until = async (f, ms = 8000) => { const t = performance.now(); for (;;) { const v = await f(); if (v) return v; if (performance.now() - t > ms) return null; await sleep(40); } };
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${info})`); };
const mark = (list, key) => game(([l, k]) => window.__game.world[l].find(t => t.key === k), [list, key]);
/** Look at a point of the world. */
const face = p => game(p => { const g = window.__game, c = g.camera.position; g.input.yaw = Math.atan2(p[0] - c.x, p[2] - c.z); g.input.pitch = Math.atan2(p[1] - c.y, Math.hypot(p[0] - c.x, p[2] - c.z)); }, p);
const walk = async (x, z, near = 0.4, ms = 7000) => { await k.down('KeyW'); const ok = await until(() => game(([x, z, n]) => { const g = window.__game, f = g.fps.feet, dx = x - f.x, dz = z - f.z; g.input.yaw = Math.atan2(dx, dz); return Math.hypot(dx, dz) < n; }, [x, z, near]), ms); await k.up('KeyW'); await sleep(150); return ok; };
try {
  await create(a); await a.click('[data-qa=start]'); await until(() => game(() => window.__game.mode === 'playing'), 15000);
  await dev('map_watch'); await until(() => game(() => window.__game.world.map_id === 'st_jude' && window.__game.mode === 'playing'), 20000); await sleep(1500); await dev('calm'); await dev('clear_enemies');
  await dev('tour_0'); await sleep(1500); await shot('control_core_dual_cctv');
  // --- the budget where it is tightest: at the desk, both screens on, the horde outside ---
  await dev('horde'); await sleep(800);
  const s = await game(async () => { const g = window.__game, d = []; let calls = 0, tris = 0, last = await new Promise(requestAnimationFrame); for (let i = 0; i < 240; i++) { const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; calls = Math.max(calls, g.renderer.info.render.calls); tris = Math.max(tris, g.renderer.info.render.triangles); } d.sort((x, y) => x - y); return { calls, tris, mid: d[120], p95: d[228], cams: [...g.shift.cams] }; });
  check('both screens are on', s.cams.every(n => n > 0), s.cams.join(' ')); check('under 120 draw calls', s.calls < 120, s.calls); check('60 fps at the desk', !gpu || s.mid < 17.5 && s.p95 < 30, `median ${s.mid.toFixed(2)} ms, 95% ${s.p95.toFixed(2)} ms, ${Math.round(s.tris / 1000)}k triangles`);
  await dev('clear_enemies'); await dev('heal');
  await dev('tour_2'); await sleep(600); await look(a, 3.5, -0.08); await sleep(700); await shot('morgue_gurneys_drawers');
  // --- a hall that dies tube by tube: the cue as the server sends it, taken half way ---
  await dev('tour_4'); await sleep(500); await look(a, 1.57, 0.02); await sleep(500); await game(() => { const g = window.__game, b = new Uint8Array([1, 0, 1]); g.jude.cue(1, b); g.judeSfx.cue(1, b); }); await sleep(1700); await shot('isolation_cascade_flicker');
  await dev('watch_keys'); const key = await mark('interacts', 'key_1_0'); await dev('tour_1'); await sleep(500); await walk(key.p[0] + 2, key.p[2] + 1.2); await face(key.p); await sleep(600); await shot('paired_task_props');
  // --- a door shut from the booth, seen from the wing with its crank ---
  await dev('tour_0'); await sleep(400); const sw = await mark('interacts', 'door_1'); await walk(sw.p[0] - 0.9, sw.p[2], 0.35); await face(sw.p); await sleep(250); await k.press('KeyF', { delay: 60 }); await sleep(1200);
  await dev('tour_4'); await sleep(500); const crank = await mark('interacts', 'crank_1'); await walk(crank.p[0] + Math.sin(crank.yaw) * 3.4, crank.p[2] + Math.cos(crank.yaw) * 3.4 , 0.6, 3000); await face([crank.p[0] - 0.4, 1.5, crank.p[2] * 0.5]); await sleep(600); await shot('blast_door_closed');
  await dev('tour_10'); await sleep(600); const altar = await mark('landmarks', 'altar'); await look(a, -1.9, -0.05); await sleep(700); await shot('secret_basement_contrast'); if (altar) { await walk(-34, 46); await walk(-34, 33, 0.8, 9000); await face([altar.p[0], altar.p[1] + 1, altar.p[2]]); await sleep(700); await shot('altar'); }
} catch (e) { check('no exception', false, e.stack ?? e.message); }
check('zero console errors', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close(); process.exit(bad ? 1 : 0);
