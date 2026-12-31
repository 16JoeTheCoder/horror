// Where to go next, as a box of light around it and a thin pillar above, for the moment you look up in the fog and do not know
// the way. Amber: go there. Cyan: something that wants your hands. One draw call for all of them, none while there are none.
import * as THREE from 'three';
import type { BeaconSnap } from '../../../shared/protocol';

const MAX = 24;
/** Half the box, the pillar above it and its half width, metres. */
const HALF = 0.7, TALL = 20, THIN = 0.24;
/** Seconds from nothing to all of it, and back. */
const FADE = 0.6;
const GO = new THREE.Color(1.0, 0.52, 0.14), WORK = new THREE.Color(0.16, 0.78, 1.0);
/** What one puts, turns, types or mends there. Shared with the map. */
export const isWork = (label: string) => /\b(KEY|CODE|SOCKET|INLET|SWITCH|BREAKER|VALVE|LEVER|WHEEL|FIX|START)\b/.test(label);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

const VERT = /* glsl */`
attribute float aPillar; varying vec3 vColor; varying vec2 vUv; varying float vPillar, vUp, vFar;
void main() {
  vUv = uv; vPillar = aPillar; vUp = position.y * 0.5 + 0.5; vColor = instanceColor;
  vec4 at = viewMatrix * instanceMatrix * vec4( position, 1.0 ); vFar = length( at.xyz ); gl_Position = projectionMatrix * at;
}`;
const FRAG = /* glsl */`
varying vec3 vColor; varying vec2 vUv; varying float vPillar, vUp, vFar;
void main() {
  float k;
  if ( vPillar > 0.5 ) { float x = 1.0 - abs( vUv.x * 2.0 - 1.0 ); k = 0.34 * x * x * ( 1.0 - vUp ) * ( 1.0 - vUp ) * smoothstep( 5.0, 18.0, vFar ); if ( abs( vUp - 0.5 ) > 0.4999 ) k = 0.0; }
  else {
    // A line of the same few pixels at any distance, a soft glow beside it, and a breath of light in between.
    vec2 e = min( vUv, 1.0 - vUv ); float d = min( e.x, e.y ), w = max( fwidth( d ), 1e-4 ); k = 0.85 * ( 1.0 - smoothstep( w * 0.8, w * 2.2, d ) ) + 0.22 * exp( - d * 11.0 ) + 0.035;
  }
  // The fog takes most of it but never all.
  gl_FragColor = vec4( vColor * k * mix( 0.36, 1.0, exp( - vFar * vFar * 0.00042 ) ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Mark { key: string; p: THREE.Vector3; work: boolean; k: number; on: boolean }

export class Beacons {
  gentle = false;
  /** In the dark wood there is the drone and the arrow: no pillar over the trees, and the box only for somebody who is nearly there. */
  quiet = false;
  private mesh: THREE.InstancedMesh; private marks: Mark[] = []; private t = 0;
  constructor(scene: THREE.Scene) {
    const g = new THREE.BoxGeometry(2, 2, 2), pillar = new Float32Array(MAX * 2); for (let i = 0; i < MAX; i++) pillar[i * 2 + 1] = 1; g.setAttribute('aPillar', new THREE.InstancedBufferAttribute(pillar, 1));
    const mat = new THREE.ShaderMaterial({ name: 'beacons', vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true });
    const m = this.mesh = new THREE.InstancedMesh(g, mat, MAX * 2); m.name = 'beacons'; m.setColorAt(0, _c.setScalar(0)); m.count = 0; m.frustumCulled = false; m.renderOrder = 3; m.matrixAutoUpdate = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor!.setUsage(THREE.DynamicDrawUsage); scene.add(m);
  }
  /** The whole list, whenever the server sends one. What is still on it does not blink; what moved a little (a core in somebody's hands) is followed. */
  set(list: readonly BeaconSnap[]): void {
    for (const m of this.marks) m.on = false;
    for (const b of list) {
      _p.fromArray(b.p); let m = this.marks.find(o => !o.on && o.key === b.label && o.p.distanceToSquared(_p) < 9); if (!m) { if (this.marks.length >= MAX) continue; this.marks.push(m = { key: b.label, p: new THREE.Vector3(), work: isWork(b.label), k: 0, on: true }); }
      m.p.copy(_p); m.on = true;
    }
  }
  /** Every frame. */
  update(dt: number, eye: THREE.Vector3): void {
    this.t += dt; let n = 0; const beat = this.gentle ? 0.8 : 0.72 + 0.28 * Math.sin(this.t * 3.1), size = this.gentle ? 1 : 1 + 0.04 * Math.sin(this.t * 3.1);
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i]; m.k = THREE.MathUtils.clamp(m.k + (m.on ? dt : -dt) / FADE, 0, 1); if (!m.on && m.k === 0) { this.marks.splice(i, 1); continue; }
      // At arm's length you have found it, and the box would only be in the way.
      const near = THREE.MathUtils.smoothstep(m.p.distanceTo(eye), 0.9, 2.6), k = m.k * beat * (0.12 + 0.88 * near) * (this.quiet ? 0.8 * (1 - THREE.MathUtils.smoothstep(m.p.distanceTo(eye), 7, 13)) : 1); if (k <= 0) continue; _c.copy(m.work ? WORK : GO).multiplyScalar(k);
      this.mesh.setMatrixAt(n, _m.compose(_p.copy(m.p).setY(m.p.y + 0.12), _q, _s.setScalar(HALF * size))); this.mesh.setColorAt(n++, _c);
      if (this.quiet) continue;
      this.mesh.setMatrixAt(n, _m.compose(_p.copy(m.p).setY(m.p.y + HALF + TALL / 2), _q, _s.set(THIN, TALL / 2, THIN))); this.mesh.setColorAt(n++, _c);
    }
    this.mesh.count = n; if (n) this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
  clear(): void { this.marks.length = 0; this.mesh.count = 0; }
}
