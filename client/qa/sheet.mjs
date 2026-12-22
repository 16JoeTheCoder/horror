// Fast visual preview: drives a real match with real key presses, screenshots every state and
// tiles them into contact sheets (qa/out/sheet_*.png). Usage: npm run preview [-- anim|fps|fx]
import { boot, create, join, look, me, out, sleep, start } from './lib.mjs';

const only = process.argv.slice(2), want = n => !only.length || only.includes(n);
const q = await boot(), tiles = {};
async function snap(sheet, p, label) { (tiles[sheet] ??= []).push({ label, img: (await p.screenshot({ type: 'jpeg', quality: 80 })).toString('base64') }); }
async function tile(sheet, cols) {
  const p = await (await q.browser.newContext({ viewport: { width: cols * 400, height: 100 } })).newPage();
  await p.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(${cols},400px);background:#111;font:700 17px sans-serif;color:#fff}div{position:relative}img{width:400px;display:block}span{position:absolute;left:6px;top:4px;text-shadow:0 0 4px #000,0 0 4px #000}</style>${tiles[sheet].map(t => `<div><img src="data:image/jpeg;base64,${t.img}"><span>${t.label}</span></div>`).join('')}`);
  await p.screenshot({ path: `${out}/sheet_${sheet}.png`, fullPage: true }); console.log(`${out}/sheet_${sheet}.png`);
}
const a = await q.page('Watcher', { w: 800, h: 500 }), b = await q.page('Actor', { w: 1280, h: 720 });
await join(b, await create(a)); await b.click('[data-qa=char4]'); await sleep(200); await start([a, b]);
const id = await b.evaluate(() => window.__game.me), aid = await a.evaluate(() => window.__game.me), k = b.keyboard;
const cam = (az, dist = 3.2, h = 0.5) => a.evaluate(c => { window.__game.cam = c; document.querySelector('.hud').style.display = 'none'; document.getElementById('labels').style.display = 'none'; }, { id, az, dist, h });
const dev = (p, kind) => p.evaluate(x => window.__game.net.send({ type: 'DevAction', kind: x }), kind);
const hold = async (keys, ms, sheet, label) => { for (const c of keys) await k.down(c); await sleep(ms); await snap(sheet, a, label); for (const c of keys) await k.up(c); await sleep(180); };
await b.evaluate(() => { document.querySelector('.help').style.display = 'none'; });
await look(b, Math.PI, 0); await look(a, 0); await sleep(700);

