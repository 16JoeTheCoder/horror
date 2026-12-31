// The frozen texture API. Materials are shared and cached: never dispose or clone what pbr() returns.
import type * as THREE from 'three';
import type { PbrKind } from './generate';
import { disposeKit } from './kit';
import { disposeAll, triMaterial } from './triplanar';
export { setScans } from './scans';

/** Triplanar PBR material. repeat multiplies the kind's natural tile density, tint multiplies its colour. */
export function pbr(kind: PbrKind, opts: { repeat?: [number, number]; tint?: number } = {}): THREE.MeshStandardMaterial {
  return triMaterial(kind, { repeat: opts.repeat, tint: opts.tint });
}
/** Teardown only. Drops every texture, material and cache entry; the next pbr() call starts fresh. */
export function disposeTextures(): void { disposeAll(); disposeKit(); }
