// What the hands do when they are not on a gun: a fuse core held against the belly, the key of the PA desk, the wheel of the
// Mule, an arm round the friend on your shoulder, a torch that wants winding or a blow, something to throw, and a cassette recorder to speak into. It tells the viewmodel where each palm lies and brings core and desk;
// everything hangs in the arms' own batch, so it costs no draw call. Built once, hidden until needed, nothing allocated per frame.
import * as THREE from 'three';
import type { PlayerSnap, ThrowKind } from '../../../shared/protocol';
import type { Curl } from './ArmShapes';
import { ledShape, recorderShape } from '../world/props/recorder';
import { Throw } from './Throw';
import type { Viewmodel } from './Viewmodel';

export type Job = 'core' | 'desk' | 'wheel' | 'friend' | 'crank' | 'throw' | 'tape';
/** Where a palm lies, in camera space, and how the hand closes. on = false leaves that arm with the gun. */
export interface Palm { on: boolean; p: THREE.Vector3; /** Back of the hand, and the way back to the wrist. */ back: THREE.Vector3; wrist: THREE.Vector3; curl: Curl }
export interface HandTask { /** 0..1, how far the arms have got there. */ k: number; /** The gun is put away meanwhile. */ stow: boolean; l: Palm; r: Palm }

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), palm = (): Palm => ({ on: false, p: v(0, 0, 0), back: v(1, 0, 0), wrist: v(0, 1, 0), curl: 'hold' });
/** Foot of the core and middle of the desk microphone, in camera space. */
const CORE = v(0.0, -0.640, -0.74), DESK = v(-0.05, -0.165, -0.56);
/** The torch in front of the belly, its crank: how long the arm is and turns per second; and how long a blow takes. */
const LAMP = v(0.035, -0.150, -0.50), ARM = 0.046, TURNS = 2.1, BLOW = 0.42, HIT = 0.13;
/** The recorder, while it records. */
const TAPE = v(-0.155, -0.085, -0.50);
/** The Mule's rim: its axle (entities/Mule.ts), how far apart the hands lie on it, and how far they go along before they slide. */
const AXLE = v(0, 0.530, -0.848).normalize(), APART = 1.05, GRIPPED = 0.9;
const _c = v(0, 0, 0), _u = v(0, 0, 0), _r = v(0, 0, 0), _n = v(0, 0, 0), _q = new THREE.Quaternion();
const mat = (name: string, color: number, roughness = 0.6, glow = 0) => { const m = new THREE.MeshStandardMaterial({ color, roughness, emissive: glow, emissiveIntensity: 1 }); m.name = name; return m; };

