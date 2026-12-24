// What the dead see at the edge of the picture. Stub of phase 0: lane 2 replaces it, the public names stay.
import type { PlayerSnap } from '../../../shared/protocol';
import { h, show } from './dom';

export class SpectatorBar {
  readonly root = h('div', { class: 'spectator', hidden: true });
  /** F: a lamp near the one you watch flickers. */
  onPing: (target: number) => void = () => {};
  key(_code: string): boolean { return false; }
  /** watching = id of the player whose picture it is, 0 = your own body. */
  update(on: boolean, _me: PlayerSnap, _watching: number, _players: readonly PlayerSnap[]): void { show(this.root, on); }
}
