// What a build costs, the same way for any build: start-up, wire and frame in all four modes, for every picture quality it has.
// Three parts, each a minute or less: PART=boot,wire,frame (all without it). `boot` and `wire` may run side by side, `frame` wants the graphics card alone.
// Usage: [PART=wire] node client/qa/opt.mjs <out.json>   Another build: STATIC_DIR=<dist> SERVER_BIN=<binary> node client/qa/opt.mjs before.json
import { writeFileSync } from 'node:fs';
import { boot, create, look, sleep, start } from './lib.mjs';
process.env.STORY_MAP = 'pinefall';
const parts = (process.env.PART ?? 'boot,wire,frame').split(',');
const q = await boot({ seed: 7 }), r = { gpu: q.gpu.renderer, boot: {}, wire: {}, frame: {} }, until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms) { if (await f()) return true; await sleep(50); } return false; };
const mb = n => Math.round(n / 1e4) / 100, mid = l => l.sort((x, y) => x - y)[l.length >> 1];

// ---------- start-up: bytes over the wire until the title stands, then on a second visit ----------
if (parts.includes('boot')) { const ctx = await q.browser.newContext({ viewport: { width: 1280, height: 720 } });
  for (const visit of ['first', 'again']) { const p = await ctx.newPage(), c = await ctx.newCDPSession(p); let bytes = 0, n = 0; await c.send('Network.enable'); c.on('Network.loadingFinished', e => { bytes += e.encodedDataLength; n++; });
    const t = performance.now(); await p.goto(`${q.url}/?qa=1`); await p.waitForFunction(() => window.__game, null, { timeout: 60000 }); const ms = performance.now() - t, title = bytes; await sleep(4000); r.boot[visit] = { title_mb: mb(title), idle_mb: mb(bytes), requests: n, ms: Math.round(ms) }; await p.close(); }
  await ctx.close(); console.log('boot', JSON.stringify(r.boot)); }

// ---------- wire: six who run and shoot, a full horde; counted as it comes, never decoded ----------
const MODES = { story1: 'pinefall', survival: 'endless', watch: 'st_jude', zombies_redline: 'redline_sector9' };
if (parts.includes('wire')) await Promise.all(Object.keys(MODES).map(async mode => {
  const all = []; let code, bytes = 0, max = 0, snaps = 0; const fields = {};
  for (let i = 0; i < 6; i++) await new Promise((res, rej) => { const ws = new WebSocket(`${q.url.replace('http', 'ws')}/ws`), b = { ws, seq: 0, send: m => ws.readyState === 1 && ws.send(JSON.stringify(m)) }; all.push(b); ws.onerror = rej; ws.onopen = () => b.send({ type: 'JoinRoom', room_code: code, auth_id: `opt-${mode}-${i}-${Math.random().toString(36).slice(2)}`, name: `Player ${i}` });
    ws.onmessage = e => { const n = typeof e.data === 'string' ? e.data.length : e.data.size ?? e.data.byteLength; bytes += n; if (typeof e.data !== 'string') return; if (e.data.startsWith('{"type":"WorldInit"')) { code = JSON.parse(e.data).room_code; res(); } else if (e.data.startsWith('{"type":"Snapshot"')) { snaps++; max = Math.max(max, n); if (i === 0) for (const [k, v] of Object.entries(JSON.parse(e.data))) for (const [kk, vv] of k === 'match' ? Object.entries(v).map(([a, b]) => [`match.${a}`, b]) : [[k, v]]) fields[kk] = (fields[kk] ?? 0) + JSON.stringify(vv).length + kk.length + 4; } }; });
  const run = setInterval(() => all.forEach((b, i) => { const n = ++b.seq, t = n / 30; b.send({ type: 'InputFrame', seq: n, weapon_slot: 1, move_z: 1, move_x: Math.sin(t), yaw: t * 0.6 + i, sprint: true, fire: n % 40 < 10, reload: n % 40 > 27, flashlight: true }); }), 33);
  const dev = kind => all[0].send({ type: 'DevAction', kind }), care = () => { for (const b of all) b.send({ type: 'DevAction', kind: 'heal' }); dev('horde'); if (mode === 'zombies_redline') { dev('rl_immortal'); dev('rl_full_35'); } };
  dev('calm'); all[0].send({ type: 'LobbySetMode', mode }); await sleep(200); all[0].send({ type: 'LobbyStartMatch' }); await sleep(3000); if (mode === 'survival') { dev('fort'); } care(); const nurse = setInterval(care, 1000); await sleep(3000);
  bytes = snaps = max = 0; for (const k in fields) delete fields[k]; const t0 = performance.now(); await sleep(10000); const s = (performance.now() - t0) / 1000;
  r.wire[mode] = { kb_s: +(bytes / s / 6 / 1024).toFixed(1), snaps_s: +(snaps / s / 6).toFixed(1), max_kb: +(max / 1024).toFixed(1), top: Object.fromEntries(Object.entries(fields).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => [k, +(v / s / 1024).toFixed(1)])) }; clearInterval(run); clearInterval(nurse); for (const b of all) b.ws.close(); console.log(mode, JSON.stringify(r.wire[mode]));
}));

