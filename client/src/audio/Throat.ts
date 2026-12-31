// What the hosts sound like. Every recipe schedules its layers into dst and returns how long it lasts in seconds.
import type { EnemyKind } from '../../../shared/protocol';
import { shaper, type Synth } from './Synth';

const r = Math.random, near = (v: number, by = 0.08) => v * (1 - by + r() * 2 * by);
/** Pitch of a body: small ones squeal, the big ones are felt. */
const SIZE: Record<EnemyKind, number> = { crawler: 2.1, lurker: 1.25, shrieker: 1.1, mimic: 0.9, brute: 0.45, matriarch: 0.38, abomination: 0.34, confessor: 0.9, spindle: 1.2, seamstress: 1, frame_skip: 1, hollow: 0.9, warden: 0.45, widowmaker: 0.4 };

/** Air pulled through a split jaw: rises and stops dead. The scream follows. */
export function inhale(s: Synth, dst: AudioNode, sec = 0.42): number {
  s.burst(dst, 'bandpass', 420, 2100, sec, 0.55, 1.6, { attack: sec * 0.9 }); s.burst(dst, 'bandpass', 900, 3600, sec, 0.22, 5, { attack: sec * 0.86 }); s.tone(dst, 'sawtooth', 70, 128, sec, 0.10, { attack: sec * 0.8 });
  return sec;
}
/** Two notes, the second a fifth higher and climbing. Heard across the whole map. */
export function scream(s: Synth, dst: AudioNode): number {
  const c = s.ctx, t = c.currentTime, f = near(520, 0.05), len = 1.55, bus = c.createGain(), rough = shaper(c, 0.5), out = c.createGain();
  const g = bus.gain; g.setValueAtTime(0.0008, t); g.exponentialRampToValueAtTime(0.42, t + 0.045); g.setValueAtTime(0.42, t + 0.31); g.linearRampToValueAtTime(0.2, t + 0.36); g.linearRampToValueAtTime(0.5, t + 0.42); g.setValueAtTime(0.5, t + 1.05); g.exponentialRampToValueAtTime(0.0008, t + len);
  const vib = c.createOscillator(), depth = c.createGain(); vib.frequency.value = 23; depth.gain.value = f * 0.035; vib.connect(depth); vib.start(t); vib.stop(t + len);
  for (const [k, type, v] of [[1, 'sawtooth', 0.5], [1.014, 'sawtooth', 0.45], [0.5, 'square', 0.22], [2.02, 'triangle', 0.25]] as const) {
    const o = c.createOscillator(), og = c.createGain(); o.type = type; og.gain.value = v; const q = o.frequency;
    q.setValueAtTime(f * k * 0.92, t); q.linearRampToValueAtTime(f * k, t + 0.06); q.setValueAtTime(f * k, t + 0.33); q.exponentialRampToValueAtTime(f * k * 1.5, t + 0.42); q.linearRampToValueAtTime(f * k * 1.78, t + 1.1); q.exponentialRampToValueAtTime(f * k * 1.1, t + len);
    depth.connect(q); o.connect(og).connect(bus); o.start(t); o.stop(t + len);
  }
  s.burst(bus, 'bandpass', 1900, 3400, len, 0.55, 0.9, { attack: 0.05, hold: 0.95 });
  bus.connect(rough); out.gain.value = 0.55; out.connect(dst);
  for (const [hz, q, v] of [[1150, 2.2, 0.9], [2650, 3.5, 0.75], [420, 1, 0.35]]) { const b = c.createBiquadFilter(), bg = c.createGain(); b.type = 'bandpass'; b.frequency.value = hz; b.Q.value = q; bg.gain.value = v; rough.connect(b).connect(bg).connect(out); }
  s.burst(s.gain(0.10, s.echo), 'bandpass', 900, 1500, 1.1, 1, 1.5, { attack: 0.05, hold: 0.6 });
  return len;
}
/** Words without a language: breath through a moving mouth. wet adds spit. */
export function whisper(s: Synth, dst: AudioNode, wet: number): number {
  let t = 0.02; const n = 4 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const d = 0.09 + r() * 0.13, f1 = 380 + r() * 620, f2 = 1300 + r() * 1700;
    s.burst(dst, 'bandpass', f1, near(f1, 0.3), d, 0.6, 3.5, { delay: t, attack: d * 0.35 }); s.burst(dst, 'bandpass', f2, near(f2, 0.25), d, 0.5, 5, { delay: t, attack: d * 0.3 });
    if (r() < 0.45) s.burst(dst, 'highpass', 5200, 6800, 0.07 + r() * 0.08, 0.16, 0.8, { delay: t + d * 0.7, attack: 0.025 });
    if (r() < wet) s.burst(dst, 'bandpass', 520 + r() * 300, 1500 + r() * 900, 0.03, 0.55, 9, { delay: t + d * r(), attack: 0.008 });
    t += d + 0.02 + r() * 0.07; if (r() < 0.2) t += 0.16;
  }
  return t + 0.1;
}
/** A few claw tips landing on roots and bark, never quite together. */
export function claws(s: Synth, dst: AudioNode): number { s.ticks(dst, 4, 0.16, 1500, 3600, 0.8, 5); s.burst(dst, 'highpass', 2600, 1700, 0.05, 0.12, 0.8, { delay: 0.05 }); return 0.24; }
/** Dry clicks from too many elbows. */
export function clicks(s: Synth, dst: AudioNode): number { const n = 3 + Math.floor(r() * 5), gap = 0.04 + r() * 0.05; for (let i = 0; i < n; i++) s.burst(dst, 'bandpass', near(2700, 0.12), 2000, 0.012, 0.85, 9, { delay: i * gap * near(1, 0.25) }); return n * gap + 0.05; }
/** Three metres of maintenance crew putting a foot down. */
export function stomp(s: Synth, dst: AudioNode): number { s.tone(dst, 'sine', near(64), 27, 0.42, 0.95); s.burst(dst, 'lowpass', 340, 70, 0.26, 0.7); s.ticks(dst, 3, 0.18, 250, 900, 0.35, 2, 0.04); return 0.45; }
/** Beams giving way. hard = splitting, otherwise only under load. */
export function timber(s: Synth, dst: AudioNode, hard: boolean): number {
  const d = hard ? 0.5 : 0.75; s.tone(dst, 'sawtooth', near(82), hard ? 58 : 104, d, 0.10, { attack: d * 0.3 }); s.ticks(dst, hard ? 14 : 7, d, 280, 1700, hard ? 0.9 : 0.42, 7);
  if (hard) { s.burst(dst, 'bandpass', 900, 300, 0.09, 1, 1.4); s.tone(dst, 'sine', 120, 50, 0.16, 0.6); } return d + 0.05;
}
/** Breath through a dead radio. */
export function radio(s: Synth, dst: AudioNode, sec = 1.5): number { s.burst(dst, 'bandpass', 1050, 1650, sec, 0.32, 1.1, { attack: sec * 0.42 }); s.ticks(dst, 9, sec * 0.9, 1400, 4200, 0.30, 6); s.tone(dst, 'sine', near(1480, 0.03), 1390, sec * 0.6, 0.025, { attack: sec * 0.2, delay: sec * 0.15 }); return sec; }

