// What Blackwater Dam has and no other map: turbines that run and die, red lamps that turn afterwards, curtain strips and
// drawers in the morgue, two screens, the lift, mist in the canyon. Two draw calls for everything that casts (what stands,
// what moves), one each for a screen, the mist and the shaft, and those only near by. MAIN feeds it EnvSnap and the breakables.
// The models are tools/sculta/world/{dam,works}.sculta. Nothing here has a collider: it fills one, hangs, or hugs a wall.
import * as THREE from 'three';
import type { BreakableSnap, EnvSnap } from '../../../shared/protocol';
import { FILAMENT, kitLight, kitMaterial } from '../textures/kit';
import { weather } from '../textures/weather';
import { Batch, type Piece } from './Batch';
import { Fixtures } from './Fixtures';
import { thingOf } from './Kit';
import { Lift } from './Lift';
import { bumps, loadKit, Mold, mote, type Look } from './Mold';
import { inRoom, lampLight, placesOf } from './Places';
import { Swings } from './Swing';
import { CAGE, canyonX, heightAt, isDam, outside, rng, type WorldShape } from './terrain';
import { own as parish } from './Oakhaven';
import type { Body } from './Water';

const DAM = ['turbine', 'rotor', 'slab', 'slab_bare', 'drawer', 'pendant', 'tube', 'beacon', 'monitor', 'ore', 'lump', 'buffer', 'dial', 'needle', 'valve', 'sign_dam', 'sign_mine', 'sign_spill'] as const, WORKS = ['cage', 'lantern', 'speaker'] as const, OWN = ['strip', 'strip_red', 'drape', 'pole', 'cage_cold'] as const;
type Thing = (typeof DAM)[number] | (typeof WORKS)[number] | (typeof OWN)[number]; const ALL: readonly Thing[] = [...DAM, ...WORKS, ...OWN];
/** Radians per second of a rotor, seconds it takes to run down to a third, and turns of the red lamps per second. */
const SPEED = 15, COAST = 3.4, TURN = 2.6, AXLE = 1.42;
/** Mercury light on the dam's own power. */
const COLD = new THREE.Vector3(1.75, 3.35, 3.05);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _p = V(), _s = V(1, 1, 1), X = V(1, 0, 0), Z = V(0, 0, 1);
const { clamp, smoothstep } = THREE.MathUtils;

/** Big enough, and near enough to a lamp, that it must show: these get the light of the lamps baked in, one copy each. */
const LIT = new Set<Thing>(['turbine', 'slab', 'slab_bare', 'drawer', 'monitor', 'dial', 'valve', 'beacon', 'pendant', 'sign_dam', 'sign_mine', 'sign_spill', 'drape', 'buffer']);
/** What moves gets the same light all over. */
function even(g: THREE.BufferGeometry, x: number, y: number) { const a = g.attributes.aLamp; for (let i = 0; i < a.count; i++) a.setXY(i, x, y); return g; }
/** Moves what glows to another line, in another colour. */
function relit(g: THREE.BufferGeometry, line: 0 | 1, c?: readonly [number, number, number]) { const a = g.attributes.aInfo, k = g.attributes.color; for (let i = 0; i < a.count; i++) if (a.getY(i) > 0) { a.setY(i, line * 2 + 1); if (c) k.setXYZ(i, ...c); } return g; }
function own(cage: THREE.BufferGeometry): Record<(typeof OWN)[number], THREE.BufferGeometry> {
  const make = (f: (m: Mold) => void) => { const m = new Mold(); f(m); return m.finish(); }, strip = (red: boolean) => even(make(m => { for (const e of [1, -1]) m.sheet(3, 9, (u, v, p) => p.set((u - 0.5) * 0.27 * e, -2.26 * (1 - v), 0.018 * Math.sin(u * Math.PI) - 0.012 * v + e * 0.002), (u, v) => { const d = clamp((0.5 - v) * 1.7 + 0.35 * bumps(u * 3, v * 5, red ? 3 : 8), 0, 1), k = red ? clamp((0.62 - Math.abs(v - 0.42) * 2.4 + 0.5 * bumps(u * 5, v * 7, 1)) * 2, 0, 1) : 0; return { layer: 'canvas', tint: [0.62 - 0.30 * d - 0.10 * k, 0.74 - 0.38 * d - 0.36 * k, 0.70 - 0.40 * d - 0.34 * k], gloss: 0.75 }; }, undefined, true); }), 0.055, 0);
  return {
    strip: strip(false), strip_red: strip(true), pole: parish().pole, cage_cold: relit(cage, 0, [0.62, 1, 0.94]),
    /** A curtain that stays shut after the siren. */
    drape: make(m => { const c: Look = { layer: 'canvas', tint: [0.40, 0.44, 0.38] }; for (const e of [1, -1]) m.sheet(16, 4, (u, v, p) => p.set((u - 0.5) * 1.42 * e, 0.98 * v, 0.035 * Math.sin(u * 44) * (1.1 - 0.4 * v) + e * 0.002), (u, v) => ({ ...c, tint: [c.tint[0] * (0.8 + 0.3 * Math.sin(u * 44)), c.tint[1] * (0.8 + 0.3 * Math.sin(u * 44)), c.tint[2] * (0.7 + 0.2 * v)] }), undefined, true); m.beam(V(-0.76, 0.99, 0), V(0.76, 0.99, 0), 0.025, 0.025, UP, { layer: 'metal', tint: [0.3, 0.28, 0.24] }); }),
  };
}

