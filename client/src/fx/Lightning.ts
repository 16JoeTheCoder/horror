// Lightning: the bolt itself, and what it leaves where it hits somebody. The flash belongs to world/Storm.ts.
// Bolt, sparks and scorched ground share one instanced mesh, so all of it together is one draw call, and none while
// nothing is there. Everything is allocated in the constructor.
import * as THREE from 'three';
import type { Vec3 } from '../../../shared/protocol';
import { FlashGate } from './Effects';

const LIFE = 0.25, SWELL = 1.4, SCORCH_SEC = 45, SCORCH_R = 1.5, TOP = 88;
const SCORCHES = 3, SPARKS = 56, BOLTS = 2, MAIN = 64, BRANCHES = 7, BRANCH = 9, TWIGS = 8, TWIG = 9;
const SEGS = MAIN + BRANCHES * BRANCH + TWIGS * TWIG, MAX = SCORCHES + SPARKS + BOLTS * SEGS, STRIDE = 16;
/** What an instance is. 0 and 1 are the two bolts, so each can fade on its own. */
const SPARK = 2, SCORCH = 3;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

const VERT = /* glsl */`
attribute vec4 prev, a, b, next; // xyz of four neighbouring points; w = kind, width at a, width at b, power
uniform vec2 beat; uniform float now; varying vec2 vUv; varying float vKind, vPower;
vec3 side(vec3 along, vec3 eye) { vec3 s = cross(along, eye); return s / max(length(s), 1e-5); }
void main() {
  vKind = prev.w; vUv = position.xy;
  if (vKind > ${SCORCH - 0.5}) { // lies on the ground: a = centre and radius, b = slope and birth
    vec3 n = b.xyz, t = normalize(cross(n, vec3(0.0, 0.0, 1.0))), u = cross(n, t); vUv.y = vUv.y * 2.0 - 1.0; vPower = now - b.w;
    vec4 v = modelViewMatrix * vec4(a.xyz + (t * vUv.x + u * vUv.y) * a.w, 1.0); gl_Position = projectionMatrix * v;
    float d = length(v.xyz); vec4 lift = projectionMatrix * vec4(v.xyz * (1.0 - min(0.3, 0.25 / max(d, 0.1))), 1.0); // rough ground must not poke through
    if (lift.w > 0.0) gl_Position.z = lift.z / lift.w * gl_Position.w;
    return;
  }
  vec3 A = (modelViewMatrix * vec4(a.xyz, 1.0)).xyz, B = (modelViewMatrix * vec4(b.xyz, 1.0)).xyz; bool far = position.y > 0.5; vec3 at = far ? B : A, own = side(B - A, at);
  vec3 other = far ? side((modelViewMatrix * vec4(next.xyz, 1.0)).xyz - B, at) : side(A - (modelViewMatrix * vec4(prev.xyz, 1.0)).xyz, at);
  // Neighbours share one mitred edge: bends neither gap nor overlap into bright beads.
  vec3 m = own + other; float l = length(m); m = l > 0.5 ? m / l : own;
  float w = (far ? b.w : a.w) * max(0.13, -at.z * 0.0125) / max(0.6, dot(m, own)); // never thinner than about two pixels, however far
  vPower = next.w * (vKind < 0.5 ? beat.x : vKind < 1.5 ? beat.y : 1.0);
  gl_Position = projectionMatrix * vec4(at + m * position.x * w, 1.0);
  if (gl_Position.w > 0.0) gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999); // the top of a far bolt lies behind the far plane
}`;
const FRAG = /* glsl */`
uniform float core; varying vec2 vUv; varying float vKind, vPower;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
void main() {
  if (vKind > ${SCORCH - 0.5}) {
    float r = length(vUv), n = noise(vUv * 5.0 + 9.0), ray = noise(vUv / max(r, 0.05) * 3.1 + 20.0), burnt = 1.0 - smoothstep(0.25, 0.95, r + (0.5 - ray) * 0.55 + (n - 0.5) * 0.25);
    float coal = smoothstep(0.60, 0.90, noise(vUv * 34.0 + 3.0) * (0.35 + 0.9 * noise(vUv * 4.5 + 31.0))) * burnt * (1.0 - smoothstep(0.1, 0.8, r));
    gl_FragColor = vec4(vec3(1.0, 0.26, 0.05) * coal * 3.5 * exp(-0.7 * vPower), 0.93 * burnt * (1.0 - smoothstep(${(SCORCH_SEC - 10).toFixed(1)}, ${SCORCH_SEC.toFixed(1)}, vPower)));
  } else {
    float v = abs(vUv.x), wire = 1.0 - smoothstep(0.10, 0.24, v), glow = (1.0 - v) * (1.0 - v) * (1.0 - v);
    gl_FragColor = vec4(vKind > ${SPARK - 0.5} ? vec3(1.0, 0.42, 0.10) * (wire * 6.0 + glow) * vPower : (vec3(0.85, 0.90, 1.0) * wire * core + vec3(0.30, 0.38, 1.0) * glow * 0.9) * vPower, 0.0);
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Lightning {
  /** For photosensitive players: the bolt swells and fades once, slowly, at 40% brightness. */
  gentle = false;
  /** Terrain height, if known. A strike in the woods arrives at height 0 and is put on the real ground with it. */
  ground: ((x: number, z: number) => number) | null = null;
  private mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>; private data = new Float32Array(MAX * STRIDE); private buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private bolts = Array.from({ length: BOLTS }, () => ({ data: new Float32Array(SEGS * STRIDE), age: LIFE, life: LIFE, soft: false })); private gate = new FlashGate();
  private sparks = Array.from({ length: SPARKS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 1, floor: 0 }));
  private burns = Array.from({ length: SCORCHES }, () => ({ x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, born: -1e9 }));
  private pts = new Float32Array((MAIN + 1) * 3); private seg = 0; private now = 0; private nextBurn = 0;

  constructor(scene: THREE.Object3D) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf.setUsage(THREE.DynamicDrawUsage); ['prev', 'a', 'b', 'next'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4))); g.instanceCount = 0;
    // Added light has alpha 0, burnt ground has alpha and no light: one blend mode draws both.
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { beat: { value: new THREE.Vector2() }, core: { value: 16 }, now: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; scene.add(this.mesh);
  }

  /** p and power from the `lightning` event. hit = it struck a player (delay 0): sparks and scorched ground as well. */
  strike(p: Vec3, power: number, hit = false): void {
    const [x, , z] = p, y = hit || !this.ground ? p[1] : this.ground(x, z);
    if (!(this.gentle && this.bolts.some(b => b.age < b.life)) && this.gate.pass(this.now)) this.draw(x, y, z, power, hit); // a swell is never cut short by the next
    if (!hit) return;
    const b = this.burns[this.nextBurn = (this.nextBurn + 1) % SCORCHES], f = this.ground; b.x = x; b.y = f ? f(x, z) : y; b.z = z; b.born = this.now;
    const nx = f ? f(x - 0.8, z) - f(x + 0.8, z) : 0, nz = f ? f(x, z - 0.8) - f(x, z + 0.8) : 0, n = Math.hypot(nx, 1.6, nz); b.nx = nx / n; b.ny = 1.6 / n; b.nz = nz / n;
    for (const s of this.sparks) {
      const a = rnd(0, 6.28), v = rnd(1.5, 6.5); s.x = x; s.y = y + rnd(0.05, 1.3); s.z = z; s.vx = Math.sin(a) * v; s.vy = rnd(0.5, 6); s.vz = Math.cos(a) * v; s.t = s.life = rnd(0.35, 1.1); s.floor = b.y + 0.03;
    }
  }

  private draw(x: number, y: number, z: number, power: number, hit: boolean) {
    const k = this.bolts[0].life - this.bolts[0].age <= this.bolts[1].life - this.bolts[1].age ? 0 : 1, bolt = this.bolts[k], q = this.pts;
    bolt.life = this.gentle ? SWELL : LIFE; bolt.soft = this.gentle; bolt.age = 0; this.seg = 0; const lean = rnd(0, 6.28), off = rnd(4, 16), bright = 0.55 + 0.45 * Math.min(1, Math.max(0, power));
    // Points crowd towards the ground, because that is the end a player may stand next to.
    this.line(MAIN, x, y - 0.1, z, x + Math.sin(lean) * off, y + TOP, z + Math.cos(lean) * off, 2.1, 0.24);
    for (let i = 1; i < MAIN; i++) { const w = Math.min(1, (q[i * 3 + 1] - y) / 6); q[i * 3] = x + (q[i * 3] - x) * w; q[i * 3 + 2] = z + (q[i * 3 + 2] - z) * w; } // it comes down on the spot, not beside it
    this.write(bolt.data, k, MAIN, 1, 1, bright);
    const main = this.trunk; main.set(q);
    for (let i = 0; i < BRANCHES; i++) {
      const s = Math.floor(rnd(14, 54)) * 3, a = rnd(0, 6.28), h = main[s + 1] - y, len = Math.min(24, rnd(0.35, 0.8) * h + 1.5);
      this.line(BRANCH, main[s], main[s + 1], main[s + 2], main[s] + Math.sin(a) * len * 0.8, Math.max(y + 0.6, main[s + 1] - len * rnd(0.3, 0.8)), main[s + 2] + Math.cos(a) * len * 0.8, 1, 0.24); this.write(bolt.data, k, BRANCH, 0.6, 0.3, bright * 0.5);
    }
    for (let i = 0; i < TWIGS; i++) { // on a player they reach for the ground around them, elsewhere they fray the trunk
      const s = Math.floor(hit ? rnd(6, 20) : rnd(12, 38)) * 3, a = i * 0.785 + rnd(-0.4, 0.4), len = hit ? rnd(0.5, 1.7) : rnd(0.8, 3.4);
      this.line(TWIG, main[s], main[s + 1], main[s + 2], main[s] + Math.sin(a) * len, hit ? y : main[s + 1] - len * rnd(0.1, 0.9), main[s + 2] + Math.cos(a) * len, 1, 0.3); this.write(bolt.data, k, TWIG, 0.4, 0.2, bright * 0.4);
    }
  }

  /** Every frame. */
  update(dt: number): void {
    const u = this.mesh.material.uniforms; let n = 0; const d = this.data; this.now += dt; u.now.value = this.now;
    for (const b of this.burns) if (this.now - b.born < SCORCH_SEC) this.put(n++, SCORCH, 0, 0, 0, b.x, b.y + 0.02, b.z, SCORCH_R, b.nx, b.ny, b.nz, b.born, 0, 0, 0, 1);
    const still = n; // scorched ground fades in the shader, so alone it needs no upload
    for (const s of this.sparks) {
      if (s.t <= 0) continue; s.t -= dt; s.vy -= 12 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; if (s.y < s.floor && s.vy < 0) { s.y = s.floor; s.vy *= -0.38; s.vx *= 0.6; s.vz *= 0.6; }
      const l = 0.04, ax = s.x - s.vx * l, ay = s.y - s.vy * l, az = s.z - s.vz * l; if (s.t > 0) this.put(n++, SPARK, ax, ay, az, ax, ay, az, 0.03, s.x, s.y, s.z, 0.11, s.x, s.y, s.z, s.t / s.life);
    }
    for (let k = 0; k < BOLTS; k++) {
      const b = this.bolts[k], t = b.age; if (t >= b.life) continue;
      // One flash, never a flicker: world/Storm.ts flickers the sky, and both together must stay within three a second.
      u.beat.value.setComponent(k, b.soft ? 0.4 * Math.sin(Math.PI * t / SWELL) ** 2 : t < 0.07 ? 1 : (1 - (t - 0.07) / (LIFE - 0.07)) ** 1.5); u.core.value = b.soft ? 1 : 16;
      d.set(b.data, n * STRIDE); n += SEGS; b.age += dt;
    }
    const g = this.mesh.geometry; if (n > still || g.instanceCount !== n) this.buf.needsUpdate = true; g.instanceCount = n;
  }
  /** A new match or world: nothing left on the ground. */
  clear(): void { for (const b of this.bolts) b.life = 0; for (const s of this.sparks) s.t = 0; for (const b of this.burns) b.born = -1e9; this.mesh.geometry.instanceCount = 0; }

  private trunk = new Float32Array((MAIN + 1) * 3);
  /** A jagged line of n segments in pts. crowd > 1 moves its points towards the start. */
  private line(n: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, crowd: number, jag: number) {
    const q = this.pts, e = n * 3; q[0] = x0; q[1] = y0; q[2] = z0; q[e] = x1; q[e + 1] = y1; q[e + 2] = z1; this.bend(0, n, n, crowd, jag);
  }
  private bend(lo: number, hi: number, n: number, crowd: number, jag: number) {
    if (hi - lo < 2) return; const q = this.pts, m = (lo + hi) >> 1, f = (i: number) => Math.pow(i / n, crowd), k = (f(m) - f(lo)) / (f(hi) - f(lo)), i = lo * 3, j = hi * 3, o = m * 3, d = Math.hypot(q[j] - q[i], q[j + 1] - q[i + 1], q[j + 2] - q[i + 2]), r = jag * d / (1 + d / 18); // kinks, not detours
    q[o] = q[i] + (q[j] - q[i]) * k + rnd(-r, r); q[o + 1] = q[i + 1] + (q[j + 1] - q[i + 1]) * k + rnd(-r, r) * 0.35; q[o + 2] = q[i + 2] + (q[j + 2] - q[i + 2]) * k + rnd(-r, r);
    this.bend(lo, m, n, crowd, jag); this.bend(m, hi, n, crowd, jag);
  }
  /** pts to segments. Every segment knows both neighbours, for the mitre. */
  private write(d: Float32Array, kind: number, n: number, w0: number, w1: number, power: number) {
    const q = this.pts;
    for (let i = 0; i < n; i++) {
      const o = this.seg++ * STRIDE, a = i * 3, b = a + 3, first = i === 0, last = i === n - 1;
      for (let c = 0; c < 3; c++) { d[o + c] = first ? 2 * q[a + c] - q[b + c] : q[a - 3 + c]; d[o + 4 + c] = q[a + c]; d[o + 8 + c] = q[b + c]; d[o + 12 + c] = last ? 2 * q[b + c] - q[a + c] : q[b + 3 + c]; }
      d[o + 3] = kind; d[o + 7] = w0 + (w1 - w0) * i / n; d[o + 11] = w0 + (w1 - w0) * (i + 1) / n; d[o + 15] = power;
    }
  }
  private put(i: number, kind: number, px: number, py: number, pz: number, ax: number, ay: number, az: number, aw: number, bx: number, by: number, bz: number, bw: number, nx: number, ny: number, nz: number, power: number) {
    const d = this.data, o = i * STRIDE; d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = kind; d[o + 4] = ax; d[o + 5] = ay; d[o + 6] = az; d[o + 7] = aw; d[o + 8] = bx; d[o + 9] = by; d[o + 10] = bz; d[o + 11] = bw; d[o + 12] = nx; d[o + 13] = ny; d[o + 14] = nz; d[o + 15] = power;
  }
}
