// Gallows Hill's six cameras on poles, the console in the chapel that shows them, and what goes wrong with both: sparks out of a smashed one,
// six seconds of light when somebody at the console asks for it. One draw call for what stands, one for sparks and lit glass, one for the cones
// while a flood burns. The one real light hangs in the scene from load and only changes its place.
import * as THREE from 'three';
import type { CameraInit, InteractInit, PoleSnap, WorldInit } from '../../../shared/protocol';
import { Cones } from '../lighting/Cones';
import { kitMaterial } from '../textures/kit';
import { Batch, type Piece } from './Batch';
import { at, BLACK, CHROME, DARK_STEEL, lathe, L, pipe, strokes, times, V, WHITE } from './jude/make';
import { Mold, mote } from './Mold';
import { lampLight, placesOf } from './Places';
import { heightAt, isHill, outside } from './terrain';

/** The flood: its colour in the torches' units, strength, reach and half its cone. */
const FLOOD = { color: new THREE.Color(0xe6efff).multiplyScalar(0.0725), power: 230, reach: 44, cone: 0.62, soft: 0.6 };
/** Sparks at once, how far off they are worth it, and where the lens sits from the top of the pole. */
const SPARKS = 72, REACH = 70, AHEAD = 0.42, RISE = 0.12;
const _v = new THREE.Vector3(), _c = new THREE.Color();
/** One camera: `eye` where the picture is taken, `look` a point ten metres on, `lamp` the glass of its flood. */
export interface Pole { id: number; label: string; eye: THREE.Vector3; look: THREE.Vector3; dir: THREE.Vector3; lamp: THREE.Vector3; beam: THREE.Vector3; snap: PoleSnap; lit: number }

export class Poles {
  gentle = false; list: Pole[] = []; /** The console and the plane its picture goes on, where there is one. */ console: InteractInit | null = null;
  readonly screen: THREE.Mesh;
  private batch: Batch | null = null; private cones: Cones; private light: THREE.SpotLight; private t = 0; private dust: THREE.Points; private alive = 0; private next = 0;
  private pos = new Float32Array((SPARKS + 12) * 3); private col = new Float32Array((SPARKS + 12) * 4); private vel = new Float32Array(SPARKS * 3); private life = new Float32Array(SPARKS); private size = { value: 600 };

