// The television at the campfire: a portable set on a crate, run off the battery of a cart. The body is painted and drawn by
// PartBatch; the picture and the light it throws on the ground are two unlit planes, so nothing here adds a light or a shader.
// Whoever has something to show puts a texture (512 x 288) into `screen.material.map`, and `null` or `standby` when done.
import * as THREE from 'three';
import type { PartBatch } from '../entities/PartBatch';
import { Painted, type Coat } from './Painted';
import { rng } from './terrain';

const WOOD: Coat = [0.155, 0.105, 0.062, 'wood'], DARK: Coat = [0.085, 0.058, 0.036, 'wood'], CASE: Coat = [0.105, 0.048, 0.022, 'gunwood', 0.5], SHELL: Coat = [0.020, 0.019, 0.018, 'plain', 0.55], TRIM: Coat = [0.30, 0.29, 0.26, 'metal', 0.4], FOIL: Coat = [0.55, 0.56, 0.58, 'metal', 0.3], TAPE: Coat = [0.22, 0.205, 0.17, 'cloth'], RED: Coat = [0.9, 0.05, 0.02, 'glow'], HULL: Coat = [0.03, 0.035, 0.03, 'plain', 0.6], LEAD: Coat = [0.012, 0.012, 0.012, 'plain', 0.8];
/** Where it stands and how it is turned: right of the fire, towards the camera, clear of the five places. */
export const CRT = { x: 3.5, z: -0.1, yaw: -0.40, w: 0.50, h: 0.2812 } as const;
const TOP = 0.46, MID = TOP + 0.235, FRONT = 0.205, NOISE = [128, 72] as const;

export class LobbyCrt {
  readonly group = new THREE.Group();
  readonly screen: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Static of a set without a signal. It is in the map whenever nobody else is. */
  readonly standby: THREE.DataTexture;
  private glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; private t = 0; private next = 0; private snow = 0;

