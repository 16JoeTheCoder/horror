// Synthesised sound effects: no audio files to load.
import * as THREE from 'three';
import { Spot, Synth, master, noiseBuffer } from './Synth';

export type SoundKind = 'rifle' | 'pistol' | 'swing' | 'clang' | 'hit' | 'flesh' | 'jam' | 'clear' | 'reload' | 'step' | 'roll' | 'chop' | 'down' | 'revive' | 'dirt' | 'glass' | 'signal' | 'ammo' | 'blackout' | 'power';
export const SOUNDS: readonly SoundKind[] = ['rifle', 'pistol', 'swing', 'clang', 'hit', 'flesh', 'jam', 'clear', 'reload', 'step', 'roll', 'chop', 'down', 'revive', 'dirt', 'glass', 'signal', 'ammo', 'blackout', 'power'];

/** One sound, built from layers. out(volume, reach) opens its place in the world. */
export function recipe(s: Synth, kind: SoundKind, out: (vol: number, ref?: number) => AudioNode) {
  const r = Math.random;
  switch (kind) {
    case 'rifle': { // crack, body, chest, bolt, then the valley
      const o = out(0.86, 14), f = 0.94 + r() * 0.12;
      s.burst(o, 'highpass', 3600 * f, 1500, 0.03, 0.75); s.burst(o, 'lowpass', 5600 * f, 230, 0.3, 1.25, 0.8, { hold: 0.018 }); s.tone(o, 'sine', 150 * f, 36, 0.3, 1.05, { hold: 0.02 }); s.tone(o, 'square', 190 * f, 48, 0.07, 0.22);
      s.burst(o, 'bandpass', 760, 210, 0.75, 0.3, 0.6, { delay: 0.03, attack: 0.03 }); s.burst(o, 'bandpass', 3900, 2700, 0.024, 0.16, 5, { delay: 0.058 }); s.burst(o, 'bandpass', 2500, 1900, 0.03, 0.12, 5, { delay: 0.086 });
      s.burst(s.gain(0.42, s.echo), 'lowpass', 2400 * f, 180, 0.26, 1); break;
    }
    case 'pistol': { // suppressed: gas, a cough of low end and the slide; hardly any echo
      const o = out(0.44, 3.5), f = 0.94 + r() * 0.12;
      s.burst(o, 'bandpass', 2500 * f, 620, 0.085, 1, 1.2); s.burst(o, 'highpass', 5200, 3000, 0.05, 0.22, 0.7, { delay: 0.006 }); s.tone(o, 'sine', 210 * f, 62, 0.07, 0.6);
      s.burst(o, 'bandpass', 3300, 2500, 0.018, 0.34, 6, { delay: 0.042 }); s.burst(o, 'bandpass', 2300, 1700, 0.024, 0.30, 6, { delay: 0.079 }); s.burst(s.gain(0.05, s.echo), 'lowpass', 1500, 300, 0.09, 1); break;
    }
    case 'swing': { const o = out(0.35); s.burst(o, 'bandpass', 380, 1500, 0.2, 0.8, 1.8, { attack: 0.06 }); s.burst(o, 'lowpass', 260, 500, 0.16, 0.3, 0.8, { attack: 0.05 }); break; }
    case 'clang': { const o = out(0.35, 8), f = 0.95 + r() * 0.1; for (const [h, v] of [[523, 0.45], [1187, 0.32], [2093, 0.18], [3271, 0.08]]) s.tone(o, 'sine', h * f, h * f * 0.97, 0.5 - h / 9000, v); s.burst(o, 'highpass', 3000, 2000, 0.05, 0.5); break; }
    case 'hit': { const o = out(0.4); s.tone(o, 'sine', 150, 55, 0.13, 1); s.burst(o, 'lowpass', 1200, 200, 0.08, 0.6); break; }
    case 'flesh': { // something that is mostly water: a slap, the give behind it, a wet pull
      const o = out(0.5, 7), f = 0.9 + r() * 0.2; s.burst(o, 'lowpass', 1100 * f, 150, 0.1, 0.95); s.tone(o, 'sine', 118 * f, 46, 0.13, 0.75);
      s.burst(o, 'bandpass', 2300 * f, 800, 0.035, 0.4, 1.6, { delay: 0.004 }); s.burst(o, 'bandpass', 480 * f, 1500, 0.09, 0.34, 6, { delay: 0.035, attack: 0.02 }); break;
    }
    case 'jam': { const o = out(0.45); s.burst(o, 'highpass', 2500, 3500, 0.025, 1); s.tone(o, 'square', 950, 700, 0.03, 0.25, { delay: 0.03 }); break; }
    case 'clear': { const o = out(0.45); s.burst(o, 'bandpass', 1500, 2400, 0.06, 1, 3); s.burst(o, 'bandpass', 2200, 1100, 0.07, 1, 3, { delay: 0.11 }); s.ticks(o, 3, 0.1, 2600, 4200, 0.3, 6, 0.14); break; }
    case 'reload': { const o = out(0.35); s.burst(o, 'bandpass', 1200, 900, 0.05, 0.9, 3, { delay: 0.2 }); s.burst(o, 'lowpass', 500, 260, 0.12, 0.25, 0.8, { delay: 0.45, attack: 0.04 }); s.burst(o, 'bandpass', 1700, 1300, 0.05, 1, 3, { delay: 0.85 }); s.tone(o, 'sine', 170, 90, 0.06, 0.4, { delay: 0.85 }); s.burst(o, 'bandpass', 2300, 1500, 0.06, 0.9, 3, { delay: 1.1 }); break; }
    case 'step': { const o = out(0.10 + r() * 0.04, 2); s.burst(o, 'bandpass', 380 + r() * 300, 160, 0.09, 1, 0.9); s.ticks(o, 2, 0.07, 1500, 3400, 0.22, 2, 0.015); break; }
    case 'roll': { const o = out(0.28, 3); s.burst(o, 'lowpass', 300, 900, 0.42, 0.9); s.tone(o, 'sine', 95, 50, 0.12, 0.5, { delay: 0.12 }); break; }
    case 'chop': { const o = out(0.55, 7); s.burst(o, 'lowpass', 900, 120, 0.16, 1); s.tone(o, 'sawtooth', 120, 40, 0.1, 0.4); s.burst(o, 'bandpass', 2600, 500, 0.12, 0.5, 2, { delay: 0.03 }); s.ticks(o, 4, 0.06, 900, 2200, 0.5, 5, 0.01); break; }
    case 'down': { const o = out(0.4, 9); s.tone(o, 'triangle', 420, 95, 0.55, 0.7); s.burst(o, 'lowpass', 400, 80, 0.25, 0.8, 1, { delay: 0.3 }); break; }
    case 'revive': { const o = out(0.3, 9); [392, 494, 587].forEach((f, i) => s.tone(o, 'triangle', f, f, 0.22, 0.6, { delay: i * 0.09 })); break; }
    case 'glass': {
      const o = out(0.42); s.burst(o, 'highpass', 5200, 3400, 0.045, 1); s.burst(o, 'bandpass', 3100, 1900, 0.16, 0.5, 2.2, { delay: 0.012 });
      for (let i = 0; i < 7; i++) { const f = 2300 + r() * 4200; s.tone(o, 'sine', f, f * 0.985, 0.07 + r() * 0.2, 0.16, { delay: 0.015 + i * 0.028 + r() * 0.03 }); } break;
    }
    case 'dirt': { const o = out(0.18, 5); s.burst(o, 'bandpass', 900, 260, 0.08, 1, 0.9); s.ticks(o, 3, 0.12, 700, 2600, 0.3, 2, 0.04); break; }
    case 'signal': { // the recorder loses its picture
      const o = out(0.26); s.burst(o, 'highpass', 1400, 2600, 0.24, 0.8, 0.7, { hold: 0.09 }); s.tone(o, 'square', 118, 118, 0.16, 0.22, { hold: 0.08 }); s.tone(o, 'sine', 2900, 700, 0.12, 0.16, { delay: 0.05 }); s.ticks(o, 6, 0.22, 1800, 5200, 0.5, 5); break;
    }
    case 'ammo': { // loose rounds in a tin, then a magazine pushed home
      const o = out(0.85, 4); s.burst(o, 'bandpass', 900, 600, 0.07, 0.5, 1.4); s.ticks(o, 7, 0.16, 2600, 5200, 0.55, 9, 0.02);
      for (let i = 0; i < 4; i++) { const f = 2900 + r() * 1900; s.tone(o, 'sine', f, f * 0.99, 0.06 + r() * 0.05, 0.10, { delay: 0.03 + i * 0.04 + r() * 0.02 }); }
      s.burst(o, 'bandpass', 1500, 1150, 0.05, 0.9, 3, { delay: 0.27 }); s.tone(o, 'sine', 165, 85, 0.07, 0.5, { delay: 0.27 }); break;
    }
    case 'blackout': { // a breaker lets go, the wind takes the fire, a hum runs down into nothing
      const o = out(1); s.burst(o, 'lowpass', 1500, 170, 0.09, 1); s.tone(o, 'sine', 92, 38, 0.32, 0.9); s.ticks(o, 5, 0.12, 1300, 3400, 0.5, 6, 0.01);
      s.burst(o, 'lowpass', 1500, 130, 0.95, 0.5, 0.6, { delay: 0.05, attack: 0.14 });
      s.tone(o, 'sawtooth', 118, 24, 1.7, 0.11, { delay: 0.03, hold: 0.1 }); s.tone(o, 'triangle', 238, 41, 1.5, 0.20, { delay: 0.03, hold: 0.1 }); break;
    }
    case 'power': { // the breaker goes back in, tubes stutter, the fire takes
      const o = out(0.8); s.burst(o, 'bandpass', 1500, 850, 0.05, 1, 2); s.tone(o, 'sine', 128, 66, 0.12, 0.7); s.ticks(o, 5, 0.42, 2300, 4800, 0.4, 7, 0.09);
      s.tone(o, 'triangle', 62, 120, 0.95, 0.24, { delay: 0.06, attack: 0.36, hold: 0.16 }); s.tone(o, 'sawtooth', 121, 120, 0.8, 0.035, { delay: 0.3, attack: 0.2, hold: 0.1 });
      s.burst(o, 'lowpass', 190, 720, 0.65, 0.5, 0.7, { delay: 0.32, attack: 0.16 }); break;
    }
  }
}

