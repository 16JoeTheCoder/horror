// The sound toolbox: one-shot layers on any AudioContext, so the same recipes run live and in an OfflineAudioContext
// where their peaks can be measured.

/** Everything the game makes passes one limiter. Nothing after it can exceed CEILING. */
const CEILING = 0.89;
/** Audible end of an exponential decay, about -62 dB. */
const END = 0.0008;

const noiseOf = new WeakMap<BaseAudioContext, AudioBuffer>();
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseOf.get(ctx); if (b) return b;
  b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseOf.set(ctx, b); return b;
}
const airOf = new WeakMap<BaseAudioContext, AudioBuffer>();
/** Nine seconds of stereo noise for beds that never stop: two seconds would be heard coming round again. */
export function airBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = airOf.get(ctx); if (b) return b;
  b = ctx.createBuffer(2, ctx.sampleRate * 9, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  airOf.set(ctx, b); return b;
}
const curves = new Map<string, Float32Array<ArrayBuffer>>();
function curve(key: string, f: (x: number) => number) { let c = curves.get(key); if (!c) { c = new Float32Array(1025); for (let i = 0; i < 1025; i++) c[i] = f(i / 512 - 1); curves.set(key, c); } return c; }
/** Throat and speaker distortion, 0 clean .. 1 torn. */
export function shaper(ctx: BaseAudioContext, amount: number): WaveShaperNode {
  const s = ctx.createWaveShaper(), k = 1 + amount * 14; s.curve = curve(`d${amount}`, x => Math.tanh(x * k + amount * 0.2) / Math.tanh(k + amount * 0.2) * (1 - amount * 0.25)); s.oversample = '2x'; return s;
}

/** Input of the master bus: a limiter with its automatic make-up gain taken back out, then a soft ceiling. */
export function master(ctx: BaseAudioContext, out: AudioNode): AudioNode {
  const comp = ctx.createDynamicsCompressor(), trim = ctx.createGain(), top = ctx.createWaveShaper();
  comp.threshold.value = -5; comp.knee.value = 4; comp.ratio.value = 6; comp.attack.value = 0.005; comp.release.value = 0.2; trim.gain.value = 0.76;
  top.curve = curve('top', x => { const a = Math.abs(x), k = 0.6; return Math.sign(x) * (a < k ? a : k + (CEILING - k) * Math.tanh((a - k) / (CEILING - k))); });
  comp.connect(trim).connect(top).connect(out); return comp;
}

export interface Shape { /** Seconds until the layer starts. */ delay?: number; /** Rise time; 0 = a hit. */ attack?: number; /** Seconds at full level before the decay. */ hold?: number }

export class Synth {
  private noise: AudioBuffer; private cliffs: AudioNode | null = null;
  /** out = where dry sound goes, normally the listener. */
  constructor(readonly ctx: BaseAudioContext, readonly out: AudioNode) { this.noise = noiseBuffer(ctx); }

