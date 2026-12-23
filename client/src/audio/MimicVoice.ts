// The Echo Mimic speaks: a phrase the victim really said, bent and coming through a radio that should be dead. Or, when they said something
// in the last seconds and still live, their own voice with nothing around it but the wrong room, and a door in between when there is one.
import type * as THREE from 'three';
import type { Sfx } from './Sfx';
import { Dial, Spot, filter, impulse, noiseBuffer, shaper } from './Synth';
import { whisper } from './Throat';
import type { VoiceBank } from './VoiceBank';

/** True when something solid stands between the listener and that point. */
export type Walled = (x: number, y: number, z: number) => boolean;
/** What a closed door leaves, Hz and loudness, and how often it is asked for again. */
const DOOR = 480, OPEN = 5600, SHUT = 0.8, ASK = 0.25;
const MAX = 3, V = { x: 0, y: 0, z: 0 };
const place = (o: THREE.Object3D) => { o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements; V.x = e[12]; V.y = e[13]; V.z = e[14]; return V; };
interface Line { spot: Spot; bus: GainNode; at: THREE.Object3D; end: number; door: { dial: Dial; level: Dial; walled: Walled; shut: boolean } | null }

export class MimicVoice {
  private lines: Line[] = [];
  /** Buffer of the last line played, null if it was the whisper. For tests: nothing is stored beyond it. */
  last: AudioBuffer | null = null;
  /** Where the last line came from: the last ten seconds, the memory of the woods, or nobody. */
  source: 'living' | 'bank' | 'whisper' = 'whisper';
  private tiles: AudioBuffer | null = null;
  constructor(private sfx: Sfx) {}
  get speaking() { return this.lines.length; }
  /** Somewhere behind a door. For tests. */
  get muffled() { return this.lines.some(l => l.door?.shut); }

  /** What the server's `mimic_broadcast` asks for. Every client picks alike, from its own memory of that voice. */
  say(bank: VoiceBank, victim: number, seed: number, at: THREE.Object3D, walled: Walled): void {
    const now = bank.echo(victim, seed), old = now ? null : bank.pick(victim, seed); this.source = now ? 'living' : old ? 'bank' : 'whisper';
    if (now) this.echo(now, at, seed, walled); else this.play(old, at, { pitch: 0.84 + (seed % 17) / 100, static: 0.3 + (seed % 5) / 10 });
  }

  /** Nearly them. Lower or a hair too high, the mouth the wrong size, and it answers from a tiled room that is not there. */
  private echo(buffer: AudioBuffer, at: THREE.Object3D, seed: number, walled: Walled): void {
    if (!this.sfx.running) return; this.last = buffer; if (this.lines.length >= MAX) this.end(this.lines.shift()!);
    const c = this.sfx.ctx, t = c.currentTime + 0.05, high = seed % 5 === 0, rate = high ? 1.07 : 0.86 + (seed % 9) / 100, sec = buffer.duration / rate, mouth = high ? 1.22 : 0.8;
    const spot = new Spot(c, this.sfx.listener.getInput(), 5, 1.15, 90), bus = c.createGain(), door = filter(c, 'lowpass', OPEN, 0.8), p = place(at), shut = walled(p.x, p.y, p.z); spot.move(p.x, p.y, p.z); bus.connect(door).connect(spot.panner);
    const src = c.createBufferSource(), skull = filter(c, 'peaking', 640 * mouth, 1.6, 8), teeth = filter(c, 'peaking', 2300 / mouth, 2.2, -9), dry = c.createGain(), room = c.createConvolver(), wet = c.createGain();
    src.buffer = buffer; src.playbackRate.setValueAtTime(rate, t); src.playbackRate.setValueAtTime(rate, t + sec * 0.72); src.playbackRate.linearRampToValueAtTime(rate * 0.88, t + sec * 1.06); // the last word sinks
    room.normalize = false; room.buffer = this.tiles ??= impulse(c, 0.9, (x, s) => x < 0.004 + s * 0.003 ? 0 : Math.exp(-x * 7.5) * (1 + 0.9 * Math.sin(x * 6.2832 * (s ? 61 : 53)) * Math.exp(-x * 26)), x => 900 + 3000 * Math.exp(-x * 7), x => 0.012 * Math.exp(-x * 6) * Math.sin(x * 6.2832 * 311));
    dry.gain.value = 0.62; wet.gain.value = 0.5; src.connect(filter(c, 'highpass', 150)).connect(skull).connect(teeth).connect(shaper(c, 0.1)).connect(dry).connect(bus); dry.connect(room).connect(wet).connect(bus); src.start(t);
    const d = { dial: new Dial(c, door.frequency, 0.05, 20), level: new Dial(c, bus.gain, 0.05, 0.02), walled, shut }; door.frequency.value = shut ? DOOR : OPEN; bus.gain.value = shut ? SHUT : 1;
    this.lines.push({ spot, bus, at, end: t + sec * 1.08 + 0.9, door: d }); this.asked = c.currentTime;
  }
  private asked = 0;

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
    this.lines.push({ spot, bus, at, end: t + total + 0.05, door: null });
  }
  /** Every frame, after the monsters are posed: running lines follow the head they come from. */
  update(): void {
    if (!this.lines.length) return; const now = this.sfx.ctx.currentTime, ask = now - this.asked > ASK; if (ask) this.asked = now;
    for (let i = this.lines.length - 1; i >= 0; i--) { const l = this.lines[i]; if (now >= l.end) { this.lines.splice(i, 1); l.bus.disconnect(); l.spot.panner.disconnect(); } else if (l.at.parent) { const p = place(l.at); l.spot.move(p.x, p.y, p.z); if (ask && l.door) { const shut = l.door.walled(p.x, p.y, p.z); l.door.shut = shut; l.door.dial.to(shut ? DOOR : OPEN); l.door.level.to(shut ? SHUT : 1); } } }
  }
  clear(): void { for (const l of this.lines) this.end(l); this.lines.length = 0; this.last = null; }
  private end(l: Line) { const t = this.sfx.ctx.currentTime; l.bus.gain.setTargetAtTime(0, t, 0.008); setTimeout(() => { l.bus.disconnect(); l.spot.panner.disconnect(); }, 80); }
}
