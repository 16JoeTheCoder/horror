// An explosion: a grenade or a drum. One flash from the light the guns already have, a ball of fire, sparks, and smoke that stands for a
// while. What it does to the camera is FpsController's, what it does to the ears audio/Gear.ts'.
import * as THREE from 'three';
import type { Vec3 } from '../../../shared/protocol';
import type { Effects } from './Effects';
import type { Mote, Motes } from './Motes';

const FIRE: Mote = { life: 0.34, from: 0.5, to: 1.9, r: 2.7, g: 0.86, b: 0.17, cover: 0.05, lift: 2.5, drag: 5, streak: 0 };
const HEART: Mote = { life: 0.16, from: 0.8, to: 3.1, r: 5, g: 2.6, b: 0.9, cover: 0, lift: 0, drag: 0, streak: 0 };
const SPARK: Mote = { life: 0.95, from: 0.022, to: 0.008, r: 22, g: 8.5, b: 2.2, cover: 0, lift: -11, drag: 0.9, streak: 0.034 };
const SMOKE: Mote = { life: 3.8, from: 0.7, to: 3.3, r: 0.030, g: 0.028, b: 0.027, cover: 0.62, lift: 0.45, drag: 1.9, streak: 0 };
const DUST: Mote = { life: 1.9, from: 0.3, to: 1.9, r: 0.046, g: 0.040, b: 0.032, cover: 0.42, lift: -0.1, drag: 2.6, streak: 0 };
const at = new THREE.Vector3(), rnd = (a: number) => (Math.random() - 0.5) * 2 * a;

export class Blast {
  /** Reduced flashes: no white heart, and the light is the dimmed one of Effects. */
  gentle = false;
  constructor(private fx: Effects, private motes: Motes) {}
  /** The `explosion` event. radius 6.5 = a grenade, 5 = a drum, which burns more than it bangs. */
  at(p: Vec3, radius: number): void {
    const k = radius / 6.5, M = this.motes, [x, y, z] = p, drum = radius < 6; at.set(x, y + 0.7, z); this.fx.blast(at, k);
    if (!this.gentle) M.add(HEART, x, y + 0.3, z, 0, 0, 0, k);
    for (let i = 0; i < (drum ? 16 : 10); i++) M.add(FIRE, x + rnd(0.4), y + 0.2 + Math.random() * 0.5, z + rnd(0.4), rnd(7), 1 + Math.random() * (drum ? 9 : 6), rnd(7), (this.gentle ? 0.5 : 1) * (0.7 + Math.random() * 0.5));
    for (let i = 0; i < 34; i++) { const a = Math.random() * 6.283, u = 5 + Math.random() * 11; M.add(SPARK, x, y + 0.2, z, Math.cos(a) * u, 2 + Math.random() * 9, Math.sin(a) * u, 0.5 + Math.random() * 0.6); }
    for (let i = 0; i < 13; i++) M.add(SMOKE, x + rnd(0.9), y + 0.3 + Math.random() * 0.9, z + rnd(0.9), rnd(4), 1 + Math.random() * 3.4, rnd(4), 0.8 + Math.random() * 0.3);
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283 + rnd(0.2), u = 7 + Math.random() * 4; M.add(DUST, x + Math.cos(a) * 0.4, y + 0.15, z + Math.sin(a) * 0.4, Math.cos(a) * u, 0.4 + Math.random(), Math.sin(a) * u, 0.9); }
  }
}
