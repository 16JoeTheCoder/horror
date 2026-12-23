// What lies on the ground to be picked up: open ammunition cans (yellow tape), heaps of scrap (bare metal, a red and a white
// reflector) and the flat trays with taped corners that guns and gun parts lie in (Finds.ts puts the things into them).
// One instanced call draws all of it: every instance carries every shape and folds away those it is not.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PickupSnap } from '../../../shared/protocol';

const MAX = 64;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/** The reflective bands are brighter than white: like road signs they throw the torch straight back, and stay dull without it. */
const OLIVE = [0.10, 0.115, 0.06], DARK = [0.035, 0.04, 0.03], TAPE = [1.15, 0.78, 0.07], BRASS = [0.62, 0.33, 0.07], TIP = [0.42, 0.13, 0.05];
/** Scrap: pale bare metal reads at 15 m where rust would not; the reflectors come off a car. */
const TIN = [0.25, 0.29, 0.32], PLATE = [0.12, 0.17, 0.18], RUST = [0.17, 0.070, 0.035], RED = [0.80, 0.018, 0.012], WHITE = [0.62, 0.70, 0.80], BOARD = [0.24, 0.17, 0.10], CLOTH = [0.16, 0.155, 0.13];
const kindOf = (k: PickupSnap['kind']) => k === 'ammo' ? 0 : k === 'scrap' ? 1 : k === 'shotgun' || k.startsWith('att_') ? 2 : -1;
type Add = (g: THREE.BufferGeometry, x: number, y: number, z: number, c: number[], shine?: number) => void;
/** Shine: 0 matt, 1 = a glint now and then, 2 = a reflector that throws the torch straight back as well. */
function shape(kind: number, build: (add: Add) => void): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  build((g, x, y, z, c, shine = 0) => {
    const n = g.toNonIndexed(); g.dispose(); n.deleteAttribute('uv'); n.translate(x, y, z); n.computeVertexNormals(); const k = n.attributes.position.count, a = new Float32Array(k * 4);
    for (let i = 0; i < k; i++) a.set([c[0], c[1], c[2], shine], i * 4); n.setAttribute('aTint', new THREE.BufferAttribute(a, 4)); n.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(k).fill(kind), 1)); parts.push(n);
  });
  const g = mergeGeometries(parts)!; for (const p of parts) p.dispose(); return g;
}
const heap = () => shape(1, add => {
  // Bent sheets lean on each other, pipes stick out of them, a hubcap lies on top: a spiky outline a head taller than the can.
  const sheet = (w: number, d: number, fold: number, rx: number, ry: number, rz: number) => {
    const g = new THREE.BoxGeometry(w, 0.012, d, 3, 1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.abs(p.getX(i)) * fold); g.rotateX(rx); g.rotateZ(rz); g.rotateY(ry); return g;
  };
  add(sheet(0.80, 0.52, -0.35, 0.06, 0.4, 0.05), 0, 0.17, 0, PLATE, 1); add(sheet(0.56, 0.44, 0.30, 0.55, 2.0, 0.2), 0.16, 0.24, 0.08, TIN, 1); add(sheet(0.50, 0.40, -0.4, -0.75, 0.9, 0.1), -0.20, 0.26, -0.08, TIN, 1); add(sheet(0.44, 0.30, 0.2, 0.9, 3.6, 0), 0.05, 0.20, -0.26, RUST);
  const pipe = (r: number, l: number, rx: number, rz: number) => { const g = new THREE.CylinderGeometry(r, r, l, 7); g.rotateX(rx); g.rotateZ(rz); return g; };
  add(pipe(0.028, 0.95, 0.5, -0.55), 0.06, 0.38, 0.02, TIN, 1); add(pipe(0.020, 1.0, -0.35, 0.75), -0.10, 0.34, 0.05, RUST); add(pipe(0.034, 0.7, 1.45, 0.3), 0.26, 0.06, -0.12, RUST); add(new THREE.BoxGeometry(0.09, 0.025, 0.85).rotateY(-0.7).rotateX(0.12), -0.22, 0.07, 0.14, BOARD);
  const cap = new THREE.CylinderGeometry(0.17, 0.19, 0.035, 12); cap.rotateX(1.05); cap.rotateY(0.35); add(cap, 0.08, 0.33, 0.24, TIN, 1); const hub = new THREE.CylinderGeometry(0.05, 0.07, 0.05, 8); hub.rotateX(1.05); hub.rotateY(0.35); add(hub, 0.09, 0.345, 0.262, PLATE, 1);
  // Two discs at right angles per post, so one of them always looks at the player.
  for (const [x, z, y, c] of [[0.30, 0.16, 0.62, RED], [-0.30, -0.10, 0.54, WHITE]] as [number, number, number, number[]][]) { add(new THREE.BoxGeometry(0.022, y, 0.022), x, y / 2, z, RUST); add(new THREE.CylinderGeometry(0.062, 0.062, 0.03, 10).rotateX(Math.PI / 2).rotateY(0.3), x, y, z, c, 2); add(new THREE.CylinderGeometry(0.062, 0.062, 0.03, 10).rotateZ(Math.PI / 2).rotateY(0.3), x, y, z, c, 2); }
});
/** A crate lid with an oily cloth in it. Its x is stretched for the shotgun. */
const tray = () => shape(2, add => {
  add(new THREE.BoxGeometry(0.44, 0.018, 0.30), 0, 0.009, 0, BOARD); add(new THREE.PlaneGeometry(0.40, 0.26, 5, 4).rotateX(-Math.PI / 2), 0, 0.028, 0, CLOTH);
  for (const z of [-0.15, 0.15]) add(new THREE.BoxGeometry(0.46, 0.055, 0.016), 0, 0.028, z, BOARD); for (const x of [-0.22, 0.22]) add(new THREE.BoxGeometry(0.016, 0.055, 0.30), x, 0.028, 0, BOARD);
  for (const x of [-0.19, 0.19]) for (const z of [-0.15, 0.15]) add(new THREE.BoxGeometry(0.055, 0.057, 0.020), x, 0.029, z, TAPE, 1);
});
const can = () => shape(0, add => {
  add(new THREE.BoxGeometry(0.42, 0.22, 0.24), 0, 0.11, 0, OLIVE);
  for (const x of [-0.15, 0.15]) add(new THREE.BoxGeometry(0.05, 0.226, 0.248), x, 0.112, 0, TAPE, 1);
  for (const z of [-0.115, 0.115]) add(new THREE.BoxGeometry(0.44, 0.035, 0.022), 0, 0.232, z, DARK);
  for (const x of [-0.215, 0.215]) add(new THREE.BoxGeometry(0.022, 0.035, 0.25), x, 0.232, 0, DARK);
  // The lid hangs open behind, so the outline is not just another crate.
  const lid = new THREE.BoxGeometry(0.44, 0.24, 0.02); lid.translate(0, 0.12, 0); lid.rotateX(-0.42); add(lid, 0, 0.235, -0.125, OLIVE);
  const tape = new THREE.BoxGeometry(0.30, 0.07, 0.024); tape.translate(0, 0.13, 0); tape.rotateX(-0.42); add(tape, 0, 0.235, -0.125, TAPE, 1);
  for (let i = 0; i < 7; i++) for (const z of [-0.05, 0.045]) {
    const x = (i - 3) * 0.054; add(new THREE.CylinderGeometry(0.021, 0.021, 0.10, 6), x, 0.25, z, BRASS, 1); add(new THREE.ConeGeometry(0.018, 0.05, 6), x, 0.325, z, TIP, 1);
  }
});

