// CS19. What happens before a scare. The server says who, what and when its moment is; here it gets a run-up, because a face out of nowhere
// startles once and a face you have been waiting for startles every time. The haze stops drifting and draws in, the woods fall silent, the torch
// falters, and then one of five things happens. One of them is nothing, for a while.
// Between the scares something may stand at the edge of the haze and go back into it when it is looked at. It is a picture: nobody else has seen it.
import * as THREE from 'three';
import type { ArchetypeId, ScareWindow } from '../../../../shared/protocol';
import { ARCHETYPE_IDS } from '../../../../shared/monsters';
import { VOICES } from '../../audio/scares/registry';
import { Spot } from '../../audio/Synth';
import { stomp } from '../../audio/Throat';
import type { MonsterPose } from '../../net/MonsterPose';
import { ScareDriver } from '../scares/driver';
import type { ArchetypeBody, BodyCtx } from '../types';
import type { Make } from './types';

const QA = typeof location !== 'undefined' && new URLSearchParams(location.search).has('qa');
/** strike: at once. hush: silence, and then it. feint: silence, darkness, nothing, and it comes when you breathe out.
 *  relight: the torch goes out and comes back, and it stands there. rush: it steps out of the haze and runs. */
type Kind = 'strike' | 'hush' | 'feint' | 'relight' | 'rush';
/** These moments are startling by themselves: whatever happens must happen now. */
const NOW: readonly ScareWindow[] = ['cctv_exit', 'map_close', 'cabinet_peek', 'dark_turnaround', 'mid_reload_or_jam', 'cold_open_sting'];
/** Out of sixteen. */
const ROLL: readonly Kind[] = ['rush', 'relight', 'feint', 'rush', 'hush', 'rush', 'feint', 'relight', 'rush', 'feint', 'hush', 'rush', 'relight', 'feint', 'rush', 'strike'];
/** It is as tall as a tree and stands among them: it neither runs nor waits in front of a lens. */
const STANDS: ArchetypeId = 'widowmaker';
/** The trench has its own dead and one lamp more than anywhere else, which would compile every one of these bodies again. */
const OWN = 'redline_sector9';
/** Metres at which it may step out, nearest first refused; metres a second; metres at which the picture is its face. */
const FAR = 13, LEAST = 6.5, STALK = 1.5, RUN = 17, REACH = 1.7;
/** One in so many scares comes back a second time, while the first one still rings. */
const AGAIN = 6;
/** Seconds between two figures in the haze, and how long one of them bears being looked at. */
const COMPANY = [55, 130] as const, BEARS = 0.75;

const _d = new THREE.Vector3(), _o = new THREE.Vector3(), DOWN = { x: 0, y: -1, z: 0 }, { smoothstep, clamp } = THREE.MathUtils;

