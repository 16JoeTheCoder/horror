// The six haunters in the world (CS15): puts their bodies where the server says, lets them be heard within 15 m and smokes them out when they are banished.
import * as THREE from 'three';
import type { ArchetypeId, GameEvent } from '../../../shared/protocol';
import { TELL_RADIUS } from '../../../shared/constants';
import { ARCHETYPE_IDS, isArchetype } from '../../../shared/monsters';
import type { Sfx } from '../audio/Sfx';
import { VOICES } from '../audio/scares/registry';
import { Spot } from '../audio/Synth';
import type { MonsterPose } from '../net/MonsterPose';
import { Smoke } from './Smoke';
import type { ArchetypeBody, ArchetypeModel, BodyCtx } from './types';

const HEAT: Partial<Record<MonsterPose['state'], number>> = { chase: 1, windup: 1, attack: 1, stalk: 0.45 };
interface One { id: number; kind: ArchetypeId; body: ArchetypeBody; seen: number; spot: Spot | null; gain: GainNode | null; next: number }

export class Haunters {
  gentle = false;
  private list = new Map<number, One>(); private idle = new Map<ArchetypeId, ArchetypeBody[]>(); private run = 0;
  readonly smoke: Smoke; private ctx: BodyCtx = { dt: 0, time: 0, eye: new THREE.Vector3(), gentle: false };
  constructor(private scene: THREE.Scene, readonly models: Record<ArchetypeId, ArchetypeModel>, private sfx: Sfx) { this.smoke = new Smoke(scene); }

  /** While the title card is up: one body of each kind goes through `compile` with the lights and the haze of the world, and its maps to the card.
   *  Without it the first one to step out of the woods held the picture for up to 0.9 s. */
  warm(renderer: THREE.WebGLRenderer, compile: () => void) {
    const all = ARCHETYPE_IDS.map(k => ({ k, b: this.take(k) })); compile();
    for (const { k, b } of all) {
      b.root.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (!m) return; for (const one of Array.isArray(m) ? m : [m]) for (const v of Object.values(one)) if (v instanceof THREE.Texture && v.image) renderer.initTexture(v); });
      this.scene.remove(b.root); const l = this.idle.get(k); if (l) l.push(b); else this.idle.set(k, [b]);
    }
  }
  /** Frames until their shadows are drawn once, unseen: `compile` knows nothing of the programs of the shadow pass. In the menu, well before a match. */
  private cold = 20;
  settle(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    if (this.cold <= 0 || --this.cold > 0) return;
    const all = ARCHETYPE_IDS.map(k => ({ k, b: this.take(k) })), culled: THREE.Object3D[] = [], lamps: THREE.LightShadow[] = [], stamp = new THREE.WebGLRenderTarget(4, 4), was = renderer.getRenderTarget();
    for (const { b } of all) b.root.traverse(o => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } }); this.scene.traverse(o => { const s = (o as THREE.SpotLight).shadow; if (s && o.castShadow) { lamps.push(s); s.needsUpdate = true; } });
    renderer.setRenderTarget(stamp); renderer.render(this.scene, camera); renderer.setRenderTarget(was); stamp.dispose();
    for (const o of culled) o.frustumCulled = true; for (const s of lamps) s.needsUpdate = true; // and once more without them
    for (const { k, b } of all) { this.scene.remove(b.root); const l = this.idle.get(k); if (l) l.push(b); else this.idle.set(k, [b]); }
  }
  /** Every frame, after the camera is final. */
  sync(poses: readonly MonsterPose[], eye: THREE.Vector3, dt: number) {
    const c = this.ctx; c.dt = dt; c.time += dt; c.eye.copy(eye); c.gentle = this.gentle; this.run++;
    for (const p of poses) {
      if (!isArchetype(p.kind)) continue;
      let o = this.list.get(p.id); if (!o) { o = { id: p.id, kind: p.kind, body: this.take(p.kind), seen: 0, spot: null, gain: null, next: 0.5 + Math.random() * 2 }; this.list.set(p.id, o); }
      o.seen = this.run; o.body.root.position.set(p.x, p.y, p.z); o.body.root.rotation.y = p.yaw; o.body.update(p, c); this.hear(o, p, dt);
    }
    for (const o of this.list.values()) if (o.seen !== this.run) this.drop(o);
    this.smoke.update(dt);
  }
  /** Security cameras and the dead see more than an eye does. */
  lens(feed: boolean) { for (const o of this.list.values()) o.body.lens?.(feed); }
  anchor(id: number): THREE.Object3D | null { return this.list.get(id)?.body.mouth ?? null; }
  kind(id: number): ArchetypeId | null { return this.list.get(id)?.kind ?? null; }
  event(e: GameEvent) {
    if (e.kind !== 'haunt') return;
    if (e.what === 'vanish') this.smoke.burst(e.p);
    if (e.what === 'stagger' && this.sfx.running) { const g = this.sfx.synth.gain(1), s = new Spot(this.sfx.ctx, g, 9, 0.5, 400); s.move(e.p[0], e.p[1] + 1.6, e.p[2], true); this.end(g, s, VOICES[e.archetype].pain(this.sfx.synth, s.panner)); }
  }
  clear() { for (const o of [...this.list.values()]) this.drop(o); this.smoke.clear(); }

  private hear(o: One, p: MonsterPose, dt: number) {
    o.spot?.move(p.x, p.y + 1.6, p.z); o.next -= dt; if (o.next > 0 || !this.sfx.running || p.state === 'recoil') return;
    const e = this.ctx.eye, d = Math.hypot(p.x - e.x, p.y + 1.6 - e.y, p.z - e.z); if (d > TELL_RADIUS) { o.next = 0.3; return; }
    if (!o.spot) { o.gain = this.sfx.synth.gain(1); o.spot = new Spot(this.sfx.ctx, o.gain, 2.5, 1.2, 40); o.spot.move(p.x, p.y + 1.6, p.z, true); }
    o.gain!.gain.value = THREE.MathUtils.smoothstep(TELL_RADIUS - d, 0, 5); o.next = Math.max(0.15, VOICES[o.kind].tell(this.sfx.synth, o.spot.panner, HEAT[p.state] ?? 0.2));
  }
  private end(g: GainNode, s: Spot, sec: number) { setTimeout(() => { s.panner.disconnect(); g.disconnect(); }, sec * 1000 + 400); }
  private take(k: ArchetypeId) { const b = this.idle.get(k)?.pop() ?? this.models[k].body(); this.scene.add(b.root); return b; }
  private drop(o: One) { this.list.delete(o.id); o.spot?.panner.disconnect(); o.gain?.disconnect(); this.scene.remove(o.body.root); const l = this.idle.get(o.kind); if (l) l.push(o.body); else this.idle.set(o.kind, [o.body]); }
}