export class Blackwater {
  private loading: Promise<void> | null = null; readonly lift: Lift;
  /** The two pictures in the security room, 1.20 x 0.675 m. Put a texture on `material.map` once, it stays through every world; `idle` = a dead screen. Both are invisible from afar. */
  readonly screens: { hall: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; mine: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> }; readonly idle: THREE.DataTexture;
  /** Reduced flashes: the red lamps glow instead of turning, and nothing flickers. */
  gentle = false;
  private geo: THREE.BufferGeometry[] | null = null; private w: WorldShape | null = null; private here = false; private still: Batch; private moving: Batch; private mist: THREE.Mesh; private fog = { uTime: { value: 0 }, uFlash: weather.flash };
  private swings = new Swings(); private rotors: { id: number; p: THREE.Vector3; yaw: number }[] = []; private needle = -1; private dialAt = V(); private dialYaw = 0; private seat = V(); private far = 0;
  private time = 0; private spin = 0; private speed = -1; private red = 0; private power = 1;

  constructor(private scene: THREE.Object3D) {
    this.still = this.batch('dam', [{ g: mote() }]); this.moving = this.batch('running', [{ g: mote() }]); this.lift = new Lift(scene);
    this.idle = new THREE.DataTexture(static_(), 32, 18, THREE.RGBAFormat); this.idle.colorSpace = THREE.SRGBColorSpace; this.idle.magFilter = this.idle.minFilter = THREE.LinearFilter; this.idle.needsUpdate = true;
    const screen = (name: string) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.20, 0.675), new THREE.MeshBasicMaterial({ map: this.idle, color: 0xffffff, fog: false })); m.name = name; m.visible = false; m.matrixAutoUpdate = false; scene.add(m); return m; }; this.screens = { hall: screen('screen_hall'), mine: screen('screen_mine') };
    this.mist = new THREE.Mesh(vapour(), mistMaterial(this.fog)); this.mist.name = 'mist'; this.mist.renderOrder = 2; this.mist.visible = false; this.mist.matrixAutoUpdate = false; scene.add(this.mist);
  }
  /** The load that is under way or done; resolved if no map has asked for one. Asks for nothing by itself. */
  get ready(): Promise<void> { return this.loading ?? Promise.resolve(); }
  /** The models, fetched once, when the dam is first built. A dam that was built by then is furnished when they arrive. A failed load is tried again on the next call. */
  ensureLoaded(): Promise<void> {
    return this.loading ??= Promise.all([loadKit('/assets/world/dam.glb'), loadKit('/assets/world/works.glb')]).then(([a, b]) => { const o = own(b('cage')); this.geo = [...DAM.map(n => n === 'rotor' ? even(a(n), 0.11, 0) : a(n)), ...WORKS.map(n => n === 'lantern' ? relit(b(n), 1) : b(n)), ...OWN.map(n => o[n])]; if (this.w) { this.furnish(this.w); Fixtures.of(this.scene).changed(); } }) // the kept shadow maps were drawn without them
      .catch(e => { this.loading = null; console.error('Blackwater: models did not load', e); });
  }
  private batch(name: string, pieces: Piece[], shapes: readonly THREE.BufferGeometry[] = []) { const b = new Batch(kitMaterial(), shapes, pieces, { name, tint: true, cast: true, far: 60 }); b.mesh.visible = shapes.length > 0; this.scene.add(b.mesh); return b; }

  /** After every world build, after Oakhaven.build. On another map it only puts its things away. */
  build(w: WorldShape): void {
    this.w = w; this.here = isDam(w); this.speed = -1; this.spin = this.red = 0; this.power = 1; this.lift.build(this.here); this.mist.visible = this.here; this.screens.hall.visible = this.screens.mine.visible = false;
    this.far = w.breakables.find(b => b.kind === 'shutter' && Math.abs(b.p[0] - CAGE.x) < 1 && Math.abs(b.p[2] - (CAGE.z - CAGE.long)) < 1)?.id ?? 0;
    if (this.here) {
      const [cold, warm, passing] = kitLight.tones.value; cold.copy(COLD); warm.copy(FILAMENT); passing.set(4.6, 2.9, 1.3); for (const b of kitLight.beacons.value) b.set(0, 0, 0, 0);
      for (const [key, name] of [['screen_hall', 'hall'], ['screen_mine', 'mine']] as const) { const l = w.landmarks.find(l => l.key === key), m = this.screens[name]; if (!l) continue; m.position.set(l.p[0] + Math.sin(l.yaw) * 0.012, l.p[1], l.p[2] + Math.cos(l.yaw) * 0.012); m.rotation.y = l.yaw; m.updateMatrix(); m.updateMatrixWorld(true); this.seat.fromArray(l.p); }
    }
    if (this.here) void this.ensureLoaded(); this.furnish(w);
  }
  /** The things of the dam. Also when the models come late: it leaves alone the lift and the turbines. */
  private furnish(w: WorldShape): void {
    this.swings.clear(); this.rotors = []; this.needle = -1;
    const still: Piece[] = [], moving: Piece[] = [], r = rng((w.seed ?? 3) ^ 0x5ea1), id = (n: Thing) => ALL.indexOf(n), put = (n: Thing, p: THREE.Vector3, yaw = 0, o: { size?: number; pitch?: number; roll?: number; open?: number; tint?: number } = {}) => { still.push({ g: id(n), at: new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(o.pitch ?? 0, yaw, o.roll ?? 0, 'YXZ')), V(1, 1, 1).multiplyScalar(o.size ?? 1)), tint: new THREE.Color().setScalar(o.tint ?? 1), open: o.open ?? 0 }); };
    const hang = (n: Thing, p: THREE.Vector3, yaw: number, len: number, heavy: number, size = 1) => { this.swings.add(moving.length, p, yaw, len, heavy, size); moving.push({ g: id(n), open: 0 }); };
    if (this.geo && this.here) {
      const P = placesOf(w), W = Math.PI / 2;
      for (const h of P.houses) {
        const [hx, , hz] = h.room.half, yaw = h.room.yaw, R = (x: number, y: number, z: number) => inRoom(h.room, x, z, h.ground + y);
        if (h.kind === 'company' || h.kind === 'foreman') { for (const b of w.breakables) if (b.kind === 'window' && outside(h.room, b.p[0], b.p[2]) < 0.4) { const s = Math.sin(b.yaw), c = Math.cos(b.yaw), k = outside(h.room, b.p[0] + s * 0.4, b.p[2] + c * 0.4) < 0 ? 1 : -1; put('drape', V(b.p[0] + s * 0.19 * k, b.p[1] - 0.05, b.p[2] + c * 0.19 * k), b.yaw, { tint: 0.7 + r() * 0.5 }); } }
        else if (h.kind === 'morgue') {
          // Strips at the door and again behind the first bay. Some of them have been grabbed by a wet hand.
          for (const [x0, x1, z] of [[-0.62, 1.62, -hz + 0.62], [-hx + 0.12, hx - 0.12, -1.2]] as const) { const n = Math.round((x1 - x0) / 0.235); for (let i = 0; i <= n; i++) hang(r() < 0.2 ? 'strip_red' : 'strip', R(x0 + (x1 - x0) * i / n, 2.42, z + (i % 2) * 0.03), yaw + (r() - 0.5) * 0.14, 1.25, 0.42, 0.98 + r() * 0.05); }
          for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) put('drawer', R(-hx - 0.002, 0.45 + k * 0.66, 2.85 + i * 0.80), yaw + W, { tint: 0.8 + r() * 0.35, roll: (r() - 0.5) * 0.015 }); for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) if (i !== 0 || k > 1) put('drawer', R(-2.9 + i * 0.80 - (i > 1 ? -2.6 : 0), 0.45 + k * 0.66, hz + 0.002), yaw + Math.PI, { tint: 0.8 + r() * 0.35 });
        } else if (h.kind === 'hall') {
          [[-hx, 3.95, 4.6], [hx, 3.95, 6.2], [-hx, 3.95, -7.6], [hx, 3.95, -4.2]].forEach(([x, y, z], i) => { const e = x < 0 ? 1 : -1; put('beacon', R(x + e * 0.10, y, z), yaw + e * W); const q = R(x + e * 0.32, y + 0.1, z); kitLight.beacons.value[i].set(q.x, q.y, q.z, 0); });
          put('valve', R(-hx + 0.34, 2.75, 1.2), yaw + W); put('valve', R(-hx + 0.34, 2.75, -5.2), yaw + W); put('sign_dam', R(0.5, 3.75, -hz - 0.25), yaw + Math.PI, { size: 0.8, open: 1 });
        } else if (h.kind === 'post') { put('valve', R(-hx, 1.5, 0.9), yaw + W, { size: 1.2 }); put('sign_spill', R(0.5, 2.36, hz + 0.25), yaw, { open: 1 }); }
        else if (h.kind === 'security') { put('sign_dam', R(0, 2.72, -hz - 0.25), yaw + Math.PI, { size: 0.62, open: 1 }); }
      }
      for (const s of w.solids) { const what = thingOf(s); if (what === 'slab') put(still.some(o => o.g === id('slab')) ? 'slab_bare' : 'slab', V(s.p[0], s.p[1] - s.half[1], s.p[2]), 2 * Math.atan2(s.q[1], s.q[3])); }
      for (const l of w.landmarks) {
        const p = V(...l.p); if (l.key === 'turbine') { put('turbine', p, l.yaw); this.rotors.push({ id: moving.length, p: p.clone().setY(p.y + AXLE), yaw: l.yaw }); moving.push({ g: id('rotor'), open: 0 }); }
        else if (l.key === 'speaker') { put('pole', V(p.x, p.y - 4.2, p.z), l.yaw, { open: 1 }); put('speaker', p, l.yaw, { open: 1 }); }
        else if (l.key.startsWith('screen_')) put('monitor', V(p.x - Math.sin(l.yaw) * 0.10, p.y, p.z - Math.cos(l.yaw) * 0.10), l.yaw);
      }
      for (const l of P.lamps) { if (l.shape === 'lantern') hang('lantern', l.p.clone(), l.yaw, 0.3, 1.2); else if (l.shape === 'pendant') { put('pendant', l.p.clone().setY(l.p.y + 1.15), l.yaw); } else if (l.shape === 'cage' || l.shape === 'tube') put(l.shape === 'cage' && l.line === 0 ? 'cage_cold' : l.shape, l.p, l.yaw, { open: l.room < 0 ? 1 : 0 }); }
      // Ore: green in the wall, and what fell out of it along the foot of the wall.
      for (const o of P.ways) { const [hx, , hz] = o.room.half; for (let z = -hz + 1.2; z < hz - 0.8; z += 0.9 + r() * 1.6) for (const e of [-1, 1]) { const q = inRoom(o.room, e * (hx + 0.02), z, 0), clear = P.ways.every(a => a === o || outside(a.room, q.x, q.z) > 0.5) && !(Math.abs(q.x - CAGE.x) < 3 && Math.abs(q.z - CAGE.z) < CAGE.long + 0.5); if (!clear) continue; if (r() < 0.42) put('ore', q.clone().setY(o.floor + 0.35 + r() * 1.7), o.room.yaw - e * W, { roll: r() * 6.3, size: 0.8 + r() * 0.7, tint: 0.75 + r() * 0.5 }); if (r() < 0.30) { const g = inRoom(o.room, e * (hx - 0.28), z + 0.3, 0); put('lump', g.setY(heightAt(w, g.x, g.z)), r() * 6.3, { size: 0.7 + r() * 0.35, tint: 0.8 + r() * 0.3 }); } } }
      for (const line of (w as { rails?: number[][][] }).rails ?? []) for (const [a, b] of [[line[0], line[1]], [line[line.length - 1], line[line.length - 2]]]) put('buffer', V(a[0], heightAt(w, a[0], a[2]), a[2]), Math.atan2(b[0] - a[0], b[2] - a[2]));
      for (const e of [-1, 1]) for (let i = 0; i < 2; i++) hang('lantern', V(CAGE.x + e * 0.9, CAGE.roof - 0.12, CAGE.z + (i ? 1.5 : -1.5)), 0, 0.3, 1.2);
      put('sign_mine', V(92, 0.62, -5.54), 0, { open: 1 }); put('sign_spill', V(78, 0.62, -94.60), Math.PI, { open: 1, size: 1.3 }); put('sign_dam', V(-15.72, 2.98, 60), -W, { open: 1, size: 0.74 });
      // Beside the far gate: how far up it is.
      this.dialAt.set(CAGE.x - CAGE.half + 0.03, CAGE.floor + 1.72, CAGE.z - CAGE.long + 0.52); this.dialYaw = W; put('dial', this.dialAt, W, { size: 0.72 }); this.needle = moving.length; moving.push({ g: id('needle'), open: 0 });
    }
    if (this.geo && this.here) {
      const P = placesOf(w), p = V(), n = V(), nm = new THREE.Matrix3(), sum = V(); for (const o of still) {
        if (typeof o.g !== 'number' || !LIT.has(ALL[o.g])) continue; const at = o.at!, g = this.geo[o.g].clone(), a = g.attributes.position, q = g.attributes.normal, l = g.attributes.aLamp; p.setFromMatrixPosition(at); const room = w.indoors.findIndex(i => outside(i, p.x, p.z) < 0.12 && Math.abs(p.y - i.p[1]) < i.half[1] + 0.1); nm.getNormalMatrix(at);
        for (let i = 0; i < a.count; i++) { lampLight(P.lamps, p.fromBufferAttribute(a, i).applyMatrix4(at), n.fromBufferAttribute(q, i).applyMatrix3(nm).normalize(), room, sum); l.setXYZ(i, sum.x, sum.y, sum.z); } o.g = g;
      }
    }
    this.still.dispose(); this.moving.dispose(); const g = this.geo; this.still = this.batch('dam', still.length ? still : [{ g: mote() }], still.length ? g! : []); this.moving = this.batch('running', moving.length ? moving : [{ g: mote() }], moving.length ? g! : []); if (this.here) this.pose();
  }

  /** Every list of breakables: the far gate of the lift tells late joiners where the cage is. */
  sync(list: readonly BreakableSnap[]): void { if (this.here && this.far) for (const b of list) if (b.id === this.far) { if (b.on) this.lift.arrived(); return; } }
  /** 0..1, how fast the turbines still turn. For whoever makes their sound. */
  get running() { return Math.max(0, this.speed) / SPEED; }

  /** Every frame, after Oakhaven.update. */
  update(dt: number, env: EnvSnap, eye: THREE.Vector3, bodies: readonly Body[]): void {
    if (!this.here) return; const t = this.time = (this.time + dt) % 3600, on = env.turbines; this.fog.uTime.value = t;
    // The first look decides, later ones ease: who joins after the breaker finds them standing.
    if (this.speed < 0) { this.speed = on ? SPEED : 0; this.red = on ? 0 : 1; this.power = on ? 1 : 0; }
    this.speed = on ? Math.min(SPEED, this.speed + dt * 2.5) : this.speed * Math.exp(-dt / COAST) - dt * 0.12; if (this.speed < 0) this.speed = 0; this.spin = (this.spin + this.speed * dt) % (Math.PI * 2);
    // Without turbines the dam has no light of its own: three seconds of a dying glow and darkness, then the red lamps.
    this.power = clamp(this.power + (on ? dt : -dt) / 2.6, 0, 1); this.red = on ? 0 : Math.min(1, this.red + dt / (this.power > 0 ? 9 : 0.8)); const red = this.power > 0 ? 0 : smoothstep(this.red, 0.28, 1);
    const dying = this.power < 1 && this.power > 0 && !this.gentle ? (Math.sin(t * 41) * Math.sin(t * 13.7) > this.power - 0.35 ? 0.35 : 1) : 1, hum = this.gentle ? 1 : 0.95 + 0.05 * Math.sin(t * 39) * Math.sin(t * 5.7), out = env.blackout ? 0.04 : 1;
    this.lift.update(dt, env.lift, eye); const inCage = this.lift.mesh.visible;
    kitLight.lamps.value.set((0.03 + 0.97 * this.power ** 1.6) * dying * hum * out, out * (0.90 + 0.07 * Math.sin(t * 6.1) + 0.03 * Math.sin(t * 17)), inCage ? env.lift >= 0 ? this.lift.pulse * 0.9 : 0.25 : red * (this.gentle ? 0.8 : 0.75 + 0.45 * Math.sin(t * TURN * 2)));
    kitLight.spin.value.set(t * TURN % (Math.PI * 2), this.gentle ? 1 : 0); for (const b of kitLight.beacons.value) b.w = red;
    const near = eye.distanceToSquared(this.seat) < 484; this.screens.hall.visible = this.screens.mine.visible = near && Math.abs(eye.y - this.seat.y) < 4; this.mist.visible = Math.abs(eye.x - canyonX(eye.z)) < 46 && eye.y > -5;
    this.swings.push(dt, t, eye, bodies); this.pose();
  }
  private pose() {
    const m = this.moving, k = this.speed / SPEED, set = (id: number) => m.mesh.setMatrixAt(m.ids[id], _m); if (!m.mesh.visible) return; this.swings.pose(m);
    for (const o of this.rotors) { _p.copy(o.p); _p.y += 0.003 * k * Math.sin(this.time * 83 + o.p.z); _q.setFromAxisAngle(UP, o.yaw).multiply(_r.setFromAxisAngle(X, this.spin + o.p.z)); _m.compose(_p, _q, _s); set(o.id); }
    if (this.needle >= 0) { _p.copy(this.dialAt); _q.setFromAxisAngle(UP, this.dialYaw).multiply(_r.setFromAxisAngle(Z, 1.5 - 3.0 * this.lift.progress + (this.lift.speed > 0.1 ? 0.02 * Math.sin(this.time * 31) : 0))); _m.compose(_p, _q, _s.setScalar(0.72)); set(this.needle); _s.setScalar(1); }
  }
  dispose() { this.still.dispose(); this.moving.dispose(); this.lift.dispose(); for (const m of [this.mist, this.screens.hall, this.screens.mine]) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); } this.idle.dispose(); for (const g of this.geo ?? []) g.dispose(); }
}

