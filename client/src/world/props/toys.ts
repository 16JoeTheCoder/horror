// What somebody has left lying about: rubber ducks, whoopee cushions, and the singing fish on the wall. All of them answer to `comic_prop`, whoever trod on them.
import * as THREE from 'three';
import type { ComicKind } from '../../../../shared/protocol';
import type { Make } from '../../horror/events/types';
import { Gear, piece, solid, type RGB } from './gear';

const YELLOW: RGB = [0.92, 0.56, 0.015], ORANGE: RGB = [0.85, 0.17, 0.01], RED: RGB = [0.62, 0.022, 0.028], BLACK: RGB = [0.008, 0.008, 0.01], GREEN: RGB = [0.10, 0.20, 0.07], BELLY: RGB = [0.52, 0.47, 0.30];
const ball = (r: number, x = 1, y = 1, z = 1, w = 18, h = 12) => new THREE.SphereGeometry(r, w, h).scale(x, y, z);
const duck = () => solid([
  { g: ball(0.075, 0.92, 0.78, 1.18), c: YELLOW, rough: 0.3, at: [0, 0.056, 0] }, { g: ball(0.047), c: YELLOW, rough: 0.3, at: [0, 0.137, 0.042] }, { g: new THREE.ConeGeometry(0.026, 0.06, 10).scale(1, 1, 0.7), c: YELLOW, rough: 0.3, at: [0, 0.088, -0.092], turn: [-0.9, 0, 0] },
  { g: ball(0.021, 1.25, 0.42, 1.2, 12, 8), c: ORANGE, rough: 0.35, at: [0, 0.129, 0.092] }, ...[1, -1].flatMap(s => [{ g: ball(0.0085, 1, 1, 0.6, 8, 6), c: BLACK, kind: 'eye' as const, at: [s * 0.021, 0.152, 0.080] as RGB }, { g: ball(0.036, 0.35, 0.7, 1.2, 10, 8), c: YELLOW, rough: 0.3, at: [s * 0.064, 0.072, -0.012] as RGB, turn: [0.3, 0, 0] as RGB }]),
]);
const cushion = () => solid([
  { g: ball(0.17, 1, 0.24, 1, 26, 10), c: RED, rough: 0.45, at: [0, 0.042, 0] }, { g: new THREE.TorusGeometry(0.163, 0.0065, 6, 30).rotateX(Math.PI / 2), c: [0.40, 0.014, 0.018], rough: 0.5, at: [0, 0.042, 0] },
  { g: new THREE.CylinderGeometry(0.016, 0.030, 0.075, 10).scale(1, 1, 0.5).rotateX(Math.PI / 2), c: RED, rough: 0.45, at: [0, 0.040, 0.195] }, { g: new THREE.TorusGeometry(0.017, 0.005, 6, 12).scale(1, 0.55, 1), c: [0.40, 0.014, 0.018], at: [0, 0.040, 0.232] },
]);
/** The plaque looks along +Z with its back on the wall; head and tail turn off it by themselves. */
const plaque = () => solid([
  { g: new THREE.CylinderGeometry(0.17, 0.17, 0.018, 28).rotateX(Math.PI / 2).scale(1.55, 0.72, 1), c: [0.105, 0.045, 0.017], kind: 'wood', at: [0, 0, 0.010] }, { g: new THREE.BoxGeometry(0.11, 0.022, 0.004), c: [0.50, 0.34, 0.09], kind: 'metal', rough: 0.35, at: [0, -0.094, 0.021] },
  { g: ball(0.058, 1.85, 1.05, 0.62), c: GREEN, rough: 0.28, at: [0, 0.004, 0.044] }, { g: ball(0.050, 1.75, 0.62, 0.60), c: BELLY, rough: 0.3, at: [0, -0.022, 0.050] }, { g: new THREE.ConeGeometry(0.045, 0.06, 4).scale(1.3, 1, 0.12), c: [0.06, 0.12, 0.05], at: [-0.005, 0.072, 0.044] },
]);
const head = () => solid([
  { g: ball(0.052, 1.15, 1, 0.72), c: GREEN, rough: 0.28, at: [0.035, 0, 0] }, { g: new THREE.TorusGeometry(0.024, 0.0085, 8, 16).scale(0.8, 1.1, 1).rotateY(Math.PI / 2 - 0.35), c: BELLY, rough: 0.35, at: [0.092, -0.006, 0.006] },
  { g: ball(0.013, 1, 1, 0.6, 10, 8), c: [0.80, 0.78, 0.70], kind: 'eye', at: [0.050, 0.022, 0.034] }, { g: ball(0.0065, 1, 1, 0.6, 8, 6), c: BLACK, kind: 'eye', at: [0.052, 0.022, 0.0415] },
]);
const tail = () => solid([{ g: ball(0.036, 1.5, 0.8, 0.5), c: GREEN, rough: 0.28, at: [-0.040, 0, 0] }, { g: new THREE.ConeGeometry(0.060, 0.085, 3).scale(1, 1, 0.13).rotateZ(-Math.PI / 2), c: [0.06, 0.12, 0.05], at: [-0.110, 0, 0] }]);

