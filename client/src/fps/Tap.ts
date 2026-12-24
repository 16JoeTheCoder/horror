// Active reload (CS14): one press of Space while the magazine goes in. FpsController counts input frames as `step_weapon` in combat.rs
// does, from the frame that carried R; Hud draws the bar. One instance, because there is one pair of hands.
import { RELOAD_SEC, TAP_AT, TAP_CALM, TAP_FEAR, TAP_JAM_SEC } from '../../../shared/protocol';
import { DT } from './Prediction';

/** Frames the server may take to show the reload before the bar believes it was refused. */
const GRACE = 14;
export class Tap {
  /** Input frames sent since the one that carried R, -1 = no reload. */
  n = -1;
  /** The one try is spent; 0 = no answer yet, 1 = locked in, 2 = fumbled. */
  tried = false; res = 0;
  /** Window on the bar, 0..1, and how long the whole reload runs now. */
  lo = 0; hi = 0; len = RELOAD_SEC; private full = RELOAD_SEC;
  /** Seconds the answer stays on the bar after the reload. */
  after = 0;
  get on() { return this.n >= 0; }
  /** Where the next frame sent lands on the bar, combat.rs: 1 - reload_t / RELOAD_SEC before that frame's own dt. After a fumble the bar is longer. */
  at(acc = 0) { return Math.min(1, (Math.max(0, this.n) + acc / DT) * DT / this.len); }
  start(fear: number, full: number = RELOAD_SEC) {
    const w = (TAP_CALM + (TAP_FEAR - TAP_CALM) * Math.min(1, Math.max(0, fear))) * 0.5;
    this.lo = TAP_AT - w; this.hi = TAP_AT + w; this.n = 0; this.tried = false; this.res = 0; this.len = this.full = full; this.after = 0;
  }
  /** The server's answer, cue 8. */
  answer(jam: boolean) { this.res = jam ? 2 : 1; if (jam) this.len = this.full + TAP_JAM_SEC; else this.stop(); }
  stop() { if (this.n >= 0 && this.res) this.after = 0.6; this.n = -1; }
  /** Once a frame was sent. reloading = what the last snapshot says. */
  frame(reloading: boolean) {
    if (this.n < 0) return; this.n++;
    if ((this.n - 1) * DT > this.len + 0.15 || (!reloading && this.n > GRACE)) this.stop(); // done, or refused: the gun was full, the hands busy
  }
}
export const tap = new Tap();
