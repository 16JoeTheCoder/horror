// Keyboard and mouse to InputFrames. Uses physical key positions, so WASD works on any layout.
import type { HandSlot, InputFrame, WeaponSlot } from '../../../shared/protocol';

const DOUBLE_TAP = 260;
/** Held longer than this, T winds the torch instead of switching it. */
const WIND = 220;
/** Somebody who gets keys, wheel and buttons before the weapons do. True = taken, nobody else hears of it. */
export interface Grab { key(code: string): boolean; button(button: number): boolean; wheel(dir: 1 | -1): boolean }

export class Input {
  /** From the settings: how far the view turns for the same hand, and whether up is down. */
  speed = 1; invert = false;
  yaw = 0; pitch = 0; ads = false; light = true; weapon: HandSlot = 1;
  /** The gun that comes back when the trigger is pulled or a number is pressed while it hangs on its sling. */
  lastGun: WeaponSlot = 1;
  /** Extra aim offset from recoil; sent to the server so shots go where the crosshair is. */
  punchY = 0; punchX = 0;
  enabled = false;
  /** Slots that hold something: 4 once there is a shotgun. FpsController sets it. */
  slots: 3 | 4 = 3;
  /** Key pressed -> key meant. Everything in the game speaks of the keys meant; only this class knows the others. */
  keys: Record<string, string> = {};
  /** Hands free for the crank, and a lit torch that is failing: then every press on T hits it. FpsController sets both. */
  winds = false; failing = false;
  onKey?: (code: string) => void;
  /** BuildMode. */
  grab: Grab | null = null;
  /** The desk in St. Jude and the consoles (ui/Watch.ts, cctv/SecurityDesk.ts): asked before anybody else, true = the key was theirs and is nothing more. */
  desk: ((code: string) => boolean) | null = null;
  /** The cameras on the whole screen (cctv/SecurityDesk.ts, the drone): while it is there every key and button goes to it, and nobody walks, turns or shoots. key returns false for the few that pass. cursor: it uses the mouse pointer itself, so the pointer lock is not taken back. */
  view: { key(code: string): boolean; button(button: number): void; cursor?: boolean } | null = null;
  /** Active reload, FpsController sets both: while the magazine goes in Space never jumps, and while armed its press is the one `tap`. */
  reloading = false; armed = false;
  /** The gun is down: `lower` sets it. No shot and no aiming leaves this class, whatever is pressed. */
  building = false;
  /** Mouse button pressed while the game has the mouse: 0 left, 2 right. */
  onButton?: (button: number) => void;
  private down = new Set<string>();
  private pulse = new Set<string>(); private eaten = new Set<string>();
  private lastTap: Record<string, number> = {};
  private roll: -1 | 0 | 1 = 0;
  private clear = false;
  private fire = false; private firePulse = false;
  /** When T went down, 0 = it is up. A blow shorter than a tick still counts once. */
  private wound = 0; private blow = false;
  seq = 0;

  constructor(private canvas: HTMLElement, private qa: boolean) {
    addEventListener('keydown', e => {
      if (!this.enabled || (e.target as HTMLElement).tagName === 'INPUT') return;
      const code = this.keys[e.code] ?? e.code;
      if (['Space', 'Tab', 'KeyF', 'KeyD', 'KeyS', 'KeyR'].includes(code) || e.code.startsWith('Arrow')) if (!e.metaKey && !(e.ctrlKey && e.code === 'KeyR')) e.preventDefault();
      if (e.repeat || e.ctrlKey || e.metaKey) return;
      this.press(code);
    });
    addEventListener('keyup', e => { const code = this.keys[e.code] ?? e.code; this.down.delete(code); this.eaten.delete(code); if (code === 'KeyT') this.letGo(); });
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
    document.addEventListener('pointerlockchange', () => { if (!this.locked) this.release(); });
    addEventListener('mousemove', e => {
      if (!this.enabled || !this.locked || this.view) return;
      // Some Chromium builds report one huge delta when the lock engages.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      const k = 0.0021 * this.speed * (this.ads ? 0.65 : 1);
      this.yaw -= e.movementX * k; this.pitch = Math.min(1.45, Math.max(-1.45, this.pitch - e.movementY * k * (this.invert ? -1 : 1)));
    });
    addEventListener('mousedown', e => {
      if (this.enabled && this.view) { e.preventDefault(); if (this.locked || this.view.cursor) this.view.button(e.button); else this.lock(); return; }
      if (!this.enabled || !this.locked) return;
      if (this.grab?.button(e.button)) { e.preventDefault(); return; }
      if (e.button === 0) { if (this.weapon === 5) this.weapon = this.lastGun; this.fire = this.firePulse = true; }
      if (e.button === 2) this.ads = true;
      this.onButton?.(e.button);
    });
    addEventListener('mouseup', e => { if (e.button === 0) this.fire = false; if (e.button === 2) this.ads = false; });
    addEventListener('contextmenu', e => { if (this.enabled) e.preventDefault(); });
    addEventListener('wheel', e => { if (this.enabled && this.locked && !this.view && this.weapon !== 5 && e.deltaY && !this.grab?.wheel(e.deltaY > 0 ? 1 : -1)) { this.lastGun = ((this.weapon - 1 + (e.deltaY > 0 ? 1 : this.slots - 1)) % this.slots + 1) as WeaponSlot; this.weapon = this.lastGun; } }, { passive: true });
  }

