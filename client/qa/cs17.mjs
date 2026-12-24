// CS17 Redline Sector-9 in a live browser: the six pictures of the plan and what has to hold around them. About a minute and a half.
// Usage: [REQUIRE_GPU=1] node client/qa/cs17.mjs [tag]   -> client/qa/out/cs17_1..6_*.jpg
import { boot, create, join, look, me, out, sleep, start } from './lib.mjs';
let bad = 0; const check = (n, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  (${info})`); };
const until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms) { if (await f()) return true; await sleep(50); } return false; };
const dev = (p, kind) => p.evaluate(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), shot = (p, n) => p.screenshot({ path: `${out}/cs17_${n}.jpg`, type: 'jpeg', quality: 84 });
const qa = (p, a, x) => p.evaluate(([a, x]) => void window.__qaRedline(a, x), [a, x]), red = p => p.evaluate(() => window.__game.snap.match.redline), calls = p => p.evaluate(() => window.__game.renderer.info.render.calls);
let worst = 0; const draw = async p => { worst = Math.max(worst, await calls(p)); };
/** Looks at a thing of the map with the server's eyes. */
const face = (p, kind, key) => p.evaluate(([kind, key]) => { const g = window.__game, t = g.world.interacts.filter(t => t.kind === kind && (!key || t.key === key)), f = g.camera.position; t.sort((a, b) => Math.hypot(a.p[0] - f.x, a.p[2] - f.z) - Math.hypot(b.p[0] - f.x, b.p[2] - f.z)); const c = t[0].p; g.input.yaw = Math.atan2(c[0] - f.x, c[2] - f.z); g.input.pitch = Math.atan2(c[1] - f.y, Math.hypot(c[0] - f.x, c[2] - f.z)); return Math.hypot(c[0] - f.x, c[2] - f.z); }, [kind, key]);
const pace = p => p.evaluate(async () => { const g = window.__game, d = []; let calls = 0, tris = 0, last = await new Promise(requestAnimationFrame); for (let i = 0; i < 150; i++) { const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; calls = Math.max(calls, g.renderer.info.render.calls); tris = Math.max(tris, g.renderer.info.render.triangles); } d.sort((a, b) => a - b); return { mid: d[75], p95: d[142], calls, tris }; });
const q = await boot({ seed: 7 }), gpu = process.env.REQUIRE_GPU === '1'; try {
  const a = await q.page('Paul'), b = await q.page('Ringo'); await join(b, await create(a)); await a.click('[data-qa=mode-redline]'); await start([a, b]);
  check('Sector-9 loads', await a.evaluate(() => window.__game.world.map_id) === 'redline_sector9'); for (const k of ['calm', 'clear_enemies', 'rl_visit_1', 'heal']) await dev(a, k); await dev(b, 'rl_visit_3'); await a.mouse.click(640, 360); await b.mouse.click(640, 360); await sleep(900);
  // 1
  await look(a, Math.PI / 2, 0); await sleep(400); await qa(a, 'spawn_variants'); await sleep(300); await shot(a, '1_lineup'); await draw(a); const programs = await a.evaluate(() => window.__game.renderer.info.programs.length);
  // 2
  await qa(a, 'trigger_bite', 280); await sleep(250); await shot(a, '2_bite'); await draw(a);
  const db = await a.evaluate(async () => { const { master } = window.__game.sfx.constructor.bench, b = window.__qaRedline('trigger_bite', 280), c = new OfflineAudioContext(2, 48000, 48000), s = c.createBufferSource(); s.buffer = b; s.connect(master(c, c.destination).loud); s.start(); const x = await c.startRendering(); let v = 0; for (const d of [x.getChannelData(0), x.getChannelData(1)]) for (const y of d) v = Math.max(v, Math.abs(y)); return 20 * Math.log10(v); });
  check('the bite peaks at -1.5 to -1.0 dBFS', db >= -1.5 && db <= -1, `${db.toFixed(2)} dBFS`);
  // 3
  await qa(a, 'trigger_gore_demo'); await look(a, Math.PI / 2, -0.3); await sleep(500); await shot(a, '3_gore'); await draw(a); await a.evaluate(() => void window.__qaRedline('set_infected', 0)); 
  // The real thing: one comes, bites, is shoved off by hammering F, and leaves a fever.
  await qa(a, 'trigger_bite', 0); await a.evaluate(() => void window.__qaRedline('set_infected', 0)); await dev(a, 'rl_visit_1'); await sleep(300); await look(a, 0, 0); await sleep(200); await dev(a, 'rl_ahead_3');
  check('a real one is on the wire', await until(() => a.evaluate(() => (window.__game.snap.zombies ?? []).length > 0), 3000)); const bitten = await until(async () => (await red(a)).squad[0].biter, 9000); check('it bites', bitten);
  if (bitten) { for (let i = 0; i < 12 && (await red(a)).squad[0].biter; i++) { await a.keyboard.press('KeyF', { delay: 30 }); await sleep(60); } check('F shoves it off or it lets go', await until(async () => !(await red(a)).squad[0].biter, 5000)); }
  await dev(a, 'clear_enemies'); await dev(a, 'heal'); await dev(b, 'heal');
  // Full auto: held down, more than eight rounds in a second; the ammunition is the server's.
  await dev(a, 'rl_visit_1'); await sleep(400); await look(a, 0, 0.1); await a.keyboard.press('Digit1', { delay: 40 }); await sleep(600); const m0 = (await me(a)).ammo[0]; await a.mouse.down(); await sleep(1000); await a.mouse.up(); await sleep(300); const spent = m0 - (await me(a)).ammo[0]; check('the rifle is full auto', spent >= 8 && spent <= 13, `${spent} of ${m0} rounds in a second`);
  await a.keyboard.press('KeyB', { delay: 40 }); await sleep(500); const m1 = (await me(a)).ammo[0]; await a.mouse.down(); await sleep(700); await a.mouse.up(); await sleep(300); check('B is bursts of three', m1 - (await me(a)).ammo[0] === 3, m1 - (await me(a)).ammo[0]); await a.keyboard.press('KeyB', { delay: 40 });
  // 5: a friend with the laser beside the gun.
  await dev(b, 'rl_visit_1'); await look(b, Math.PI, 0);
  await dev(a, 'rl_visit_1'); await sleep(400); await face(a, 'mg', 'mg_1'); await sleep(300); const sayMg = await a.locator('[data-qa=prompt]:visible').allTextContents(); await a.keyboard.press('KeyF', { delay: 60 }); const on = await until(async () => (await red(a)).mgs.some(m => m.operator), 2500); check('F mans the gun', on, sayMg.join());
  await sleep(300); await dev(a, 'rl_ahead_9'); await a.mouse.down(); await sleep(1900); await shot(a, '5_mg'); await draw(a); check('the barrel is hot', (await red(a)).mgs.some(m => m.heat > 0.4 || m.heat > 40), JSON.stringify((await red(a)).mgs)); await a.mouse.up(); await shot(b, '5b_mate'); await draw(b); await a.keyboard.press('KeyF', { delay: 60 }); check('F lets go of it', await until(async () => !(await red(a)).mgs.some(m => m.operator), 2500));
  // 4
  await dev(a, 'clear_enemies'); await dev(a, 'rl_visit_0'); await sleep(500); await face(a, 'console'); await a.keyboard.down('KeyW'); await until(async () => await face(a, 'console') < 1.7, 3000); await a.keyboard.up('KeyW'); const far = await face(a, 'console'); await sleep(300); await a.keyboard.press('KeyE', { delay: 60 }); const open = await until(() => a.evaluate(() => window.__game.stage.desk.open), 2500); check('E opens the desk', open, `${far.toFixed(1)} m`); await sleep(1200); await shot(a, '4_cctv'); await draw(a);
  const cam = () => a.evaluate(() => window.__game.stage.desk.cam), c0 = await cam(); await a.mouse.click(640, 360); await sleep(300); const c1 = await cam(); await a.mouse.click(640, 360, { button: 'right' }); await sleep(300); check('left and right click turn the cameras', c1 !== c0 && await cam() === c0, `${c0} ${c1}`);
  await a.keyboard.press('Escape', { delay: 60 }); await sleep(400); check('Esc only shuts the desk', await a.evaluate(() => !window.__game.stage.desk.open) && await a.locator('[data-qa=pause]:visible').count() === 0); await a.mouse.click(640, 360);
  // 6, with thirty-five of them
  await dev(a, 'rl_visit_1'); await dev(a, 'rl_immortal'); await sleep(300); await dev(a, 'rl_overrun_2'); await dev(a, 'rl_infect_59'); await dev(a, 'rl_rage'); await dev(a, 'rl_full_35'); await look(a, 0, 0); await sleep(1500);
  const n = await a.evaluate(async () => { for (;;) { const z = window.__game.snap.zombies; if (z) return z.length; await new Promise(requestAnimationFrame); } }); await shot(a, '7_horde'); const f = await pace(a); worst = Math.max(worst, f.calls); check('35 of them at 60 fps', n >= 30 && f.tris < 600e3 && (!gpu || (f.mid < 17.5 && f.p95 < 30)), `${n}, median ${f.mid.toFixed(1)} ms, 95% ${f.p95.toFixed(1)} ms, ${Math.round(f.tris / 1000)}k triangles`);
  await a.keyboard.press('KeyM', { delay: 60 }); await sleep(500); await shot(a, '6_map'); await draw(a); await a.keyboard.press('KeyM', { delay: 60 }); check('no shader compiled on the way', await a.evaluate(() => window.__game.renderer.info.programs.length) - programs <= 2, `${programs} to ${await a.evaluate(() => window.__game.renderer.info.programs.length)}`);
  // The end, and again.
  await dev(a, 'end'); check('the tape stops on a list', await until(() => a.locator('[data-qa=debrief-retry]:visible').count(), 12000)); await sleep(400); await shot(a, '8_end'); check('  only the host may retry', await b.locator('[data-qa=debrief-retry]:visible').count() === 0);
  await a.click('[data-qa=debrief-retry]'); check('  retry plays again', await until(() => a.evaluate(() => window.__game.mode === 'playing' && window.__game.snap.match.redline?.kills === 0), 15000));
} catch (e) { check('no exception', false, e.stack ?? e.message); }
check('draw calls under 120', worst < 120 && worst > 0, worst); check('zero console errors', q.errors.length === 0, q.errors.slice(0, 5).join(' | ').slice(0, 1500)); await q.close(); console.log(`MAPS Sector-9: ${bad} failed, worst ${worst} draw calls on ${q.gpu.renderer}`); process.exit(bad ? 1 : 0);
