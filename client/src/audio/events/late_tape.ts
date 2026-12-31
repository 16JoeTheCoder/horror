// CS19 lane 3b. The bodycam plays the last five seconds it heard, through the small speaker on the chest, with something
// else mixed into the recording. Everything here is client memory: the ring is overwritten and wiped, never posted, stored or sent.
import { filter, noiseBuffer, shaper, Synth } from '../Synth';

/** Length of the tape that is played back, of the ring that records it, and of the pieces around it. */
export const CLIP_SEC = 5, RING_SEC = 6, RELAY_SEC = 0.065, SILENCE_SEC = 2, RETURN_SEC = 1;
/** How far the live world goes down while the tape plays, and how far it is turned away when the tape ends. */
export const DUCK_DB = 5, DUCK = Math.pow(10, -DUCK_DB / 20), LEFT = 1 / 3;
/** From the relay click to the live world being back to where it was. */
export const TOTAL_SEC = RELAY_SEC + CLIP_SEC + SILENCE_SEC + RETURN_SEC;

// A ring of six seconds of mono at the context's rate. The worklet keeps it and does the copy only when asked, so the main
// thread does nothing per audio block. The ScriptProcessor copy is the fallback where no worklet runs.
const TAP_NAME = 'late-tape-tap';
const WORKLET = `class LateTapeTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.n = Math.max(1, Math.round(sampleRate * ${RING_SEC}));
    this.ring = new Float32Array(this.n);
    this.head = 0;
    this.live = true;
    this.pool = [];
    this.port.onmessage = e => {
      const m = e.data;
      if (m === 'off') { this.live = false; return; }
      if (m === 'wipe') { this.ring.fill(0); this.head = 0; return; }
      if (m && m.sec) {
        const len = Math.max(1, Math.round(sampleRate * m.sec)), out = new Float32Array(len);
        const start = ((this.head - len) % this.n + this.n) % this.n;
        if (start + len <= this.n) out.set(this.ring.subarray(start, start + len));
        else { const a = this.n - start; out.set(this.ring.subarray(start), 0); out.set(this.ring.subarray(0, len - a), a); }
        this.port.postMessage(out, [out.buffer]);
      }
    };
  }
  process(inputs, outputs) {
    if (!this.live) return false;
    const c = inputs[0];
    if (c && c.length) {
      const a = c[0], b = c[1], n = a.length;
      for (let i = 0; i < n; i++) { this.ring[this.head] = b ? (a[i] + b[i]) * 0.5 : a[i]; if (++this.head === this.n) this.head = 0; }
    } else {
      for (let i = 0; i < 128; i++) { this.ring[this.head] = 0; if (++this.head === this.n) this.head = 0; }
    }
    return true;
  }
}
registerProcessor('${TAP_NAME}', LateTapeTap);`;

const loaded = new WeakMap<BaseAudioContext, Promise<boolean>>();
function loadTap(ctx: BaseAudioContext): Promise<boolean> {
  let p = loaded.get(ctx); if (p) return p;
  p = (async () => {
    const aw = (ctx as BaseAudioContext & { audioWorklet?: AudioWorklet }).audioWorklet;
    if (!aw || typeof AudioWorkletNode === 'undefined') return false;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try { await aw.addModule(url); return true; } catch { return false; } finally { URL.revokeObjectURL(url); }
  })();
  loaded.set(ctx, p); return p;
}

export type TapKind = 'none' | 'pending' | 'worklet' | 'fallback';

/** Records the sound-effects bus into a ring of RING_SEC mono and hands over the newest `sec` seconds when asked. */
export class TapeRecorder {
  private mode: TapKind = 'none';
  private node: AudioNode | null = null; private sink: GainNode | null = null;
  private ring: Float32Array | null = null; private head = 0;
  private startedAt = -1; private off = true;
  private pending: ((x: Float32Array) => void) | null = null; private queued = 0;
  constructor(private ctx: BaseAudioContext, private src: AudioNode) {}
  get kind(): TapKind { return this.mode; }
  /** Seconds of audio there is to play, at most RING_SEC. */
  get seconds(): number { return this.startedAt < 0 ? 0 : Math.min(RING_SEC, Math.max(0, this.ctx.currentTime - this.startedAt)); }
  private zeros(sec: number): Float32Array { return new Float32Array(Math.max(1, Math.round(this.ctx.sampleRate * sec))); }