/** What a camera shows that shows nothing: grey snow over a dark teal. */
function static_() { const r = rng(12), a = new Uint8Array(32 * 18 * 4); for (let i = 0; i < 32 * 18; i++) { const k = r() * 26 + (Math.floor(i / 32) % 4 === 0 ? 14 : 0); a.set([k * 0.55, 12 + k, 13 + k, 255], i * 4); } return a; }
/** Three layers of cold breath between the cliffs, following the bend of the river. */
function vapour() {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], N = 40; [-6.2, -9.4, -12.6].forEach((y, l) => { const wide = 17.5 - l * 1.4, from = pos.length / 3; for (let i = 0; i <= N; i++) { const z = -100 + 236 * i / N; for (const e of [-1, 0, 1]) { pos.push(canyonX(z) + e * wide, y, z); uv.push(e, l); } } for (let i = 0; i < N; i++) for (const e of [0, 1]) { const a = from + i * 3 + e; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere(); return g;
}
function mistMaterial(u: { uTime: { value: number }; uFlash: { value: number } }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false, name: 'mist',
    vertexShader: /* glsl */`varying vec3 vP; varying vec2 vE; void main() { vP = position; vE = uv; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */`varying vec3 vP; varying vec2 vE; uniform float uTime, uFlash;
      float h( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
      float n( vec2 p ) { vec2 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + 1.0 ), f.x ), f.y ); }
      void main() {
        vec2 p = vP.xz * 0.16 + vec2( 0.05, 0.11 ) * uTime * ( 1.0 - 0.25 * vE.y ) + vE.y * 7.3; float k = n( p ) * 0.6 + n( p * 2.3 + 4.0 ) * 0.4, d = distance( vP, cameraPosition );
        float a = smoothstep( 0.28, 0.85, k ) * ( 0.34 + 0.10 * vE.y ) * ( 1.0 - smoothstep( 0.55, 1.0, abs( vE.x ) ) ) * smoothstep( 1.0, 6.0, d ) * ( 1.0 - smoothstep( 42.0, 70.0, d ) );
        gl_FragColor = vec4( vec3( 0.0085, 0.0215, 0.0235 ) * ( 0.7 + 0.6 * k ) + vec3( 0.05, 0.085, 0.10 ) * uFlash, a );
      }` });
}
