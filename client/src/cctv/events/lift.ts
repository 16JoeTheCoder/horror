// The lift in the hall. Nobody called it. Its lamps climb from B1 to the hub, the doors slide, and there is a crate in it, or a bag that is not still, or somebody.
import * as THREE from 'three';
import type { LiftLoad } from '../../../../shared/protocol';
import type { Make } from '../../horror/events/types';
import { judeMaterial } from '../../textures/kit';
import { Mold } from '../../world/Mold';
import { at, BLACK, CHROME, DARK_STEEL, IRON, L, lathe, lit, OLD, times, V } from '../../world/jude/make';
import type { Plan } from '../../world/jude/plan';
import { shine } from '../../world/jude/Site';
import { baked, plain, planOf, type Part } from '../ward';

/** The cage: half its width, height, depth. The landmark is the middle of its sill, +Z looks into the hall. */
const HALF = 1.2, TALL = 2.4, DEEP = 1.6;
const PAINT = L('metal', 0.34, 0.37, 0.33, 0.2), CAGE = L('metal', 0.40, 0.38, 0.34, 0.1), BAG = L('canvas', 0.10, 0.105, 0.11, 0.6), WOOD = L('timber', 0.55, 0.42, 0.27), AMBER = lit(2, 1.5, 1, 0.56, 0.16);
/** Strokes on a grid three wide and five high: x, y, width, height. */
const GLYPH: Record<string, readonly (readonly [number, number, number, number])[]> = {
  B: [[-1, 0, 0.5, 5], [0, 2.25, 1.8, 0.5], [0, 0, 1.8, 0.5], [0, -2.25, 1.8, 0.5], [1, 1.1, 0.5, 1.8], [1, -1.1, 0.5, 1.8]], 1: [[0, 0, 0.5, 5]], G: [[-1, 0, 0.5, 5], [0.2, 2.25, 2, 0.5], [0.2, -2.25, 2, 0.5], [1, -1.1, 0.5, 2.4], [0.6, 0, 1.2, 0.5]],
  H: [[-1, 0, 0.5, 5], [1, 0, 0.5, 5], [0, 0, 1.6, 0.5]], U: [[-1, 0, 0.5, 5], [1, 0, 0.5, 5], [0, -2.25, 1.6, 0.5]],
};
const FLOORS = ['B1', 'G', 'HUB'];
/** How far up each floor is, as `lift_way` counts. */
const STOP = [0.4, 0.95];

