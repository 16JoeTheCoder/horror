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
  bot.send({ type: 'LobbySetMode', mode: 'story2' }); await sleep(300); check('guests cannot change the mode', bot.snap.mode === 'survival');
  await a.setViewportSize({ width: 1280, height: 720 }); await sleep(1500); await frame(a, 'lobby'); await a.setViewportSize({ width: 640, height: 360 });
  await a.evaluate(() => window.__game.voice.enableMic()); check('live microphone is reported', await until(() => bot.snap.players.some(p => p.id !== bot.id && p.mic)));
  // --- match ---
  await a.click('[data-qa=start]'); check('match starts', await until(() => a.evaluate(() => window.__game.mode === 'playing'), 15000));
  await look(a, 0); await sleep(300); const s0 = await me(a);
  await k.down('KeyW'); const moved = await until(async () => { const m = await me(a), d = Math.hypot(m.p[0] - s0.p[0], m.p[2] - s0.p[2]); return d > 1.5 && d; }); await k.up('KeyW'); check('W moves the player on the server', moved, `${r2(moved ?? 0)} m`);
  await k.down('KeyC'); check('C crouches', await until(async () => (await me(a)).height === 1.15)); await k.up('KeyC'); check('  and stands up again', await until(async () => (await me(a)).height === 1.8));
  await until(async () => (await me(a)).grounded); await k.press('KeyE', { delay: 60 }); check('E rolls right', await until(async () => (await me(a)).roll_dir === 1)); await until(async () => { const m = await me(a); return m.roll_t === 0 && m.height === 1.8; });
  await a.mouse.move(320, 180); await a.mouse.down({ button: 'right' }); const ads = await until(() => a.evaluate(() => { const g = window.__game, m = g.snap.players.find(p => p.id === g.me); return m.aiming && g.camera.fov < 53 && g.camera.fov; })); check('RMB aims: server state and 52 degree FOV', ads, r2(ads ?? 0));
  const mag = (await me(a)).ammo[0]; await a.mouse.down(); const fired = await until(async () => { const m = await me(a); return (m.ammo[0] < mag || m.jammed) && m; }); await a.mouse.up(); await a.mouse.up({ button: 'right' });
  check('LMB fires and spends ammo', fired && fired.ammo[0] < mag, `${mag} to ${fired?.ammo[0]}`); check('teammate receives the shot', await until(() => bot.events.some(e => e.kind === 'shot_fx' && e.by !== bot.id)));
  await k.down('KeyR'); check('R reloads (or clears a jam first)', await until(async () => { const m = await me(a); return !m.jammed && (m.reload_t > 0 || m.ammo[0] === 24); })); await k.up('KeyR');
  await k.press('Digit3', { delay: 60 }); check('3 draws the pipe', await until(async () => (await me(a)).weapon === 3)); await k.press('Digit1', { delay: 60 }); await until(async () => (await me(a)).weapon === 1);
  await k.down('KeyV'); check('V mag-check reaches the server', await until(async () => (await me(a)).mag_check)); await k.up('KeyV');
  await k.press('KeyJ', { delay: 60 }); check('dev ragdoll spawns', await until(() => a.evaluate(() => window.__game.active.size > 0)));
  const doll = await a.evaluate(async () => { let v = 0, n = 0; for (let i = 0; i < 12; i++) { for (const { d } of window.__game.active.values()) for (const l of d.limbs) { const s = l.body.linvel(); v = Math.max(v, Math.hypot(s.x, s.y, s.z)); n++; } await new Promise(r => setTimeout(r, 60)); } return { v, n }; });
  check('ragdoll limbs stay finite and at or below 14 m/s', doll.n > 0 && doll.v <= 14.1, `${r2(doll.v)} m/s over ${doll.n} samples`);
  check('  and the player gets back up', await until(() => a.evaluate(() => window.__game.active.size === 0), 12000));
  const st = await a.evaluate(() => ({ ...window.__game.fps.pred.stats })); check('prediction agrees with the server', st.snaps === 0 && st.worst < 0.5, `${st.corrections} corrections in ${st.snapshots} snapshots, worst ${r2(st.worst)} m`);
  // --- picture and health ---
  await a.evaluate(() => { document.querySelector('.help').hidden = true; const g = window.__game, m = g.fps.feet; g.input.yaw = Math.atan2(-m.x, -m.z); g.input.pitch = -0.04; });
  await a.setViewportSize({ width: 1280, height: 720 }); await sleep(1800); await frame(a, 'play');
  const f = await pacing(a), pace = `${Math.round(f.fps)} fps median, p95 ${r2(f.p95)} ms, ${f.full ? 'full' : 'reduced'} resolution`;
  // Software rendering says nothing about players, so there it is only reported.
  if (q.gpu.hardware) check('60 fps at 1280x720 and full resolution', f.fps >= 55 && f.p95 <= 25 && f.full, pace); else console.log(`      pacing not asserted in software: ${pace}`);
  const bad = await nans(a); check('no NaN in any transform', bad.length === 0, bad.slice(0, 4).join(', ')); check('no NaN on the wire', bot.bad === 0);
} catch (e) { failed++; console.log(`FAIL  scenario threw: ${e.stack}`); }
check('zero console errors and page errors', q.errors.length === 0, q.errors.slice(0, 5).join(' | '));
bot?.close(); await q.close(); console.log(`RUNTIME ${passed} passed, ${failed} failed on ${q.gpu.renderer}`); process.exit(failed ? 1 : 0);