/** The moment before a blow, so a player who listens can move. */
export function windup(s: Synth, dst: AudioNode, k: EnemyKind): number {
  switch (k) {
    case 'shrieker': return inhale(s, dst);
    case 'lurker': s.burst(dst, 'highpass', 1800, 5200, 0.3, 0.5, 1, { attack: 0.24 }); return 0.3;
    case 'mimic': s.burst(dst, 'bandpass', 800, 3000, 0.36, 0.55, 1.4, { attack: 0.3 }); s.ticks(dst, 6, 0.34, 1600, 4800, 0.5, 6); return 0.36;
    case 'crawler': return clicks(s, dst);
    default: s.tone(dst, 'sawtooth', 62, 96, 0.6, 0.35, { attack: 0.45 }); return timber(s, dst, false);
  }
}
/** The blow itself. */
export function strike(s: Synth, dst: AudioNode, k: EnemyKind): number {
  const z = SIZE[k];
  if (z < 0.6) { s.burst(dst, 'bandpass', 150, 620, 0.3, 0.7, 1.2, { attack: 0.12 }); s.tone(dst, 'sine', 90, 26, 0.5, 1, { delay: 0.14 }); s.burst(dst, 'lowpass', 900, 80, 0.32, 0.9, 0.8, { delay: 0.14 }); s.ticks(dst, 8, 0.3, 300, 1500, 0.7, 5, 0.15); return 0.7; }
  s.burst(dst, 'bandpass', 500 * z, 1900 * z, 0.13, 0.75, 1.6, { attack: 0.05 }); s.tone(dst, 'sawtooth', 190 * z, 105 * z, 0.16, 0.22, { attack: 0.03 }); s.burst(dst, 'bandpass', 2400, 700, 0.05, 0.6, 2, { delay: 0.09 }); return 0.28;
}
/** A flinch in the host's own voice. weak = the shot found what it was looking for. */
export function flinch(s: Synth, dst: AudioNode, k: EnemyKind, weak: boolean): number {
  const z = near(SIZE[k]); s.tone(dst, 'sawtooth', 250 * z, 130 * z, 0.17, weak ? 0.4 : 0.26, { attack: 0.015 }); s.burst(dst, 'bandpass', 900 * z, 420 * z, 0.15, 0.4, 2.2);
  if (weak) { s.ticks(dst, 5, 0.05, 1100, 2600, 1, 6); s.burst(dst, 'lowpass', 1500, 200, 0.07, 0.7); } return 0.24;
}
/** The throat runs out of air. Bodies are the ragdoll's business. */
export function die(s: Synth, dst: AudioNode, k: EnemyKind): number {
  const z = near(SIZE[k]), d = k === 'crawler' ? 0.32 : z < 0.6 ? 1.5 : 0.85;
  s.tone(dst, 'sawtooth', 310 * z, 60 * z, d, 0.30, { attack: 0.03 }); s.burst(dst, 'bandpass', 1300 * z, 260 * z, d, 0.45, 1.6, { attack: 0.03 }); s.ticks(dst, k === 'crawler' ? 4 : 9, d * 0.9, 300 * z + 100, 1500 * z, 0.5, 5, d * 0.25);
  if (k === 'mimic') radio(s, dst, 0.9); if (z < 0.6) timber(s, dst, true); return d + 0.1;
}
/** A part comes off. */
export function tear(s: Synth, dst: AudioNode, k: EnemyKind): number { s.burst(dst, 'lowpass', 1100, 120, 0.16, 0.9); s.ticks(dst, 6, 0.09, 700, 2300, 0.8, 6); s.burst(dst, 'bandpass', 420, 1700, 0.14, 0.45, 5, { delay: 0.05, attack: 0.03 }); if (SIZE[k] < 0.6) timber(s, dst, true); return 0.35; }

export const THROATS: Record<string, (s: Synth, dst: AudioNode) => number> = {
  inhale, scream, whisper: (s, d) => whisper(s, d, 0.6), claws, clicks, stomp, timber: (s, d) => timber(s, d, true), radio: (s, d) => radio(s, d),
  ...Object.fromEntries((Object.keys(SIZE) as EnemyKind[]).flatMap(k => [[`${k} windup`, (s: Synth, d: AudioNode) => windup(s, d, k)], [`${k} strike`, (s: Synth, d: AudioNode) => strike(s, d, k)], [`${k} flinch`, (s: Synth, d: AudioNode) => flinch(s, d, k, true)], [`${k} die`, (s: Synth, d: AudioNode) => die(s, d, k)], [`${k} tear`, (s: Synth, d: AudioNode) => tear(s, d, k)]])),
};
