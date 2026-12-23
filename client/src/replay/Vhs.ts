// The last thing that happens to a tape before the glass: a picture that was copied too often, what the recorder wrote on it, and the rubber stamp.
import * as THREE from 'three';
import type { BlameStamp } from '../../../shared/protocol';

export const W = 512, H = 288;
const TEXT_H = 80, STAMP_W = 512, STAMP_H = 176;
export const STAMPS: Record<BlameStamp, string> = {
  act_of_god: 'ACT OF GOD', rang_bell: 'RANG THE CHAPEL BELL', own_trap: 'STEPPED IN OWN BEAR TRAP', sealed_in: 'SEALED TEAMMATE IN THE MINE', screamed: 'SCREAMED', shot_friend: 'SHOT A FRIEND', held_pipe: 'HELD THE PIPE IN A STORM',
  reloaded_running: 'RELOADED AT A RUN', own_grenade: 'OWN GRENADE', crashed_mule: 'DROVE THE MULE', breaker_tripped: 'BREAKER TRIPPED BY ITSELF', fire_went_low: 'THE FIRE WENT LOW', camera_lied: 'THE CAMERA LIED',
  locked_out: 'LOCKED OUT BY BOOTH OPERATOR', dropped_bulkhead: 'DROPPED BULKHEAD ON PARTNER', ignored_bag: 'IGNORED TWITCHING BODY BAG', secret_basement: 'AMBUSHED IN SECRET BASEMENT', camped_corpse: 'CAMPED ON OWN CORPSE',
};
export const stampText = (s: BlameStamp, level: number) => s === 'screamed' ? `SCREAMED (${Math.round(Math.min(1, Math.max(0, level)) * 100)}% OF FULL SCALE)` : STAMPS[s] ?? STAMPS.act_of_god;

