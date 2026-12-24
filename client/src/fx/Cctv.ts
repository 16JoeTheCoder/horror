// The two screens in the security room. Each shows a place far from here as it is right now, six times a second and never both in one
// frame: the world and what walks in it, through the lights and shadows that are there anyway. Out of the room it costs nothing.
// The cameras see a layer of their own, with the largest things in their view on it, so a picture stays within 14 draw calls.
import * as THREE from 'three';
import type { WorldInit } from '../../../shared/protocol';

const W = 256, H = 144, HZ = 6, NEAR = 12, FAR = 34;
/** Draw calls per picture besides monsters, people and the glass itself, and the first of the two layers. */
const MOST = 11, LAYER = 6;
/** FogExp2 of the picture: these see further than a man does. */
const FOG = 0.036;
/** Where they hang and what they look at. */
const VIEWS = [
  { key: 'screen_hall', name: 'CAM 1  TURBINE HALL', from: [84.0, 5.3, 18.2], to: [93.5, 0.6, 30.5], fov: 72, gain: 11 },
  { key: 'screen_mine', name: 'CAM 2  MINE GATE', from: [94.3, 2.9, 7.0], to: [91.7, -0.8, -4.0], fov: 52, gain: 60 },
] as const;
/** Drawn by every camera that has them: they move, so they are never sorted out. */
const LIVING = /^(monsters|parts)$/, NEVER = /^(motes|dust|mist|tracers|thrown|rain|fog|screen|pipe arcs|casters|grass|debris)/;
const FRAG = /* glsl */`
uniform sampler2D tRaw, tText; uniform float time, calm, gain; varying vec2 vUv;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 c = vUv * 2.0 - 1.0; float r = dot(c, c); vec2 uv = 0.5 + 0.5 * c * (0.90 + 0.05 * r), px = floor(vUv * vec2(${W}.0, ${H}.0)); // a cheap lens, and a tape that drags
  float tear = step(0.988, hash(vec2(floor(px.y / 3.0), time))) * (1.0 - calm); uv.x += (hash(vec2(px.y, time)) - 0.5) * (0.004 + 0.05 * tear);
  vec3 raw = clamp(texture2D(tRaw, uv).rgb, 0.0, 8.0); float l = dot(raw, vec3(0.35, 0.5, 0.15)); if (!(l >= 0.0)) l = 0.0; // it sees more in the dark than you do, and burns out sooner
  l = 1.0 - exp(-l * gain); l = 0.025 + 0.80 * l + (hash(px + time * 91.0) - 0.5) * (0.10 + 0.05 * tear) * (1.0 - 0.5 * calm);
  l *= (0.80 + 0.20 * step(0.5, fract(px.y * 0.5))) * (1.0 - 0.32 * r) * (1.0 + 0.10 * smoothstep(0.10, 0.0, abs(fract(vUv.y + time * 0.043) - 0.5)) * (1.0 - calm));
  vec3 col = max(l, 0.0) * vec3(0.66, 1.0, 0.76); vec2 t = vec2(vUv.x, (vUv.y - 0.875) / 0.125); if (t.y > 0.0) col = mix(col, vec3(0.80, 1.0, 0.86), texture2D(tText, t).a * 0.9);
  gl_FragColor = vec4(col, 1.0);
}`;
interface View { cam: THREE.PerspectiveCamera; out: THREE.WebGLRenderTarget; text: THREE.CanvasTexture; ink: CanvasRenderingContext2D | null; name: string; gain: number; at: number; second: number; picked: { o: THREE.Object3D; up: THREE.Object3D[] }[] }

