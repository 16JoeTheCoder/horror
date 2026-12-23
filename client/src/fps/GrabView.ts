// In its hands, seen from inside: 0.9 s in front of a jaw, or up to six seconds over a shoulder on the way into the trees. The
// body hangs where the server hangs it; this only turns the head and says what is in front of the lens. The mouse still works
// all the while, roughly: that is how you shoot your way out.
//   Shrieker: your head is wrenched round into the jaw. Lurker: a pale hand closes over the lens, and then opens.
//   Brute, and anything that drags: you go up, and the ground and your friends get smaller.
import * as THREE from 'three';
import design from '../../../shared/game_design.json';
import type { EnemyKind } from '../../../shared/protocol';
import { EYE_CROUCH } from '../../../shared/protocol';
import type { MonsterPose } from '../net/MonsterPose';
import { grasp } from './ArmShapes';
import type { Input } from './Input';
import type { Viewmodel } from './Viewmodel';

const SIZE = design.enemies as unknown as Record<EnemyKind, { height: number; radius: number }>;
/** Seconds the first wrench takes, how far you can still look away from what holds you, and how hard it pulls you back. */
const WRENCH = 0.30, FREE = 0.24, FREE_DRAG = 1.0, PULL = 9;
/** Lurker: the hand is there, starts to open, is open, and closes again before the end. Seconds. */
const SHUT = 0.10, OPENS = 0.34, OPEN = 0.62, AGAIN = 0.80;
const ramp = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const _h = new THREE.Vector3();

/** Seconds an event waits for its snapshot before it counts as void. */
const TOLD = 0.5;

export class GrabView {
  /** Reduced flashes or reduced motion: the head turns slowly, nothing shakes or rolls, and the hand is just there. */
  gentle = false;
  /** Monster id, 0 = free. */
  by = 0; drag = false;
  /** Roll of the camera, how far it leans towards the face (metres), and what the lens opens up by (degrees). FpsController adds them. */
  roll = 0; lean = 0; wide = 0; readonly face = new THREE.Vector3();
  private kind: EnemyKind = 'brute'; private t = 0; private kick = 1; private hand = new THREE.Group(); private fingers: THREE.Mesh[] = []; private near = 0; private told = 0;

  constructor(vm: Viewmodel) {
    const g = grasp(); this.hand.add(g.palm, ...g.fingers); this.fingers = g.fingers; this.hand.name = 'pale_hand'; this.hand.visible = false;
    this.hand.traverse(o => { o.frustumCulled = false; o.castShadow = o.receiveShadow = false; }); vm.hang(this.hand);
  }
  get active() { return this.by !== 0; }
  /** The `grab` event of the local player. It may come before or after the snapshot that says the same. Without it (a reconnect) `update` starts by itself. */
  start(by: number, kind: EnemyKind, drag: boolean) { this.told = TOLD; if (this.by === by) { this.drag = drag; return; } this.by = by; this.kind = kind; this.drag = drag; this.t = 0; this.kick = Math.random() < 0.5 ? -1 : 1; }
  /** Saved, dropped, downed, dead, or the match is over. */
  stop() { this.by = 0; this.told = 0; }

  /** Feet of the body it holds: `socket` in grab.rs, on the pose that is drawn. */
  place(m: MonsterPose, out: THREE.Vector3): THREE.Vector3 {
    const { height, radius } = SIZE[m.kind], ahead = this.drag ? -0.35 : radius + 0.42, up = this.drag ? Math.max(0.4, height - 1) : Math.min(0.9, Math.max(0.2, height - EYE_CROUCH - 0.1));
    return out.set(m.x + Math.sin(m.yaw) * ahead, m.y + up, m.z + Math.cos(m.yaw) * ahead);
  }

