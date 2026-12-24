// The recorder: hold 6, say something, let go, and it talks for you down a corridor for twenty seconds. What it says goes from your microphone
// into memory and from there straight to your friends (VoiceChat.handOut). The server hears of milliseconds and of a place, never of a word.
// Who got nothing hears hiss and somebody mumbling. Everything is written over with zeros when it has been played, or when anybody leaves.
import { TAPE_MAX_SEC, TAPE_PLAY_SEC } from '../../../shared/constants';
import type { TapeSnap, Vec3 } from '../../../shared/protocol';
import { type Speaker, speak } from '../audio/Speech';
import { Spot, bed, filter, noiseBuffer, shaper } from '../audio/Synth';
import { Outlet } from '../audio/events/outlet';
import type { Make } from '../horror/events/types';
import { RATE, thin } from '../voice/tape';

/** Shorter than this was a slip of the finger. The gap is the clunk between two rounds of the loop. Without news of a tape for WAIT, seconds, it starts to mumble. */
const LEAST = 0.35, GAP = 0.42, WAIT = 1.2;
const MUMBLE = ['mm nuh, mm ehn duh loh, muh', 'uh mun, nuh mehn oh luh, mm', 'loh nuh muh, ehn, nuh mm luh'], MUMBLER: Speaker = { hz: 112, size: 0.94, breath: 0.2, rough: 0.2, rate: 0.9, flat: 0.5 };
interface Deck { owner: number; spot: Spot; into: GainNode; level: GainNode; hiss: AudioBufferSourceNode; src: AudioBufferSourceNode | null; /** They have sent word, if only that there is nothing on it. */ told: boolean; age: number; mumble: number; talk: GainNode | null; p: Vec3; left: number }

