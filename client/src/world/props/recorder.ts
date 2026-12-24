// The cassette recorder: where it lies to be found, and where somebody has thrown it. In the hand it belongs to fps/Hands.ts, what is on it to tools/tape_recorder.ts.
import * as THREE from 'three';
import type { Make } from '../../horror/events/types';
import { Gear, piece, solid } from './gear';

/** 17 cm wide, the speaker looks along +Z, the middle is the origin. */
export const recorderShape = () => solid([
  { g: new THREE.BoxGeometry(0.17, 0.098, 0.040), c: [0.050, 0.052, 0.056], kind: 'gunpaint', rough: 0.5 }, { g: new THREE.BoxGeometry(0.158, 0.086, 0.004), c: [0.30, 0.31, 0.32], kind: 'metal', rough: 0.4, at: [0, 0, 0.0205] },
  { g: new THREE.CylinderGeometry(0.030, 0.030, 0.006, 22).rotateX(Math.PI / 2), c: [0.018, 0.018, 0.02], at: [-0.045, 0.004, 0.022] }, ...[0.010, 0.019, 0.027].map(r => ({ g: new THREE.TorusGeometry(r, 0.0014, 5, 22), c: [0.24, 0.24, 0.25] as const, kind: 'metal' as const, at: [-0.045, 0.004, 0.0255] as const })),
  { g: new THREE.BoxGeometry(0.078, 0.046, 0.004), c: [0.020, 0.018, 0.016], kind: 'eye', at: [0.034, 0.012, 0.0225] }, { g: new THREE.BoxGeometry(0.070, 0.014, 0.002), c: [0.62, 0.57, 0.42], at: [0.034, 0.024, 0.0245] }, ...[0.018, 0.050].map(x => ({ g: new THREE.TorusGeometry(0.0072, 0.0028, 6, 14), c: [0.70, 0.68, 0.60] as const, at: [x, 0.006, 0.0245] as const })),
  ...[0, 1, 2, 3, 4].map(i => ({ g: new THREE.BoxGeometry(0.0125, 0.010, 0.012), c: (i ? [0.13, 0.13, 0.135] : [0.55, 0.018, 0.014]) as [number, number, number], rough: 0.4, at: [0.004 + i * 0.015, -0.030, 0.024] as const })), { g: new THREE.TorusGeometry(0.052, 0.0048, 6, 18, Math.PI).scale(1.25, 0.62, 1), c: [0.10, 0.10, 0.105], kind: 'metal', at: [0, 0.047, -0.006] },
]);
export const ledShape = () => solid([{ g: new THREE.SphereGeometry(0.0052, 10, 8), c: [1, 0.03, 0.02], kind: 'glow', at: [-0.070, 0.034, 0.0235] }]);

export const make: Make = stage => {
  const gear = Gear.of(stage.scene), body = recorderShape(), led = ledShape(), c = new THREE.Color(); interface One { root: THREE.Group; led: THREE.Mesh; run: number; id: number; thrown: boolean; was: THREE.Vector3; to: THREE.Vector3; still: number }
  const all = new Map<string, One>(), spare: One[] = []; let run = 0, time = 0;
  const take = (key: string, id: number, thrown: boolean, p: readonly number[]) => {
    let o = all.get(key); if (!o) { o = spare.pop(); if (!o) { const root = gear.add(new THREE.Group()), l = piece(led); root.add(piece(body), l); o = { root, led: l, run: 0, id: 0, thrown, was: new THREE.Vector3(), to: new THREE.Vector3(), still: 0 }; } o.id = id; o.thrown = thrown; o.still = 0; o.to.fromArray(p); o.root.position.copy(o.to); o.root.visible = true; all.set(key, o); }
    // On its back with the speaker up, larger than it is while nobody has found it.
    o.was.copy(o.to); o.to.fromArray(p); o.root.scale.setScalar(thrown ? 1.15 : 1.3); if (!thrown) { o.root.rotation.set(-Math.PI / 2 + 0.05, 0, id * 2.4); o.root.position.set(p[0], p[1] + 0.028, p[2]); } return o;
  };
  const drop = (key: string, o: One) => { o.root.visible = false; all.delete(key); spare.push(o); };
  return {
    clear() { for (const [k, o] of all) drop(k, o); gear.sleep(); },
    snapshot(s) {
      if (s.phase !== 'playing') return; run++; for (const t of s.tapes) take(`t${t.id}`, t.id, true, t.p).run = run; if (s.pickups) for (const p of s.pickups) if (p.kind === 'recorder') take(`p${p.id}`, p.id, false, p.p).run = run;
      for (const [k, o] of all) if (o.run !== run && (o.thrown || s.pickups)) drop(k, o);
    },
    update(dt) {
      time += dt; for (const o of all.values()) {
        if (o.thrown) {
          const p = o.root.position, far = p.distanceTo(o.to); if (far > 3) p.copy(o.to); else p.lerp(o.to, 1 - Math.exp(-16 * dt)); const flies = o.was.distanceToSquared(o.to) > 2e-4; o.still = flies ? 0 : o.still + dt;
          if (o.still < 0.12) { o.root.rotation.x += 9 * dt; o.root.rotation.z += 5 * dt; }
          else { const k = 1 - Math.exp(-14 * dt), r = o.root.rotation; r.x += (Math.round((r.x + Math.PI / 2) / (2 * Math.PI)) * 2 * Math.PI - Math.PI / 2 - r.x) * k; r.y *= 1 - k; p.y += Math.max(0, 0.03 - (p.y - o.to.y)) * k + 0.0012 * Math.sin(time * 61); } // it buzzes on the floor while it talks
        }
        gear.tint(o.led, c.setScalar(o.thrown ? 1.5 : time % 1.6 < 0.22 ? 1.8 : 0.05));
      }
      gear.tick();
    },
  };
};
