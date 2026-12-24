// Every friend equally loud, whatever microphone they own. First what we ask of our own microphone, then, per friend and ahead of everything
// that places a voice in the world: a slow hand on the gain, a compressor, your own slider, and a wall that nothing gets over.
// The slow hand only moves while somebody speaks. A fan, a keyboard, an empty room never make it turn anything up.

/** dBFS, dB and seconds. */
export const LEVELS = { gate: -48, target: -18, lo: -12, hi: 18, window: 0.25, smooth: 0.4, step: 0.05 } as const;
/** What the compressor takes off the peaks of somebody talking, dB, given back behind it. Only from the first word on: a silent room stays exactly as silent as it came. */
const GIVEN_BACK = 3.3;
const CEILING_DB = -1.5, SQUASH = { threshold: -16, knee: 6, ratio: 6, attack: 0.004, release: 0.09 }, STOP = { threshold: -5, knee: 0, ratio: 20, attack: 0.001, release: 0.06 };
export const toDb = (x: number) => 20 * Math.log10(Math.max(1e-7, x)), fromDb = (d: number) => 10 ** (d / 20);

/** Where the gain should go, dB, for a voice of `rms` dBFS over the last quarter of a second. Below the gate it stays where it is (`now`).
 *  Its source is also what the worklet runs, so it must not mention anything but its arguments. */
export function aim(rms: number, now: number, gate: number, target: number, lo: number, hi: number): number { return rms < gate ? now : Math.min(hi, Math.max(lo, target - rms)); }

/** What the browser's compressor adds of its own accord: (1 / what it leaves of full scale) ^ 0.6. We take it out again, or the level would depend on it. Its knee is an exponential, solved here as Web Audio does it. */
export function makeup(threshold: number, knee: number, ratio: number): number {
  const t = fromDb(threshold), end = fromDb(threshold + knee); if (knee <= 0) return -0.6 * (threshold - threshold / ratio);
  const y = (k: number) => t + (1 - Math.exp(-k * (end - t))) / k, slope = (k: number) => end * Math.exp(-k * (end - t)) / y(k); let a = 0.1, b = 1e4;
  for (let i = 0; i < 60; i++) { const k = Math.sqrt(a * b); if (slope(k) > 1 / ratio) a = k; else b = k; } return -0.6 * (toDb(y(Math.sqrt(a * b))) - (threshold + knee) / ratio);
}

// `fresh` is the last hundredth of a second: when somebody stops, the long window is still half full of them, and the fan behind them must not be taken for a softer voice.
const WORKLET = `const aim = ${aim.toString()};
class Level extends AudioWorkletProcessor {
  constructor(o) { super(); const p = this.p = o.processorOptions; this.e = new Float32Array(Math.max(1, Math.round(p.window * sampleRate / 128))); this.i = 0; this.n = 0; this.fresh = 0; this.now = 0; this.g = 1; this.open = 0; this.k = 1 - Math.exp(-128 / sampleRate / p.smooth); this.say = 0; this.live = true; this.port.onmessage = () => { this.live = false; }; }
  process(inputs, outputs) {
    if (!this.live) return false; const x = inputs[0][0], y = outputs[0][0], p = this.p, L = y.length; let e = 0; if (x) for (let i = 0; i < L; i++) e += x[i] * x[i];
    this.fresh = Math.max(e / L, this.fresh * Math.exp(-L / sampleRate / 0.01)); this.e[this.i] = e / L; this.i = (this.i + 1) % this.e.length; if (this.n < this.e.length) this.n++; let s = 0; for (let i = 0; i < this.n; i++) s += this.e[i];
    const rms = 10 * Math.log10(Math.max(1e-14, s / this.n)), on = rms >= p.gate && 10 * Math.log10(this.fresh + 1e-14) >= p.gate, goal = aim(rms, this.now, p.gate, p.target, p.lo, p.hi), to = !on ? this.g : this.g + (Math.pow(10, goal / 20) - this.g) * this.k, d = (to - this.g) / L; let g = this.g;
    if (x) for (let i = 0; i < L; i++) { g += d; y[i] = x[i] * g; } this.g = to; this.now = 20 * Math.log10(to); const o = outputs[1][0], from = this.open; if (on) this.open += (1 - this.open) * this.k; for (let i = 0; i < L; i++) o[i] = from + (this.open - from) * i / L;
    if ((this.say += L) >= sampleRate * 0.1) { this.say = 0; this.port.postMessage([rms, this.now]); } return true;
  }
}
/** Two heads on one short tape that runs at another speed; whichever has to jump is silent while it does. */
class Badge extends AudioWorkletProcessor {
  constructor(o) { super(); const { semi, grain } = o.processorOptions; this.W = Math.round(grain * sampleRate); this.b = new Float32Array(this.W + 256); this.w = 0; this.p = 0; this.d = (1 - Math.pow(2, semi / 12)) / this.W; this.live = true; this.port.onmessage = () => { this.live = false; }; }
  at(back) { const n = this.b.length; let q = this.w - back; if (q < 0) q += n; const i = Math.floor(q), f = q - i; return this.b[i % n] * (1 - f) + this.b[(i + 1) % n] * f; }
  process(inputs, outputs) {
    if (!this.live) return false; const x = inputs[0][0], y = outputs[0][0];
    for (let i = 0; i < y.length; i++) { this.b[this.w] = x ? x[i] : 0; const p2 = (this.p + 0.5) % 1, s = Math.sin(Math.PI * this.p), a = s * s; y[i] = this.at(2 + this.p * this.W) * a + this.at(2 + p2 * this.W) * (1 - a); this.w = (this.w + 1) % this.b.length; this.p += this.d; if (this.p < 0) this.p += 1; else if (this.p >= 1) this.p -= 1; } return true;
  }
}
registerProcessor('voice-level', Level); registerProcessor('voice-badge', Badge);`;
const asked = new WeakMap<BaseAudioContext, Promise<boolean>>(), there = new WeakSet<BaseAudioContext>();
/** Loads both processors, once per context. The game's pages carry no policy that forbids a script from a Blob; false = this browser cannot, and the slower way below is used. */
export function loadVoice(c: BaseAudioContext): Promise<boolean> {
  let p = asked.get(c); if (p) return p; p = (async () => {
    if (!c.audioWorklet || typeof AudioWorkletNode === 'undefined') return false; const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try { await c.audioWorklet.addModule(url); there.add(c); return true; } catch { return false; } finally { URL.revokeObjectURL(url); }
  })(); asked.set(c, p); return p;
}

