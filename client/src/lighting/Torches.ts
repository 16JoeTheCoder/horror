// Every torch of the squad: one profile, wide and soft, whoever carries it, and at most four real lights. Yours is the first and the only one with
// a shadow; the three nearest others are real too; the rest are cones of lit air. A torch that changes from one kind to the other is faded over.
import * as THREE from 'three';
import { Cones } from './Cones';
import { gobo } from './Gobo';
import { softShadows } from './SoftShadows';

/** cone and soft: half angle in radians and penumbra. peak: 25% less in the middle than the old spot. fall: just below zero makes up for the haze,
 *  what stands 12 m away is as bright as what stands 3 m away. */
export const BEAM = { lights: 4, cone: 0.56 * 1.6, soft: 0.72, peak: 0.75, reach: 34, fall: -0.06 } as const;
/** App.ts drives intensity round 95; this dim colour makes a beam of it that does not burn out bark at arm's length. */
export const TORCH = new THREE.Color(0xfff0d0).multiplyScalar(0.0725 * BEAM.peak);
/** The same profile for shaders that light dust and rain themselves. c = cosine between beam and point. */
export const beamGlsl = (c: string) => `smoothstep( ${Math.cos(BEAM.cone).toFixed(4)}, ${Math.cos(BEAM.cone * (1 - BEAM.soft)).toFixed(4)}, ${c} )`;
/** Length of a cone in the air, how bright one is, and how much of that stays beside a real light. */
const AIR = 9, GLOW = 0.055, BESIDE = 0.3;
/** Seconds to fade one over; metres a light may be further away than another before it loses its place. */
const FADE = 0.3, STICK = 1.5;

/** What the glass in front of it takes away on average. */
const GLASS = 1.5, NEAR = 0.3;
softShadows(NEAR, BEAM.cone);
/** Held light bleaches a face at arm's length: a camera closes its eye there. Torches are the only lights whose fall is below zero, which is how the shader knows them. */
{ const c = THREE.ShaderChunk, from = 'if ( cutoffDistance > 0.0 ) {'; if (!c.lights_pars_begin.includes(from)) throw new Error('three.js has moved its falloff');
  c.lights_pars_begin = c.lights_pars_begin.replace(from, `if ( decayExponent < 0.0 ) distanceFalloff *= 0.42 + 0.58 * smoothstep( 0.6, 6.5, lightDistance );\n\t${from}`); }

export function torchLights(): THREE.SpotLight[] {
  return Array.from({ length: BEAM.lights }, (_, i) => {
    const s = new THREE.SpotLight(TORCH, 0, BEAM.reach, BEAM.cone, BEAM.soft, BEAM.fall); s.position.set(0, -50, 0); s.target.position.set(0, -50, 1);
    if (i === 0) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.camera.near = NEAR; s.map = gobo(); s.shadow.camera.far = BEAM.reach; s.shadow.bias = -0.002; } return s;
  });
}

interface Beam { id: string; at: THREE.Vector3; dir: THREE.Vector3; power: number; reach: number; color: THREE.Color; d: number; k: number; slot: number }

export class Torches {
  private pool: Beam[] = []; private n = 0; private held: (string | null)[] = Array.from({ length: BEAM.lights }, () => null); private fade = new Float32Array(BEAM.lights); private others: Beam[] = []; private air = new THREE.Color();
  constructor(readonly lights: THREE.SpotLight[], private cones: Cones) {}
  /** Before the first torch of a frame. All lights are out afterwards. */
  begin() { this.n = 0; this.cones.clear(); for (const l of this.lights) l.intensity = 0; }
  /** One that burns. id: whose; `own`: the one the picture is lit by, yours or that of whom you watch. power as for the lights (95 = healthy). `dir` has length 1. */
  add(id: string, own: boolean, at: THREE.Vector3, dir: THREE.Vector3, power: number, reach: number, color: THREE.Color) {
    if (power <= 0) return; const b = this.pool[this.n] ??= { id: '', at: new THREE.Vector3(), dir: new THREE.Vector3(), power: 0, reach: 0, color: new THREE.Color(), d: 0, k: 0, slot: 0 }; this.n++;
    b.id = id; b.at.copy(at); b.dir.copy(dir); b.power = power; b.reach = reach; b.color.copy(color); b.slot = own ? 0 : -1; b.k = own ? 1 : 0;
  }
  /** After the last one: hands out the lights. */
  end(dt: number, eye: THREE.Vector3) {
    const o = this.others, held = this.held; o.length = 0;
    for (let i = 0; i < this.n; i++) { const b = this.pool[i]; if (b.slot === 0) { this.shine(0, b, 1); continue; } b.d = b.at.distanceTo(eye) - (held.includes(b.id) ? STICK : 0); o.push(b); }
    o.sort((a, b) => a.d - b.d); const near = Math.min(o.length, BEAM.lights - 1);
    for (let s = 1; s < BEAM.lights; s++) {
      let i = held[s] === null ? -1 : o.findIndex(b => b.id === held[s]); if (i < 0) { held[s] = null; this.fade[s] = 0; }
      if (held[s] === null) { i = o.findIndex((b, k) => k < near && !held.includes(b.id)); if (i < 0) continue; held[s] = o[i].id; if (o.length < BEAM.lights) this.fade[s] = 1; } // nobody to take turns with: it is simply switched on
      const f = this.fade[s] = THREE.MathUtils.clamp(this.fade[s] + (i < near ? dt : -dt) / FADE, 0, 1), b = o[i]; if (f <= 0 && i >= near) { held[s] = null; continue; } b.slot = s; b.k = f; this.shine(s, b, f);
    }
    for (const b of o) this.cones.put(b.at, b.dir, AIR, BEAM.cone * 0.62, this.air.copy(b.color).multiplyScalar(1 / TORCH.r), GLOW * b.power / 95 * (1 - (1 - BESIDE) * b.k)); this.cones.end();
  }
  private shine(slot: number, b: Beam, k: number) {
    const l = this.lights[slot]; l.intensity = b.power * k; l.distance = b.reach; l.color.copy(b.color); if (slot === 0) l.color.multiplyScalar(GLASS); l.position.copy(b.at); l.target.position.copy(b.at).addScaledVector(b.dir, 5); l.target.updateMatrixWorld();
  }
}
