// What every part of Sector-9 is made from, built once per match and freed with it.
import * as THREE from 'three';
import { SQUAD_ORDER } from '../../../shared/characters';
import type { Stage } from '../horror/events/types';
import { heightAt } from '../world/terrain';
import { bake } from './anim';
import { floatTexture } from './bodies';
import { sculpt, sculptTurned, skinTexture } from './sculpt';
import { N, ROW } from './skeleton';

/** Seeded, so that whatever QA freezes is the same twice. */
export function seeded(seed: number) { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }
export const VARIANTS = ['trench_corpse', 'cave_spelunker', 'barbed_strangler', 'gas_mask_soldier'] as const;

export class Kit {
  /** Everything of this mode that stands in the world hangs here. */
  readonly root = new THREE.Group();
  readonly time = { value: 0 };
  readonly anim: Float32Array; readonly animTex: THREE.DataTexture; readonly skin: THREE.CanvasTexture;
  /** By look: the four variants, then one per character for whoever turns. */
  readonly fine: THREE.BufferGeometry[]; readonly coarse: THREE.BufferGeometry[];
  constructor(readonly stage: Stage) {
    this.root.name = 'redline'; stage.scene.add(this.root); this.anim = bake(stage.assets.clips); this.animTex = floatTexture(this.anim, N * 3, this.anim.length / ROW); this.skin = skinTexture();
    const skins = SQUAD_ORDER.map(s => stage.assets.skins[s]);
    this.fine = [...VARIANTS.map((_, i) => sculpt(i, true)), ...skins.map(s => sculptTurned(s, true))];
    this.coarse = [...VARIANTS.map((_, i) => sculpt(i, false)), ...skins.map(s => sculptTurned(s, false))];
  }
  /** Floor under a point; the point's own height where there is no map. */
  ground(x: number, z: number, or = 0): number { const w = this.stage.world; return w ? heightAt(w, x, z) : or; }
  dispose() { this.root.removeFromParent(); this.animTex.dispose(); this.skin.dispose(); for (const g of [...this.fine, ...this.coarse]) g.dispose(); }
}
