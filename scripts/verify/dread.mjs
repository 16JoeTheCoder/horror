// Gate 4f, from CS06 part 2 on: darkness, the quiet lens, and scares in a real browser. Server rules are in
// server/tests/dread.rs; this checks that every cue is seen, heard and over in time. Usage: dread.mjs [tag]
import { boot, create, me, root, sleep } from '../../client/qa/lib.mjs';
import { Bot } from './bot.mjs';
import { survey } from './light.mjs';

/** The night before this checkstone, measured with light.mjs. */
const BEFORE = { woods: { raw: 28.6, seen: 30.3 } };
const tag = process.argv[2] ?? 'dev', q = await boot({ seed: 7 }), shot = n => `${root}/qa/${tag}_${n}.png`; let passed = 0, failed = 0, nurse;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`); return ok; };
const until = async (f, ms = 8000) => { const t = performance.now(); for (;;) { const v = await f(); if (v) return v; if (performance.now() - t > ms) return null; await sleep(40); } };
const r2 = v => Math.round(v * 100) / 100, bots = [];
if (process.env.REQUIRE_GPU === '1') check('WebGL runs on a hardware GPU', q.gpu.hardware, q.gpu.renderer);
try {
  const a = await q.page('Paul', { w: 1280, h: 720 }), k = a.keyboard, game = (f, x) => a.evaluate(f, x), dev = kind => game(kind => window.__game.net.send({ type: 'DevAction', kind }), kind);
  const code = await create(a), b = new Bot(`${q.url.replace('http', 'ws')}/ws`, 'Bot 0'); b.drive = () => ({ yaw: 1, flashlight: false }); await b.join(code); bots.push(b);
  await a.click('[data-qa=start]'); await until(() => game(() => window.__game.mode === 'playing'), 15000); await sleep(1200);
  const programs = () => game(() => window.__game.renderer.info.programs.length);
  const heard = kind => b.events.filter(e => e.kind === kind);

  // --- the lens ---
  const area = () => game(() => { let s = 0; for (const e of document.querySelectorAll('[data-qa=vitals], [data-qa=ammo]')) { const r = e.getBoundingClientRect(); s += r.width * r.height; } return [s / innerWidth / innerHeight, document.querySelectorAll('[data-qa=vitals], [data-qa=ammo]').length]; });
  const keys = () => game(() => { const e = document.querySelector('[data-qa=keys]'); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).opacity !== '0'; });
  check('the key list is hidden', !await keys()); await k.press('KeyH', { delay: 60 }); await sleep(250); check('  H shows it', await keys()); await k.press('KeyH', { delay: 60 }); await sleep(250); check('  and hides it again', !await keys());
  const [share, n] = await area(); check('health and ammo cover under 2% of the picture', n === 2 && share < 0.02, `${r2(share * 100)}%`);

  // --- darkness ---
  const now = await survey(a, shot), compiled = await programs(); // after the survey: it draws without the bodycam pass, which is a set of programs of its own
  // Since CS19 the haze takes the light of the moon (CS19_ARCH.md, section 5): trunks and monsters are black shapes before it, so the picture as a
  // whole is no longer nearly black. What has to hold: nothing in the woods is lit, the screen stays under the old night, and the torch opens what it points at.
  const drop = 1 - now.woods.raw / BEFORE.woods.raw;
  check('the outer woods are at least 60% darker', drop >= 0.6, `${r2(drop * 100)}% in the scene`);
  check('  and on screen darker than the old night, haze and all', now.woods.seen < BEFORE.woods.seen, `${now.woods.seen} of ${BEFORE.woods.seen}`);
  check('  and the torch opens what it points at', now.spot.raw > now.shade.raw * 2 && now.spot.seen > now.shade.seen * 1.5, `scene ${now.shade.raw} to ${now.spot.raw}, screen ${now.shade.seen} to ${now.spot.seen}`);

  // --- cues ---
  const hush = () => game(() => window.__game.dread.hush); b.events.length = 0; await dev('hush');
  check('a silence falls', await until(async () => await hush() > 0.8, 3500)); check('  and ends in exactly one scare', await until(() => heard('scare').length === 1, 9000), heard('scare').map(e => e.what).join());
  check('  then the woods come back', await until(async () => await hush() < 0.2, 5000)); await sleep(600); check('  with nothing after it', heard('scare').length === 1);
  await game(() => { const d = window.__game.dread, f = d.scare.bind(d); window.__scares = []; d.scare = (w, s) => { window.__scares.push(w); f(w, s); }; });
  for (const w of ['twig', 'breath', 'knock', 'whisper', 'steps']) { await dev(`scare_${w}`); await sleep(500); }
  check('all five scares reach the ear', (await game(() => window.__scares)).join() === 'twig,breath,knock,whisper,steps');

  // --- the branch ---
  await dev('calm'); b.events.length = 0; await dev('perch'); const sits = await until(() => b.snap.enemies.find(e => e.phase === 4), 3000); check('something sits on a branch', !!sits && sits.p[1] > 3.5, sits ? `${r2(sits.p[1])} m up` : '');
  if (sits) {
    await game(p => { const g = window.__game, c = g.camera.position; g.input.yaw = Math.atan2(p[0] - c.x, p[2] - c.z); g.input.pitch = Math.atan2(p[1] - c.y, Math.hypot(p[0] - c.x, p[2] - c.z)); }, sits.p); await sleep(400); await a.screenshot({ path: shot('perch') });
    await k.down('KeyW'); const go = setInterval(() => { void game(p => { const g = window.__game, f = g.fps.feet; g.input.yaw = Math.atan2(p[0] - f.x, p[2] - f.z); }, sits.p).catch(() => {}); }, 60);
    const told = await until(() => heard('perch_drop')[0], 12000), t0 = performance.now(); await k.up('KeyW'); clearInterval(go); check('  bark falls first', !!told && b.snap.enemies.find(e => e.id === sits.id)?.phase === 4);
    const drop = until(() => b.snap.enemies.find(e => e.id === sits.id && e.phase === 5) && performance.now() - t0, 3500); await a.screenshot({ path: shot('bark') }); const fell = await drop; check('  a second before it does', fell > 800, `${Math.round(fell)} ms`); await a.screenshot({ path: shot('fall') });
    check('  and it lands on its feet', await until(() => { const e = b.snap.enemies.find(e => e.id === sits.id); return e && e.phase !== 5 && e.p[1] < 1; }, 3000));
  }
  await dev('calm'); await dev('heal'); await dev('peek'); const leans = await until(() => b.snap.enemies.find(e => e.phase === 2 || e.phase === 3), 9000); check('a stalker leans out from behind a trunk', !!leans);
  if (leans) { await game(p => { const g = window.__game, c = g.camera.position; g.input.yaw = Math.atan2(p[0] - c.x, p[2] - c.z); g.input.pitch = 0; }, leans.p); await sleep(450); await a.screenshot({ path: shot('peek') }); }
  await dev('calm'); await dev('clear_enemies'); await dev('heal'); await dev('stage_clear'); await sleep(1200);

  // --- light that fails ---
  /** Lowest and highest torch intensity over a second and a half, and how often it turned. */
  const torch = () => game(async () => { const l = [], t0 = performance.now(); while (performance.now() - t0 < 1500) { await new Promise(requestAnimationFrame); l.push(window.__game.forest.flashlights[0].intensity); } let turns = 0; for (let i = 2; i < l.length; i++) if ((l[i] - l[i - 1]) * (l[i - 1] - l[i - 2]) < 0) turns++; return { min: Math.min(...l), max: Math.max(...l), turns }; });
  // The director breaks a torch now and then, on purpose. One that is failing already may finish first.
  await until(() => game(() => { const m = window.__game.fps.me; return m.beam > 0.95 && !/flicker|dim|dead/.test(m.fault ?? ''); }), 15000); await sleep(300);
  const calm = await torch(); check('the torch is steady when nothing is near', calm.min > calm.max * 0.9, `${r2(calm.min)} to ${r2(calm.max)}`);
  await dev('hush'); nurse = setInterval(() => { void dev('heal').catch(() => {}); b.send({ type: 'DevAction', kind: 'heal' }); }, 300); await game(() => { window.__game.qaFear = 0.95; }); await dev('spawn_crawler');
  check('it fails when a monster is on you', await until(async () => { const t = await torch(); return t.min < t.max * 0.55 && t.turns >= 4 && t; }, 12000));
  const soft = await game(() => { const g = window.__game; g.settings.softFlash = true; g.settings.onChange(g.settings); return true; }); const gentle = await torch(); check('  reduced flashes: one slow dim', soft && gentle.turns <= 3, `${gentle.turns} turns, ${r2(gentle.min)} to ${r2(gentle.max)}`);
  await game(() => { const g = window.__game; g.settings.softFlash = false; g.settings.onChange(g.settings); g.qaFear = null; }); clearInterval(nurse); await dev('calm'); await dev('stage_clear'); await sleep(300);
  const edge = () => game(async () => { const g = window.__game; let calls = 0; const f = g.pass.silhouette.bind(g.pass); g.pass.silhouette = s => { calls++; f(s); }; g.net.send({ type: 'DevAction', kind: 'strike' }); await new Promise(r => setTimeout(r, 900)); g.pass.silhouette = f; return calls; });
  check('lightning turns the woods into a silhouette', await edge() === 1); await dev('strike'); await until(() => game(() => window.__game.storm.light > 0.3), 1500); await a.screenshot({ path: shot('silhouette') });
  await game(() => { const g = window.__game; g.settings.softFlash = true; g.settings.onChange(g.settings); }); await sleep(600); check('  never with reduced flashes', await edge() === 0); await game(() => { const g = window.__game; g.settings.softFlash = false; g.settings.onChange(g.settings); });
  check('all of it compiled nothing', await programs() === compiled, `${compiled} programs before, ${await programs()} after`);
} catch (e) { failed++; console.log(`FAIL  scenario threw: ${e.stack}`); }
clearInterval(nurse); check('zero console errors and page errors', q.errors.length === 0, q.errors.slice(0, 5).join(' | '));
for (const b of bots) b.close(); await q.close(); console.log(`DREAD ${passed} passed, ${failed} failed on ${q.gpu.renderer}`); process.exit(failed ? 1 : 0);
