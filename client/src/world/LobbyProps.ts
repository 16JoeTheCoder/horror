// What you have brought back: a plank on two logs left of the fire, with one thing on it for every badge (server/src/store.rs,
// BADGES). Only your own; nobody else's profile ever reaches this client. PartBatch draws all of it, so it costs no draw call.
import * as THREE from 'three';
import type { PartBatch } from '../entities/PartBatch';
import { Painted, type Coat } from './Painted';

const WOOD: Coat = [0.165, 0.115, 0.070, 'wood'], DARK: Coat = [0.080, 0.056, 0.036, 'wood'], BRASS: Coat = [0.42, 0.25, 0.07, 'metal', 0.35], IRON: Coat = [0.10, 0.10, 0.105, 'metal', 0.5], RUST: Coat = [0.17, 0.075, 0.035, 'rust'], BLACK: Coat = [0.020, 0.020, 0.021, 'plain', 0.5], BONE: Coat = [0.40, 0.34, 0.25, 'bone'], ROPE: Coat = [0.26, 0.20, 0.12, 'cloth'], YELLOW: Coat = [0.50, 0.31, 0.03, 'gunpaint', 0.6], WHITE: Coat = [0.46, 0.45, 0.41, 'gunpaint', 0.6], RED: Coat = [0.36, 0.025, 0.018, 'plain', 0.6], PAPER: Coat = [0.42, 0.39, 0.31, 'cloth'], TEAL: Coat = [0.030, 0.26, 0.235, 'glow'], EMBER: Coat = [0.85, 0.36, 0.08, 'glow'], CONE: Coat = [0.035, 0.034, 0.033, 'leather', 0.85];
const TOP = 0.40, H = Math.PI / 2;
/** Left of the fire, on the other side from the television. */
export const SHELF = { x: -3.7, z: -1.1, yaw: 0.42 } as const;
/** Badge key -> where on the plank (or beside it) its thing stands, and the thing. */
const THINGS: Record<string, { at: readonly [number, number, number]; yaw: number; make: (b: Painted) => Painted }> = {
  // A pocket recorder. Somebody pressed play and it answered.
  fooled: { at: [-0.60, TOP, 0.05], yaw: 0.35, make: b => b.box(0.115, 0.046, 0.19, BLACK, [0, 0.023, 0]).box(0.085, 0.004, 0.075, IRON, [0, 0.047, -0.035]).ring(0.013, 0.004, WHITE, [-0.020, 0.050, -0.035, H, 0, 0], 8).ring(0.013, 0.004, WHITE, [0.020, 0.050, -0.035, H, 0, 0], 8).box(0.017, 0.010, 0.020, RED, [-0.038, 0.050, 0.062]).box(0.017, 0.007, 0.020, IRON, [-0.014, 0.048, 0.062]).box(0.017, 0.007, 0.020, IRON, [0.010, 0.048, 0.062]).box(0.060, 0.001, 0.016, PAPER, [0, 0.0495, 0.020, 0, 0.06, 0]) },
  // The hand bell of the parish, tongue tied up with a rag.
  chapter1: { at: [-0.36, TOP, -0.04], yaw: 0, make: b => b.add(new THREE.LatheGeometry([[0.066, 0], [0.060, 0.010], [0.046, 0.035], [0.040, 0.065], [0.028, 0.088], [0, 0.094]].map(([x, y]) => new THREE.Vector2(x, y)), 14), BRASS, [0, 0.004, 0]).rod(0.013, 0.010, 0.020, IRON, [0, 0.104, 0]).rod(0.011, 0.015, 0.095, DARK, [0, 0.160, 0]).ball(0.016, DARK, [0, 0.212, 0]).box(0.060, 0.022, 0.014, ROPE, [0.02, 0.006, 0.062, 0, 0.3, 0.1]) },
  // A helmet from the Hollow Mine. Its lamp is out.
  chapter2: { at: [-0.08, TOP, 0.03], yaw: 0.25, make: b => b.add(new THREE.SphereGeometry(0.115, 14, 7, 0, Math.PI * 2, 0, H), YELLOW, [0, 0.014, 0]).rod(0.134, 0.130, 0.012, YELLOW, [0, 0.012, 0.012], 16).box(0.022, 0.012, 0.20, YELLOW, [0, 0.124, 0, 0, 0, 0]).rod(0.030, 0.034, 0.040, IRON, [0, 0.076, 0.112, H, 0, 0], 10).rod(0.027, 0.027, 0.006, BLACK, [0, 0.076, 0.133, H, 0, 0], 10).box(0.050, 0.020, 0.002, PAPER, [0.075, 0.052, 0.090, -0.25, 0.70, 0]) },
  // Three nights: the lantern is still burning.
  night3: { at: [0.20, TOP, -0.03], yaw: 0, make: b => { b.rod(0.058, 0.050, 0.040, RUST, [0, 0.020, 0], 10).rod(0.026, 0.034, 0.080, [0.10, 0.09, 0.06, 'eye', 0.15], [0, 0.082, 0], 10).rod(0.008, 0.003, 0.034, EMBER, [0, 0.076, 0], 5).rod(0.044, 0.022, 0.030, RUST, [0, 0.140, 0], 10).rod(0.018, 0.024, 0.016, RUST, [0, 0.162, 0], 8).ring(0.072, 0.0028, IRON, [0, 0.150, 0, 0, 0.3, 0], 12, Math.PI); for (let i = 0; i < 4; i++) b.rod(0.0028, 0.0028, 0.095, IRON, [Math.cos(i * H) * 0.047, 0.085, Math.sin(i * H) * 0.047], 4); return b; } },
  // Six: a length of rope from the beam between the two trees, and it still remembers its shape.
  night6: { at: [0.46, TOP, 0.05], yaw: 0.2, make: b => { for (let i = 0; i < 4; i++) b.ring(0.078 - (i % 2) * 0.008, 0.0095, ROPE, [0.004 * (i % 2), 0.010 + i * 0.017, 0.003 * i, H, 0, i], 16); b.ring(0.050, 0.0095, ROPE, [0.02, 0.090, 0.05, 1.15, 0, 0], 14); for (let i = 0; i < 5; i++) b.ring(0.014, 0.0075, ROPE, [0.02, 0.075 - i * 0.004, -0.012 - i * 0.014, 0.3, 0, 0], 7); return b; } },
  // A tine of Dot's crown, with a piece of a sign still nailed on: she did say welcome.
  matriarch: { at: [0.98, 0, -0.10], yaw: -0.25, make: b => b.tube([[0, 0, 0], [0.02, 0.24, 0.01], [0.10, 0.46, 0.00], [0.09, 0.70, 0.02], [0.17, 0.92, 0.00]], 0.023, BONE, 14, 6).tube([[0.045, 0.32, 0.005], [-0.06, 0.45, 0.03], [-0.10, 0.62, 0.03]], 0.016, BONE, 7).tube([[0.10, 0.55, 0], [0.21, 0.63, -0.03], [0.26, 0.78, -0.03]], 0.014, BONE, 7).tube([[0.09, 0.72, 0.02], [0.00, 0.82, 0.03], [-0.01, 0.94, 0.02]], 0.011, BONE, 6).box(0.36, 0.105, 0.018, [0.33, 0.075, 0.045, 'wood'], [0.06, 0.42, 0.036, 0, 0.08, 0.16]).box(0.24, 0.018, 0.003, PAPER, [0.05, 0.435, 0.048, 0, 0.08, 0.16]).box(0.15, 0.012, 0.003, PAPER, [0.03, 0.402, 0.049, 0, 0.08, 0.16]).ball(0.06, [0.05, 0.05, 0.05, 'stone'], [0.05, 0.02, 0.03], 6).ball(0.07, [0.06, 0.06, 0.055, 'stone'], [-0.06, 0.015, -0.02], 6) },
  // One of nine ribs of the array. It hums if you stand close.
  abomination: { at: [-1.00, 0, 0.02], yaw: 0.35, make: b => b.add(new THREE.CylinderGeometry(0.150, 0.060, 0.080, 16, 1, true), CONE, [0, 0.165, 0.03, H - 0.28, 0, 0]).ring(0.152, 0.015, IRON, [0, 0.177, 0.069, -0.28, 0, 0], 18).ball(0.042, TEAL, [0, 0.157, 0.012], 8).rod(0.075, 0.075, 0.060, IRON, [0, 0.148, -0.030, H - 0.28, 0, 0], 12).tube([[0.02, 0.10, -0.05], [0.10, 0.03, -0.08], [0.21, 0.012, 0.00], [0.25, 0.010, 0.13]], 0.007, BLACK, 10).tube([[-0.03, 0.10, -0.05], [-0.12, 0.03, -0.05], [-0.19, 0.012, 0.06]], 0.005, RED, 8) },
  // Ten people got up again. The tin is empty.
  medic: { at: [0.68, TOP, -0.02], yaw: -0.2, make: b => b.box(0.20, 0.085, 0.130, WHITE, [0, 0.0425, 0]).box(0.196, 0.012, 0.134, WHITE, [0, 0.140, -0.075, -1.15, 0, 0]).box(0.060, 0.018, 0.002, RED, [0, 0.044, 0.066]).box(0.018, 0.058, 0.0024, RED, [0, 0.044, 0.066]).rod(0.022, 0.022, 0.050, PAPER, [-0.045, 0.096, 0.012, 0, 0, H], 9).box(0.030, 0.012, 0.010, IRON, [0, 0.082, 0.068]) },
  // Twenty-five jams, all kept.
  butterfingers: { at: [-0.20, TOP, 0.135], yaw: 0, make: b => { for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.013 * Math.sqrt(i); b.rod(0.0052, 0.0048, 0.036, BRASS, [Math.cos(a) * r * 1.9, 0.006 + (i > 5 ? 0.010 : 0), Math.sin(a) * r, H, 0, a * 1.7], 6); } return b.rod(0.0048, 0.001, 0.014, [0.24, 0.09, 0.04, 'metal', 0.5], [0.075, 0.006, 0.01, H, 0, 0.6], 6); } },
  // Died ten times and came back for more: a marker with ten cuts. The name was scratched out and written again.
  regular: { at: [0.02, 0, -0.52], yaw: 0.10, make: b => { b.box(0.075, 0.98, 0.030, WOOD, [0, 0.47, 0, 0, 0, 0.05]).box(0.44, 0.080, 0.026, DARK, [-0.030, 0.72, 0.022, 0, 0, 0.10]).box(0.17, 0.045, 0.002, PAPER, [-0.030, 0.72, 0.036, 0, 0, 0.13]); for (let i = 0; i < 10; i++) b.box(0.042, 0.006, 0.003, BLACK, [0.006 - i * 0.0015, 0.60 - i * 0.022, 0.016, 0, 0, (i % 3 - 1) * 0.10]); return b.ring(0.075, 0.003, IRON, [0.10, 0.700, 0.040, 0, 0, 0], 12).box(0.030, 0.050, 0.003, IRON, [0.10, 0.60, 0.042, 0, 0, 0.1]); } },
};

