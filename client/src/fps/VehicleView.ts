// On a seat of the Mule. The body goes where the cart is drawn, 100 ms in the past like everybody else; the head is your own. The
// rim answers the keys at once (entities/Mule.ts draws it, Hands.ts holds it), so the wheel never feels late even though the
// cart is. Against motion sickness the head keeps its own horizon: it leans a third as far as the cart, never beyond 6 degrees.
import * as THREE from 'three';
import design from '../../../shared/game_design.json';
import type { Input } from './Input';

const SEATS = design.vehicle.seats, /** Feet below the seat anchor (vehicle.rs). */ FEET = 0.45, ROLL = 5.5 * Math.PI / 180, PITCH = 4 * Math.PI / 180, SHARE = 0.34;
/** How far the head may stay behind when the cart bounces, metres, and how long getting on turns you to the front. */
const SPRING = 0.07, TURN = 0.55;
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _a = new THREE.Vector3();

export class VehicleView {
  /** Reduced motion: no lean and no bounce at all. */
  gentle = false;
  /** Lean of the head, radians. FpsController adds them. */
  roll = 0; pitch = 0;
  /** -1..1, what the driver presses now, + = right. For Hands and for `Mules.steer`. */
  wheel = 0;
  private yaw = NaN; private y = 0; private vy = 0; private turn = 0; private on = 0;

  /** Every frame. root = the cart as drawn, null = on foot. Writes where the feet are; turns `I` with the cart. */
  update(dt: number, id: number, seat: number, root: THREE.Object3D | null, I: Input, out: THREE.Vector3): boolean {
    this.wheel = root && seat === 0 ? I.axis('KeyD', 'KeyA') : 0;
    if (!root) { this.on = 0; this.yaw = NaN; const k = Math.exp(-8 * dt); this.roll *= k; this.pitch *= k; return false; }
    const q = root.quaternion; _f.set(0, 0, 1).applyQuaternion(q); _u.set(0, 1, 0).applyQuaternion(q); const heading = Math.atan2(_f.x, _f.z), fresh = this.on !== id;
    const s = SEATS[seat] ?? SEATS[0]; out.set(s[0], s[1] - FEET, s[2]).applyQuaternion(q).add(root.position);
    if (fresh) { this.on = id; this.yaw = heading; this.y = out.y; this.vy = 0; this.turn = seat === 0 ? TURN : 0; }
    // Looking ahead stays looking ahead in a bend. On getting to the wheel you turn to the road, unless you were looking there.
    const d = Math.atan2(Math.sin(heading - this.yaw), Math.cos(heading - this.yaw)); this.yaw = heading; I.yaw += d;
    if (this.turn > 0) { this.turn -= dt; const off = Math.atan2(Math.sin(heading - I.yaw), Math.cos(heading - I.yaw)), k = 1 - Math.exp(-8 * dt); I.yaw += off * k; I.pitch += (-0.12 - I.pitch) * k; }
    // The neck takes the bumps: a soft spring up and down, and only so far.
    for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 1 / 120) { const h = Math.min(left, 1 / 120); this.vy += ((out.y - this.y) * 260 - this.vy * 26) * h; this.y += this.vy * h; }
    const lag = THREE.MathUtils.clamp(this.y - out.y, -SPRING, SPRING); this.y = out.y + lag; if (!this.gentle) out.y += lag;
    // The cart's lean as seen from where the head looks.
    const sin = Math.sin(I.yaw), cos = Math.cos(I.yaw), side = _a.set(-cos, 0, sin).dot(_u), fore = _a.set(sin, 0, cos).dot(_u), k = 1 - Math.exp(-6 * dt), c = THREE.MathUtils.clamp;
    this.roll += ((this.gentle ? 0 : c(-side * SHARE, -ROLL, ROLL)) - this.roll) * k; this.pitch += ((this.gentle ? 0 : c(-fore * SHARE, -PITCH, PITCH)) - this.pitch) * k; return true;
  }
  stop() { this.on = 0; this.yaw = NaN; this.roll = this.pitch = this.wheel = 0; }
}
