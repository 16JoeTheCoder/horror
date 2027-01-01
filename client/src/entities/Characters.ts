// Loads the merged rig, skins and weapons once and hands out skinned clones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHARACTERS, SQUAD_ORDER, type SkinId } from '../../../shared/characters';
import { CharacterAnimController, type Stance } from './CharacterAnimController';
import { applySkin, dyed } from './CharacterSkins';
import { addTiles } from './SkinTiles';
import { Toys } from './Toys';
import { loadWeapons } from './Weapons';

const BASE = '/assets/characters/';
export { dress, pumpAt, rack, WEAPON_KEYS } from './Weapons';
export const STANCES: Stance[] = ['rifle', 'pistol', 'melee', 'rifle'];

export class CharacterAssets {
  private constructor(readonly rig: THREE.Object3D, readonly clips: THREE.AnimationClip[],
    readonly skins: Record<string, THREE.Object3D>, readonly weapons: THREE.Object3D[], readonly toys: Toys) {}

  static async load(): Promise<CharacterAssets> {
    const l = new GLTFLoader(), scene = (u: string) => l.loadAsync(BASE + u).then(g => g.scene as THREE.Object3D);
    const files = [...new Set(SQUAD_ORDER.map(s => CHARACTERS[s].skin))];
    const [rig, models, weapons] = await Promise.all([
      l.loadAsync(BASE + 'master_rig.glb'),
      Promise.all(files.map(scene)), // two of them share one model
      loadWeapons(),
    ]);
    addTiles(models); const skins = SQUAD_ORDER.map(s => { const o = models[files.indexOf(CHARACTERS[s].skin)]; return CHARACTERS[s].skin === `skins/${s}.glb` ? o : dyed(o, s); });
    return new CharacterAssets(rig.scene, rig.animations, Object.fromEntries(SQUAD_ORDER.map((s, i) => [s, skins[i]])), weapons, await Toys.load(weapons[0]));
  }

  skinId(charId: number): SkinId { return SQUAD_ORDER[charId] ?? 'mallcop'; }
  skin(root: THREE.Object3D, charId: number) { applySkin(root, this.skins, this.skinId(charId)); }
  /** Debris stays off (no scene passed): severed limbs are Rapier bodies owned by RagdollSystem. */
  spawn(charId: number): { root: THREE.Object3D; ctrl: CharacterAnimController } {
    const root = SkeletonUtils.clone(this.rig); this.skin(root, charId);
    root.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return { root, ctrl: new CharacterAnimController(root, this.clips) };
  }
  weapon(slot: number): THREE.Object3D {
    const w = this.weapons[slot - 1].clone(true);
    w.traverse(o => { o.castShadow = true; }); return w;
  }
}