export class LobbyProps {
  readonly group = new THREE.Group(); private things = new Map<string, THREE.Mesh>(); private plank: THREE.Mesh;
  constructor(scene: THREE.Object3D, private parts: PartBatch) {
    const g = this.group; g.name = 'trophies'; g.position.set(SHELF.x, 0, SHELF.z); g.rotation.y = SHELF.yaw; scene.add(g);
    const p = new Painted(); for (const x of [-0.52, 0.54]) p.rod(0.150, 0.140, 0.36, [0.10, 0.072, 0.050, 'wood'], [x, 0.18, 0, 0, x, 0], 9).rod(0.132, 0.132, 0.004, WOOD, [x, 0.361, 0], 9);
    p.box(1.62, 0.036, 0.19, WOOD, [0, TOP - 0.019, -0.065, 0, 0.012, 0]).box(1.56, 0.034, 0.14, DARK, [0.03, TOP - 0.020, 0.115, 0, -0.02, 0]); this.plank = p.mesh('trophy_plank'); g.add(this.plank);
    for (const k in THINGS) { const t = THINGS[k], m = t.make(new Painted()).mesh(`trophy_${k}`); m.position.set(...t.at); m.rotation.y = t.yaw; m.visible = false; g.add(m); this.things.set(k, m); }
    parts.adopt(g); this.set([]);
  }
  /** The badges of the local player's `Profile`. Without any there is no plank either. */
  set(badges: string[]) { let any = false; this.things.forEach((m, k) => { m.visible = badges.includes(k); any ||= m.visible; }); this.plank.visible = any; }
  /** `on` = the title screen or the lobby. */
  show(on: boolean) { this.group.visible = on; }
  dispose() { this.parts.release(this.group); this.group.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); }); this.group.removeFromParent(); }
}