  start(): void {
    if (!this.off) return;
    this.off = false; this.mode = 'pending'; this.startedAt = -1;
    try { const sink = this.ctx.createGain(); sink.gain.value = 0; sink.connect(this.ctx.destination); this.sink = sink; }
    catch { this.mode = 'none'; this.off = true; return; }
    void loadTap(this.ctx).then(ok => { if (this.off) return; if (ok && this.attachWorklet()) return; this.attachFallback(); }).catch(() => { if (!this.off) this.attachFallback(); });
  }
  private attachWorklet(): boolean {
    try {
      const n = new AudioWorkletNode(this.ctx, TAP_NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      n.port.onmessage = e => { const x = e.data; if (!(x instanceof Float32Array)) return; const cb = this.pending; this.pending = null; if (cb && !this.off) cb(x); };
      this.src.connect(n); n.connect(this.sink!);
      this.node = n; this.mode = 'worklet'; this.startedAt = this.ctx.currentTime;
      if (this.queued > 0) { const q = this.queued; this.queued = 0; n.port.postMessage({ sec: q }); }
      return true;
    } catch { this.node = null; return false; }
  }
  private attachFallback(): void {
    const c = this.ctx as BaseAudioContext & { createScriptProcessor?: (b: number, i: number, o: number) => ScriptProcessorNode };
    if (typeof c.createScriptProcessor !== 'function') { this.mode = 'none'; this.flushZeros(); return; }
    try {
      const n = c.createScriptProcessor(2048, 1, 1), ring = this.ring = new Float32Array(Math.max(1, Math.round(this.ctx.sampleRate * RING_SEC)));
      this.head = 0; n.onaudioprocess = e => { const x = e.inputBuffer.getChannelData(0), L = ring.length; for (let i = 0; i < x.length; i++) { ring[this.head] = x[i]; if (++this.head === L) this.head = 0; } };
      this.src.connect(n); n.connect(this.sink!);
      this.node = n; this.mode = 'fallback'; this.startedAt = this.ctx.currentTime;
      if (this.queued > 0) { const q = this.queued; this.queued = 0; const cb = this.pending; this.pending = null; if (cb && !this.off) cb(this.readRing(q)); }
    } catch { this.mode = 'none'; this.flushZeros(); }
  }
  private flushZeros(): void { const cb = this.pending, q = this.queued; this.pending = null; this.queued = 0; if (cb && !this.off && q > 0) cb(this.zeros(q)); }
  private readRing(sec: number): Float32Array {
    const n = Math.max(1, Math.round(this.ctx.sampleRate * sec)), out = new Float32Array(n), ring = this.ring;
    if (!ring || this.mode !== 'fallback') return out;
    const len = Math.min(n, ring.length), from = n - len, start = ((this.head - len) % ring.length + ring.length) % ring.length;
    if (start + len <= ring.length) out.set(ring.subarray(start, start + len), from);
    else { const a = ring.length - start; out.set(ring.subarray(start), from); out.set(ring.subarray(0, len - a), from + a); }
    return out;
  }
  /** Hands the newest `sec` seconds of the ring to `cb`, at once for the fallback or when the worklet answers. */
  cut(sec: number, cb: (x: Float32Array) => void): void {
    if (this.off) { cb(this.zeros(sec)); return; }
    if (this.mode === 'worklet') { this.pending = cb; this.queued = 0; (this.node as AudioWorkletNode).port.postMessage({ sec }); return; }
    if (this.mode === 'fallback') { this.pending = null; cb(this.readRing(sec)); return; }
    if (this.mode === 'none') { cb(this.zeros(sec)); return; }
    this.pending = cb; this.queued = sec;
  }
  /** Stops listening at once and wipes what it held. */
  stop(): void {
    this.off = true; this.pending = null; this.queued = 0;
    const n = this.node;
    if (n) {
      try { this.src.disconnect(n); } catch { /* not connected */ }
      if (this.mode === 'worklet') { const w = n as AudioWorkletNode; w.port.onmessage = null; try { w.port.postMessage('wipe'); w.port.postMessage('off'); } catch { /* gone */ } }
      if (this.mode === 'fallback') (n as ScriptProcessorNode).onaudioprocess = null;
      try { n.disconnect(); } catch { /* gone */ }
    }
    try { this.sink?.disconnect(); } catch { /* gone */ }
    if (this.ring) { this.ring.fill(0); this.ring = null; }
    this.node = null; this.sink = null; this.mode = 'none'; this.startedAt = -1; this.head = 0;
  }
}

export interface LateTapeSpec {
  /** Mono samples of the last seconds lived, at `rate`; only the newest CLIP_SEC are played. */
  samples: Float32Array;
  rate: number;
  /** Seconds from the start of the five second clip at which the player's own last step lies; the extra one comes 0.45 s later. */
  stepAt: number;
  seed: number;
  /** -1..1 for the breathing. Left out, it is seeded to one side. */
  pan?: number;
}

export interface LateTapeHandle {
  readonly tapeStart: number; readonly tapeEnd: number; readonly silenceEnd: number; readonly done: number;
  /** Nodes of this playback still connected. */
  readonly nodes: number;
  /** Stops the sound at once, disconnects every node of it and puts the live world back where it was. */
  stop(): void;
}

/** The live world goes down 5 dB for the tape, is turned away for SILENCE_SEC after it, then comes back over RETURN_SEC. */
export function scheduleDuck(live: AudioNode, at: number, tapeEnd: number, value = 1): void {
  const p = (live as GainNode).gain; if (!p) return;
  p.cancelScheduledValues(at);
  p.setValueAtTime(value, at);
  p.linearRampToValueAtTime(value * DUCK, at + 0.04);
  p.setValueAtTime(value * DUCK, tapeEnd);
  p.linearRampToValueAtTime(0, tapeEnd + 0.05);
  p.setValueAtTime(0, tapeEnd + SILENCE_SEC);
  p.linearRampToValueAtTime(value, tapeEnd + SILENCE_SEC + RETURN_SEC);
}

const mix = (x: number) => { let t = (x ^ 0x9e3779b9) >>> 0; t = Math.imul(t ^ (t >>> 16), 0x85ebca6b); t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35); return (t ^ (t >>> 16)) >>> 0; };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** A wet click in a throat, or against the roof of a mouth. */
function wet(s: Synth, dst: AudioNode, delay: number, v: number) {
  const f = 480 + Math.random() * 420;
  s.burst(dst, 'bandpass', f, f * 1.8, 0.028 + Math.random() * 0.024, 0.22 * v, 8, { delay });
  if (Math.random() < 0.5) s.ticks(dst, 2, 0.07, 600, 1500, 0.16 * v, 7, delay);
}

