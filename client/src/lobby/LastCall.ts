// After a night that was won the telephone rings once more, here, where there is none. It comes out of the set beside the fire.
import * as THREE from 'three';
import type { Sfx } from '../audio/Sfx';
import { judeRecipe, line, SPEC } from '../audio/StJude';
import { Spot } from '../audio/Synth';
import type { Radio } from '../ui/Radio';
import type { Debrief } from './Debrief';

const WHO = 'Day shift', SAYS = 'It\'s morning. Nobody relieved me yesterday either. Who did you give the keys to?';
/** Seconds after the debrief opens, seconds from ring to ring, and how many before he gives up. */
const AFTER = 8, EVERY = 2.9, RINGS = 3;

export class LastCall {
  /** due: a watch was won and the debrief lies there. ring: put the debrief away and you have answered. */
  state: 'idle' | 'due' | 'ring' | 'call' = 'idle';
  private spent = false; private seen = false; private t = 0; private rung = 0; private spot: Spot | null = null; private g: GainNode | null = null; private end = 0; private at = new THREE.Vector3();
  constructor(private sfx: Sfx, debrief: Debrief, private radio: Radio) {
    debrief.onShow = m => { if (m.won && m.mode === 'watch' && !this.spent) { this.state = 'due'; this.seen = false; this.t = AFTER; } };
    debrief.onClose = () => { if (this.state === 'ring') this.answer(); else if (this.state === 'due') this.state = 'idle'; };
  }
  /** Every frame. lobby: the squad stands at the fire. from: what it rings out of (`crt.screen`). */
  update(dt: number, lobby: boolean, from: THREE.Object3D): void {
    if (this.state === 'idle') return; if (!lobby) { if (this.seen) this.clear(); return; } this.seen = true; // the match may end a frame before the lobby is there
    const c = this.sfx.ctx; if (this.state === 'call') { this.radio.update(dt); if (!this.radio.busy && c.currentTime >= this.end) this.clear(); return; }
    if ((this.t -= dt) > 0) return; if (this.state === 'due') { this.state = 'ring'; this.spent = true; this.rung = 0; }
    if (this.rung++ >= RINGS) { this.clear(); return; } this.t = EVERY; this.quiet(); if (!this.sfx.running) return;
    const spot = this.spot ??= new Spot(c, this.sfx.listener.getInput(), 3, 1, 60), p = from.getWorldPosition(this.at); spot.move(p.x, p.y, p.z, true); const g = this.g = c.createGain(); g.gain.value = SPEC.bell[0]; g.connect(spot.panner); judeRecipe(this.sfx.synth, 'bell', g, 1, 1);
  }
  private answer() {
    this.state = 'call'; this.quiet(); this.end = 0; this.radio.clear(); this.radio.root.classList.add('lobby'); this.radio.say(WHO, SAYS); if (!this.sfx.running) return;
    const c = this.sfx.ctx, g = this.g = c.createGain(); g.gain.value = 0.9; g.connect(this.sfx.bus.mix); judeRecipe(this.sfx.synth, 'hook', g, 1, 1); this.end = c.currentTime + line(this.sfx.synth, g, SAYS, true, true) + 0.4;
  }
  private quiet() { this.g?.disconnect(); this.g = null; }
  /** The next match begins, or it is over. */
  clear(): void { this.quiet(); if (this.state === 'call') { this.radio.clear(); this.radio.root.classList.remove('lobby'); } this.state = 'idle'; }
}
