// What the woods have heard: the last 40 s of speech per player, cut into phrases on silence, and beside it, of every living teammate
// and only during a match, 10 s of utterances just long enough for something behind a door to use.
// Samples live in these ring buffers and nowhere else. They are never sent, stored or logged, and they are overwritten with zeros when
// somebody leaves, when the match is over and when the page goes away.

const KEEP_SEC = 40, FRAME_SEC = 0.01;
/** Speech must be this far above the room's own noise, and never below ON. A phrase ends after PAUSE of quiet. */
const ON = 0.010, ABOVE = 3.2, PAUSE = 0.55, LEAD = 0.07, TRAIL = 0.13, MAX_SEC = 3.6, MIN_SEC = 0.3, MIN_VOICED = 0.07;
/** How a ring cuts what it hears, in seconds. keep + max + 0.1 is all it ever holds; least = no piece is shorter. */
export interface Cut { keep: number; max: number; least: number; min: number; pause: number; voiced: number }
const PHRASES: Cut = { keep: KEEP_SEC, max: MAX_SEC, least: 0, min: MIN_SEC, pause: PAUSE, voiced: MIN_VOICED };
/** Ten seconds in all, in pieces of 1.5 to 2.5. */
export const LIVING: Cut = { keep: 7.4, max: 2.5, least: 1.5, min: 1.5, pause: 0.06, voiced: 0.35 };
/** Newest phrases a pick chooses from, and how old one must be before every client can be expected to have it. */
const CHOICE = 8, SETTLED_SEC = 1.5;

// Halves the sample rate (speech needs no more) with a short half-band filter, and posts 2048-sample blocks.
const WORKLET = `class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.h = new Float32Array(6); this.o = new Float32Array(2048); this.n = 0; this.odd = false; this.live = true; this.spare = []; this.port.onmessage = e => { if (e.data) this.spare.push(e.data); else this.live = false; }; }
  process(inputs) {
    const c = inputs[0]; if (!this.live) return false; if (!c.length) return true; const h = this.h, a = c[0], b = c[1];
    for (let i = 0; i < a.length; i++) {
      const x = b ? (a[i] + b[i]) / 2 : a[i];
      if (this.odd) { this.o[this.n++] = (16 * h[2] + 9 * (h[1] + h[3]) - (x + h[5])) / 32; if (this.n === 2048) { this.port.postMessage(this.o, [this.o.buffer]); this.o = this.spare.pop() || new Float32Array(2048); this.n = 0; } }
      this.odd = !this.odd; h[5] = h[4]; h[4] = h[3]; h[3] = h[2]; h[2] = h[1]; h[1] = h[0]; h[0] = x;
    }
    return true;
  }
}
registerProcessor('voice-tap', Tap);`;

interface Phrase { /** Position in the endless stream of kept samples. */ from: number; n: number; at: number; /** How loud it was said, rms. */ loud: number }
/** One player's ring buffer and the cutter that fills it. Exported for tests: push() takes plain mono samples. */
export class Ring {
  readonly phrases: Phrase[] = [];
  private buf: Float32Array; private head = 0;
  private lead: Float32Array; private leadAt = 0; private leadN = 0;
  private frame: Float32Array; private fill = 0; private floor = 0.004;
  private from = -1; private voiced = 0; private quiet = 0; private power = 0; private lastLoud = 0; private clock = 0;
  constructor(readonly rate: number, private how: Cut = PHRASES) { this.buf = new Float32Array(Math.floor(rate * (how.keep + how.max + 0.1))); this.lead = new Float32Array(Math.ceil(rate * LEAD)); this.frame = new Float32Array(Math.round(rate * FRAME_SEC)); }
  /** Seconds of audio seen so far, silence included. */
  get time() { return this.clock / this.rate; }
  /** Everything it has room for, seconds. */
  get room() { return this.buf.length / this.rate; }
  /** Forgets, and leaves nothing behind in memory. */
  wipe() { this.buf.fill(0); this.lead.fill(0); this.frame.fill(0); this.phrases.length = 0; this.head = this.leadAt = this.leadN = this.fill = 0; this.from = -1; }
  get seconds() { let n = 0; for (const p of this.phrases) n += p.n; return n / this.rate; }