export class Sfx {
  readonly listener = new THREE.AudioListener();
  readonly ctx = this.listener.context as AudioContext;
  /** Shared by every other sound module, so all of them use one noise bank, one valley and one limiter. */
  readonly synth: Synth;
  /** What gives way while one sound carries the scene. The score plays into this. */
  readonly under: GainNode;
  /** The campfire crackles. Off while a blackout has put it out. */
  fire = true;
  private noise: AudioBuffer;
  private started = false; private ledTill = 0;
  constructor() {
    this.noise = noiseBuffer(this.ctx); this.synth = new Synth(this.ctx, this.listener.getInput());
    this.listener.gain.disconnect(); this.listener.gain.connect(master(this.ctx, this.ctx.destination));
    this.under = this.ctx.createGain(); this.under.connect(this.listener.getInput());
  }
  /** From `at` (context time) for `sec` seconds one sound carries the scene: thunder, a shriek, a Brute's blow. */
  lead(at: number, sec: number) {
    const g = this.under.gain; this.ledTill = Math.max(this.ledTill, at + sec); g.cancelScheduledValues(at);
    g.setTargetAtTime(0.1, at, 0.05); g.setTargetAtTime(1, this.ledTill, 0.9);
  }
  /** Must run inside a user gesture. */
  unlock() { void this.ctx.resume().catch(() => undefined); if (!this.started) { this.started = true; this.ambience(); } }
  get running() { return this.ctx.state === 'running'; }

