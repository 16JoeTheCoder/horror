// CS19. Once per match your own bodycam plays the last five seconds a little late. What breathes on it was behind you then.
// Client only: the ring lives in this page's audio worklet and is wiped with the match. Nothing is sent or stored.
import { ScareDriver } from '../scares/driver';
import {
  bench as audioBench, CLIP_SEC, type LateTapeHandle, playLateTape, TapeRecorder, type LateTapeSpec,
} from '../../audio/events/late_tape';
import type { Feature, Make } from './types';

const QA = typeof location !== 'undefined' && new URLSearchParams(location.search).has('qa');
/** Voice counts as talking from here, as in VoiceChat, Breaths and the HUD. */
const TALKS = 12;
/** No gunshot heard for this long before the moment is quiet enough. */
const SHOT_QUIET = 12;
/** Not before three minutes, then seeded across the next five. */
const MIN_MINUTE = 180, SPREAD = 300;
/** Standing or a slow walk now, and a real walk behind it in the last five seconds. */
const SLOW = 1.8, WALKED = 1.5, WINDOW = 5;
/** The player's own last step is inside the tape, and old enough that the extra one lands before it ends. */
const STEP_LEAST = 0.55, STEP_MOST = 4.5;

const mix = (x: number) => { let t = (x ^ 0x9e3779b9) >>> 0; t = Math.imul(t ^ (t >>> 16), 0x85ebca6b); t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35); return (t ^ (t >>> 16)) >>> 0; };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

interface Cond {
  time: boolean; running: boolean; scare: boolean; shot: boolean; voice: boolean;
  free: boolean; slow: boolean; walked: boolean; step: boolean; desk: boolean;
}
const NO_COND: Cond = { time: false, running: false, scare: false, shot: false, voice: false, free: false, slow: false, walked: false, step: false, desk: false };

