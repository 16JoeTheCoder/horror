// Light that hangs in the air: soft cones that add up over the picture and light nothing. One draw call for all of them, none while there are none.
import * as THREE from 'three';

const MAX = 16, SIDES = 28, RINGS = 6;
const _z = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _m = new THREE.Matrix4(), _c = new THREE.Color();

const VERT = /* glsl */`
varying float vAlong; varying vec3 vN, vAt;
void main() {
  // The cone is scaled unevenly, so its normal is worked out from the axes and not from the mesh.
  vec3 X = instanceMatrix[ 0 ].xyz, Y = instanceMatrix[ 1 ].xyz, Z = instanceMatrix[ 2 ].xyz; float r = length( X ), l = length( Z ), a = max( length( position.xy ), 1e-4 );
  vec3 out_ = ( X * position.x + Y * position.y ) / ( r * a ); vN = normalize( out_ * l - Z / l * r );
  vAlong = position.z; vColor = instanceColor; vAt = ( instanceMatrix * vec4( position, 1.0 ) ).xyz; gl_Position = projectionMatrix * viewMatrix * vec4( vAt, 1.0 );
}`;
const FRAG = /* glsl */`
uniform float uThick; varying float vAlong; varying vec3 vN, vAt;
void main() {
  vec3 e = vAt - cameraPosition; float d = length( e ), face = abs( dot( normalize( vN ), e / max( d, 1e-3 ) ) );
  // Seen edge on a cone has no edge; close to the lens it is not there; at its far end it has run out.
  float k = smoothstep( 0.0, 0.75, face ) * smoothstep( 0.0, 0.05, vAlong ) * ( 1.0 - vAlong ) * ( 1.0 - vAlong ) / ( 0.25 + 3.0 * vAlong ) * smoothstep( 0.4, 2.4, d ) * exp( - uThick * uThick * d * d );
  gl_FragColor = vec4( vColor * k, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Cones {
  private mesh: THREE.InstancedMesh; private n = 0; private thick = { value: 0 };
  constructor(private scene: THREE.Scene, name = 'beams') {
    const pos: number[] = [], idx: number[] = []; for (let r = 0; r <= RINGS; r++) for (let i = 0; i < SIDES; i++) { const a = i / SIDES * Math.PI * 2, t = Math.max(0.004, (r / RINGS) ** 1.6); pos.push(Math.cos(a) * t, Math.sin(a) * t, t); if (r) { const j = (i + 1) % SIDES, u = (r - 1) * SIDES, v = r * SIDES; idx.push(u + i, u + j, v + j, u + i, v + j, v + i); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({ name, vertexShader: VERT.replace('varying float', 'varying vec3 vColor; varying float'), fragmentShader: FRAG.replace('varying float', 'varying vec3 vColor; varying float'), uniforms: { uThick: this.thick }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true });
    const m = this.mesh = new THREE.InstancedMesh(g, mat, MAX); m.name = name; m.setColorAt(0, _c.setScalar(0)); m.count = 0; m.frustumCulled = false; m.renderOrder = 4; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor!.setUsage(THREE.DynamicDrawUsage); scene.add(m);
  }
  begin() { this.n = 0; }
  /** From `at` along `dir` (length 1), `long` metres, half as wide as `half` radians. power 1 = a torch in haze. */
  put(at: THREE.Vector3, dir: THREE.Vector3, long: number, half: number, color: THREE.Color, power: number) {
    if (this.n >= MAX || power <= 0.004) return; const r = Math.tan(half) * long; _z.copy(dir); _x.set(_z.z, 0, -_z.x); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); _x.normalize(); _y.crossVectors(_z, _x);
    _m.makeBasis(_x.multiplyScalar(r), _y.multiplyScalar(r), _z.multiplyScalar(long)).setPosition(at); this.mesh.setMatrixAt(this.n, _m); this.mesh.setColorAt(this.n++, _c.copy(color).multiplyScalar(power));
  }
  end() {
    this.thick.value = (this.scene.fog as THREE.FogExp2 | null)?.density ?? 0; const m = this.mesh; if (!this.n && !m.count) return; m.count = this.n; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true;
  }
  clear() { this.begin(); this.end(); }
}
