// CS15 at a glance: every scare at three moments and every haunter standing in the woods, day light off, as sheets. About a minute.
// Usage: [REQUIRE_GPU=1] node client/qa/cs15.mjs   -> client/qa/out/cs15_*.jpg and one line of numbers
import { boot, create, look, out, sleep } from './lib.mjs';
const q = await boot({ seed: 7 }), a = await q.page('Paul', { w: 1280, h: 720 }), SIX = ['confessor', 'spindle', 'seamstress', 'frame_skip', 'hollow', 'warden']; let bad = 0;
const game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), check = (n, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  (${info})`); };
const until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms) { if (await game(f)) return true; await sleep(50); } return false; };
const sheet = async (name, list, cols) => { const p = await q.browser.newPage({ viewport: { width: 1500, height: 10 } }); await p.setContent(`<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px">${list.map(b => `<img style="width:100%" src="data:image/jpeg;base64,${b}">`).join('')}</body>`); await p.screenshot({ path: `${out}/cs15_${name}.jpg`, type: 'jpeg', quality: 82, fullPage: true }); await p.close(); };
const shot = async clip => (await a.screenshot({ type: 'jpeg', quality: 80, clip })).toString('base64');
try {
  await create(a); await a.click('[data-qa=start]'); await until(() => window.__game.mode === 'playing', 15000); await until(() => !window.__game.cold.active, 40000); await dev('calm'); await dev('clear_enemies'); await sleep(400);
  const faces = []; let worst = 0;
  for (const id of SIX) for (const ms of [120, 280, 520]) { await game(([id, ms]) => window.__qaTriggerScare(id, ms), [id, ms]); await sleep(160); faces.push(await shot()); }
  await game(() => window.__game.scares.clear()); await sheet('scares', faces, 3);
  // Played for real, one after another: the longest frame is the hitch a player feels.
  for (const id of SIX) { const w = await game(async id => { let last = await new Promise(requestAnimationFrame), m = 0; window.__qaTriggerScare(id); for (let i = 0; i < 55; i++) { const t = await new Promise(requestAnimationFrame); m = Math.max(m, t - last); last = t; } return m; }, id); worst = Math.max(worst, w); }
  check('no scare holds a frame', worst < 50, `${worst.toFixed(0)} ms`);
  const bodies = [];
  for (const id of SIX) { await dev('clear_enemies'); await dev('heal'); await sleep(150); await dev(`spawn_${id}`); await until(() => window.__game.snap.enemies?.length > 0, 2000); for (let i = 0; i < 90; i++) { const d = await game(() => { const g = window.__game, e = g.snap.enemies?.[0]; if (!e) return 99; const c = g.camera.position, d = Math.hypot(e.p[0] - c.x, e.p[2] - c.z); g.input.yaw = Math.atan2(e.p[0] - c.x, e.p[2] - c.z); g.input.pitch = Math.atan2(e.p[1] + 1.3 - c.y, d); return d; }); if (d < 4.2) break; await sleep(60); } bodies.push(await shot({ x: 400, y: 210, width: 480, height: 300 })); }
  await sheet('bodies', bodies, 3);
} catch (e) { check('no exception', false, e.stack ?? e.message); }
check('zero console errors', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close(); process.exit(bad ? 1 : 0);
