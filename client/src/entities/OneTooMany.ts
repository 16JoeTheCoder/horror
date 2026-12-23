// One more than there are players (backlog B27). In the morning, when the first of the squad is out of the gate of St. Jude, somebody stands in
// the corridor behind the last of them, for as long as nobody looks. And when that shift was survived, somebody stands behind the squad at the
// campfire. One mesh, one draw call, no lamp, no collision, nothing the server knows. The shape is the one of camera seventeen (world/jude/Cctv.ts).
import * as THREE from 'three';
import type { Mode, PlayerSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import { stand } from '../world/jude/Cctv';
import { heightAt } from '../world/terrain';
import type { CharacterAssets } from './Characters';

/** The way out, from the door of wing B to the yard: `GATE` and `OUT` in server/src/maps/st_jude.rs. */
const WAY: readonly (readonly [number, number])[] = [[18.5, 0], [62, 0], [66, 0.5], [77, 0.5]], GATE_X = 68.12, YARD = 12;
/** Bits of WatchSnap.flags: the gate is open, and this is a Lockdown, which has no morning. */
const OPEN = 4, LOCKDOWN = 16;
/** Metres behind the last player, and never nearer to anybody than this. */
const BEHIND = [9, 14], CLEAR = 6;
/** Degrees off the middle of a picture at which it is gone, and how far out it has to be for others before it comes. Seconds until it stands elsewhere, and how often. */
const SEEN = 25, UNSEEN = 50, AGAIN = [5, 9], MOST = 3;
/** In the lobby: how long it stays, how long a look or the mouse may rest on it, and how near counts (degrees, share of the height of the picture). */
const STAY = 40, REST = 1.5, LOOK = 4, HAND = 0.07;
/** Where it may stand there, behind the squad at the edge of the light. The fire burns at 0, 0. */
const PLACES = [-3.6, -2.9, -2.2, -1.5, -0.8, 0.8, 1.5, 2.2, 2.9, 3.6].map(x => [x, -5.9 + Math.abs(x) * 0.25] as const);
const DEG = 180 / Math.PI, { atan, atan2, cos, hypot, max, min, random, sin, tan } = Math;
interface View { camera: THREE.PerspectiveCamera; mode: 'menu' | 'lobby' | 'playing'; players: readonly PlayerSnap[]; watch: WatchSnap | null }

export class OneTooMany {
  /** For tests: how often it stood at the gate, and whether it is there right now. */
  times = 0;
  private body: THREE.Mesh; private w: WorldInit | null = null; private ink: THREE.BufferGeometry | null = null; private skin: THREE.BufferGeometry | null = null;
  private wait = 1.5; private back = 11; private side = 0.6;
  private due = false; private met = false; private been = false; private sits = 0; private rest = 0; private mouse = new THREE.Vector2(9, 9);

  constructor(private scene: THREE.Object3D, private assets: CharacterAssets) {
    // It hangs in the scene from the start, unseen: App warms every shader before the menu, and this one with them.
    const g = new THREE.BufferGeometry(); for (const k of ['position', 'color']) g.setAttribute(k, new THREE.Float32BufferAttribute([0, 0, 0], 3));
    this.body = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); this.body.name = 'one_too_many'; this.body.visible = false; scene.add(this.body);
    addEventListener('pointermove', e => { this.mouse.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); });
  }
  get there(): boolean { return this.body.visible; }

  /** With every WorldInit, the lobby's own included. */
  match(w: WorldInit): void { this.clear(); this.w = w; if (w.map_id === 'st_jude' && !this.ink) this.ink = stand(this.model(3), true); }
  /** On MatchEnd. The lobby world follows at once, so this outlives match() and clear(). */
  leave(won: boolean, mode: Mode): void { this.due = won && mode === 'watch' && !this.been; }
  /** Whoever stands there is gone. An invitation to the lobby stays. */
  clear(): void { this.body.visible = false; this.times = 0; this.wait = 1.5; this.sits = this.rest = 0; }

  /** Every frame, once the camera is final. */
  update(dt: number, o: View): void {
    if (o.mode === 'lobby') { this.met = true; this.lobby(dt, o); return; }
    if (o.mode === 'menu' || this.met) { this.due = this.met = false; this.sits = 0; this.body.visible = false; } // the room is left, or a match begins. Between MatchEnd and the lobby the old one still counts as playing
    if (o.mode === 'playing') this.gate(dt, o); else this.body.visible = false;
  }

  // ---------- at the gate ----------
  private gate(dt: number, o: View) {
    const w = this.w, f = o.watch?.flags ?? 0, B = this.body; if (!w || w.map_id !== 'st_jude' || !this.ink || !(f & OPEN) || f & LOCKDOWN) { B.visible = false; return; }
    const up = o.players.filter(p => p.connected && !p.dead); let last = Infinity, out = false;
    for (const p of up) { last = min(last, along(p.p[0], p.p[2])); out ||= p.p[0] > GATE_X + 0.4 && p.p[0] < WAY[3][0] + YARD && Math.abs(p.p[2]) < YARD; }
    if (B.visible) {
      if (!out || this.near(up, B.position.x, B.position.z) < CLEAR || this.looked(o, up, B.position, SEEN, SEEN)) { B.visible = false; this.wait = AGAIN[0] + random() * (AGAIN[1] - AGAIN[0]); return; }
      const s = last - along(B.position.x, B.position.z); if (s >= BEHIND[0] && s <= BEHIND[1]) return; // it keeps its distance, but only while no picture could show it move
    } else { if (!out || this.times >= MOST) return; if ((this.wait -= dt) > 0) return; this.back = BEHIND[0] + 0.5 + random() * (BEHIND[1] - BEHIND[0] - 1); this.side = random() < 0.5 ? -1.3 : 1.3; } // beside a lit wall: the far end of the corridor is as black as it is
    // Somebody still in another part of the house is the last one, and then nobody stands behind them.
    const at = Number.isFinite(last) && last - this.back > 0 ? place(last - this.back) : null, wide = atan(tan(o.camera.fov / 2 / DEG) * o.camera.aspect) * DEG + 5;
    if (at) { _p.set(at[0], 0, at[1] + this.side * (at[0] > 65 ? 0.6 : 1)); _p.y = heightAt(w, _p.x, _p.z); if (this.near(up, _p.x, _p.z) < CLEAR || this.looked(o, up, _p, wide, UNSEEN) || B.visible && this.looked(o, up, B.position, wide, UNSEEN)) return; }
    if (!at) { B.visible = false; return; } if (!B.visible) { this.times++; B.geometry = this.ink; B.material = this.paint(1, 1, 1); }
    const to = place(last); B.position.copy(_p); B.rotation.set(0, atan2(to[0] - _p.x, to[1] - _p.z), 0); B.visible = true;
  }
  private near(up: readonly PlayerSnap[], x: number, z: number): number { return up.reduce((d, p) => min(d, hypot(p.p[0] - x, p.p[2] - z)), Infinity); }
  /** Within `own` degrees of the middle of this picture, or `theirs` of anybody else's. */
  private looked(o: View, up: readonly PlayerSnap[], at: THREE.Vector3, own: number, theirs: number): boolean {
    o.camera.getWorldDirection(_d); _q.copy(at).setY(at.y + 1.1).sub(o.camera.position); if (_d.angleTo(_q) * DEG < own) return true;
    return up.some(p => { _d.set(sin(p.yaw) * cos(p.pitch), sin(p.pitch), cos(p.yaw) * cos(p.pitch)); _q.set(at.x - p.p[0], at.y + 1.1 - p.p[1] - 1.6, at.z - p.p[2]); return _d.angleTo(_q) * DEG < theirs; });
  }

  // ---------- at the fire ----------
  private lobby(dt: number, o: View) {
    const B = this.body, w = this.w; if (this.due && w && o.players.length) {
      this.due = false; this.been = true; this.sits = STAY; this.rest = 0;
      // Somebody nobody plays, in the light of the fire, which they face. Where there is most room between the others and no tree.
      const taken = new Set(o.players.filter(p => p.connected).map(p => p.char_id)), free = [0, 1, 2, 3, 4].filter(c => !taken.has(c)); this.skin?.dispose(); this.skin = stand(this.model(free[0] ?? 4), false, n => 0.03 + 0.30 * max(0, n.z) + 0.05 * max(0, n.y));
      let best = PLACES[0], most = -Infinity; const view = document.getElementById('view'), eye = o.camera.position;
      for (const p of PLACES) {
        // Room between it and the others as the camera sees them, no tree in it, and no panel of the lobby over it.
        const over = (x: number, z: number) => eye.x + (x - eye.x) * (eye.z + 6) / (eye.z - z); let room = min(1.4, ...o.players.filter(q => q.connected).map(q => Math.abs(over(q.p[0], q.p[2]) - over(p[0], p[1])))) + random() * 0.1; if (w.trees.some(t => hypot(t.p[0] - p[0], t.p[2] - p[1]) < 1.3)) room -= 3;
        _q.set(p[0], 1.3, p[1]).project(o.camera); const hit = document.elementFromPoint((_q.x + 1) / 2 * innerWidth, (1 - _q.y) / 2 * innerHeight); if (!hit) room -= 6; else if (hit !== view && hit.id !== 'ui' && hit.clientWidth < innerWidth * 0.6) room -= 4; if (room > most) { most = room; best = p; }
      }
      B.geometry = this.skin; B.position.set(best[0], heightAt(w, best[0], best[1]), best[1]); B.rotation.set(0, atan2(-best[0], -best[1]), 0); B.visible = true;
    }
    if (this.sits <= 0) { B.visible = false; return; } this.sits -= dt; const k = 0.88 + 0.08 * sin(this.sits * 7.3) * sin(this.sits * 2.9) + 0.04 * sin(this.sits * 19); B.material = this.paint(1 * k, 0.55 * k, 0.28 * k);
    _q.copy(B.position).setY(B.position.y + 1.15); o.camera.getWorldDirection(_d); _p.copy(_q).sub(o.camera.position); const eye = _d.angleTo(_p) * DEG < LOOK; _q.project(o.camera);
    const hand = _q.z < 1 && Math.abs(_q.y - this.mouse.y) / 2 < HAND * 2 && Math.abs(_q.x - this.mouse.x) / 2 * o.camera.aspect < HAND; this.rest = eye || hand ? this.rest + dt : 0; if (this.rest >= REST) this.sits = 0; if (this.sits <= 0) B.visible = false;
  }
  private paint(r: number, g: number, b: number): THREE.MeshBasicMaterial { const m = this.body.material as THREE.MeshBasicMaterial; m.color.setRGB(r, g, b); return m; }
  /** One of the five, as the rig stands when nothing moves it. */
  private model(id: number): THREE.Object3D { const { root } = this.assets.spawn(id); return root.getObjectByName('root') ?? root; }
  dispose(): void { this.scene.remove(this.body); this.ink?.dispose(); this.skin?.dispose(); (this.body.material as THREE.Material).dispose(); }
}
const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _d = new THREE.Vector3();
/** Metres along the way out, -Infinity for somebody who is not on it. */
function along(x: number, z: number): number {
  let best = -Infinity, near = 4.5, s = 0; if (x > GATE_X) return length() - hypot(x - WAY[3][0], z - WAY[3][1]); // the yard is open: how far it still is
  for (let i = 1; i < WAY.length; i++) { const [ax, az] = WAY[i - 1], [bx, bz] = WAY[i], l = hypot(bx - ax, bz - az), t = min(1, max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l))), d = hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z); if (d < near) { near = d; best = s + l * t; } s += l; } return best;
}
function length(): number { let s = 0; for (let i = 1; i < WAY.length; i++) s += hypot(WAY[i][0] - WAY[i - 1][0], WAY[i][1] - WAY[i - 1][1]); return s; }
function place(s: number): readonly [number, number] {
  for (let i = 1; i < WAY.length; i++) { const [ax, az] = WAY[i - 1], [bx, bz] = WAY[i], l = hypot(bx - ax, bz - az); if (s <= l || i === WAY.length - 1) { const t = min(1, s / l); return [ax + (bx - ax) * t, az + (bz - az) * t]; } s -= l; } return WAY[0];
}