function cage(m: Mold) {
  const z = -DEEP / 2, o = { cut: 0.6 }; m.box(at(0, 0.0, z), HALF, 0.02, DEEP / 2, DARK_STEEL, o); m.box(at(0, TALL, z), HALF, 0.02, DEEP / 2, times(CAGE, 0.6), o); m.box(at(0, TALL / 2, -DEEP), HALF, TALL / 2, 0.02, CAGE, o); for (const s of [-1, 1]) m.box(at(s * HALF, TALL / 2, z), 0.02, TALL / 2, DEEP / 2, CAGE, o);
  for (let i = -5; i <= 5; i++) m.box(at(i * 0.21, TALL / 2, -DEEP + 0.03), 0.012, TALL / 2, 0.012, IRON); m.box(at(0, 0.95, -DEEP + 0.07), HALF - 0.05, 0.025, 0.025, CHROME); for (const s of [-1, 1]) m.box(at(s * (HALF - 0.07), 0.95, z), 0.025, 0.025, DEEP / 2 - 0.05, CHROME);
  m.box(at(0.3, 0.6, -DEEP + 0.046), 0.18, 0.3, 0.003, OLD);
}
/** Door frame, its header and the three lamps' black plate. */
function frame(m: Mold) {
  for (const s of [-1, 1]) m.box(at(s * (HALF + 0.09), TALL / 2, 0.05), 0.09, TALL / 2 + 0.1, 0.13, PAINT, { cut: 0.8 }); m.box(at(0, TALL + 0.2, 0.05), HALF + 0.18, 0.2, 0.13, PAINT, { cut: 0.8 }); m.box(at(0, TALL + 0.2, 0.185), 0.62, 0.13, 0.008, BLACK); m.box(at(0, 0.012, 0.04), HALF, 0.012, 0.12, CHROME);
}
function door(m: Mold) { m.box(at(0, TALL / 2, 0), HALF / 2, TALL / 2, 0.025, PAINT, { cut: 0.6 }); for (const y of [0.35, 1.2, 2.05]) m.box(at(0, y, 0.03), HALF / 2 - 0.08, 0.28, 0.008, times(PAINT, 0.8)); m.box(at(0, 0.18, 0.032), HALF / 2, 0.16, 0.006, L('caution', 0.8, 0.72, 0.4)); }
function floor(m: Mold, i: number, k: typeof AMBER) { const s = 0.026, word = FLOORS[i]; [...word].forEach((c, n) => { for (const [x, y, w, h] of GLYPH[c] ?? []) m.box(at((i - 1) * 0.4 + ((n - (word.length - 1) / 2) * 3.2 + x) * s, TALL + 0.2 + y * s, 0.196), w * s / 2, h * s / 2, 0.003, k); }); }
function crate(m: Mold) { m.box(at(0, 0.4, 0, 0.12), 0.5, 0.36, 0.38, WOOD, { own: true }); for (const s of [-1, 1]) for (const y of [0.1, 0.7]) m.box(at(0, y, 0, 0.12).multiply(at(0, 0, s * 0.39)), 0.52, 0.05, 0.015, times(WOOD, 0.7)); for (const s of [-1, 1]) m.box(at(0, 0.4, 0, 0.12).multiply(at(s * 0.47, 0, 0.392)), 0.05, 0.36, 0.015, times(WOOD, 0.7)); m.box(at(0, 0.025, 0, 0.12), 0.56, 0.025, 0.44, IRON); }
function bag(m: Mold) { const lie = at(-0.92, 0.17, 0, 0, 0, -Math.PI / 2); lathe(m, lie, [[0, 0], [0.13, 0.03], [0.19, 0.22], [0.24, 0.5], [0.21, 0.85], [0.17, 1.25], [0.14, 1.6], [0.17, 1.74], [0, 1.84]], 12, BAG, { sx: 0.72 }); m.beam(V(-0.75, 0.315, 0.02), V(0.72, 0.29, 0.02), 0.022, 0.01, V(0, 1, 0), CHROME); }
/** Taller than the door is comfortable with, arms too long. Black as the shaft. */
function guest(): THREE.BufferGeometry {
  const c = [0.004, 0.0044, 0.005] as const, m = (x: number, y: number, z: number, roll = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, roll)), V(sx, sy, sz)), tube = (a: number, b: number, l: number) => new THREE.CylinderGeometry(a, b, l, 8);
  const p: Part[] = [{ g: tube(0.19, 0.13, 0.7), m: m(0, 1.52, 0, 0, 1, 1, 0.6), c, flat: true }, { g: new THREE.SphereGeometry(0.115, 10, 8), m: m(0.05, 2.08, 0.04, 0.35, 0.85, 1.3, 1), c, flat: true }, { g: tube(0.045, 0.05, 0.16), m: m(0.02, 1.92, 0.01), c, flat: true }];
  for (const s of [-1, 1]) p.push({ g: tube(0.045, 0.028, 1.15), m: m(s * 0.25, 1.27, 0.03, s * 0.07), c, flat: true }, { g: tube(0.075, 0.045, 1.2), m: m(s * 0.09, 0.6, 0), c, flat: true }); return baked(p);
}