function deskModel(): THREE.Group {
  const g = new THREE.Group(), dark = mat('gunpaint_desk', 0x24282b, 0.7), steel = mat('gunmetal_mic', 0x6b7076, 0.35), red = mat('lamp_air', 0x000000, 0.5, 0xc81e14), add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  add(new THREE.BoxGeometry(0.20, 0.035, 0.13), dark, 0, -0.115, 0); add(new THREE.BoxGeometry(0.055, 0.014, 0.045), steel, 0.055, -0.091, 0.025); add(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 10), red, -0.075, -0.092, 0.035).name = 'air';
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v(-0.02, -0.10, -0.03), v(-0.024, 0.0, -0.045), v(-0.015, 0.075, -0.02), v(0, 0.098, 0.025)]), 14, 0.0062, 7), steel, 0, 0, 0);
  const head = add(new THREE.CapsuleGeometry(0.021, 0.034, 5, 12).rotateX(1.25), dark, 0.002, 0.10, 0.045); head.name = 'head'; for (let i = 0; i < 3; i++) add(new THREE.TorusGeometry(0.0216, 0.0018, 5, 16).rotateX(-0.32), steel, 0.002, 0.097 + i * 0.0035, 0.036 + i * 0.011); return g;
}
export function lampModel(): THREE.Group {
  const g = new THREE.Group(), body = mat('gunpaint_torch', 0x2b2f2c, 0.55), steel = mat('gunmetal_torch', 0x8a8f94, 0.35), glass = mat('lamp_torch', 0x1a1712, 0.3, 0xffb060), add = (to: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); to.add(o); return o; };
  add(g, new THREE.CylinderGeometry(0.0195, 0.0195, 0.15, 14).rotateX(Math.PI / 2), body, 0, 0, 0.01); add(g, new THREE.CylinderGeometry(0.0225, 0.033, 0.045, 16).rotateX(Math.PI / 2), body, 0, 0, -0.085); add(g, new THREE.CylinderGeometry(0.029, 0.029, 0.004, 16).rotateX(Math.PI / 2), glass, 0, 0, -0.108).name = 'glass'; add(g, new THREE.CylinderGeometry(0.021, 0.021, 0.018, 14).rotateX(Math.PI / 2), steel, 0, 0, 0.09);
  add(g, new THREE.CylinderGeometry(0.017, 0.017, 0.016, 12).rotateZ(Math.PI / 2), steel, -0.024, 0, 0.02); const c = new THREE.Group(); c.name = 'crank'; c.position.set(-0.036, 0, 0.02); g.add(c);
  add(c, new THREE.BoxGeometry(0.005, ARM + 0.012, 0.011), steel, 0, ARM / 2, 0); add(c, new THREE.CylinderGeometry(0.0085, 0.0085, 0.034, 10).rotateZ(Math.PI / 2), body, -0.019, ARM, 0); return g;
}
/** Comes with its own paint, like everything in world/props. */
function tapeModel(): THREE.Group { const g = new THREE.Group(), m = mat('tape', 0xffffff); g.add(new THREE.Mesh(recorderShape(), m), new THREE.Mesh(ledShape(), m)); return g; }
export class Hands {
  readonly task: HandTask = { k: 0, stow: true, l: palm(), r: palm() };
  /** What the hands are at, or were at while they are still on the way back. */
  job: Job | null = null;
  private props: { core: THREE.Group; desk: THREE.Group; lamp: THREE.Group; tape: THREE.Group }; private crank: THREE.Object3D; private readonly toss = new Throw(); private spin = 0; private blow = -1; private linger = 0; private swing = new THREE.Group();
  private t = 0; private rimOf: THREE.Object3D | null = null; private hub = v(0, 0, 0); private radius = 0.17; private lag = 0; private yaw = NaN; private press = 0;

  constructor(private vm: Viewmodel) {
    this.props = { core: new THREE.Group(), desk: deskModel(), lamp: lampModel(), tape: tapeModel() }; this.crank = this.props.lamp.getObjectByName('crank')!; this.swing.name = 'busy'; this.swing.add(this.toss.held);
    for (const g of Object.values(this.props)) { g.visible = false; this.swing.add(g); } this.swing.traverse(o => { o.frustumCulled = false; o.castShadow = o.receiveShadow = false; }); vm.hang(this.swing); vm.task = this.task;
  }

  /** The core as everybody sees it (`Toys.core()`), standing on its foot. Once, before the first frame is compiled. */
  give(core: THREE.Object3D) { core.traverse(o => { o.frustumCulled = false; o.castShadow = o.receiveShadow = false; }); this.props.core.add(core); }

  /** The left hand hits the torch, or throws. Both begin at once, whatever the server says later. */
  smack() { this.blow = 0; this.linger = BLOW; }
  throw(kind: ThrowKind) { this.toss.start(kind); }
  /** Something in the hands that is nobody's: a match begins, or the arms are gone. */
  drop() { this.toss.stop(); this.blow = -1; this.linger = 0; }

