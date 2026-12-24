// CS15 between two real players: kick and block, the word of the dead through a lamp, settings that reach the hands. Half a minute.
// Usage: [REQUIRE_GPU=1] node client/qa/cs15_squad.mjs   -> client/qa/out/cs15_lobby.jpg, cs15_dead.jpg, cs15_settings.jpg
import { boot, create, join, me, out, sleep, start } from './lib.mjs';
const q = await boot({ seed: 7 }), a = await q.page('Paul', { w: 1280, h: 720 }), b = await q.page('Ringo', { w: 1280, h: 720 }); let bad = 0;
const check = (n, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  (${info})`); }, dev = (p, kind) => p.evaluate(kind => window.__game.net.send({ type: 'DevAction', kind }), kind);
const until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms) { if (await f()) return true; await sleep(50); } return false; }, shot = (p, n) => p.screenshot({ path: `${out}/cs15_${n}.jpg`, type: 'jpeg', quality: 82 });
try {
  const code = await create(a); await join(b, code); await sleep(700); await shot(a, 'lobby'); check('the lobby names both', await a.evaluate(() => document.body.innerText.includes('Ringo')));
  await a.locator('button:visible', { hasText: 'Settings' }).first().click({ timeout: 4000 }); await sleep(500); await shot(a, 'settings'); await a.keyboard.press('Escape'); await sleep(300); if (await a.locator('dialog[open], .settings:visible').count()) await a.locator('button:visible', { hasText: /^(Done|Close|Back)/ }).first().click({ timeout: 4000 });
  await start([a, b]); for (const p of [a, b]) await until(() => p.evaluate(() => !window.__game.cold.active), 40000); await dev(a, 'calm'); await dev(a, 'clear_enemies');
  const fov = await a.evaluate(() => window.__game.camera.fov); check('the usual view is unchanged', Math.abs(fov - 68) < 1, fov);
  const you = await me(a); await dev(b, 'die'); check('one of them is dead', await until(async () => (await me(b)).dead, 6000)); await sleep(900);
  await b.evaluate(id => window.__game.net.send({ type: 'LampPing', target: id }), you.id);
  let lit = 0; for (let i = 0; i < 40; i++) { lit = Math.max(lit, await a.evaluate(() => { let n = 0; window.__game.scene?.traverse?.(o => { if (o.name === 'lamp_ping') n = o.intensity; }); return n; })); await sleep(50); } check('the lamp over the living answers the dead', lit > 5, lit); await shot(b, 'dead');
  await a.evaluate(id => window.__game.net.send({ type: 'HostMod', id, block: true }), (await me(b)).id); check('blocked: out of the room', await until(() => a.evaluate(() => window.__game.snap.players.filter(p => p.connected).length === 1), 4000));
  check('  and says why', await until(() => b.evaluate(() => window.__game.mode === 'menu' || /removed|kicked|blocked|host/i.test(document.body.innerText)), 4000), (await b.evaluate(() => document.body.innerText)).slice(0, 160).replace(/\n/g, ' | ')); await shot(b, 'kicked');
  await b.fill('[data-qa=code]', code).catch(() => {}); await b.click('[data-qa=join]', { timeout: 2000 }).catch(() => {}); await sleep(900); check('  and stays out', await a.evaluate(() => window.__game.snap.players.filter(p => p.connected).length === 1));
} catch (e) { check('no exception', false, e.stack ?? e.message); }
check('zero console errors', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close(); process.exit(bad ? 1 : 0);