export const make: Make = stage => {
  const once = new Outlet(stage), decks = new Map<number, Deck>(), waiting = new Map<number, Float32Array>(); let last = 0;
  // ---- recording
  let take: Float32Array | null = null, n = 0, secs = 0, stop: (() => void) | null = null, holding = false, full = false, hung = 0;
  const click = (p: Vec3 | null, down: boolean, vol = 0.4) => { if (!once.on) return; const s = stage.sfx.synth, o = once.at(p, vol, 0.4, 3); s.burst(o, 'bandpass', down ? 1500 : 2100, down ? 900 : 1500, 0.028, 1, 2.6); s.tone(o, 'sine', down ? 190 : 260, 110, 0.05, 0.6); s.burst(o, 'bandpass', 3400, 2700, 0.012, 0.6, 5, { delay: 0.045 }); };
  const mic = () => { stop?.(); stop = null; }, forget = () => { mic(); take?.fill(0); take = null; n = 0; secs = 0; holding = full = false; };
  const begin = () => {
    forget(); holding = true; const rate = stage.sfx.ctx.sampleRate / 2, buf = take = new Float32Array(Math.ceil(TAPE_MAX_SEC * rate));
    stop = stage.voice.tap(x => { if (take !== buf || full) return; const k = Math.min(x.length, buf.length - n); buf.set(k < x.length ? x.subarray(0, k) : x, n); n += k; }); click(null, true); stage.send({ type: 'TapeRecord', on: true });
  };
  const cancel = () => { if (!holding) return; forget(); click(null, false); stage.send({ type: 'TapeRecord', on: false }); };
  const throwIt = () => {
    const sec = Math.min(TAPE_MAX_SEC, secs); if (sec < LEAST) { cancel(); return; } mic(); const x = take && n ? thin(take, n, stage.sfx.ctx.sampleRate / 2) : new Float32Array(0); forget();
    stage.voice.handOut(x); keep(stage.id, x); stage.send({ type: 'TapeThrow', ms: Math.round(sec * 1000) }); // to them first, so that it is there when the thing lands
  };
  // ---- playing
  const wipe = (owner: number) => { waiting.get(owner)?.fill(0); waiting.delete(owner); };
  const keep = (owner: number, x: Float32Array) => { wipe(owner); for (const d of decks.values()) if (d.owner === owner && !d.told) { load(d, x); return; } waiting.set(owner, x); };
  /** The words, then a clunk and a scrap of nothing, baked into one loop. Everybody starts at the same place in it, however late their copy came. */
  const load = (d: Deck, x: Float32Array) => {
    d.told = true; d.talk?.disconnect(); d.talk = null; if (!x.length) return; const c = stage.sfx.ctx, b = c.createBuffer(1, x.length + Math.round(GAP * RATE), RATE), y = b.getChannelData(0), noise = noiseBuffer(c).getChannelData(0); y.set(x); x.fill(0);
    for (const [at, v] of [[0.03, 0.8], [0.09, 0.35], [GAP - 0.08, 0.7]]) { const from = b.length - Math.round((GAP - at) * RATE); for (let i = 0; i < 200 && from + i < y.length; i++) y[from + i] += (noise[i] * 0.6 + Math.sin(i * 0.9) * 0.5) * v * Math.exp(-i / 34); }
    const src = d.src = c.createBufferSource(); src.buffer = b; src.loop = true; src.connect(d.into); src.start(0, Math.max(0, TAPE_PLAY_SEC - d.left) % b.duration);
  };
  const open = (t: TapeSnap): Deck => {
    const c = stage.sfx.ctx, spot = new Spot(c, stage.sfx.listener.getInput(), 3.6, 1.05, 70), into = c.createGain(), level = c.createGain(), hiss = bed(c, 0.94), quiet = c.createGain(); level.gain.value = 0.42; quiet.gain.value = 0.16;
    into.connect(filter(c, 'highpass', 380, 0.7)).connect(shaper(c, 0.12)).connect(filter(c, 'highpass', 320, 0.7)).connect(filter(c, 'peaking', 1700, 1.1, 5)).connect(filter(c, 'lowpass', 3100, 0.8)).connect(level).connect(spot.panner); hiss.connect(filter(c, 'bandpass', 2600, 0.6)).connect(quiet).connect(level); spot.move(t.p[0], t.p[1], t.p[2]);
    const d: Deck = { owner: t.owner, spot, into, level, hiss, src: null, told: false, age: 0, mumble: 0, talk: null, p: [t.p[0], t.p[1], t.p[2]], left: t.left }, x = waiting.get(t.owner); if (x) { waiting.delete(t.owner); load(d, x); } click(d.p, true, 0.7); return d;
  };
  const shut = (d: Deck, loud: boolean) => { if (d.src) { const b = d.src.buffer; d.src.stop(); d.src.disconnect(); b?.getChannelData(0).fill(0); d.src = null; } d.talk?.disconnect(); d.hiss.stop(); d.hiss.disconnect(); d.into.disconnect(); d.level.disconnect(); d.spot.panner.disconnect(); if (loud) click(d.p, false, 0.7); };
  const wipeAll = () => { forget(); for (const d of decks.values()) shut(d, false); decks.clear(); for (const o of [...waiting.keys()]) wipe(o); };
  stage.voice.onTape = (from, x) => { if (stage.mode === 'playing') keep(from, x); else x.fill(0); }; addEventListener('pagehide', wipeAll);

  return {
    clear() { wipeAll(); once.clear(); last = 0; },
    key(code) { if (code !== 'Digit6' || stage.mode !== 'playing') return false; const me = stage.me; if (!holding && me && me.tape === 1 && !me.dead && !me.downed && !me.locker && !me.vehicle && !me.carrying && !me.carried_by && !me.grabbed_by) begin(); return true; },
    snapshot(s) {
      for (const o of waiting.keys()) if (!s.players.some(p => p.id === o && p.connected)) wipe(o); if (stage.mode !== 'playing') return;
      for (const [id, d] of decks) if (!s.tapes.some(t => t.id === id)) { shut(d, true); decks.delete(id); } if (!s.tapes.length) { last = 0; return; } const now = stage.sfx.ctx.currentTime, dt = last ? Math.min(0.5, now - last) : 0; last = now; if (!stage.sfx.running) return;
      for (const t of s.tapes) {
        let d = decks.get(t.id); if (!d) decks.set(t.id, d = open(t)); else if (d.p[0] !== t.p[0] || d.p[1] !== t.p[1] || d.p[2] !== t.p[2]) { d.p[0] = t.p[0]; d.p[1] = t.p[1]; d.p[2] = t.p[2]; d.spot.move(t.p[0], t.p[1], t.p[2]); } d.left = t.left; d.age += dt;
        if (!d.told && d.age > WAIT && (d.mumble -= dt) <= 0) { d.talk?.disconnect(); const o = d.talk = stage.sfx.ctx.createGain(); o.gain.value = 0.8; o.connect(filter(stage.sfx.ctx, 'lowpass', 900, 0.7)).connect(d.into); d.mumble = 0.5 + speak(stage.sfx.synth, o, MUMBLE[Math.floor(Math.random() * MUMBLE.length)], MUMBLER); }
      }
    },
    event(e) { if (e.kind !== 'tape' || e.by === stage.id || stage.mode !== 'playing' || !once.on) return; if (e.what === 'record') click(e.p, true); else if (e.what === 'throw') { const s = stage.sfx.synth; s.burst(once.at(e.p, 0.3, 0.5, 3), 'bandpass', 500, 1500, 0.22, 0.8, 1.6, { attack: 0.08 }); } },
    update(dt) {
      const me = stage.me; if (!holding) { hung = me && me.tape === 2 ? hung + dt : 0; if (hung > 1.5) { hung = 0; wipe(stage.id); stage.send({ type: 'TapeRecord', on: false }); } return; } // the throw was refused (hands not free): the key is off again, or it would record for ever
      if (!me || me.dead || me.downed || document.hidden || !stage.input.locked) { cancel(); return; } secs += dt;
      if (!full && secs >= TAPE_MAX_SEC) { full = true; mic(); click(null, false); } // the end of the tape. It waits for your arm
      if (stage.input.axis('Digit6', '') <= 0) throwIt();
    },
  };
};
