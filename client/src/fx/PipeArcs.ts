// Lightning is about to strike whoever holds the pipe, and the pipe shows it: current crawls up the iron, hops off it and
// back, and brushes out of the tip into the air. One instanced mesh in the arms' own scene: one draw call, none while the
// pipe is quiet, nothing allocated after the constructor. The light it throws on the hand belongs to the Viewmodel.
import * as THREE from 'three';
import { PIPE, type Viewmodel } from '../fps/Viewmodel';

/** Crawlers wind round the iron, brushes stand on its tip. */
const CRAWL = 8, CSEG = 13, BRUSH = 6, BSEG = 7, SEGS = CRAWL * CSEG + BRUSH * BSEG, STRIDE = 9;
/** Seconds the current keeps one shape, normally and with reduced flashes. */
const HOLD = 0.05, CALM = 0.34;
const BASE = PIPE[0] + 0.20, TIP = PIPE[1], R = PIPE[2];

const VERT = /* glsl */`
attribute vec4 a, b; attribute float power; varying vec2 vUv; varying float vPower;
void main() {
  vec3 p = (modelViewMatrix * vec4(a.xyz, 1.0)).xyz, q = (modelViewMatrix * vec4(b.xyz, 1.0)).xyz, along = normalize(q - p), side = normalize(cross(along, p));
  float end = position.y, w = mix(a.w, b.w, end); vUv = position.xy; vPower = power;
  gl_Position = projectionMatrix * vec4(mix(p - along * a.w * 0.25, q + along * b.w * 0.25, end) + side * position.x * w, 1.0);
}`;
const FRAG = /* glsl */`
varying vec2 vUv; varying float vPower;
void main() {
  float v = abs(vUv.x), wire = 1.0 - smoothstep(0.10, 0.26, v), halo = (1.0 - v) * (1.0 - v);
  gl_FragColor = vec4((vec3(0.80, 0.90, 1.0) * wire * 7.0 + vec3(0.16, 0.32, 1.0) * halo * 1.1) * vPower, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class PipeArcs {
  /** Reduced flashes: the current glides from shape to shape instead of jumping, and its light holds still. */
  gentle = false;
  private mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>; private data = new Float32Array(SEGS * STRIDE); private buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
  /** Sideways kink of every joint, now and next, two numbers each. */
  private was = new Float32Array((SEGS + CRAWL + BRUSH) * 2); private next = new Float32Array(this.was.length);
  private want = 0; private level = 0; private age = 0; private t = 0; private hold = 0;

  /** Before the shaders are warmed (App.ts), so that nothing compiles when the first strike is announced. */
  constructor(private vm: Viewmodel) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf.setUsage(THREE.DynamicDrawUsage); g.setAttribute('a', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); g.setAttribute('b', new THREE.InterleavedBufferAttribute(this.buf, 4, 4)); g.setAttribute('power', new THREE.InterleavedBufferAttribute(this.buf, 1, 8)); g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true }));
    this.mesh.name = 'pipe arcs'; this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 4; vm.scene.add(this.mesh); this.kink(this.was); this.kink(this.next);
  }

  /** 1 when the strike is announced, 0 once it is over or the pipe is away. It grows by itself over the second that is left. */
  set(level: number): void { const l = Math.min(1, Math.max(0, level || 0)); if (l > 0 && this.want === 0) this.age = 0; this.want = l; }

  /** Every frame, after `FpsController.update`. */
  update(dt: number): void {
    const pipe = this.vm.pipe, g = this.mesh.geometry; this.age += dt;
    // There at once, and gone within a tenth of a second.
    this.level += (this.want - this.level) * (1 - Math.exp(-(this.want > this.level ? 30 : 26) * dt)); if (this.want === 0 && this.level < 0.02) this.level = 0;
    if (!pipe || this.level === 0) { g.instanceCount = 0; this.vm.charge = 0; if (!pipe) this.level = 0; return; }
    this.t += dt; const span = this.gentle ? CALM : HOLD; if ((this.hold += dt) >= span) { this.hold %= span; this.was.set(this.next); this.kink(this.next); }
    const grow = 0.55 + 0.45 * Math.min(1, this.age / 0.9), k = this.gentle ? this.hold / span : 1, l = this.level * grow, t = this.t; let s = 0, j = 0;
    for (let i = 0; i < CRAWL; i++) {
      // Each one climbs from the hand to the tip and starts again below; bright in the middle of the way, so none pops in.
      const run = (t * (this.gentle ? 0.5 : 1.1 + 0.13 * i) + i * 0.381) % 1, len = 0.10 + 0.05 * (i % 4), y0 = BASE - 0.06 + (TIP - BASE + 0.02) * run, a0 = i * 2.4 + t * (i & 1 ? 1.7 : -2.1), twist = i & 1 ? 2.6 : -3.3, arch = (i % 3 ? 0.012 : 0.045) * (0.6 + 0.8 * l);
      const p = l * Math.min(1, run * 7, (1 - run) * 5) * (i % 3 ? 0.8 : 1), w = i % 3 ? 0.0075 : 0.010;
      for (let n = 0; n <= CSEG; n++, j++) {
        const f = n / CSEG, bow = Math.sin(Math.PI * f), jx = this.was[j * 2] + (this.next[j * 2] - this.was[j * 2]) * k, jy = this.was[j * 2 + 1] + (this.next[j * 2 + 1] - this.was[j * 2 + 1]) * k, a = a0 + twist * f + jx * 0.7, r = R + 0.003 + arch * bow + Math.abs(jy) * 0.016 * bow, y = Math.min(TIP + 0.02, y0 + len * f + jy * 0.012 * bow);
        this.joint(s, n, CSEG, Math.sin(a) * r, y, Math.cos(a) * r, w * (0.45 + 0.75 * bow), p); if (n < CSEG) s++;
      }
    }
    for (let i = 0; i < BRUSH; i++) {
      const a = i * 1.047 + 0.35 * Math.sin(t * 2.3 + i * 2), len = (0.07 + 0.035 * (i % 3)) * (0.5 + 0.9 * l), sx = Math.sin(a), sz = Math.cos(a);
      for (let n = 0; n <= BSEG; n++, j++) {
        const f = n / BSEG, jx = this.was[j * 2] + (this.next[j * 2] - this.was[j * 2]) * k, jy = this.was[j * 2 + 1] + (this.next[j * 2 + 1] - this.was[j * 2 + 1]) * k, r = 0.012 + len * 0.75 * f, q = 0.022 * f;
        this.joint(s, n, BSEG, sx * r + jx * q, TIP - 0.01 + len * f * (1.1 - 0.5 * f) + jy * q, sz * r + jy * q, 0.0085 * (1 - 0.8 * f), l * (1 - 0.6 * f)); if (n < BSEG) s++;
      }
    }
    this.vm.charge = l * (this.gentle ? 0.8 : 0.8 + 0.2 * Math.abs(this.next[0]));
    pipe.updateWorldMatrix(true, false); this.mesh.matrix.copy(pipe.matrixWorld); this.mesh.matrixWorldNeedsUpdate = true; this.buf.needsUpdate = true; g.instanceCount = SEGS;
  }
  /** A new match: quiet iron. */
  clear(): void { this.want = this.level = 0; this.mesh.geometry.instanceCount = 0; this.vm.charge = 0; }

  private kink(d: Float32Array) { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  /** Joint n closes the segment before it and opens the next. */
  private joint(s: number, n: number, last: number, x: number, y: number, z: number, w: number, power: number) {
    const d = this.data; if (n > 0) { const o = (s - 1) * STRIDE + 4; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = w; }
    if (n < last) { const o = s * STRIDE; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = w; d[o + 8] = power; }
  }
}
