// The electricity of St. Jude. Every lamp hangs on a circuit of its own (`jude.circuit` in textures/kit.ts) and the light on the walls is
// baked, so all of this is sixty-four numbers a frame: tubes that hum, stutter, strike and die in a row, floods, a sagging grid, and the
// red lamps that turn when there is no grid. The server only says when. What walks is lit by one real lamp, which hangs wherever it matters.
import * as THREE from 'three';
import { CUE, type WatchSnap } from '../../../../shared/protocol';
import { FILAMENT, jude, kitLight } from '../../textures/kit';
import { CIRCUITS, DEEP, FLOOD0, TUBE0, type Lamp, type Plan } from './plan';

/** Seconds from one tube of a cascade to the next, how long each stays dead (the server waits 14 s between two), and how long a breach announces itself. */
const STEP = 0.4, DEAD = 7, TELEGRAPH = 3.5;
/** Three o'clock: seconds in which the dark runs from the far ends to the hub (the blow on the glass falls at 4.4), how long it stays, and how long the light takes to come back out. */
const WAVE = 4.1, NIGHT = 6, RETURN = 3.6;
/** Old tubes: more green than white, and never teal, which belongs to the dam. */
const TUBE = new THREE.Vector3(2.75, 3.05, 2.30), WHITE = new THREE.Color(0.90, 1, 0.76), WARM = new THREE.Color(1, 0.56, 0.24), RED = new THREE.Color(1, 0.05, 0.025);
/** Turns of the red lamps in rad/s, their reach (textures/kit.ts), and below how much power the light sags. */
const TURN = 3.4, REACH = 18, LOW = 28;
/** The real lamp: its strength per unit of `Lamp.power`. */
const POWER = 5;
const { clamp, smoothstep } = THREE.MathUtils, hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

interface Circuit { flood: number; on: boolean; since: number; level: number; dies: number; back: number; seed: number; bad: boolean; tube: boolean }

/** Drives `jude.circuit`, the beacons and the one real lamp. Built once with the app, so no shader is compiled again for it. */
export class Lights {
  /** Reduced flashes: everything fades, nothing flickers, the red lamps glow and do not turn. */
  gentle = false;
  /** The one that was built last, for the cameras: they borrow its lamp for a picture. */
  static now: Lights | null = null;
  private plan: Plan | null = null; private list: Circuit[] = []; private rows: { at: number; circuits: number[] }[][] = [];
  private asked: [number, number, number][] = []; private t = 0; private power = 100; private floods = 0; private red = 0; private breach = 0; private warm = 0.9;
  private lamp = new THREE.PointLight(0xffffff, 0, 13, 1.5); private hung: Lamp | null = null; private next: Lamp | null = null; private fade = 0; private look = 0;
  private kept = { p: new THREE.Vector3(), c: new THREE.Color(), i: 0, b: [0, 1, 2, 3].map(() => new THREE.Vector4()) }; private slots: number[] = [-1, -1, -1, -1];

  constructor(readonly scene: THREE.Scene) { this.lamp.name = 'jude_lamp'; this.lamp.position.set(0, -60, 0); scene.add(this.lamp); Lights.now = this; }

