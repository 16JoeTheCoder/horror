// The sound toolbox: one-shot layers on any AudioContext, so the same recipes run live and in an OfflineAudioContext
// where their peaks can be measured.

/** Everything the game makes passes one limiter. Nothing after it can exceed CEILING. */
const CEILING = 0.98;
/** 0.76 takes the limiter's make-up gain back out; the rest is the room a gunshot needs to stand above everything else. */
const MIX = 0.76 * 0.8;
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

/** mix: the way in for everything, a limiter. loud: past the limiter, for gunfire alone. It may fill the picture to the ceiling
 *  for a tenth of a second, and because the limiter never hears it, voices and monsters are not pushed down behind it. */
export interface Bus { mix: AudioNode; loud: AudioNode }
/** The master bus: a limiter with its automatic make-up gain taken back out, then a soft ceiling over both ways in. */
export function master(ctx: BaseAudioContext, out: AudioNode): Bus {
  const comp = ctx.createDynamicsCompressor(), trim = ctx.createGain(), loud = ctx.createGain(), top = ctx.createWaveShaper();
  comp.threshold.value = -5; comp.knee.value = 4; comp.ratio.value = 6; comp.attack.value = 0.005; comp.release.value = 0.2; trim.gain.value = MIX;
  top.curve = curve('top', x => { const a = Math.abs(x), k = 0.6; return Math.sign(x) * (a < k ? a : k + (CEILING - k) * Math.tanh((a - k) / (CEILING - k))); });
  comp.connect(trim).connect(top).connect(out); loud.connect(top); return { mix: comp, loud };
}

export interface Shape { /** Seconds until the layer starts. */ delay?: number; /** Rise time; 0 = a hit. */ attack?: number; /** Seconds at full level before the decay. */ hold?: number }

export class Synth {
  private noise: AudioBuffer; private cliffs: AudioNode | null = null; private far: AudioNode | null = null; private near: AudioNode | null = null;
  /** out = where dry sound goes, normally the listener. loud = where gunfire goes, see `master`. */
  constructor(readonly ctx: BaseAudioContext, readonly out: AudioNode, readonly loud: AudioNode = out) { this.noise = noiseBuffer(ctx); }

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
  /** What answers a gunshot: outside the whole valley, rolling away over two seconds; inside four walls, at once and boxy.
   *  One convolver each, built with the first shot, so a burst of fire costs nothing extra. */
  get valley(): AudioNode { return this.far ??= this.space(valleyIR(this.ctx)); }
  get walls(): AudioNode { return this.near ??= this.space(wallsIR(this.ctx)); }
  private space(ir: AudioBuffer): AudioNode { const v = this.ctx.createConvolver(); v.normalize = false; v.buffer = ir; v.connect(this.loud); return v; }
}

/** Noise shaped by env(t, side) and dulled to cut(t) Hz, brought to one unit of energy per side. tone adds what rings. */
export function impulse(c: BaseAudioContext, sec: number, env: (t: number, side: number) => number, cut: (t: number) => number, tone: (t: number) => number): AudioBuffer {
  const rate = c.sampleRate, n = Math.floor(sec * rate), b = c.createBuffer(2, n, rate);
  for (let s = 0; s < 2; s++) {
    const d = b.getChannelData(s); let a = 0, z = 0, e = 0;
    for (let i = 0; i < n; i++) { const t = i / rate, k = 1 - Math.exp(-6.2832 * cut(t) / rate); a += (Math.random() * 2 - 1 - a) * k; z += (a - z) * k; d[i] = z / Math.sqrt(k) * env(t, s) + tone(t); e += d[i] * d[i]; }
    const g = 1 / Math.sqrt(e || 1); for (let i = 0; i < n; i++) d[i] *= g * Math.min(1, (n - i) / (0.02 * rate));
  }
  return b;
}
/** Cliffs: when each one answers, how loud, how long, and from which side. */
const CLIFFS = [[0.16, 0.8, 0.10, 0.2], [0.31, 1, 0.13, 0.85], [0.49, 0.62, 0.17, 0.1], [0.78, 0.5, 0.24, 0.75], [1.18, 0.28, 0.34, 0.4]];
const valleyIR = (c: BaseAudioContext) => impulse(c, 2.6, (t, s) => { let v = 0.34 * Math.min(1, t / 0.05) * Math.exp(-t * 2.5); for (const [at, vol, len, side] of CLIFFS) if (t > at) v += vol * (s ? side : 1 - side) * Math.min(1, (t - at) / 0.012) * Math.exp(-(t - at) / len); return v; }, t => 260 + 2100 * Math.exp(-t * 3.2), () => 0);
const wallsIR = (c: BaseAudioContext) => impulse(c, 0.42, (t, s) => t < 0.003 + s * 0.0017 ? 0 : Math.exp(-t * 19) * (1 + 1.3 * Math.max(0, Math.sin(t * 6.2832 * (s ? 97 : 113))) * Math.exp(-t * 40)), t => 700 + 3600 * Math.exp(-t * 22), t => 0.03 * Math.exp(-t * 15) * (Math.sin(t * 6.2832 * 92) + 0.9 * Math.sin(t * 6.2832 * 148) + 0.7 * Math.sin(t * 6.2832 * 231)));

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