const FRAG = /* glsl */`
uniform sampler2D tRaw, tText, tStamp; uniform float time, gain, mode, tear, still, snow, calm, seal, crook; varying vec2 vUv;
const vec2 SIZE = vec2(${W}.0, ${H}.0);
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 raw(vec2 uv) { vec3 c = texture2D(tRaw, clamp(uv, 0.002, 0.998)).rgb; return any(isnan(c)) ? vec3(0.0) : clamp(c, 0.0, 16.0); }
vec3 film(vec3 c) { return 1.0 - exp(-c * gain); }
void main() {
  float beat = floor(time * 15.0), row = floor(vUv.y * SIZE.y); vec2 c = vUv * 2.0 - 1.0, uv = vUv;
  // Tracking: one band that crawls up the picture, the skewed last lines of a worn head, and what an event does to the tape.
  float at = fract(time * 0.031 + 0.2), band = smoothstep(0.055, 0.0, abs(vUv.y - at * 1.2 + 0.1)) * (still > 0.5 ? 0.35 : 1.0), foot = smoothstep(0.045, 0.0, vUv.y);
  float bad = clamp(tear + 0.55 * band + 0.8 * foot, 0.0, 1.0) * (1.0 - 0.75 * calm);
  uv.x += (hash(vec2(row, beat)) - 0.5) * (0.0022 + 0.05 * bad * bad) + foot * 0.06 * sin(vUv.y * 90.0 + beat) + tear * 0.10 * (hash(vec2(floor(vUv.y * 9.0), beat)) - 0.5) * (1.0 - calm);
  uv.y += still > 0.5 ? (hash(vec2(beat, 4.0)) - 0.5) * 0.003 * (1.0 - calm) : tear * 0.03 * (hash(vec2(beat, 9.0)) - 0.5) * (1.0 - calm);
  if (mode > 2.5) uv = (floor(uv * SIZE * 0.5) + 0.5) / (SIZE * 0.5); // half the lines, and no colour at all
  // Sharp in brightness, smeared to the right in colour.
  vec3 s = film(raw(uv)), far = (film(raw(uv - vec2(0.006, 0.0))) + film(raw(uv - vec2(0.012, 0.0))) + film(raw(uv - vec2(0.020, 0.001)))) / 3.0;
  float l = dot(s, vec3(0.3, 0.59, 0.11)), edge = l - dot(film(raw(uv + vec2(0.005, 0.0))), vec3(0.3, 0.59, 0.11)); vec3 tone = far - dot(far, vec3(0.3, 0.59, 0.11)); l = max(0.0, l + edge * 0.30);
  vec3 col = mode < 0.5 ? l + tone * 0.80 : mode < 1.5 ? l * vec3(0.80, 1.02, 0.86) + tone * 0.18 : mode > 2.5 ? (0.03 + 0.92 * l) * vec3(0.80, 0.98, 0.84) : pow(l, 1.35) * vec3(1.50, 0.62, 0.48);
  if (mode > 1.5 && mode < 2.5) { float r = length(c * vec2(0.78, 1.0)); col *= 1.0 - smoothstep(0.55, 1.05, r); }
  float grain = hash(floor(vUv * SIZE) + beat * 17.0) - 0.5; col += grain * (0.055 + 0.16 * bad + 0.03 * mode) + 0.012;
  col = mix(col, vec3(0.75 + grain), step(1.0 - 0.10 * bad, hash(vec2(floor(vUv.x * 26.0 + hash(vec2(row, beat)) * 9.0), row + beat * 3.0))) * bad * 0.8); // where the oxide has come off
  if (snow > 0.0) { float n = hash(floor(vUv * SIZE * vec2(0.5, 1.0)) + beat * 29.0); col = mix(col, vec3(0.03 + 0.24 * n * n) * vec3(0.92, 0.97, 1.08), snow); }
  if (still > 0.5) col *= 0.82;
  // What the recorder wrote: the upper and the lower strip of one texture.
  vec2 t = vec2(mix(vUv.x, uv.x, 0.45 + 0.55 * tear), 0.0); float strip = ${(TEXT_H / 2).toFixed(1)} / SIZE.y, a = 0.0;
  if (vUv.y > 1.0 - strip - 0.02) a = texture2D(tText, vec2(t.x, 0.5 + 0.5 * (vUv.y - 1.0 + strip + 0.02) / strip)).a; else if (vUv.y > 0.05 && vUv.y < strip + 0.05) a = texture2D(tText, vec2(t.x, 0.5 * (vUv.y - 0.05) / strip)).a;
  col = mix(col, vec3(0.86, 0.90, 0.88), a * 0.9 * (1.0 - snow * 0.6));
  if (seal > 0.0) {
    float big = 1.0 + 1.3 * (1.0 - seal), co = cos(crook), si = sin(crook); vec2 p = (vUv - vec2(0.5, 0.47)) * SIZE; p = mat2(co, -si, si, co) * p / big; vec2 q = p / vec2(${STAMP_W * 0.84}, ${STAMP_H * 0.84}) + 0.5;
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) { float ink = texture2D(tStamp, q).a, worn = 0.62 + 0.38 * smoothstep(0.18, 0.5, hash(floor(p * 0.5)) * 0.4 + 0.6 * hash(floor(p / 9.0) + 5.0)); col = mix(col, vec3(0.80, 0.035, 0.025) * (0.85 + 0.3 * grain), ink * worn * min(1.0, seal * 1.4) * 0.95); }
  }
  if (mode > 2.5) col *= 0.80 + 0.20 * step(0.5, fract(row * 0.25)) + 0.12 * smoothstep(0.10, 0.0, abs(fract(vUv.y + time * 0.043) - 0.5)) * (1.0 - calm);
  col *= (0.80 + 0.20 * step(0.5, fract(row * 0.5))) * (1.0 - 0.34 * dot(c, c) * 0.5);
  gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.5)), 1.0);
}`;

const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
function sheet(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; return { ink: c.getContext('2d'), t }; }

