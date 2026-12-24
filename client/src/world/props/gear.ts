// Everything small that CS16 puts into the world hangs in one batch: ducks, buttons, cans, recorders, the radio, a syringe. One draw call for all of
// it, none while there is nothing to see. It is drawn with the material of the bodies, so nothing is compiled when the first duck turns up.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KINDS, type PartKind } from '../../entities/partMaterial';
import { PartBatch } from '../../entities/PartBatch';
import { Spot, type Synth } from '../../audio/Synth';
import type { Stage } from '../../horror/events/types';

export type RGB = readonly [number, number, number];
/** One painted piece of a model, linear colour. A `glow` shines by itself. */
export interface Bit { g: THREE.BufferGeometry; c: RGB; kind?: PartKind; rough?: number; at?: RGB; turn?: RGB }
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _m = new THREE.Matrix4(), SKIN = new THREE.MeshStandardMaterial({ name: 'gear' });
/** Several pieces as one geometry that brings its own paint (`aPaint`, see RigidBatch). */
export function solid(bits: readonly Bit[]): THREE.BufferGeometry {
  const all = bits.map(b => {
    const g = b.g.index ? b.g.toNonIndexed() : b.g.clone(); b.g.dispose(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(_m.compose(_v.fromArray(b.at ?? [0, 0, 0]), _q.setFromEuler(_e.fromArray((b.turn ?? [0, 0, 0]) as [number, number, number])), _s)); const n = g.attributes.position.count, a = new Float32Array(n * 4), f = KINDS.indexOf(b.kind ?? 'plain') + (b.rough ?? 0.5);
    for (let i = 0; i < n; i++) a.set([b.c[0], b.c[1], b.c[2], f], i * 4); g.setAttribute('aPaint', new THREE.BufferAttribute(a, 4)); return g;
  });
  const out = mergeGeometries(all); for (const g of all) g.dispose(); return out;
}
export const piece = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, SKIN); m.frustumCulled = false; return m; };

const sets = new WeakMap<THREE.Object3D, Gear>();
export class Gear {
  readonly root = new THREE.Group(); private parts: PartBatch; private last = -1;
  static of(scene: THREE.Object3D): Gear { let g = sets.get(scene); if (!g) sets.set(scene, g = new Gear(scene)); return g; }
  private constructor(scene: THREE.Object3D) {
    this.root.name = 'gear'; scene.add(this.root); this.parts = new PartBatch(scene); this.parts.batch.name = 'gear_batch'; this.parts.adopt(this.root);
    this.parts.batch.castShadow = false; this.parts.batch.visible = false; // a duck is not worth one more call in each of the shadow maps
  }
  /** Hidden until somebody says otherwise. */
  add<T extends THREE.Object3D>(o: T): T { o.visible = false; this.root.add(o); return o; }
  tint(m: THREE.Mesh, c: THREE.Color) { this.parts.tint(m, c); }
  /** Every feature calls it in `update`, the first one of a frame does the work. */
  tick(): void { const t = performance.now(); if (t - this.last < 3) return; this.last = t; let any = false; for (const o of this.root.children) if (o.visible) { any = true; break; } this.parts.batch.visible = any; this.parts.update(); }
  /** Between two matches nobody calls `tick`. */
  sleep(): void { this.parts.batch.visible = false; }
}

/** Both hands are there, and nothing else has them. */
export function handsFree(s: Stage): boolean {
  const m = s.me; return !!m && s.mode === 'playing' && s.fps.alive && !!s.fps.pred && !s.input.building && !s.input.view && !m.carried_by && !m.grabbed_by && !m.locker && !m.vehicle && !m.core && !m.on_air && !m.carrying && m.trip_t <= 0 && m.snare_t <= 0;
}
/** A sound at a place (null = in the ear), taken apart again after `sec`. */
export function sound(s: Stage, p: readonly number[] | null, sec: number, vol: number, play: (y: Synth, to: AudioNode) => void): void {
  if (!s.sfx.running) return; const y = s.sfx.synth, g = y.gain(vol), at = p ? new Spot(s.sfx.ctx, g, 2.5, 1.2, 40) : null; if (at && p) at.move(p[0], p[1], p[2], true);
  play(y, at?.panner ?? g); setTimeout(() => { at?.panner.disconnect(); g.disconnect(); }, sec * 1000 + 300);
}

/** One short line under the middle of the picture, for as long as it is true. */
export class Hint {
  private el = document.createElement('p'); private left = 0;
  constructor(ui: HTMLElement, qa: string) {
    this.el.dataset.qa = qa; this.el.hidden = true; this.el.setAttribute('role', 'status');
    this.el.style.cssText = 'position:absolute;left:50%;top:70%;transform:translateX(-50%);margin:0;white-space:nowrap;font-weight:700;font-size:20px;letter-spacing:.05em;color:#eef0f4;text-shadow:0 0 6px rgb(0 0 0/.9),0 1px 2px #000'; ui.append(this.el);
  }
  /** Call it every frame that it holds, or once with the seconds it should stay. */
  say(t: string, sec = 0.12) { if (this.el.textContent !== t) this.el.textContent = t; this.left = sec; if (this.el.hidden) this.el.hidden = false; }
  update(dt: number) { if (this.left > 0 && (this.left -= dt) <= 0) this.el.hidden = true; }
  hide() { this.left = 0; this.el.hidden = true; }
}