interface Toy { id: number; kind: ComicKind; node: THREE.Group; head: THREE.Object3D | null; tail: THREE.Object3D | null; /** Seconds since it was trodden on, -1 = it rests. */ t: number }
const LONG: Record<ComicKind, number> = { duck: 0.9, cushion: 2.2, fish: 3.6 };

export const make: Make = stage => {
  const gear = Gear.of(stage.scene), shapes = { duck: duck(), cushion: cushion(), fish: plaque() }, face = head(), fin = tail(); let list: Toy[] = [];
  const pose = (o: Toy) => {
    const n = o.node, t = o.t; if (t < 0 || t >= LONG[o.kind]) { o.t = -1; n.scale.setScalar(1); if (o.head) o.head.rotation.y = 0; if (o.tail) o.tail.rotation.y = 0; return; }
    if (o.kind === 'duck') { const k = 1 - 0.62 * Math.exp(-t * 6.5) * Math.cos(t * 26), w = 1 / Math.sqrt(k); n.scale.set(w, k, w); }
    // The air goes out in jerks and comes back slowly.
    else if (o.kind === 'cushion') { const out = Math.exp(-t * 5), k = t < 0.95 ? 0.34 + 0.66 * out + 0.07 * Math.sin(t * 74) * (1 - out) : 0.34 + 0.66 * THREE.MathUtils.smoothstep(t, 0.95, 2.2), w = 1 + 0.16 * (1 - k); n.scale.set(w, k, w); }
    else { const on = Math.min(1, t * 6) * Math.min(1, (LONG.fish - t) * 3), beat = Math.max(0, Math.sin(t * 13)); o.head!.rotation.y = -on * (0.55 + 0.35 * beat); o.tail!.rotation.y = on * 0.75 * Math.max(0, Math.sin(t * 13 + 2.4)); }
  };
  return {
    build(w) {
      for (const o of list) o.node.removeFromParent(); list = [];
      for (const i of w.interacts) {
        if (i.kind !== 'duck' && i.kind !== 'cushion' && i.kind !== 'fish') continue; const n = gear.add(new THREE.Group()), o: Toy = { id: i.id, kind: i.kind, node: n, head: null, tail: null, t: -1 }; n.add(piece(shapes[i.kind])); n.position.fromArray(i.p); n.rotation.y = i.yaw;
        if (i.kind === 'fish') { n.add(o.head = piece(face), o.tail = piece(fin)); o.head.position.set(0.085, 0.004, 0.046); o.tail.position.set(-0.085, 0.004, 0.044); } list.push(o);
      }
    },
    clear() { for (const o of list) { o.t = -1; o.node.visible = false; } gear.sleep(); },
    event(e) { if (e.kind !== 'comic_prop') return; const o = list.find(o => o.id === e.id); if (o) o.t = 0; },
    update(dt) { for (const o of list) { if (!o.node.visible) { o.node.visible = true; pose(o); } if (o.t >= 0) { o.t += dt; pose(o); } } gear.tick(); },
  };
};
