// One target for the six cameras of Gallows Hill: 256 x 144, eight pictures a second, of the one that is looked at.
import * as THREE from 'three';
import type { Pole } from '../world/Poles';
import { H, W } from './Picture';

const PERIOD = 1 / 8, FAR = 62;
/** FogExp2 of the picture: these see further than a man does. */
const FOG = 0.021;
/** What only the player's eye needs, and what looks at the lens. */
const NEVER = /^(motes|dust|mist|tracers|thrown|rain|fog|screen|pipe arcs|casters|debris|embers|eyeshine|cam17|beacons)/;

export class HillFeed {
  /** For tests: pictures drawn, and draw calls of the last one. */
  readonly stats = { passes: 0, calls: 0 };
  readonly out = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  /** The picture in `out` is of this camera; 0 = none yet. */ of = 0;
  private eye = new THREE.PerspectiveCamera(58, W / H, 0.12, FAR); private clock = PERIOD; private sorted = 0; private leave: THREE.Object3D[] = []; private hidden: THREE.Object3D[] = []; private viewers: { at: THREE.Vector3; was: THREE.Vector3 }[] = [];
  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private lens: (feed: boolean, cam: number) => void) {}
  /** At most one picture, if one is due. */
  render(dt: number, p: Pole): void {
    this.clock = Math.min(this.clock + dt, PERIOD * 1.5); if (p.id !== this.of) this.clock = PERIOD; if ((this.sorted -= dt) <= 0) this.sort(); if (this.clock < PERIOD) return; this.clock -= PERIOD; this.shoot(p);
  }
  clear(): void { this.of = 0; this.sorted = 0; this.leave.length = this.viewers.length = 0; }
  private sort() {
    this.sorted = 5; this.leave.length = this.viewers.length = 0; const dark = (o: THREE.Object3D) => { let ok = true; o.traverse(c => { if ((c as THREE.Light).isLight) ok = false; }); return ok; }; // never a lamp: their number is compiled into every shader
    this.scene.traverse(o => { if (NEVER.test(o.name) && dark(o)) this.leave.push(o); const v = (o as unknown as { viewer?: THREE.Vector3 }).viewer; if (v?.isVector3) this.viewers.push({ at: v, was: new THREE.Vector3() }); });
  }
  private shoot(p: Pole) {
    const R = this.renderer, S = this.scene, fog = S.fog as THREE.FogExp2 | null, thick = fog?.density ?? 0, target = R.getRenderTarget(), shadows = R.shadowMap.autoUpdate, due = R.shadowMap.needsUpdate, auto = S.matrixWorldAutoUpdate, wipe = R.autoClear, calls = R.info.render.calls;
    this.eye.position.copy(p.eye); this.eye.lookAt(p.look); this.eye.updateMatrixWorld(true); this.lens(true, p.id);
    try {
      for (const o of this.leave) if (o.visible) { o.visible = false; this.hidden.push(o); } for (const o of this.viewers) o.was.copy(o.at); if (fog) fog.density = Math.min(thick, FOG);
      R.shadowMap.autoUpdate = R.shadowMap.needsUpdate = false; S.matrixWorldAutoUpdate = false; R.autoClear = false; R.setRenderTarget(this.out); R.clear(); R.render(S, this.eye); this.of = p.id;
    } finally {
      R.setRenderTarget(target); R.autoClear = wipe; R.shadowMap.autoUpdate = shadows; R.shadowMap.needsUpdate = due; S.matrixWorldAutoUpdate = auto; if (fog) fog.density = thick; for (const o of this.viewers) o.at.copy(o.was); for (const o of this.hidden) o.visible = true; this.hidden.length = 0; this.lens(false, p.id);
    }
    this.stats.passes++; this.stats.calls = R.info.render.calls - calls;
  }
}
