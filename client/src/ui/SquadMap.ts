// The M map. Stub of phase 0: lane 3 replaces it, the public names stay.
import type { BeaconSnap, PlayerSnap, WorldInit } from '../../../shared/protocol';
import { h, show } from './dom';

export interface MapView { players: readonly PlayerSnap[]; me: number; x: number; z: number; yaw: number; beacons: readonly BeaconSnap[] }
export class SquadMap {
  readonly root = h('div', { class: 'squadmap', hidden: true }); open = false;
  /** Folded away by hand: App.ts tells the server. */
  onClose: () => void = () => {};
  build(_w: WorldInit): void {}
  toggle(): void { this.open = !this.open; show(this.root, this.open); if (!this.open) this.onClose(); }
  /** Taken away by something else (the desk, death, the end): nobody is told. */
  close(): void { this.open = false; show(this.root, false); }
  update(_v: MapView): void {}
}
