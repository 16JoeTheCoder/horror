// The full-screen desk on Gallows Hill: E opens it, cameras by day and by night, floodlight, a smashed pole, Escape gives the body back,
// and the draw calls there. About a minute. Usage: [REQUIRE_GPU=1] node client/qa/cs15_desk.mjs   -> client/qa/out/cs15_desk.jpg
import { boot, create, me, out, sleep } from './lib.mjs';
const q = await boot({ seed: 7 }), a = await q.page('Paul', { w: 1280, h: 720 }), k = a.keyboard; let bad = 0; const pics = [];
const game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), check = (n, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  (${info})`); };
const until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms) { if (await f()) return true; await sleep(50); } return false; };
const shot = async () => pics.push((await a.screenshot({ type: 'jpeg', quality: 80 })).toString('base64')), key = async (c, ms = 350) => { await k.press(c, { delay: 60 }); await sleep(ms); };
const open = () => game(() => window.__game.desk.open);
try {
  await create(a); await a.click('[data-qa=mode-endless]'); await a.click('[data-qa=start]'); await until(() => game(() => window.__game.mode === 'playing' && window.__game.world.map_id === 'endless'), 15000); await until(() => game(() => !window.__game.cold.active), 40000);
  await dev('calm'); await dev('console'); await sleep(500); await shot(); await a.mouse.click(640, 360); await sleep(200); await key('KeyE', 900); check('E opens the desk', await open()); await shot();
  await key('KeyE'); await shot(); await key('KeyE'); await shot();
  await dev('skip'); await sleep(1500); check('it is night', await game(() => window.__game.snap.match.stage !== 'day')); await dev('clear_enemies'); if (!await open()) await key('KeyE', 700); await shot(); await key('KeyE'); await shot(); await key('KeyQ');
  await key('Space', 500); await sleep(300); await shot(); check('Space lights the floodlight', await game(() => window.__game.desk.hill.list.some(p => p.snap?.flood > 0)), JSON.stringify(await game(() => window.__game.desk.hill.list[2]?.snap)));
  const s = await game(async () => { const g = window.__game, d = []; let calls = 0, last = await new Promise(requestAnimationFrame); for (let i = 0; i < 90; i++) { const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; calls = Math.max(calls, g.frame?.calls ?? g.renderer?.info.render.calls ?? 0); } d.sort((x, y) => x - y); return { mid: d[45], p95: d[85], calls }; }); check('pace at the desk', s.mid < 17.5 && s.p95 < 30 && s.calls < 120, JSON.stringify(s));
  await dev('smash_pole'); await sleep(700); for (let i = 0; i < 6; i++) { if (await game(() => window.__game.desk.hill.list[window.__game.desk.cam - 1]?.snap?.sabotaged)) break; await key('KeyE'); } await shot();
  await key('Escape', 600); check('Escape leaves the desk', !await open()); check('and does not open the pause menu', await game(() => !document.querySelector('.pause:not([hidden])')));
  await dev('locker'); await sleep(400); await game(() => { const g = window.__game, c = g.camera.position, t = g.world.interacts.filter(t => t.kind === 'locker').sort((a, b) => Math.hypot(a.p[0] - c.x, a.p[2] - c.z) - Math.hypot(b.p[0] - c.x, b.p[2] - c.z))[0]; g.input.yaw = Math.atan2(t.p[0] - c.x, t.p[2] - c.z); g.input.pitch = 0; }); await sleep(300); await key('KeyF', 1200); check('a locker takes you in', (await me(a)).locker !== 0, (await me(a)).locker); await shot();
} catch (e) { check('no exception', false, e.stack ?? e.message); }
const p = await q.browser.newPage({ viewport: { width: 1500, height: 10 } }); await p.setContent(`<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(3,1fr);gap:4px">${pics.map(b => `<img style="width:100%" src="data:image/jpeg;base64,${b}">`).join('')}</body>`); await p.screenshot({ path: `${out}/cs15_desk.jpg`, type: 'jpeg', quality: 82, fullPage: true });
check('zero console errors', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close(); process.exit(bad ? 1 : 0);