  constructor(scene: THREE.Object3D, parts: PartBatch) {
    const g = this.group; g.name = 'crt'; g.position.set(CRT.x, 0, CRT.z); g.rotation.y = CRT.yaw; scene.add(g);
    const body = this.body(); g.add(body); parts.adopt(body);
    // Snow: grains of two sizes and a few torn lines. It never moves; the picture of it jumps about.
    const [w, h] = NOISE, d = new Uint8Array(w * h * 4), r = rng(61); for (let y = 0; y < h; y++) { const torn = r() < 0.06 ? 50 : 0; for (let x = 0; x < w; x++) { const v = Math.min(255, 16 + torn + 120 * r() ** 3 + (r() < 0.012 ? 110 : 0)); d.set([v * 0.90, v * 0.97, v, 255], (y * w + x) * 4); } }
    const s = this.standby = new THREE.DataTexture(d, w, h); s.wrapS = s.wrapT = THREE.RepeatWrapping; s.magFilter = s.minFilter = THREE.LinearFilter; s.colorSpace = THREE.SRGBColorSpace; s.needsUpdate = true;
    // A tube bulges, and its corners are round and dark: the paint of the vertices sees to that.
    const p = new THREE.PlaneGeometry(CRT.w, CRT.h, 20, 12), a = p.attributes.position, c = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) { const u = a.getX(i) / CRT.w * 2, v = a.getY(i) / CRT.h * 2, k = 1 - 0.32 * (u * u + v * v) / 2 - 0.75 * THREE.MathUtils.smoothstep(Math.abs(u) ** 6 + Math.abs(v) ** 6, 0.75, 1.7); a.setZ(i, 0.016 * (1 - u * u) + 0.012 * (1 - v * v)); c.fill(Math.max(0, k), i * 3, i * 3 + 3); }
    p.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.screen = new THREE.Mesh(p, new THREE.MeshBasicMaterial({ map: s, vertexColors: true, fog: false })); this.screen.name = 'crt_screen'; this.screen.position.set(-0.055, MID, FRONT - 0.018); g.add(this.screen);
    // What it throws on the ground: brightest just before the crate, gone two metres out.
    const o = new THREE.PlaneGeometry(3.0, 2.4, 14, 12).rotateX(-Math.PI / 2), q = o.attributes.position, l = new Float32Array(q.count * 3);
    for (let i = 0; i < q.count; i++) { const x = q.getX(i), z = q.getZ(i) + 1.2, k = z <= 0 ? 0 : Math.exp(-((x / (0.40 + 0.42 * z)) ** 2)) * THREE.MathUtils.smoothstep(z, 0.02, 0.5) * (1 - THREE.MathUtils.smoothstep(z, 0.6, 2.35)) * (1 - THREE.MathUtils.smoothstep(Math.abs(x), 1.0, 1.5)); l.fill(k, i * 3, i * 3 + 3); }
    o.setAttribute('color', new THREE.BufferAttribute(l, 3)); this.glow = new THREE.Mesh(o, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); this.glow.name = 'crt_glow'; this.glow.position.set(0, 0.03, 0.26 + 1.2); this.glow.renderOrder = 2; g.add(this.glow);
  }

  /** Every frame. `on` = the title screen or the lobby. */
  update(dt: number, on: boolean) {
    this.group.visible = on; if (!on) return; const m = this.screen.material, s = this.standby; this.t += dt; if (!m.map) m.map = s;
    if (m.map !== s) { m.color.setScalar(1.25); this.glow.material.color.setRGB(0.060, 0.072, 0.082).multiplyScalar(0.92 + 0.08 * Math.sin(this.t * 7.3) * Math.sin(this.t * 3.1)); return; }
    // Twelve pictures a second, and now and then it nearly finds something. No single frame is much brighter than the last.
    if (this.t >= this.next) { this.next = this.t + 1 / 12; s.offset.set(Math.random(), Math.random()); s.repeat.set(1, 1 - 0.5 * this.snow); }
    const want = Math.sin(this.t * 0.37) * Math.sin(this.t * 0.93 + 1) > 0.72 ? 1 : 0; this.snow += (want - this.snow) * Math.min(1, dt * 2.5); const k = 1.45 + 0.45 * this.snow + 0.10 * Math.sin(this.t * 5.1);
    m.color.setRGB(0.86 * k, 0.95 * k, 1.05 * k); this.glow.material.color.setRGB(0.046, 0.056, 0.068).multiplyScalar(k);
  }

  private body(): THREE.Mesh {
    const b = new Painted(), w = 0.74, d = 0.46;
    // The crate, standing on its side: boards with gaps, two battens in front, tapes in the opening.
    for (let i = 0; i < 4; i++) { const y = 0.055 + i * 0.105; b.box(0.018, 0.094, d, i % 2 ? WOOD : DARK, [-w / 2 + 0.01, y, 0, 0, 0, 0.01]).box(0.018, 0.094, d, i % 2 ? DARK : WOOD, [w / 2 - 0.01, y, 0]).box(w, 0.094, 0.016, WOOD, [0, y, -d / 2]); }
    for (let i = 0; i < 4; i++) b.box(w + 0.03, 0.020, 0.108, i % 2 ? WOOD : DARK, [0, TOP - 0.01, -0.17 + i * 0.114, 0, i === 2 ? 0.02 : 0, 0]); b.box(w, 0.02, d, DARK, [0, 0.012, 0]);
    for (const x of [-1, 1]) b.box(0.045, 0.44, 0.022, DARK, [x * (w / 2 - 0.02), 0.22, d / 2]);
    for (let i = 0; i < 5; i++) b.box(0.19, 0.026, 0.105, SHELL, [-0.17 + (i % 2) * 0.012, 0.036 + i * 0.027, 0.10, 0, 0.12 - i * 0.07, 0]).box(0.13, 0.012, 0.002, TAPE, [-0.17 + (i % 2) * 0.012 + Math.sin(0.12 - i * 0.07) * 0.053, 0.036 + i * 0.027, 0.10 + 0.0535, 0, 0.12 - i * 0.07, 0]);
    // The set: a veneered case that narrows to the back, a black mask, a strip of knobs on the right.
    b.box(0.70, 0.40, 0.24, CASE, [0, MID, 0.06]).box(0.56, 0.33, 0.12, SHELL, [0, MID - 0.01, -0.11]).box(0.34, 0.22, 0.07, SHELL, [-0.03, MID - 0.02, -0.20]);
    const sx = -0.055, iw = CRT.w - 0.012, ih = CRT.h - 0.010, f = FRONT - 0.012; b.box(0.67, 0.37, 0.010, SHELL, [0, MID, 0.181]);
    for (const s of [-1, 1]) { b.box(0.024, ih + 0.05, 0.030, SHELL, [sx + s * (iw / 2 + 0.012), MID, f]).box(iw + 0.048, 0.026, 0.030, SHELL, [sx, MID + s * (ih / 2 + 0.013), f]); b.box(0.70, 0.010, 0.012, TRIM, [0, MID + s * 0.193, 0.182]).box(0.010, 0.39, 0.012, TRIM, [s * 0.345, MID, 0.182]); }
    for (const [y, r] of [[0.115, 0.027], [0.040, 0.027], [-0.030, 0.011], [-0.062, 0.011]] as const) b.rod(r, r * 0.86, 0.024, TRIM, [0.275, MID + y, 0.196, Math.PI / 2, 0, 0], 12).box(0.004, r * 1.5, 0.006, SHELL, [0.275, MID + y, 0.209, 0, 0, 0.7 - y * 5]);
    for (let i = 0; i < 5; i++) b.box(0.070, 0.005, 0.006, LEAD, [0.275, MID - 0.100 - i * 0.013, 0.188]); b.ball(0.0045, RED, [0.275, MID - 0.084, 0.190], 6);
    b.box(0.10, 0.030, 0.0015, TAPE, [-0.24, MID - 0.180, 0.1905, 0, 0, 0.04]);
    for (const [x, z] of [[-0.28, 0.14], [0.28, 0.14], [-0.24, -0.10], [0.24, -0.10]]) b.rod(0.016, 0.014, 0.036, SHELL, [x, TOP + 0.016, z]);
    // Two ears, one bent, one mended with kitchen foil, and a handle for carrying it through the woods.
    b.rod(0.030, 0.022, 0.03, SHELL, [0.02, MID + 0.212, -0.02]).rod(0.0030, 0.0022, 0.50, TRIM, [0.02 + 0.155, MID + 0.41, -0.03, -0.05, 0, -0.68], 5).rod(0.0030, 0.0026, 0.24, TRIM, [0.02 - 0.075, MID + 0.315, -0.02, 0, 0, 0.68], 5).rod(0.0026, 0.0020, 0.22, TRIM, [0.02 - 0.232, MID + 0.450, -0.02, 0, 0, 1.02], 5);
    b.box(0.09, 0.045, 0.008, FOIL, [-0.300, MID + 0.496, -0.02, 0.3, 0.2, 1.0]).box(0.05, 0.060, 0.008, FOIL, [-0.262, MID + 0.475, -0.016, -0.4, 0.5, 0.6]).tube([[-0.14, MID + 0.20, 0.03], [-0.12, MID + 0.235, 0.03], [0.12, MID + 0.235, 0.03], [0.14, MID + 0.20, 0.03]], 0.007, SHELL, 10);
    // The battery it lives on, and its leads.
    b.box(0.24, 0.17, 0.15, HULL, [0.60, 0.085, 0.06, 0, 0.35, 0]).box(0.245, 0.022, 0.155, SHELL, [0.60, 0.165, 0.06, 0, 0.35, 0]); for (const [x, z, c] of [[0.535, 0.045, LEAD], [0.655, 0.005, RED]] as const) { b.rod(0.011, 0.010, 0.026, TRIM, [x, 0.186, z]); b.tube([[x, 0.196, z], [x - 0.02, 0.24, z - 0.04], [x - 0.10, 0.10, -0.12], [0.30, 0.52, -0.26], [0.10, MID - 0.05, -0.23]], 0.005, c === RED ? [0.22, 0.012, 0.010, 'plain'] : LEAD, 20); }
    return b.mesh('crt_body');
  }
  dispose(parts: PartBatch) { const b = this.group.children[0] as THREE.Mesh; parts.release(b); b.geometry.dispose(); for (const m of [this.screen, this.glow]) { m.geometry.dispose(); m.material.dispose(); } this.standby.dispose(); this.group.removeFromParent(); }
}