/** in: how loud they come, dBFS over 250 ms. trim: what is added to it, dB. */
export interface Meter { in: number; trim: number }
/** into -> levelled -> compressor -> `trim` (your slider) -> limiter -> out. */
export interface Strip { into: AudioNode; trim: GainNode; out: AudioNode; meter: Meter; close(): void }
export function normalizer(c: BaseAudioContext): Strip {
  const into = c.createGain(), even = c.createDynamicsCompressor(), back = c.createGain(), trim = c.createGain(), stop = c.createDynamicsCompressor(), top = c.createWaveShaper(), meter: Meter = { in: -100, trim: 0 }; into.channelCount = 1; into.channelCountMode = 'explicit';
  const set = (n: DynamicsCompressorNode, v: typeof SQUASH) => { n.threshold.value = v.threshold; n.knee.value = v.knee; n.ratio.value = v.ratio; n.attack.value = v.attack; n.release.value = v.release; }; set(even, SQUASH); set(stop, STOP); const plain = fromDb(-makeup(SQUASH.threshold, SQUASH.knee, SQUASH.ratio)), more = c.createGain(); back.gain.value = plain; more.gain.value = plain * (fromDb(GIVEN_BACK) - 1);
  // The limiter's own gift goes out inside the last curve, whose ends are flat: nothing is ever louder than the ceiling.
  const max = fromDb(CEILING_DB), knee = 0.72, less = fromDb(-makeup(STOP.threshold, STOP.knee, STOP.ratio)), cv = new Float32Array(4097); for (let i = 0; i < cv.length; i++) { const x = (i / 2048 - 1) * less * 1.6, a = Math.abs(x); cv[i] = Math.sign(x) * (a < knee ? a : knee + (max - knee) * Math.tanh((a - knee) / (max - knee))); } top.curve = cv;
  const fit = c.createGain(); fit.gain.value = 1 / 1.6; even.connect(back).connect(trim).connect(stop).connect(fit).connect(top); let end = () => {}, closed = false;
  const fast = () => { const n = new AudioWorkletNode(c, 'voice-level', { numberOfInputs: 1, numberOfOutputs: 2, outputChannelCount: [1, 1], channelCount: 1, channelCountMode: 'explicit', processorOptions: LEVELS }); n.port.onmessage = e => { const [a, b] = e.data as [number, number]; meter.in = a; meter.trim = b; }; into.connect(n).connect(even); n.connect(more, 1).connect(back.gain); end = () => { n.port.onmessage = null; n.port.postMessage(0); into.disconnect(); n.disconnect(); }; };
  if (there.has(c)) fast(); else {
    const g = c.createGain(); into.connect(g).connect(even); end = () => { into.disconnect(); g.disconnect(); };
    void loadVoice(c).then(ok => {
      if (closed) return; if (ok) { end(); fast(); return; }
      const ear = c.createAnalyser(), n = Math.round(LEVELS.window * c.sampleRate); ear.fftSize = 2 ** Math.ceil(Math.log2(n)); const x = new Float32Array(ear.fftSize); into.connect(ear);
      const timer = setInterval(() => { ear.getFloatTimeDomainData(x); let e = 0, late = 0; const last = x.length - Math.round(LEVELS.step * c.sampleRate); for (let i = x.length - n; i < x.length; i++) { e += x[i] * x[i]; if (i >= last) late += x[i] * x[i]; } meter.in = 10 * Math.log10(Math.max(1e-14, e / n)); meter.trim = toDb(g.gain.value); const t = c.currentTime; if (meter.in < LEVELS.gate || 10 * Math.log10(Math.max(1e-14, late / (x.length - last))) < LEVELS.gate) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); } else { back.gain.setTargetAtTime(plain * fromDb(GIVEN_BACK), t, LEVELS.smooth); g.gain.setTargetAtTime(fromDb(aim(meter.in, meter.trim, LEVELS.gate, LEVELS.target, LEVELS.lo, LEVELS.hi)), t, LEVELS.smooth); } }, LEVELS.step * 1000);
      end = () => { clearInterval(timer); into.disconnect(); g.disconnect(); ear.disconnect(); };
    });
  }
  return { into, trim, out: top, meter, close() { if (closed) return; closed = true; end(); for (const n of [even, more, back, trim, stop, fit, top]) n.disconnect(); } };
}

