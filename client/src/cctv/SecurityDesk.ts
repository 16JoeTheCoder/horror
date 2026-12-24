// The cameras on the whole screen: the desk of St. Jude (16) and the console in the chapel of Gallows Hill (6 poles).
// Stub of phase 0: lane 3 replaces it, the public names stay.
import type * as THREE from 'three';
import type { GameEvent, PlayerSnap, PoleSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import type { Input } from '../fps/Input';
import type { StJude } from '../world/StJude';
import { h } from '../ui/dom';

export interface DeskView { me: PlayerSnap; feet: THREE.Vector3; camera: THREE.PerspectiveCamera; watch: WatchSnap | null; alive: boolean }
export class SecurityDesk {
  readonly root = h('div', { class: 'fulldesk', hidden: true }); gentle = false; open = false;
  /** No pause menu before this time (performance.now()): Esc has just left the desk. */
  hushUntil = 0;
  onCams: (a: number, b: number) => void = () => {}; onFlood: (cam: number) => void = () => {}; onOpen: () => void = () => {};
  /** lens: called with true before and false after a security picture is drawn (Haunters.lens). */
  constructor(_scene: THREE.Scene, _renderer: THREE.WebGLRenderer, _input: Input, _jude: StJude, _lens: (feed: boolean) => void) {}
  build(_w: WorldInit): void {}
  poles(_list: readonly PoleSnap[]): void {}
  event(_e: GameEvent): void {}
  update(_dt: number, _v: DeskView): void {}
  /** Renders at most one camera picture. Right before the frame is drawn. */
  feeds(_dt: number): void {}
  clear(): void {}
}