  build(plan: Plan): void {
    this.clear(); this.plan = plan; const tubes = new Set(plan.lamps.filter(l => l.kind === 'tube' || l.kind === 'bulb').map(l => l.circuit));
    for (let c = 0; c < CIRCUITS; c++) { const flood = c >= FLOOD0 && c < TUBE0 ? c - FLOOD0 : -1; this.list.push({ flood, on: flood < 0, since: 99, level: flood < 0 ? 1 : 0, dies: Infinity, back: -1, seed: hash(c + 1), bad: c >= TUBE0 && hash(c * 3.7 + 2) > 0.82, tube: tubes.has(c) }); }
    // Lamps side by side die together: a wing is a row of steps from the hub outward.
    this.rows = plan.wings.map((lamps, w) => {
      const out: { at: number; circuits: number[] }[] = [], far = (l: Lamp) => w % 2 ? Math.abs(l.p.x) : Math.abs(l.p.z);
      for (const l of [...lamps].sort((a, b) => far(a) - far(b))) { const last = out[out.length - 1]; if (last && far(l) - last.at < 1.6) last.circuits.push(l.circuit); else out.push({ at: far(l), circuits: [l.circuit] }); } return out;
    });
  }
  clear(): void {
    this.plan = null; this.list = []; this.rows = []; this.asked = []; this.power = 100; this.floods = this.red = this.breach = this.fade = this.look = 0; this.hung = this.next = null; this.slots.fill(-1); this.lamp.intensity = 0; this.lamp.position.set(0, -60, 0);
    jude.circuit.value.fill(1); for (const b of kitLight.beacons.value) b.set(0, 0, 0, 0); kitLight.spin.value.set(0, 0);
  }
  cue(id: number, b: Uint8Array): void {
    if (id === CUE.cascade) this.asked.push([b[0], b[1], b[2] > 127 ? -1 : 1]); else if (id === CUE.breach) this.breach = TELEGRAPH;
  }
  /** All four wings at once is not four cascades but one: whatever hangs furthest out goes first, whichever wing it is in, and the hall round the booth last. */
  private begin() {
    const asked = this.asked; if (!asked.length) return; if (new Set(asked.map(a => a[0])).size < 4) for (const a of asked) this.cascade(...a);
    else {
      const all = this.rows.slice(0, 4).flat().map(r => ({ at: r.at, circuits: r.circuits })), hub = this.plan!.lamps.filter(l => l.wing < 0 && l.circuit >= TUBE0); all.push({ at: 13, circuits: hub.map(l => l.circuit) });
      const far = Math.max(...all.map(r => r.at)); for (const r of all) { const k = (r.at - 13) / (far - 13); r.circuits.forEach((c, i) => { const o = this.list[c]; o.dies = this.t + (1 - k) * WAVE + i * 0.03; o.back = this.t + WAVE + NIGHT + k * RETURN + i * 0.05; }); }
    } asked.length = 0;
  }
  /** `start` counts in 4.5 m from the door of the wing (watch.rs). From there one after another, and each comes back by itself. */
  private cascade(wing: number, start: number, dir: number) {
    const rows = this.rows[wing]; if (!rows?.length) return; const at = 17 + (start + 0.5) * 4.5; let i = 0; if (start >= 9 && dir < 0) i = rows.length - 1; else rows.forEach((r, k) => { if (Math.abs(r.at - at) < Math.abs(rows[i].at - at)) i = k; });
    for (let n = 0; rows[i]; i += dir, n++) for (const c of rows[i].circuits) { const o = this.list[c], dies = this.t + n * STEP; o.dies = dies; o.back = dies + DEAD + o.seed * 0.8; }
  }
  sync(s: WatchSnap): void { this.power = s.power; this.floods = s.lights; }

  update(dt: number, camera: THREE.Vector3, blackout: boolean): void {
    const plan = this.plan; if (!plan) return; const t = this.t += dt, soft = this.gentle, out = jude.circuit.value, sag = blackout ? 0 : smoothstep(LOW - this.power, 0, LOW - 3); jude.time.value = t; this.begin(); this.breach = Math.max(0, this.breach - dt);
    for (let c = 0; c < this.list.length; c++) { const o = this.list[c]; this.run(o, c, dt, !blackout && !(t >= o.dies && t < o.back) && (o.flood < 0 || (this.floods >> o.flood & 1) === 1), sag); out[c] = o.level; }
    // Fire needs no grid. A candle is never still, except for those who asked for it.
    this.warm = soft ? 0.9 : 0.82 + 0.13 * Math.sin(t * 8.3) * Math.sin(t * 3.1 + 1) + 0.07 * Math.sin(t * 23); this.red += clamp((blackout ? 1 : 0) - this.red, -dt / (soft ? 1.6 : 0.12), dt / (soft ? 1.6 : 0.12));
    for (const v of kitLight.tones.value) v.copy(TUBE); kitLight.tones.value[2].copy(FILAMENT); kitLight.lamps.value.set(out[0], this.red, this.warm); kitLight.spin.value.set(t * TURN % (Math.PI * 2), soft ? 1 : 0);
    this.beacons(camera); this.hang(dt, camera);
  }
  private run(o: Circuit, c: number, dt: number, want: boolean, sag: number) {
    if (want !== o.on) { o.on = want; o.since = 0; } o.since += dt; const t = this.t, s = o.since, ph = o.seed * 40, soft = this.gentle; let k = want ? 1 : 0;
    if (soft) { if (want && c === 0 && this.breach > 0) k = 0.7; k *= 1 - 0.5 * sag; o.level += (k - o.level) * (1 - Math.exp(-dt * 1.8)); if (!want && o.level < 0.004) o.level = 0; return; }
    if (!want) { o.level = o.flood < 0 && s < 0.05 ? 1.35 : 0.14 * Math.exp(-s * 4.5); if (o.level < 0.004) o.level = 0; return; } // a last flash, then the ends glow out
    if (o.flood >= 0) k = 0.5 + 0.5 * smoothstep(s, 0, 0.9); // metal halide: there at once, bright a second later
    else {
      const strike = 0.35 + o.seed * 1.3; if (s < strike) k = hash(Math.floor(s * 15) + ph) > 0.62 ? 0.75 : 0.05;
      else {
        k = 0.97 + 0.03 * Math.sin(t * 38 + ph); const every = 3.5 + o.seed * 4, turn = Math.floor(t / every + ph), into = (t / every + ph - turn) * every; // some tubes are nearly done, and with little power all of them
        if (o.tube && c > 0 && hash(turn + ph) < (o.bad ? 0.6 : 0) + sag * 0.45 && into < 0.7) k *= hash(Math.floor(into * 17) + turn) > 0.45 ? 1 : 0.18;
      }
      if (c === 0 && this.breach > 0) k *= hash(Math.floor(this.breach * 13)) > 0.5 ? 1 : 0.35;
    }
    o.level = k * (1 - sag * (0.48 + 0.12 * Math.sin(t * 2.1) + 0.05 * Math.sin(t * 11 + ph)));
  }