export class Vhs {
  /** The picture on the glass. Stored as sRGB, so reading it back gives a file its bytes, and a material that samples it gets light. */
  readonly out = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.SRGBColorSpace });
  /** What the stage is drawn into. */
  readonly raw = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private text = sheet(W, TEXT_H); private seal = sheet(STAMP_W, STAMP_H); private line = ''; private geo = new THREE.BufferGeometry(); private quad = new THREE.Scene(); private flat = new THREE.Camera();
  readonly mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, uniforms: {
    tRaw: { value: this.raw.texture }, tText: { value: this.text.t }, tStamp: { value: this.seal.t }, time: { value: 0 }, gain: { value: 1 }, /** 0 body, 1 corner, 2 its eyes, 3 a camera of St. Jude. */ mode: { value: 0 }, tear: { value: 0 }, still: { value: 0 }, snow: { value: 1 }, calm: { value: 0 }, /** 0 = in the air, 1 = down. */ seal: { value: 0 }, crook: { value: 0 } } });
  constructor() {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); this.geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    const q = new THREE.Mesh(this.geo, this.mat); q.frustumCulled = false; this.quad.add(q); this.quad.matrixWorldAutoUpdate = false;
  }
  draw(R: THREE.WebGLRenderer): void { R.setRenderTarget(this.out); R.render(this.quad, this.flat); }

  /** The strips: who films, whether it runs, and when. Drawn only when they change, which is once a second. */
  write(left: string, right: string, foot: string, wide = false): void {
    const all = `${left}|${right}|${foot}`, g = this.text.ink; if (all === this.line || !g) return; this.line = all; const m = TEXT_H / 2; g.clearRect(0, 0, W, TEXT_H); g.font = "700 21px ui-monospace, 'DejaVu Sans Mono', monospace"; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = 'rgb(0 0 0 / .5)'; g.fillStyle = '#fff';
    const put = (s: string, x: number, y: number, a: CanvasTextAlign) => { g.textAlign = a; g.strokeText(s, x, y, W * 0.6); g.fillText(s, x, y, W * 0.6); }; put(left, 22, m / 2, 'left'); put(right, W - 22, m / 2, 'right'); if (wide) { g.textAlign = 'left'; g.strokeText(foot, 22, m * 1.5, W - 44); g.fillText(foot, 22, m * 1.5, W - 44); } else put(foot, 22, m * 1.5, 'left'); this.text.t.needsUpdate = true;
  }
  /** Cuts the rubber: a double frame, the verdict in one or two lines, and whose it was. */
  carve(verdict: string, by: string): void {
    const g = this.seal.ink; if (!g) return; const font = (n: number) => `700 ${n}px 'Barlow Condensed', 'Arial Narrow', sans-serif`, w = STAMP_W - 60; g.clearRect(0, 0, STAMP_W, STAMP_H); g.strokeStyle = g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 7; g.strokeRect(8, 8, STAMP_W - 16, STAMP_H - 16); g.lineWidth = 2; g.strokeRect(17, 17, STAMP_W - 34, STAMP_H - 34);
    let lines = [verdict]; g.font = font(58); if (g.measureText(verdict).width > w) { const words = verdict.split(' '); let best = 1, d = Infinity; for (let i = 1; i < words.length; i++) { const k = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length); if (k < d) { d = k; best = i; } } lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')]; }
    const foot = by ? 34 : 0, room = STAMP_H - 48 - foot, size = lines.length > 1 ? Math.min(58, room / 2) : 74; g.font = font(size); lines.forEach((s, i) => g.fillText(s, STAMP_W / 2, 25 + room / lines.length * (i + 0.5), w)); if (by) { g.font = font(32); g.fillText(by.toUpperCase(), STAMP_W / 2, STAMP_H - 41, w); } this.seal.t.needsUpdate = true;
  }
  dispose(): void { this.out.dispose(); this.raw.dispose(); this.text.t.dispose(); this.seal.t.dispose(); this.geo.dispose(); this.mat.dispose(); }
}
/** Nobody has ever set the clock of this recorder. */
export const clockText = (seconds: number) => { const s = 3 * 3600 + Math.max(0, seconds); return `JAN 01 1987  ${two(s / 3600 % 24)}:${two(s / 60 % 60)}:${two(s % 60)}`; };
