// Plays a scare over the living picture: its own scene and camera, after the weapon, so nothing clips and every key stays alive.
// Lane 1 owns this file; the public names and types below are fixed, App.ts calls them.
import * as THREE from 'three';
import type { ArchetypeId } from '../../../../shared/protocol';
import type { Sfx } from '../../audio/Sfx';
import type { ArchetypeModel } from '../types';

export class ScareDriver {
  gentle = false;
  /** A short piece of a living teammate's voice, for the Hollow. App.ts sets it. */
  clip: () => AudioBuffer | null = () => null;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.05, 20);
  constructor(readonly models: Record<ArchetypeId, ArchetypeModel>, readonly sfx: Sfx) {}
  /** The one that plays now. */
  get active(): ArchetypeId | null { return null; }
  /** pauseAt: for checks, stands still at that many ms until `clear`. */
  play(_id: ArchetypeId, _seed: number, _pauseAt?: number): void {}
  /** Once a frame. aspect of the picture. */
  update(_dt: number, _aspect: number): void {}
  /** Before the world is drawn: tilts and widens the player's camera for this picture only. `unbend` puts it back, exactly. */
  bend(_camera: THREE.PerspectiveCamera): void {}
  unbend(_camera: THREE.PerspectiveCamera): void {}
  /** Last thing in the picture, after the weapon. */
  draw(_renderer: THREE.WebGLRenderer): void {}
  clear(): void {}
}
