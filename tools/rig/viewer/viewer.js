import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CharacterAnimController, CHOP_JOINTS } from '../../../client/src/entities/CharacterAnimController.ts';
import { ASSETS } from './assets.js';
import { applySkin, SKINS, preloadSkins } from './skins.js';

const $ = s => document.querySelector(s);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1b2029); scene.fog = new THREE.Fog(0x1b2029, 12, 30);
const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 100); cam.position.set(2.6, 1.6, 3.4);
const orbit = new OrbitControls(cam, renderer.domElement); orbit.target.set(0, 0.95, 0); orbit.update();
scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x2a2420, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(3, 6, 4); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 }); scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x2c323d, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(40, 80, 0x55607a, 0x3a4252); grid.position.y = 0.001; scene.add(grid);

const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
const loader = new GLTFLoader();
const parse = s => new Promise((res, rej) => loader.parse(b64(s), '', res, rej));
const [rig, ...wg] = await Promise.all([parse(ASSETS.master_rig), parse(ASSETS.ar_rust), parse(ASSETS.pistol_silenced), parse(ASSETS.melee_pipe)]);
await preloadSkins();
const WEAP = { rifle: wg[0].scene, pistol: wg[1].scene, melee: wg[2].scene };
const shadows = o => o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });

function makeChar(x = 0) {
  const r = SkeletonUtils.clone(rig.scene); r.position.x = x; shadows(r); scene.add(r);
  const c = new CharacterAnimController(r, rig.animations, scene);
  const weapons = Object.fromEntries(Object.entries(WEAP).map(([k, v]) => { const w = v.clone(true); shadows(w); return [k, w]; }));
  return { r, c, weapons };
}
const main = makeChar(0);
const C = main.c;
C.setStance('rifle', main.weapons.rifle);

// ---- overlays ----
const skel = new THREE.SkeletonHelper(main.r); skel.visible = false; scene.add(skel);
skel.material.depthTest = false; skel.material.linewidth = 2;
const capMat = new THREE.MeshBasicMaterial({ color: 0x46d1ff, transparent: true, opacity: 0.16, depthWrite: false });
const capWire = new THREE.MeshBasicMaterial({ color: 0x46d1ff, wireframe: true, transparent: true, opacity: 0.35 });
const capsule = new THREE.Group(); scene.add(capsule); capsule.visible = false;
const R = 0.32;
function setCapsule(h) {
  capsule.clear();
  const g = new THREE.CapsuleGeometry(R, h - 2 * R, 6, 16);
  const m1 = new THREE.Mesh(g, capMat), m2 = new THREE.Mesh(g, capWire);
  m1.position.y = m2.position.y = h / 2; capsule.add(m1, m2); capsule.userData.h = h;
}
setCapsule(1.8);
const gizmos = [];
for (const w of Object.values(main.weapons)) {
  const g = w.getObjectByName('leftHandGrip');
  const giz = new THREE.Group(); giz.add(new THREE.AxesHelper(0.08), new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshBasicMaterial({ color: 0x00ff88, depthTest: false })));
  giz.visible = false; giz.renderOrder = 10; g.add(giz); gizmos.push(giz);
}

