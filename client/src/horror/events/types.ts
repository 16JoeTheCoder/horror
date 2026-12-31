// Frozen by MAIN in CS16 (phase 0): how a feature of this checkstone hangs in the game. App.ts makes every one once and calls it; nobody else wires anything.
import type * as THREE from 'three';
import type { ClientMsg, GameEvent, NightSetup, PlayerSnap, ScalingProfile, ServerMsg, ShiftSnap, Snapshot, WorldInit } from '../../../../shared/protocol';
import type { Dread } from '../../audio/Dread';
import type { Sfx } from '../../audio/Sfx';
import type { VoiceChat } from '../../audio/VoiceChat';
import type { SecurityDesk } from '../../cctv/SecurityDesk';
import type { CharacterAssets } from '../../entities/Characters';
import type { BodycamPass } from '../../fps/BodycamPass';
import type { FpsController } from '../../fps/FpsController';
import type { Input } from '../../fps/Input';
import type { Physics } from '../../physics/World';
import type { Forest } from '../../world/Forest';
import type { FeedCut } from '../../fx/FeedCut';
import type { ArchetypeId } from '../../../../shared/protocol';
import type { ArchetypeModel } from '../types';

export type MatchEnd = Extract<ServerMsg, { type: 'MatchEnd' }>;
/** Everything that is there for the whole life of the page, and what is true right now. Read it when you need it, keep nothing of it. */
export interface Stage {
  readonly scene: THREE.Scene; readonly camera: THREE.PerspectiveCamera;
  /** #ui. Whatever a feature puts in here it hides by itself while it has nothing to say. */
  readonly ui: HTMLElement;
  /** The column of the lobby in which the host sets a match up. */
  readonly lobby: HTMLElement;
  readonly input: Input; readonly fps: FpsController; readonly sfx: Sfx; readonly voice: VoiceChat; readonly desk: SecurityDesk;
  readonly assets: CharacterAssets; readonly models: Record<ArchetypeId, ArchetypeModel>;
  /** CS19. The lens everything is drawn through, the ground and its lamps, and the tear in the picture. */
  readonly pass: BodycamPass; readonly forest: Forest; readonly cut: FeedCut;
  /** The woods falling silent, and one small thing behind you. */
  readonly dread: Dread;
  readonly mode: 'menu' | 'lobby' | 'playing';
  readonly world: WorldInit | null; readonly snap: Snapshot | null; readonly phys: Physics | null;
  /** The own player, null outside a match. */
  readonly me: PlayerSnap | null; readonly id: number;
  /** The last ones that came; null before the first. */
  readonly scaling: ScalingProfile | null; readonly setup: NightSetup | null; readonly shift: ShiftSnap | null;
  /** Reduced flashes. */
  readonly gentle: boolean;
  /** Feet of somebody, as drawn this frame. Copy it. */
  where(id: number): THREE.Vector3 | null;
  name(id: number): string;
  send(m: ClientMsg): void;
}
/** All optional, all cheap: `update` runs every frame of a match. */
export interface Feature {
  /** A new map, and again before every match on it. */
  build?(w: WorldInit): void;
  /** The match is over or left: silence, nothing in the scene, nothing on the screen. */
  clear?(): void;
  /** In the lobby too. */
  snapshot?(s: Snapshot): void;
  event?(e: GameEvent): void;
  update?(dt: number): void;
  end?(m: MatchEnd): void;
  /** A key went down (KeyboardEvent.code after the player's own bindings). true = it is used up. */
  key?(code: string): boolean;
  /** Before (true) and after (false) a security camera draws, with its number. */
  lens?(feed: boolean, cam: number): void;
  /** CS17. Around the picture of the game only: change the camera (its angle, say) and put it back. */
  bend?(camera: THREE.PerspectiveCamera): void;
  unbend?(camera: THREE.PerspectiveCamera): void;
  /** CS17. After the world and the hands, before the lens: draw what must be in front of everything (clear the depth yourself). */
  over?(renderer: THREE.WebGLRenderer): void;
}
export type Make = (s: Stage) => Feature;