export const make: Make = stage => {
  const { forest, sfx, dread } = stage, bodies = new Map<ArchetypeId, ArchetypeBody>();
  const pose: MonsterPose = { id: -190, kind: 'hollow', x: 0, y: 0, z: 0, yaw: 0, speed: 0, state: 'stalk', state_t: 0, hp: 1, limbs: 0, target: 0, phase: 0, voice: 0 };
  const ctx: BodyCtx = { dt: 0, time: 0, eye: new THREE.Vector3(), gentle: false };
  let plan: { kind: Kind; id: ArchetypeId; seed: number; t: number; at: number; step: number; side: number } | null = null;
  /** The figure in the world, and what it is there for. */
  let body: ArchetypeBody | null = null, spot: Spot | null = null, gain: GainNode | null = null, stride = 0, seenFor = 0, stood = 0, leaving = 0;
  let after = 0, again = 0, againId: ArchetypeId = 'hollow', wait = 70, hp = 0, plays = 0, last: Kind | null = null, shot = false;

  const gone = () => { if (body) { body.root.visible = false; stage.scene.remove(body.root); body = null; } spot?.panner.disconnect(); gain?.disconnect(); spot = gain = null; seenFor = stood = leaving = stride = 0; };
  const calm = () => { forest.hold = forest.falter = forest.out = 0; };
  const drop = () => { plan = null; gone(); calm(); };
  const strike = (id: ArchetypeId, seed: number, hard = true) => { drop(); plays++; after = 1.7; dread.silence(2.4); if (seed % AGAIN === 3 && !again) { again = 1.25 + (seed >>> 5) % 9 / 10; againId = id; } ScareDriver.one?.play(id, seed, undefined, hard); };

  /** A place `least` to `most` metres off with nothing in between and ground under it, as close to `yaw` off the middle of the picture as there is. */
  const place = (yaw: number, most: number, least: number): number => {
    const phys = stage.phys, eye = stage.camera.position; if (!phys) return 0; stage.camera.getWorldDirection(_d); const middle = Math.atan2(_d.x, _d.z);
    for (const off of [0, 0.14, -0.14, 0.3, -0.3, 0.46, -0.46]) {
      const a = middle + yaw + off, dx = Math.sin(a), dz = Math.cos(a), clear = Math.min(most, phys.ray({ x: eye.x, y: eye.y - 0.35, z: eye.z }, { x: dx, y: 0, z: dz }, most + 1) - 0.9); if (clear < least) continue;
      const x = eye.x + dx * clear, z = eye.z + dz * clear, fall = phys.ray({ x, y: eye.y + 0.6, z }, DOWN, 5); if (fall >= 5 || Math.abs(eye.y + 0.6 - fall - stage.fps.feet.y) > 1.2) continue;
      pose.x = x; pose.z = z; pose.y = eye.y + 0.6 - fall; return clear;
    }
    return 0;
  };
  const appear = (id: ArchetypeId) => {
    let b = bodies.get(id); if (!b) bodies.set(id, b = stage.models[id].body()); body = b; pose.kind = id; pose.state = 'stalk'; pose.state_t = 0; b.root.visible = true; stage.scene.add(b.root); seenFor = stood = leaving = 0; face(0);
    if (sfx.running) { gain = sfx.synth.gain(1); spot = new Spot(sfx.ctx, gain, 3.5, 1.1, 60); spot.move(pose.x, pose.y + 1.5, pose.z, true); }
  };
  /** Metres to it; it always looks at the lens. */
  const face = (dt: number): number => {
    const eye = stage.camera.position, dx = eye.x - pose.x, dz = eye.z - pose.z, d = Math.hypot(dx, dz); pose.yaw = Math.atan2(dx, dz); pose.state_t += dt; ctx.dt = dt; ctx.time += dt; ctx.eye.copy(eye); ctx.gentle = stage.gentle;
    body!.root.position.set(pose.x, pose.y, pose.z); body!.root.rotation.y = pose.yaw; body!.update(pose, ctx); spot?.move(pose.x, pose.y + 1.5, pose.z); return d;
  };
  /** Towards the lens, or away from it; the ground is asked every frame, it is one ray. */
  const move = (dt: number, speed: number) => {
    const eye = stage.camera.position, dx = eye.x - pose.x, dz = eye.z - pose.z, d = Math.max(0.01, Math.hypot(dx, dz)), s = speed > 0 ? Math.min(speed * dt, d - 0.5) : speed * dt; pose.x += dx / d * s; pose.z += dz / d * s; pose.speed = Math.abs(speed);
    const fall = stage.phys!.ray({ x: pose.x, y: pose.y + 1.4, z: pose.z }, DOWN, 4); if (fall < 4) pose.y += (pose.y + 1.4 - fall - pose.y) * (1 - Math.exp(-14 * dt));
  };
  /** 1 = in the middle of the picture. */
  const looked = (): number => { stage.camera.getWorldDirection(_d); _o.set(pose.x, pose.y + 1.4, pose.z).sub(stage.camera.position).normalize(); return smoothstep(_d.dot(_o), 0.90, 0.985); };
  const tread = (dt: number, every: number) => { if (!spot || (stride -= dt) > 0) return; stride = every; stomp(sfx.synth, spot.panner); };

  const begin = (id: ArchetypeId, window: ScareWindow, seed: number, force?: Kind) => {
    let kind = force ?? (NOW.includes(window) ? 'strike' : ROLL[(seed >>> 7) % ROLL.length]); if (!force && kind === last && kind !== 'rush') kind = 'rush';
    if (kind === 'rush' && id === STANDS || stage.world?.map_id === OWN && (kind === 'rush' || kind === 'relight')) kind = 'hush';
    if (kind === 'strike') { last = kind; strike(id, seed, false); return; }
    gone(); last = kind; plan = { kind, id, seed, t: 0, at: 1.9 + (seed >>> 11) % 20 / 10, step: 0, side: seed & 4 ? 1 : -1 }; dread.silence(9);
  };
  const run = (dt: number) => {
    const p = plan!; p.t += dt; forest.hold = 1; const left = p.at - p.t;
    // The torch gives it away, a little earlier each time than one would like.
    if (p.step === 0) forest.falter = 0.85 * smoothstep(1.1 - left, 0, 1.0);
    if (p.kind === 'hush') { if (left <= 0) strike(p.id, p.seed); return; }
    if (p.step === 0) { if (left > 0) return; p.step = 1; p.t = 0; forest.out = 1; if (p.kind === 'feint') dread.scare('breath', p.side); return; }
    if (p.kind === 'feint') {
      if (p.step === 1) { if (p.t > 1.15) { p.step = 2; p.t = 0; p.at = 1.7 + (p.seed >>> 17) % 30 / 10; forest.out = forest.falter = 0; } return; }
      forest.hold = 0; if (p.t > p.at) strike(p.id, p.seed); return; // The night has gone on by now. That is the moment.
    }
    if (p.kind === 'relight') {
      if (p.step === 1) { if (p.t < 1.0) return; p.step = 2; p.t = 0; forest.falter = 0; if (p.id === STANDS || !place(0, 2.6, 1.6)) { strike(p.id, p.seed); return; } appear(p.id); pose.state = 'windup'; pose.speed = 0; forest.out = 0; return; }
      face(dt); if (p.t > 0.34) strike(p.id, p.seed); return;
    }
    // rush
    if (p.step === 1) { if (p.t < 0.45) return; if (!place(0, FAR, LEAST)) { strike(p.id, p.seed); return; } appear(p.id); p.step = 2; p.t = 0; forest.out = 0; forest.falter = 0.25; shot = false; return; }
    if (p.step === 2) {
      move(dt, STALK); const d = face(dt); seenFor += looked() * dt; tread(dt, 0.62);
      if (seenFor > 0.55 || p.t > 4.5 || d < 5 || shot) { p.step = 3; p.t = 0; pose.state = 'chase'; pose.state_t = 0; stride = 0; forest.falter = 0; if (spot) VOICES[p.id].tell(sfx.synth, spot.panner, 1); }
      return;
    }
    move(dt, RUN * smoothstep(p.t, -0.12, 0.28)); const d = face(dt); tread(dt, 0.11); if (d < REACH || p.t > 2.2) strike(p.id, p.seed);
  };
  /** Nobody asked for it. It stands where the haze ends, and goes back when it has been seen. */
  const company = (dt: number) => {
    if (body) {
      stood += dt; seenFor += looked() * dt; if (!leaving && (seenFor > BEARS || stood > 14 || shot)) leaving = shot ? 8 : 2.4;
      if (leaving) { move(dt, -leaving); leaving = Math.min(9, leaving + dt * 2.5); } else pose.speed = 0; const d = face(dt);
      if (d > 21 || d < 5 || stood > 24) { gone(); wait = COMPANY[0] + Math.random() * (COMPANY[1] - COMPANY[0]); } return;
    }
    if (stage.world?.map_id === OWN || (wait -= dt) > 0) return; wait = 4; shot = false; const side = Math.random() < 0.5 ? -1 : 1; if (!place(side * (0.75 + Math.random() * 0.35), 13.5, 9.5)) return; // just outside the picture: it was there before you turned
    const list = ARCHETYPE_IDS.filter(k => k !== STANDS && k !== 'spindle'); appear(list[Math.floor(Math.random() * list.length)]);
  };

  if (QA) Object.assign(window, { __qaAmbush: { play: (kind: Kind, id: ArchetypeId = 'hollow', seed = 7) => { drop(); begin(id, 'quiet_drift', seed, kind); }, company: () => { drop(); wait = 0; }, state: () => ({ kind: plan?.kind ?? null, step: plan?.step ?? -1, body: !!body, leaving, plays, last, wait, hold: forest.hold, at: body ? [pose.x, pose.y, pose.z] : null }) } });
  return {
    build() { drop(); after = again = 0; wait = 70 + Math.random() * 40; },
    clear() { drop(); after = again = 0; forest.close = 0; },
    event(e) {
      if (e.kind === 'shot_fx' && e.by === stage.id && body) shot = true;
      if (e.kind === 'scare_cue' && e.target === stage.id && stage.fps.alive && !plan && !again) begin(e.archetype, e.window, e.seed);
    },
    update(dt) {
      const me = stage.me; forest.close = clamp(stage.snap?.env.tension ?? 0, 0, 1);
      // Whatever is real comes first: a wound, a grip, the ground. It does not wait for its turn.
      if (!me || !stage.fps.alive || me.grabbed_by || me.hp < hp - 0.5) { hp = me?.hp ?? 0; if (plan || body) drop(); again = after = 0; calm(); return; }
      hp = me.hp;
      if (after > 0) { after -= dt; forest.falter = 0.9 * smoothstep(after, 0, 1.4); if (after <= 0) forest.falter = 0; }
      if (again > 0 && (again -= dt) <= 0) { again = 0; ScareDriver.one?.play(againId, plays * 131 + 1, undefined, true); after = 1.5; }
      if (plan) run(dt); else if (after <= 0 && !again) company(dt);
    },
  };
};