  get locked() { return this.qa || document.pointerLockElement === this.canvas; }
  lock() {
    if (this.qa || this.locked) return;
    try { const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => undefined); } catch { /* needs a click; the resume button covers it */ }
  }
  release() { this.down.clear(); this.eaten.clear(); this.fire = this.ads = false; this.wound = 0; }

  get pulling() { return this.fire; }
  /** Hands off the trigger, or back on it. A button that is still held does not count until it is pressed again. */
  lower(on: boolean) { if (on === this.building) return; this.building = on; this.fire = this.firePulse = this.ads = false; }
  /** Put the gun on its sling: hands free, nothing in the middle of the picture. */
  sling() { if (this.weapon !== 5) { this.lastGun = this.weapon; this.weapon = 5; } }
  /** Bring back the gun that was slung. */
  draw() { if (this.weapon === 5) this.weapon = this.lastGun; }
  get slung() { return this.weapon === 5; }

  private press(c: string) {
    if (this.view) { if (!this.view.key(c)) this.onKey?.(c); return; }
    if (this.desk?.(c) || this.grab?.key(c)) return;
    this.down.add(c); this.pulse.add(c);
    const now = performance.now(), twice = now - (this.lastTap[c] ?? -1e9) < DOUBLE_TAP; this.lastTap[c] = twice ? -1e9 : now;
    if (c === 'KeyQ' || (c === 'KeyA' && twice)) this.roll = -1;
    if (c === 'KeyE' || (c === 'KeyD' && twice)) this.roll = 1;
    if (c === 'KeyR') this.clear = true; // one press, one blow on the slide: a held key repeats and never gets here
    if (c === 'Digit1' || c === 'Digit2' || c === 'Digit3' || (c === 'Digit4' && this.slots > 3)) { const n = Number(c[5]) as WeaponSlot; if (this.weapon === n) this.weapon = 5; else { this.lastGun = n; this.weapon = n; } } // the key of the gun in the hand puts it away
    if (c === 'KeyT') { this.wound = now; this.blow = this.winds && this.failing; }
    this.onKey?.(c);
  }

  /** A tap on T is the switch. A failing torch is hit instead, and once wound it stays as it was. */
  private letGo() { const t = this.wound; this.wound = 0; if (t && !(this.winds && (this.failing || performance.now() - t >= WIND))) this.light = !this.light; }
  private get winding() { return this.winds && (this.blow || (this.wound > 0 && (this.failing || performance.now() - this.wound >= WIND))); }

  /** A feature has used this press up: the server never hears of it. `held` still tells whether the key is down. */
  take(c: string) { this.pulse.delete(c); if (this.down.delete(c)) this.eaten.add(c); }
  held(c: string) { return this.down.has(c) || this.eaten.has(c); }
  /** Two keys as -1..1, right now, for what has to answer before the next tick. */
  axis(p: string, n: string) { return (this.down.has(p) ? 1 : 0) - (this.down.has(n) ? 1 : 0); }

  /** One fixed-tick sample. Presses shorter than a tick still register once. */
  sample(): InputFrame {
    // Somebody else has the screen (a security desk, the drone): the body stands still, whatever is held.
    if (this.view) {
      this.pulse.clear(); this.firePulse = false; this.roll = 0; this.clear = this.blow = false;
      return { seq: ++this.seq, move_x: 0, move_z: 0, yaw: this.yaw + this.punchY, pitch: Math.min(1.5, Math.max(-1.5, this.pitch + this.punchX)), jump: false, sprint: false, crouch: false, ads: false, fire: false, reload: false, clear_jam: false, revive: false, flashlight: this.light, crank: false, mag_check: false, carry: false, horn: false, hold: false, tap: false, throw_kind: 0, roll_dir: 0, weapon_slot: this.weapon };
    }
    const k = (c: string) => this.down.has(c) || this.pulse.has(c), axis = (p: string, n: string) => (k(p) ? 1 : 0) - (k(n) ? 1 : 0);
    if (this.weapon === 5 && (this.fire || this.firePulse)) this.weapon = this.lastGun; // the trigger brings it back
    const f: InputFrame = {
      seq: ++this.seq, move_x: axis('KeyD', 'KeyA'), move_z: axis('KeyW', 'KeyS'),
      yaw: this.yaw + this.punchY, pitch: Math.min(1.5, Math.max(-1.5, this.pitch + this.punchX)),
      jump: k('Space') && !this.reloading, sprint: k('ShiftLeft') || k('ShiftRight'), crouch: k('KeyC'), ads: this.ads && !this.building, fire: (this.fire || this.firePulse) && !this.building,
      reload: k('KeyR'), clear_jam: this.clear, revive: k('KeyF'), flashlight: this.light, crank: this.winding, mag_check: k('KeyV'), carry: this.pulse.has('KeyG'), horn: k('KeyH'), hold: k('KeyB'), tap: this.armed && this.pulse.has('Space'),
      throw_kind: this.pulse.has('KeyZ') ? 1 : this.pulse.has('KeyX') ? 2 : 0, roll_dir: this.roll, weapon_slot: this.weapon,
    };
    this.pulse.clear(); this.firePulse = false; this.roll = 0; this.clear = this.blow = false; return f;
  }
}
