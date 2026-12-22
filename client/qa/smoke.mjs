// Release gate: two browsers, one room, lobby to match, zero console errors, voice connected.
import { boot, create, join, look, me, out, sleep, start } from './lib.mjs';

const q = await boot(); let failed = false;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`); if (!ok) failed = true; };
try {
  const a = await q.page('Paul', { mic: true });
  await sleep(1200); await a.screenshot({ path: `${out}/qa_menu.png` });
  const b = await q.page('Kyle', { mic: true });
  const code = await create(a); await join(b, code);
  check('room code', /^[A-Z]{5}$/.test(code), code);
  await b.click('[data-qa=char3]'); await b.click('[data-qa=ready]');
  await b.waitForFunction(() => { const g = window.__game, m = g.snap.players.find(p => p.id === g.me); return m.char_id === 3 && m.ready; });
  const t0 = Date.now();
  for (const p of [a, b]) await p.waitForFunction(() => window.__game.voice.connectedPeers === 1 && window.__game.voice.receiving === 1, null, { timeout: 15000 }).catch(() => undefined);
  console.log(`      voice up after ${Date.now() - t0} ms`); await sleep(1500);
  for (const [n, p] of [['a', a], ['b', b]]) {
    check(`${n}: sees both players`, await p.evaluate(() => window.__game.avatars.size === 2 && [...window.__game.avatars.values()].every(v => v.root.visible)));
    check(`${n}: voice connected and heard`, await p.evaluate(() => window.__game.voice.connectedPeers === 1 && window.__game.voice.receiving === 1));
  }
  await a.screenshot({ path: `${out}/qa_lobby.png` });
  await start([a, b]);
  const [ma, mb] = [await me(a), await me(b)];
  await look(a, Math.atan2(mb.p[0] - ma.p[0], mb.p[2] - ma.p[2])); await look(b, Math.atan2(ma.p[0] - mb.p[0], ma.p[2] - mb.p[2]));
  await sleep(1500); await a.screenshot({ path: `${out}/qa_gameplay.png` }); await b.screenshot({ path: `${out}/qa_gameplay_b.png` });
  check('HUD visible', await a.isVisible('.hud .ammo'));
  const fps = await a.evaluate(() => new Promise(r => { let n = 0; const t = performance.now(), f = () => { n++; performance.now() - t < 1000 ? requestAnimationFrame(f) : r(n); }; f(); }));
  const info = await a.evaluate(() => { const i = window.__game.renderer.info; return `${i.render.triangles} tris last pass, ${i.programs.length} programs`; });
  check('frame rate with two pages open', fps > 25, `${fps} fps, ${info}`);
  check('zero console errors', q.errors.length === 0, q.errors.slice(0, 5).join(' | '));
} catch (e) { failed = true; console.error(e, q.errors); }
await q.close(); process.exit(failed ? 1 : 0);
