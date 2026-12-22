// The Echo Mimic speaks: a phrase the victim really said, bent and coming through a radio that should be dead.
import type * as THREE from 'three';
import type { Sfx } from './Sfx';
import { Spot, noiseBuffer, shaper } from './Synth';
import { whisper } from './Throat';

const MAX = 3, V = { x: 0, y: 0, z: 0 };
const place = (o: THREE.Object3D) => { o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements; V.x = e[12]; V.y = e[13]; V.z = e[14]; return V; };
interface Line { spot: Spot; bus: GainNode; at: THREE.Object3D; end: number }

export class MimicVoice {
  private lines: Line[] = [];
  /** Buffer of the last line played, null if it was the whisper. For tests: nothing is stored beyond it. */
  last: AudioBuffer | null = null;
  constructor(private sfx: Sfx) {}
  get speaking() { return this.lines.length; }

  /**
   * pitch 1 = as said, 0.85 = lower and slower. static 0..1 = how much of the signal is gone.
   * buffer null (that player never spoke, or has no microphone) = a whisper without words.
   */
  play(buffer: AudioBuffer | null, at: THREE.Object3D, o: { pitch: number; static: number }): void {
    if (!this.sfx.running) return; this.last = buffer;
    const c = this.sfx.ctx, t = c.currentTime, bad = Math.min(1, Math.max(0, o.static || 0)), rate = Math.min(1.6, Math.max(0.5, o.pitch || 1));
    if (this.lines.length >= MAX) this.end(this.lines.shift()!);
    const spot = new Spot(c, this.sfx.listener.getInput(), 5, 1.15, 90), bus = c.createGain(), p = place(at); spot.move(p.x, p.y, p.z); bus.connect(spot.panner); const lead = 0.09 + bad * 0.12;
    let sec: number;
    if (buffer) {
      sec = buffer.duration / rate; const src = c.createBufferSource(), high = c.createBiquadFilter(), low = c.createBiquadFilter(), grit = shaper(c, 0.1 + Math.round(bad * 4) / 10), g = c.createGain();
      src.buffer = buffer; src.playbackRate.setValueAtTime(rate * 0.97, t); src.playbackRate.linearRampToValueAtTime(rate, t + lead + sec * 0.4); src.playbackRate.linearRampToValueAtTime(rate * 0.93, t + lead + sec);
      high.type = 'highpass'; high.frequency.value = 240 + bad * 160; low.type = 'lowpass'; low.frequency.value = 5200 - bad * 2200; g.gain.value = 0.95;
      // Dropouts: short holes in the signal, more of them the worse it is.
      for (let x = 0.25 + Math.random() * 0.4; x < sec - 0.1; x += 0.25 + Math.random() * (1.5 - bad)) { const w = 0.02 + Math.random() * 0.045 * bad; g.gain.setTargetAtTime(0.12, t + lead + x, 0.004); g.gain.setTargetAtTime(0.95, t + lead + x + w, 0.004); }
      src.connect(high).connect(low).connect(grit).connect(g).connect(bus); src.start(t + lead); sec *= 1.06;
    } else { const g = c.createGain(); g.gain.value = 0.8; g.connect(bus); sec = whisper(this.sfx.synth, g, 0.35); }
    const total = lead + sec + 0.16, hiss = c.createBufferSource(), band = c.createBiquadFilter(), hg = c.createGain(), v = 0.02 + bad * 0.12;
    hiss.buffer = noiseBuffer(c); hiss.loop = true; band.type = 'bandpass'; band.frequency.value = 2100; band.Q.value = 0.7;
    hg.gain.setValueAtTime(0, t); hg.gain.linearRampToValueAtTime(v * 2.4, t + 0.012); hg.gain.setTargetAtTime(v, t + 0.05, 0.03); hg.gain.setTargetAtTime(v * 2, t + total - 0.13, 0.01); hg.gain.linearRampToValueAtTime(0, t + total);
    hiss.connect(band).connect(hg).connect(bus); hiss.start(t, Math.random()); hiss.stop(t + total);
    this.lines.push({ spot, bus, at, end: t + total + 0.05 });
  }
  /** Every frame, after the monsters are posed: running lines follow the head they come from. */
  update(): void {
    if (!this.lines.length) return; const now = this.sfx.ctx.currentTime;
    for (let i = this.lines.length - 1; i >= 0; i--) { const l = this.lines[i]; if (now >= l.end) { this.lines.splice(i, 1); l.bus.disconnect(); l.spot.panner.disconnect(); } else if (l.at.parent) { const p = place(l.at); l.spot.move(p.x, p.y, p.z); } }
  }
  clear(): void { for (const l of this.lines) this.end(l); this.lines.length = 0; this.last = null; }
  private end(l: Line) { const t = this.sfx.ctx.currentTime; l.bus.gain.setTargetAtTime(0, t, 0.008); setTimeout(() => { l.bus.disconnect(); l.spot.panner.disconnect(); }, 80); }
}
