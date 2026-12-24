// A wire across a doorway with three cans on it. G strings it, whatever comes through takes it down.
import * as THREE from 'three';
import { CARRY_RANGE, WIRE_SPAN } from '../../../../shared/constants';
import type { Vec3, WireSnap } from '../../../../shared/protocol';
import type { Make } from '../../horror/events/types';
import { settings } from '../../ui/Settings';
import { wall } from './chalk';
import { Gear, Hint, handsFree, piece, solid } from './gear';

/** Metres above the floor, narrowest and how much wider it has to be on one side of a doorway; where the feet may stand off the line. */
const SHIN = 0.35, LEAST = 0.66, WIDER = 0.35, STEPS = [0, 0.3, 0.6, 0.9, -0.3], TURNS = [0, 0.3, -0.3, 0.6, -0.6];
/** Where the cans hang, 0..1; how far the wire sags; length of the flight of a can that was torn off. */
const HANG = [0.24, 0.5, 0.76], SAG = 0.03, FLY = 3.2, G = 12;
/** Bits of PlayerSnap.limbs that take a leg away. */
const LEGS = 0b1_1110_0000;
interface Line { id: number; root: THREE.Group; halves: THREE.Mesh[]; cans: THREE.Mesh[]; run: number; gone: boolean; phase: number }
interface Loose { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; floor: number; t: number }

