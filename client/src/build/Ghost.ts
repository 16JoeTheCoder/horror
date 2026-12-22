// What you are about to build, standing where it will stand: green if the server will say yes, red if it will not.
// One draw call while building, none otherwise. Its light is its own, so it reads in a blackout.
import * as THREE from 'three';
import type { BuildKind } from '../../../shared/protocol';
import type { Structures } from '../world/Structures';
import { KINDS } from './defs';
import type { Plan } from './Rules';

const YES = new THREE.Color(0.10, 0.95, 0.36), NO = new THREE.Color(1.0, 0.13, 0.07);
// Drawn as an opaque screen of dots instead of glass: no sorting, no doubled faces, whatever the model is made of.
const VERT = /* glsl */`varying vec3 vAt; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * p; }`;
const FRAG = /* glsl */`
uniform vec3 tint; uniform float bad, time; varying vec3 vAt;
void main() {
  vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt))); float rim = 1.0 - abs(dot(n, normalize(vAt)));
  vec2 c = floor(gl_FragCoord.xy / 2.0); float dots = mod(c.x + c.y, 2.0), line = mod(c.x + c.y, 8.0);
  // Allowed: an even screen. Refused: open stripes, so the answer does not hang on telling red from green.
  if (bad > 0.5 ? line > 3.5 : dots > 0.5) discard;
  float up = 0.75 + 0.25 * n.y, k = (0.16 + 0.42 * rim * rim) * up * (1.0 + 0.12 * sin(time * 5.0));
  gl_FragColor = vec4(tint * k * (bad > 0.5 ? 1.6 : 1.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Ghost {
  private mat = new THREE.ShaderMaterial({ name: 'ghost', vertexShader: VERT, fragmentShader: FRAG, uniforms: { tint: { value: YES }, bad: { value: 0 }, time: { value: 0 } } });
  private mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(undefined, this.mat);
  private on = false; private t0 = performance.now();

  constructor(scene: THREE.Object3D, private structures: Structures) {
    const m = this.mesh; m.name = 'ghost'; m.castShadow = m.receiveShadow = m.frustumCulled = false; scene.add(m);
    this.warm(); void structures.ready.then(() => this.warm()); // the shapes come with the models
  }
  /** Too small to see, every shape is drawn once: the shader and the buffers are ready before the first B. */
  private warm() {
    if (this.on) return; const m = this.mesh; let i = 0; m.scale.setScalar(1e-6); m.geometry = this.structures.ghost(KINDS[0]); m.visible = true;
    m.onAfterRender = () => { if (++i < KINDS.length && !this.on) { m.geometry = this.structures.ghost(KINDS[i]); return; } m.onAfterRender = () => {}; if (!this.on) m.visible = false; };
  }

  show(kind: BuildKind, p: Plan): void {
    const m = this.mesh, u = this.mat.uniforms; m.geometry = this.structures.ghost(kind);
    // A hair larger than the real thing, so it does not flicker in what already stands there.
    this.on = m.visible = true; m.scale.setScalar(1.004); m.position.set(p.at[0], p.at[1] + 0.01, p.at[2]); m.rotation.y = p.yaw;
    u.tint.value = p.no ? NO : YES; u.bad.value = p.no ? 1 : 0; u.time.value = ((performance.now() - this.t0) / 1000) % 1000;
  }
  hide(): void { if (this.on) this.on = this.mesh.visible = false; }
}