  private env(g: AudioParam, t: number, dur: number, vol: number, s: Shape) {
    const a = s.attack ?? 0, top = t + a + (s.hold ?? 0);
    if (a > 0) { g.setValueAtTime(END, t); g.exponentialRampToValueAtTime(vol, t + a); if (s.hold) g.setValueAtTime(vol, top); } else g.setValueAtTime(vol, t);
    g.exponentialRampToValueAtTime(END, Math.max(top + 0.004, t + dur));
  }
  /** Filtered noise, swept from f0 to f1. */
  burst(dst: AudioNode, type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, q = 0.8, shape: Shape = {}) {
    const c = this.ctx, t = c.currentTime + (shape.delay ?? 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g.gain, t, dur, vol, shape); s.connect(f).connect(g).connect(dst); s.start(t, Math.random()); s.stop(t + dur + 0.03);
  }
  tone(dst: AudioNode, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, shape: Shape = {}) {
    const c = this.ctx, t = c.currentTime + (shape.delay ?? 0), o = c.createOscillator(), g = c.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); this.env(g.gain, t, dur, vol, shape); o.connect(g).connect(dst); o.start(t); o.stop(t + dur + 0.03);
  }
  /** Dry random ticks: splintering wood, claws, crackle. */
  ticks(dst: AudioNode, n: number, over: number, f0: number, f1: number, vol: number, q = 4, delay = 0) {
    for (let i = 0; i < n; i++) { const f = f0 + Math.random() * (f1 - f0); this.burst(dst, 'bandpass', f, f * 0.7, 0.012 + Math.random() * 0.03, vol * (0.35 + Math.random() * 0.65), q, { delay: delay + Math.random() * over }); }
  }
  gain(vol: number, dst: AudioNode = this.out): GainNode { const g = this.ctx.createGain(); g.gain.value = vol; g.connect(dst); return g; }
  /** The valley answers a gunshot: three late, dull repeats off the cliffs. Shared by all shots, built once. */
  get echo(): AudioNode {
    if (this.cliffs) return this.cliffs;
    const c = this.ctx, send = c.createGain(), low = c.createBiquadFilter(), high = c.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 1300; high.type = 'highpass'; high.frequency.value = 110; send.connect(high).connect(low);
    for (const [sec, vol, pan] of [[0.21, 0.55, -0.7], [0.34, 0.40, 0.75], [0.57, 0.22, -0.2]]) {
      const d = c.createDelay(1), g = c.createGain(), p = c.createStereoPanner(), dull = c.createBiquadFilter(); d.delayTime.value = sec; g.gain.value = vol; p.pan.value = pan; dull.type = 'lowpass'; dull.frequency.value = 1500 - sec * 1500;
      low.connect(d); d.connect(dull).connect(g).connect(p).connect(this.out);
    }
    return this.cliffs = send;
  }
}

/** A point in the world that sound comes from. Moves are ramped over one frame, as three.js does it. */
export class Spot {
  readonly panner: PannerNode; private fresh = true;
  constructor(private ctx: BaseAudioContext, out: AudioNode, ref: number, rolloff = 1.1, max = 120) {
    const p = this.panner = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = rolloff; p.maxDistance = max; p.connect(out);
  }
  /** jump = the caller has faded the sound out: take the new place at once. */
  move(x: number, y: number, z: number, jump = false) {
    const p = this.panner, t = this.ctx.currentTime, now = this.fresh || jump; this.fresh = false;
    for (const [a, v] of [[p.positionX, x], [p.positionY, y], [p.positionZ, z]] as const) { if (now) { a.cancelScheduledValues(t); a.setValueAtTime(v, t); } else a.linearRampToValueAtTime(v, t + 0.02); }
  }
  reach(ref: number, rolloff: number, max: number) { this.panner.refDistance = ref; this.panner.rolloffFactor = rolloff; this.panner.maxDistance = max; }
}

/** A parameter of a node that runs all match. It is only scheduled when its goal has moved, so most frames cost one comparison. */
export class Dial {
  private goal = NaN;
  constructor(private ctx: BaseAudioContext, private p: AudioParam, private tau: number, private step: number) {}
  to(v: number, tau = this.tau) {
    if (Math.abs(v - this.goal) < this.step && (v !== 0 || this.goal === 0)) return; // zero is always reached
    this.goal = v; this.p.setTargetAtTime(v, this.ctx.currentTime, tau);
  }
}
/** A looping noise bed. rate shifts it, so two beds from one buffer never line up. */
export function bed(ctx: BaseAudioContext, rate: number): AudioBufferSourceNode {
  const s = ctx.createBufferSource(); s.buffer = airBuffer(ctx); s.loop = true; s.playbackRate.value = rate; s.start(0, Math.random() * 9); return s;
}
export function filter(ctx: BaseAudioContext, type: BiquadFilterType, hz: number, q = 0.7, db = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = db; return f;
}
