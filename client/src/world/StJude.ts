// CS14: St. Jude as it stands on the plan of `server/src/maps/st_jude.rs`. Everything here is a no-op on any other map.
import * as THREE from 'three';
import type { BreakableSnap, PlayerSnap, WatchSnap, WorldInit } from '../../../shared/protocol';
import type { Body } from './Water';
import { Cctv } from './jude/Cctv';
import { Lights } from './jude/Lights';
import { Plan } from './jude/plan';
import { Props } from './jude/Props';
import { Shell } from './jude/Shell';

export class StJude {
  private soft = false; private shell: Shell | null = null; private props: Props | null = null; private eye = new THREE.Vector3();
  readonly lights: Lights; readonly cctv: Cctv; plan: Plan | null = null;
  constructor(private scene: THREE.Scene, renderer: THREE.WebGLRenderer) { this.lights = new Lights(scene); this.cctv = new Cctv(scene, renderer); }
  get here(): boolean { return this.plan !== null; }
  get gentle(): boolean { return this.soft; }
  set gentle(v: boolean) { this.soft = this.lights.gentle = this.cctv.gentle = v; if (this.props) this.props.gentle = v; }
  build(w: WorldInit): void {
    this.clear(); if (w.map_id !== 'st_jude') return;
    const plan = this.plan = new Plan(w), shell = this.shell = new Shell(plan), props = this.props = new Props(plan); props.gentle = this.soft;
    this.scene.add(shell.root, props.root); this.lights.build(plan); this.cctv.build(plan, shell.screens, props.clutter);
  }
  clear(): void {
    if (!this.plan) return;
    this.lights.clear(); this.cctv.clear(); for (const o of [this.shell, this.props]) if (o) { this.scene.remove(o.root); o.dispose(); }
    this.shell = this.props = this.plan = null;
  }
  /** A binary cue: `CUE` in protocol.ts. The bytes are valid until the call returns. */
  cue(id: number, b: Uint8Array): void { if (!this.plan) return; this.shell!.cue(id, b); this.props!.cue(id, b); this.lights.cue(id, b); this.cctv.cue(id, b); }
  sync(s: WatchSnap, broken: readonly BreakableSnap[]): void { if (!this.plan) return; this.shell!.sync(s, broken); this.props!.sync(s, broken); this.lights.sync(s); this.cctv.sync(s); }
  /** Every frame of a match, after the camera is final. */
  update(dt: number, o: { camera: THREE.PerspectiveCamera; feet: THREE.Vector3; blackout: boolean; players: readonly PlayerSnap[]; bodies: readonly Body[] }): void {
    if (!this.plan) return; this.eye.copy(o.camera.position); this.shell!.update(dt); this.props!.update(dt, this.eye); this.lights.update(dt, this.eye, o.blackout);
  }
  /** Before the main pass, at most one picture. `cams` = what the two screens show, 0 = nobody at the desk chose one yet. */
  feeds(dt: number, cams: readonly [number, number]): void { if (this.plan) this.cctv.render(dt, this.eye, cams); }
}
