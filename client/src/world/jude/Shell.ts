// The building of St. Jude in a handful of draw calls: one merged mesh per wing. Every wall stands on the face of its collider
// (rooms.ts); boilers, desk, furnace and the like fill theirs, and what sticks out further hangs above every head (fixtures.ts).
// What moves is drawn apart: crank wheels, two levers, the hatch and the grate of the booth.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CUE, type BreakableSnap, type WatchSnap } from '../../../../shared/protocol';
import { SLAM_AFTER } from '../../audio/StJude';
import { judeMaterial } from '../../textures/kit';
import { paneMaterial } from '../Breakables';
import { Mold } from '../Mold';
import { DARK, STEEL, type Plan } from './plan';
import { at, CHROME, IRON, L, lathe, times, V } from './make';
import { fixtures, screenPose } from './fixtures';
import { floors, walls } from './rooms';
import { below } from './Sight';
import { shine, Site } from './Site';

const BREACH_SEC = 3.5, _m = new THREE.Matrix4(), _r = new THREE.Matrix4();
interface Turn { id: number; at: THREE.Matrix4; k: number; to: number }

/** Walls, floors, ceilings, frames, stairs, catwalk, cranks, the desk's body and the booth glass. */
export class Shell {
  readonly root = new THREE.Group();
  /** Where the two pictures go: two planes on the desk, 16:9, uv 0..1. `Cctv` swaps in their material. */
  readonly screens: THREE.Mesh[] = [];
  private own: { dispose(): void }[] = []; private crack!: THREE.InstancedBufferAttribute; private slams: { pane: number; t: number }[] = [];
  private wheels: Turn[] = []; private levers: Turn[] = []; private wheelMesh!: THREE.InstancedMesh; private leverMesh!: THREE.InstancedMesh;
  /** The way up out of the dumbwaiter and the one down out of the vent. `t` = seconds it still rattles. */
  private holes: { mesh: THREE.Mesh; home: THREE.Matrix4; t: number; on: boolean }[] = []; private t = 0;

  constructor(readonly plan: Plan) {
    const site = new Site(plan); walls(site); floors(site); fixtures(site); this.root.name = 'jude_shell'; this.root.matrixAutoUpdate = false; this.cranks(site); // their plates belong to the walls, so before those are finished
    for (const [wing, parts] of site.finish()) { const g = mergeGeometries(parts)!; for (const p of parts) p.dispose(); this.add(g, `jude_${wing}`); }
    // The basement shows from the head of its stairs, the outside of the house on no screen.
    // The range is put back after the draw: whoever draws the mesh without asking first (a shadow pass would) gets all of it.
    const only = (name: string, f: (eye: THREE.PerspectiveCamera) => boolean) => { const o = this.root.getObjectByName(name) as THREE.Mesh | undefined; if (o) { o.onBeforeRender = (_r, _s, eye) => o.geometry.setDrawRange(0, f(eye as THREE.PerspectiveCamera) ? Infinity : 0); o.onAfterRender = () => o.geometry.setDrawRange(0, Infinity); } };
    only('jude_deep', e => below(e.position)); only('jude_yard', e => e.far > 60);
    this.panes(); this.hatches(site);
    const dark = new THREE.MeshBasicMaterial({ name: 'screen_off', color: 0x050807 }), flat = new THREE.PlaneGeometry(1.12, 0.63); this.own.push(dark, flat);
    for (const e of [0, 1] as const) { const s = new THREE.Mesh(flat, dark); s.name = `screen_${'ab'[e]}`; s.applyMatrix4(screenPose(plan, e).multiply(at(0, 0, 0.004))); this.root.add(s); this.screens.push(s); }
  }
  private add(g: THREE.BufferGeometry, name: string) { g.computeBoundingSphere(); const o = new THREE.Mesh(g, judeMaterial()); o.name = name; o.receiveShadow = true; o.matrixAutoUpdate = false; this.root.add(o); this.own.push(g); return o; }

