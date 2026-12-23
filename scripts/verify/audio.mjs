// Offline audio check: gunshots, heartbeat, whisper and silence, measured at the output of the master bus.
// Everything is rendered by the game's own code on an OfflineAudioContext, so the numbers are the same with or without speakers.
// Needs on __game: sfx (its class carries the static `bench`), dread. Part of the dread gate.
import { boot } from '../../client/qa/lib.mjs';
const q = await boot({ seed: 7 }), p = await q.page('Ear'); let passed = 0, failed = 0;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info === '' ? '' : `  (${info})`}`); };
const m = await p.evaluate(async () => {
  const g = window.__game, Sfx = g.sfx.constructor, Dread = g.dread.constructor, { recipe, master, Synth } = Sfx.bench, RATE = 48000;
  const db = v => 20 * Math.log10(Math.max(1e-9, v)), out = {};
  // The chain and the rifle as they were before CS06 part 2.
  const oldMaster = (c, to) => { const comp = c.createDynamicsCompressor(), trim = c.createGain(), top = c.createWaveShaper(); comp.threshold.value = -5; comp.knee.value = 4; comp.ratio.value = 6; comp.attack.value = 0.005; comp.release.value = 0.2; trim.gain.value = 0.76;
    const cv = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1, a = Math.abs(x); cv[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.29 * Math.tanh((a - 0.6) / 0.29)); } top.curve = cv; comp.connect(trim).connect(top).connect(to); return { mix: comp, loud: comp }; };
  const oldRifle = (s, o) => { const r = Math.random, f = 0.94 + r() * 0.12;
    s.burst(o, 'highpass', 3600 * f, 1500, 0.03, 0.75); s.burst(o, 'lowpass', 5600 * f, 230, 0.3, 1.25, 0.8, { hold: 0.018 }); s.tone(o, 'sine', 150 * f, 36, 0.3, 1.05, { hold: 0.02 }); s.tone(o, 'square', 190 * f, 48, 0.07, 0.22);
    s.burst(o, 'bandpass', 760, 210, 0.75, 0.3, 0.6, { delay: 0.03, attack: 0.03 }); s.burst(o, 'bandpass', 3900, 2700, 0.024, 0.16, 5, { delay: 0.058 }); s.burst(o, 'bandpass', 2500, 1900, 0.03, 0.12, 5, { delay: 0.086 }); s.burst(s.gain(0.42, s.echo), 'lowpass', 2400 * f, 180, 0.26, 1); };
  const render = async (sec, build, chain = master) => { const c = new OfflineAudioContext(2, Math.ceil(sec * RATE), RATE), bus = chain(c, c.destination), s = new Synth(c, bus.mix, bus.loud); await build(c, s, bus); const b = await c.startRendering(); return [b.getChannelData(0), b.getChannelData(1)]; };
  const peak = (x, a = 0, b = 99) => { let v = 0; for (const d of x) for (let i = Math.floor(a * RATE); i < Math.min(d.length, b * RATE); i++) v = Math.max(v, Math.abs(d[i])); return v; };
  const rms = (x, a, b) => { let e = 0, n = 0; for (const d of x) for (let i = Math.floor(a * RATE); i < Math.min(d.length, Math.floor(b * RATE)); i++, n++) e += d[i] * d[i]; return Math.sqrt(e / n); };
  /** Two passes of a one-pole low or high cut. */
  const cut = (x, hz, high = false) => x.map(d => { const k = 1 - Math.exp(-6.2832 * hz / RATE), o = Float32Array.from(d); for (let n = 0; n < 2; n++) { let y = 0; for (let i = 0; i < o.length; i++) { y += (o[i] - y) * k; o[i] = high ? o[i] - y : y; } } return o; });
  const avg = async (n, f) => { const all = []; for (let i = 0; i < n; i++) all.push(await f()); return Object.fromEntries(Object.keys(all[0]).map(k => [k, all.reduce((a, b) => a + b[k], 0) / n])); };
  const shot = (kind, room, chain) => avg(4, async () => { const x = await render(2.6, (_c, s, bus) => kind === 'old' ? oldRifle(s, s.gain(0.86)) : recipe(s, kind, vol => s.gain(vol, bus.loud), room), chain), low = cut(x, 160);
    const total = rms(x, 0, 2.5); return { peak: db(peak(x)), hit: db(rms(x, 0, 0.1)), low: db(rms(low, 0.12, 0.5)), late: db(rms(x, 0.6, 1.6)), early: db(rms(x, 0.03, 0.16)), end: db(rms(x, 1.8, 2.5)), total: db(total) }; });
  out.was = await shot('old', false, oldMaster); out.oldNow = await shot('old', false, master); out.rifle = await shot('rifle', false); out.rifleIn = await shot('rifle', true); out.pistol = await shot('pistol', false); out.pistolIn = await shot('pistol', true);

  // A voice-like tone beside the shot: how much of it is missing afterwards.
  const beside = async (chain, fire) => { const noise = Math.random; let k = 7; Math.random = () => (k = (k * 16807) % 2147483647) / 2147483647; const go = (tone, gun) => { k = 7; return render(1.2, (c, s, bus) => { if (tone) { const o = c.createOscillator(), v = c.createGain(); o.frequency.value = 900; v.gain.value = 0.25; o.connect(v).connect(bus.mix); o.start(); } if (gun) fire(s, bus); }, chain); };
    const alone = await go(true, false), gun = await go(false, true), both = await go(true, true); Math.random = noise; const rest = both.map((d, i) => d.map((v, n) => v - gun[i][n])); return [[0.05, 0.1], [0.1, 0.2], [0.3, 0.5]].map(([a, b]) => db(rms(cut(rest, 500, true), a, b)) - db(rms(cut(alone, 500, true), a, b))); };
  out.duckWas = await beside(oldMaster, s => oldRifle(s, s.gain(0.86))); out.duck = await beside(master, (s, bus) => recipe(s, 'rifle', v => s.gain(v, bus.loud)));

  // The heart at its worst, by the real code: stepped at 60 Hz while rendering.
  const chest = (c, s, bus, on = true) => Object.assign(Object.create(Sfx.prototype, { running: { value: on } }), { ctx: c, synth: s, listener: { getInput: () => bus.mix, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } }, noise: g.sfx.noise, steps: 0, bpm: 62, beat: 0, beatT: 0, breathT: 0, inhale: false, effort: 0, shock: 0, hp: 100, body: null });
  const stepped = (c, sec, f) => { for (let t = 0.02; t < sec; t += 1 / 60) void c.suspend(t).then(() => { f(c.currentTime); return c.resume(); }); };
  const heart = await render(5, (c, s, bus) => { const h = chest(c, s, bus); out.bpm = []; stepped(c, 5, () => { h.pulse({ fear: 1, hp: 30, downed: false, dead: false, bleedout: 0 }, 7, 1 / 60); h.breathT = 9; out.bpm.push(h.bpm); }); });
  out.heart = { peak: db(peak(heart)), speech: db(rms(cut(heart, 350, true), 1, 5)), rms: db(rms(heart, 1, 5)), bpm: out.bpm.at(-1) };
  const calm = await render(3, (c, s, bus) => { const h = chest(c, s, bus); stepped(c, 3, () => h.pulse({ fear: 0.05, hp: 100, downed: false, dead: false, bleedout: 0 }, 0, 1 / 60)); }); out.calm = db(peak(calm));
  const m = { fear: 0, hp: 100, downed: false, dead: false, bleedout: 35 }, sit = (o, v, sec) => { const h = chest(g.sfx.ctx, g.sfx.synth, { mix: null }, false); let k = { ...m }; for (let i = 0; i < 60; i++) h.pulse(k, 0, 1 / 60); k = { ...k, ...o }; for (let i = 0; i < sec * 60; i++) h.pulse(k, v, 1 / 60); return Math.round(h.bpm); };
  out.rates = { rest: sit({}, 0, 5), fear: sit({ fear: 0.8 }, 0, 5), run: sit({}, 7.2, 8), hurt: sit({ hp: 45 }, 0, 2), dead: sit({ dead: true }, 0, 1) };

  // Whispers and silence: the real Dread, a camera that turns, and the listener turning with it.
  const phrase = c => { const b = c.createBuffer(1, RATE * 2, RATE), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) { const t = i / RATE, syl = 0.65 + 0.35 * Math.sin(t * 6.2832 * 3.1); let v = 0; for (let h = 1; h < 24; h++) v += Math.sin(t * 6.2832 * 130 * h) * (Math.exp(-(((h * 130 - 700) / 300) ** 2)) + 0.6 * Math.exp(-(((h * 130 - 1700 - 500 * Math.sin(t * 9)) / 350) ** 2)) + 0.05); d[i] = v * syl * 0.25; } return b; };
  const scene = async (sec, what, side, o = {}) => { let turnedAt = 0, hush = []; const x = await render(sec, async (c, s, bus) => {
      const beds = c.createGain(); beds.connect(bus.mix); const f = { ctx: c, synth: s, listener: { getInput: () => bus.mix }, beds, steps: 0, running: true, lead() {} };
      if (o.beds) { const n = c.createBufferSource(); n.buffer = g.sfx.noise; n.loop = true; const v = c.createGain(); v.gain.value = 0.05; n.connect(v).connect(beds); n.start(); }
      const d = new Dread(f, { any: () => o.voice ? phrase(c) : null }), cam = new g.THREE.PerspectiveCamera(), feet = new g.THREE.Vector3(); cam.position.set(3, 1.6, 5); let fired = false, quiet = false;
      const face = yaw => { cam.rotation.set(0, -yaw, 0); cam.updateMatrixWorld(true); const L = c.listener; L.positionX.value = 3; L.positionY.value = 1.6; L.positionZ.value = 5; L.forwardX.setValueAtTime(Math.sin(yaw), c.currentTime); L.forwardZ.setValueAtTime(-Math.cos(yaw), c.currentTime); }; face(0);
      stepped(c, sec, t => { const turn = o.turnAt ? Math.min(1, Math.max(0, (t - o.turnAt) / 0.25)) * (o.turn ?? 1.75) : 0; face(turn * side); if (o.turnAt && !turnedAt && turn > Math.PI / 2) turnedAt = t; if (o.silence && !quiet && t > 0.5) { quiet = true; d.silence(o.silence); } if (!fired && what && t > (o.at ?? 0.05)) { fired = true; d.scare(what, side); } d.update(1 / 60, cam, feet, false); hush.push([t, d.hush]); if (o.steps && t > 1 && !o.done) { o.done = true; } });
    }); return { x, turnedAt, hush }; };
  const ears = async (what, side, voice) => { const { x } = await scene(2, what, side, { voice }); const L = rms([x[0]], 0.05, 2), R = rms([x[1]], 0.05, 2); return { diff: (db(R) - db(L)) * side, peak: db(peak(x)) }; };
  out.right = await ears('whisper', 1, false); out.left = await ears('whisper', -1, false); out.said = await ears('whisper', 1, true); out.twig = await ears('twig', 1); out.breath = await ears('breath', -1); out.knock = await ears('knock', 1);
  const stop = async (side, turn) => { const { x, turnedAt } = await scene(2, 'whisper', side, { voice: true, turnAt: 0.5, turn }), top = peak(x, 0, turnedAt || 1); let last = 0; for (const d of x) for (let i = d.length - 1; i > last; i--) if (Math.abs(d[i]) > top * 0.01) { last = i; break; } return { ms: (last / RATE - turnedAt) * 1000, turnedAt, last: last / RATE }; };
  out.stopR = await stop(1, 1.75); out.stopL = await stop(-1, 1.75); out.stays = await stop(1, 1.4);
  const w = await scene(9, 'twig', 1, { beds: true, silence: 20, at: 4 }), at = t => w.hush.find(h => h[0] >= t)[1]; out.silence = { before: db(rms(w.x, 0.1, 0.5)), deep: db(rms(w.x, 2.5, 3.9)), back: db(rms(w.x, 8.2, 9)), h15: at(2.02), h5: at(8.9), scare: at(4.0) };
  return out;
});
const f = v => v.toFixed(1), dB = v => `${f(v)} dB`;
check('rifle peak at least 6 dB above the old one, same chain', m.rifle.peak - m.oldNow.peak >= 6, `${dB(m.oldNow.peak)} -> ${dB(m.rifle.peak)}, on the old chain it was ${dB(m.was.peak)}`);
check('rifle hits harder: first 100 ms at least 6 dB up', m.rifle.hit - m.oldNow.hit >= 6, `${dB(m.oldNow.hit)} -> ${dB(m.rifle.hit)}, old chain ${dB(m.was.hit)}`);
check('stronger low end in the tail (below 160 Hz, 120 to 500 ms)', m.rifle.low - m.was.low >= 3, `${dB(m.was.low)} -> ${dB(m.rifle.low)}`);
check('outdoors the valley answers, indoors nothing is left after 0.6 s', m.rifle.late - m.rifleIn.late >= 12, `outdoors ${dB(m.rifle.late)}, indoors ${dB(m.rifleIn.late)}`);
check('indoors is denser at once', m.rifleIn.early > m.rifle.early, `${dB(m.rifle.early)} -> ${dB(m.rifleIn.early)}`);
check('pistol sits well under the rifle and differs indoors too', m.rifle.hit - m.pistol.hit >= 5 && m.pistol.late - m.pistolIn.late >= 6, `hit ${dB(m.pistol.hit)}, late ${dB(m.pistol.late)} / ${dB(m.pistolIn.late)}`);
check('a voice beside the shot is back within 100 ms', m.duck[1] > -1 && m.duck[2] > -0.5, `lost ${m.duck.map(dB).join(', ')} at 50, 100, 300 ms; before ${m.duckWas.map(dB).join(', ')}`);
check('heartbeat at its worst at least 6 dB below the shot', m.rifle.peak - m.heart.peak >= 6, `${dB(m.heart.peak)} at ${Math.round(m.heart.bpm)} bpm`);
check('heartbeat leaves speech alone (above 350 Hz)', m.heart.rms - m.heart.speech >= 20, `${dB(m.heart.speech)} of ${dB(m.heart.rms)}`); check('a calm heart is not heard', m.calm < -60, dB(m.calm));
check('fear, running and wounds drive the pulse', m.rates.rest < 70 && m.rates.fear > 100 && m.rates.run > 90 && m.rates.hurt > 72 && m.rates.dead === 0, JSON.stringify(m.rates));
for (const [n, e] of [['right', m.right], ['left', m.left], ['right, borrowed voice', m.said]]) check(`whisper, ${n}: at least 6 dB between the ears`, e.diff >= 6, `${dB(e.diff)}, peak ${dB(e.peak)}`);
check('twig, breath and knock come from their side', m.twig.diff > 1 && m.breath.diff > 0.5 && m.knock.diff > 1, `${dB(m.twig.diff)}, ${dB(m.breath.diff)}, ${dB(m.knock.diff)}`);
for (const [n, e] of [['right', m.stopR], ['left', m.stopL]]) check(`whisper on the ${n} ends within 30 ms of the turn`, e.turnedAt > 0 && e.ms > -5 && e.ms <= 30, `${f(e.ms)} ms`);
check('and not before 90 degrees', m.stays.turnedAt === 0 && m.stays.last > 1.2, `still there at ${f(m.stays.last)} s`);
check('silence is there in 1.5 s and takes the woods down at least 20 dB', m.silence.h15 > 0.9 && m.silence.before - m.silence.deep >= 20, `hush ${m.silence.h15.toFixed(2)}, ${dB(m.silence.before)} -> ${dB(m.silence.deep)}`);
check('the woods are back 5 s after the scare', m.silence.h5 < 0.2 && m.silence.before - m.silence.back < 2.5, `hush ${m.silence.h5.toFixed(2)}, ${dB(m.silence.back)}`);
check('no console errors', q.errors.length === 0, q.errors.slice(0, 3).join(' | '));
await q.close(); console.log(`AUDIO ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
