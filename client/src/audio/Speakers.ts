// The parish PA. Whoever holds the key at the desk comes out of every horn on a pole: thin, torn, and later the further away it
// hangs. Only the live voice that WebRTC already delivers is played, on this machine. Nothing is recorded, kept or sent.
// You do not hear yourself back: an open microphone next to a loudspeaker howls. You hear the horns open and hiss instead.
import type { LandmarkInit, PlayerSnap } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Dial, Spot, type Synth, bed, filter, shaper } from './Synth';

const SOUND = 343, REF = 9, MAX = 170, LONGEST = 0.9;
/** What a horn on a pole leaves of a voice. */
export function tannoy(ctx: BaseAudioContext, to: AudioNode): AudioNode {
  const low = filter(ctx, 'highpass', 520, 0.8), high = filter(ctx, 'lowpass', 2900, 0.9), horn = filter(ctx, 'peaking', 1450, 2.2, 11), paper = filter(ctx, 'peaking', 2350, 4, 6), drive = ctx.createGain(), level = ctx.createGain(); drive.gain.value = 2.6; level.gain.value = 0.28;
  low.connect(filter(ctx, 'highpass', 420, 0.7)).connect(drive).connect(shaper(ctx, 0.45)).connect(filter(ctx, 'highpass', 40, 0.7)).connect(horn).connect(paper).connect(high).connect(filter(ctx, 'lowpass', 3400, 0.7)).connect(level).connect(to); return low;
}
/** The key goes down: a clunk, the amplifier wakes. It comes up: a tail of noise, cut off. */
export function squelch(s: Synth, on: boolean, o: AudioNode) {
  if (on) { s.burst(o, 'bandpass', 1700, 1100, 0.03, 1, 2); s.burst(o, 'bandpass', 2100, 1700, 0.16, 0.55, 0.8, { delay: 0.03, attack: 0.02 }); s.tone(o, 'sine', 640, 1480, 0.22, 0.24, { delay: 0.05, attack: 0.05 }); } // the start of a howl that somebody catches
  else { s.burst(o, 'bandpass', 1900, 1500, 0.21, 0.8, 0.7, { hold: 0.13 }); s.burst(o, 'bandpass', 1300, 700, 0.035, 0.9, 2, { delay: 0.21 }); }
}

export class Speakers {
  /** For scripts/verify: the same sound on an OfflineAudioContext. */
  static readonly bench = { tannoy, squelch };
  private poles: { x: number; y: number; z: number; delay: DelayNode; time: Dial; spot: Spot }[] = [];
  private into: GainNode; private voice: AudioNode; private hiss: Dial; private wired = new Map<number, AudioNode>(); private open = false;
  /** source = `VoiceChat.source`: a teammate's voice before it is placed. */
  constructor(private sfx: Sfx, private source: (id: number) => AudioNode | null) {
    const c = sfx.ctx, hiss = c.createGain(); this.into = c.createGain(); this.into.gain.value = 1.5; this.voice = tannoy(c, this.into); hiss.gain.value = 0; bed(c, 0.83).connect(filter(c, 'bandpass', 1800, 0.8)).connect(hiss).connect(this.into); this.hiss = new Dial(c, hiss.gain, 0.04, 0.001);
  }
  build(landmarks: readonly LandmarkInit[]) {
    this.clear(); for (const p of this.poles) { p.delay.disconnect(); p.spot.panner.disconnect(); this.into.disconnect(p.delay); } this.poles = []; const c = this.sfx.ctx;
    for (const l of landmarks) if (l.key === 'speaker') { const delay = c.createDelay(1), spot = new Spot(c, this.sfx.listener.getInput(), REF, 1, MAX); spot.move(...l.p); this.into.connect(delay).connect(spot.panner); this.poles.push({ x: l.p[0], y: l.p[1], z: l.p[2], delay, time: new Dial(c, delay.delayTime, 0.25, 0.004), spot }); }
  }
  /** Every frame. Cheap while nobody is on the air. */
  update(players: readonly PlayerSnap[], x: number, y: number, z: number): void {
    if (!this.poles.length) return; let on = false;
    for (const p of players) if (p.on_air && p.connected) { on = true; if (!this.wired.has(p.id)) { const s = this.source(p.id); if (s) { s.connect(this.voice); this.wired.set(p.id, s); } } }
    if (this.wired.size) for (const [id, s] of this.wired) if (!players.some(p => p.id === id && p.on_air && p.connected) || this.source(id) !== s) this.cut(id, s);
    if (on || this.open) for (const p of this.poles) p.time.to(Math.min(LONGEST, Math.hypot(p.x - x, p.y - y, p.z - z) / SOUND));
    if (on !== this.open) { this.open = on; this.hiss.to(on ? 0.035 : 0); if (this.sfx.running) squelch(this.sfx.synth, on, this.sfx.synth.gain(0.5, this.into)); }
  }
  private cut(id: number, s: AudioNode) { try { s.disconnect(this.voice); } catch { /* the peer is gone and took its wire along */ } this.wired.delete(id); }
  /** Voices on the horns now. */
  get live() { return this.wired.size; }
  clear() { for (const [id, s] of this.wired) this.cut(id, s); this.open = false; this.hiss.to(0); }
}