  private out(at: THREE.Vector3 | null, vol: number, ref = 6): AudioNode {
    const g = this.ctx.createGain(); g.gain.value = vol;
    if (at) { const p = new Spot(this.ctx, this.listener.getInput(), ref); p.move(at.x, at.y, at.z); g.connect(p.panner); } else g.connect(this.listener.getInput());
    return g;
  }
  play(kind: SoundKind, at: THREE.Vector3 | null = null) { if (this.running) recipe(this.synth, kind, (vol, ref) => this.out(at, vol, ref)); }

  // Fear: two looping voices built once. A beat or a breath only schedules ramps on them.
  private body: { out: GainNode; beat: GainNode; osc: OscillatorNode; breath: GainNode; band: BiquadFilterNode } | null = null;
  private beatT = 0; private breathT = 0; private inhale = false; private fearOut = 0;
  /** Heartbeat and breath in the player's own chest. level 0..1; silent at 0. Call every frame. */
  fear(level: number, dt: number) {
    if (!this.running) return;
    const x = level > 0.04 ? Math.min(1, (level - 0.04) / 0.96) : 0; if (!this.body) { if (!x) return; this.body = this.makeBody(); }
    const b = this.body, t = this.ctx.currentTime;
    if (Math.abs(x - this.fearOut) > 0.02 || (x === 0) !== (this.fearOut === 0)) { this.fearOut = x; const g = b.out.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(x === 0 ? 0 : 0.08 + 0.5 * x, t + 0.25); }
    if (!x) { this.beatT = this.breathT = 0; return; }
    if ((this.beatT -= dt) <= 0) {
      this.beatT = 60 / (58 + 88 * x); const gap = Math.min(0.24, this.beatT * 0.32);
      this.thump(t, 0.95); this.thump(t + gap, 0.6);
    }
    if ((this.breathT -= dt) <= 0) {
      this.inhale = !this.inhale; const half = (this.inhale ? 0.85 : 1.15) * (1.75 - 1.15 * x); this.breathT = half;
      const v = Math.max(0, x - 0.12) * (this.inhale ? 0.20 : 0.27), g = b.breath.gain, f = b.band.frequency;
      g.setTargetAtTime(v, t, half * 0.16); g.setTargetAtTime(0, t + half * 0.5, half * 0.13);
      f.setTargetAtTime(this.inhale ? 1500 + 500 * x : 620, t, half * 0.3);
    }
  }
  private thump(t: number, v: number) {
    const b = this.body!; b.osc.frequency.setValueAtTime(92, t); b.osc.frequency.exponentialRampToValueAtTime(44, t + 0.09);
    b.beat.gain.setTargetAtTime(v, t, 0.006); b.beat.gain.setTargetAtTime(0, t + 0.045, 0.035);
  }
  private makeBody() {
    const c = this.ctx, out = c.createGain(), beat = c.createGain(), osc = c.createOscillator(), low = c.createBiquadFilter(), breath = c.createGain(), band = c.createBiquadFilter(), air = c.createBufferSource();
    out.gain.value = beat.gain.value = breath.gain.value = 0; osc.type = 'triangle'; osc.frequency.value = 50; low.type = 'lowpass'; low.frequency.value = 210;
    air.buffer = this.noise; air.loop = true; band.type = 'bandpass'; band.frequency.value = 900; band.Q.value = 0.9;
    osc.connect(beat).connect(low).connect(out); air.connect(band).connect(breath).connect(out); out.connect(this.listener.getInput()); osc.start(); air.start();
    return { out, beat, osc, breath, band };
  }

  /** Wind bed plus fire crackle at the camp. */
  private ambience() {
    const wind = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(), lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
    wind.buffer = this.noise; wind.loop = true; f.type = 'lowpass'; f.frequency.value = 330; g.gain.value = 0.022; lfo.frequency.value = 0.09; lg.gain.value = 0.012;
    lfo.connect(lg).connect(g.gain); wind.connect(f).connect(g).connect(this.listener.getInput()); wind.start(); lfo.start();
    const at = new THREE.Vector3(0, 0.4, 0), tick = () => {
      if (this.running && this.fire && !document.hidden) this.synth.burst(this.out(at, 0.05 + Math.random() * 0.13, 2.5), 'bandpass', 1800 + Math.random() * 2600, 900, 0.018 + Math.random() * 0.03, 1, 1.2);
      setTimeout(tick, 60 + Math.random() * 260);
    };
    tick();
  }
}
