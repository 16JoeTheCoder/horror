// The tuning page in a real browser against a real server: opens with the key only, a turn reaches the server and survives a restart.
// Usage: node scripts/verify/admin.mjs [folder for pictures]
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = resolve(import.meta.dirname, '../..'), { chromium } = createRequire(join(root, 'client/package.json'))('playwright');
if (process.env.GDQ_CLASS !== 'webgl') {
  const r = spawnSync(process.execPath, [join(root, 'scripts/gdq-render.mjs'), fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const port = 28590, url = `http://localhost:${port}/admin`, key = 'only-for-this-check', pics = process.argv[2], data = mkdtempSync(join(tmpdir(), 'horror-admin-'));
if (pics) mkdirSync(pics, { recursive: true });
// Whichever was built last.
const built = b => { try { return statSync(b).mtimeMs; } catch { return 0; } }, [bin] = ['debug', 'release'].map(d => join(root, 'server/target', d, 'horror-server')).sort((a, b) => built(b) - built(a));
let server; const wait = ms => new Promise(r => setTimeout(r, ms));
const start = async () => { server = spawn(bin, { cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: data, DEV_ACTIONS: '0', ADMIN_KEY: key }, stdio: 'ignore' }); for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://localhost:${port}/health`)).ok) return; } catch { await wait(100); } } throw new Error('no server'); };
const stop = () => new Promise(r => { server.once('exit', r); server.kill('SIGKILL'); });
let bad = 0; const check = (what, ok, got = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + JSON.stringify(got)}`); if (!ok) bad++; };
const ask = async (h = {}, body) => { const r = await fetch(`${url}/api/${body ? 'set' : 'knobs'}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...h }, body: body && JSON.stringify(body) }); return { code: r.status, cors: r.headers.get('access-control-allow-origin'), ...await r.json() }; };
const mine = { 'x-admin-key': key }, browser = await chromium.launch(); // gdq: runs inside scripts/gdq-render.mjs job
try {
  await start();
  const no = await ask(), wrong = await ask({ 'x-admin-key': 'only-for-this-chick' }), foreign = await ask({ ...mine, origin: 'http://evil.example' }, { values: { 'mob.cap': 1 } });
  check('nothing without the key', no.code === 401 && !no.knobs && wrong.code === 401 && !no.cors, [no.code, wrong.code, no.cors]); check('nothing from a foreign page', foreign.code === 403, foreign.code);
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } }), noise = []; p.setDefaultTimeout(5000); p.on('console', m => m.type() === 'error' && !/401/.test(m.text()) && noise.push(m.text())); p.on('pageerror', e => noise.push(String(e)));
  await p.goto(url); await p.fill('#login input', key); await p.click('#login .go'); await p.waitForSelector('.row');
  if (pics) await p.screenshot({ path: join(pics, 'quick.png') });
  // The first page: fourteen dials, each moving what belongs together.
  const quiet = () => wait(300).then(() => p.waitForFunction(() => document.querySelector('#state b').textContent === 'All changes saved')), now = async () => (await ask(mine)).changed, about = (a, b) => Math.abs(a - b) < 1e-3;
  const sound = await p.evaluate(() => { const ids = DIALS.flatMap(d => d.parts.map(x => x[0])); return { gone: ids.filter(k => !by[k]), twice: ids.filter((k, i) => ids.indexOf(k) !== i), same: DIALS.filter(d => { const all = []; for (let v = d.min; v <= d.max; v += d.step) all.push(JSON.stringify(turned(d, v))); return new Set(all).size !== all.length; }).map(d => d.key), lost: knobs.filter(k => !ORDER.includes(k.group)).map(k => k.key) }; });
  check('every dial moves settings that exist, none of them twice', !sound.gone.length && !sound.twice.length, sound); check('every position of a dial is one of its own', !sound.same.length, sound.same); check('every setting stands on a page', !sound.lost.length, sound.lost);
  const dial = p.locator('[id="k-dial.health"]'); await dial.fill('200'); await dial.press('Enter'); await quiet(); let c = await now();
  check('one dial moves all of them', c['mob.health'] === 2 && c['redline.health'] === 180 && c['haunt.hits'] === 2 && Object.keys(c).length === 4, c); await p.click('#undo'); await quiet(); check('  and one undo takes it back', !Object.keys(await now()).length);
  const rescue = p.locator('[id="k-dial.rescue"]'); await rescue.fill('200'); await rescue.press('Enter'); await quiet(); c = await now(); check('some go the other way', about(c['player.revive_time'], .5) && c['player.bleedout'] === 70, c);
  await ask(mine, { values: { 'player.bleedout': 41 } }); await p.reload(); await p.waitForSelector('.row'); check('set one by one: the dial says so', await rescue.inputValue() === '' && await rescue.getAttribute('placeholder') === 'custom');
  for (const n of ['Gentle', 'Nightmare', 'Action', 'Only scares', 'Normal']) { await p.click(`#levels button:text-is("${n}")`); await quiet(); const off = await p.evaluate(n => DIALS.filter(d => val[d.key] !== (LEVELS[n][d.key.slice(5)] ?? 100)).map(d => [d.key, val[d.key]]), n); check(`${n}: the dials show it`, !off.length && await p.locator('#levels [aria-pressed=true]').textContent() === n, off); if (pics && n === 'Nightmare') await p.screenshot({ path: join(pics, 'nightmare.png'), fullPage: true }); }
  check('normal is as designed', !Object.keys(await now()).length);
  await p.click('#fine summary'); await p.click('#groups button:has-text("Players")');
  if (pics) await p.screenshot({ path: join(pics, 'players.png') });
  const box = p.locator('[id="k-player.hurt_all"]'), saved = () => p.waitForFunction(() => document.querySelector('#state b').textContent === 'All changes saved');
  await box.fill('2'); await box.press('Enter'); await wait(300); await saved(); check('a number typed reaches the server', (await ask(mine)).changed['player.hurt_all'] === 2);
  const slider = p.locator('.row', { has: box }).locator('input[type=range]'); await slider.focus(); await slider.press('ArrowRight'); await wait(300); const one = (await ask(mine)).changed['player.hurt_all']; check('one step of the slider', Math.abs(one - 2.05) < 1e-3, one);
  const b = await slider.boundingBox(); await p.mouse.click(b.x + b.width * .9, b.y + b.height / 2); await wait(300); const far = (await ask(mine)).changed['player.hurt_all']; check('the slider by mouse', far > 2.5, far);
  await p.click('#undo'); await wait(300); check('undo takes one gesture back as a whole', !('player.hurt_all' in (await ask(mine)).changed));
  await p.fill('#find', 'rifle boss'); check('search finds the rifle against bosses', await p.locator('[id="k-gun.rifle.boss"]').count() === 1); if (pics) await p.screenshot({ path: join(pics, 'search.png') });
  await p.fill('#find', ''); await p.click('#home button'); await p.click('#levels button:text-is("Nightmare")'); await wait(300); const n = Object.keys((await ask(mine)).changed).length; check('a preset', n > 15, n);
  await p.click('#groups button:has-text("Changed")'); if (pics) await p.screenshot({ path: join(pics, 'changed.png') });
  for (const g of ['Guns', 'Haunters', 'Bosses', 'Sector-9']) { await p.click(`#groups button:has-text("${g}")`); if (pics) await p.screenshot({ path: join(pics, g.toLowerCase() + '.png') }); }
  await stop(); await start(); check('kept after a restart', Object.keys((await ask(mine)).changed).length === n);
  await p.click('#reset'); await wait(2900); await saved(); check('reset all', Object.keys((await ask(mine)).changed).length === 0);
  await p.setViewportSize({ width: 390, height: 844 }); await p.click('#home button'); check('fits a phone', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (pics) await p.screenshot({ path: join(pics, 'phone.png') });
  check('no console errors', !noise.filter(x => !/ERR_CONNECTION/.test(x)).length, noise);
} finally { await browser.close(); await stop(); rmSync(data, { recursive: true, force: true }); }
console.log(`ADMIN ${bad ? 'FAIL' : 'PASS'}`); process.exit(bad ? 1 : 0);