/** A torch next to the eye gets its light thrown straight back (Landmarks.ts does the same for tape). */
const RETRO = /* glsl */`#include <lights_fragment_end>
  #if NUM_SPOT_LIGHTS > 0
    if ( vTint.a > 1.5 ) for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
      IncidentLight torch; getSpotLightInfo( spotLights[ i ], geometryPosition, torch );
      totalEmissiveRadiance += vTint.rgb * torch.color * 0.5 * smoothstep( 1.5, 9.0, length( vViewPosition ) ) * pow( max( dot( torch.direction, geometryViewDir ), 0.0 ), 60.0 );
    }
  #endif`;

export class Drops {
  readonly mesh: THREE.InstancedMesh;
  private time = { value: 0 };
  /** id and position per instance, as last written; the id is times four plus the kind. */
  private was = new Float64Array(MAX * 4); private what = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);

  constructor(scene: THREE.Object3D) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0 });
    m.onBeforeCompile = s => {
      s.uniforms.uTime = this.time;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTint; attribute float aKind, aWhat; varying vec4 vTint; varying vec2 vSweep;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nif ( aKind != aWhat ) transformed = vec3( 0.0 );\nvTint = aTint; vSweep = vec2( position.x + position.y * 0.6, float( gl_InstanceID ) );');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTint; varying vec2 vSweep; uniform float uTime;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb *= vTint.rgb * mix( 1.0, 0.30 + 0.70 * smoothstep( 1.0, 7.0, length( vViewPosition ) ), step( 0.5, vTint.a ) );') // bare metal glares at arm's length
        // A glint runs over tape and brass every few seconds, just enough to catch an eye in the dark.
        .replace('#include <emissivemap_fragment>', 'float glint = ( fract( uTime * 0.36 + vSweep.y * 0.37 ) * 3.2 - 0.9 - vSweep.x ) * 9.0;\ntotalEmissiveRadiance += vTint.rgb * min( vTint.a, 1.0 ) * ( 0.012 + 0.30 * exp( - glint * glint ) );')
        .replace('#include <lights_fragment_end>', RETRO);
    };
    m.customProgramCacheKey = () => 'drops';
    const parts = [can(), heap(), tray()], g = mergeGeometries(parts)!; for (const p of parts) p.dispose(); g.setAttribute('aWhat', this.what);
    this.mesh = new THREE.InstancedMesh(g, m, MAX); this.mesh.name = 'drops'; this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; scene.add(this.mesh);
  }

  /** Every frame, with the last full list. Matrices are only written when the list changed. */
  sync(list: readonly PickupSnap[], dt: number) {
    this.time.value = (this.time.value + dt) % 1000;
    const was = this.was; let n = 0, changed = false;
    for (let i = 0; i < list.length && n < MAX; i++) { const o = n * 4, d = list[i], k = kindOf(d.kind), id = d.id * 4 + k; if (k < 0) continue; if (was[o] !== id || was[o + 1] !== d.p[0] || was[o + 2] !== d.p[1] || was[o + 3] !== d.p[2]) { was[o] = id; was[o + 1] = d.p[0]; was[o + 2] = d.p[1]; was[o + 3] = d.p[2]; changed = true; } n++; }
    if (!changed && n === this.mesh.count) return;
    this.mesh.count = n; n = 0;
    for (let i = 0; i < list.length && n < MAX; i++) {
      const d = list[i], k = kindOf(d.kind); if (k < 0) continue; this.what.setX(n, k);
      this.mesh.setMatrixAt(n++, _m.compose(_p.fromArray(d.p), _q.setFromAxisAngle(UP, d.id * 2.4), k === 2 ? _s.set(d.kind === 'shotgun' ? 2.7 : 1, 1.15, 1) : _s.setScalar(k ? 1.05 + 0.15 * (d.id * 0.618 % 1) : 1.15)));
    }
    this.mesh.instanceMatrix.needsUpdate = this.what.needsUpdate = true;
  }
}
