// CS17.5 contact shadows in a live browser: four pictures, and with and without them on the same frozen frame: light, GPU time, draw calls.
// About a minute. Usage: [REQUIRE_GPU=1] node client/qa/cs175.mjs   -> client/qa/out/cs175_1..4*.jpg
import { boot, create, look, out, sleep, start } from './lib.mjs';
let bad = 0; const check = (n, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  (${info})`); };
const until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms) { if (await f()) return true; await sleep(50); } return false; };
const q = await boot({ seed: 7 }), gpu = process.env.REQUIRE_GPU === '1', warnings = []; try {
  const a = await q.page('Paul'), k = a.keyboard, game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), stats = () => game(() => window.__qaAoStats()), mode = m => game(m => window.__qaAoMode(m), m);
  a.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
  const shot = n => a.screenshot({ path: `${out}/cs175_${n}.jpg`, type: 'jpeg', quality: 90 });
  const all = []; const measure = async n => { const r = await game(async () => {
    const g = window.__game, c = g.pass.contact, R = g.renderer, gl = R.getContext(), e = gl.getExtension('EXT_disjoint_timer_query_webgl2'), was = c.quality, o = {}, q = { off: [], low: [] };
    const light = m => { c.quality = m; g.still({}); const p = g.still({ flash: 0, hurt: 0, cut: 0, fear: 0 }); let s = 0; for (let i = 0; i < p.length; i += 4) s += 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]; return s / p.length * 4; };
    o.before = light('off'); o.after = light('low'); for (const m of ['off', 'low']) { c.quality = m; R.info.reset(); g.pass.render(g.draw, g.cine, 0); o[m] = [R.info.render.calls, R.info.render.triangles]; }
    if (e) { // turn about, so that a graphics card changing its clock hits both
      for (let i = 0; i < 48; i++) { for (const m of i % 2 ? ['off', 'low'] : ['low', 'off']) { c.quality = m; const t = gl.createQuery(); gl.beginQuery(e.TIME_ELAPSED_EXT, t); g.pass.render(g.draw, g.cine, 0); gl.endQuery(e.TIME_ELAPSED_EXT); q[m].push(t); } if (i % 6 === 5) await new Promise(requestAnimationFrame); }
      await new Promise(r => setTimeout(r, 400)); const mid = l => { l = l.slice(8).filter(t => gl.getQueryParameter(t, gl.QUERY_RESULT_AVAILABLE)).map(t => gl.getQueryParameter(t, gl.QUERY_RESULT) / 1e6).sort((x, y) => x - y); return l[l.length >> 1]; }; o.ms = [mid(q.off), mid(q.low)]; for (const l of Object.values(q)) for (const t of l) gl.deleteQuery(t);
    }
    c.quality = was; return o; }); const drop = (1 - r.after / r.before) * 100, more = r.ms ? r.ms[1] - r.ms[0] : null; all.push({ n, drop, more, calls: r.low[0], tris: r.low[1] });
    console.log(`      ${n}: light ${r.before.toFixed(2)} to ${r.after.toFixed(2)} (-${drop.toFixed(2)}%), GPU ${r.ms ? `${r.ms[0].toFixed(2)} to ${r.ms[1].toFixed(2)} ms` : 'not timed'}, draw calls ${r.off[0]} to ${r.low[0]}, triangles ${r.low[1]}`); };
  /** The brightest value in the HDR target, with the shadows on. */
  const peak = () => game(() => { const g = window.__game, t = g.pass.target, p = new Uint16Array(t.width * t.height * 4); g.pass.render(g.draw, g.cine, 0); g.renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, p); let m = 0; const f = h => (h & 0x8000 ? -1 : 1) * ((h >> 10 & 31) ? 2 ** ((h >> 10 & 31) - 15) * (1 + (h & 1023) / 1024) : 2 ** -14 * (h & 1023) / 1024); for (let i = 0; i < p.length; i++) if (i % 4 < 3) m = Math.max(m, f(p[i])); return m; });

  await create(a); await a.click('[data-qa=mode-redline]'); await start([a]); for (const d of ['calm', 'clear_enemies']) await dev(d); await sleep(6000);
  const s = await stats(); check('on by itself: half resolution, 16 samples, 4 for the denoiser, HDR, no gamma', s.active && s.halfRes && s.quality === 'low' && s.aoSamples === 16 && s.denoiseSamples === 4 && s.beautyHalfFloat === true && s.gammaCorrection === false, JSON.stringify(s));
  // 1 Sector-9
  await look(a, 0, 0); await sleep(300); await measure('bunker'); await dev('rl_visit_1'); await sleep(600); await look(a, Math.PI / 2, 0); await sleep(300); await measure('trench');
  await look(a, Math.PI / 2, -0.25); await mode('Split'); await a.mouse.click(640, 360); await a.mouse.down(); await sleep(330); await shot('1_trench'); const p = await peak(); await a.mouse.up(); check('light above 1.0 comes through', p > 1.5, p.toFixed(2)); await mode('Combined');
  await dev('rl_immortal'); await dev('rl_full_35'); await look(a, 0, 0); await sleep(1500); await measure('horde');
  const f = await game(async () => { const g = window.__game, d = []; let c = 0, t3 = 0, n = 0, l = await new Promise(requestAnimationFrame); for (let i = 0; i < 180; i++) { const t = await new Promise(requestAnimationFrame), r = g.renderer.info.render; d.push(t - l); l = t; c = Math.max(c, r.calls); t3 = Math.max(t3, r.triangles); n = Math.max(n, g.snap.zombies?.length ?? 0); } d.sort((x, y) => x - y); return { n, mid: d[90], p95: d[171], c, t3 }; });
  check('35 zombies at 60 fps', f.n >= 30 && f.c < 120 && f.t3 < 600e3 && (!gpu || f.mid < 17.5), `${f.n}, median ${f.mid.toFixed(1)} ms, 95% ${f.p95.toFixed(1)} ms, ${f.c} draw calls, ${f.t3} triangles`); await dev('clear_enemies');
  // 4 the bite, and the desk over the whole picture: neither has anything to do with it
  await game(() => void window.__qaRedline('trigger_bite', 280)); await sleep(250); await shot('4_bite'); await game(() => void window.__qaRedline('trigger_bite', 0)); await game(() => void window.__qaRedline('set_infected', 0)); await sleep(1200);
  const face = () => game(() => { const g = window.__game, f = g.camera.position, c = g.world.interacts.filter(t => t.kind === 'console').map(t => t.p).sort((x, y) => Math.hypot(x[0] - f.x, x[2] - f.z) - Math.hypot(y[0] - f.x, y[2] - f.z))[0]; g.input.yaw = Math.atan2(c[0] - f.x, c[2] - f.z); g.input.pitch = Math.atan2(c[1] - f.y, Math.hypot(c[0] - f.x, c[2] - f.z)); return Math.hypot(c[0] - f.x, c[2] - f.z); });
  await dev('rl_visit_0'); await sleep(500); await face(); await k.down('KeyW'); await until(async () => await face() < 1.7, 3000); await k.up('KeyW'); await sleep(300); await k.press('KeyE', { delay: 60 }); check('the desk opens', await until(() => game(() => window.__game.stage.desk.open), 3000)); await sleep(900); await shot('4_desk'); await k.press('Escape', { delay: 60 }); await sleep(400);
  // 2, 3
  const go = async (d, id) => { await dev(d); if (!await until(() => game(id => window.__game.mode === 'playing' && window.__game.world.map_id === id, id), 20000)) throw new Error(`${id} did not load`); await sleep(1500); await dev('calm'); await dev('clear_enemies'); };
  const see = async (i, yaw, n, pic) => { await dev(`tour_${i}`); await sleep(500); await look(a, yaw, -0.12); await sleep(400); await measure(n); await mode('Split'); await sleep(120); await shot(pic); await mode('Combined'); };
  await go('map_watch', 'st_jude'); await see(1, 0, 'autopsy hall', '2_morgue'); await see(6, 3.14, 'the ward', '2_ward'); await see(4, 1.57, 'long corridor', '2_corridor');
  await go('map_site09', 'site09'); await see(0, 0.3, 'Blackwater, the town', '3_blackwater'); await see(3, 2.4, 'Blackwater, the canyon', '3_canyon'); await go('map_pinefall', 'pinefall'); await see(0, 1.8, 'Pinefall, the clearing', '3_forest');
  const worst = f => all.reduce((x, y) => f(y) > f(x) ? y : x), d = worst(x => x.drop), m = worst(x => x.more ?? 0), c = worst(x => x.calls);
  check('no picture loses more than 5% of its light', d.drop <= 5, `worst ${d.drop.toFixed(2)}% at ${d.n}`); check('at most 1.0 ms of the graphics card', !gpu || (m.more !== null && m.more <= 1), `worst ${m.more?.toFixed(2)} ms at ${m.n}`); check('under 120 draw calls', c.calls < 120, `${c.calls} at ${c.n}`);
  // The setting, and off means off
  const mem = () => game(() => ({ ...window.__game.renderer.info.memory, programs: window.__game.renderer.info.programs.length })), set = async v => { await game(v => { const s = window.__game.settings; s.touch.root.querySelector(`[data-qa=set-ao-${v}]`)?.click(); }, v); await sleep(400); };
  await set('off'); const n0 = (await stats()).frames, m0 = await mem(); await sleep(300); const off = await stats(); check('Off runs nothing', !off.active && off.quality === 'off' && off.frames === n0, JSON.stringify(off)); await set('medium'); const med = await stats(), m1 = await mem(); check('Medium has twice the denoiser', med.active && med.halfRes && med.denoiseSamples === 8 && !med.gammaCorrection, JSON.stringify(med));
  await set('low'); await set('off'); const m2 = await mem(); check('  and leaves nothing behind', m2.textures <= m0.textures && m2.programs <= m0.programs && m1.textures > m0.textures, `${JSON.stringify(m0)} ${JSON.stringify(m1)} ${JSON.stringify(m2)}`); await set('low');
} catch (e) { check('no exception', false, e.stack ?? e.message); }
check('zero console errors and warnings', !q.errors.length && !warnings.length, [...q.errors, ...warnings].slice(0, 5).join(' | ').slice(0, 1500)); await q.close(); console.log(`MAPS contact shadows: ${bad} failed on ${q.gpu.renderer}`); process.exit(bad ? 1 : 0);
