// Inside a locker. The body stands where the server put it; the eye is at the door, behind six slots you can see through. The door is a
// real thing in front of the lens: it stays where it is when you turn your head, and you can turn it only so far. It swings shut
// after you, and if something finds you it is torn off its hinges. Hangs in the arms' own batch: no draw call of its own.
import * as THREE from 'three';
import { EYE_STAND } from '../../../shared/protocol';
import type { InteractInit } from '../../../shared/protocol';
import type { Input } from './Input';
import type { Viewmodel } from './Viewmodel';

/** How far you can look to the side and up or down, radians, and how far in front of its middle the eye is: at the door. */
const SIDE = 50 * Math.PI / 180, UP = 0.42, AT = 0.36;
/** The door from the eye, how wide it is, its slots: how many, from middle to middle, and how much of that is open. */
const OFF = 0.205, WIDE = 0.66, SLOTS = 6, EVERY = 0.031, OPEN = 0.0165;
/** Aim held: the door is pushed open this far (the server says 0.15 of the way), radians, and seconds it takes. */
const CRACK = 15 * Math.PI / 180, PUSH = 0.35;
const SHUT = 0.24, TORN = 0.42, _q = new THREE.Quaternion(), _y = new THREE.Vector3(0, 1, 0), _q2 = new THREE.Quaternion();

export class LockerView {
  /** Reduced motion: the door does not fly off, it is just gone. */
  gentle = false;
  lockers: readonly InteractInit[] = [];
  private door = new THREE.Group(); private leaf = new THREE.Group(); private id = 0; private facing = 0; private t = 0; private torn = -1; private turn = 0; private crack = 0;

  constructor(vm: Viewmodel) {
    const steel = new THREE.MeshStandardMaterial({ color: 0x7d8f89, roughness: 0.62, metalness: 0.3 }); steel.name = 'gunpaint_locker'; const edge = new THREE.MeshStandardMaterial({ color: 0xc3cfca, roughness: 0.45, metalness: 0.4 }); edge.name = 'gunmetal_edge';
    const box = (w: number, hh: number, d: number, x: number, y: number, z: number, m = steel, tilt = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m); o.position.set(x, y, z); o.rotation.x = tilt; this.leaf.add(o); }, span = SLOTS * EVERY, hole = 0.50, side = (WIDE - hole) / 2;
    for (let i = 0; i <= SLOTS; i++) { const y = span / 2 - i * EVERY, thick = EVERY - OPEN; box(hole, thick, 0.003, 0, y, 0); box(hole, 0.0022, 0.010, 0, y - thick / 2, -0.004, edge, 0.5); } // pressed out of the sheet, so each has a lip that catches light
    for (const s of [-1, 1]) { box(side, 1.3, 0.003, s * (hole + side) / 2, 0, 0); box(0.0025, span + EVERY * 0.6, 0.008, s * hole / 2, 0, -0.003, edge); box(0.004, 1.3, 0.34, s * WIDE / 2, 0, 0.17); }
    box(hole, 0.6, 0.003, 0, span / 2 + 0.3 + (EVERY - OPEN) / 2, 0); box(hole, 0.6, 0.003, 0, -span / 2 - 0.3 - (EVERY - OPEN) / 2, 0);
    this.leaf.position.x = WIDE / 2; for (const o of this.leaf.children) o.position.x -= WIDE / 2; // hinged on the right
    this.door.add(this.leaf); this.door.name = 'locker'; this.door.visible = false; this.door.traverse(o => { o.frustumCulled = false; }); vm.hang(this.door);
  }
  get active() { return this.id !== 0; }
  /** Something opened it for you. */
  rip() { if (this.door.visible || this.id) { this.torn = 0; this.door.visible = !this.gentle; } }
  stop() { this.id = 0; this.torn = -1; this.door.visible = false; }

  /** Every frame, before the camera is set. id = `PlayerSnap.locker`. Turns `I`, and moves the feet so that the eye is at the door. */
  update(dt: number, id: number, I: Input, feet: THREE.Vector3): boolean {
    if (id !== this.id) {
      if (id) { this.facing = this.lockers.find(t => t.id === id)?.yaw ?? I.yaw; this.t = 0; this.turn = 0.4; this.torn = -1; this.door.visible = true; } else if (this.torn < 0) this.door.visible = false; this.id = id;
    }
    if (this.torn >= 0) { this.torn += dt; if (this.torn > TORN) { this.torn = -1; this.door.visible = this.id !== 0; } }
    this.crack = THREE.MathUtils.clamp(this.crack + (id && I.ads && this.t > SHUT ? dt : -dt) / PUSH, 0, 1);
    if (!id) return false; this.t += dt; feet.x += Math.sin(this.facing) * AT; feet.z += Math.cos(this.facing) * AT;
    const off = Math.atan2(Math.sin(I.yaw - this.facing), Math.cos(I.yaw - this.facing)), k = 1 - Math.exp(-14 * dt);
    // You back in, so the first thing is to turn round; after that the neck does what it can.
    if (this.turn > 0) { this.turn -= dt; I.yaw -= off * k; I.pitch -= I.pitch * k; } else I.yaw = this.facing + THREE.MathUtils.clamp(off, -SIDE, SIDE); I.pitch = THREE.MathUtils.clamp(I.pitch, -UP, UP); return true;
  }
  /** Once the camera is final: the door stays with the locker, not with the head. */
  place(cam: THREE.Camera): void {
    if (!this.door.visible) return; const d = this.door, l = this.leaf, r = this.torn < 0 ? 0 : this.torn / TORN;
    _q.copy(cam.quaternion).invert().multiply(_q2.setFromAxisAngle(_y, this.facing + Math.PI)); d.quaternion.copy(_q);
    d.position.set(0, 0, -OFF - r * 1.5).applyQuaternion(_q); d.position.y += r * 0.25;
    const shut = THREE.MathUtils.smoothstep(this.t, 0.02, SHUT); l.rotation.set(-r * 1.1, this.torn < 0 ? Math.max(1.5 * (1 - shut), CRACK * THREE.MathUtils.smootherstep(this.crack, 0, 1)) : r * 1.8, r * 0.9); l.position.y = 0;
  }
  /** Where the eye stands in one, above the feet. */
  static readonly EYE = EYE_STAND - 0.04;
}
