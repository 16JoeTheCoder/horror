// Synthesised sound effects: no audio files to load.
import * as THREE from 'three';

export class Sfx {
  readonly listener = new THREE.AudioListener();
  readonly ctx = this.listener.context as AudioContext;
  private noise: AudioBuffer;
  private started = false;
  constructor() {
    this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  /** Must run inside a user gesture. */
  unlock() { void this.ctx.resume().catch(() => undefined); if (!this.started) { this.started = true; this.ambience(); } }
  get running() { return this.ctx.state === 'running'; }

  private out(at: THREE.Vector3 | null, vol: number, ref = 6): AudioNode {
    const g = this.ctx.createGain(); g.gain.value = vol;
    if (at) {
      const p = this.ctx.createPanner(); p.panningModel = 'equalpower'; p.refDistance = ref; p.rolloffFactor = 1.1; p.maxDistance = 120;
      p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; g.connect(p); p.connect(this.listener.getInput());
    } else g.connect(this.listener.getInput());
    return g;
  }
  private burst(dst: AudioNode, type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, q = 0.8, delay = 0) {
    const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(f).connect(g).connect(dst); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  private tone(dst: AudioNode, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(dst); o.start(t); o.stop(t + dur + 0.02);
  }

  play(kind: 'rifle' | 'pistol' | 'swing' | 'clang' | 'hit' | 'jam' | 'clear' | 'reload' | 'step' | 'roll' | 'chop' | 'down' | 'revive' | 'dirt' | 'glass', at: THREE.Vector3 | null = null) {
    if (!this.running) return;
    switch (kind) {
      case 'rifle': { const o = this.out(at, 0.5, 14); this.burst(o, 'lowpass', 5200, 260, 0.24, 1); this.tone(o, 'square', 170, 42, 0.12, 0.5); this.burst(o, 'bandpass', 900, 300, 0.7, 0.13, 0.6, 0.06); break; }
      case 'pistol': { const o = this.out(at, 0.4, 3); this.burst(o, 'bandpass', 2600, 700, 0.09, 1, 1.4); this.tone(o, 'triangle', 320, 90, 0.05, 0.4); break; }
      case 'swing': this.burst(this.out(at, 0.35), 'bandpass', 420, 1500, 0.2, 0.8, 1.8); break;
      case 'clang': { const o = this.out(at, 0.35, 8); for (const [f, v] of [[523, 0.5], [1187, 0.35], [2093, 0.2]]) this.tone(o, 'sine', f, f * 0.97, 0.5, v); this.burst(o, 'highpass', 3000, 2000, 0.05, 0.6); break; }
      case 'hit': { const o = this.out(at, 0.5); this.tone(o, 'sine', 150, 55, 0.13, 1); this.burst(o, 'lowpass', 1200, 200, 0.08, 0.6); break; }
      case 'jam': { const o = this.out(at, 0.45); this.burst(o, 'highpass', 2500, 3500, 0.025, 1); this.tone(o, 'square', 950, 700, 0.03, 0.25, 0.03); break; }
      case 'clear': { const o = this.out(at, 0.45); this.burst(o, 'bandpass', 1500, 2400, 0.06, 1, 3); this.burst(o, 'bandpass', 2200, 1100, 0.07, 1, 3, 0.11); break; }
      case 'reload': { const o = this.out(at, 0.35); this.burst(o, 'bandpass', 1200, 900, 0.05, 0.9, 3, 0.2); this.burst(o, 'bandpass', 1700, 1300, 0.05, 1, 3, 0.85); this.burst(o, 'bandpass', 2300, 1500, 0.06, 0.9, 3, 1.1); break; }
      case 'step': this.burst(this.out(at, 0.09 + Math.random() * 0.04, 2), 'bandpass', 380 + Math.random() * 300, 160, 0.09, 1, 0.9); break;
      case 'roll': this.burst(this.out(at, 0.28, 3), 'lowpass', 300, 900, 0.42, 0.9); break;
      case 'chop': { const o = this.out(at, 0.55, 7); this.burst(o, 'lowpass', 900, 120, 0.16, 1); this.tone(o, 'sawtooth', 120, 40, 0.1, 0.4); this.burst(o, 'bandpass', 2600, 500, 0.12, 0.5, 2, 0.03); break; }
      case 'down': { const o = this.out(at, 0.4, 9); this.tone(o, 'triangle', 420, 95, 0.55, 0.7); this.burst(o, 'lowpass', 400, 80, 0.25, 0.8, 1, 0.3); break; }
      case 'revive': { const o = this.out(at, 0.3, 9); [392, 494, 587].forEach((f, i) => this.tone(o, 'triangle', f, f, 0.22, 0.6, i * 0.09)); break; }
      case 'glass': {
        const o = this.out(at, 0.42); this.burst(o, 'highpass', 5200, 3400, 0.045, 1); this.burst(o, 'bandpass', 3100, 1900, 0.16, 0.5, 2.2, 0.012);
        for (let i = 0; i < 7; i++) { const f = 2300 + Math.random() * 4200; this.tone(o, 'sine', f, f * 0.985, 0.07 + Math.random() * 0.2, 0.16, 0.015 + i * 0.028 + Math.random() * 0.03); } break;
      }
      case 'dirt': this.burst(this.out(at, 0.16, 5), 'bandpass', 900, 260, 0.08, 1, 0.9); break;
    }
  }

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
      if (this.running && !document.hidden) this.burst(this.out(at, 0.05 + Math.random() * 0.13, 2.5), 'bandpass', 1800 + Math.random() * 2600, 900, 0.018 + Math.random() * 0.03, 1, 1.2);
      setTimeout(tick, 60 + Math.random() * 260);
    };
    tick();
  }
}
