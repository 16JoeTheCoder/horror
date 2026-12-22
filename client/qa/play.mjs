// Measured gameplay checks through real key presses: directions, prediction, collisions, animation health.
import { boot, create, join, look, me, sleep, start } from './lib.mjs';

// Pinned to a world whose spawn lanes are clear: elsewhere a crate beside the spawn shortens the measured rolls.
const q = await boot({ seed: 7 }); let failed = false;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  (${info})` : ''}`); if (!ok) failed = true; };
const a = await q.page('Watcher', { w: 640, h: 400 }), b = await q.page('Actor', { w: 640, h: 400 }), k = b.keyboard;
await join(b, await create(a)); await start([a, b]); await look(b, 0); await sleep(500);
const id = await b.evaluate(() => window.__game.me), r = v => +v.toFixed(2);

/** Worst animation values seen by the other player since the last call. */
await a.evaluate(id => {
  const g = window.__game, T = g.THREE, w = window.anim = { nan: 0, sink: 0, ik: 0, frames: 0, jump: 0 }, v = new T.Vector3(), h = new T.Vector3(); let last = null;
  const f = () => {
    const av = g.avatars.get(id), c = av.ctrl; w.frames++;
    for (const b of Object.values(c.bones)) if (!Number.isFinite(b.quaternion.x + b.quaternion.w + b.position.y)) w.nan++;
    if (av.root.visible) {
      const y = av.holder.position.y; let low = 9;
      for (const n of ['foot_l', 'foot_r', 'head', 'hand_l', 'hand_r', 'hips']) low = Math.min(low, c.bones[n].getWorldPosition(v).y - y); w.sink = Math.min(w.sink, low);
      if (c.weapon && c.ikWeight > 0.999) { c.weapon.getObjectByName('leftHandGrip').getWorldPosition(v); w.ik = Math.max(w.ik, h.set(-0.032, -0.085, 0).applyMatrix4(c.bones.hand_l.matrixWorld).distanceTo(v)); }
      const p = av.holder.position; if (last) w.jump = Math.max(w.jump, p.distanceTo(last)); last = p.clone();
    }
    requestAnimationFrame(f);
  }; f();
}, id);
/** Displacement in the player's own screen axes: right and forward. */
async function drive(keys, ms, yaw = 0) {
  await look(b, yaw); await sleep(250); const s = await me(b); for (const c of keys) await k.down(c); await sleep(ms); for (const c of keys) await k.up(c); await sleep(250); const e = await me(b);
  const dx = e.p[0] - s.p[0], dz = e.p[2] - s.p[2]; return { right: r(-dx * Math.cos(yaw) + dz * Math.sin(yaw)), fwd: r(dx * Math.sin(yaw) + dz * Math.cos(yaw)) };
}
const seen = async () => b.evaluate(() => { const g = window.__game, c = g.camera, v = new g.THREE.Vector3(1, 0, 0).applyQuaternion(c.quaternion); return [v.x, v.z]; });

const [rx, rz] = await seen(); check('camera right agrees with movement right', rx < -0.99 && Math.abs(rz) < 0.05, `${r(rx)}, ${r(rz)}`);
const A = await drive(['KeyA'], 500), D = await drive(['KeyD'], 500);
check('A goes left', A.right < -1.5 && Math.abs(A.fwd) < 0.15, JSON.stringify(A)); check('D goes right', D.right > 1.5 && Math.abs(D.fwd) < 0.15, JSON.stringify(D));
check('A and D cover the same distance', Math.abs(A.right + D.right) < 0.45, `${A.right} / ${D.right}`);
const AD = await drive(['KeyA', 'KeyD'], 400); check('A + D cancel', Math.hypot(AD.right, AD.fwd) < 0.1, JSON.stringify(AD));
const W = await drive(['KeyW'], 500), S = await drive(['KeyS'], 500); check('W forward, S back', W.fwd > 1.5 && S.fwd < -1.5, `${W.fwd} / ${S.fwd}`);
const WD = await drive(['KeyW', 'KeyD'], 500); await drive(['KeyS', 'KeyA'], 500); check('W + D is a normalised diagonal', WD.fwd > 1 && WD.right > 1 && Math.hypot(WD.fwd, WD.right) < 3, JSON.stringify(WD));
const turned = await drive(['KeyD'], 500, Math.PI / 2); await drive(['KeyA'], 500, Math.PI / 2); check('D still goes right after turning 90 degrees', turned.right > 1.5 && Math.abs(turned.fwd) < 0.15, JSON.stringify(turned));

for (const [n, keys, sign] of [['Q rolls left', ['KeyQ'], -1], ['E rolls right', ['KeyE'], 1], ['double-tap A rolls left', ['KeyA', 'KeyA'], -1], ['double-tap D rolls right', ['KeyD', 'KeyD'], 1]]) {
  await look(b, 0); await sleep(700); const s = await me(b); for (const c of keys) { await k.press(c, { delay: 45 }); await sleep(45); } await sleep(150);
  const mid = await me(b), clip = await a.evaluate(i => window.__game.avatars.get(i).ctrl.fullName, id); await sleep(700); const e = await me(b), right = r(-(e.p[0] - s.p[0]));
  check(n, right * sign > 3.4 && right * sign < 5.8, `${right} m`); check(`  crouched, watcher sees roll_${sign < 0 ? 'left' : 'right'}`, mid.height === 1.15 && clip === `roll_${sign < 0 ? 'left' : 'right'}`, `${mid.height}, ${clip}`);
}
await k.down('KeyC'); await sleep(300); const cr = await me(b); await k.up('KeyC'); await sleep(300); const up = await me(b); check('C crouches, release stands', cr.height === 1.15 && up.height === 1.8, `${cr.height} / ${up.height}`);
const y0 = (await me(b)).p[1]; await k.press('Space', { delay: 40 }); await sleep(250); const y1 = (await me(b)).p[1]; await sleep(700); check('jump rises and lands', y1 - y0 > 0.6 && Math.abs((await me(b)).p[1] - y0) < 0.3, r(y1 - y0));

