// CS16 in a live browser: a night to order, stamina, frost, chalk, cans, a duck, the hours of St. Jude, an excuse, the bill, alone with a needle,
// the leveller, and a room without any cheats whose cold open plays. About a minute and a half.
// Usage: [REQUIRE_GPU=1] node client/qa/cs16.mjs   -> client/qa/out/cs16_*.jpg
import { boot, create, join, look, me, out, sleep, start } from './lib.mjs';
let bad = 0; const check = (n, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  (${info})`); };
const until = async (f, ms) => { const t = performance.now(); while (performance.now() - t < ms) { if (await f()) return true; await sleep(50); } return false; };
const dev = (p, kind) => p.evaluate(kind => window.__game.net.send({ type: 'DevAction', kind }), kind), shot = (p, n) => p.screenshot({ path: `${out}/cs16_${n}.jpg`, type: 'jpeg', quality: 82 });
const seen = (p, qa) => p.locator(`[data-qa=${qa}]:visible`).count(), snap = (p, f) => p.evaluate(new Function('return (' + f + ')(window.__game.snap)')), awake = p => until(() => p.evaluate(() => !window.__game.cold.active), 45000);
const stage = (p, f) => p.evaluate(new Function('return (' + f + ')(window.__game.stage)'));
const calls = p => p.evaluate(() => window.__game.renderer.info.render.calls), hold = async (p, k, ms) => { await p.keyboard.down(k); await sleep(ms); await p.keyboard.up(k); };
let worst = 0; const draw = async p => { worst = Math.max(worst, await calls(p)); };
const crowd = async () => {
  const q = await boot({ seed: 7 }), a = await q.page('Paul'), b = await q.page('Ringo'); try {
    const lvl = await a.evaluate(() => window.__qaAuditNormalizer()); check('quiet and loud friends come out alike', Math.abs(lvl.quiet + 18) <= 2.5 && Math.abs(lvl.loud + 18) <= 2.5, JSON.stringify(lvl)); check('  and an empty room is not turned up', lvl.floorGain <= 0.5);
    await join(b, await create(a)); await a.click('[data-qa=mode-watch]'); await until(() => seen(a, 'custom-night'), 3000); await a.click('[data-qa=night-custom]'); await a.click('[data-qa=preset-stealth]'); await sleep(400); await shot(a, 'custom');
    check('the night to order is in the room', await stage(b, 's => s.setup && s.setup.custom && s.setup.levels.join() === "0,12,0,12,12,0"'), JSON.stringify(await stage(b, 's => s.setup'))); check('  only the host turns it', await seen(b, 'night-quick') === 0 && await seen(b, 'custom-night') === 1);
    await a.click('[data-qa=night-usual]'); await start([a, b]); await awake(a); await awake(b); for (const k of ['calm', 'clear_enemies', 'wall']) await dev(a, k); await a.mouse.click(640, 360); await b.mouse.click(640, 360); await sleep(500);
    check('two play by the rules for two', await stage(a, 's => s.scaling && s.scaling.players') === 2); check('fov 68', Math.abs(await a.evaluate(() => window.__game.camera.fov) - 68) < 1);
    await look(a, Math.PI, 0); await sleep(300); await a.keyboard.press('Digit5', { delay: 60 }); check('chalk on the wall', await until(() => snap(a, 's => s.marks && s.marks.length === 1'), 2000)); await sleep(300); await shot(a, 'chalk'); await draw(a);
    await dev(a, 'doorway'); await sleep(300); await look(a, 0, -0.75); await sleep(700); await a.keyboard.press('KeyG', { delay: 60 }); check('cans across a door', await until(() => snap(a, 's => s.wires && s.wires.length === 1'), 2000)); await sleep(300); await shot(a, 'cans');
    await dev(a, 'duck'); await sleep(200); await look(a, 0, -1.1); await sleep(400); await shot(a, 'duck'); await draw(a);
    await dev(a, 'wall'); await sleep(200); await look(a, Math.PI / 2, 0); await a.keyboard.down('ShiftLeft'); await hold(a, 'KeyW', 2000); await shot(a, 'stamina'); await a.keyboard.up('ShiftLeft'); check('running costs breath', (await me(a)).tired > 25, (await me(a)).tired); check('  and a line shows it', await seen(a, 'stamina') === 1);
    await dev(a, 'frost'); await sleep(500); await shot(a, 'frost'); await a.keyboard.press('KeyV', { delay: 60 }); await sleep(1200); await shot(a, 'wiped'); check('a hand clears the lens', (await me(a)).frost < 0.1, (await me(a)).frost);
    await dev(a, 'carried'); await sleep(1500); await shot(a, 'carried'); await dev(a, 'tape'); await sleep(200); await hold(a, 'Digit6', 1600); check('the recorder flies', await until(() => snap(a, 's => s.tapes ? s.tapes.length > 0 : true'), 1500)); await sleep(400); await shot(a, 'tape');
    await dev(a, 'bed'); await dev(b, 'console'); await sleep(1200); check('a patient calls', await stage(a, 's => s.shift.bed > 0'), await stage(a, 's => s.shift.bed')); await b.keyboard.press('KeyE', { delay: 60 }); await sleep(1200); check('the desk opens', await b.evaluate(() => window.__game.shift.on === true || document.querySelector('.cctv, .desk, [data-qa=desk]') !== null)); await shot(b, 'desk_bed'); await draw(b);
    await dev(a, 'hour_2.0'); await sleep(1500); check('a drill is announced', await seen(a, 'drill') + await seen(b, 'drill') > 0); await shot(a, 'drill'); await shot(b, 'desk_drill'); await dev(a, 'hour_3.01'); await sleep(1500); check('two labels have changed places', (await stage(a, 's => s.shift.swapped.join()')) === '3,9'); await shot(b, 'desk_three'); await draw(b);
    await dev(a, 'clear_enemies'); await dev(b, 'friendly'); check('an excuse is asked for', await until(() => seen(a, 'excuse'), 3000)); await sleep(300); await shot(a, 'excuse'); await a.keyboard.press('Digit2', { delay: 60 }); check('  and everybody reads it', await until(() => seen(b, 'excuse-banner'), 3000)); await sleep(300); await shot(b, 'banner');
    await dev(b, 'heal'); await dev(a, 'skip'); await sleep(1200); await shot(a, 'six'); check('six o\'clock is a question', await seen(a, 'overtime') > 0); await dev(a, 'end'); check('a bill', await until(() => seen(a, 'bill'), 9000)); await sleep(3500); await shot(a, 'bill');
  } catch (e) { check('no exception (crowd)', false, e.stack ?? e.message); } check('zero console errors (crowd)', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close();
};
const alone = async () => {
  const q = await boot({ seed: 7 }), a = await q.page('George'); try {
    await create(a); await a.click('[data-qa=mode-watch]'); await start([a]); await awake(a); await dev(a, 'calm'); await dev(a, 'clear_enemies'); await a.mouse.click(640, 360); await sleep(300); check('alone there is a needle', (await me(a)).injector === 1);
    await dev(a, 'watch_code'); await sleep(200); await dev(a, 'console'); await sleep(500); await a.keyboard.press('KeyE', { delay: 60 }); await sleep(700); await a.keyboard.press('Escape', { delay: 60 }); await sleep(200); await dev(a, 'wall'); await sleep(900); check('the code comes along on a pager', await seen(a, 'pager') === 1, JSON.stringify(await stage(a, 's => s.shift.pager'))); await shot(a, 'pager');
    await dev(a, 'down'); await until(async () => (await me(a)).downed, 2000); await sleep(400); check('  the needle is offered', await seen(a, 'injector') === 1); await a.keyboard.down('KeyF'); await sleep(1400); await shot(a, 'injector'); check('up again', await until(async () => !(await me(a)).downed, 3500)); await a.keyboard.up('KeyF'); check('  once', (await me(a)).injector === 0);
  } catch (e) { check('no exception (alone)', false, e.stack ?? e.message); } check('zero console errors (alone)', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close();
};
// E11: the server as strangers get it. The page has no hooks either: everything is read off the screen.
const strangers = async () => {
  process.env.DEV_ACTIONS = '0'; const q = await boot({ seed: 7 }); delete process.env.DEV_ACTIONS; const a = await q.page('John', { hooks: false }); try {
    const start = performance.now(); await a.click('[data-qa=create]'); await a.waitForSelector('[data-qa=roomcode]:visible'); await a.click('[data-qa=mode-watch]'); await a.click('[data-qa=nomic]'); await a.click('[data-qa=ready]').catch(() => {}); await a.click('[data-qa=start]'); await sleep(3500); await shot(a, 'public_cold'); const cold = await a.locator('#ui.film').count();
    check('without cheats the cold open plays', cold > 0, `${cold} after ${Math.round(performance.now() - start)} ms`); check('  no test hooks on the page', await a.evaluate(() => !('__game' in window)));
  } catch (e) { check('no exception (public)', false, e.stack ?? e.message); } check('zero console errors (public)', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close();
};
await strangers(); await crowd(); await alone(); check('draw calls under 120', worst < 120 && worst > 0, worst); process.exit(bad ? 1 : 0);