export const make: Make = stage => {
  const sfx = stage.sfx, ctx = sfx.ctx;
  const tapSource = sfx.listener.gain;
  /** With the SFX-bus patch in the hand-back voice joins at `mixIn`; without it the listener gain is the shared sum. */
  const liveNode = (): AudioNode => (sfx as unknown as { mixIn?: AudioNode }).mixIn ?? sfx.listener.gain;

  let rec: TapeRecorder | null = null;
  let play: LateTapeHandle | null = null;
  let pendingCut = false, cutGen = 0, inMatch = false, ended = false;
  let matchNo = 0, seed = 1, armAt = MIN_MINUTE, played = false, plays = 0, armedNow = false, forcedNow = false;
  let hold = 0, pocket = 0, shotAge = 99;
  const walk = [0, 0, 0, 0, 0];
  let walkI = 0, walkT = 0, walkAcc = 0, walked = 0;
  let stepSeen = 0, lastStepAt = -1, speed = 0, voiceNow = false;
  let beginMs = 0, buildMs = 0;
  let conds: Cond = { ...NO_COND };

  const unschedule = () => {
    cutGen++; pendingCut = false;
    if (play) { play.stop(); play = null; }
    if (rec) { rec.stop(); rec = null; }
  };
  const resetMatch = () => {
    played = false; plays = 0; armedNow = false; forcedNow = false; hold = 0; pocket = 0; shotAge = 99;
    walk.fill(0); walkI = walkT = walkAcc = walked = 0; lastStepAt = -1; beginMs = buildMs = 0;
    conds = { ...NO_COND };
  };
  const startMatch = () => {
    inMatch = true; matchNo++;
    const w = stage.world, base = (w?.seed ?? 1) ^ Math.imul(stage.id + 1, 0x9e3779b1) ^ Math.imul(matchNo, 0x85ebca6b)
      ^ mix(w?.mode ? w.mode.length * 131 + w.mode.charCodeAt(0) : 0);
    seed = mix(base);
    armAt = MIN_MINUTE + (seed % SPREAD);
    resetMatch();
    stepSeen = sfx.steps;
    try { rec = new TapeRecorder(ctx, tapSource); rec.start(); } catch { rec = null; }
  };
  const begin = (age: number, forceNow = false) => {
    if (played || pendingCut || play) return;
    const t0 = performance.now();
    played = true; plays++; forcedNow = forceNow; armedNow = false;
    const pan = ((seed >>> 3) & 1 ? 1 : -1) * 0.42;
    const stepAt = age >= 0 ? clamp(CLIP_SEC - age, 0.2, 4.45) : 3.2;
    const gen = ++cutGen, specSeed = seed;
    pendingCut = true;
    beginMs = performance.now() - t0;
    const deliver = (samples: Float32Array) => {
      if (gen !== cutGen || !pendingCut) return;
      pendingCut = false;
      const tb = performance.now();
      try {
        const spec: LateTapeSpec = { samples, rate: ctx.sampleRate, stepAt, seed: specSeed, pan };
        play = playLateTape(ctx, sfx.bus.mix, liveNode(), spec, ctx.currentTime + 0.02);
      } catch { play = null; }
      buildMs = performance.now() - tb;
      if (rec) { rec.stop(); rec = null; }
    };
    if (!rec) deliver(new Float32Array(Math.round(ctx.sampleRate * CLIP_SEC)));
    else rec.cut(CLIP_SEC, deliver);
  };

  /** QA only: bypasses the time gate so the natural quiet checks can be tested at once. */
  const arm = (): boolean => { if (!QA) return false; armedNow = true; return true; };
  /** QA only: plays the tape now, once, whatever the quiet checks say. */
  const force = (): boolean => {
    if (!QA || stage.mode !== 'playing' || !stage.me || stage.snap?.phase !== 'playing') return false;
    if (played || pendingCut || play) return false;
    if (!inMatch) startMatch();
    const age = lastStepAt > 0 ? ctx.currentTime - lastStepAt : -1;
    begin(age, true);
    return true;
  };

  const snapshot = () => {
    const now = ctx.currentTime;
    const phase = pendingCut ? 'cut' : !play ? (played ? 'done' : 'idle') : now < play.tapeEnd ? 'tape' : now < play.silenceEnd ? 'silence' : now < play.done ? 'recover' : 'done';
    const live = liveNode() as GainNode;
    return {
      played, plays, forced: forcedNow, armNow: armedNow, phase,
      playing: pendingCut || !!play,
      armAt, elapsed: stage.snap?.match.elapsed ?? 0,
      shotAge, hold, pocket, voiceNow, speed, walked, stepAge: lastStepAt > 0 ? now - lastStepAt : -1,
      conditions: { ...conds },
      tap: rec?.kind ?? 'none', ringSec: rec?.seconds ?? 0,
      nodes: play ? play.nodes : 0, beginMs, buildMs, liveGain: live?.gain?.value ?? 1,
      tapeEnd: play?.tapeEnd ?? -1, silenceEnd: play?.silenceEnd ?? -1, done: play?.done ?? -1,
      seed, matchNo, qa: QA,
    };
  };

  type LateFeature = Feature & {
    bench: typeof audioBench;
    force: () => boolean;
    arm: () => boolean;
    readonly state: ReturnType<typeof snapshot>;
  };

  const clear = () => { unschedule(); resetMatch(); inMatch = false; ended = false; };

  const feature: LateFeature = {
    bench: audioBench, force, arm,
    get state() { return snapshot(); },
    clear,
    end() { unschedule(); ended = true; inMatch = false; },
    event(e) {
      if (e.kind === 'shot_fx') { shotAge = 0; return; }
      if (e.kind === 'phantom_gunshots') { shotAge = 0; if (e.target === stage.id) hold = Math.max(hold, Math.max(0, e.count) * 0.2 + 2.5); return; }
      if (e.kind === 'echo' || e.kind === 'scream' || e.kind === 'radio' || e.kind === 'corporate_pa') { hold = Math.max(hold, 2.5); return; }
      if (e.kind === 'perch_drop') { hold = Math.max(hold, 1.4); return; }
      if (e.kind === 'collapse' || e.kind === 'vehicle_crash') { hold = Math.max(hold, 2); return; }
      if (e.kind === 'boss') { hold = Math.max(hold, e.what === 'ring' ? 0.4 : 1.6); return; }
      if (e.kind === 'door_hold') { if (e.cracked) hold = Math.max(hold, 1.6); return; }
      if (e.kind === 'silence') {
        if (e.target !== stage.id) return;
        if (e.seconds > 0) { pocket = Math.max(pocket, e.seconds); hold = Math.max(hold, e.seconds + 3); } else pocket = 0;
        return;
      }
      if (!('target' in e) || e.target !== stage.id) return;
      if (e.kind === 'scare') { hold = Math.max(hold, e.what === 'steps' ? 9 : 3); return; }
      if (e.kind === 'scare_cue') { hold = Math.max(hold, 3); return; }
      if (e.kind === 'lens_breath') { hold = Math.max(hold, e.wiped ? 1.2 : 3); return; }
      if (e.kind === 'window_carry') { hold = Math.max(hold, e.seconds + 1.5); return; }
      if (e.kind === 'extra_footstep') { hold = Math.max(hold, 0.9); return; }
      if (e.kind === 'grab') { hold = Math.max(hold, 2); return; }
    },
    update(dt) {
      const s = stage.snap, me = stage.me;
      const playing = stage.mode === 'playing' && !!s && s.phase === 'playing' && !!me && !ended;
      if (!playing) { if (inMatch || rec || play || pendingCut) unschedule(); inMatch = false; return; }
      if (!inMatch) startMatch();
      if (!rec && !played && !pendingCut) { try { rec = new TapeRecorder(ctx, tapSource); rec.start(); } catch { rec = null; } }
      const now = ctx.currentTime;

      shotAge = Math.min(999, shotAge + dt);
      if (hold > 0) hold = Math.max(0, hold - dt);
      if (pocket > 0) pocket = Math.max(0, pocket - dt);
      if (ScareDriver.one?.active) hold = Math.max(hold, 1.2);

      const steps = sfx.steps;
      if (steps > stepSeen) { lastStepAt = now; stepSeen = steps; } else if (steps < stepSeen) stepSeen = steps;

      speed = Math.hypot(me.v[0], me.v[2]);
      walkAcc += Math.min(speed, 8) * dt; walkT += dt;
      if (walkT >= 1) { walkT -= 1; walkI = (walkI + 1) % WINDOW; walk[walkI] = walkAcc; walkAcc = 0; }
      walked = walkAcc; for (const v of walk) walked += v;

      if (play && now >= play.done + 0.02) { play.stop(); play = null; }

      voiceNow = stage.voice.talking || s.players.some(p => p.voice > TALKS);
      if (!played && !pendingCut && !play) {
        const age = lastStepAt > 0 ? now - lastStepAt : -1;
        const free = !me.dead && !me.downed && !me.grabbed_by && me.vehicle === 0 && me.locker === 0 && me.carried_by === 0 && stage.fps.alive;
        const c: Cond = {
          time: armedNow || s.match.elapsed >= armAt,
          running: stage.sfx.running,
          scare: !ScareDriver.one?.active && hold <= 0 && pocket <= 0,
          shot: shotAge >= SHOT_QUIET,
          voice: !voiceNow,
          free, slow: speed <= SLOW, walked: walked >= WALKED,
          step: age >= STEP_LEAST && age <= STEP_MOST,
          desk: !stage.desk?.open,
        };
        conds = c;
        if (c.time && c.running && c.scare && c.shot && c.voice && c.free && c.slow && c.walked && c.step && c.desk) begin(age, false);
      }
    },
  };
  return feature;
};
