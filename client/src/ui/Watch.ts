// CS14: the desk of St. Jude, the job that is open, and whose fault it was. Hidden in every other mode.
import type { MatchSnap, PlayerSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import type { Input } from '../fps/Input';
import { h, show } from './dom';

export class WatchHud {
  readonly root = h('div', { class: 'watch', hidden: true }); gentle = false;
  /** What the two screens show, 1 to 16; 0, 0 while nobody stands at the desk. `ear`: the one that is listened to. */
  readonly cams: [number, number] = [0, 0]; ear = 0;
  /** Send `Cctv` when the choice changes. */
  onCams: (a: number, b: number) => void = () => {};
  constructor(private input: Input) {}
  build(_w: WorldInit): void { this.clear(); }
  clear(): void { this.cams[0] = this.cams[1] = this.ear = 0; show(this.root, false); }
  /** True = the desk took the key: App and FpsController do nothing with it. */
  key(_code: string): boolean { return false; }
  cue(_id: number, _b: Uint8Array, _names: (id: number) => string): void {}
  update(_dt: number, _m: MatchSnap, _s: WatchSnap, _me: PlayerSnap): void {}
}
