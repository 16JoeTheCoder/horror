// CS19: the forest plays back what it has heard: `scream` and `echo` events, out of this client's own memory (checkstones/CS19_ARCH.md, section 3).
// Screams are synthesised by seed, the same for the trap and its echo; shots are the weapon's own sound; voices come from the
// voice bank as mimic_broadcast does, else a whisper. Every echo runs through one tape chain: wow, flutter, band, hiss, a click.
// Callout events become short captions, one at a time, never over another caption.
import type { Vec3 } from '../../../../shared/protocol';
import type { Feature, Make } from '../../horror/events/types';
import { cls, h, show, text } from '../../ui/dom';
import { Outlet } from '../events/outlet';
import { recipe, shotSound } from '../Sfx';
import { mouth } from '../Speech';
import { filter, type Synth } from '../Synth';
import { whisper } from '../Throat';

interface TapeState { played: string[] }
type TapeFeature = Feature & { readonly state: TapeState };

/** Three short lines for every callout key of lane 1a; never more than eight words. */
export const CALLOUTS: Record<string, readonly [string, string, string]> = {
  see: ['Something is moving out there.', 'I saw a shape between the trees.', 'Over there. It is not moving.'],
  heard: ['Did anybody else hear that?', 'Something just moved in the brush.', 'Quiet. Listen. Over by the trees.'],
  behind: ['Behind us. Turn around.', 'Something is behind us.', 'Watch your back. Not joking.'],
  friend_wrong: ['That one is not right.', 'They did not blink once.', 'That is not your friend.'],
  help: ['Help me! Get it off!', 'It has me. Shoot it!', 'I need a hand over here!'],
  reload: ['Reloading. Cover me.', 'Changing magazines. Give me a second.', 'Empty. Watch them for me.'],
  down: ['I am down. Do not leave me.', 'I cannot get up.', 'Still here. Somebody come back.'],
  coming: ['It is coming this way.', 'Something is heading for us.', 'Get ready. It is close.'],
  safe: ['Nothing here. Keep moving.', 'I think we are clear.', 'All quiet. For now.'],
  lost: ['Where did everybody go?', 'I cannot find the way.', 'Wait for me. I am lost.'],
  core: ['I have the fuse core.', 'Got the core. Lead on.', 'The core is in my hands.'],
  here: ['Over here. Look at this.', 'Here. This is the way.', 'Found something. Come see.'],
  scared: ['I do not want to die here.', 'Please. I am not ready.', 'I am scared. Truly scared.'],
  joke: ['This is how people die in films.', 'I regret every life choice.', 'At least it is not raining.'],
};