  push(x: Float32Array) { for (let i = 0; i < x.length; i++) { this.frame[this.fill++] = x[i]; if (this.fill === this.frame.length) { this.fill = 0; this.cut(this.frame); } } }
  private write(x: Float32Array, a = 0, b = x.length) { const L = this.buf.length; for (let i = a; i < b; i++) this.buf[this.head++ % L] = x[i]; }
  private cut(f: Float32Array) {
    let e = 0; for (let i = 0; i < f.length; i++) e += f[i] * f[i]; const rms = Math.sqrt(e / f.length), loud = rms > Math.max(ON, this.floor * ABOVE); this.clock += f.length;
    // The floor follows quiet quickly and loudness hardly at all, so a fan is learned and a speech is not.
    this.floor += (Math.min(rms, 0.05) - this.floor) * (rms < this.floor ? 0.08 : loud ? 0.0004 : 0.01);
    if (this.from < 0) {
      if (!loud) { for (let i = 0; i < f.length; i++) { this.lead[this.leadAt] = f[i]; this.leadAt = (this.leadAt + 1) % this.lead.length; } this.leadN = Math.min(this.lead.length, this.leadN + f.length); return; }
      this.from = this.head; this.voiced = this.quiet = this.power = 0; // a little of what came before, so no first consonant is lost
      const L = this.lead.length, a = (this.leadAt - this.leadN + L) % L; if (a + this.leadN <= L) this.write(this.lead, a, a + this.leadN); else { this.write(this.lead, a, L); this.write(this.lead, 0, a + this.leadN - L); } this.leadN = 0;
    }
    this.write(f); this.power += e; if (loud) { this.voiced += f.length; this.quiet = 0; this.lastLoud = this.head; } else this.quiet += f.length;
    const n = this.head - this.from, h = this.how; if ((this.quiet >= h.pause * this.rate && n >= h.least * this.rate) || n >= h.max * this.rate) this.end();
  }
  private end() {
    const h = this.how, stop = Math.min(this.head, this.from + Math.floor(h.max * this.rate), Math.max(this.lastLoud + Math.round(TRAIL * this.rate), this.from + Math.ceil(h.least * this.rate))), n = stop - this.from;
    if (this.voiced >= h.voiced * this.rate && n >= h.min * this.rate) { this.phrases.push({ from: this.from, n, at: this.time, loud: Math.sqrt(this.power / Math.max(1, this.voiced)) }); this.head = stop; } else this.head = this.from;
    this.from = -1; while (this.phrases.length && this.phrases[0].from < this.head - this.rate * h.keep) this.phrases.shift();
  }
  read(p: Phrase, out: Float32Array) { const L = this.buf.length; for (let i = 0; i < out.length; i++) out[i] = this.buf[(p.from + i) % L]; }
}

interface Tap { ring: Ring; /** Made when they first count as living. */ living: Ring | null; alive: boolean; src: AudioNode | null; node: AudioNode | null }
const mix = (seed: number) => { let t = (seed ^ 0x9e3779b9) >>> 0; t = Math.imul(t ^ (t >>> 16), 0x85ebca6b); t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35); return (t ^ (t >>> 16)) >>> 0; };

export class VoiceBank {
  private taps = new Map<number, Tap>(); private ready: Promise<boolean> | null = null; private sink: GainNode;
  constructor(private ctx: BaseAudioContext) { this.sink = ctx.createGain(); this.sink.gain.value = 0; this.sink.connect(ctx.destination); }

  /** Listens to `node` as player `id` until detach. Attaching again (a reconnect) keeps what was already heard. */
  attach(id: number, node: AudioNode): void {
    let t = this.taps.get(id); if (t?.src === node) return;
    this.detach(id); if (!t) { t = { ring: new Ring(this.ctx.sampleRate / 2), living: null, alive: false, src: null, node: null }; this.taps.set(id, t); }
    t.src = node; const tap = t;
    void this.load().then(worklet => { if (tap.src === node && this.taps.get(id) === tap && !tap.node) this.listen(tap, node, worklet); }).catch(() => undefined);
  }
  /** Every frame of a match: a teammate who lives is remembered in the short ring as well. */
  alive(id: number, on: boolean): void { const t = this.taps.get(id); if (!t || t.alive === on) return; t.alive = on; if (on) t.living ??= new Ring(this.ctx.sampleRate / 2, LIVING); }
  /** Somebody is gone, and everything they said with them. */
  forget(id: number): void { const t = this.taps.get(id); if (!t) return; this.detach(id); t.ring.wipe(); t.living?.wipe(); this.taps.delete(id); }
  /** The match is over, or the page: nothing said so far exists any more. Those who are still here are listened to as before. */
  wipe(): void { for (const t of this.taps.values()) { t.ring.wipe(); t.living?.wipe(); t.alive = false; } }
  /** Stops listening, for a reconnect. The phrases stay until `forget`, `wipe` or `clear`. */
  detach(id: number): void {
    const t = this.taps.get(id); if (!t) return;
    if (t.node) this.release(t.src, t.node);
    t.src = t.node = null;
  }
  /** Plain mono samples of `src` at half the rate of the context, block by block, until the returned function is called. Keeps nothing. */
  tap(src: AudioNode, take: (x: Float32Array) => void): () => void {
    let node: AudioNode | null = null, over = false; void this.load().then(worklet => { if (!over) node = this.pull(src, worklet, take); }).catch(() => undefined);
    return () => { if (over) return; over = true; if (node) this.release(src, node); };
  }
  private release(src: AudioNode | null, n: AudioNode) { try { src?.disconnect(n); } catch { /* already gone */ } n.disconnect(); (n as AudioWorkletNode).port?.postMessage(0); if ('onaudioprocess' in n) (n as ScriptProcessorNode).onaudioprocess = null; }
  clear(): void { for (const id of [...this.taps.keys()]) this.forget(id); }
  seconds(id: number): number { return this.taps.get(id)?.ring.seconds ?? 0; }
  /** What the short ring holds of them: seconds of it, pieces, and all it has room for. */
  held(id: number) { const l = this.taps.get(id)?.living; return { seconds: l?.seconds ?? 0, pieces: l?.phrases.length ?? 0, room: l?.room ?? 0 }; }