  constructor(private scene: THREE.Scene, picture: THREE.Material) {
    this.cones = new Cones(scene, 'flood beams'); const l = this.light = new THREE.SpotLight(FLOOD.color, 0, FLOOD.reach, FLOOD.cone, FLOOD.soft, 0.25); l.name = 'pole_flood'; l.position.set(0, -50, 0); l.target.position.set(0, -50, 1); scene.add(l, l.target);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.dust = new THREE.Points(g, new THREE.ShaderMaterial({ name: 'sparks', uniforms: { uSize: this.size }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute vec4 aCol; varying vec3 vC; uniform float uSize; void main() { vC = aCol.rgb; vec4 v = viewMatrix * vec4( position, 1.0 ); gl_Position = projectionMatrix * v; gl_PointSize = aCol.a <= 0.0 ? 0.0 : clamp( uSize * aCol.a / max( - v.z, 0.2 ), 1.5, 160.0 ); }',
      fragmentShader: 'varying vec3 vC; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot( p, p ); if ( r > 1.0 ) discard; gl_FragColor = vec4( vC * ( 1.0 - r ) * ( 1.0 - r ), 1.0 ); }' }));
    this.dust.name = 'pole sparks'; this.dust.frustumCulled = false; this.dust.visible = false; this.dust.renderOrder = 5; scene.add(this.dust);
    this.dust.onBeforeRender = (r, _s, c) => { this.size.value = (r.getRenderTarget()?.height ?? r.domElement.height) * (c as THREE.PerspectiveCamera).projectionMatrix.elements[5] * 0.5; };
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.35), picture); this.screen.name = 'pole console'; this.screen.visible = false; this.screen.matrixAutoUpdate = false; scene.add(this.screen);
  }

  build(w: WorldInit): void {
    this.clear(); const nine = w.map_id === 'redline_sector9'; if (!isHill(w) && !nine) return; const pieces: Piece[] = [], lamps = nine ? [] : placesOf(w).lamps, tint = new THREE.Color(1, 1, 1);
    for (const c of w.cameras ?? []) { const p = this.raise(w, c, nine); pieces.push({ g: p, tint, open: 1 }); }
    const t = this.console = nine ? null : w.interacts.find(t => t.kind === 'console') ?? null; if (t) { // Sector-9 has desks of its own: redline/dressing.ts
      const room = w.indoors.findIndex(r => outside(r, t.p[0], t.p[2]) < 0.1), floor = room < 0 ? heightAt(w, t.p[0], t.p[2]) : w.indoors[room].p[1] - w.indoors[room].half[1], base = at(t.p[0], floor, t.p[2], t.yaw), m = new Mold(); desk(m, base);
      const b = V(); pieces.push({ g: m.finish((p, n, o) => { o.open = room < 0 ? 1 : 0; o.k = 0.55 + 0.45 * Math.min(1, (p.y - floor) / 0.7); b.copy(p).addScaledVector(n, 0.05); lampLight(lamps, b, n, room, o.lamp); }), tint, open: room < 0 ? 1 : 0 });
      this.screen.matrix.copy(base).multiply(at(0, SCREEN.y, SCREEN.z + 0.004, 0, SCREEN.tilt)); this.screen.matrixWorldNeedsUpdate = true; this.screen.visible = true;
    }
    this.batch = new Batch(kitMaterial(), [], pieces.length ? pieces : [{ g: mote() }], { name: 'poles', tint: true, cast: true, far: 70 }); this.scene.add(this.batch.mesh);
  }
  clear(): void {
    this.batch?.dispose(); this.batch = null; this.list = []; this.console = null; this.screen.visible = false; this.light.intensity = 0; this.cones.clear(); this.life.fill(0); this.col.fill(0); this.dust.visible = false; this.alive = 0;
  }
  set(list: readonly PoleSnap[]): void { for (const s of list) { const p = this.list.find(p => p.id === s.id); if (p) p.snap = s; } }
  /** One burst: it was hit just now. */
  burst(id: number): void { const p = this.list.find(p => p.id === id); if (p) for (let i = this.gentle ? 6 : 26; i > 0; i--) this.spark(p, 1); }

  /** Every frame. view = the camera whose picture is up, 0 = none: with several floods on, the real light belongs to that one, else to the nearest. */
  update(dt: number, eye: THREE.Vector3, view: number): void {
    if (!this.list.length) return; this.t += dt; this.cones.begin(); let best: Pole | null = null, near = Infinity;
    this.list.forEach((p, i) => {
      const s = p.snap; s.flood = Math.max(0, s.flood - dt); s.alert = Math.max(0, s.alert - dt); const want = s.flood > 0 && !s.sabotaged ? 1 : 0; p.lit += THREE.MathUtils.clamp(want - p.lit, -dt * 5, dt * (this.gentle ? 1.5 : 8));
      const d = p.eye.distanceTo(eye); if (p.lit > 0.01) { this.cones.put(p.lamp, p.beam, 19, FLOOD.cone * 0.72, _c.set(0.86, 0.94, 1), 0.26 * p.lit); const k = p.id === view ? -1 : d; if (k < near) { near = k; best = p; } }
      // The glass of the flood, and the little red lamp that says it is watching.
      const seen = d < 90, blink = !s.sabotaged && (s.alert > 0 || (this.t * 0.7 + i * 0.37) % 1 < 0.12); this.dot(SPARKS + i * 2, p.lamp, seen ? p.lit * 0.5 : 0, 1.1, 1.2, 1.35); _v.copy(p.eye).addScaledVector(p.dir, -0.06); _v.y += 0.075; this.dot(SPARKS + i * 2 + 1, _v, seen && blink ? 0.05 : 0, 1.6, 0.06, 0.03);
      if (s.sabotaged && (d < REACH || p.id === view) && Math.random() < dt * (this.gentle ? 0.6 : 2.2)) for (let n = this.gentle ? 2 : 3 + Math.floor(Math.random() * 7); n > 0; n--) this.spark(p, 0.7);
    });
    this.cones.end(); const b = best as Pole | null, l = this.light; l.intensity = b ? FLOOD.power * b.lit : 0; if (b) { l.position.copy(b.lamp).addScaledVector(b.beam, 0.15); l.target.position.copy(b.lamp).addScaledVector(b.beam, 6); l.target.updateMatrixWorld(); l.updateMatrixWorld(); }
    this.fly(dt); this.dust.visible = true;
  }
  private dot(i: number, p: THREE.Vector3, size: number, r: number, g: number, b: number) { p.toArray(this.pos, i * 3); this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = size; }
  private spark(p: Pole, hard: number) {
    const i = this.next = (this.next + 1) % SPARKS, r = () => Math.random() - 0.5; this.life[i] = 0.35 + Math.random() * 0.5; this.alive++; this.pos[i * 3] = p.eye.x - p.dir.x * 0.3; this.pos[i * 3 + 1] = p.eye.y; this.pos[i * 3 + 2] = p.eye.z - p.dir.z * 0.3;
    this.vel[i * 3] = r() * 3.4 * hard; this.vel[i * 3 + 1] = (0.6 + Math.random() * 2) * hard; this.vel[i * 3 + 2] = r() * 3.4 * hard;
  }
  private fly(dt: number) {
    if (this.alive) { let n = 0; for (let i = 0; i < SPARKS; i++) { if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; } n++; const t = this.life[i] -= dt, k = Math.max(0, Math.min(1, t * 4)); this.vel[i * 3 + 1] -= 9.8 * dt; for (let a = 0; a < 3; a++) this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt; this.col[i * 4] = 2.4 * k; this.col[i * 4 + 1] = 1.7 * k; this.col[i * 4 + 2] = 1.0 * k; this.col[i * 4 + 3] = 0.035; } this.alive = n; }
    const g = this.dust.geometry.attributes; g.position.needsUpdate = g.aCol.needsUpdate = true;
  }

  /** Pole, junction box where it is mended, camera, flood below it, number. The pole itself is as thick as its collider. */
  /** bare: a camera on a thin rod, without a box to mend it at. */
  private raise(w: WorldInit, c: CameraInit, bare = false): THREE.BufferGeometry {
    const [x, y, z] = c.p, ground = heightAt(w, x, z), cp = Math.cos(c.pitch), dir = V(Math.sin(c.yaw) * cp, Math.sin(c.pitch), Math.cos(c.yaw) * cp), top = V(x, y, z), eye = top.clone().addScaledVector(dir, AHEAD).setY(y + RISE + dir.y * AHEAD);
    const down = Math.min(c.pitch, -0.2) - 0.04, beam = V(Math.sin(c.yaw) * Math.cos(down), Math.sin(down), Math.cos(c.yaw) * Math.cos(down)), lamp = V(x + Math.sin(c.yaw) * 0.34, y - 0.30, z + Math.cos(c.yaw) * 0.34);
    this.list.push({ id: c.id, label: c.label, eye, look: eye.clone().addScaledVector(dir, 10), dir, lamp, beam, lit: 0, snap: { id: c.id, sabotaged: false, flood: 0, flood_cd: 0, alert: 0, fix: 0 } });
    const m = new Mold(), steel = L('metal', 0.34, 0.33, 0.30), rust = L('metal', 0.36, 0.22, 0.14), H = y - ground, foot = at(x, ground, z, c.yaw), head = at(x, y + RISE, z, c.yaw, -c.pitch), glass = at(lamp.x, lamp.y, lamp.z, c.yaw, -down);
    if (bare) lathe(m, foot, [[0.022, -0.2], [0.022, H]], 6, () => steel); else { lathe(m, foot, [[0.12, -0.5], [0.12, H * 0.5], [0.10, H * 0.5 + 0.02], [0.10, H], [0, H + 0.01]], 9, v => v < 0.3 ? rust : steel); m.box(at(x, ground + 0.03, z, c.yaw), 0.24, 0.10, 0.24, L('concrete', 0.5, 0.5, 0.48), { cut: 0.3 }); }
    m.box(head.clone().multiply(at(0, 0, 0.16)), 0.075, 0.07, 0.19, L('metal', 0.62, 0.62, 0.58)); m.box(head.clone().multiply(at(0, 0.082, 0.20)), 0.09, 0.008, 0.25, DARK_STEEL); lathe(m, head.clone().multiply(at(0, 0, 0.35, 0, Math.PI / 2)), [[0.045, 0], [0.045, 0.03], [0.036, 0.032], [0, 0.02]], 10, BLACK, { smooth: false }); m.box(at(x, y + 0.05, z, c.yaw), 0.04, 0.08, 0.04, DARK_STEEL);
    m.box(at(x, y - 0.30, z, c.yaw).multiply(at(0, 0, 0.17)), 0.03, 0.03, 0.14, DARK_STEEL); m.box(glass.clone().multiply(at(0, 0, -0.06)), 0.19, 0.125, 0.05, times(steel, 0.8)); m.box(glass.clone().multiply(at(0, 0, -0.005)), 0.17, 0.105, 0.004, L('plaster', 0.72, 0.78, 0.82, 0.8)); for (const e of [-1, 1]) m.box(glass.clone().multiply(at(e * 0.2, -0.02, -0.04)), 0.012, 0.15, 0.02, DARK_STEEL);
    const done = () => m.finish((p, _n, o) => { o.k = 0.7 + 0.3 * Math.min(1, Math.max(0, (p.y - ground) / 0.8)); }); if (bare) return done();
    const t = w.interacts.find(t => t.kind === 'pole' && t.key === `pole_${c.id}`), box = t ? Math.atan2(t.p[0] - x, t.p[2] - z) : c.yaw, off = t && Math.hypot(t.p[0] - x, t.p[2] - z) > 0.05 ? box : t?.yaw ?? c.yaw, by = THREE.MathUtils.clamp(t?.p[1] ?? ground + 1.2, ground + 0.9, ground + 1.6), B = (a: number, b: number, d: number) => at(x, by, z, off).multiply(at(a, b, d));
    m.box(B(0, 0, 0.17), 0.13, 0.19, 0.06, L('metal', 0.42, 0.44, 0.38)); m.box(B(0, 0, 0.235), 0.115, 0.17, 0.006, L('metal', 0.55, 0.56, 0.48)); m.box(B(0.09, 0, 0.25), 0.012, 0.03, 0.012, CHROME); m.box(B(0, 0.10, 0.243), 0.06, 0.035, 0.002, L('caution', 0.95, 0.85, 0.45));
    for (const [a, b, sx, sy] of strokes(String(c.id))) m.box(at(x, by + 0.50, z, off).multiply(at(a * 0.2, b * 0.2, 0.146)), sx * 0.1, sy * 0.1, 0.002, BLACK); m.box(at(x, by + 0.50, z, off).multiply(at(0, 0, 0.135)), 0.12, 0.15, 0.007, WHITE);
    const side = V(Math.cos(off), 0, -Math.sin(off)).multiplyScalar(0.125), P = (h: number) => V(x, h, z).add(side); pipe(m, [P(by - 0.15), P(y - 0.35)], 0.014, BLACK, { sides: 5, collar: false, step: 3 });
    return done();
  }
}

