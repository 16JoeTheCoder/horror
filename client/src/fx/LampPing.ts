import * as THREE from 'three';
import { LAMP_PING_SEC } from '../../../shared/protocol';

/** Two short, two long: nobody takes it for a loose wire. Pairs of on and off, in shares of the whole. */
const CODE = [0.02, 0.09, 0.15, 0.22, 0.34, 0.56, 0.64, 0.86];

/** The dead have one word: the lamp above a friend answers them. One light for all of them, always in the scene, so that nothing compiles when it comes on. */
export class LampPing {
  /** Reduced flashes: one slow swell. */
  gentle = false;
  private light = new THREE.PointLight(0xffd9a0, 0, 11, 1.4); private t = LAMP_PING_SEC; private span = LAMP_PING_SEC;
  constructor(scene: THREE.Scene) { this.light.name = 'lamp_ping'; this.light.position.set(0, -60, 0); scene.add(this.light); }
  start(p: readonly number[], seconds: number): void { this.light.position.set(p[0], p[1] - 0.15, p[2]); this.span = Math.max(0.5, seconds); this.t = 0; }
  update(dt: number): void {
    if (this.t >= this.span) { this.light.intensity = 0; return; }
    this.t += dt; const k = Math.min(1, this.t / this.span); let on = 0; for (let i = 0; i < CODE.length; i += 2) if (k >= CODE[i] && k < CODE[i + 1]) on = 1;
    this.light.intensity = 26 * (this.gentle ? 0.45 * Math.sin(k * Math.PI) : on);
  }
  clear(): void { this.t = this.span; this.light.intensity = 0; }
}