// ---- state ----
const S = { speed: 1, paused: false, crouch: false, move: 'idle', stance: 'rifle', step: 0, clones: [], soloName: null, soloT: 0, skin: 'none' };
function loco() {
  const m = S.move, c = S.crouch;
  const name = m === 'idle' ? (c ? 'crouch_idle' : 'idle') : m === 'walk' ? (c ? 'crouch_walk' : 'walk') : (c ? 'crouch_walk' : 'run');
  C.resumeLoco = name; if (!C.locomotion.startsWith('jump')) C.setLocomotion(name);
  setCapsule(c ? 1.15 : 1.8);
}
window.QA = {
  C, scene, cam, orbit, S,
  setMove(m) { S.move = m; loco(); }, crouch(on) { S.crouch = on; loco(); },
  stance(s) { S.stance = s; C.setStance(s, main.weapons[s] || null); },
  pitch(d) { C.setAimPitchDeg(d); $('#pitch').value = d; $('#pv').textContent = d + '°'; },
  fire: () => C.fire(), reload: () => C.reload(), jam: on => C.jam(on), melee: () => C.melee(),
  roll: d => C.roll(d), jump: () => C.jump(), full: n => C.setFullBody(n, true),
  chop: j => C.chop(j), reset: () => { C.reset(); QA.stance(S.stance); loco(); },
  overlays(o) { if ('skeleton' in o) skel.visible = o.skeleton; if ('capsule' in o) capsule.visible = o.capsule; if ('grip' in o) gizmos.forEach(g => g.visible = o.grip); },
  solo(name, t = 0) { S.soloName = name; S.soloT = t; C.solo(name, t); if (name) { C.weapon && C.weapon.removeFromParent(); const st = { hold_pistol: 'pistol', hold_melee: 'melee', melee_swing: 'melee' }[name] || (/hold_rifle|fire|reload|jam/.test(name) ? 'rifle' : null); if (st) C.attachWeapon(main.weapons[st]); } else QA.stance(S.stance); },
  advance(sec) { tick(sec); render(); }, pause(p) { S.paused = p; },
  spawnClones, skin: s => setSkin(s), view,
};
function view(name) {
  const t = { front: [0, 1.2, 4.2, 0, 0.95, 0], side: [4.2, 1.2, 0, 0, 0.95, 0], back: [0, 1.6, -3.6, 0, 1.1, 0], three: [2.6, 1.6, 3.4, 0, 0.95, 0],
    low: [2.4, 0.35, 2.6, 0, 0.45, 0], line: [0, 2.6, 9.5, 0, 0.9, 0], fps: [0.05, 1.68, -0.02, 0.05, 1.55, 3], top: [0.01, 4.5, 0.5, 0, 0.5, 0], close: [1.7, 1.45, 0.55, 0, 1.3, 0.25], closef: [-0.5, 1.45, 1.9, -0.05, 1.3, 0.2] }[name];
  cam.position.set(t[0], t[1], t[2]); orbit.target.set(t[3], t[4], t[5]); orbit.update();
}
// ---- clones ----
function spawnClones() {
  for (const k of S.clones) { k.c.reset(); k.r.removeFromParent(); } S.clones = [];
  const plan = [['run', 'rifle', 0], ['crouch_walk', 'pistol', 20], ['walk', 'melee', -30], ['idle', 'rifle', 45], ['run', 'pistol', -10]];
  plan.forEach(([l, s, p], i) => {
    const k = makeChar((i - 2) * 1.3); if (S.skin !== 'none') applySkin(k.r, S.skin); k.r.position.z = -2.2; k.c.setStance(s, k.weapons[s]); k.c.setLocomotion(l, true); k.c.setAimPitchDeg(p);
    k.c.mixer.update(i * 0.37); S.clones.push(k);
  });
  S.clones[1].c.chop('forearm_l'); S.clones[3].c.chop('thigh_r');
  S.clones[2].c.melee();
}
function setSkin(name) { S.skin = name; applySkin(main.r, name); for (const k of S.clones) applySkin(k.r, name); }

// ---- UI ----
const ui = $('#ui');
const btn = (parent, label, fn, title) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; if (title) b.title = title; parent.appendChild(b); return b; };
const row = (title) => { const d = document.createElement('div'); d.className = 'row'; d.innerHTML = `<label>${title}</label>`; ui.appendChild(d); return d; };
let r = row('Move'); ['idle', 'walk', 'run'].forEach(m => btn(r, m, () => QA.setMove(m))); btn(r, 'crouch', () => QA.crouch(!S.crouch));
r = row('Weapon'); ['rifle', 'pistol', 'melee', 'none'].forEach(s => btn(r, s, () => QA.stance(s)));
r = row('Action'); btn(r, 'fire', QA.fire); btn(r, 'reload', QA.reload); btn(r, 'jam', () => QA.jam(C.upperOneShot !== 'jam_panic')); btn(r, 'melee', QA.melee);
btn(r, 'jump', QA.jump); btn(r, 'roll Q', () => QA.roll('left')); btn(r, 'roll E', () => QA.roll('right'));
r = row('Full body'); btn(r, 'revive', () => QA.full('revive_kneel')); btn(r, 'downed', () => QA.full('downed_crawl')); btn(r, 'stand', () => QA.full(null));
r = row('Aim pitch'); r.insertAdjacentHTML('beforeend', '<input id=pitch type=range min=-70 max=70 value=0><span id=pv>0°</span>');
$('#pitch').oninput = e => QA.pitch(+e.target.value);
r = row('Chop'); CHOP_JOINTS.forEach(j => btn(r, j.replace('upperArm', 'uArm').replace('forearm', 'fArm'), () => QA.chop(j))); btn(r, 'reset', QA.reset);
r = row('Speed'); [0.1, 0.25, 0.5, 1].forEach(s => btn(r, s + 'x', () => S.speed = s)); btn(r, '⏯', () => S.paused = !S.paused); btn(r, '+1f', () => { S.step++; });
r = row('Overlay'); btn(r, 'skeleton', () => QA.overlays({ skeleton: !skel.visible })); btn(r, 'capsule', () => QA.overlays({ capsule: !capsule.visible })); btn(r, 'grip', () => QA.overlays({ grip: !gizmos[0].visible }));
btn(r, '5 clones', spawnClones);
r = row('Skin'); ['none', ...Object.keys(SKINS)].forEach(s => btn(r, s, () => setSkin(s)));
r = row('Clip'); r.insertAdjacentHTML('beforeend', `<select id=solo><option value="">(live controller)</option>${rig.animations.map(a => `<option>${a.name}</option>`).join('')}</select><input id=st type=range min=0 max=1 step=0.001 value=0 style="width:110px"><span id=stv></span>`);
$('#solo').onchange = e => QA.solo(e.target.value || null, 0);
$('#st').oninput = e => { if (S.soloName) { const d = C.clips[S.soloName].duration; QA.solo(S.soloName, +e.target.value * d); } };
r = row('Camera'); ['three', 'front', 'side', 'back', 'low', 'fps', 'line'].forEach(v => btn(r, v, () => view(v)));
const info = $('#info');
addEventListener('keydown', e => { if (e.key === 'q') QA.roll('left'); if (e.key === 'e') QA.roll('right'); if (e.key === ' ') QA.jump(); if (e.key === 'f') QA.fire(); if (e.key === 'r') QA.reload(); });

