// Past the window, slowly, goes something tall with one of you in its arms. It does not look in.
import * as THREE from 'three';
import type { MonsterPose } from '../../net/MonsterPose';
import { reach } from '../../assets/monsters/confessor/kit';
import { Gear } from '../../world/props/gear';
import type { ArchetypeBody, BodyCtx } from '../types';
import type { Make } from './types';

/** Height of the forearms, how far before the chest they are, and how the dead lie on them: [bone, x, z], radians, the face to the sky. */
const ARMS = 1.26, AHEAD = 0.47;
const LIMP: readonly (readonly [string, number, number])[] = [['spine_01', -0.10, 0], ['spine_02', -0.16, 0], ['neck', -0.42, 0.10], ['head', -0.62, 0.22], ['upperArm_r', 1.42, 0.10], ['forearm_r', 0.10, 0], ['upperArm_l', 0.30, -0.12], ['forearm_l', -0.75, 0], ['thigh_l', -0.62, 0.03], ['thigh_r', -0.50, -0.04], ['shin_l', 1.72, 0], ['shin_r', 1.55, 0], ['foot_l', 0.35, 0], ['foot_r', 0.45, 0]];
const REST = /^(root|hips|spine_|neck$|head$|clavicle_|upperArm_|forearm_|hand_|thigh_|shin_|foot_)/;

export const make: Make = stage => {
  const gear = Gear.of(stage.scene), friends = new Map<number, THREE.Group>(), from = new THREE.Vector3(), to = new THREE.Vector3(), a = new THREE.Vector3(), out = new THREE.Vector3(), x = new THREE.Vector3(), z = new THREE.Vector3(), m = new THREE.Matrix4();
  const ctx: BodyCtx = { dt: 0, time: 0, eye: new THREE.Vector3(), gentle: false }, pose: MonsterPose = { id: -99, kind: 'confessor', x: 0, y: 0, z: 0, yaw: 0, speed: 0, state: 'stalk', state_t: 0, hp: 1, limbs: 0, target: 0, phase: 0, voice: 0 };
  let body: ArchetypeBody | null = null, dead: THREE.Group | null = null, t = -1, sec = 1, bones: Record<string, THREE.Object3D> = {};
  /** The figure of a friend, once: limp, on its back, its middle in the origin and its head towards +X. */
  const friend = (char: number) => {
    let g = friends.get(char); if (g) return g; g = gear.add(new THREE.Group()); const { root, ctrl } = stage.assets.spawn(char); root.traverse(o => { if (REST.test(o.name) && !(o as THREE.Mesh).isMesh) o.quaternion.identity(); }); ctrl.bones.hips?.position.set(0, 0.94, 0);
    for (const [n, rx, rz] of LIMP) ctrl.bones[n]?.rotation.set(rx, 0, rz); root.matrixAutoUpdate = false; root.matrix.makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)).setPosition(-1.02, 0, 0); g.add(root); friends.set(char, g); return g;
  };
  const stop = () => { t = -1; if (body) body.root.visible = false; if (dead) dead.visible = false; dead = null; };
  return {
    clear() { stop(); gear.sleep(); },
    // Whoever dies is made ready then, not in the moment in which they come past.
    snapshot(s) { if (s.phase === 'playing' && t < 0) for (const p of s.players) if (p.dead && p.id !== stage.id && !friends.has(p.char_id)) { friend(p.char_id); break; } },
    event(e) {
      if (e.kind !== 'window_carry' || e.target !== stage.id || stage.mode !== 'playing') return; stop(); from.fromArray(e.from); to.fromArray(e.to); sec = Math.max(0.5, e.seconds); if (from.distanceToSquared(to) < 0.01) return;
      const all = stage.snap?.players, who = all?.find(p => p.dead && p.id !== stage.id) ?? all?.find(p => p.id !== stage.id); if (!body) { body = stage.models.confessor.body(); stage.scene.add(body.root); body.root.traverse(o => { bones[o.name] ??= o; }); }
      if (who) { dead = friend(who.char_id); dead.visible = true; } body.root.visible = true; t = 0;
    },
    update(dt) {
      gear.tick(); if (t < 0 || !body) return; if ((t += dt) >= sec) { stop(); return; } const k = t / sec, yaw = Math.atan2(to.x - from.x, to.z - from.z), r = body.root;
      r.position.lerpVectors(from, to, k); r.rotation.set(0, yaw, 0); pose.x = r.position.x; pose.y = r.position.y; pose.z = r.position.z; pose.yaw = yaw; pose.speed = from.distanceTo(to) / sec; pose.state_t = t;
      ctx.dt = dt; ctx.time += dt; ctx.eye.copy(stage.camera.position); ctx.gentle = stage.gentle; body.update(pose, ctx);
      // Its arms under a back and under two knees; it bows its head over what it has.
      bones.neck?.rotateX(0.20); bones.head?.rotateX(0.26); r.updateMatrixWorld(true); z.set(Math.sin(yaw), 0, Math.cos(yaw)); x.set(z.z, 0, -z.x); const rock = 0.018 * Math.sin(t * 2.1), high = ARMS + 0.012 * Math.sin(t * 1.3);
      for (const [s, q] of [['L', 1], ['R', -1]] as const) { a.copy(r.position).addScaledVector(x, q * 0.30).addScaledVector(z, AHEAD + 0.12); a.y += high - 0.09; out.copy(x).multiplyScalar(q * 0.8); out.y = -0.7; if (bones[`arm${s}`] && bones[`fore${s}`] && bones[`hand${s}`]) reach(bones[`arm${s}`], bones[`fore${s}`], bones[`hand${s}`], a, out); }
      if (dead) { m.makeRotationY(yaw + rock); dead.position.copy(r.position).addScaledVector(z, AHEAD); dead.position.y += high; dead.quaternion.setFromRotationMatrix(m); dead.rotateZ(rock * 1.5); }
    },
  };
};