const SCREEN = { y: 1.17, z: 0.055, tilt: -0.14 };
/** Out of a van, by the look of it: a steel desk, one set, six switches, a car battery. Its front looks along +z of `b`. */
function desk(m: Mold, b: THREE.Matrix4) {
  const paint = L('metal', 0.34, 0.38, 0.32), rust = L('metal', 0.36, 0.22, 0.14), P = (x: number, y: number, z: number, yaw = 0, pitch = 0) => b.clone().multiply(at(x, y, z, yaw, pitch)), s = P(0, SCREEN.y, SCREEN.z, 0, SCREEN.tilt);
  m.box(P(0, 0.78, 0), 0.60, 0.025, 0.28, L('timber', 0.40, 0.30, 0.22, 0.2), { cut: 0.4 }); for (const e of [-1, 1]) { m.box(P(e * 0.46, 0.38, -0.02), 0.12, 0.38, 0.23, e < 0 ? paint : rust, { cut: 0.4 }); for (let i = 0; i < 3; i++) m.box(P(e * 0.46, 0.16 + i * 0.23, 0.215), 0.10, 0.095, 0.008, times(paint, 1.2)); }
  const k = L('metal', 0.44, 0.43, 0.36), M = (x: number, y: number, z: number) => s.clone().multiply(at(x, y, z)); for (const e of [-1, 1]) { m.box(M(e * 0.345, 0, -0.01), 0.035, 0.245, 0.03, k); m.box(M(0, e * 0.21, -0.01), 0.38, 0.035, 0.03, k); } m.box(M(0, 0, -0.14), 0.37, 0.235, 0.12, times(k, 0.75), { cut: 0.4 }); m.box(M(0, 0, -0.006), 0.312, 0.177, 0.004, BLACK);
  m.box(P(0, 0.87, 0.02), 0.22, 0.07, 0.12, BLACK); m.box(P(0, 0.825, 0.18, 0, 0.3), 0.30, 0.02, 0.07, BLACK); for (let i = 0; i < 6; i++) { m.box(P(-0.225 + i * 0.09, 0.85, 0.185, 0, 0.3), 0.022, 0.012, 0.022, L('plaster', 0.66, 0.60, 0.46)); for (const [a, c, sx, sy] of strokes(String(i + 1))) m.box(P(-0.225 + i * 0.09 + a * 0.02, 0.866, 0.187 - c * 0.02, 0, 0.3), sx * 0.011, 0.001, sy * 0.011, BLACK); }
  m.box(P(-0.46, 0.89, 0.0, 0.2), 0.10, 0.085, 0.07, BLACK); for (const e of [-1, 1]) lathe(m, P(-0.46 + e * 0.06, 0.975, 0.0), [[0.012, 0], [0.012, 0.02], [0, 0.021]], 6, e < 0 ? L('metal', 0.5, 0.06, 0.04) : CHROME); pipe(m, [V(-0.40, 0.99, 0).applyMatrix4(b), V(-0.32, 1.02, -0.03).applyMatrix4(b), V(-0.26, 0.92, -0.05).applyMatrix4(b)], 0.008, L('metal', 0.4, 0.05, 0.04), { sides: 5, collar: false });
}
