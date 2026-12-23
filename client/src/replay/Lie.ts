// A rule that did not hold: for two seconds one of the screens in the security room shows somebody standing where nobody stands. Only the
// one who was picked sees it. It takes the live picture of Cctv.ts and puts a figure into it, so everything else on the screen stays true.
import * as THREE from 'three';
import type { GameEvent } from '../../../shared/protocol';

const SEC = 2.1, W = 256, H = 144;
const FRAG = /* glsl */`
uniform sampler2D tLive; uniform float t, calm, flip; varying vec2 vUv;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float limb(vec2 p, vec2 a, vec2 b, float ra, float rb) { vec2 d = b - a; float k = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0); return length(p - a - d * k) - mix(ra, rb, k); }
void main() {
  float beat = floor(t * 12.0), edge = max(smoothstep(0.22, 0.0, t), smoothstep(${(SEC - 0.18).toFixed(2)}, ${SEC.toFixed(2)}, t)), row = floor(vUv.y * ${H}.0); vec2 uv = vUv; uv.x += (hash(vec2(row, beat)) - 0.5) * 0.12 * edge * (1.0 - calm);
  vec3 live = texture2D(tLive, uv).rgb; vec2 p = (uv - vec2(0.5 + 0.17 * flip, 0.20)) * vec2(1.7778, 1.0) * 1.9; // feet at the origin, 1 = its height
  // Straight, arms down, the head a little to one side, and too long in the neck.
  float d = min(length((p - vec2(0.022, 0.93)) * vec2(1.25, 1.0)) - 0.062, limb(p, vec2(0.008, 0.88), vec2(0.0, 0.76), 0.022, 0.030)); d = min(d, limb(p, vec2(0.0, 0.72), vec2(0.0, 0.50), 0.092, 0.070)); d = min(d, min(limb(p, vec2(-0.10, 0.74), vec2(-0.125, 0.34), 0.034, 0.018), limb(p, vec2(0.10, 0.74), vec2(0.125, 0.32), 0.034, 0.018))); d = min(d, min(limb(p, vec2(-0.042, 0.50), vec2(-0.050, 0.0), 0.050, 0.026), limb(p, vec2(0.042, 0.50), vec2(0.050, 0.0), 0.050, 0.026)));
  float body = smoothstep(0.012, -0.006, d) * (1.0 - edge), eyes = smoothstep(0.013, 0.004, min(length(p - vec2(-0.002, 0.935)), length(p - vec2(0.044, 0.930)))) * smoothstep(0.5, 0.9, t) * (1.0 - edge);
  float grain = hash(floor(vUv * vec2(${W}.0, ${H}.0)) + beat * 13.0) - 0.5; vec3 tint = vec3(0.66, 1.0, 0.76);
  vec3 col = mix(live, tint * (0.012 + 0.03 * max(0.0, grain)), body * 0.94) + tint * eyes * 0.55 + tint * smoothstep(0.05, 0.0, abs(d)) * 0.05 * (1.0 - edge) + tint * grain * 0.25 * edge * (1.0 - calm);
  gl_FragColor = vec4(max(vec3(0.0), col), 1.0);
}`;

export type Glass = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
export class Lie {
  /** Reduced flashes: it comes and goes without tearing. */
  gentle = false;
  private out = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); private geo = new THREE.BufferGeometry(); private quad = new THREE.Scene(); private flat = new THREE.Camera(); private t = SEC; private on: Glass | null = null; private live: THREE.Texture | null = null;
  private mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, uniforms: { tLive: { value: null }, t: { value: 0 }, calm: { value: 0 }, flip: { value: 1 } } });
  /** screens: every glass whose map is a live picture (`Blackwater.screens`). */
  constructor(private renderer: THREE.WebGLRenderer, private screens: readonly Glass[]) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); this.geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)); const q = new THREE.Mesh(this.geo, this.mat); q.frustumCulled = false; this.quad.add(q);
  }
  get active(): boolean { return this.on !== null; }
  /** Every event of a match. */
  event(e: GameEvent, me: number): void {
    if (e.kind !== 'sabotage' || e.what !== 'screen' || e.target !== me) return; this.clear(); let best: Glass | null = null, d = Infinity; for (const s of this.screens) { const k = Math.hypot(s.position.x - e.p[0], s.position.y - e.p[1], s.position.z - e.p[2]); if (k < d) { d = k; best = s; } }
    if (!best || !best.material.map) return; this.on = best; this.live = best.material.map; this.t = 0; this.mat.uniforms.tLive.value = this.live; this.mat.uniforms.flip.value = e.target % 2 ? 1 : -1; this.draw(); best.material.map = this.out.texture;
  }
  /** Every frame of a match, after Cctv.update. */
  update(dt: number): void { if (!this.on) return; if ((this.t += dt) >= SEC) { this.clear(); return; } this.draw(); }
  private draw() { const R = this.renderer, was = R.getRenderTarget(), u = this.mat.uniforms; u.t.value = this.t; u.calm.value = this.gentle ? 1 : 0; R.setRenderTarget(this.out); R.render(this.quad, this.flat); R.setRenderTarget(was); }
  clear(): void { if (this.on) this.on.material.map = this.live; this.on = this.live = null; this.t = SEC; }
  dispose(): void { this.clear(); this.out.dispose(); this.geo.dispose(); this.mat.dispose(); }
}
