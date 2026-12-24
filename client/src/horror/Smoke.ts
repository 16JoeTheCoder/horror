// Black smoke where a haunter was a moment ago. One Points object for all of it.
import * as THREE from 'three';
import type { Vec3 } from '../../../shared/protocol';

const N = 90, LIFE = 1.9;
export class Smoke {
  private at = new Float32Array(N * 3); private age = new Float32Array(N).fill(9); private v = new Float32Array(N * 3); private next = 0; readonly points: THREE.Points;
  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.at, 3)); g.setAttribute('age', new THREE.BufferAttribute(this.age, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      vertexShader: 'attribute float age; varying float a; void main(){ a = age; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = a > 1.0 ? 0.0 : (0.5 + 1.5 * a) * 620.0 / max(0.4, -p.z); }',
      fragmentShader: 'varying float a; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float k = smoothstep(1.0, 0.1, d) * (1.0 - a) * 0.5; if (k < 0.01) discard; gl_FragColor = vec4(0.004, 0.004, 0.006, k); }' }));
    this.points.frustumCulled = false; this.points.visible = false; scene.add(this.points);
  }
  burst(p: Vec3) { for (let n = 0; n < 30; n++) { const i = this.next++ % N, a = Math.random() * 6.283, r = 0.2 + Math.random() * 1.3; this.age[i] = 0; this.at.set([p[0], p[1] + Math.random() * 2.2, p[2]], i * 3); this.v.set([Math.cos(a) * r, 0.25 + Math.random() * 0.8, Math.sin(a) * r], i * 3); } this.points.visible = true; }
  update(dt: number) {
    if (!this.points.visible) return; let live = false;
    for (let i = 0; i < N; i++) if (this.age[i] < 1) { live = true; this.age[i] += dt / LIFE; for (let k = 0; k < 3; k++) { this.at[i * 3 + k] += this.v[i * 3 + k] * dt; this.v[i * 3 + k] *= 1 - 1.4 * dt; } }
    this.points.visible = live; const g = this.points.geometry; g.attributes.position.needsUpdate = g.attributes.age.needsUpdate = true;
  }
  clear() { this.age.fill(9); this.points.visible = false; }
}
