// Gate 4. The release binary serves client/dist to a real browser; every check goes through real key
// presses and is asserted on authoritative server state. Checks poll for a state
// instead of assuming how long it takes, so they hold at 5 fps in software and at 60 on a GPU.
import { boot, create, look, me, root, sleep } from '../../client/qa/lib.mjs';
import { Bot } from './bot.mjs';

const tag = process.argv[2] ?? 'dev', q = await boot(), shot = n => `${root}/qa/${tag}_${n}.png`; let passed = 0, failed = 0;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`); return ok; };
/** Polls an async predicate; returns its first truthy value, or null after ms. */
const until = async (f, ms = 8000) => { const t = performance.now(); for (;;) { const v = await f(); if (v) return v; if (performance.now() - t > ms) return null; await sleep(60); } };
const r2 = v => Math.round(v * 100) / 100;

/** Luminance statistics of what the player sees; catches blank, black and blown-out frames. */
async function frame(p, name) {
  const png = await p.screenshot({ path: shot(name) });
  const s = await p.evaluate(async b64 => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = new OffscreenCanvas(160, 90), x = c.getContext('2d'); x.drawImage(img, 0, 0, 160, 90);
    const d = x.getImageData(0, 0, 160, 90).data, l = []; for (let i = 0; i < d.length; i += 4) l.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    const mean = l.reduce((a, b) => a + b) / l.length; return { mean, std: Math.sqrt(l.reduce((a, b) => a + (b - mean) ** 2, 0) / l.length), black: l.filter(v => v < 4).length / l.length };
  }, png.toString('base64'));
  check(`${name}: frame is not blank, black or blown out`, s.std > 6 && s.mean > 6 && s.mean < 200 && s.black < 0.6, `mean ${r2(s.mean)}, std ${r2(s.std)}, ${Math.round(s.black * 100)}% black`);
}
/** Every transform in both scenes must be finite. */
const nans = p => p.evaluate(() => {
  const g = window.__game, bad = [];
  for (const s of [g.scene, g.fps.vm.scene]) s.traverse(o => { const { position: a, quaternion: b, scale: c } = o; if (![a.x, a.y, a.z, b.x, b.y, b.z, b.w, c.x, c.y, c.z].every(Number.isFinite)) bad.push(o.name || o.type); });
  for (const e of g.snap?.players ?? []) if (![...e.p, ...e.v, e.yaw, e.pitch].every(Number.isFinite)) bad.push(`player ${e.id}`);
  return bad;
});

/** Frame pacing over three seconds. The game lowers its resolution to hold 60, so that must not have happened either. */
const pacing = p => p.evaluate(async () => {
  const d = [], r = window.__game.renderer, max = Math.min(devicePixelRatio, 1.75); let last = await new Promise(requestAnimationFrame); const t0 = last;
  while (last - t0 < 3000) { const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; }
  d.sort((a, b) => a - b); return { fps: 1000 / d[d.length >> 1], p95: d[Math.floor(d.length * 0.95)], full: r.getPixelRatio() >= max * 0.99, calls: r.info.render.calls };
});

console.log(`      WebGL: ${q.gpu.renderer} (${q.gpu.hardware ? 'hardware' : 'SOFTWARE'})${q.gpu.flags.length ? ` via ${q.gpu.flags[0]}` : ''}`);
if (process.env.REQUIRE_GPU === '1') check('WebGL runs on a hardware GPU', q.gpu.hardware, q.gpu.renderer);
let bot;
try {
  const a = await q.page('Paul', { w: 1280, h: 720, mic: true }), k = a.keyboard; await frame(a, 'menu');
  await a.setViewportSize({ width: 640, height: 360 });
  // --- lobby ---
  const code = await create(a); check('room code', /^[A-Z]{5}$/.test(code), code);
  bot = new Bot(`${q.url.replace('http', 'ws')}/ws`, 'Kyle'); await bot.join(code); bot.send({ type: 'LobbySelectChar', char_id: 3 }); bot.send({ type: 'LobbyToggleReady' });
  check('teammate joins, picks a character and readies up', await until(() => a.evaluate(() => window.__game.snap.players.some(p => p.id !== window.__game.me && p.char_id === 3 && p.ready))));
  await a.evaluate(() => window.__game.net.send({ type: 'LobbySetMode', mode: 'survival' }));
  check('host picks the mode, everyone sees it', await until(() => bot.snap?.mode === 'survival'));
  bot.send({ type: 'LobbySetMode', mode: 'story2' }); await sleep(300); check('anybody can change the mode', bot.snap.mode === 'story2'); bot.send({ type: 'LobbySetMode', mode: 'survival' }); await until(() => bot.snap.mode === 'survival');
  await a.setViewportSize({ width: 1280, height: 720 }); await sleep(1500); await frame(a, 'lobby'); await a.setViewportSize({ width: 640, height: 360 });
  await a.evaluate(() => window.__game.voice.enableMic()); check('live microphone is reported', await until(() => bot.snap.players.some(p => p.id !== bot.id && p.mic)));
  // --- match ---
  await a.click('[data-qa=start]'); check('match starts', await until(() => a.evaluate(() => window.__game.mode === 'playing'), 15000));
  await a.evaluate(() => window.__game.net.send({ type: 'DevAction', kind: 'calm' })); await look(a, 0); await sleep(300); const s0 = await me(a);
  await k.down('KeyW'); const moved = await until(async () => { const m = await me(a), d = Math.hypot(m.p[0] - s0.p[0], m.p[2] - s0.p[2]); return d > 1.5 && d; }); await k.up('KeyW'); check('W moves the player on the server', moved, `${r2(moved ?? 0)} m`);
  await k.down('KeyC'); check('C crouches', await until(async () => (await me(a)).height === 1.15)); await k.up('KeyC'); check('  and stands up again', await until(async () => (await me(a)).height === 1.8));
  await until(async () => (await me(a)).grounded); await k.press('KeyE', { delay: 60 }); check('E rolls right', await until(async () => (await me(a)).roll_dir === 1)); await until(async () => { const m = await me(a); return m.roll_t === 0 && m.height === 1.8; });
  await a.mouse.move(320, 180); await a.mouse.down({ button: 'right' }); const ads = await until(() => a.evaluate(() => { const g = window.__game, m = g.snap.players.find(p => p.id === g.me); return m.aiming && g.camera.fov < 59 && g.camera.fov; })); check('RMB aims: server state and 58 degree FOV', ads, r2(ads ?? 0));
  const mag = (await me(a)).ammo[0]; await a.mouse.down(); const fired = await until(async () => { const m = await me(a); return (m.ammo[0] < mag || m.jammed) && m; }); await a.mouse.up(); await a.mouse.up({ button: 'right' });
  check('LMB fires and spends ammo', fired && fired.ammo[0] < mag, `${mag} to ${fired?.ammo[0]}`); check('teammate receives the shot', await until(() => bot.events.some(e => e.kind === 'shot_fx' && e.by !== bot.id)));
  await k.press('KeyR', { delay: 60 }); check('R reloads, and the rifle never jams', await until(async () => { const m = await me(a); return !m.jammed && (m.reload_t > 0 || m.ammo[0] === 24); }));
  await k.press('Digit2', { delay: 60 }); await until(async () => (await me(a)).weapon === 2); await a.evaluate(() => window.__game.net.send({ type: 'DevAction', kind: 'jam' }));
  check('the pistol jams', await until(async () => (await me(a)).jammed)); await k.down('KeyR'); await sleep(1200); check('  holding R does not clear it', (await me(a)).jammed); await k.up('KeyR');
  const j0 = Date.now(); let taps = 0; while ((await me(a)).jammed && taps < 40) { await k.press('KeyR', { delay: 40 }); await sleep(60); taps++; } check('  hammering R does', taps >= 9 && taps <= 24, `${taps} presses, ${r2((Date.now() - j0) / 1000)} s`);
  await k.press('Digit3', { delay: 60 }); check('3 draws the pipe', await until(async () => (await me(a)).weapon === 3)); await k.press('Digit1', { delay: 60 }); await until(async () => (await me(a)).weapon === 1);
  await k.down('KeyV'); check('V mag-check reaches the server', await until(async () => (await me(a)).mag_check)); await k.up('KeyV');
  await k.press('KeyJ', { delay: 60 }); check('dev ragdoll spawns', await until(() => a.evaluate(() => window.__game.active.size > 0)));
  const doll = await a.evaluate(async () => { let v = 0, n = 0; for (let i = 0; i < 12; i++) { for (const { d } of window.__game.active.values()) for (const l of d.limbs) { const s = l.body.linvel(); v = Math.max(v, Math.hypot(s.x, s.y, s.z)); n++; } await new Promise(r => setTimeout(r, 60)); } return { v, n }; });
  check('ragdoll limbs stay finite and at or below 14 m/s', doll.n > 0 && doll.v <= 14.1, `${r2(doll.v)} m/s over ${doll.n} samples`);
  check('  and the player gets back up', await until(() => a.evaluate(() => window.__game.active.size === 0), 12000));
  const st = await a.evaluate(() => ({ ...window.__game.fps.pred.stats })); check('prediction agrees with the server', st.snaps === 0 && st.worst < 0.5, `${st.corrections} corrections in ${st.snapshots} snapshots, worst ${r2(st.worst)} m`);
  // --- picture and pacing: right after ordinary play. The read-backs and screenshots below stall the page by themselves,
  // which would make the game lower its resolution and blame the GPU for it. ---
  await a.evaluate(() => { document.querySelector('.help').hidden = true; const g = window.__game, m = g.fps.feet; g.input.yaw = Math.atan2(-m.x, -m.z); g.input.pitch = -0.04; });
  await a.setViewportSize({ width: 1280, height: 720 }); await sleep(1800); await frame(a, 'play');
  const f = await pacing(a), pace = `${Math.round(f.fps)} fps median, p95 ${r2(f.p95)} ms, ${f.full ? 'full' : 'reduced'} resolution`;
  // Software rendering says nothing about players, so there it is only reported.
  if (q.gpu.hardware) check('60 fps at 1280x720 and full resolution', f.fps >= 55 && f.p95 <= 25 && f.full, pace); else console.log(`      pacing not asserted in software: ${pace}`);
  await a.setViewportSize({ width: 640, height: 360 });
  // --- CS02: bodycam, fear, free aim, ragdolls ---
  const calm = await me(a); check('unhurt: clean lens, no fear next to a friend', calm.lens === 0 && calm.fear < 0.05, `lens ${calm.lens}, fear ${calm.fear}`);
  // The mouse turns the weapon first and the camera follows. Read in the page, frame by frame: over the wire it would be too late.
  const aim = await a.evaluate(async () => { const g = window.__game, rest = 3 * Math.PI / 180, cam = () => { const v = g.camera.getWorldDirection(new g.THREE.Vector3()); return Math.atan2(v.x, v.z); }, turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const next = () => new Promise(requestAnimationFrame); for (let i = 0; i < 40; i++) await next(); const c0 = cam(), y0 = g.input.yaw; g.input.yaw += rest; await next(); await next(); const first = turn(cam(), c0), lag = Math.abs(g.fps.lag.yaw); return { first: first * 57.3, lag: lag * 57.3, sent: turn(g.input.yaw, y0) * 57.3 }; });
  check('a 3 degree mouse move turns the weapon before the camera', aim.sent > 2.9 && aim.lag > 1.5 && aim.first < 1.5, `muzzle ${r2(aim.sent)}, camera ${r2(aim.first)}, lead ${r2(aim.lag)} degrees`);
  const sway = f => a.evaluate(async f => { const g = window.__game; g.qaFear = f; let m = 0; for (let i = 0; i < 90; i++) { await new Promise(requestAnimationFrame); if (i > 30) m = Math.max(m, g.fps.sway); } g.qaFear = null; return m; }, f);
  const sw0 = await sway(0), sw1 = await sway(1); check('fear at least doubles the weapon sway', sw0 > 0 && sw1 >= 2 * sw0, `${(sw0 * 57.3).toFixed(3)} to ${(sw1 * 57.3).toFixed(3)} degrees`);
  await k.press('KeyK', { delay: 60 }); await sleep(300); const full = (await me(a)).ammo[0]; bot.events.length = 0; await k.press('KeyV', { delay: 60 }); await until(async () => (await me(a)).mag_check);
  await a.mouse.down(); await sleep(600); const held = await me(a), shots = bot.events.filter(e => e.kind === 'shot_fx' && e.by !== bot.id).length; await a.mouse.up();
  check('holding fire during a mag-check spends no ammo', held.mag_check && held.ammo[0] === full && shots === 0, `${full} to ${held.ammo[0]}, ${shots} shots`); await until(async () => !(await me(a)).mag_check);
  await k.press('KeyU', { delay: 60 }); const hurt = await until(async () => { const m = await me(a); return m.lens > 0 && m.fear > 0.2 && m; }); check('a 25 damage hit cracks the lens and scares', hurt, `lens ${hurt?.lens}, fear ${hurt?.fear}`);
  await a.setViewportSize({ width: 1280, height: 720 }); await sleep(700);
  // The same frozen frame drawn with other inputs, so the fire and the grain cannot move between the two pictures.
  const diff = (x, y) => a.evaluate(([x, y]) => { const g = window.__game, p = g.still(x), q = g.still(y); let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 24) n++; return n / (p.length / 4) * 100; }, [x, y]);
  const base = { lens: 0, hurt: 0, fear: 0 }, same = await diff(base, base), crack = await diff(base, { ...base, lens: hurt?.lens ?? 0 }); check('the cracked lens changes at least 3% of the picture', same < 0.01 && crack >= 3, `${r2(crack)}%, control ${r2(same)}%`);
  await frame(a, 'lens'); const on = await a.evaluate(() => window.__game.pass.enabled); await k.press('KeyP', { delay: 60 }); const off = await until(() => a.evaluate(() => !window.__game.pass.enabled)); await sleep(200); await frame(a, 'direct'); await k.press('KeyP', { delay: 60 }); check('P switches the bodycam off and on', on && off && await until(() => a.evaluate(() => window.__game.pass.enabled)));
  await a.setViewportSize({ width: 640, height: 360 }); const scared = (await me(a)).fear; check('fear falls again', await until(async () => (await me(a)).fear < 0.1, 14000), `from ${scared}`);
  await a.evaluate(() => window.__game.net.send({ type: 'DevAction', kind: 'heal' }));
  // Twenty bodies at once is four squads' worth. Six are simulated, the rest lie still where they are.
  await a.setViewportSize({ width: 640, height: 360 });
  const pile = await a.evaluate(async () => { const g = window.__game, V = g.THREE.Vector3, src = [...g.avatars.values()].find(v => v.root.visible), rock = g.phys.shape.rocks.filter(r => r.kind === 'ball').sort((a, b) => b.half[0] - a.half[0])[0], home = src.holder.position.clone(), n0 = g.dolls.count?.() ?? 0, ds = [];
    // Thrown from 3 m in a ring, all straight at the biggest rock.
    for (let i = 0; i < 20; i++) { const t = i / 20 * Math.PI * 2; src.holder.position.set(rock.p[0] + Math.cos(t) * (rock.half[0] + 3), rock.p[1] + 0.6 + (i % 3) * 0.8, rock.p[2] + Math.sin(t) * (rock.half[2] + 3)); src.holder.updateMatrixWorld(true); ds.push(g.dolls.spawn(src.root, new V(-Math.cos(t) * 10, 0, -Math.sin(t) * 10), [-Math.cos(t) * 8, 3, -Math.sin(t) * 8], new Set())); }
    src.holder.position.copy(home); let v = 0, reach = 0, bad = 0, n = 0, live = 0; const t0 = performance.now();
    while (performance.now() - t0 < 5900) { live = Math.max(live, g.dolls.live); for (const d of ds) { if (d.frozen) continue; const h = d.limbs[0]?.body.translation(); for (const l of d.limbs) { const p = l.body.translation(), s = l.body.linvel(), sp = Math.hypot(s.x, s.y, s.z); if (!Number.isFinite(p.x + p.y + p.z + sp)) bad++; v = Math.max(v, sp); reach = Math.max(reach, Math.hypot(p.x - h.x, p.y - h.y, p.z - h.z)); n++; } } await new Promise(r => setTimeout(r, 50)); }
    await new Promise(r => setTimeout(r, 500)); const late = g.dolls.live; for (const d of ds) g.dolls.remove(d); return { v, reach, bad, n, late, live }; });
  check('20 ragdolls thrown at a rock hold together', pile.n > 500 && pile.bad === 0 && pile.v <= 14.1 && pile.reach < 1.5, `${r2(pile.v)} m/s, reach ${r2(pile.reach)} m, ${pile.bad} non-finite in ${pile.n} samples`); check('  at most six of them simulated', pile.live > 0 && pile.live <= 6, `${pile.live}`); check('  and all are frozen after 6 s', pile.late === 0, `${pile.late} still moving`);
  // --- the match ends, everyone is back at the fire, and the same room plays again ---
  await k.press('KeyL', { delay: 60 }); check('ending the match returns everyone to the lobby', await until(async () => bot.snap.phase === 'lobby' && bot.msgs.some(m => m.type === 'MatchEnd') && await a.evaluate(() => window.__game.mode === 'lobby'))); await a.setViewportSize({ width: 1280, height: 720 }); await sleep(1200); await frame(a, 'lobby_again'); await a.setViewportSize({ width: 640, height: 360 });
  await a.click('[data-qa=start]'); check('a second match starts in the same room', await until(async () => bot.snap.phase === 'playing' && await a.evaluate(() => window.__game.mode === 'playing'), 15000));
  await look(a, 0); await sleep(400); const s2 = await me(a); await k.down('KeyW'); check('  and the player can move in it', await until(async () => { const m = await me(a); return Math.hypot(m.p[0] - s2.p[0], m.p[2] - s2.p[2]) > 1; })); await k.up('KeyW');
  const bad = await nans(a); check('no NaN in any transform', bad.length === 0, bad.slice(0, 4).join(', ')); check('no NaN on the wire', bot.bad === 0);
} catch (e) { failed++; console.log(`FAIL  scenario threw: ${e.stack}`); }
check('zero console errors and page errors', q.errors.length === 0, q.errors.slice(0, 5).join(' | '));
bot?.close(); await q.close();
// --- the way the public server runs: a film comes first. And the set beside the fire hums, it is not a white pane. ---
process.env.OPENING = '1'; const p = await boot({ seed: 7 });
try {
  const b = await p.page('Film', { w: 1280, h: 720 }); await create(b); await sleep(600);
  const tv = await b.evaluate(async () => { let blank = 0; for (let i = 0; i < 20; i++) { if (!window.__game.crt.screen.material.map) blank++; await new Promise(r => setTimeout(r, 50)); } return blank; });
  check('the lobby screen has a picture and is not a white pane', tv === 0, `${tv} of 20 frames blank`);
  await b.click('[data-qa=start]'); await b.waitForFunction(() => window.__game.mode === 'playing');
  check('the opening film runs when the match begins', await until(() => b.evaluate(() => window.__game.cold.active && document.querySelector('.film') !== null), 3000));
  check('  without console errors', p.errors.length === 0, p.errors.slice(0, 5).join(' | '));
} catch (e) { failed++; console.log(`FAIL  the film scenario threw: ${e.stack}`); }
await p.close(); console.log(`RUNTIME ${passed} passed, ${failed} failed on ${q.gpu.renderer}`); process.exit(failed ? 1 : 0);