  /** Every frame, once the camera is final. rim = the steering wheel of the cart this player drives. air = 0..1, how loud the own voice is. */
  update(me: PlayerSnap, dt: number, cam: THREE.PerspectiveCamera, rim: THREE.Object3D | null, air = 0): void {
    const up = !me.downed && !me.dead && !me.grabbed_by && me.trip_t <= 0; if (!up) this.drop(); this.toss.update(dt); this.linger -= dt; if (this.blow >= 0 && (this.blow += dt) > BLOW) this.blow = -1;
    const want: Job | null = !up ? null : me.vehicle && me.seat === 0 && rim ? 'wheel' : me.core ? 'core' : me.on_air ? 'desk'  : me.carrying ? 'friend' : me.tape === 2 ? 'tape' : this.toss.on ? 'throw' : me.cranking || this.linger > 0 ? 'crank' : null, T = this.task; this.t += dt;
    // One thing at a time: let go of the last before reaching for the next.
    const on = want !== null && (this.job === want || T.k < 0.05); if (on) this.job = want;
    T.k += ((on ? 1 : 0) - T.k) * (1 - Math.exp(-(on ? this.job === 'throw' ? 30 : this.job === 'crank' ? 15 : 9 : 13) * dt)); if (!on && T.k < 0.02) { T.k = 0; this.job = null; } const J = this.job; T.stow = J !== 'friend' && J !== 'throw' && J !== 'tape';
    this.props.core.visible = J === 'core'; this.props.desk.visible = J === 'desk'; this.props.lamp.visible = J === 'crank'; this.props.tape.visible = J === 'tape'; if (!J) { this.yaw = NaN; this.lag = 0; return; }
    const speed = Math.hypot(me.v[0], me.v[2]), run = me.vehicle ? 0 : Math.min(1, speed / 4), s = this.vm.step, out = 1 - T.k, turn = Number.isNaN(this.yaw) ? 0 : Math.atan2(Math.sin(me.yaw - this.yaw), Math.cos(me.yaw - this.yaw)); this.yaw = me.yaw;
    this.lag = (this.lag + THREE.MathUtils.clamp(turn * 0.5, -0.06, 0.06)) * Math.exp(-7 * dt); // a heavy thing comes a little later than you do
    const sx = Math.sin(s) * 0.014 * run + this.lag, sy = -Math.abs(Math.cos(s)) * 0.018 * run + Math.sin(this.t * 1.5) * 0.003 - out * 0.34, { l, r } = T; l.on = true; r.on = J !== 'friend' && J !== 'throw' && J !== 'tape';
    if (J === 'core') {
      const g = this.props.core; g.position.set(CORE.x + sx, CORE.y + sy, CORE.z); g.rotation.set(0.16, 0.10, -0.04 + sx * 1.8);
      this.lay(l, -0.142, 0.415, 0.100, -0.72, 0.25, 0.64, -0.34, -0.80, 0.50, g, 'hold'); this.lay(r, 0.142, 0.415, 0.100, 0.72, 0.25, 0.64, 0.34, -0.80, 0.50, g, 'hold');
    } else if (J === 'desk') {
      const g = this.props.desk; this.press += ((me.on_air ? 1 : 0) - this.press) * (1 - Math.exp(-18 * dt)); g.position.set(DESK.x, DESK.y - out * 0.34, DESK.z); g.rotation.set(0.12, 0.16, 0); g.getObjectByName('air')!.scale.setScalar(1 + air * 0.8);
      this.lay(r, 0.075, -0.045 - this.press * 0.008, 0.02, 0.10, 0.97, 0.2, 0.42, -0.02, 0.90, g, 'flat'); this.lay(l, -0.115, -0.105, 0.02, -0.72, 0.55, 0.3, -0.45, -0.28, 0.85, g, 'hold');
    } else if (J === 'throw') this.toss.pose(l);
    else if (J === 'tape') { // up before the mouth, tipped so that the reels can be seen; the light blinks while it runs
      const g = this.props.tape; g.position.set(TAPE.x + sx * 0.6, TAPE.y + sy * 0.6, TAPE.z); g.rotation.set(-0.30, 0.34, 0.10 + sx); g.children[1].visible = this.t % 0.9 < 0.6; g.scale.setScalar(1 + air * 0.012);
      this.lay(l, -0.066, -0.040, -0.030, -0.62, -0.25, -0.74, -0.42, -0.84, 0.34, g, 'hold');
    }
    else if (J === 'crank') {
      const g = this.props.lamp, hit = this.blow < 0 ? 0 : Math.exp(-(((this.blow - HIT) / 0.035) ** 2)), jolt = this.blow > HIT ? Math.exp(-(this.blow - HIT) * 16) : 0, winding = me.cranking && this.blow < 0; if (winding) this.spin += dt * TURNS * 6.2832;
      const a = this.spin, y = Math.cos(a) * ARM, z = Math.sin(a) * ARM; this.crank.rotation.x = a; g.position.set(LAMP.x + sx + jolt * 0.016, LAMP.y + sy + (winding ? Math.sin(a) * 0.004 : 0), LAMP.z); g.rotation.set(0.10 + (winding ? Math.cos(a) * 0.03 : 0), 0.22 - jolt * 0.12, -0.08 - jolt * 0.22);
      this.lay(r, 0.022, -0.008, 0.045, 0.80, -0.32, 0.30, 0.42, -0.56, 0.70, g, 'grip');
      if (this.blow < 0) this.lay(l, -0.066, y, 0.02 + z, -0.82, 0.12, 0.35, -0.46, -0.62, 0.62, g, 'hold');
      else { const back = 1 - hit; this.lay(l, -0.030 - back * 0.16, 0.012 + back * 0.05, -0.03 + back * 0.05, -0.92, 0.30, 0.20, -0.42, -0.58, 0.68, g, 'flat'); }
    } else if (J === 'wheel') {
      if (rim) this.hold(rim, cam);
    } else { // the left hand holds on to the arm that hangs over the shoulder, the pistol stays alone in the right
      l.p.set(-0.345 + sx * 0.5, -0.215 + sy, -0.715); l.back.set(-0.30, 0.10, 0.95).normalize(); l.wrist.set(-0.52, -0.78, 0.34).normalize(); l.curl = 'hold';
    }
  }
  /** Palm, back of the hand and wrist given in the space of a prop. */
  private lay(p: Palm, x: number, y: number, z: number, bx: number, by: number, bz: number, wx: number, wy: number, wz: number, g: THREE.Object3D, curl: Curl) { p.p.set(x, y, z).applyQuaternion(g.quaternion).add(g.position); p.back.set(bx, by, bz).normalize(); p.wrist.set(wx, wy, wz).normalize(); p.curl = curl; }
  /** Both hands on the rim where it is drawn. The arms look through a narrower lens, so x and y shrink to meet it on screen. */
  private hold(rim: THREE.Object3D, cam: THREE.PerspectiveCamera) {
    if (rim !== this.rimOf) { // once per cart: the middle of the ring and its size
      this.rimOf = rim; const g = (rim as THREE.Mesh).geometry, p = g.attributes.position; this.radius = 0; this.hub.set(0, 0, 0); let n = 0; for (let i = 0; i < p.count; i++) { _c.fromBufferAttribute(p as THREE.BufferAttribute, i); const along = _c.dot(AXLE), d = Math.sqrt(Math.max(0, _c.lengthSq() - along * along)); if (d > this.radius) this.radius = d; } for (let i = 0; i < p.count; i++) { _c.fromBufferAttribute(p as THREE.BufferAttribute, i); const along = _c.dot(AXLE); if (Math.sqrt(Math.max(0, _c.lengthSq() - along * along)) > this.radius * 0.9) { this.hub.addScaledVector(AXLE, along); n++; } } if (n) this.hub.divideScalar(n); this.radius *= 0.96;
    }
    // Rim and arms share the driver's keys, but the rim's own turn is what is on screen: read it back from the node.
    const q = rim.quaternion, turn = 2 * Math.atan2(q.x * AXLE.x + q.y * AXLE.y + q.z * AXLE.z, q.w), a = THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -GRIPPED, GRIPPED), base = rim.parent!; base.updateWorldMatrix(true, false);
    _q.copy(cam.quaternion).invert().multiply(base.quaternion); const k = 1 / this.vm.lens(cam);
    for (const side of [1, -1]) { // +x of the cart is the driver's left
      const p = side > 0 ? this.task.l : this.task.r, w = side * APART; _u.set(side > 0 ? Math.sin(APART) : -Math.sin(APART), Math.cos(w) * -AXLE.z, Math.cos(w) * AXLE.y).applyAxisAngle(AXLE, a); // a point on the ring, from its hub
      _c.copy(_u).multiplyScalar(this.radius).add(this.hub).add(rim.position).applyMatrix4(base.matrixWorld).applyMatrix4(cam.matrixWorldInverse); p.p.set(_c.x * k, _c.y * k, _c.z);
      _r.copy(_u).applyQuaternion(_q); _n.copy(AXLE).applyQuaternion(_q); p.back.copy(_n).addScaledVector(_r, 0.75).normalize(); p.wrist.set(-side * 0.34, -0.62, 0.62).addScaledVector(_n, 0.25).normalize(); p.curl = 'grip';
    }
  }
}
