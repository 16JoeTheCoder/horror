// A flare or a grenade out of the left hand; the gun stays in the right. Up beside the ear, forward through the edge of the
// picture, and gone: what flies from there on is the server's (fx/Flare.ts). Hands.ts asks where the palm is.
import * as THREE from 'three';
import type { ThrowKind } from '../../../shared/protocol';
import type { Palm } from './Hands';

/** Seconds, then the palm in camera space. It lets go at FREE. */
const PATH = [[0, -0.30, -0.42, -0.44], [0.10, -0.33, -0.06, -0.42], [0.19, -0.10, -0.02, -0.66], [0.30, 0.04, -0.22, -0.68], [0.46, -0.10, -0.50, -0.52]] as const;
const FREE = 0.19, OVER = PATH[PATH.length - 1][0];
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class Throw {
  /** What is in the hand, both hidden. Hands.ts hangs it in front of the camera. */
  readonly held = new THREE.Group(); private items: Record<ThrowKind, THREE.Object3D>; private kind: ThrowKind = 'flare'; private t = -1;

  constructor() {
    const mat = (name: string, color: number, roughness: number) => { const m = new THREE.MeshStandardMaterial({ color, roughness }); m.name = name; return m; }, red = mat('flare_paper', 0xa8231a, 0.8), cap = mat('flare_cap', 0xc9b98d, 0.7), olive = mat('gunpaint_frag', 0x3f4a30, 0.6), steel = mat('gunmetal_lever', 0x777c80, 0.4);
    const part = (g: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, y: number, x = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, 0); g.add(o); };
    const flare = new THREE.Group(), frag = new THREE.Group(); part(flare, new THREE.CylinderGeometry(0.0125, 0.0125, 0.20, 12), red, 0.03); part(flare, new THREE.CylinderGeometry(0.0145, 0.0145, 0.035, 12), cap, 0.135);
    part(frag, new THREE.SphereGeometry(0.031, 14, 10).scale(1, 1.22, 1), olive, 0); part(frag, new THREE.CylinderGeometry(0.011, 0.013, 0.024, 10), steel, 0.045); part(frag, new THREE.BoxGeometry(0.010, 0.062, 0.014), steel, 0.022, 0.032);
    this.items = { flare, frag }; for (const o of [flare, frag]) { o.visible = false; this.held.add(o); }
  }
  get on() { return this.t >= 0; }
  start(kind: ThrowKind) { this.kind = kind; this.t = 0; }
  stop() { this.t = -1; this.items.flare.visible = this.items.frag.visible = false; }
  /** Every frame. */
  update(dt: number) { if (this.t < 0) return; this.t += dt; if (this.t > OVER) { this.stop(); return; } this.items.flare.visible = this.kind === 'flare' && this.t < FREE; this.items.frag.visible = this.kind === 'frag' && this.t < FREE; }
  /** Where the palm is now; what it holds goes with it. */
  pose(l: Palm) {
    const t = Math.max(0, this.t); let i = 1; while (i < PATH.length - 1 && t > PATH[i][0]) i++; const a = PATH[i - 1], b = PATH[i], k = THREE.MathUtils.smoothstep(t, a[0], b[0]), u = THREE.MathUtils.smoothstep(t, 0.08, 0.24);
    l.p.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
    // The palm looks forward when it lets go, the wrist whips after it.
    l.back.set(-0.70, 0.15, 0.70).lerp(_a.set(-0.35, 0.80, 0.45), u).normalize(); l.wrist.set(-0.35, -0.88, 0.32).lerp(_b.set(-0.42, -0.35, 0.84), u).normalize(); l.curl = this.t < FREE ? 'grip' : 'flat';
    this.held.position.copy(l.p).addScaledVector(l.back, -0.012); this.held.rotation.set(0.35 - 1.1 * u, 0.2, 0.30);
  }
}