  /** Eight of armoured glass in all: six round the booth, by their side of it, and the fronts of the two cabinets. */
  private panes() {
    const list: { m: THREE.Matrix4; x: number; y: number }[] = [];
    for (let k = 0; k < 8; k++) { const l = this.plan.one(`pane_${k}`); if (l) list[k] = { m: at(l.p[0], l.p[1], l.p[2], l.yaw), x: 2.94, y: 1.13 }; }
    for (const l of this.plan.all('cabinet')) list.push({ m: at(l.p[0], 1.02, l.p[2], l.yaw).multiply(at(0, 0, 0.285)), x: 1.06, y: 0.9 });
    const g = new THREE.PlaneGeometry(2, 2), n = list.length, half = new THREE.InstancedBufferAttribute(new Float32Array(n * 2).fill(0.5), 2), mat = paneMaterial(); g.deleteAttribute('uv');
    this.crack = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('aCrack', this.crack); g.setAttribute('aHalf', half);
    const o = new THREE.InstancedMesh(g, mat, n); o.name = 'jude_glass'; o.renderOrder = 2; o.matrixAutoUpdate = false; for (let i = 0; i < n; i++) { const p = list[i]; o.setMatrixAt(i, p ? _m.copy(p.m).scale(V(p.x, p.y, 1)) : _m.makeScale(0, 0, 0)); if (p) half.setXY(i, p.x, p.y); this.crack.setXYZW(i, 0, 0, 0, i * 0.37 % 1); }
    o.computeBoundingSphere(); this.root.add(o); this.own.push(g, mat, o);
  }
  private turning(site: Site, name: string, g: THREE.BufferGeometry, list: Turn[]) {
    const lamp = new Float32Array(list.length * 3), flood = new Uint8Array(list.length * 4), p = V(), o = V(), m = new THREE.InstancedMesh(g, judeMaterial(), Math.max(1, list.length)); m.count = list.length; m.name = name; m.matrixAutoUpdate = false; m.receiveShadow = true;
    list.forEach((t, i) => { p.setFromMatrixPosition(t.at); shine(this.plan, p, null, this.plan.roomAt(p.x, p.y, p.z, 0.3), o).toArray(lamp, i * 3); site.sight.floods(p.addScaledVector(o.setFromMatrixColumn(t.at, 2), 0.12), null, flood, i * 4); m.setMatrixAt(i, t.at); m.setColorAt(i, new THREE.Color(1, 1, 1)); });
    g.setAttribute('aLampI', new THREE.InstancedBufferAttribute(lamp, 3)); g.setAttribute('aFloodI', new THREE.InstancedBufferAttribute(flood, 4, true)); m.computeBoundingSphere(); this.root.add(m); this.own.push(g, m); return m;
  }
  /** The rim turns, the bracket behind it belongs to the wall. A lever swings down and springs back. */
  private cranks(site: Site) {
    const wheel = new Mold(), lever = new Mold(), red = L('metal', 0.52, 0.09, 0.06, 0.3), flat = { open: 0 };
    const ring = (r: number, t: number, n: number, k: typeof red) => wheel.sheet(n, 5, (u, v, p) => { const a = -u * Math.PI * 2, b = v * Math.PI * 2, q = r + Math.cos(b) * t; p.set(Math.cos(a) * q, Math.sin(a) * q, 0.12 + Math.sin(b) * t); }, k, undefined, true);
    ring(0.24, 0.018, 20, red); for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; wheel.beam(V(0, 0, 0.12), V(Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0.12), 0.026, 0.014, V(0, 0, 1), red); }
    lathe(wheel, at(0, 0, 0, 0, Math.PI / 2), [[0.03, 0], [0.03, 0.13], [0.045, 0.13], [0.045, 0.16], [0, 0.165]], 8, IRON, { smooth: false }); lathe(wheel, at(0.24, 0, 0.12, 0, Math.PI / 2), [[0.014, 0], [0.018, 0.13], [0, 0.14]], 6, CHROME);
    lever.beam(V(0, 0, 0.07), V(0, 0.52, 0.16), 0.045, 0.03, V(0, 0, 1), STEEL); lathe(lever, at(0, 0.5, 0.155), [[0, -0.02], [0.035, 0], [0.04, 0.09], [0.03, 0.14], [0, 0.155]], 8, red); lathe(lever, at(-0.06, 0, 0.06, 0, 0, -Math.PI / 2), [[0.05, 0], [0.05, 0.12]], 8, IRON);
    const done = (m: Mold) => m.finish((_p, _n, o) => { o.open = flat.open; });
    for (const t of site.w.interacts) {
      if (t.kind !== 'crank') continue; const swings = t.key === 'lever' || t.key === 'release', back = site.wallBehind(t.p, t.yaw), base = at(t.p[0], t.p[1], t.p[2], t.yaw).multiply(at(0, 0, -back)), u: Turn = { id: t.id, at: base, k: 0, to: 0 }; (swings ? this.levers : this.wheels).push(u);
      const m = site.mold(site.wingAt(t.p[0], t.p[1], t.p[2])), k = times(DARK, 1.4); if (swings) { for (const x of [-0.11, 0.11]) m.box(base.clone().multiply(at(x, 0.05, 0.04)), 0.025, 0.24, 0.04, k); m.box(base.clone().multiply(at(0, 0.05, 0.008)), 0.18, 0.34, 0.008, L('caution', 1, 0.9, 0.5)); } else { m.box(base.clone().multiply(at(0, 0, 0.02)), 0.13, 0.13, 0.02, k); m.box(base.clone().multiply(at(0, 0, 0.012)), 0.34, 0.34, 0.012, L('metal', 0.40, 0.40, 0.36)); }
    }
    this.wheelMesh = this.turning(site, 'jude_wheels', done(wheel), this.wheels); this.leverMesh = this.turning(site, 'jude_levers', done(lever), this.levers);
  }
  private hatches(site: Site) {
    const make = (key: string, home: THREE.Matrix4, f: (m: Mold) => void) => {
      const m = new Mold(); f(m); const p = V().setFromMatrixPosition(home), room = this.plan.roomAt(p.x, p.y, p.z, 0.1), lamp = shine(this.plan, p, null, room, V()), g = m.finish((_p, _n, o) => { o.open = 0; o.lamp.copy(lamp); }), mesh = this.add(g, `jude_${key}`); mesh.matrix.copy(home); this.holes.push({ mesh, home, t: 0, on: false });
    };
    const d = this.plan.one('dumbwaiter'), v = this.plan.one('vent'), k = L('metal', 0.42, 0.40, 0.36), rust = L('metal', 0.36, 0.20, 0.13);
    if (d) { const base = at(d.p[0], d.p[1] + 0.47, d.p[2], d.yaw), back = site.wallBehind([d.p[0], d.p[1] + 0.47, d.p[2]], d.yaw); make('hatch', base.multiply(at(0, 0, 0.02 - back)), m => {
      m.box(at(0, 0, 0.015), 0.36, 0.36, 0.015, k); for (const y of [-0.3, 0.3]) m.box(at(0, y, 0.036), 0.34, 0.03, 0.008, rust); m.box(at(0, -0.16, 0.07), 0.12, 0.014, 0.012, CHROME); for (const x of [-0.11, 0.11]) m.box(at(x, -0.16, 0.045), 0.012, 0.012, 0.022, CHROME); for (const x of [-0.355, 0.355]) for (const y of [-0.2, 0.2]) m.box(at(x, y, 0.03), 0.02, 0.05, 0.018, rust); m.box(at(0, 0.12, 0.032), 0.13, 0.05, 0.003, L('caution', 0.9, 0.8, 0.45)); }); }
    if (v) make('grate', at(v.p[0], 6.17, v.p[2]), m => { for (const e of [-1, 1]) { m.box(at(e * 0.4, 0, 0), 0.03, 0.02, 0.43, k); m.box(at(0, 0, e * 0.4), 0.43, 0.02, 0.03, k); } for (let i = -4; i <= 4; i++) m.box(at(i * 0.085, 0, 0, 0, 0, 0.5), 0.028, 0.004, 0.38, times(k, 0.8)); });
  }

  cue(id: number, b: Uint8Array): void {
    if (id === CUE.slam && b[0] < 8 && this.plan.one(`pane_${b[0]}`)) this.slams.push({ pane: b[0], t: SLAM_AFTER });
    if (id === CUE.breach && this.holes[b[0]]) this.holes[b[0]].t = BREACH_SEC;
  }
  sync(s: WatchSnap, _broken: readonly BreakableSnap[]): void {
    for (const u of [...this.wheels, ...this.levers]) u.to = s.holds.find(h => h.id === u.id)?.k ?? 0;
    this.holes.forEach((h, i) => { h.on = s.breach === i + 1; });
  }
  update(dt: number): void {
    this.t += dt;
    for (const s of this.slams) if ((s.t -= dt) <= 0) { const k = this.crack.getX(s.pane) * 1.7 + s.pane; if (this.crack.getZ(s.pane) < 3) this.crack.setXYZ(s.pane, Math.sin(k * 5.1 + 1) * 0.9, Math.sin(k * 3.3) * 0.35 + 0.1, 3); this.crack.needsUpdate = true; }
    if (this.slams.some(s => s.t <= 0)) this.slams = this.slams.filter(s => s.t > 0);
    this.turn(this.wheels, this.wheelMesh, dt, k => _r.makeRotationZ(-k * Math.PI * 6)); this.turn(this.levers, this.leverMesh, dt, k => _r.makeRotationX(k * 1.9));
    for (const [i, h] of this.holes.entries()) {
      if (h.t <= 0 && !h.on && !h.mesh.userData.off) continue; h.t = Math.max(0, h.t - dt); const live = h.t > 0 || h.on, k = live ? 0.35 + 0.65 * Math.abs(Math.sin(this.t * 2.1)) : 0; h.mesh.userData.off = live;
      _r.makeRotationFromEuler(new THREE.Euler(i ? Math.sin(this.t * 23) * 0.02 * k : -Math.abs(Math.sin(this.t * 19)) * 0.05 * k, 0, Math.sin(this.t * 27) * 0.015 * k)); h.mesh.matrix.multiplyMatrices(h.home, _r); h.mesh.matrixWorldNeedsUpdate = true;
    }
  }
  private turn(list: Turn[], mesh: THREE.InstancedMesh, dt: number, f: (k: number) => THREE.Matrix4) {
    let moved = false; list.forEach((u, i) => { if (u.k === u.to) return; const step = dt * (u.to > u.k ? 0.6 : 1.4); u.k = Math.abs(u.to - u.k) < step ? u.to : u.k + Math.sign(u.to - u.k) * step; mesh.setMatrixAt(i, _m.multiplyMatrices(u.at, f(u.k))); moved = true; }); if (moved) mesh.instanceMatrix.needsUpdate = true;
  }
  dispose(): void { this.root.removeFromParent(); for (const o of this.own) o.dispose(); this.own.length = this.screens.length = 0; }
}