// Collisions as the client predicts them: run at a tree and at a crate.
const target = await b.evaluate(() => { const g = window.__game, m = g.snap.players.find(p => p.id === g.me).p, t = g.phys.shape.trees.map(t => ({ x: t.p[0], z: t.p[2], r: t.r, d: Math.hypot(t.p[0] - m[0], t.p[2] - m[2]) })).sort((a, b) => a.d - b.d)[0]; return t; });
let gap = 9; for (let i = 0; i < 45; i++) { const s = await b.evaluate(() => { const c = window.__game.fps.pred.cur; return [c.x, c.z]; }); const d = Math.hypot(target.x - s[0], target.z - s[1]); gap = Math.min(gap, d - target.r - 0.35); if (d < target.r + 0.5 && i > 25) break; await look(b, Math.atan2(target.x - s[0], target.z - s[1])); await k.down('ShiftLeft'); await k.down('KeyW'); await sleep(90); }
await k.up('KeyW'); await k.up('ShiftLeft'); check('running into a tree stops at the bark', gap > -0.04 && gap < 0.3, `closest gap ${r(gap)} m`);

// Prediction quality over a messy 6 s of play.
await b.evaluate(() => { Object.assign(window.__game.fps.pred.stats, { corrections: 0, snaps: 0, worst: 0, snapshots: 0 }); });
for (let i = 0; i < 12; i++) { await look(b, i * 0.9); const c = ['KeyW', 'KeyA', 'KeyD', 'KeyS'][i % 4]; await k.down(c); if (i % 3 === 0) await k.down('ShiftLeft'); await sleep(260); if (i % 4 === 1) await k.press('KeyE'); if (i % 5 === 2) await k.press('Space'); await sleep(240); await k.up(c); await k.up('ShiftLeft'); }
const st = await b.evaluate(() => ({ ...window.__game.fps.pred.stats })); check('prediction matches the server', st.snaps === 0 && st.worst < 0.25 && st.corrections < st.snapshots * 0.15, `${st.corrections} corrections in ${st.snapshots} snapshots, worst ${r(st.worst)} m, ${st.snaps} snaps`);

// Ragdoll sanity: finite, speed-limited, above ground, and it ends.
await k.press('KeyJ'); await sleep(300);
let maxV = 0, maxW = 0, low = 9, spread = 0, n = 0; for (let i = 0; i < 20; i++) { const v = await a.evaluate(() => { const g = window.__game, d = [...g.active.values()][0]?.d; if (!d || !d.limbs.length) return null; const h = d.limbs[0].body.translation(); return d.limbs.map(l => { const t = l.body.translation(), v = l.body.linvel(), w = l.body.angvel(); return [Math.hypot(v.x, v.y, v.z), Math.hypot(w.x, w.y, w.z), t.y, Math.hypot(t.x - h.x, t.y - h.y, t.z - h.z)]; }); }); if (v) { n++; for (const l of v) { maxV = Math.max(maxV, l[0]); maxW = Math.max(maxW, l[1]); low = Math.min(low, l[2]); spread = Math.max(spread, l[3]); } } await sleep(80); }
check('ragdoll stays together and speed-limited', n > 5 && maxV <= 14.1 && maxW <= 12.1 && low > -0.3 && spread < 1.5, `v ${r(maxV)} w ${r(maxW)} low ${r(low)} reach ${r(spread)}`);
await sleep(1500); check('avatar returns after the ragdoll', await a.evaluate(i => window.__game.avatars.get(i).root.visible, id)); await b.evaluate(() => window.__game.net.send({ type: 'DevAction', kind: 'heal' })); await sleep(300);
for (const c of ['Digit2', 'Digit3', 'Digit1']) { await k.press(c); await sleep(450); } await b.mouse.down(); await sleep(400); await b.mouse.up(); await k.press('KeyR'); await sleep(1700);
const w = await a.evaluate(() => window.anim); check('animation health', w.nan === 0 && w.sink > -0.05 && w.ik < 0.03 && w.jump < 1.2, `NaN ${w.nan}, lowest joint ${r(w.sink)} m, left-hand IK error ${r(w.ik)} m, biggest step ${r(w.jump)} m, ${w.frames} frames`);

// Reload the page mid-match: same slot, same room.
await b.reload(); await b.waitForFunction(() => window.__game); await b.fill('[data-qa=name]', 'Actor'); await b.click('[data-qa=join]'); await b.waitForFunction(() => window.__game.mode === 'playing', null, { timeout: 8000 }).catch(() => undefined);
check('page reload rejoins as the same player', await b.evaluate(i => window.__game.me === i && window.__game.snap.players.length === 2, id)); const again = await drive(['KeyW'], 400); check('  and can move again', Math.hypot(again.fwd, again.right) > 0.5, JSON.stringify(again));
check('zero console errors', q.errors.length === 0, q.errors.slice(0, 4).join(' | ')); await q.close(); process.exit(failed ? 1 : 0);