/** Deterministic generator: the same seed is the same scream on every client. */
const rng = (seed: number) => { let t = (seed >>> 0) || 0x9e3779b9; return () => { t += 0x6d2b79f5; let x = Math.imul(t ^ t >>> 15, 1 | t); x ^= x + Math.imul(x ^ x >>> 7, 61 | x); return ((x ^ x >>> 14) >>> 0) / 4294967296; }; };
const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
function seededNoise(c: BaseAudioContext): AudioBuffer {
  let b = noises.get(c); if (b) return b;
  const n = c.sampleRate * 2, r = rng(0x51ed270b); b = c.createBuffer(1, n, c.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
  noises.set(c, b); return b;
}
/** Noise swept from f0 to f1, deterministic in its start phase. */
function burst(s: Synth, dst: AudioNode, type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, q: number, delay: number, attack: number, hold: number, seed: number) {
  const c = s.ctx, t = c.currentTime + delay, src = c.createBufferSource(), f = filter(c, type, f0, q), g = c.createGain();
  src.buffer = seededNoise(c); src.loop = true; f.frequency.setValueAtTime(Math.max(20, f0), t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const top = t + attack + hold, v = Math.max(0.0008, vol);
  if (attack > 0) { g.gain.setValueAtTime(0.0008, t); g.gain.exponentialRampToValueAtTime(v, t + attack); if (hold > 0) g.gain.setValueAtTime(v, top); } else g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.0008, Math.max(top + 0.004, t + dur));
  src.connect(f).connect(g).connect(dst); src.start(t, ((seed >>> 0) % 97) / 97 * 1.7); src.stop(t + dur + 0.03);
}

/** A person in a trap, by seed only: a seen-before shape of shout is enough. Returns seconds. */
export function scream(s: Synth, dst: AudioNode, seed: number): number {
  const r = rng(seed * 2654435761 + 101), size = 0.92 + r() * 0.22, hz = 150 + r() * 110, up = 1.9 + r() * 0.9, len = 1.15 + r() * 0.5;
  const o = s.gain(1, dst), m = mouth(s, o, r() < 0.5 ? 'a' : 'e', 'a', 0, len, size, 0.30);
  s.tone(m, 'sawtooth', hz * up * 0.76, hz * up * (0.94 + r() * 0.14), len, 0.72, { attack: 0.05, hold: len * 0.55 });
  s.tone(m, 'sawtooth', hz * up * 0.80, hz * up * 1.04, len, 0.38, { delay: 0.02, attack: 0.06, hold: len * 0.45 });
  s.tone(m, 'triangle', hz * up * 1.50, hz * up * 1.53, len * 0.7, 0.16, { attack: 0.08, hold: len * 0.3 });
  burst(s, m, 'bandpass', 1500 + r() * 700, 2300 + r() * 900, len, 0.55, 0.8, 0, 0.05, len * 0.55, seed + 3);
  burst(s, o, 'bandpass', 900, 1700, 0.16, 0.30, 1.4, len, 0.08, 0, seed + 5);
  s.tone(o, 'triangle', hz * 0.85, hz * 0.58, 0.22, 0.16, { delay: len + 0.02, attack: 0.03 });
  return len + 0.3;
}

/** One tape chain into `into`: wow and flutter on a delay line, a narrow band, hiss, and a click when the tape runs out. */
function chain(s: Synth, into: AudioNode, seed: number) {
  const c = s.ctx, t = c.currentTime, input = c.createGain(), wow = c.createDelay(0.06), wl = c.createOscillator(), wg = c.createGain(), fl = c.createOscillator(), fg = c.createGain();
  input.gain.value = 1; wow.delayTime.value = 0.012; wl.frequency.value = 0.52 + (seed % 7) * 0.02; wg.gain.value = 0.0035; fl.frequency.value = 6.1 + (seed % 5) * 0.13; fg.gain.value = 0.0006;
  wl.connect(wg).connect(wow.delayTime); fl.connect(fg).connect(wow.delayTime);
  const hp = filter(c, 'highpass', 250, 0.7), lp = filter(c, 'lowpass', 3200, 0.8), pk = filter(c, 'peaking', 1500, 1.4, 5), sum = c.createGain();
  input.connect(wow).connect(hp).connect(lp).connect(pk).connect(sum).connect(into); wl.start(t); fl.start(t);
  return {
    input,
    finish(sec: number) {
      const dur = Math.max(0.25, sec), end = t + dur, hiss = c.createBufferSource(), hb = filter(c, 'bandpass', 2800, 0.7), hg = c.createGain();
      hiss.buffer = seededNoise(c); hiss.loop = true;
      hg.gain.setValueAtTime(0, t); hg.gain.linearRampToValueAtTime(0.035, t + 0.05); hg.gain.setValueAtTime(0.035, Math.max(t + 0.06, end - 0.14)); hg.gain.linearRampToValueAtTime(0, end + 0.12);
      hiss.connect(hb).connect(hg).connect(sum); hiss.start(t, 0.2); hiss.stop(end + 0.2);
      burst(s, sum, 'highpass', 2200, 1100, 0.03, 0.5, 0.8, dur, 0, 0, seed + 11);
      s.tone(sum, 'sine', 130, 62, 0.07, 0.3, { delay: dur });
      wl.stop(end + 0.5); fl.stop(end + 0.5);
      setTimeout(() => { try { wl.disconnect(); fl.disconnect(); wg.disconnect(); fg.disconnect(); sum.disconnect(); } catch { /* already gone */ } }, (dur + 0.8) * 1000);
      return end + 0.2;
    },
  };
}

export const make: Make = stage => {
  const out = new Outlet(stage);
  const played: string[] = [];
  const note = (what: string) => { played.push(what); if (played.length > 20) played.shift(); };

  // Callout captions. One at a time: a new one waits for the one before it, and for the survivors' own caption to clear.
  const who = h('b'), line = h('span');
  const cap = h('div', { class: 'said callout', role: 'log', 'aria-live': 'polite', hidden: true }, who, line);
  stage.ui.append(cap);
  const queue: { by: number; key: string }[] = [], counts = new Map<string, number>();
  let active: { name: string; msg: string; left: number } | null = null, shown = false;
  const otherCaption = () => !!stage.ui.querySelector('.said:not(.callout):not([hidden])');
  const paint = () => { if (!active) return; text(who, active.name); show(who, active.name !== ''); text(line, active.msg); };
  const hideCap = () => { if (shown) { show(cap, false); shown = false; } };

  const placeOf = (id: number, p?: Vec3): Vec3 | null => {
    if (p) return p; const q = stage.snap?.players.find(x => x.id === id); if (q) return q.p; const w = stage.where(id); return w ? [w.x, w.y, w.z] : null;
  };

  const f: TapeFeature = {
    get state(): TapeState { return { played: [...played] }; },
    event(e) {
      if (stage.mode !== 'playing') return;
      if (e.kind === 'scream') {
        note(`scream:${e.by}`); if (!stage.sfx.running) return;
        const p = e.by === stage.id ? null : placeOf(e.by), g = out.at(p, 0.95, 2.2, 4, 1.05, 120);
        scream(stage.sfx.synth, g, e.seed); return;
      }
      if (e.kind === 'echo') {
        note(`echo:${e.take}:${e.by}`); if (!stage.sfx.running) return;
        const s = stage.sfx.synth, c = s.ctx, g = out.at(e.p, 0.9, 3.8, 5, 1.15, 120), ch = chain(s, g, e.seed);
        if (e.take === 'shot') {
          const slot = e.weapon >= 1 && e.weapon <= 4 && e.weapon !== 3 ? e.weapon : 1, kind = shotSound(slot, 0);
          const tail = c.createGain(); tail.connect(ch.input);
          const tapeSynth = Object.create(s, { valley: { value: tail }, walls: { value: tail } }) as Synth;
          const dry = (vol: number) => { const n = c.createGain(); n.gain.value = vol; n.connect(ch.input); return n; };
          recipe(tapeSynth, kind, dry, false, 0.8); if (slot === 4) recipe(tapeSynth, 'pump', dry);
          ch.finish(1.35);
        } else if (e.take === 'scream') {
          ch.finish(scream(s, ch.input, e.seed));
        } else {
          const bank = stage.voice.bank, now = bank.echo(e.by, e.seed), old = now ? null : bank.pick(e.by, e.seed), buf = now ?? old;
          if (buf) {
            const rate = 0.90 + (e.seed % 13) / 100, src = c.createBufferSource(); src.buffer = buf; src.playbackRate.setValueAtTime(rate, c.currentTime); src.connect(ch.input); src.start();
            ch.finish(buf.duration / rate);
          } else {
            const est = 0.95 + (e.seed % 5) * 0.13; whisper(s, ch.input, 0.35); ch.finish(est);
          }
        }
        return;
      }
      if (e.kind === 'callout') {
        if (!(e.key in CALLOUTS) || queue.length >= 3) return;
        queue.push({ by: e.by, key: e.key });
      }
    },
    update(dt) {
      if (active) {
        if (otherCaption()) { hideCap(); return; }
        if (!shown) { paint(); show(cap, true); shown = true; }
        active.left -= dt;
        if (active.left <= 0) { hideCap(); active = null; }
        return;
      }
      if (!queue.length || otherCaption()) return;
      const next = queue.shift()!, lines = CALLOUTS[next.key], k = `${next.by}:${next.key}`, n = counts.get(k) ?? 0; counts.set(k, n + 1);
      const msg = lines[n % lines.length], words = msg.trim().split(/\s+/).length;
      active = { name: stage.name(next.by) || 'Someone', msg, left: 1.3 + words * 0.28 };
      if (stage.mode === 'playing') { paint(); show(cap, true); shown = true; } else { hideCap(); active = null; }
    },
    clear() {
      out.clear(); played.length = 0; queue.length = 0; counts.clear(); active = null; hideCap(); cls(cap, 'after', false); cls(cap, 'wrong', false);
    },
  };
  return f;
};