/** One slow breath in, close and a little wet. `delay` is from now, `sec` long. */
function breathIn(s: Synth, dst: AudioNode, delay: number, sec: number, v: number, small = false) {
  s.burst(dst, 'bandpass', small ? 760 : 620, small ? 1800 : 1350, sec, (small ? 0.62 : 0.55) * v, 1.25, { delay, attack: sec * 0.55 });
  s.burst(dst, 'bandpass', small ? 2800 : 2400, small ? 3900 : 3600, sec * 0.9, 0.12 * v, 2, { delay: delay + sec * 0.04, attack: sec * 0.45 });
  wet(s, dst, delay + sec * 0.35, v * 0.5); wet(s, dst, delay + sec * 0.72, v * 0.35);
}

/** One slow breath out, heavier and wetter than the in. */
function breathOut(s: Synth, dst: AudioNode, delay: number, sec: number, v: number) {
  s.burst(dst, 'bandpass', 950, 380, sec, 0.72 * v, 1.1, { delay, attack: sec * 0.22, hold: sec * 0.22 });
  s.burst(dst, 'bandpass', 2100, 1100, sec * 0.9, 0.18 * v, 1.8, { delay: delay + 0.02, attack: sec * 0.22, hold: sec * 0.15 });
  s.burst(dst, 'lowpass', 260, 140, sec * 0.85, 0.30 * v, 0.8, { delay, attack: sec * 0.2 });
  for (let i = 0; i < 3; i++) wet(s, dst, delay + sec * (0.18 + i * 0.24), v * (0.7 - i * 0.15));
}

