// Mercy ammo: open ammunition cans on the ground, all of them in one instanced call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PickupSnap } from '../../../shared/protocol';

const MAX = 32;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/** The reflective bands are brighter than white: like road signs they throw the torch straight back, and stay dull without it. */
const OLIVE = [0.10, 0.115, 0.06], DARK = [0.035, 0.04, 0.03], TAPE = [1.15, 0.78, 0.07], BRASS = [0.62, 0.33, 0.07], TIP = [0.42, 0.13, 0.05];
function can(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, c: number[], shine = 0) => {
    const n = g.toNonIndexed(); g.dispose(); n.deleteAttribute('uv'); n.translate(x, y, z); n.computeVertexNormals(); const k = n.attributes.position.count, a = new Float32Array(k * 4);
    for (let i = 0; i < k; i++) a.set([c[0], c[1], c[2], shine], i * 4); n.setAttribute('aTint', new THREE.BufferAttribute(a, 4)); parts.push(n);
  };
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
  const g = mergeGeometries(parts)!; for (const p of parts) p.dispose(); return g;
}

export class Drops {
  readonly mesh: THREE.InstancedMesh;
  private time = { value: 0 };
  /** id and position per instance, as last written. */
  private was = new Float64Array(MAX * 4);

  constructor(scene: THREE.Object3D) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0 });
    m.onBeforeCompile = s => {
      s.uniforms.uTime = this.time;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTint; varying vec4 vTint; varying vec2 vSweep;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = aTint; vSweep = vec2( position.x + position.y * 0.6, float( gl_InstanceID ) );');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTint; varying vec2 vSweep; uniform float uTime;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb *= vTint.rgb;')
        // A glint runs over tape and brass every few seconds, just enough to catch an eye in the dark.
        .replace('#include <emissivemap_fragment>', 'float glint = ( fract( uTime * 0.36 + vSweep.y * 0.37 ) * 3.2 - 0.9 - vSweep.x ) * 9.0;\ntotalEmissiveRadiance += vTint.rgb * vTint.a * ( 0.012 + 0.30 * exp( - glint * glint ) );');
    };
    m.customProgramCacheKey = () => 'drops';
    this.mesh = new THREE.InstancedMesh(can(), m, MAX); this.mesh.name = 'drops'; this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; scene.add(this.mesh);
  }

  /** Every frame, with the last full list. Matrices are only written when the list changed. */
  sync(list: readonly PickupSnap[], dt: number) {
    this.time.value = (this.time.value + dt) % 1000;
    const was = this.was; let n = 0, changed = false;
    for (let i = 0; i < list.length && n < MAX; i++) if (list[i].kind === 'ammo') { const o = n * 4, d = list[i]; if (was[o] !== d.id || was[o + 1] !== d.p[0] || was[o + 2] !== d.p[1] || was[o + 3] !== d.p[2]) { was[o] = d.id; was[o + 1] = d.p[0]; was[o + 2] = d.p[1]; was[o + 3] = d.p[2]; changed = true; } n++; }
    if (!changed && n === this.mesh.count) return;
    this.mesh.count = n; n = 0;
    for (let i = 0; i < list.length && n < MAX; i++) {
      const d = list[i]; if (d.kind !== 'ammo') continue;
      this.mesh.setMatrixAt(n++, _m.compose(_p.fromArray(d.p), _q.setFromAxisAngle(UP, d.id * 2.4), _s.setScalar(1.15)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
