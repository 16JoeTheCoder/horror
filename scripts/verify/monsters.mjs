// Gate 4b, from CS03 on. Five players and the full horde in a real browser: draw calls and pacing in the worst
// view, the ragdoll cap, Wrong Camera, Dead Air, the Echo Mimic and The Extra. Over a minute, because The Extra
// replays a path that is a minute old. Usage: monsters.mjs [tag]
import { boot, create, me, root, sleep } from '../../client/qa/lib.mjs';
import { Bot } from './bot.mjs';

const tag = process.argv[2] ?? 'dev', q = await boot({ seed: 7 }), shot = n => `${root}/qa/${tag}_${n}.png`; let passed = 0, failed = 0;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`); return ok; };
const until = async (f, ms = 8000) => { const t = performance.now(); for (;;) { const v = await f(); if (v) return v; if (performance.now() - t > ms) return null; await sleep(60); } };
const r1 = v => Math.round(v * 10) / 10, KINDS = ['shrieker', 'lurker', 'mimic', 'crawler', 'brute'];
console.log(`      WebGL: ${q.gpu.renderer} (${q.gpu.hardware ? 'hardware' : 'SOFTWARE'})`);
if (process.env.REQUIRE_GPU === '1') check('WebGL runs on a hardware GPU', q.gpu.hardware);

const bots = []; let nurse;
try {
  const a = await q.page('Paul', { w: 1280, h: 720, mic: true }), sent = []; a.on('request', r => { if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`); });
  const dev = kind => a.evaluate(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), game = (f, x) => a.evaluate(f, x);
  const code = await create(a);
  for (let i = 0; i < 4; i++) { const b = new Bot(`${q.url.replace('http', 'ws')}/ws`, `Bot ${i}`); b.goal = null; b.drive = t => ({ ...walk(b, i, t), flashlight: true }); await b.join(code); b.send({ type: 'LobbySelectChar', char_id: i + 1 }); bots.push(b); }
  /** Bots circle the camp, or walk to b.goal. */
  function walk(b, i, t) {
    const p = b.me?.p; if (!p || b.me.dead) return {}; const at = b.goal ?? [Math.sin(t * 0.25 + i * 1.6) * 9, Math.cos(t * 0.25 + i * 1.6) * 9], dx = at[0] - p[0], dz = at[1] - p[2];
    return { yaw: Math.atan2(dx, dz), move_z: Math.hypot(dx, dz) > 0.4 ? 1 : 0, jump: false };
  }
  await a.click('[data-qa=start]'); check('match starts with five players', await until(() => game(() => window.__game.mode === 'playing' && window.__game.snap.players.length === 5), 15000)); const began = performance.now();
  await dev('calm'); await sleep(1500);
  const ratio = await game(() => window.__game.renderer.getPixelRatio()), max = await game(() => Math.min(devicePixelRatio, 1.75));
  const face = () => game(() => { const g = window.__game, f = g.fps.feet, m = g.interp.enemies[0]; if (m) { g.input.yaw = Math.atan2(m.p[0] - f.x, m.p[2] - f.z); g.input.pitch = -0.03; } });

  // --- every host, drawn close up ---
  for (const kind of KINDS) {
    await dev('clear_enemies'); await until(() => game(() => window.__game.interp.enemies.length === 0)); await dev(`spawn_${kind}`);
    const ok = await until(() => game(kind => { const g = window.__game, m = g.interp.enemies[0]; return m && m.kind === kind && !!g.monsters.anchor(m.id); }, kind)); check(`${kind} is on screen`, ok);
    if (ok) { await until(() => game(() => { const g = window.__game, f = g.fps.feet, m = g.interp.enemies[0]; g.input.yaw = Math.atan2(m.p[0] - f.x, m.p[2] - f.z); return Math.hypot(m.p[0] - f.x, m.p[2] - f.z) < 9; }), 9000); await face(); await sleep(120); await a.screenshot({ path: shot(kind) }); }
    await dev('heal');
  }
  await dev('clear_enemies'); await dev('stage_clear'); await until(async () => (await me(a)).hp > 90 && !(await me(a)).downed);

  // --- the Echo Mimic speaks with a voice from the squad ---
  await dev('spawn_mimic'); check('the mimic repeats somebody', await until(() => game(() => window.__game.mimic.speaking > 0), 22000)); await dev('heal');

  // --- Dead Air: a dead player's voice moves into a monster ---
  bots[3].send({ type: 'DevAction', kind: 'die' }); const gone = bots[3].id;
  const air = await until(() => game(id => { const g = window.__game, p = g.snap.players.find(p => p.id === id); return p.dead && p.haunts && g.voice.haunting.includes(id) && !!g.monsters.anchor(p.haunts) && p.haunts; }, gone), 26000); check('a dead teammate speaks out of a monster', air, `monster ${air}`);

  // --- Wrong Camera ---
  await dev('clear_enemies'); await until(() => game(() => window.__game.interp.enemies.length === 0));
  await until(() => game(() => window.__game.voice.haunting.length === 0)); await until(async () => (await me(a)).fear < 0.3); await sleep(1200); await dev('spawn_lurker'); await until(() => game(() => window.__game.interp.enemies.length && window.__game.monsters.anchor(window.__game.interp.enemies[0].id)));
  await dev('feed_cut'); const seen = await until(() => game(() => { const g = window.__game, c = g.camera.position, f = g.fps.feet; return g.cut.active && Math.hypot(c.x - f.x, c.z - f.z); }), 3000); await sleep(500); if (seen) await a.screenshot({ path: shot('wrong_camera') });
  check('the bodycam shows another camera', seen > 3, `${r1(seen ?? 0)} m away`);
  check('  for at most two seconds', seen && await until(() => game(() => !window.__game.cut.active), 2300)); await sleep(3500);
  const after = await game(() => { const g = window.__game, c = g.camera.position, f = g.fps.feet; return { off: Math.hypot(c.x - f.x, c.z - f.z), ratio: g.renderer.getPixelRatio(), fov: g.camera.fov }; });
  check('  then the own picture is back, at full resolution', after.off < 1 && after.ratio >= ratio, `ratio ${after.ratio} of ${max}, fov ${r1(after.fov)}`);
  await dev('stage_clear'); check('a cleared stage brings the dead back', await until(() => game(id => { const p = window.__game.snap.players.find(p => p.id === id); return !p.dead && p.hp === 100; }, gone)));

  // --- the horde ---
  nurse = setInterval(() => { void dev('heal').catch(() => {}); for (const b of bots) b.send({ type: 'DevAction', kind: 'heal' }); if (bots[0].snap.players.some(p => p.dead || p.downed)) void dev('stage_clear').catch(() => {}); }, 400);
  await dev('die'); await until(() => game(() => window.__game.fps.me.dead)); await dev('stage_clear'); await until(() => game(() => window.__game.fps.alive)); // back to the camp
  await dev('horde'); check('35 monsters on screen', await until(() => game(() => window.__game.interp.enemies.length >= 34))); await sleep(2500);
  const load = await game(async () => {
    const g = window.__game, info = g.renderer.info, d = []; let worst = 0, sum = 0, tris = 0, live = 0; const views = [];
    for (let v = 0; v < 6; v++) {
      const f = g.fps.feet; let x = 0, z = 0; for (const m of g.interp.enemies) { x += m.p[0]; z += m.p[2]; } const n = g.interp.enemies.length || 1; g.input.yaw = Math.atan2(x / n - f.x, z / n - f.z) + v * 1.047; g.input.pitch = -0.05; let w = 0, last = await new Promise(requestAnimationFrame);
      for (let i = 0; i < 90; i++) { const t = await new Promise(requestAnimationFrame); d.push(t - last); last = t; const c = info.render.calls; w = Math.max(w, c); sum += c; tris = Math.max(tris, info.render.triangles); live = Math.max(live, g.dolls.live); }
      views.push(w); worst = Math.max(worst, w);
    }
    d.sort((a, b) => a - b); return { fps: 1000 / d[d.length >> 1], p95: d[Math.floor(d.length * 0.95)], worst, mean: sum / d.length, tris, live, views, n: g.interp.enemies.length, ratio: g.renderer.getPixelRatio() };
  }); await game(() => { const g = window.__game, f = g.fps.feet; let x = 0, z = 0; for (const m of g.interp.enemies) { x += m.p[0] - f.x; z += m.p[2] - f.z; } g.input.yaw = Math.atan2(x, z); }); await sleep(200); await a.screenshot({ path: shot('horde') });
  check('under 120 draw calls in the worst whole frame', load.worst < 120, `worst ${load.worst} [${load.views.join(' ')}], mean ${r1(load.mean)}, ${Math.round(load.tris / 1000)}k triangles, ${load.n} monsters`);
  const pace = `${Math.round(load.fps)} fps median, p95 ${r1(load.p95)} ms, ratio ${load.ratio}`; if (q.gpu.hardware) check('60 fps at 1280x720 with the horde', load.fps >= 55 && load.p95 <= 25 && load.ratio >= max * 0.99, pace); else console.log(`      pacing not asserted in software: ${pace}`);

  // --- shooting them: hits, limbs, corpses, and never more than six simulated bodies ---
  const fight = await game(async () => {
    const g = window.__game, t0 = performance.now(); let live = 0, corpses = 0, worst = 0, k = 0;
    while (performance.now() - t0 < 16000) {
      const f = g.camera.position; let best = null, bd = 1e9; for (const m of g.interp.enemies) { const d = Math.hypot(m.p[0] - f.x, m.p[2] - f.z); if (d < bd) { bd = d; best = m; } }
      if (best) { const y = best.p[1] + (best.kind === 'crawler' ? 0.3 : 1.2) - f.y; g.input.yaw = Math.atan2(best.p[0] - f.x, best.p[2] - f.z); g.input.pitch = Math.atan2(y, bd); }
      if (k++ % 20 === 0) { g.net.send({ type: 'DevAction', kind: 'ammo' }); g.net.send({ type: 'DevAction', kind: 'heal' }); } g.input.fire = k % 12 < 6; // a slow trigger, so the single-shot rifle fires and releases
      await new Promise(requestAnimationFrame); live = Math.max(live, g.dolls.live); corpses = Math.max(corpses, g.dolls.corpses); worst = Math.max(worst, g.renderer.info.render.calls);
    }
    g.input.fire = false; return { live, corpses, worst, dolls: g.dolls.dolls.size };
  }); await a.screenshot({ path: shot('corpses') });
  check('bodies fall, at most six are simulated', fight.live > 0 && fight.live <= 6, `${fight.live} live, ${fight.corpses} corpses at once`); check('  and the fight stays under 120 draw calls', fight.worst < 120, `worst ${fight.worst}`);
  check('every shooter saw monsters hit and killed', bots[0].events.some(e => e.kind === 'enemy_hit') && bots[0].events.some(e => e.kind === 'enemy_died'));

  // --- The Extra ---
  await dev('clear_enemies'); clearInterval(nurse); nurse = null; await dev('die'); await sleep(300); await dev('stage_clear'); // back to the camp, where the path runs
  await sleep(Math.max(0, 63500 - (performance.now() - began))); bots[0].send({ type: 'DevAction', kind: 'extra' });
  const extra = await until(() => game(() => { const g = window.__game, m = g.interp.enemies.find(e => e.phase === 1); return m && g.disguise.anchor(m.id) && !g.monsters.anchor(m.id) && { id: m.id, worn: m.target }; }), 5000); check('The Extra wears a teammate and nothing shows the monster', extra, extra ? `wears player ${extra.worn}` : '');
  if (extra) {
    await game(id => { const g = window.__game, f = g.fps.feet, m = g.interp.enemies.find(e => e.id === id); if (m) g.input.yaw = Math.atan2(m.p[0] - f.x, m.p[2] - f.z); }, extra.id); await sleep(150); await a.screenshot({ path: shot('extra') });
    const labels = await game(() => [...document.querySelectorAll('#labels > *')].filter(e => !e.hidden && getComputedStyle(e).opacity !== '0').length); check('  and has no name of its own', labels <= 4, `${labels} labels`);
    const follow = setInterval(() => { const m = bots[1].snap.enemies.find(e => e.id === extra.id); if (m) bots[1].goal = [m.p[0], m.p[2]]; }, 60);
    check('standing in its way ends the act', await until(() => game(id => { const g = window.__game; return !g.disguise.anchor(id) && !!g.monsters.anchor(id); }, extra.id), 15000)); clearInterval(follow); bots[1].goal = null;
  }
  check('no audio ever leaves by request', sent.length === 0, sent.slice(0, 3).join(', ')); check('nothing non-finite on the wire', bots.every(b => b.bad === 0));
  const bad = await game(() => { const out = []; window.__game.scene.traverse(o => { if (!o.matrixWorld.elements.every(Number.isFinite)) out.push(o.name || o.type); }); return out; }); check('no NaN in any transform', bad.length === 0, bad.slice(0, 4).join(', '));
} catch (e) { failed++; console.log(`FAIL  scenario threw: ${e.stack}`); }
clearInterval(nurse); check('zero console errors and page errors', q.errors.length === 0, q.errors.slice(0, 5).join(' | '));
for (const b of bots) b.close(); await q.close(); console.log(`MONSTERS ${passed} passed, ${failed} failed on ${q.gpu.renderer}`); process.exit(failed ? 1 : 0);