  /** The four red lamps nearest to a point. Each keeps its slot, or it would jump in its turn. */
  private beacons(p: THREE.Vector3) {
    const all = this.plan!.strobes, B = kitLight.beacons.value; if (this.red <= 0) { for (const b of B) b.w = 0; this.slots.fill(-1); return; }
    const near = all.map((_, i) => i).sort((a, b) => all[a].distanceToSquared(p) - all[b].distanceToSquared(p)).slice(0, 4), free = near.filter(i => !this.slots.includes(i));
    for (let k = 0; k < 4; k++) if (!near.includes(this.slots[k])) this.slots[k] = free.shift() ?? -1;
    for (let k = 0; k < 4; k++) { const q = all[this.slots[k]]; if (q) B[k].set(q.x, q.y, q.z, this.red); else B[k].w = 0; }
  }

  // ---------- the one real lamp ----------
  private best(p: THREE.Vector3): Lamp | null {
    const plan = this.plan!, room = plan.roomAt(p.x, p.y, p.z, 0.1); let best: Lamp | null = null, top = 0.02;
    for (const l of plan.lamps) { const d2 = l.p.distanceToSquared(p); if (d2 > 260 || (l.room !== room && l.kind !== 'flood')) continue; const e = l.power * (l.warm ? this.warm : jude.circuit.value[l.circuit]) / (4 + d2) * (l === this.hung ? 1.4 : 1); if (e > top) { top = e; best = l; } } return best;
  }
  private put(l: Lamp | null, p: THREE.Vector3, k: number) {
    const o = this.lamp; if (this.red > 0.5) {
      let q: THREE.Vector3 | null = null, d = REACH * REACH; for (const s of this.plan!.strobes) { const e = s.distanceToSquared(p); if (e < d) { d = e; q = s; } }
      if (q) { o.position.copy(q); o.color.copy(RED); o.intensity = 16 * this.red * (this.gentle ? 0.45 : 0.12 + Math.max(0, Math.sin(this.t * TURN)) ** 6); return; } if (!l?.warm) { o.intensity = 0; return; }
    }
    if (!l) { o.intensity = 0; return; } o.position.copy(l.p); if (l.dir) o.position.addScaledVector(l.dir, 2.2); else if (l.p.y > DEEP + 3 || l.p.y < 0) o.position.y -= 0.35;
    o.color.copy(l.warm ? WARM : WHITE); o.intensity = POWER * Math.min(l.power, 4) * k * (l.warm ? this.warm : jude.circuit.value[l.circuit]);
  }
  private hang(dt: number, p: THREE.Vector3) {
    if ((this.look -= dt) <= 0) { this.look = 0.2; this.next = this.best(p); }
    if (this.hung !== this.next) { this.fade -= dt * 6; if (this.fade <= 0) { this.fade = 0; this.hung = this.next; } } else this.fade = Math.min(1, this.fade + dt * 6); this.put(this.hung, p, this.fade);
  }
  /** For one picture from somewhere else: the lamp and the red lights go to `p`. Give them back afterwards. */
  borrow(p: THREE.Vector3): void {
    if (!this.plan) return; const o = this.lamp, k = this.kept; k.p.copy(o.position); k.c.copy(o.color); k.i = o.intensity; kitLight.beacons.value.forEach((b, i) => k.b[i].copy(b));
    if (this.red > 0) { const all = [...this.plan.strobes].sort((a, b) => a.distanceToSquared(p) - b.distanceToSquared(p)); kitLight.beacons.value.forEach((b, i) => { const q = all[i]; if (q) b.set(q.x, q.y, q.z, this.red); else b.w = 0; }); }
    this.put(this.best(p), p, 1); o.updateMatrixWorld();
  }
  giveBack(): void { if (!this.plan) return; const o = this.lamp, k = this.kept; o.position.copy(k.p); o.color.copy(k.c); o.intensity = k.i; o.updateMatrixWorld(); kitLight.beacons.value.forEach((b, i) => b.copy(k.b[i])); }
}
