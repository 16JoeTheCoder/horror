// What the carrier sees of the teammate on their back: one arm hanging over the left shoulder, or a leg if that is
// all there is. Limp when they are down, holding on when they are not. The pistol stays alone in the right hand.
// Between the limb and the edge of the picture lies the side of the body it belongs to, and your own arm round it (Hands.ts).
// Built from the passenger's own skin, drawn in the arms' draw call, and kept to the left edge of the picture.
import * as THREE from 'three';
import { CHOP_JOINTS } from '../entities/CharacterAnimController';
import { SQUAD_ORDER } from '../../../shared/characters';
import type { PlayerSnap } from '../../../shared/protocol';
import { dress, flank } from './ArmShapes';
import type { Viewmodel } from './Viewmodel';

type Limb = 'arm' | 'leg';
interface Piece { root: THREE.Group; top: THREE.Object3D; mid: THREE.Object3D; end: THREE.Object3D }
/** Camera space, metres: where the limb comes over the edge of the picture, the bend, and which way the hand or foot points. */
interface Pose { from: THREE.Vector3; knee: THREE.Vector3; tip: THREE.Vector3; end: number }
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
// Between the health bar and the middle of the picture: neither may be covered.
const LIMP: Pose = { from: v(-0.62, 0.02, -0.62), knee: v(-0.37, -0.06, -0.73), tip: v(-0.325, -0.34, -0.77), end: 0.25 };
const GRIP: Pose = { from: v(-0.62, -0.03, -0.56), knee: v(-0.405, -0.14, -0.70), tip: v(-0.27, -0.33, -0.75), end: 0.9 };
const LEG: Pose = { from: v(-0.78, -0.08, -0.50), knee: v(-0.375, -0.185, -0.76), tip: v(-0.355, -0.62, -0.78), end: 0.3 };
const bit = (j: string) => 1 << (CHOP_JOINTS as readonly string[]).indexOf(j), ARMS = [bit('upperArm_l') | bit('forearm_l'), bit('upperArm_r') | bit('forearm_r')], SHINS = [bit('thigh_l') | bit('shin_l'), bit('thigh_r') | bit('shin_r')];
const DOWN = v(0, -1, 0), _a = v(0, 0, 0), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export class CarryView {
  /** Swings from the shoulder. Its children are one arm and one leg per skin, all but one hidden. */
  private readonly swing = new THREE.Group(); private pieces = new Map<string, Piece>(); private on: Piece | null = null; private k = 0;
  private a = [0, 0]; private w = [0, 0]; private yaw = NaN; private t = 0; private vy = 0;

  private sides: THREE.Mesh[] = []; private last = 0;
  constructor(private vm: Viewmodel) {
    this.swing.name = 'passenger'; this.swing.visible = false;
    for (let c = 0; c < SQUAD_ORDER.length; c++) {
      const { ctrl } = vm.assets.spawn(c); for (const h of Object.values(dress(ctrl.bones)!)) if (h) h.mesh.geometry = h.as.hold;
      const shirt = ctrl.bones['upperArm_l'].children.find(o => (o as THREE.Mesh).isMesh && /_shell_/.test(o.name)) as THREE.Mesh, side = new THREE.Mesh(flank(shirt), shirt.material as THREE.Material);
      side.name = 'flank'; side.visible = false; side.frustumCulled = false; side.scale.setScalar(0.82); side.position.set(-0.655, -0.13, -0.67); side.rotation.set(0.20, 0.30, -0.16); this.swing.add(side); this.sides.push(side);
      for (const kind of ['arm', 'leg'] as const) for (const side of ['l', 'r'] as const) {
        const [top, mid, end] = (kind === 'arm' ? ['upperArm', 'forearm', 'hand'] : ['thigh', 'shin', 'foot']).map(n => ctrl.bones[`${n}_${side}`]);
        const g = new THREE.Group(); g.visible = false; g.add(top); top.position.set(0, 0, 0); this.swing.add(g);
        g.traverse(o => { o.frustumCulled = false; o.castShadow = o.receiveShadow = false; });
        this.pieces.set(`${kind}${c}${side}`, { root: g, top, mid, end });
      }
    }
    vm.hang(this.swing);
  }

  /** Every frame before `FpsController.update`. rider = the snapshot of `me.carrying`, null when nobody is carried. */
  update(me: PlayerSnap, rider: PlayerSnap | null, dt: number): void {
    const want = rider && me.carrying && !me.downed && !me.dead ? 1 : 0; this.t += dt;
    if (rider && want) this.pick(rider);
    this.k += (want - this.k) * (1 - Math.exp(-(want ? 6 : 14) * dt)); if (!want && this.k < 0.02) this.k = 0;
    for (let i = 0; i < this.sides.length; i++) this.sides[i].visible = i === (rider?.char_id ?? this.last); if (rider) this.last = rider.char_id;
    this.vm.load = want; this.swing.visible = this.k > 0 && !!this.on; if (!this.swing.visible) { this.yaw = NaN; return; }
    // Two damped pendulums, pushed by the steps, by turning and by landing.
    const speed = Math.hypot(me.v[0], me.v[2]), run = Math.min(1, speed / 4), limp = !rider || rider.downed ? 1 : 0.45, s = this.vm.step;
    const turn = Number.isNaN(this.yaw) ? 0 : Math.atan2(Math.sin(me.yaw - this.yaw), Math.cos(me.yaw - this.yaw)); this.yaw = me.yaw;
    this.w[0] += THREE.MathUtils.clamp(turn * 3, -0.5, 0.5) * limp; this.w[1] += THREE.MathUtils.clamp(me.v[1] - this.vy, -4, 4) * 0.12; this.vy = me.v[1];
    for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      for (let i = 0; i < 2; i++) { this.w[i] += ((i ? Math.cos(s * 2) * 4 : Math.sin(s) * 5.5) * run * limp - 42 * this.a[i] - 4.2 * this.w[i]) * h; this.a[i] = THREE.MathUtils.clamp(this.a[i] + this.w[i] * h, -0.16, 0.16); }
    }
    const breath = Math.sin(this.t * 1.5) * 0.004, out = 1 - this.k;
    // Never further right than the pose itself: it swings out of the picture, not into it.
    this.swing.position.set(-out * 0.25 - Math.abs(this.a[0]) * 0.05 + Math.min(0, Math.sin(s)) * 0.012 * run, -out * 0.35 + breath - Math.abs(Math.cos(s)) * 0.022 * run, 0);
    const p = this.on!; p.mid.quaternion.copy(p.mid.userData.rest).premultiply(_q.setFromAxisAngle(_a.set(0, 0, 1), Math.min(0.03, this.a[0]))).premultiply(_q.setFromAxisAngle(_a.set(1, 0, 0), this.a[1]));
    p.end.quaternion.copy(p.end.userData.rest).multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), this.a[1] * 1.6)).multiply(_q.setFromAxisAngle(_a.set(0, 0, 1), this.a[0] * 1.2));
  }

  /** The arm nearest the camera that is still attached, else a leg. */
  private pick(r: PlayerSnap) {
    const kind: Limb = r.limbs & ARMS[0] && r.limbs & ARMS[1] ? 'leg' : 'arm', gone = kind === 'arm' ? ARMS : SHINS, side = r.limbs & gone[1] ? 'l' : 'r', p = this.pieces.get(`${kind}${r.char_id}${side}`) ?? null;
    const pose = kind === 'leg' ? LEG : r.downed ? LIMP : GRIP; if (p === this.on && p?.root.userData.pose === pose) return;
    if (this.on) this.on.root.visible = false; this.on = p; if (!p) return;
    p.root.visible = true; p.root.userData.pose = pose; p.root.position.copy(pose.from);
    // Every limb hangs along its own -Y: turn the upper part to the bend, the lower part from there to the tip.
    p.top.quaternion.setFromUnitVectors(DOWN, _a.subVectors(pose.knee, pose.from).normalize());
    p.mid.quaternion.copy(_q2.copy(p.top.quaternion).invert()).multiply(_q.setFromUnitVectors(DOWN, _a.subVectors(pose.tip, pose.knee).normalize()));
    p.end.quaternion.setFromAxisAngle(_a.set(1, 0, 0), pose.end); p.mid.userData.rest = p.mid.quaternion.clone(); p.end.userData.rest = p.end.quaternion.clone();
  }
}
