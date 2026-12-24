// Every posture of the horde baked once from the rig's clips into rows of bone matrices: 5 bodies x 8 movements x 24 frames.
import type * as THREE from 'three';
import { ROW, Skeleton } from './skeleton';

export const FRAMES = 24;
export const ANIM = { idle: 0, walk: 1, run: 2, sprint: 3, crawl: 4, lunge: 5, flinch: 6, tumble: 7 } as const;
const ANIMS = 8, BODIES = 5;
/** Looks: trench corpse, spelunker, strangler, gas mask, turned. */
const HUNCH = [0.2, 0.46, 0.24, 0.08, 0.12];
export const animRow = (look: number, anim: number, frame: number) => (look * ANIMS + anim) * FRAMES + frame;
/** Ground covered by one cycle per second of clip, so that the feet stay put (Avatar.ts has the clip speeds). */
export const CLIP_SPEED = [0, 1.3, 3.6, 4.2, 1.6];

const TAU = Math.PI * 2, pulse = (p: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
/** A head that snaps: still, then somewhere else. */
const twitch = (p: number, k: number) => Math.max(0, Math.sin(p * TAU + k)) ** 12;

export function pose(s: Skeleton, clips: Record<string, THREE.AnimationClip>, look: number, anim: number, p: number) {
  const h = HUNCH[look], w = Math.sin(p * TAU), c = Math.cos(p * TAU); s.rest();
  const arm = (side: 'l' | 'r', x: number, spread: number, elbow: number, wrist = -0.3) => { const k = side === 'l' ? 1 : -1; s.set(`upperArm_${side}`, x, 0, spread * k); s.set(`forearm_${side}`, elbow); s.set(`hand_${side}`, wrist); };
  const trunk = (lean: number, sway: number, twist: number) => { s.set('spine_01', lean * 0.45, twist * 0.4, sway * 0.4); s.set('spine_02', lean * 0.55, twist * 0.6, sway * 0.6); };
  const face = (x: number, y: number, z: number, jaw: number) => { s.set('neck', x * 0.4, y * 0.4, z * 0.4); s.set('head', x * 0.6, y * 0.6, z * 0.6); s.set('jaw', jaw); };
  const tilt = look === 4 ? 0.6 : 0;
  if (anim === ANIM.idle) {
    s.clip(clips['idle'], p); trunk(h + 0.05 + 0.03 * w, 0.05 * Math.sin(p * TAU + 1), 0.06 * w);
    arm('l', -0.25 - h, 0.12, -0.35 - 0.1 * w, -0.5); arm('r', -0.1 - h * 0.6, 0.08, -0.2); face(-h * 0.7 + 0.12 * twitch(p, 1), 0.7 * twitch(p, 0) - 0.5 * twitch(p, 2.5), tilt + 0.35 * twitch(p, 4), 0.18 + 0.2 * twitch(p, 3));
  } else if (anim === ANIM.walk) {
    s.clip(clips['walk'], p); trunk(h + 0.2, 0.1 * w, 0.12 * c);
    arm('l', -0.8 + 0.2 * w, 0.18, -0.55, -0.6); arm('r', -0.45 - 0.2 * w, 0.12, -0.3); face(-h - 0.1 + 0.06 * w, 0.2 * Math.sin(p * TAU + 2), tilt + 0.15 * w, 0.22 + 0.08 * c);
  } else if (anim === ANIM.run) {
    s.clip(clips['run'], p); trunk(h + 0.36 + 0.05 * Math.cos(p * TAU * 2), 0.08 * w, 0.2 * w);
    arm('l', -1.35 + 0.45 * w, 0.2, -0.5 - 0.25 * c, -0.5); arm('r', -0.55 - 0.9 * w, 0.22, -1.1 + 0.3 * c); face(-h - 0.34, 0.1 * w, tilt + 0.1 * c, 0.34 + 0.14 * c);
  } else if (anim === ANIM.sprint) {
    s.clip(clips['run'], p); for (const side of ['l', 'r'] as const) s.turn(`thigh_${side}`, (side === 'l' ? -0.14 : 0.14) * w - 0.12);
    trunk(h + 0.62 + 0.08 * Math.cos(p * TAU * 2), 0.14 * w, 0.3 * w);
    arm('l', -1.7 + 1.1 * w, 0.5 + 0.2 * c, -0.35, -0.7); arm('r', -1.7 - 1.1 * w, 0.5 - 0.2 * c, -0.35, -0.7); face(-h - 0.62, 0.16 * w, tilt + 0.22 * w, 0.6 + 0.16 * c);
  } else if (anim === ANIM.crawl) {
    s.nodes['hips'].position.set(0, 0.2 + 0.04 * Math.abs(w), 0); s.set('hips', 1.4, 0.16 * w, 0.14 * c); trunk(-0.34 - 0.08 * c, 0.1 * w, -0.24 * w);
    arm('l', -2.25 - 0.7 * w, 0.5 - 0.15 * c, -0.5 - 0.6 * Math.max(0, -c), 0.4); arm('r', -2.25 + 0.7 * w, 0.5 + 0.15 * c, -0.5 - 0.6 * Math.max(0, c), 0.4);
    face(-1.15 + 0.1 * w, 0.18 * c, tilt + 0.12 * w, 0.45 + 0.25 * Math.max(0, w));
    for (const [side, k] of [['l', 1], ['r', -1]] as const) { s.set(`thigh_${side}`, 0.08, 0, 0.12 * k + 0.08 * w); s.set(`shin_${side}`, 0.15 + 0.25 * Math.max(0, k * w)); s.set(`foot_${side}`, 0.6); }
  } else if (anim === ANIM.lunge) {
    const go = Math.min(1, p * 2.6), back = Math.max(0, (p - 0.75) * 4), k = go * (1 - back * 0.5); s.clip(clips['idle'], 0);
    s.nodes['hips'].position.z += 0.3 * k; s.nodes['hips'].position.y -= 0.08 * k; trunk(h + 0.55 * k, 0.1 * pulse(p * 2), 0);
    arm('l', -1.75 * go, 0.45 - 0.5 * go, -0.15 - 0.6 * back, -0.5); arm('r', -1.65 * go, 0.45 - 0.5 * go, -0.25 - 0.6 * back, -0.5); face(-h - 0.4 * k, 0, tilt + 0.3 * pulse(p * 1.5), 0.85 * go * (0.6 + 0.4 * Math.abs(Math.cos(p * 19))));
    s.set('thigh_l', -0.6 * k); s.set('shin_l', 0.5 * k); s.set('thigh_r', 0.5 * k); s.set('shin_r', 0.35 * k);
  } else if (anim === ANIM.flinch) {
    const k = pulse(Math.min(1, p * 1.25)); s.clip(clips['idle'], 0); trunk(h - 0.55 * k, 0.2 * k, 0.45 * k);
    arm('l', -0.4 - 0.5 * k, 0.15 + 0.8 * k, -0.6 * k); arm('r', -0.2 + 0.4 * k, 0.1 + 0.5 * k, -0.4 * k); face(-0.75 * k, 0.5 * k, tilt + 0.3 * k, 0.5 * k); s.set('thigh_r', 0.3 * k); s.set('shin_r', 0.4 * k);
  } else {
    const k = pulse(p); s.clip(clips['idle'], 0); s.nodes['hips'].position.y -= 0.34 * k; s.nodes['hips'].position.z -= 0.18 * k; trunk(h - 0.85 * k, 0.3 * k, -0.3 * k);
    arm('l', -1.4 * k, 0.2 + 1.3 * k, -0.7 * k); arm('r', -2.0 * k, 0.2 + 0.9 * k, -0.4 * k); face(-0.5 * k, 0, tilt - 0.3 * k, 0.6 * k);
    s.set('thigh_l', -1.0 * k); s.set('shin_l', 1.5 * k); s.set('thigh_r', -0.3 * k); s.set('shin_r', 1.0 * k);
  }
  s.turn('hose', 0.5 * Math.sin(p * TAU * 2) * (anim >= ANIM.run ? 1 : 0.2) - 0.1, 0, 0.6 * w * (anim >= ANIM.run ? 1 : 0.2));
}

export function bake(clips: readonly THREE.AnimationClip[]): Float32Array {
  const by = Object.fromEntries(clips.map(c => [c.name, c])), s = new Skeleton(), out = new Float32Array(BODIES * ANIMS * FRAMES * ROW);
  for (let b = 0; b < BODIES; b++) for (let a = 0; a < ANIMS; a++) for (let f = 0; f < FRAMES; f++) { pose(s, by, b, a, f / (a >= ANIM.lunge ? FRAMES - 1 : FRAMES)); s.write(out, animRow(b, a, f)); }
  return out;
}
