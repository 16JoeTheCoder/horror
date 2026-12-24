// The walkie on your chest. Near by a voice is a voice; between 22 and 28 m it goes over to the walkie by itself (voice/chain.ts), and what
// is left is what a speaker the size of a coin makes of it: no chest, a little torn, a click before and after, and static that grows with
// the distance and the storm. It has no end: the static grows, the voice never goes. One chain per teammate, built with their connection; after that everything is a dial that is turned.
import { RADIO_FAR, RADIO_NEAR } from '../../../shared/protocol';
import { Dial, type Synth, bed, filter, shaper } from './Synth';

/** Loudness from which on somebody counts as talking (0..255), and how long the channel stays open after the last word. */
const TALKS = 12, HANG = 0.42;
/** Against a voice beside you. */
const LEVEL = 0.31;
/** The voices of friends arrive evened out and far louder than the scripted ones that share `handset`. */
const FRIEND = 0.9;
/** Metres past RADIO_NEAR at which distance has done all it can to the signal. */
const WORN = 130;

/** How much of it the monsters hear out of your pocket, d metres away. Mirrors voices.rs. What you hear yourself is `cross` in voice/chain.ts. */
export function share(d: number): number { const k = Math.min(1, Math.max(0, (d - RADIO_NEAR) / (RADIO_FAR - RADIO_NEAR))); return k * k * (3 - 2 * k); }

/** What the band, the little amplifier and the speaker leave of whatever is played into the returned node. */
export function handset(c: BaseAudioContext, to: AudioNode): AudioNode {
  const into = filter(c, 'highpass', 420, 0.54), drive = c.createGain(), level = c.createGain(); drive.gain.value = 2.1; level.gain.value = LEVEL; // two stages each: steep, and flat up to the edge
  into.connect(drive).connect(shaper(c, 0.12)).connect(filter(c, 'highpass', 420, 1.31)).connect(filter(c, 'highpass', 300, 0.7)).connect(filter(c, 'peaking', 1650, 1.2, 4)).connect(filter(c, 'lowpass', 2900, 0.54)).connect(filter(c, 'lowpass', 2900, 1.31)).connect(level).connect(to); return into;
}
/** The channel opens: a tick and a breath of noise. It closes: a tail of static, cut off. */
export function squelch(s: Synth, o: AudioNode, open: boolean, late = 0) {
  if (open) { s.burst(o, 'bandpass', 2300, 1500, 0.024, 2.6, 1.0, { delay: late, hold: 0.006 }); s.burst(o, 'bandpass', 1900, 2300, 0.08, 0.6, 0.7, { delay: late + 0.014, hold: 0.045 }); }
  else { s.burst(o, 'bandpass', 2100, 1700, 0.15, 0.5, 0.6, { delay: late, hold: 0.11 }); s.burst(o, 'bandpass', 1500, 800, 0.016, 0.9, 1.8, { delay: late + 0.15 }); }
}
/** Your own thumb on the switch: a hard little detent, and with it the noise of an open band, or the end of it. */
export function thumb(s: Synth, o: AudioNode, on: boolean) {
  s.burst(o, 'bandpass', 3100, 2100, 0.012, 1, 3); s.tone(o, 'triangle', on ? 880 : 640, on ? 860 : 600, 0.022, 0.3); if (on) squelch(s, o, true, 0.05); else s.burst(o, 'bandpass', 1900, 500, 0.06, 0.4, 0.8, { delay: 0.008 });
}

export class Walkie {
  private out: GainNode; private hiss: GainNode; private level: Dial; private noise: Dial; private feed: AudioNode;
  /** Somebody is on the channel. */
  open = false; private hang = 0;
  /** static = one looping bed that all of them share. */
  constructor(c: BaseAudioContext, private bus: AudioNode, to: AudioNode, private bed: AudioNode) {
    this.out = c.createGain(); this.out.gain.value = 0; this.out.connect(to); this.feed = handset(c, this.out); bus.connect(this.feed);
    this.hiss = c.createGain(); this.hiss.gain.value = 0; bed.connect(this.hiss).connect(to); this.level = new Dial(c, this.out.gain, 0.06, 0.015); this.noise = new Dial(c, this.hiss.gain, 0.03, 0.002);
  }
  /** The noise of an empty band, breathing a little. Built once. */
  static bed(c: BaseAudioContext): AudioNode {
    const g = c.createGain(), lfo = c.createOscillator(), deep = c.createGain(); g.gain.value = 0.75; lfo.frequency.value = 5.3; deep.gain.value = 0.25; lfo.connect(deep).connect(g.gain); lfo.start(); bed(c, 1.13).connect(filter(c, 'bandpass', 2000, 0.6)).connect(filter(c, 'highpass', 600, 0.7)).connect(g); return g;
  }
  /** Every frame. k = `share` of this voice, 0 with either walkie off; d = metres; voice 0..255; storm 0..1. s = null while nothing can be heard yet. */
  update(k: number, d: number, voice: number, storm: number, dt: number, s: Synth | null): void {
    this.level.to(FRIEND * Math.sin(k * Math.PI / 2)); if (k > 0.03 && voice > TALKS) this.hang = HANG; else this.hang = k > 0.03 ? this.hang - dt : 0;
    const on = this.hang > 0; if (on !== this.open) { this.open = on; if (s && (on || k > 0.03)) squelch(s, s.gain(0.24 * Math.max(0.35, k), s.out), on); }
    const far = Math.min(1, Math.max(0, d - RADIO_NEAR) / WORN); this.noise.to(on ? Math.min(1, k * 1.5) * (0.012 + 0.075 * far + 0.085 * storm) : 0);
  }
  /** The match is over: nobody is on it. */
  hush() { this.hang = 0; this.open = false; this.level.to(0); this.noise.to(0); }
  close() { this.hang = 0; this.open = false; try { this.bus.disconnect(this.feed); this.bed.disconnect(this.hiss); } catch { /* already gone */ } this.out.disconnect(); this.hiss.disconnect(); }
}