export const make: Make = stage => {
  const gear = Gear.of(stage.scene), hint = new Hint(stage.ui, 'wire-hint');
  const cord = solid([{ g: new THREE.CylinderGeometry(0.0032, 0.0032, 1, 5, 1).rotateZ(Math.PI / 2).translate(0.5, 0, 0), c: [0.42, 0.43, 0.45], kind: 'plain', rough: 0.3 }]);
  const can = (label: readonly [number, number, number]) => solid([
    { g: new THREE.CylinderGeometry(0.0018, 0.0018, 0.07, 4), c: [0.35, 0.33, 0.28], at: [0, -0.035, 0] }, { g: new THREE.CylinderGeometry(0.036, 0.036, 0.105, 16, 1, true), c: [0.50, 0.52, 0.54], kind: 'metal', rough: 0.3, at: [0, -0.122, 0] },
    { g: new THREE.CylinderGeometry(0.0368, 0.0368, 0.066, 16, 1, true), c: label, rough: 0.6, at: [0, -0.122, 0] }, { g: new THREE.CircleGeometry(0.035, 16).rotateX(-Math.PI / 2), c: [0.42, 0.44, 0.46], kind: 'metal', rough: 0.3, at: [0, -0.071, 0] }, ...[-0.0695, -0.1745].map(y => ({ g: new THREE.TorusGeometry(0.0362, 0.0022, 5, 16).rotateX(Math.PI / 2), c: [0.55, 0.57, 0.6] as const, kind: 'metal' as const, at: [0, y, 0] as const })),
  ]), tins = [can([0.46, 0.030, 0.020]), can([0.55, 0.50, 0.38]), can([0.05, 0.17, 0.08])];
  const lines = new Map<number, Line>(), spare: Line[] = [], loose: Loose[] = Array.from({ length: 9 }, (_, i) => ({ m: gear.add(piece(tins[i % 3])), v: new THREE.Vector3(), w: new THREE.Vector3(), floor: 0, t: 9 }));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), mid = new THREE.Vector3(), d = new THREE.Vector3(), eye = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0); let run = 0, time = 0, look = 0, next = 0;
  const line = (): Line => { const o = spare.pop(); if (o) return o; const root = gear.add(new THREE.Group()), halves = [piece(cord), piece(cord)], cans = tins.map(piece); root.add(...halves, ...cans); return { id: 0, root, halves, cans, run: 0, gone: false, phase: 0 }; };
  const string = (o: Line, w: WireSnap) => {
    a.fromArray(w.a); b.fromArray(w.b); mid.copy(a).add(b).multiplyScalar(0.5); mid.y -= SAG; o.root.visible = true; o.gone = false; o.phase = w.id * 1.7; const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    for (const [h, p, q] of [[o.halves[0], a, mid], [o.halves[1], mid, b]] as const) { d.subVectors(q, p); h.position.copy(p); h.scale.set(d.length(), 1, 1); h.quaternion.setFromUnitVectors(X, d.normalize()); }
    o.cans.forEach((c, i) => { const k = HANG[i], s = 1 - Math.abs(k * 2 - 1); c.position.lerpVectors(a, b, k); c.position.y -= SAG * s; c.rotation.set(0, yaw, 0, 'YXZ'); });
  };
  const tear = (p: THREE.Vector3, floor: number) => { const o = loose[next = (next + 1) % loose.length]; o.m.visible = true; o.m.position.copy(p); o.floor = floor; o.t = 0; const turn = Math.random() * 6.283, s = 1.2 + Math.random() * 2; o.v.set(Math.cos(turn) * s, 1.6 + Math.random() * 2.2, Math.sin(turn) * s); o.w.set(Math.random() * 24 - 12, Math.random() * 12 - 6, Math.random() * 24 - 12); };
  /** Metres of room across `yaw` at a place, NaN = it goes on too far. */
  const room = (x: number, y: number, z: number, sx: number, sz: number, max: number) => { eye.set(x, y, z); const l = wall(stage, eye, sx, 0, sz, max), r = wall(stage, eye, -sx, 0, -sz, max); return !l || !r || l.n.x * sx + l.n.z * sz > -0.75 || r.n.x * -sx + r.n.z * -sz > -0.75 ? NaN : l.d + r.d; };
  /** The posts of the doorway before these feet. */
  const posts = (): [Vec3, Vec3] | null => {
    const f = stage.fps.pred!.cur, y = f.y + SHIN; let best = WIRE_SPAN + 1e-3, at: [Vec3, Vec3] | null = null;
    for (const turn of TURNS) {
      const yaw = stage.input.yaw + turn, fx = Math.sin(yaw), fz = Math.cos(yaw), sx = fz, sz = -fx;
      for (const s of STEPS) {
        const x = f.x + fx * s, z = f.z + fz * s; eye.set(f.x, y, f.z); if (s && stage.phys!.walled(eye, fx * s, 0, fz * s)) continue;
        const span = room(x, y, z, sx, sz, WIRE_SPAN); if (!(span >= LEAST && span < best - 0.02)) continue;
        // A corridor is not a doorway: on one side of it at least there has to be more room.
        const wide = (k: number) => !(room(x + fx * k, y, z + fz * k, sx, sz, WIRE_SPAN + 2) < span + WIDER); const opens = (k: number) => !stage.phys!.walled(eye.set(x, y, z), fx * k, 0, fz * k) && wide(k); if (!opens(0.7) && !opens(-0.7)) continue; eye.set(x, y, z);
        const l = wall(stage, eye, sx, 0, sz, WIRE_SPAN)!.d - 0.01, r = wall(stage, eye, -sx, 0, -sz, WIRE_SPAN)!.d - 0.01; best = span; at = [[x + sx * l, y, z + sz * l], [x - sx * r, y, z - sz * r]];
      }
    }
    return at;
  };
  const able = () => { const m = stage.me; return !!m && m.wires > 0 && handsFree(stage) && !!stage.phys && stage.fps.pred!.cur.grounded; };
  const somebody = () => { const m = stage.me!, all = stage.snap?.players; return !!all && all.some(p => p.id !== m.id && p.connected && !p.dead && !p.carried_by && !p.vehicle && !p.locker && !p.grabbed_by && (p.downed || (p.limbs & LEGS) !== 0) && Math.hypot(p.p[0] - m.p[0], p.p[1] - m.p[1], p.p[2] - m.p[2]) <= CARRY_RANGE + 0.3); };
  /** Is there one already? */
  const strung = (p: readonly [Vec3, Vec3]) => { const x = (p[0][0] + p[1][0]) / 2, z = (p[0][2] + p[1][2]) / 2; for (const o of lines.values()) if (!o.gone && Math.hypot(o.cans[1].position.x - x, o.cans[1].position.z - z) < 0.6 && Math.abs(o.cans[1].position.y - p[0][1]) < 1) return true; return false; };
  return {
    clear() { for (const o of lines.values()) { o.root.visible = false; spare.push(o); } lines.clear(); for (const o of loose) { o.m.visible = false; o.t = 9; } hint.hide(); gear.sleep(); },
    snapshot(s) {
      if (!s.wires || s.phase !== 'playing') return; run++; for (const w of s.wires) { let o = lines.get(w.id); if (!o) { o = line(); o.id = w.id; lines.set(w.id, o); string(o, w); } o.run = run; }
      for (const o of lines.values()) if (o.run !== run) { o.root.visible = false; lines.delete(o.id); spare.push(o); }
    },
    event(e) {
      if (e.kind !== 'wire' || e.what !== 'snap' || stage.mode !== 'playing') return; const o = lines.get(e.id);
      if (o && !o.gone) { o.gone = true; o.root.visible = false; for (const c of o.cans) tear(c.position, c.position.y - SHIN + SAG); } else if (!o) for (let i = -1; i < 2; i++) tear(eye.set(e.p[0] + i * 0.2, e.p[1], e.p[2]), e.p[1] - SHIN);
    },
    key(code) { if (code !== 'KeyG' || !able() || somebody()) return false; const p = posts(); if (!p || strung(p)) return false; stage.input.take('KeyG'); stage.send({ type: 'Tripwire', a: p[0], b: p[1] }); look = 1.5; hint.hide(); return true; },
    update(dt) {
      time += dt; hint.update(dt);
      // Whoever stands still in a doorway is told, three times a second and no more: it takes some rays.
      if ((look -= dt) <= 0) { look = 0.33; const m = stage.me; if (able() && Math.hypot(m!.v[0], m!.v[2]) < 0.5 && !somebody()) { const p = posts(); if (p && !strung(p)) hint.say(`${settings.keyName('KeyG')}  STRING THE CANS`, 0.5); } }
      const c = stage.camera.position; for (const o of lines.values()) if (!o.gone && o.cans[1].position.distanceToSquared(c) < 600) for (let i = 0; i < 3; i++) o.cans[i].rotation.x = 0.09 * Math.sin(time * 1.9 + o.phase + i * 1.3) + 0.03 * Math.sin(time * 4.3 + i * 2.1);
      for (const o of loose) {
        if (o.t >= FLY) continue; if ((o.t += dt) >= FLY) { o.m.visible = false; continue; } const p = o.m.position; o.v.y -= G * dt; p.addScaledVector(o.v, dt); o.m.rotation.x += o.w.x * dt; o.m.rotation.y += o.w.y * dt; o.m.rotation.z += o.w.z * dt;
        // The can hangs below its own origin: near enough, it lands when its middle is a radius above the floor.
        d.set(0, -0.122, 0).applyQuaternion(o.m.quaternion); if (p.y + d.y < o.floor + 0.04 && o.v.y < 0) { p.y = o.floor + 0.04 - d.y; o.v.y = o.v.y < -0.8 ? -o.v.y * 0.42 : 0; o.v.x *= 0.62; o.v.z *= 0.62; o.w.multiplyScalar(o.v.y ? 0.6 : 0.85); }
        if (o.t > FLY - 0.4) o.m.scale.setScalar((FLY - o.t) / 0.4); else o.m.scale.setScalar(1);
      }
      gear.tick();
    },
  };
};
