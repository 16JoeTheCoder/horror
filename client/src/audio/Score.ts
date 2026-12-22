// The score: what the woods think of you. Drone, pulse and a cluster of wrong notes, all steered by the director's
// tension. Pitches and gaps are drawn anew each time, so there is no melody to hum and no loop to notice.
// Every node is made once and runs all match.
import type { Sfx } from './Sfx';
import { Dial, bed, filter, shaper } from './Synth';

const ramp = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rnd = (a: number, b: number) => a + Math.random() * (b - a), semi = (n: number) => Math.pow(2, n / 12);
/** The director's peak never aims below 0.63 and its breather sits near 0.2, so between these two the fight is over. */
const CREST = 0.6, OVER = 0.5;

export class Score {
  private low: OscillatorNode[]; private wrong: OscillatorNode[]; private open: OscillatorNode[]; private beat: OscillatorNode; private metal: BiquadFilterNode;
  private beatG: GainNode; private metalG: GainNode; private openG: GainNode; private out: Dial; private drone: Dial; private body: Dial; private cluster: Dial;
  private level = 0; private crested = false; private easing = false; private floor = 0;
  private driftT = 0; private wrongT = 0; private beatT = 1; private metalT = 6;

  constructor(private sfx: Sfx) {
    const c = sfx.ctx, out = c.createGain(), silent = (to: AudioNode) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); return g; }; out.gain.value = 0; out.connect(sfx.under); this.out = new Dial(c, out.gain, 0.5, 0.01);
    const osc = (type: OscillatorType, hz: number, vol: number, to: AudioNode) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = hz; g.gain.value = vol; o.connect(g).connect(to); o.start(); return o; };
    // Drone: two strings that are never quite in tune, and one about a fifth above that is never quite a fifth.
    const drone = silent(out), body = filter(c, 'lowpass', 150, 0.8); body.connect(drone); this.low = [osc('sawtooth', 49, 0.42, body), osc('sawtooth', 49.4, 0.42, body), osc('triangle', 74, 0.4, body)];
    this.drone = new Dial(c, drone.gain, 1.4, 0.006); this.body = new Dial(c, body.frequency, 1.4, 8);
    // Pulse: one large slow muscle. Higher and rounder than the player's own heartbeat, and never as regular.
    this.beatG = silent(out); const drive = shaper(c, 0.15); drive.connect(filter(c, 'highpass', 30)).connect(filter(c, 'lowpass', 260)).connect(this.beatG); this.beat = osc('sine', 58, 1, drive);
    // Peak: four bowed notes a semitone or a tritone apart.
    const cluster = silent(out), bow = filter(c, 'bandpass', 620, 0.6); bow.connect(filter(c, 'lowpass', 1500)).connect(cluster); this.cluster = new Dial(c, cluster.gain, 0.9, 0.003);
    this.wrong = [0, 1, 2, 3].map(i => { const p = c.createStereoPanner(); p.pan.value = [-0.7, 0.6, -0.25, 0.3][i]; p.connect(bow); return osc('sawtooth', 200 + i * 13, 0.25, p); });
    const shake = c.createOscillator(), depth = c.createGain(); shake.frequency.value = 6.3; depth.gain.value = 60; shake.connect(depth).connect(bow.frequency); shake.start();
    // Something far off being dragged over metal.
    this.metalG = silent(out); this.metal = filter(c, 'bandpass', 600, 45); bed(c, 0.93).connect(this.metal).connect(this.metalG);
    // Relief: an open chord, once, and then nothing at all.
    this.openG = silent(out); const warm = filter(c, 'lowpass', 520); warm.connect(this.openG); this.open = [98, 147, 196].map((f, i) => osc(i ? 'sine' : 'triangle', f, [0.5, 0.36, 0.22][i], warm));
  }

  /** Every frame while a match runs. */
  update(tension: number, dt: number): void {
    if (!this.sfx.running) return; const x = Math.min(1, Math.max(0, tension || 0)), t = this.sfx.ctx.currentTime;
    this.level += (x - this.level) * (1 - Math.exp(-dt / (x > this.level ? 1.5 : 0.8)));
    if (x > CREST) { this.crested = true; this.easing = false; }
    if (this.crested && x < OVER) { this.crested = false; this.easing = true; this.floor = x; this.relief(t); }
    if (this.easing) { this.floor = Math.min(this.floor, x); if (x > this.floor + 0.1) this.easing = false; }
    // The director lets tension down slowly. The music does not wait for it: when it is over, it is over.
    const e = this.easing ? this.level * 0.3 : this.level, low = ramp(0.13, 0.55, e), pulse = ramp(0.3, 0.64, e), wrong = ramp(0.58, 0.88, e);
    this.out.to(1); this.drone.to(0.2 * low); this.body.to(120 + 230 * low); this.cluster.to(0.115 * wrong);
    if ((this.driftT -= dt) <= 0) {
      this.driftT = rnd(5, 14); const root = 49 * semi(rnd(-2.5, 2.5));
      this.glide(this.low[0], root, t, 2.5); this.glide(this.low[1], root * semi(rnd(0.08, 0.3)), t, 3); this.glide(this.low[2], root * semi(rnd(6.2, 7.6)), t, 3.5);
    }
    if (wrong > 0.01 && (this.wrongT -= dt) <= 0) { // one of them moves at a time, always to somewhere worse
      this.wrongT = rnd(1.1, 3.4); const i = Math.floor(Math.random() * 4), base = this.low[0].frequency.value * 4; this.glide(this.wrong[i], base * semi([0, 1, 6, 11][i] + rnd(-0.45, 0.45)), t, rnd(0.2, 0.9));
    }
    if (pulse > 0.03 && (this.beatT -= dt) <= 0) {
      this.beatT = (3 - 1.75 * pulse) * rnd(0.72, 1.35); const v = (0.035 + 0.06 * pulse) * rnd(0.75, 1), g = this.beatG.gain;
      this.beat.frequency.setValueAtTime(rnd(60, 72), t); this.beat.frequency.setTargetAtTime(43, t, 0.12); g.setTargetAtTime(v, t, 0.03); g.setTargetAtTime(0, t + 0.13, 0.17);
    }
    if (low > 0.35 && !this.easing && (this.metalT -= dt) <= 0) {
      this.metalT = rnd(9, 27); const f = rnd(310, 980), len = rnd(1.2, 2.6), g = this.metalG.gain; this.metal.frequency.setValueAtTime(f, t); this.metal.frequency.setTargetAtTime(f * rnd(0.88, 1.1), t, len);
      g.setTargetAtTime(rnd(0.3, 0.55) * (0.5 + 0.5 * low), t, len * 0.4); g.setTargetAtTime(0, t + len, len * 0.35);
    }
  }
  /** Leaving the match, or a new stage: silence, and the next one starts from nothing. */
  clear(): void {
    const t = this.sfx.ctx.currentTime; this.out.to(0, 0.25); this.drone.to(0, 0.2); this.cluster.to(0, 0.2); this.level = 0; this.crested = this.easing = false;
    for (const g of [this.beatG, this.metalG, this.openG]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.2); }
  }

  private relief(t: number) {
    const root = 98 * semi(rnd(-2, 3)), g = this.openG.gain; this.drone.to(0, 0.5); this.cluster.to(0, 0.25);
    [1, semi(7), 2].forEach((k, i) => this.open[i].frequency.setTargetAtTime(root * k, t, 0.05));
    g.cancelScheduledValues(t); g.setTargetAtTime(0.13, t + 0.5, 0.9); g.setTargetAtTime(0, t + 3.6, 1.7);
  }
  private glide(o: OscillatorNode, hz: number, t: number, tau: number) { o.frequency.setTargetAtTime(hz, t, tau); }
}
