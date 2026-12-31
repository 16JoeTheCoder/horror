// CS19: what happens before a scare. Every kind of run-up for real, with pictures, then what must break one off. About a minute.
// Usage: [REQUIRE_GPU=1] [SERVER_BIN=] [STATIC_DIR=] node client/qa/cs19_ambush.mjs   -> client/qa/out/cs19_ambush.jpg
import { boot, create, look, out, sleep } from './lib.mjs';
const q = await boot({ seed: 7 }), a = await q.page('Paul', { w: 1280, h: 720 }); let bad = 0; const faces = [], names = [];
const game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), check = (n, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  (${info})`); };
const until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms) { if (await game(f)) return performance.now() - t; await sleep(25); } return -1; };
const shot = async n => { await game(() => { window.__still = true; }); faces.push((await a.screenshot({ type: 'jpeg', quality: 82 })).toString('base64')); names.push(n); await game(() => { window.__still = false; }); };
const state = () => game(() => window.__qaAmbush.state());
try {
  await create(a); await a.click('[data-qa=start]'); await until(() => window.__game.mode === 'playing', 15000); await until(() => !window.__game.cold.active, 40000);
  await dev('calm'); await dev('tour_1'); await dev('clear_enemies'); await sleep(900); await look(a, 0.6, -0.03); await sleep(700); await dev('heal'); await shot('calm'); const density = () => game(() => window.__game.scene.fog.density);
  const programs = () => game(() => window.__game.renderer.info.programs.length), made = await programs();
  // The longest frame of all of it is what a player would feel.
  await game(() => { const w = window; w.__worst = 0; let last = performance.now(), was = false; const f = t => { if (!w.__still && !was) w.__worst = Math.max(w.__worst, t - last); was = w.__still; last = t; w.__watch = requestAnimationFrame(f); }; requestAnimationFrame(t => { last = t; f(t); }); });
  for (const [kind, id] of [['rush', 'hollow'], ['rush', 'confessor'], ['relight', 'warden'], ['feint', 'seamstress'], ['hush', 'frame_skip']]) {
    await dev('heal'); const before = (await state()).plays, thin = await density(); await game(([k, i]) => window.__qaAmbush.play(k, i, 7), [kind, id]);
    if (kind === 'rush') { const s = await until(() => window.__qaAmbush.state().step === 2, 6000); await sleep(250); await shot(`${id} steps out`); const n = await until(() => window.__qaAmbush.state().step === 3, 6000); await sleep(170); await shot(`${id} runs`); check(`${id}: it steps out of the haze and runs`, s > 0 && n > 0, `${Math.round(s)} + ${Math.round(n)} ms`); }
    if (kind === 'relight') { const s = await until(() => window.__qaAmbush.state().step === 2, 7000); await sleep(90); await shot(`${id} stands there`); check('it stands there when the torch comes back', s > 0, `${Math.round(s)} ms`); }
    if (kind === 'feint') { await until(() => window.__qaAmbush.state().step === 1, 6000); await sleep(500); await shot('dark'); const s = await until(() => window.__qaAmbush.state().step === 2, 4000); check('nothing happens, and the haze moves on', s >= 0 && (await state()).plays === before, 'feint'); }
    if (kind === 'hush') { let d = 0; for (let i = 0; i < 40 && await game(() => !!window.__qaAmbush.state().kind); i++) { d = Math.max(d, await density()); await sleep(40); } check('the haze draws in before it', d > thin * 1.15, `${thin.toFixed(3)} to ${d.toFixed(3)}`); }
    const t = await until(() => window.__game.scares.active !== null, 9000); await sleep(120); await shot(`${id} strikes`); check(`${kind}: it strikes`, t >= 0 && (await state()).plays === before + 1, `${Math.round(t)} ms later`); await until(() => window.__game.scares.active === null, 4000);
    const s = await state(); check(`${kind}: nothing stays behind`, !s.body && s.kind === null); await sleep(1700); await until(() => window.__game.scares.active === null, 3000);
  }
  const worst = await game(() => window.__worst); check('no run-up holds a frame', worst < 70, `${worst.toFixed(0)} ms`);
  check('no run-up compiles anything', await programs() === made, `${made} to ${await programs()}`);
  // A wound is real. Everything else has to wait.
  await dev('heal'); await game(() => window.__qaAmbush.play('hush', 'hollow', 7)); await sleep(500); const n = (await state()).plays; await game(async () => { for (let i = 0; i < 12; i++) { window.__game.fps.me.hp = 20; await new Promise(requestAnimationFrame); } }); const broke = await until(() => window.__qaAmbush.state().kind === null, 1500); check('a wound breaks it off', broke >= 0 && (await state()).plays === n && (await state()).hold === 0, `${Math.round(broke)} ms`);
  await sleep(600); await dev('heal'); await game(() => window.__qaAmbush.company()); let there = -1; for (let i = 0; i < 8 && there < 0; i++) { await look(a, 0.6 + i * 0.8, -0.03); there = await until(() => window.__qaAmbush.state().body, 4300); }
  if (there >= 0) { const p = (await state()).at, me = await game(() => window.__game.camera.position.toArray()); await look(a, Math.atan2(p[0] - me[0], p[2] - me[2]), 0); await sleep(350); await shot('company'); } const left = await until(() => window.__qaAmbush.state().leaving > 0 || !window.__qaAmbush.state().body, 6000); check('something stands in the haze, and goes when it is looked at', there >= 0 && left >= 0, `after ${Math.round(left)} ms`);
} catch (e) { check('no exception', false, e.stack ?? e.message); }
check('zero console errors', q.errors.length === 0, q.errors.slice(0, 4).join(' | '));
{ const p = await q.browser.newPage({ viewport: { width: 1800, height: 10 } }); await p.setContent(`<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(3,1fr);gap:4px;font:16px sans-serif;color:#fff">${faces.map((b, i) => `<div>${names[i]}<img style="width:100%" src="data:image/jpeg;base64,${b}"></div>`).join('')}`); await sleep(400); await p.screenshot({ path: `${out}/cs19_ambush.jpg`, type: 'jpeg', quality: 84, fullPage: true }); }
await q.close(); process.exit(bad ? 1 : 0);
