// The storm, heard: rain and wind that follow the server's weather, thunder, and the hum of a pipe about to be struck.
// Every node is made once and runs all match; weather and thunder only move parameters.
import type { EnvSnap } from '../../../shared/protocol';
import { THUNDER_MASK_SEC } from '../../../shared/protocol';
import type { Sfx } from './Sfx';
import { Dial, bed, filter, shaper } from './Synth';

/** Wind speed of a full storm, m/s (server storm.rs). */
const GALE = 12.5;
/** From this many seconds of delay on, about 70 m, thunder has no crack left. */
const FAR = 0.6;
const clamp = (v: number) => Math.min(1, Math.max(0, v)), rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Two are enough: flashes are at least seven seconds apart, a roll is over in six. */
interface Roll { low: BiquadFilterNode; roll: GainNode; crack: GainNode; thump: OscillatorNode; chest: GainNode; pan: StereoPannerNode; end: number }

export class StormSfx {
  private hiss: Dial; private bright: Dial; private roar: Dial; private patter: Dial; private wind: Dial; private windTone: Dial; private howl: Dial; private side: Dial;
  private rolls: Roll[]; private hums: { out: GainNode; spark: GainNode; a: OscillatorNode; b: OscillatorNode; tone: BiquadFilterNode }; private humTill = 0;

