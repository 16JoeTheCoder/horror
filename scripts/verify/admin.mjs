// The tuning page in a real browser against a real server: opens with the key only, a turn reaches the server and survives a restart.
// Usage: node scripts/verify/admin.mjs [folder for pictures]
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
const root = resolve(import.meta.dirname, '../..'), { chromium } = createRequire(join(root, 'client/package.json'))('playwright');
const port = 28590, url = `http://localhost:${port}/admin`, key = 'only-for-this-check', pics = process.argv[2], data = mkdtempSync(join(tmpdir(), 'horror-admin-'));
if (pics) mkdirSync(pics, { recursive: true });
// Whichever was built last.
const built = b => { try { return statSync(b).mtimeMs; } catch { return 0; } }, [bin] = ['debug', 'release'].map(d => join(root, 'server/target', d, 'horror-server')).sort((a, b) => built(b) - built(a));
let server; const wait = ms => new Promise(r => setTimeout(r, ms));
const start = async () => { server = spawn(bin, { cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: data, DEV_ACTIONS: '0', ADMIN_KEY: key }, stdio: 'ignore' }); for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://localhost:${port}/health`)).ok) return; } catch { await wait(100); } } throw new Error('no server'); };
const stop = () => new Promise(r => { server.once('exit', r); server.kill('SIGKILL'); });
let bad = 0; const check = (what, ok, got = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + JSON.stringify(got)}`); if (!ok) bad++; };
const ask = async (h = {}, body) => { const r = await fetch(`${url}/api/${body ? 'set' : 'knobs'}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...h }, body: body && JSON.stringify(body) }); return { code: r.status, cors: r.headers.get('access-control-allow-origin'), ...await r.json() }; };
const mine = { 'x-admin-key': key }, browser = await chromium.launch();
try {
  await start();
  const no = await ask(), wrong = await ask({ 'x-admin-key': 'only-for-this-chick' }), foreign = await ask({ ...mine, origin: 'http://evil.example' }, { values: { 'mob.cap': 1 } });
  check('nothing without the key', no.code === 401 && !no.knobs && wrong.code === 401 && !no.cors, [no.code, wrong.code, no.cors]); check('nothing from a foreign page', foreign.code === 403, foreign.code);
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } }), noise = []; p.setDefaultTimeout(5000); p.on('console', m => m.type() === 'error' && !/401/.test(m.text()) && noise.push(m.text())); p.on('pageerror', e => noise.push(String(e)));
  await p.goto(url); await p.fill('#login input', key); await p.click('#login .go'); await p.waitForSelector('.row');
  if (pics) await p.screenshot({ path: join(pics, 'players.png') });
  const box = p.locator('[id="k-player.hurt_all"]'), saved = () => p.waitForFunction(() => document.querySelector('#state b').textContent === 'All changes saved');
  await box.fill('2'); await box.press('Enter'); await wait(300); await saved(); check('a number typed reaches the server', (await ask(mine)).changed['player.hurt_all'] === 2);
  const slider = p.locator('.row', { has: box }).locator('input[type=range]'); await slider.focus(); await slider.press('ArrowRight'); await wait(300); const one = (await ask(mine)).changed['player.hurt_all']; check('one step of the slider', Math.abs(one - 2.05) < 1e-3, one);
  const b = await slider.boundingBox(); await p.mouse.click(b.x + b.width * .9, b.y + b.height / 2); await wait(300); const far = (await ask(mine)).changed['player.hurt_all']; check('the slider by mouse', far > 2.5, far);
  await p.click('#undo'); await wait(300); check('undo takes one gesture back as a whole', !('player.hurt_all' in (await ask(mine)).changed));
  await p.fill('#find', 'rifle boss'); check('search finds the rifle against bosses', await p.locator('[id="k-gun.rifle.boss"]').count() === 1); if (pics) await p.screenshot({ path: join(pics, 'search.png') });
  await p.selectOption('#preset', 'p:Nightmare'); await wait(300); const n = Object.keys((await ask(mine)).changed).length; check('a preset', n > 15, n);
  await p.click('text=Changed'); if (pics) await p.screenshot({ path: join(pics, 'changed.png') });
  for (const g of ['Guns', 'Haunters', 'Bosses']) { await p.click(`#groups button:has-text("${g}")`); if (pics) await p.screenshot({ path: join(pics, g.toLowerCase() + '.png') }); }
  await stop(); await start(); check('kept after a restart', Object.keys((await ask(mine)).changed).length === n);
  await p.click('#reset'); await wait(2900); await saved(); check('reset all', Object.keys((await ask(mine)).changed).length === 0);
  await p.setViewportSize({ width: 390, height: 844 }); await p.click('#groups button:has-text("Players")'); check('fits a phone', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (pics) await p.screenshot({ path: join(pics, 'phone.png') });
  check('no console errors', !noise.filter(x => !/ERR_CONNECTION/.test(x)).length, noise);
} finally { await browser.close(); await stop(); rmSync(data, { recursive: true, force: true }); }
console.log(`ADMIN ${bad ? 'FAIL' : 'PASS'}`); process.exit(bad ? 1 : 0);
