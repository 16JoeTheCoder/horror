// What Sector-9 sounds like beyond what the game already has: the bite (three layers, mastered to -1.25 dBFS), the horde answering,
// the ground coming apart, steam. All synthesised.
import type { Sfx } from '../audio/Sfx';
import { Synth } from '../audio/Synth';

const RATE = 48000, SEC = 0.9;
/** The game's ceiling (Synth.master) turns this sample peak into 0.866, -1.25 dBFS. */
const PEAK = 0.915;

export class Sounds {
  /** null until it is rendered. */ bite: AudioBuffer | null = null; private synth: Synth | null = null; private playing: AudioBufferSourceNode | null = null;
  constructor(private sfx: Sfx) { void this.render().catch(() => {}); }
  private async render() {
    const c = new OfflineAudioContext(2, SEC * RATE, RATE), comp = c.createDynamicsCompressor(); comp.threshold.value = -15; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.1; comp.connect(c.destination);
    const S = new Synth(c, c.destination);
    // The tackle.
    S.tone(comp, 'sine', 78, 42, 0.42, 1.0); S.burst(comp, 'lowpass', 320, 70, 0.22, 0.8); S.tone(comp, 'sine', 55, 48, 0.3, 0.7, { delay: 0.12 });
    // A wet snarl through teeth, and what they close on.
    const throat = c.createWaveShaper(), k = new Float32Array(513); for (let i = 0; i < 513; i++) k[i] = Math.tanh((i / 256 - 1) * 5); throat.curve = k;
    const mouth = c.createBiquadFilter(); mouth.type = 'bandpass'; mouth.frequency.value = 1500; mouth.Q.value = 0.7; const vol = c.createGain(); vol.gain.value = 0.55; throat.connect(mouth).connect(vol).connect(comp);
    for (const [f, d] of [[128, 0.08], [97, 0.11], [146, 0.34]] as const) S.tone(throat, 'sawtooth', f * 1.35, f * 0.7, 0.34, 0.6, { delay: d, attack: 0.02 });
    S.burst(comp, 'bandpass', 2400, 900, 0.5, 0.35, 2.5, { delay: 0.1, attack: 0.03 }); S.ticks(comp, 26, 0.38, 900, 2800, 0.75, 6, 0.14);
    // Cloth and skin giving way.
    S.burst(comp, 'highpass', 6200, 8200, 0.16, 0.6, 0.7, { delay: 0.13 }); S.burst(comp, 'highpass', 7600, 6000, 0.2, 0.45, 0.7, { delay: 0.4 }); S.ticks(comp, 14, 0.3, 6000, 9500, 0.5, 3, 0.16);
    const b = await c.startRendering(); let most = 0; const ch = [b.getChannelData(0), b.getChannelData(1)]; for (const d of ch) for (let i = 0; i < d.length; i++) most = Math.max(most, Math.abs(d[i]));
    if (most > 1e-4) for (const d of ch) for (let i = 0; i < d.length; i++) d[i] *= PEAK / most * Math.min(1, (d.length - i) / (0.05 * RATE));
    this.bite = b;
  }
  private get live() { return this.sfx.running ? this.synth ??= new Synth(this.sfx.ctx, this.sfx.bus.mix, this.sfx.bus.loud) : null; }
  biteStart() {
    if (!this.bite || !this.sfx.running) return; this.stopBite(); const c = this.sfx.ctx, s = this.playing = c.createBufferSource(); this.sfx.lead(c.currentTime, 0.7); s.buffer = this.bite; s.connect(this.sfx.bus.loud); s.onended = () => s.disconnect(); s.start();
  }
  stopBite() { this.playing?.stop(); this.playing = null; }
  /** They heard: three voices far down the caves, swelling and thrown back. */
  screech() {
    const S = this.live; if (!S) return; const far = S.gain(0.5, S.valley), dry = S.gain(0.22);
    for (const [d, f, dur] of [[0, 640, 1.8], [0.5, 910, 1.4], [1.15, 520, 2.1]] as const) for (const to of [far, dry]) { S.tone(to, 'sawtooth', f, f * 1.7, dur * 0.4, 0.13, { delay: d, attack: dur * 0.25 }); S.tone(to, 'sawtooth', f * 1.7, f * 0.6, dur * 0.6, 0.1, { delay: d + dur * 0.4, attack: 0.05 }); S.burst(to, 'bandpass', f * 2.4, f, dur * 0.8, 0.1, 5, { delay: d, attack: dur * 0.3 }); }
  }
  /** One swell of the ground; call again while it lasts. */
  rumble(k: number) {
    const S = this.live; if (!S) return; const out = S.gain(0.7 * k); S.burst(out, 'lowpass', 120, 60, 2.4, 0.7, 0.6, { attack: 0.7, hold: 0.5 }); S.tone(out, 'sine', 38, 31, 2.2, 0.5, { attack: 0.8 }); S.ticks(out, 12, 1.8, 180, 700, 0.18, 2);
  }
  /** One of them nearby. pan -1..1, near 0..1. */
  groan(pan: number, near: number, running: boolean) {
    const S = this.live; if (!S) return; const p = this.sfx.ctx.createStereoPanner(), g = S.gain(0.4 * near * near); p.pan.value = pan; p.connect(g);
    const f = 70 + Math.random() * 90, d = running ? 0.35 : 0.9; S.tone(p, 'sawtooth', f * 1.3, f * 0.8, d, 0.16, { attack: 0.08 }); S.burst(p, 'bandpass', f * 9, f * 5, d, 0.4, 6, { attack: 0.06 }); S.ticks(p, 6, d * 0.7, 300, 1400, 0.2, 5);
  }
  steam(near: number) { const S = this.live; if (!S) return; const g = S.gain(0.5 * near); S.burst(g, 'highpass', 3200, 5200, 4.2, 0.4, 0.5, { attack: 0.05, hold: 2.6 }); }
  blast(near: number) { const S = this.live; if (!S) return; const g = S.gain(near, S.loud); S.tone(g, 'sine', 90, 34, 0.7, 0.9); S.burst(g, 'lowpass', 2400, 160, 0.55, 0.9); S.ticks(g, 18, 0.6, 500, 3500, 0.3, 3, 0.04); }
  /** A mounted gun, one round. */
  mg(near: number) { const S = this.live; if (!S || near < 0.02) return; const g = S.gain(0.5 * near, S.loud); S.tone(g, 'square', 150, 52, 0.07, 0.35); S.burst(g, 'bandpass', 1500, 420, 0.09, 0.7, 0.8); S.burst(g, 'highpass', 4200, 2600, 0.03, 0.35); }
  dispose() { this.stopBite(); }
}