// ---------- frame: GPU time, draw calls, triangles, and what the main thread needs, 1920x1080 ----------
if (parts.includes('frame')) {
const a = await q.page('Paul', { w: 1920, h: 1080 }), game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind);
await create(a); await start([a]);
const levels = await game(() => [...window.__game.settings.look.root.querySelectorAll('button')].map(b => b.dataset.qa.replace('set-quality-', '')));
for (const [mode, map] of [['story1', 'pinefall'], ['story2', 'site09'], ['survival', 'endless'], ['watch', 'st_jude'], ['zombies_redline', 'redline_sector9']]) {
  if (mode === 'zombies_redline') { await dev('end'); await until(() => game(() => window.__game.mode === 'lobby'), 8000); await sleep(500); await a.click('[data-qa=mode-redline]', { force: true }).catch(() => {}); await game(() => window.__game.net.send({ type: 'LobbySetMode', mode: 'zombies_redline' })); await sleep(200); await game(() => window.__game.net.send({ type: 'LobbyStartMatch' })); }
  else await dev(map === 'st_jude' ? 'map_watch' : `map_${map}`);
  if (!await until(() => game(m => window.__game.mode === 'playing' && window.__game.world.map_id === m, map), 20000)) throw new Error(`${map} did not load`);
  await sleep(1500); await dev('calm'); await dev('clear_enemies'); if (mode === 'survival') await dev('fort'); if (mode === 'zombies_redline') { await dev('rl_visit_1'); await dev('rl_immortal'); await dev('rl_full_35'); } else await dev('tour_1'); await sleep(700); await look(a, mode === 'zombies_redline' ? Math.PI / 2 : 0.6, -0.05); await sleep(1200);
  r.frame[mode] = {};
  for (const lv of levels) {
    await game(lv => window.__game.settings.look.root.querySelector(`[data-qa=set-quality-${lv}]`).click(), lv); await sleep(600);
    r.frame[mode][lv] = await game(async () => {
      const g = window.__game, R = g.renderer, gl = R.getContext(), e = gl.getExtension('EXT_disjoint_timer_query_webgl2'), qs = [], cpu = []; let calls = 0, tris = 0;
      for (let i = 0; i < 48; i++) { R.info.reset(); g.forest.fireLight.shadow.needsUpdate = false; const t = gl.createQuery(); gl.beginQuery(e.TIME_ELAPSED_EXT, t); const c = performance.now(); g.pass.render(g.draw, g.cine, 0); cpu.push(performance.now() - c); gl.endQuery(e.TIME_ELAPSED_EXT); qs.push(t); calls = R.info.render.calls; tris = R.info.render.triangles; if (i % 4 === 3) await new Promise(requestAnimationFrame); }
      await new Promise(r => setTimeout(r, 400)); const mid = l => l.sort((x, y) => x - y)[l.length >> 1], ms = qs.slice(8).filter(t => gl.getQueryParameter(t, gl.QUERY_RESULT_AVAILABLE)).map(t => gl.getQueryParameter(t, gl.QUERY_RESULT) / 1e6);
      return { gpu_ms: +mid(ms).toFixed(2), draw_ms: +mid(cpu).toFixed(2), calls, tris, size: [gl.drawingBufferWidth, gl.drawingBufferHeight] };
    });
  }
  // The whole frame on the main thread, everything but the waiting: how long the callback of the loop runs.
  await game(() => window.__game.settings.look.root.querySelector('[data-qa=set-quality-high]').click()); await sleep(800);
  console.log(mode, JSON.stringify(r.frame[mode]));
}
{ const c = await a.context().newCDPSession(a); await c.send('Performance.enable'); const get = async () => Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value])), m0 = await get(); await sleep(6000); const m1 = await get(), f = 360; r.script_ms_per_frame_sector9 = +((m1.ScriptDuration - m0.ScriptDuration) * 1000 / f).toFixed(2); r.heap_mb = mb(m1.JSHeapUsedSize); }
}
r.health = await fetch(`${q.url}/health`).then(x => x.json()); r.errors = q.errors.slice(0, 5); console.log('script ms/frame', r.script_ms_per_frame_sector9 ?? '-', 'errors', q.errors.length, r.errors.join(' | ').slice(0, 800));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(r, null, 1)); await q.close(); process.exit(q.errors.length ? 1 : 0);
