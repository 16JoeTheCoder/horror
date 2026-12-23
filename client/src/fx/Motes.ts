// Glow, sparks and smoke of everything that burns or blows up: soft quads in one instanced draw call, none while the air is clear.
// Premultiplied: a = 0 only adds light, a = 1 only hides what is behind, so flames and smoke share one material and one order.
import * as THREE from 'three';

/** Floats per quad: middle, size; colour, cover; the way it is drawn out, turn. */
const STRIDE = 12;
const VERT = /* glsl */`
attribute vec4 a, b, c; varying vec2 vUv; varying vec4 vCol; varying float vSpark;
void main() {
  vec4 at = modelViewMatrix * vec4(a.xyz, 1.0); vec3 dir = (modelViewMatrix * vec4(c.xyz, 0.0)).xyz; float len = length(dir.xy); vUv = position.xy; vSpark = step(1e-5, dot(c.xyz, c.xyz));
  vec2 y = len > 1e-5 ? dir.xy / len : vec2(sin(c.w), cos(c.w)), x = vec2(y.y, -y.x); at.xy += (x * position.x + y * position.y) * a.w + dir.xy * position.y * vSpark;
  float far = -at.z; vCol = vec4(b.rgb, b.a) * exp(-far * far * 0.0009) * smoothstep(0.05, 0.05 + a.w * 0.9, far); gl_Position = projectionMatrix * at; // a cloud thins out before the lens goes through it
}`;
const FRAG = /* glsl */`
varying vec2 vUv; varying vec4 vCol; varying float vSpark;
void main() {
  float d = dot(vUv, vUv); if (d > 1.0) discard; float soft = (1.0 - d) * (1.0 - d), k = mix(soft * (0.80 + 0.20 * sin(vUv.x * 7.0 + vUv.y * 3.0) * sin(vUv.y * 8.0 - vUv.x * 4.0)), soft, vSpark);
  gl_FragColor = vec4(vCol.rgb * k, vCol.a * k);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
export interface Mote {
  life: number; /** Radius at birth and at the end, metres. */ from: number; to: number; r: number; g: number; b: number;
  /** 0 = pure light, 1 = pure smoke. */ cover: number; /** Metres per second squared, + = up. */ lift: number; /** Share of its speed it loses per second. */ drag: number; /** Seconds of its own way it is drawn out over; 0 = round. */ streak: number;
}

export class Motes {
  private live: Float32Array; private str: Float32Array; private data: Float32Array; private buf: THREE.InstancedInterleavedBuffer; private mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private pos: Float32Array; private vel: Float32Array; private kind: (Mote | null)[]; private next = 0; private busy = 0;
  constructor(private scene: THREE.Object3D, private max = 260) {
    this.data = new Float32Array(max * STRIDE); this.pos = new Float32Array(max * 4); this.vel = new Float32Array(max * 3); this.live = new Float32Array(max); this.str = new Float32Array(max); this.kind = new Array<Mote | null>(max).fill(null);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1); this.buf.setUsage(THREE.DynamicDrawUsage); const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    ['a', 'b', 'c'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4))); g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation });
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'motes'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; scene.add(this.mesh);
  }
  /** k = how strong, on top of what the kind says. The kind is kept, not copied: hand in the same object every time. */
  add(m: Mote, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, k = 1, turn = Math.random() * 6.283): void {
    const i = this.next = (this.next + 1) % this.max; if (!this.kind[i]) this.busy++; this.kind[i] = m; this.live[i] = 0; const p = i * 4; this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z; this.pos[p + 3] = turn; const v = i * 3; this.vel[v] = vx; this.vel[v + 1] = vy; this.vel[v + 2] = vz; this.str[i] = k;
  }
  /** Every frame. */
  update(dt: number): void {
    const g = this.mesh.geometry; if (!this.busy) { g.instanceCount = 0; return; } const d = this.data; let n = 0;
    for (let i = 0; i < this.max; i++) {
      const m = this.kind[i]; if (!m) continue; const t = this.live[i] += dt / m.life; if (t >= 1) { this.kind[i] = null; this.busy--; continue; }
      const p = i * 4, v = i * 3, slow = Math.exp(-m.drag * dt), o = n++ * STRIDE; this.vel[v] *= slow; this.vel[v + 1] = this.vel[v + 1] * slow + m.lift * dt; this.vel[v + 2] *= slow;
      const x = this.pos[p] += this.vel[v] * dt, y = this.pos[p + 1] += this.vel[v + 1] * dt, z = this.pos[p + 2] += this.vel[v + 2] * dt;
      // There at once when it is light, swelling in when it is smoke; both leave softly.
      const k = this.str[i] * Math.min(1, t / (0.02 + 0.13 * m.cover)) * (1 - t) ** (m.cover > 0 ? 1.3 : 0.8), s = m.streak;
      d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = m.from + (m.to - m.from) * Math.sqrt(t); d[o + 4] = m.r * k; d[o + 5] = m.g * k; d[o + 6] = m.b * k; d[o + 7] = m.cover * Math.min(1, k); d[o + 8] = this.vel[v] * s; d[o + 9] = this.vel[v + 1] * s; d[o + 10] = this.vel[v + 2] * s; d[o + 11] = this.pos[p + 3] + t * 0.7;
    }
    g.instanceCount = n; if (n) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, n * STRIDE); this.buf.needsUpdate = true; }
  }
  clear(): void { this.kind.fill(null); this.busy = 0; this.mesh.geometry.instanceCount = 0; }
  dispose(): void { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
