// What the events of the night build with: the plan of St. Jude, once per world, and bodies that need no lamp.
import * as THREE from 'three';
import type { WorldInit } from '../../../shared/protocol';
import { Plan } from '../world/jude/plan';

let had: Plan | null = null;
/** null on every other map. */
export function planOf(w: WorldInit): Plan | null { if (w.map_id !== 'st_jude') return null; return had?.w === w ? had : had = new Plan(w); }

export interface Part { g: THREE.BufferGeometry; m: THREE.Matrix4; c: readonly [number, number, number]; flat?: boolean }
/** Many shapes as one mesh with the light baked into its corners. flat = its colour as it is. Unlit, like the two of camera seventeen (world/jude/Cctv.ts), so no lamp and no new shader. */
export function baked(parts: readonly Part[]): THREE.BufferGeometry {
  const at: number[] = [], paint: number[] = [], v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const o of parts) {
    const p = o.g.attributes.position, q = o.g.attributes.normal, count = o.g.index?.count ?? p.count; nm.getNormalMatrix(o.m);
    for (let i = 0; i < count; i++) {
      const k = o.g.index ? o.g.index.getX(i) : i; v.fromBufferAttribute(p, k).applyMatrix4(o.m); at.push(v.x, v.y, v.z); n.fromBufferAttribute(q, k).applyMatrix3(nm).normalize();
      const e = o.flat ? 1 : 0.14 + 0.5 * Math.max(0, n.y) + 0.42 * Math.max(0, n.z) + 0.14 * Math.abs(n.x); paint.push(o.c[0] * e, o.c[1] * e, o.c[2] * e);
    }
  }
  for (const g of new Set(parts.map(o => o.g))) g.dispose();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(paint, 3)); g.computeBoundingSphere(); return g;
}
/** The material for them: the same settings as in world/jude/Cctv.ts, so its shader is there already. */
export const plain = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
/** A canvas on a plane. It draws only when the text is another one. */
export class Sign {
  readonly map: THREE.CanvasTexture; private g: CanvasRenderingContext2D | null; private said: string | null = null;
  constructor(readonly w: number, readonly h: number, private draw: (g: CanvasRenderingContext2D, s: string) => void) { const c = document.createElement('canvas'); c.width = w; c.height = h; this.g = c.getContext('2d'); this.map = new THREE.CanvasTexture(c); this.map.colorSpace = THREE.SRGBColorSpace; }
  say(s: string): void { if (s === this.said || !this.g) return; this.said = s; this.g.clearRect(0, 0, this.w, this.h); this.draw(this.g, s); this.map.needsUpdate = true; }
}