export const make: Make = stage => {
  const root = new THREE.Group(); root.name = 'hub_lift'; root.visible = false; stage.scene.add(root); const own: THREE.BufferGeometry[] = [], load: Partial<Record<LiftLoad, THREE.Object3D>> = {}, panels: THREE.Object3D[] = [], lamps: THREE.Object3D[] = [];
  let bright: THREE.Object3D | null = null, dark: THREE.Object3D | null = null, open = 0, t = 0, jerk = 0, next = 2;
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material = judeMaterial()) => { g.computeBoundingSphere(); own.push(g); const o = new THREE.Mesh(g, m); root.add(o); return o; };
  const wipe = () => { root.clear(); for (const g of own) g.dispose(); own.length = panels.length = lamps.length = 0; bright = dark = null; for (const k of Object.keys(load) as LiftLoad[]) delete load[k]; root.visible = false; };
  function raise(P: Plan) {
    const l = P.one('hub_lift'); if (!l) return; root.visible = true; root.position.fromArray(l.p); root.rotation.y = l.yaw;
    // Outside it hangs on the tubes of the hall. The cage has a bulb of its own, on the line that needs no grid.
    const out = V(l.p[0] + Math.sin(l.yaw) * 0.6, l.p[1] + 1.5, l.p[2] + Math.cos(l.yaw) * 0.6), hall = shine(P, out, null, P.roomAt(out.x, out.y, out.z, 0.3), V());
    const cast = (f: (m: Mold) => void, glow?: number) => { const m = new Mold(); f(m); return mesh(m.finish((p, _n, o) => { o.open = 0; if (glow === undefined) o.lamp.copy(hall); else { o.lamp.set(0, hall.y, glow * (0.35 + 0.65 * Math.max(0, p.y / TALL))); } })); };
    cast(frame); for (let i = 0; i < 2; i++) panels.push(cast(door)); cast(m => FLOORS.forEach((_, i) => floor(m, i, L('metal', 0.10, 0.075, 0.05)))); for (let i = 0; i < 3; i++) lamps.push(cast(m => floor(m, i, AMBER)));
    bright = cast(cage, 0.9); dark = cast(cage, 0.015); load.crate = cast(crate, 0.7); load.bag = cast(bag, 0.8); load.guest = mesh(guest(), plain); for (const o of Object.values(load)) { o!.position.z = -DEEP / 2 - (o === load.guest ? 0.35 : 0); o!.visible = false; }
  }
  const slide = () => panels.forEach((o, i) => { const s = i ? 1 : -1; o.position.set(s * (HALF / 2 + open * (HALF - 0.06)), 0, -0.06 - i * 0.004); });
  return {
    build(w) { wipe(); const P = planOf(w); if (P) raise(P); open = 0; slide(); },
    clear() { open = 0; jerk = 0; next = 2; slide(); for (const o of [...Object.values(load), ...lamps]) o!.visible = false; },
    update(dt) {
      if (!root.visible) return; t += dt; const s = stage.shift, here = !!s && s.lift > 0, way = here ? s!.lift_way : 0, to = here ? s!.lift_door : 0, soft = stage.gentle;
      if (open !== to) { open += THREE.MathUtils.clamp(to - open, -dt * 0.8, dt * 0.8); slide(); } // ten answers a second, one slow door
      const n = way < STOP[0] ? 0 : way < STOP[1] ? 1 : 2; lamps.forEach((o, i) => o.visible = here && i === n);
      const what = here ? s!.lift_load : 'empty', seen = open > 0.005; for (const [k, o] of Object.entries(load)) o!.visible = seen && k === what;
      // The bulb is dying when it comes empty, and dead when it does not.
      const flick = what !== 'empty' || soft || Math.sin(t * 13) * Math.sin(t * 5.3) > -0.35, on = what !== 'guest' && flick; if (bright && dark) { bright.visible = seen && on; dark.visible = seen && !on; }
      if (what === 'bag' && load.bag) { if ((next -= dt) <= 0) { next = 1.6 + Math.random() * 2.6; jerk = 0.5; } jerk = Math.max(0, jerk - dt); const e = soft ? Math.sin(jerk * 2 * Math.PI) * 0.3 : jerk * 2 * Math.abs(Math.sin(jerk * 34)); load.bag.rotation.set(0.05 * e, 0.09 * e, 0.05 * e); load.bag.position.y = 0.03 * Math.max(0, e); }
      if (what === 'guest' && load.guest) { load.guest.rotation.z = Math.sin(t * 0.7) * 0.02; }
    },
  };
};