  /** Every frame, before the camera is set. m = the monster as drawn, head = its head; eye = where the lens is. Turns `I`. */
  update(dt: number, by: number, m: MonsterPose | null, head: THREE.Object3D | null, eye: THREE.Vector3, I: Input): void {
    if (by) { if (this.by !== by && m) this.start(by, m.kind, false); this.told = 0; } else if ((this.told -= dt) <= 0) this.by = this.told = 0; const calm = this.gentle ? 0 : 1;
    if (this.by && m) {
      this.t += dt; const t = this.t;
      if (head) head.getWorldPosition(this.face); else this.face.set(m.x, m.y + SIZE[m.kind].height * 0.88, m.z);
      _h.subVectors(this.face, eye); const flat = Math.hypot(_h.x, _h.z), back = this.drag;
      // Dragged, you look back at where you were. Lifted, you look at it, whether you want to or not.
      const yaw = back ? m.yaw + Math.PI : Math.atan2(_h.x, _h.z), pitch = back ? -0.22 : THREE.MathUtils.clamp(Math.atan2(_h.y, flat), -0.85, 0.75), dy = wrap(yaw - I.yaw), dp = pitch - I.pitch;
      const first = t < (this.gentle ? 0.6 : WRENCH), free = back ? FREE_DRAG : FREE, k = 1 - Math.exp(-(first ? (this.gentle ? 6 : 24) : PULL) * dt), past = (d: number) => first ? d : Math.sign(d) * Math.max(0, Math.abs(d) - free);
      I.yaw += past(dy) * k; I.pitch = THREE.MathUtils.clamp(I.pitch + past(dp) * k, -1.45, 1.45);
      // Roughly is the best aim there is: it is shaken, not blocked.
      const shake = calm * (back ? 0.010 + 0.0016 * m.speed : this.kind === 'shrieker' ? 0.026 : 0.014); I.punchY += (Math.sin(t * 41) + Math.sin(t * 67 + 1)) * shake * dt * 9; I.punchX += (Math.sin(t * 53 + 2) + Math.sin(t * 31)) * shake * dt * 9;
      const snap = this.kind === 'shrieker' && !back ? this.kick * 0.42 * ramp(0, 0.12, t) * (1 - ramp(0.16, 0.5, t)) : 0, sway = back ? Math.sin(t * 9) * 0.05 : Math.sin(t * 7) * 0.03;
      this.roll += ((snap + sway) * calm - this.roll) * (1 - Math.exp(-26 * dt));
      this.lean += ((back ? 0 : (this.kind === 'shrieker' ? 0.24 : 0.10) * ramp(0.1, 0.85, t)) - this.lean) * (1 - Math.exp(-12 * dt)); this.wide += ((back ? 4 : 9 * ramp(0.1, 0.8, t)) * calm - this.wide) * (1 - Math.exp(-9 * dt));
    } else { const k = Math.exp(-10 * dt); this.roll *= k; this.lean *= k; this.wide *= k; if (Math.abs(this.roll) < 1e-3) this.roll = 0; }
    this.cover(dt);
  }

  /** The hand over the lens: from above, so close that there is nothing but skin. Then it draws back, and between the opening fingers is the face. */
  private cover(dt: number) {
    const on = this.by !== 0 && this.kind === 'lurker' && !this.drag, t = this.t; this.near += ((on ? 1 : 0) - this.near) * (1 - Math.exp(-(on ? 30 : 16) * dt)); if (!on && this.near < 0.03) this.near = 0;
    this.hand.visible = this.near > 0; if (!this.near) return; const open = ramp(OPENS, OPEN, t) * (1 - 0.85 * ramp(AGAIN, AGAIN + 0.12, t)), out = 1 - this.near * ramp(-0.05, SHUT, t + 0.02), tremble = this.gentle ? 0 : Math.sin(t * 38) * 0.004;
    this.hand.position.set(0.012 + out * 0.10 + tremble + open * 0.028, 0.040 + out * 0.30 + open * 0.070, -0.066 - open * 0.150); this.hand.rotation.set(-0.10 + open * 0.06, 0.06, 0.16 + open * 0.10);
    for (let i = 0; i < 4; i++) { const f = this.fingers[i], u = i - 1.5; f.rotation.set(0.04 - open * 0.22, 0, u * (0.02 + open * 0.30)); }
    this.fingers[4].rotation.set(-open * 0.2, 0, 0.12 + open * 0.42);
  }
}
