// CS19 in a live browser at 1920x1080. Two parts of about a minute each, also one by one:
//   tour  the twelve stops of Pinefall with 35 monsters: draw calls, triangles, pace, programs, texture memory, how much of the picture can be read
//   play  company in the lobby, slung hands, the drone, a trap that makes you scream, echoes, survivors, the Widowmaker
// Usage: [REQUIRE_GPU=1] node client/qa/cs19.mjs [tour|play]   -> client/qa/out/cs19_*.jpg
import { boot, create, look, me, out, sleep, start } from './lib.mjs';

const part = process.argv[2], gpu = process.env.REQUIRE_GPU === '1'; let bad = 0, good = 0;
const check = (n, ok, info = '') => { ok ? good++ : bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info !== '' ? `  (${info})` : ''}`); return ok; };
const until = async (f, ms = 8000) => { const t = performance.now(); for (;;) { const v = await f(); if (v) return v; if (performance.now() - t > ms) return null; await sleep(40); } };
const q = await boot({ seed: 7 });
try {
  const a = await q.page('Paul', { w: 1920, h: 1080 }), k = a.keyboard, game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind);
  const shot = n => a.screenshot({ path: `${out}/cs19_${n}.jpg`, type: 'jpeg', quality: 90 });
  const on = map => until(() => game(m => window.__game.mode === 'playing' && window.__game.world.map_id === m, map), 20000), calm = async () => { await dev('calm'); await dev('clear_enemies'); await dev('heal'); };
  const pace = n => game(async n => { const g = window.__game, d = []; let calls = 0, tris = 0, last = await new Promise(requestAnimationFrame); for (let i = 0; i < n; i++) { const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; calls = Math.max(calls, g.renderer.info.render.calls); tris = Math.max(tris, g.renderer.info.render.triangles); } d.sort((x, y) => x - y); return { calls, tris, mid: d[n >> 1], p95: d[Math.floor(n * 0.95)] }; }, n);
  const programs = () => game(() => window.__game.renderer.info.programs.length);
  /** Every event from now on, by kind. */
  await game(() => { window.__heard = []; const s = window.__game.stage; void s; for (const f of [window.__game.features.drone]) { const was = f.event; f.event = e => { window.__heard.push(e); was?.call(f, e); }; } });
  const heard = kind => game(k => window.__heard.filter(e => e.kind === k), kind);
  await create(a);

  if (part !== 'play') {
    await start([a]); await dev('map_pinefall'); check('Pinefall loads', await on('pinefall')); await sleep(1500); await dev('calm');
    const all = []; let first = 0;
    for (let i = 0; i < 12; i++) {
      await dev(`tour_${i}`); await dev('heal'); await sleep(700); await look(a, await game(() => window.__game.input.yaw), -0.03); await sleep(150); await shot(`tour_${String(i).padStart(2, '0')}`);
      // How much of the frame is more than black, and how much of it is burnt out.
      const light = await game(() => { const p = window.__game.still({ flash: 0, hurt: 0, cut: 0, fear: 0 }); let dark = 0, hot = 0, n = 0; for (let i = 0; i < p.length; i += 16) { const l = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]; n++; dark += l < 6; hot += l > 245; } return { dark: dark / n, hot: hot / n }; });
      await dev('horde'); await sleep(350); all.push({ i, ...light, ...await pace(80), n: await game(() => window.__game.interp.enemies.length) }); await dev('clear_enemies'); if (!i) first = await programs();
    }
    for (const s of all) console.log(`      stop ${s.i}: ${s.calls} calls, ${Math.round(s.tris / 1000)}k, ${s.mid.toFixed(1)} / ${s.p95.toFixed(1)} ms, black ${Math.round(s.dark * 100)}%, burnt ${(s.hot * 100).toFixed(1)}%`);
    const top = f => all.reduce((x, y) => f(y) > f(x) ? y : x), c = top(s => s.calls), t = top(s => s.tris), m = top(s => s.mid), p = top(s => s.p95), h = top(s => s.hot), mem = await game(() => window.__game.renderer.info.memory);
    check('at most 110 draw calls', c.calls <= 110, `${c.calls} at ${c.i}`); check('at most 520k triangles', t.tris <= 520e3, `${Math.round(t.tris / 1000)}k at ${t.i}, ${Math.max(...all.map(s => s.n))} monsters`);
    check('60 fps at 1080p with 35 of them', !gpu || (m.mid < 17.5 && p.p95 < 30), `median ${m.mid.toFixed(1)} at ${m.i}, 95% ${p.p95.toFixed(1)} at ${p.i}`); check('no shader compiled on the way', await programs() - first <= 1, `${first} to ${await programs()}`);
    const black = all.filter(s => s.dark > 0.6).map(s => s.i); check('the night can be read: at most 3 stops mostly black', black.length <= 3, black.join(' ') || 'none'); check('nothing burnt out', h.hot < 0.03, `${(h.hot * 100).toFixed(1)}% at ${h.i}`); console.log(`      ${mem.textures} textures, ${mem.geometries} geometries`);
  }
  if (part !== 'tour') {
    if (part !== 'play') { await dev('end'); await until(() => game(() => window.__game.mode === 'lobby')); }
    await sleep(600); await a.click('[data-qa=company-2]'); check('two companions sit down by the fire', await until(() => game(() => window.__game.snap.players.filter(p => p.bot).length === 2), 3000)); await shot('lobby');
    await start([a]); await sleep(800); check('the gun is slung when a story begins', await until(async () => (await me(a)).slung, 3000)); await dev('map_pinefall'); check('Pinefall loads', await on('pinefall')); await sleep(1500); await dev('calm'); await shot('hands');
    await k.press('Digit1', { delay: 60 }); check('1 draws it', await until(async () => !(await me(a)).slung, 1500)); await sleep(300); await shot('drawn'); await k.press('Digit1', { delay: 60 }); check('and 1 puts it away', await until(async () => (await me(a)).slung, 1500));
    // They come along.
    const apart = () => game(() => { const s = window.__game.snap.players, o = s.find(p => p.id === window.__game.me).p; return s.filter(p => p.bot).map(p => Math.hypot(p.p[0] - o[0], p.p[2] - o[2])); }); const from = (await me(a)).p; await k.down('KeyW'); await sleep(5000); await k.up('KeyW'); const to = (await me(a)).p, walked = Math.hypot(to[0] - from[0], to[2] - from[2]);
    check('companions keep up', await until(async () => (await apart()).every(d => d < 12), 6000), `walked ${walked.toFixed(1)} m, ${(await apart()).map(d => d.toFixed(1)).join(' and ')} m away`); await shot('company');
    // The drone.
    const drone = () => game(() => window.__game.features.drone.state), before = await programs(); await k.press('KeyM', { delay: 60 }); check('M opens the drone', await until(async () => (await drone()).open, 2000)); await sleep(700); await shot('drone'); const d0 = await drone(); check('  with somewhere to go and the squad on it', d0.marks >= 1 && d0.squad === 3, JSON.stringify(d0));
    await a.mouse.move(960, 540); for (let i = 0; i < 4; i++) { await a.mouse.wheel(0, -240); await sleep(60); } check('  the wheel zooms', await until(async () => (await drone()).zoom > d0.zoom + 0.5, 1500), (await drone()).zoom.toFixed(1)); await sleep(500); await shot('drone_zoom');
    const p = await pace(90); check('  60 fps in the air', !gpu || p.mid < 17.5, `${p.mid.toFixed(1)} / ${p.p95.toFixed(1)} ms, ${p.calls} calls, ${Math.round(p.tris / 1000)}k`); check('  nothing new compiled', await programs() - before <= 1, `${before} to ${await programs()}`);
    await dev('spawn_brute'); await sleep(1500); const with1 = await drone(); check('  a monster below is no marker', with1.marks <= d0.marks && with1.squad === d0.squad, JSON.stringify(with1)); check('  but the picture tears', await until(async () => (await drone()).torn > 0.05, 4000)); await shot('drone_torn'); await dev('clear_enemies'); await k.press('Escape', { delay: 60 }); check('  Escape closes it', await until(async () => !(await drone()).open, 1500));
    // A trap, and the scream that comes by itself.
    await dev('heal'); const trap = await game(() => window.__game.snap.traps ?? null); void trap; await dev('trap'); check('a trap makes you scream', await until(async () => (await heard('scream')).length, 4000)); await sleep(300); await shot('trap'); check('  and the client plays it', await until(() => game(() => window.__game.features.forestTape.state.played.some(s => s.startsWith('scream'))), 2000)); await sleep(2800);
    await dev('echo'); check('the forest plays it back', await until(async () => (await heard('echo')).length, 4000), JSON.stringify((await heard('echo'))[0] ?? null)); check('  and it is heard', await until(() => game(() => window.__game.features.forestTape.state.played.some(s => s.startsWith('echo'))), 2000));
    // The one between the trees.
    await dev('clear_enemies'); await dev('tour_1'); await sleep(500); await dev('spawn_widowmaker'); const w = await until(() => game(() => window.__game.interp.enemies.find(e => e.kind === 'widowmaker')?.p), 3000); check('the Widowmaker stands there', !!w); await sleep(1200); await shot('widowmaker'); const still = await game(() => window.__game.interp.enemies.find(e => e.kind === 'widowmaker')?.p); check('  and is a tree while it is quiet', !!w && !!still && Math.hypot(w[0] - still[0], w[2] - still[2]) < 0.1); await dev('clear_enemies');
  }
} catch (e) { check('no exception', false, e.stack ?? e.message); }
check('zero console errors', !q.errors.length, q.errors.slice(0, 5).join(' | ').slice(0, 1500)); await q.close();
console.log(`MAPS CS19 ${part ?? 'all'}: ${good} passed, ${bad} failed on ${q.gpu.renderer}`); process.exit(bad ? 1 : 0);