export type Badge = 'none' | 'helium' | 'tape_slow';
const PITCH = { helium: { semi: 7, grain: 0.055 }, tape_slow: { semi: -4, grain: 0.085 } } as const;
/** Goes between a finished voice and everything it is heard through. null = this browser has no worklets: they keep their own voice. */
export function badge(c: BaseAudioContext, kind: Exclude<Badge, 'none'>): AudioWorkletNode | null { return there.has(c) ? new AudioWorkletNode(c, 'voice-badge', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit', processorOptions: PITCH[kind] }) : null; }

/** Your own microphone, asked for with everything the browser can do to it, and with less if the device will not have that. Refusal and a missing chosen device are the caller's to handle. */
export async function capture(deviceId: string): Promise<MediaStream> {
  const how = { autoGainControl: true, noiseSuppression: true, echoCancellation: true }, which = deviceId ? { deviceId: { exact: deviceId } } : {}, get = (audio: MediaTrackConstraints | boolean) => navigator.mediaDevices.getUserMedia({ audio });
  let last: unknown; for (const wish of [{ ...how, ...which, channelCount: 1 }, { ...how, ...which }, deviceId ? which : true]) { try { return await get(wish); } catch (e) { last = e; if (!['OverconstrainedError', 'NotReadableError', 'TypeError'].includes((e as Error).name)) break; } } throw last;
}

/** Noise with the band and the syllables of somebody talking, of exactly `rms` dBFS. steady = a fan. Always the same. */
export function babble(rate: number, sec: number, rms: number, steady = false): Float32Array<ArrayBuffer> {
  const x = new Float32Array(Math.round(rate * sec)); let k = 7, lo = 0, hi = 0, e = 0; const a = 1 - Math.exp(-6.2832 * 2600 / rate), b = 1 - Math.exp(-6.2832 * 260 / rate);
  for (let i = 0; i < x.length; i++) { k = k * 16807 % 2147483647; lo += (k / 1073741823.5 - 1 - lo) * a; hi += (lo - hi) * b; const t = i / rate, s = steady ? 1 : 0.3 + 0.7 * Math.sin(Math.PI * t * 4.3) ** 2; x[i] = (lo - hi) * s; e += x[i] * x[i]; }
  const g = fromDb(rms) / Math.sqrt(e / x.length); for (let i = 0; i < x.length; i++) x[i] *= g; return x;
}
/** The real chain on an OfflineAudioContext. quiet, loud: what comes out of -36 and of -6 dBFS once it has settled, dBFS (wanted: -18). floorGain: what a silent room of -55 dBFS gets, dB (wanted: nothing). */
export async function auditNormalizer(): Promise<{ quiet: number; loud: number; floorGain: number }> {
  const RATE = 48000, SEC = 6, run = async (x: Float32Array<ArrayBuffer>) => {
    const c = new OfflineAudioContext(1, RATE * SEC, RATE); if (!await loadVoice(c)) throw new Error('no AudioWorklet here: the chain cannot be rendered offline'); const n = normalizer(c), s = c.createBufferSource(), b = c.createBuffer(1, x.length, RATE); b.copyToChannel(x, 0); s.buffer = b; s.connect(n.into); n.out.connect(c.destination); s.start();
    const y = (await c.startRendering()).getChannelData(0); let e = 0; const from = RATE * 3; for (let i = from; i < y.length; i++) e += y[i] * y[i]; return 10 * Math.log10(Math.max(1e-14, e / (y.length - from)));
  }; return { quiet: await run(babble(RATE, SEC, -36)), loud: await run(babble(RATE, SEC, -6)), floorGain: await run(babble(RATE, SEC, -55, true)) + 55 };
}