  /** An utterance of 1.5 to 2.5 s out of the short ring, chosen like `pick`. null = none yet, or they are gone. */
  echo(id: number, seed: number): AudioBuffer | null { return this.take(this.taps.get(id)?.living, seed); }

  /** One of the louder utterances of a living teammate, anybody but `me`. For this ear alone, so it need not be the same one everywhere. null = nobody has said enough. */
  living(seed: number, me: number): AudioBuffer | null {
    const who = [...this.taps].filter(([id, t]) => id !== me && t.alive && t.living?.phrases.length); if (!who.length) return null;
    const ring = who[mix(seed + 3) % who.length][1].living!, best = [...ring.phrases].sort((a, b) => b.loud - a.loud); return this.copy(ring, best[mix(seed) % Math.ceil(best.length / 2)]);
  }

  /**
   * A phrase that player said, chosen by seed. Counted back from the newest settled one, so clients whose buffers
   * start at different moments still agree. null = nothing heard yet. The copy is the caller's to play.
   */
  pick(id: number, seed: number): AudioBuffer | null {
    return this.take(this.taps.get(id)?.ring, seed);
  }
  /** The oldest thing they said that is still here and at least `sec` old. The copy is the caller's: to play, to zero, and to nobody else. */
  past(id: number, sec: number): AudioBuffer | null { const ring = this.taps.get(id)?.ring, p = ring?.phrases[0]; return ring && p && p.n > ring.rate * 0.6 && ring.time - p.at >= sec ? this.copy(ring, p) : null; }
  private take(ring: Ring | null | undefined, seed: number): AudioBuffer | null {
    const all = ring?.phrases; if (!ring || !all?.length) return null;
    let old = all.length; while (old > 1 && ring.time - all[old - 1].at < SETTLED_SEC) old--;
    return this.copy(ring, all[old - 1 - mix(seed) % Math.min(CHOICE, old)]);
  }
  private copy(ring: Ring, p: Phrase): AudioBuffer {
    const b = this.ctx.createBuffer(1, p.n, ring.rate), d = b.getChannelData(0); ring.read(p, d);
    let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    const k = peak > 0 ? Math.min(8, 0.7 / peak) : 1, fade = Math.min(d.length >> 1, Math.round(ring.rate * 0.008)); // a mumble carries as far as a shout
    for (let i = 0; i < d.length; i++) d[i] *= k * Math.min(1, i / fade, (d.length - 1 - i) / fade); return b;
  }

  /** A phrase of anybody's, for a whisper that has no speaker of its own. null = nobody has said anything yet. */
  any(seed: number): AudioBuffer | null {
    const said: number[] = []; for (const [id, t] of this.taps) if (t.ring.phrases.length) said.push(id);
    return said.length ? this.pick(said[mix(seed + 7) % said.length], seed) : null;
  }

  private load(): Promise<boolean> {
    return this.ready ??= (async () => {
      if (!this.ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return false;
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      try { await this.ctx.audioWorklet.addModule(url); return true; } catch { return false; } finally { URL.revokeObjectURL(url); }
    })();
  }
  private fill(t: Tap, x: Float32Array) { t.ring.push(x); if (t.alive) t.living!.push(x); }
  private listen(t: Tap, src: AudioNode, worklet: boolean) { t.node = this.pull(src, worklet, x => this.fill(t, x)); }
  private pull(src: AudioNode, worklet: boolean, take: (x: Float32Array) => void): AudioNode | null {
    let node: AudioNode; if (worklet) { const n = new AudioWorkletNode(this.ctx, 'voice-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] }); n.port.onmessage = e => { const x = e.data as Float32Array<ArrayBuffer>; take(x); n.port.postMessage(x, [x.buffer]); }; node = n; } // the block goes back to be filled again
    else if (this.ctx.createScriptProcessor) {
      const n = this.ctx.createScriptProcessor(4096, 1, 1), half = new Float32Array(2048);
      n.onaudioprocess = e => { const x = e.inputBuffer.getChannelData(0); for (let i = 0; i < 2048; i++) half[i] = (x[2 * i] + x[2 * i + 1]) / 2; take(half); }; node = n;
    } else return null;
    src.connect(node); node.connect(this.sink); return node; // a node nobody pulls is never run
  }
}
