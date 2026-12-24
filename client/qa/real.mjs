// No QA hooks: pointer lock, mouse look and the resume overlay as a player gets them. Plus a full six-player lobby.
import { boot, out, sleep } from './lib.mjs';
const q = await boot(); let failed = false;
const check = (n, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info !== '' ? `  (${info})` : ''}`); if (!ok) failed = true; };
const names = ['Paul', 'Kyle', 'Toby', 'Marco', 'Chad', 'Dee'], pages = []; let code = '';
for (const n of names) {
  const p = await q.page(n, { hooks: false, w: n === 'Paul' ? 1280 : 480, h: n === 'Paul' ? 720 : 360 }); pages.push(p);
  if (!code) { await p.click('[data-qa=create]'); await p.waitForSelector('[data-qa=roomcode]:not(:empty)', { state: 'visible' }); code = await p.textContent('[data-qa=roomcode]'); }
  else { await p.fill('[data-qa=code]', code); await p.click('[data-qa=join]'); await p.waitForSelector('[data-qa=ready]', { state: 'visible' }); if (n !== 'Marco') await p.click('[data-qa=ready]'); }
}
const [a] = pages; await sleep(3000); await a.screenshot({ path: `${out}/lobby_full.png` });
check('every character is taken', await a.evaluate(() => [...document.querySelectorAll('.pick button')].filter(b => b.disabled).length === 5));
const late = await q.page('Late', { hooks: false, w: 900, h: 600 }); await late.fill('[data-qa=code]', code); await late.click('[data-qa=join]'); await sleep(600);
check('seventh player gets a clear message', /six players/.test(await late.textContent('.err')), await late.textContent('.err')); await late.screenshot({ path: `${out}/menu_error.png` });
await a.click('[data-qa=start]'); await a.waitForSelector('.hud', { state: 'visible' }); await sleep(1500);
check('START MATCH locks the pointer for the host', await a.evaluate(() => document.pointerLockElement?.id === 'view'));
check('guests get the click-to-play overlay', await pages[1].isVisible('.resume')); await pages[1].screenshot({ path: `${out}/resume.png` });
await pages[1].click('.resume'); await sleep(500); check('clicking it locks and hides it', await pages[1].evaluate(() => document.pointerLockElement?.id === 'view' && document.querySelector('.resume').hidden));
await a.screenshot({ path: `${out}/real_1.png` }); await a.mouse.move(640, 360); for (let i = 1; i <= 20; i++) await a.mouse.move(640 + i * 20, 360 - i * 3); await sleep(400); await a.screenshot({ path: `${out}/real_2_after_mouse_right.png` });
await a.keyboard.down('KeyW'); await sleep(900); await a.keyboard.up('KeyW'); await a.mouse.down(); await sleep(350); await a.mouse.up(); await sleep(150); await a.screenshot({ path: `${out}/real_3_walked_and_fired.png` });
const mag = +(await a.textContent('.ammo b')); check('firing spends ammo', mag < 24, mag);
check('zero console errors', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close(); process.exit(failed ? 1 : 0);