export class Cctv {
  /** Reduced flashes: no tearing, half the noise. */
  gentle = false;
  /** Draw calls of the last picture, for tests; and whether somebody is near enough to see one. */
  calls = 0; near = false;
  private raw = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); private views: View[]; private on = false; private room = new THREE.Vector3(); private t = 0; private turn = 0; private clock = 0;
  private geo = new THREE.BufferGeometry(); private mat: THREE.ShaderMaterial; private quad = new THREE.Scene(); private flat = new THREE.Camera(); private hidden: THREE.Object3D[] = []; private viewers: { at: THREE.Vector3; was: THREE.Vector3 }[] = [];

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    this.views = VIEWS.map((v, i) => {
      const cam = new THREE.PerspectiveCamera(v.fov, W / H, 0.1, FAR), c = document.createElement('canvas'); c.width = W * 2; c.height = 36; cam.position.fromArray(v.from); cam.lookAt(v.to[0], v.to[1], v.to[2]); cam.updateMatrixWorld(true); cam.layers.set(LAYER + i); const text = new THREE.CanvasTexture(c); text.minFilter = THREE.LinearFilter; text.generateMipmaps = false;
      const out = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); return { cam, out, text, ink: c.getContext('2d'), name: v.name, gain: v.gain, at: -1, second: -1, picked: [] };
    });
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); this.geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, uniforms: { tRaw: { value: this.raw.texture }, tText: { value: this.views[0].text }, time: { value: 0 }, calm: { value: 0 }, gain: { value: 1 } } });
    const q = new THREE.Mesh(this.geo, this.mat); q.frustumCulled = false; this.quad.add(q); this.quad.matrixWorldAutoUpdate = false;
    const was = renderer.getRenderTarget(); renderer.setRenderTarget(this.raw); renderer.compile(this.quad, this.flat); renderer.setRenderTarget(was);
  }
  /** What a screen shows: `screen_hall` or `screen_mine`. The same texture for as long as the page lives; linear, unlit, bright as it should look. */
  texture(key: string): THREE.Texture | null { const i = VIEWS.findIndex(v => v.key === key); return i < 0 ? null : this.views[i].out.texture; }

  /** With every WorldInit, after the world stands. */
  build(w: Pick<WorldInit, 'landmarks'>): void {
    this.drop(); this.room.set(0, 0, 0); let n = 0; for (const l of w.landmarks) if (VIEWS.some(v => v.key === l.key)) { this.room.x += l.p[0]; this.room.y += l.p[1]; this.room.z += l.p[2]; n++; } this.on = n > 0; if (n) this.room.divideScalar(n); for (const v of this.views) v.at = v.second = -1;
  }

  /** Every frame of a match, before the picture itself is drawn. seconds = the clock on the tape. */
  update(dt: number, eye: THREE.Vector3, seconds: number): void {
    const near = this.on && eye.distanceToSquared(this.room) < NEAR * NEAR; if (near !== this.near) { this.near = near; if (near) this.pick(); else this.drop(); } if (!near) return;
    this.t += dt; this.clock += dt; if (this.clock < 0.5 / HZ) return; this.clock = Math.min(this.clock - 0.5 / HZ, 0.5 / HZ); this.shoot(this.views[this.turn ^= 1], seconds);
  }

  private shoot(v: View, seconds: number) {
    const R = this.renderer, S = this.scene, target = R.getRenderTarget(), shadows = R.shadowMap.autoUpdate, due = R.shadowMap.needsUpdate, auto = S.matrixWorldAutoUpdate, before = R.info.render.calls, fog = S.fog as THREE.FogExp2 | null, thick = fog?.density ?? 0; let n = 0;
    // Zones that are switched off because nobody is there are switched on for this one picture.
    for (const p of v.picked) for (const o of p.up) if (!o.visible) { this.hidden[n++] = o; o.visible = true; }
    for (const b of this.viewers) b.was.copy(b.at);
    R.shadowMap.autoUpdate = R.shadowMap.needsUpdate = false; S.matrixWorldAutoUpdate = false; R.setRenderTarget(this.raw); R.clear(); if (fog) fog.density = Math.min(thick, FOG); R.render(S, v.cam); if (fog) fog.density = thick;
    R.shadowMap.autoUpdate = shadows; R.shadowMap.needsUpdate = due; S.matrixWorldAutoUpdate = auto; for (const b of this.viewers) b.at.copy(b.was); for (let i = 0; i < n; i++) this.hidden[i].visible = false; this.hidden.length = 0;
    this.stamp(v, seconds); const u = this.mat.uniforms; u.tText.value = v.text; u.gain.value = v.gain; u.time.value = Math.floor(this.t * HZ * 2) % 977; u.calm.value = this.gentle ? 1 : 0; R.setRenderTarget(v.out); R.render(this.quad, this.flat); R.setRenderTarget(target); this.calls = R.info.render.calls - before;
  }
  private stamp(v: View, seconds: number) {
    const s = Math.max(0, Math.floor(seconds || 0)); if (s === v.second || !v.ink) return; v.second = s; const g = v.ink, two = (n: number) => String(n).padStart(2, '0'), c = g.canvas; g.clearRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.font = "700 22px ui-monospace, 'DejaVu Sans Mono', monospace"; g.textBaseline = 'middle'; g.fillText(v.name, 14, 21); g.textAlign = 'right';
    g.fillText(`${two((3 + Math.floor(s / 3600)) % 24)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`, c.width - 14, 21); g.textAlign = 'left'; v.text.needsUpdate = true;
  }

  /** On walking up to them: the largest things each camera can see go on its layer, and every light, or the light count would change and with it every shader. */
  private pick() {
    this.drop(); const box = new THREE.Frustum(), m = new THREE.Matrix4(), ball = new THREE.Sphere(), all: THREE.Mesh[] = [];
    this.scene.traverse(o => { const mesh = o as THREE.Mesh; if ((o as THREE.Light).isLight) { o.layers.enable(LAYER); o.layers.enable(LAYER + 1); } else if (mesh.isMesh && !NEVER.test(o.name) && (o.layers.mask & 1)) all.push(mesh); const b = o as unknown as { viewer?: THREE.Vector3 }; if (b.viewer?.isVector3) this.viewers.push({ at: b.viewer, was: new THREE.Vector3() }); });
    this.views.forEach((v, i) => {
      box.setFromProjectionMatrix(m.multiplyMatrices(v.cam.projectionMatrix, v.cam.matrixWorldInverse)); const seen: { o: THREE.Mesh; k: number }[] = [];
      for (const o of all) {
        const many = o as THREE.InstancedMesh, mat = o.material as THREE.Material; if (LIVING.test(o.name)) { this.take(v, i, o); continue; } if (Array.isArray(mat) || mat.transparent || (many.isInstancedMesh && !many.count)) continue;
        if (many.isInstancedMesh || (o as THREE.BatchedMesh).isBatchedMesh) { if (!many.boundingSphere) many.computeBoundingSphere(); ball.copy(many.boundingSphere!); } else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); ball.copy(o.geometry.boundingSphere!); }
        if (!(ball.radius > 0)) continue; ball.applyMatrix4(o.matrixWorld); if (!box.intersectsSphere(ball)) continue;
        // Walls and floors that stand around the middle of the picture before things strewn over half the map.
        const d = Math.max(2, ball.center.distanceTo(v.cam.position)); seen.push({ o, k: (ball.radius < 40 ? ball.radius : 40) / (d + (many.isInstancedMesh ? 25 : 0)) + (o.name === 'ground' || o.name === 'terrain' ? 99 : 0) });
      }
      seen.sort((a, b) => b.k - a.k); for (const s of seen.slice(0, MOST)) this.take(v, i, s.o);
    });
  }
  private take(v: View, i: number, o: THREE.Object3D) { o.layers.enable(LAYER + i); const up: THREE.Object3D[] = []; if (!LIVING.test(o.name)) for (let p: THREE.Object3D | null = o; p && p !== this.scene; p = p.parent) up.push(p); v.picked.push({ o, up }); }
  private drop() { this.views.forEach((v, i) => { for (const p of v.picked) p.o.layers.disable(LAYER + i); v.picked.length = 0; }); this.viewers.length = 0; }
  dispose(): void { this.drop(); this.raw.dispose(); for (const v of this.views) { v.out.dispose(); v.text.dispose(); } this.geo.dispose(); this.mat.dispose(); }
}