/** One footstep of the same recipe as the player's own, with a hand's weight after it. */
function extraStep(s: Synth, dst: AudioNode, delay: number) {
  s.burst(dst, 'bandpass', 380 + Math.random() * 300, 160, 0.09, 1, 0.9, { delay });
  s.ticks(dst, 2, 0.07, 1500, 3400, 0.22, 2, delay + 0.015);
}

/**
 * Builds and starts the bodycam tape on `ctx`, into `dest` (in the head, not in the world). If `live` is given its gain is
 * ducked while the tape plays, held in real silence for SILENCE_SEC after it, then brought back over RETURN_SEC.
 */
export function playLateTape(ctx: BaseAudioContext, dest: AudioNode, live: AudioNode | null, spec: LateTapeSpec, at = ctx.currentTime): LateTapeHandle {
  const now = ctx.currentTime, t0 = Math.max(at, now), base = t0 - now;
  const tapeStart = t0 + RELAY_SEC, tapeEnd = tapeStart + CLIP_SEC, silenceEnd = tapeEnd + SILENCE_SEC, done = silenceEnd + RETURN_SEC;
  const nodes: AudioNode[] = [], sources: AudioScheduledSourceNode[] = [];
  const keep = <T extends AudioNode>(n: T): T => { nodes.push(n); return n; };
  const keepSrc = <T extends AudioScheduledSourceNode>(n: T): T => { nodes.push(n); sources.push(n); return n; };

  // The recorded five seconds, newest in the right place and faded at both ends.
  const rate = ctx.sampleRate, n = Math.round(CLIP_SEC * rate), buf = ctx.createBuffer(1, n, rate), d = buf.getChannelData(0);
  const sr = spec.rate > 0 ? spec.rate : rate, src = spec.samples, avail = Math.min(src.length, Math.round(CLIP_SEC * sr));
  if (avail > 0) {
    const outSamples = Math.min(n, Math.round(avail * rate / sr)), from = n - outSamples, first = src.length - avail;
    for (let i = 0; i < outSamples; i++) {
      const p = i * sr / rate, i0 = Math.floor(p), fr = p - i0, a = src[first + i0] ?? 0, b = src[first + i0 + 1] ?? a;
      d[from + i] = a + (b - a) * fr;
    }
  }
  const fadeIn = Math.round(rate * 0.008), fadeOut = Math.round(rate * 0.010);
  for (let i = 0; i < fadeIn && i < n; i++) d[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut && i < n; i++) d[n - 1 - i] *= i / fadeOut;

  const s = new Synth(ctx, dest);
  // Chain: everything mixed into the recording -> 350 to 3200 Hz -> a little saturation -> a third of the level.
  const sum = keep(ctx.createGain()); sum.gain.value = 1;
  // Saturation first, then the band: whatever the curve folds in above 3200 Hz or below 350 Hz is cut with it.
  const SAT = 0.12, k = 1 + SAT * 14, slope = (k / Math.tanh(k + SAT * 0.2)) * (1 - SAT * 0.25);
  const sat = keep(shaper(ctx, SAT)), dc = keep(filter(ctx, 'highpass', 35, 0.7)), speaker = keep(ctx.createGain());
  speaker.gain.value = LEFT / slope;
  let chain: AudioNode = sum.connect(sat).connect(dc);
  for (const [type, hz, q] of [['highpass', 350, 0.7], ['highpass', 350, 1.1], ['highpass', 350, 0.7], ['lowpass', 3200, 0.7], ['lowpass', 3200, 1.1], ['lowpass', 3200, 0.7]] as const) chain = chain.connect(keep(filter(ctx, type, hz, q)));
  chain.connect(speaker).connect(dest);

  const tape = keepSrc(ctx.createBufferSource()); tape.buffer = buf; tape.playbackRate.value = 1;
  const tapeG = keep(ctx.createGain()); tape.connect(tapeG).connect(sum);
  // Flutter: 30 Hz, well under 0.3 %.
  const flutter = keepSrc(ctx.createOscillator()); flutter.frequency.value = 30;
  const depth = keep(ctx.createGain()); depth.gain.value = 0.0022; flutter.connect(depth).connect(tape.playbackRate);
  flutter.start(t0); flutter.stop(tapeEnd + 0.05); tape.start(tapeStart); tape.stop(tapeEnd + 0.02);

  // The breathing in the recording: close, slow, wet, from second 2, off to one side and a little behind the ear, louder at the end,
  // and it stops with a small intake exactly when the tape runs out.
  const breath = keep(ctx.createGain()); breath.gain.value = 1;
  const dark = keep(filter(ctx, 'lowpass', 1500, 0.7)), pan = keep(ctx.createStereoPanner());
  pan.pan.value = clamp(spec.pan ?? ((mix(spec.seed ^ 0x51ed270b) & 1 ? 1 : -1) * 0.42), -1, 1);
  breath.connect(dark).connect(pan).connect(sum);
  const atTape = (sec: number) => base + RELAY_SEC + sec;
  breathIn(s, breath, atTape(2.00), 0.55, 0.50);
  breathOut(s, breath, atTape(2.58), 0.82, 0.60);
  breathIn(s, breath, atTape(3.44), 0.45, 0.85);
  breathOut(s, breath, atTape(3.93), 0.75, 1.15);
  breathIn(s, breath, atTape(4.80), 0.20, 0.85, true);

  // One step too many, 0.45 s after the player's own last one.
  const stepAt = clamp(spec.stepAt, 0.2, 4.5), step = keep(ctx.createGain()); step.gain.value = 0.13; step.connect(sum);
  extraStep(s, step, atTape(Math.min(CLIP_SEC - 0.12, stepAt + 0.45)));

  // Light hiss of the little speaker, only while the tape runs.
  const hiss = keepSrc(ctx.createBufferSource()); hiss.buffer = noiseBuffer(ctx); hiss.loop = true;
  const hb = keep(filter(ctx, 'bandpass', 2400, 1.1)), hlp = keep(filter(ctx, 'lowpass', 3200, 0.7)), hg = keep(ctx.createGain());
  hg.gain.setValueAtTime(0, t0); hg.gain.linearRampToValueAtTime(0.006, tapeStart + 0.03);
  hg.gain.setValueAtTime(0.006, tapeEnd - 0.02); hg.gain.linearRampToValueAtTime(0, tapeEnd + 0.03);
  hiss.connect(hb).connect(hlp).connect(hg).connect(dest); hiss.start(t0, 0.37); hiss.stop(tapeEnd + 0.06);

  // A relay, once to start it and a smaller one when the tape runs out.
  const click = keep(ctx.createGain()); click.gain.value = 0.16; click.connect(dest);
  s.burst(click, 'bandpass', 3200, 1300, 0.014, 0.9, 2.4, { delay: base });
  s.tone(click, 'triangle', 640, 260, 0.024, 0.35, { delay: base }); s.tone(click, 'sine', 185, 78, 0.05, 0.5, { delay: base });
  s.burst(click, 'bandpass', 2600, 1100, 0.012, 0.5, 2.4, { delay: atTape(CLIP_SEC - 0.004) });
  s.tone(click, 'sine', 150, 70, 0.04, 0.3, { delay: atTape(CLIP_SEC - 0.004) });

  const liveParam = live && 'gain' in live ? (live as GainNode).gain : null, prev = liveParam ? liveParam.value : 1;
  if (live && liveParam) scheduleDuck(live, t0, tapeEnd, prev);

  let stopped = false;
  return {
    tapeStart, tapeEnd, silenceEnd, done,
    get nodes() { return stopped ? 0 : nodes.length; },
    stop() {
      if (stopped) return; stopped = true;
      const t = ctx.currentTime;
      for (const src of sources) { try { src.stop(t); } catch { /* not started, or gone */ } }
      for (const nd of nodes) { try { nd.disconnect(); } catch { /* gone */ } }
      if (liveParam) { try { liveParam.cancelScheduledValues(t); liveParam.setValueAtTime(prev, t); liveParam.value = prev; } catch { /* gone */ } }
    },
  };
}

/** For the checks: the same tape, its duck curve and the length of each piece, on an OfflineAudioContext. */
export const bench = { playLateTape, scheduleDuck, CLIP_SEC, RING_SEC, RELAY_SEC, SILENCE_SEC, RETURN_SEC, TOTAL_SEC, DUCK_DB, DUCK, LEFT };