if (want('anim')) {
  await cam(1.2);
  await snap('anim', a, 'idle rifle'); await hold(['KeyW'], 420, 'anim', 'W run'); await hold(['KeyS'], 420, 'anim', 'S backwards'); await cam(Math.PI);
  await hold(['KeyA'], 400, 'anim', 'A strafe (from behind)'); await hold(['KeyD'], 400, 'anim', 'D strafe (from behind)'); await cam(1.2);
  await hold(['ShiftLeft', 'KeyW'], 380, 'anim', 'sprint'); await look(b, 0, 0);
  await k.down('KeyC'); await sleep(350); await snap('anim', a, 'crouch'); await hold(['KeyW'], 350, 'anim', 'crouch walk'); await k.up('KeyC'); await sleep(300);
  await k.press('Space', { delay: 40 }); await sleep(260); await snap('anim', a, 'jump'); await sleep(800);
  await cam(Math.PI, 3.6, 0.7);
  for (const [key, n] of [['KeyQ', 'Q roll left'], ['KeyE', 'E roll right']]) { await k.press(key, { delay: 40 }); await sleep(130); for (let i = 1; i <= 3; i++) await snap('anim', a, `${n} ${i}`); await sleep(1100); }
  await cam(1.2, 2.6);
  await look(b, 0, 0.8); await sleep(400); await snap('anim', a, 'aim up'); await look(b, 0, -0.7); await sleep(400); await snap('anim', a, 'aim down'); await look(b, 0, 0);
  await k.press('Digit2'); await sleep(600); await snap('anim', a, 'pistol'); await k.press('Digit3'); await sleep(600); await snap('anim', a, 'pipe');
  await b.mouse.down(); await sleep(230); await snap('anim', a, 'pipe swing'); await b.mouse.up(); await sleep(500);
  await k.press('Digit1'); await sleep(500); await b.mouse.down(); await sleep(260); await snap('anim', a, 'rifle fire'); await b.mouse.up(); await sleep(100);
  await dev(b, 'ammo'); await sleep(120); await b.mouse.down(); await sleep(60); await b.mouse.up(); await sleep(150); await k.press('KeyR'); await sleep(650); await snap('anim', a, 'reload'); await sleep(1000);
  await tile('anim', 5);
}
if (want('fps')) {
  await dev(b, 'ammo'); await k.press('Digit1'); await look(b, 0.4, 0); await sleep(600); await snap('fps', b, 'rifle hip');
  await b.mouse.down({ button: 'right' }); await sleep(600); await snap('fps', b, 'rifle ADS'); await b.mouse.down(); await sleep(70); await snap('fps', b, 'rifle ADS fire'); await b.mouse.up(); await b.mouse.up({ button: 'right' }); await sleep(300);
  await dev(b, 'ammo'); await sleep(150); await b.mouse.down(); await sleep(50); await b.mouse.up(); await sleep(200); await k.press('KeyR'); await sleep(550); await snap('fps', b, 'reload'); await sleep(1200);
  await k.press('Digit2'); await sleep(700); await snap('fps', b, 'pistol hip'); await b.mouse.down({ button: 'right' }); await sleep(600); await snap('fps', b, 'pistol ADS'); await b.mouse.up({ button: 'right' });
  await k.press('Digit3'); await sleep(700); await snap('fps', b, 'pipe'); await b.mouse.down(); await sleep(160); await snap('fps', b, 'pipe swing'); await b.mouse.up(); await sleep(400);
  await k.press('Digit1'); await k.down('KeyC'); await sleep(600); await snap('fps', b, 'crouch'); await k.up('KeyC'); await sleep(300);
  for (const [key, n] of [['KeyQ', 'roll left'], ['KeyE', 'roll right']]) { await k.press(key, { delay: 40 }); await sleep(170); await snap('fps', b, n); await sleep(1100); }
  await look(b, 0.4, -0.5); await sleep(300); await snap('fps', b, 'look down');
  await tile('fps', 4);
}
if (want('fx')) {
  await k.press('Digit1'); await look(b, 0, 0); await sleep(300); await cam(1.1, 4.2, 0.8);
  await k.press('KeyJ'); for (const t of [120, 350, 600, 700]) { await sleep(t); await snap('fx', a, 'G ragdoll'); }
  await sleep(1400); await snap('fx', a, 'after ragdoll, limb gone'); await hold(['KeyW'], 400, 'fx', 'limb gone, moving');
  await dev(b, 'down'); await sleep(350); await snap('fx', a, 'downed tumble'); await snap('fx', b, 'downed, own view'); await sleep(2000); await snap('fx', a, 'downed crawl'); await snap('fx', b, 'downed crawl, own view');
  const t = await me(b), m = await me(a); await a.evaluate(() => { document.querySelector('.hud').style.display = ''; document.getElementById('labels').style.display = ''; window.__game.cam = null; });
  // Walk the watcher over with real keys, then hold F.
  for (let i = 0; i < 40; i++) { const w = await me(a), dx = t.p[0] - w.p[0], dz = t.p[2] - w.p[2]; if (Math.hypot(dx, dz) < 1.8) break; await look(a, Math.atan2(dx, dz), -0.35); await a.keyboard.down('KeyW'); await sleep(90); } void m;
  await a.keyboard.up('KeyW'); await a.keyboard.down('KeyF'); await sleep(1300); await snap('fx', a, 'reviving, helper view');
  await b.evaluate(c => { window.__game.cam = c; document.querySelector('.hud').style.display = 'none'; }, { id: aid, az: 1.3, dist: 3, h: 0.6 }); await sleep(150); await snap('fx', b, 'reviving, third person');
  await sleep(1500); await a.keyboard.up('KeyF'); await b.evaluate(() => { window.__game.cam = null; document.querySelector('.hud').style.display = ''; }); await sleep(300); await snap('fx', b, 'revived');
  await tile('fx', 4);
}
if (q.errors.length) console.log('ERRORS', q.errors.slice(0, 6)); await q.close(); process.exit(q.errors.length ? 1 : 0);