// ---- loop ----
let tris = 0; main.r.traverse(o => { if (o.isMesh && !o.parent.name.startsWith('stump_')) tris += o.geometry.index ? o.geometry.index.count / 3 : 0; });
function tick(dt) {
  if (S.soloName) { C.solo(S.soloName, S.soloT); }
  else C.update(dt);
  for (const k of S.clones) k.c.update(dt);
  capsule.position.copy(main.r.position);
}
function render() {
  const w = innerWidth, h = innerHeight; if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio())) { renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  renderer.render(scene, cam);
  const st = S.soloName ? `solo ${S.soloName} @ ${S.soloT.toFixed(3)}s` : `${C.locomotion} | ${C.stance}${C.upperOneShot ? ' + ' + C.upperOneShot : ''} | ik ${C.ikWeight.toFixed(2)} | pitch ${(C.aimPitch * 57.3).toFixed(0)}°`;
  info.textContent = `${st} | speed ${S.speed}x${S.paused ? ' (paused)' : ''} | rig ${tris} tris`;
}
let last = performance.now();
if (!navigator.webdriver) renderer.setAnimationLoop(() => {
  const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!S.paused) tick(dt * S.speed); else if (S.step) { tick((1 / 60) * S.speed); S.step = 0; }
  render();
});
// ---- automated glitch metrics (used by the QA harness) ----
const _b = new THREE.Box3(), _bb = new THREE.Box3(), _p = new THREE.Vector3(), _p2 = new THREE.Vector3();
QA.metrics = (k = main) => {
  const c = k.c, r = k.r; r.updateMatrixWorld(true);
  let minY = 9, nan = 0; _bb.makeEmpty();
  r.traverseVisible(o => { if (o.isMesh && !(c.weapon && isChildOf(o, c.weapon))) { _b.setFromObject(o); minY = Math.min(minY, _b.min.y); _bb.union(_b); } });
  for (const b of Object.values(c.bones)) if (b.isBone && !Number.isFinite(b.quaternion.x + b.position.y)) nan++;
  let ikErr = 0;
  if (c.weapon && c.ikWeight > 0.999) {
    const g = c.weapon.getObjectByName('leftHandGrip').getWorldPosition(_p);
    const h = c.bones.hand_l; const hp = new THREE.Vector3(-0.032, -0.085, 0).applyMatrix4(h.matrixWorld);
    ikErr = hp.distanceTo(g);
  }
  const hips = c.bones.hips.getWorldPosition(_p2).sub(r.position);
  const rad = Math.max(..._bb.isEmpty() ? [0] : [Math.abs(_bb.min.x - r.position.x), Math.abs(_bb.max.x - r.position.x), Math.abs(_bb.min.z - r.position.z), Math.abs(_bb.max.z - r.position.z)]);
  return { minY, nan, ikErr, hipsXZ: Math.hypot(hips.x, hips.z), hipsY: hips.y, top: _bb.max.y, rad };
};
const isChildOf = (o, p) => { for (let x = o; x; x = x.parent) if (x === p) return true; return false; };
QA.run = (script, fps = 60) => {   // script: [[seconds, 'js']] ; returns worst metrics per segment
  const out = [];
  for (const [sec, js] of script) {
    if (js) (0, eval)(js);
    const w = { minY: 9, nan: 0, ikErr: 0, hipsXZ: 0, top: 0, rad: 0, label: js };
    for (let i = 0; i < Math.round(sec * fps); i++) {
      tick(1 / fps); const m = QA.metrics();
      w.minY = Math.min(w.minY, m.minY); w.nan += m.nan; w.ikErr = Math.max(w.ikErr, m.ikErr); w.hipsXZ = Math.max(w.hipsXZ, m.hipsXZ); w.top = Math.max(w.top, m.top); w.rad = Math.max(w.rad, m.rad);
      for (const k of S.clones) { const mc = QA.metrics(k); w.minY = Math.min(w.minY, mc.minY); w.nan += mc.nan; }
    }
    for (const k in w) if (typeof w[k] === 'number') w[k] = +w[k].toFixed(3);
    out.push(w);
  }
  render(); return out;
};
window.QA_ready = true; render();