  constructor(private sfx: Sfx) {
    const c = sfx.ctx, out = sfx.listener.getInput(), woods = sfx.beds, silent = (to: AudioNode) => { const g = c.createGain(); g.gain.value = 0; g.connect(to); return g; };
    // Rain: hiss on the canopy above speech, a low roar below it when it is heavy, single drops nearby.
    const hiss = silent(woods), top = filter(c, 'lowpass', 3000), roar = silent(woods), patter = silent(woods), drops = c.createBufferSource();
    bed(c, 1).connect(filter(c, 'highpass', 3400, 0.5)).connect(filter(c, 'peaking', 2000, 0.5, -9)).connect(top).connect(hiss);
    bed(c, 0.71).connect(filter(c, 'bandpass', 140, 1.1)).connect(filter(c, 'lowpass', 260)).connect(roar);
    drops.buffer = dripBuffer(c); drops.loop = true; drops.connect(patter); drops.start();
    this.hiss = new Dial(c, hiss.gain, 0.8, 0.002); this.bright = new Dial(c, top.frequency, 0.8, 60); this.roar = new Dial(c, roar.gain, 0.8, 0.004); this.patter = new Dial(c, patter.gain, 0.8, 0.004);
    // Wind: gusts from two slow oscillators that never meet, a howl in the crowns when it blows hard.
    const pan = c.createStereoPanner(), wind = silent(pan), low = filter(c, 'lowpass', 160, 0.5), gust = c.createGain(), howl = silent(pan), reed = filter(c, 'bandpass', 470, 9);
    pan.connect(woods); gust.gain.value = 0.66; bed(c, 0.43).connect(filter(c, 'lowpass', 170, 0)).connect(low).connect(gust).connect(wind); bed(c, 0.87).connect(reed).connect(howl);
    const slow = (hz: number, depth: number, to: AudioParam) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(to); o.start(); };
    slow(0.073, 0.2, gust.gain); slow(0.119, 0.14, gust.gain); slow(0.051, 120, reed.frequency);
    this.wind = new Dial(c, wind.gain, 0.9, 0.01); this.windTone = new Dial(c, low.frequency, 0.9, 6); this.howl = new Dial(c, howl.gain, 0.9, 0.004); this.side = new Dial(c, pan.pan, 0.2, 0.04);
    // Thunder. The low end is driven into a soft clipper, so small speakers get overtones of what they cannot play
    // (the clipper leans to one side, hence the high-pass behind it).
    this.rolls = [0, 1].map(i => {
      const p = c.createStereoPanner(), roll = silent(p), crack = silent(p), chest = silent(p), lp = filter(c, 'lowpass', 120, 0.6), push = c.createGain(), thump = c.createOscillator();
      p.connect(out); push.gain.value = 7; bed(c, 0.52 + i * 0.07).connect(lp).connect(push).connect(shaper(c, 0.12)).connect(filter(c, 'highpass', 30)).connect(filter(c, 'lowpass', 300, 0.5)).connect(roll);
      bed(c, 1.1 + i * 0.1).connect(filter(c, 'highpass', 950, 0.5)).connect(crack); thump.frequency.value = 40; thump.connect(chest); thump.start();
      return { low: lp, roll, crack, thump, chest, pan: p, end: 0 };
    });
    // The hum: mains voltage that climbs, with sparks on top.
    const all = silent(out), spark = silent(all), a = c.createOscillator(), b = c.createOscillator(), body = c.createGain(), tone = filter(c, 'lowpass', 700, 2);
    a.type = b.type = 'sawtooth'; a.frequency.value = b.frequency.value = 100; body.gain.value = 0.3; a.connect(body); b.connect(body); body.connect(tone).connect(shaper(c, 0.2)).connect(filter(c, 'highpass', 70)).connect(all);
    bed(c, 1.3).connect(filter(c, 'bandpass', 4200, 0.8)).connect(spark); a.start(); b.start(); this.hums = { out: all, spark, a, b, tone };
  }

  /** Every frame while a match runs. */
  update(env: EnvSnap, _dt: number): void {
    const rain = clamp(env.rain), [x, z] = env.wind, speed = Math.hypot(x, z), w = clamp(speed / GALE), e = this.sfx.listener.matrixWorld.elements;
    this.sfx.fire = !env.blackout; this.sfx.weather(rain, clamp(env.daylight));
    this.hiss.to(0.13 * Math.pow(rain, 1.3)); this.bright.to(4200 + 6800 * rain); this.roar.to(0.75 * rain * rain); this.patter.to(0.1 * Math.sqrt(rain));
    this.wind.to(rain + w < 0.01 ? 0 : 1.35 * Math.pow(w, 1.3)); this.windTone.to(120 + 210 * w); const h = clamp((w - 0.45) / 0.55); this.howl.to(0.3 * h * h);
    if (speed > 0.1) this.side.to(-(x * e[0] + z * e[2]) / speed * 0.45); // heard from where it blows, not where it goes
  }

  /** delay = seconds until it arrives. It stays loud exactly as long as it deafens the monsters, then lets go. */
  thunder(power: number, delay: number): void {
    if (!this.sfx.running) return;
    const c = this.sfx.ctx, now = c.currentTime, t = now + Math.max(0, delay), near = clamp(1 - delay / FAR), vol = (0.5 + 0.5 * clamp(power)) * (0.78 + 0.22 * near), v = this.rolls[0].end <= this.rolls[1].end ? this.rolls[0] : this.rolls[1];
    v.end = t + THUNDER_MASK_SEC + 3; for (const p of [v.roll.gain, v.crack.gain, v.chest.gain, v.low.frequency, v.thump.frequency]) p.cancelScheduledValues(now);
    v.pan.pan.setTargetAtTime(near > 0.9 ? 0 : rnd(-0.45, 0.45), t, 0.01); this.sfx.lead(t, THUNDER_MASK_SEC);
    if (near > 0) {
      const g = v.crack.gain, n = 4 + Math.round(3 * near); let at = t; // the air tears in several places at once
      for (let i = 0; i < n; i++) { g.setValueAtTime(near * vol * rnd(0.5, 1.1), at); g.setTargetAtTime(near * vol * 0.12, at + 0.004, rnd(0.006, 0.02)); at += rnd(0.014, 0.045); }
      g.setTargetAtTime(0, at, 0.09 + 0.08 * near);
      v.thump.frequency.setValueAtTime(96, t); v.thump.frequency.setTargetAtTime(34, t, 0.09); v.chest.gain.setTargetAtTime(0.6 * near * vol, t, 0.004); v.chest.gain.setTargetAtTime(0, t + 0.06, 0.2);
    }
    v.low.frequency.setTargetAtTime(105 + 330 * near, t, 0.01); v.low.frequency.setTargetAtTime(95, t + 0.25, 0.9);
    // Far thunder swells, near thunder is simply there. Then it tumbles: uneven lumps, never a steady noise.
    let at = t, tau = 0.02 + 0.28 * (1 - near), up = true;
    while (at < t + THUNDER_MASK_SEC) { v.roll.gain.setTargetAtTime(vol * (up ? rnd(0.46, 0.62) : rnd(0.24, 0.34)), at, tau); at += up ? rnd(0.3, 0.6) : rnd(0.14, 0.34); tau = rnd(0.07, 0.16); up = !up; }
    v.roll.gain.setTargetAtTime(0, t + THUNDER_MASK_SEC, 0.7);
  }

  /** The Lightning Rod warning. Climbs for `seconds`, then falls silent by itself; hum(0) cuts it off and is free to repeat. */
  hum(seconds: number): void {
    const c = this.sfx.ctx, t = c.currentTime, { out, spark, a, b, tone } = this.hums;
    if (!(seconds > 0)) { if (t >= this.humTill) return; this.humTill = 0; for (const p of [out.gain, spark.gain]) { p.cancelScheduledValues(t); p.setTargetAtTime(0, t, 0.006); } return; }
    if (!this.sfx.running) return;
    const end = t + seconds; this.humTill = end + 0.2; this.sfx.lead(t, seconds);
    for (const p of [out.gain, spark.gain, a.frequency, b.frequency, tone.frequency]) p.cancelScheduledValues(t);
    // Loud from the first tenth: the player has one second, and half of it is reading.
    out.gain.setTargetAtTime(0.17, t, 0.02); out.gain.setTargetAtTime(0.38, t + 0.12, seconds * 0.45); out.gain.setTargetAtTime(0, end + 0.1, 0.02);
    for (const [o, k] of [[a, 1], [b, 2.013]] as const) { o.frequency.setValueAtTime(98 * k, t); o.frequency.exponentialRampToValueAtTime(330 * k, end); }
    tone.frequency.setValueAtTime(520, t); tone.frequency.exponentialRampToValueAtTime(3000, end);
    for (let x = 0.06; x < seconds; x += rnd(0.03, 0.11) * (1.35 - x / seconds)) { spark.gain.setValueAtTime(rnd(0.3, 0.9) * (0.4 + 0.6 * x / seconds), t + x); spark.gain.setTargetAtTime(0, t + x + 0.003, rnd(0.004, 0.014)); }
  }

  /** Leaving the match: weather, thunder and hum fade within a second. */
  clear(): void {
    const t = this.sfx.ctx.currentTime; this.hum(0); this.sfx.fire = true; this.sfx.weather(0, 0);
    for (const d of [this.hiss, this.roar, this.patter, this.wind, this.howl]) d.to(0, 0.2);
    for (const v of this.rolls) { v.end = 0; for (const p of [v.roll.gain, v.crack.gain, v.chest.gain]) { p.cancelScheduledValues(t); p.setTargetAtTime(0, t, 0.15); } }
  }
}

/** Single drops on leaves, bark and tin, seven seconds of them. Built once at load. */
function dripBuffer(c: BaseAudioContext): AudioBuffer {
  const rate = c.sampleRate, n = rate * 7, b = c.createBuffer(2, n, rate), L = b.getChannelData(0), R = b.getChannelData(1);
  for (let k = 0; k < 520; k++) {
    const at = Math.floor(Math.random() * n), hz = rnd(2400, 7600), len = Math.floor(rate * rnd(0.006, 0.03)), v = 0.6 * Math.pow(Math.random(), 2.2) + 0.04, pan = Math.random(), leaf = Math.random() < 0.6; let ph = 0;
    for (let i = 0; i < len; i++) { const e = Math.exp(-5 * i / len) * v * Math.min(1, i / 12); ph += hz * (1 + 0.5 * i / len) * 6.2832 / rate; const s = (leaf ? (Math.random() * 2 - 1) * 0.6 + Math.sin(ph) * 0.4 : Math.sin(ph)) * e, j = (at + i) % n; L[j] += s * (1 - pan); R[j] += s * pan; }
  }
  return b;
}
