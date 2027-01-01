// The body camera: one full-screen pass over an HDR picture of the scene.
// three.js skips tone mapping, sRGB and MSAA when it draws to a target, so this file does all three.
import * as THREE from 'three';
import { FlashGate } from '../fx/Effects';
import type { QualitySpec } from '../ui/Settings';
import { ContactShadows } from './ContactShadows';
import { glass } from './Glass';
import { grade } from './Grade';

/** Barrel strength. The corners stay put and the centre magnifies by 1 + CURVE, so no black edge ever shows. */
const CURVE = 0.12;
/** Extra barrel that only builds toward the left and right edges: a wider horizontal lens, like an action-cam bodycam. */
const SIDE = 0.085;
/** Strength of the sharpening, 0..1. */
const SHARP = 0.40;
/** The recorder's stamp, top right, where body cameras burn it in. CSS pixels; styles.css keeps .feed below it. */
const TEXT_W = 250, TEXT_H = 36, TEXT_TOP = 18, TEXT_RIGHT = 24;
/** Lens planes of the game camera, for reading distance out of the depth buffer. */
const NEAR = 0.06, FAR = 220;
export interface BodycamState {
  /** 0..1 */ fear: number; /** 0..1 */ lens: number; /** Muzzle flash or lightning, 0..1. */ flash: number;
  /** Clock on the overlay. */ seconds: number; /** Camera number on the overlay, 0 hides it. */ cam: number; /** Blood on the glass, 0..1. */ hurt: number;
  /** Signal loss, 0..1 (FeedCut.amount). */ cut?: number; /** Drops and breath on the glass, 0..1 (LensWeather). */ rain?: number; fog?: number;
  /** Air left, 1 = plenty (`1 - PlayerSnap.breath`). The picture closes from the edges as it runs out. */ air?: number;
  /** Camera yaw rate, rad/s: the sensor reads its rows a little apart, so a fast turn shears the picture. */ turn?: number;
}

/** AgX for what is bright, and the picture everybody knows for what is not. AgX alone lifts the last steps above black to three times
 *  their light, whatever the exposure, and no dark room survives that: up to 0.30 (display, linear) nothing changes at all. AGX_GAIN
 *  is where the two curves run side by side, so the hand-over shows nowhere and flares, muzzles and lamps lose their hard, coloured edge. */
const AGX_GAIN = 1.4;
const AGX = 'vec3 AgXToneMapping( vec3 color ) {';
if (!THREE.ShaderChunk.tonemapping_pars_fragment.includes(AGX)) throw new Error('three.js has moved AgX');
// In the chunk, not in the pass: the bare canvas (P) and everything that includes it follow the same curve.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(AGX, 'vec3 agxPlain( vec3 color ) {') + /* glsl */`
vec3 AgXToneMapping( vec3 color ) {
  vec3 dark = ACESFilmicToneMapping( color ); float most = max( dark.r, max( dark.g, dark.b ) );
  return most <= 0.30 ? dark : mix( dark, agxPlain( color * ${AGX_GAIN.toFixed(2)} ), smoothstep( 0.30, 0.95, most ) );
}`;

const VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
/** The same, and once per picture how dark it is: 15 looks at a mip level a few pixels wide. A sensor turns its gain up in the dark.
 *  Without mips (uFastBloom) a single pixel is a poor witness, so 96 of them are spread evenly over the picture: three corners of them cost nothing. */
const METER = /* glsl */`
uniform sampler2D tScene; uniform vec2 size; uniform bool uFastBloom; varying vec2 vUv; varying float vDark;
float light(vec2 at, float lod) { float l = dot(textureLod(tScene, at, lod).rgb, vec3(0.2126, 0.7152, 0.0722)); return l >= 0.0 && l < 4.0 ? l : l >= 4.0 ? 4.0 : 0.02; }
void main() {
  vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); float sum = 0.0;
  if (uFastBloom) { for (int y = 0; y < 8; y++) for (int x = 0; x < 12; x++) sum += light((vec2(x, y) + 0.5) / vec2(12.0, 8.0), 0.0); sum /= 96.0; }
  else { float lod = log2(size.y / 9.0); for (int y = 0; y < 3; y++) for (int x = 0; x < 5; x++) sum += light((vec2(x, y) + 0.5) / vec2(5.0, 3.0), lod); sum /= 15.0; }
  vDark = 1.0 - smoothstep(0.02, 0.30, sum);
}`;

/** Runs once. R = distance to the nearest crack / 0.02, GB = tilt of the shard, A = lens damage at which it appears. */
const BAKE = /* glsl */`
varying vec2 vUv;
float h1(float n) { return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f); }
const float N = 13.0, STEP = 6.2831853 / N;
void main() {
  vec2 p = (vUv - 0.5) * vec2(16.0 / 9.0, 1.0);
  vec2 c = vec2(0.44, 0.19); float born = 0.02, id = 1.0, r = distance(p, c);
  float r2 = distance(p, vec2(-0.58, -0.14)), r3 = distance(p, vec2(-0.12, 0.40));
  if (r2 < r) { r = r2; c = vec2(-0.58, -0.14); born = 0.34; id = 2.0; }
  if (r3 < r) { r = r3; c = vec2(-0.12, 0.40); born = 0.62; id = 3.0; }
  float a = atan(p.y - c.y, p.x - c.x), k = floor(a / STEP), d = 1.0, lo = -99.0, hi = 99.0, sector = 0.0;
  for (float j = -2.0; j <= 3.0; j++) {
    float n = mod(k + j, N) + id * 31.0, s = (k + j + 0.8 * (h1(n) - 0.5)) * STEP + (n1(r * 7.0 + n * 17.0) - 0.5) * 0.24;
    d = min(d, r * abs(sin(clamp(a - s, -1.57, 1.57))) + max(0.0, r - 0.14 - 1.2 * h1(n + 5.0) * h1(n + 6.0)) * 3.0);
    float fork = s + STEP * (h1(n + 8.0) > 0.5 ? 0.9 : -0.9) * (r - 0.10 - 0.25 * h1(n + 9.0)); // a branch that peels off its spoke
    if (h1(n + 10.0) > 0.35) d = min(d, r * abs(sin(clamp(a - fork, -1.57, 1.57))) + max(0.0, 0.10 + 0.25 * h1(n + 9.0) - r) * 9.0 + max(0.0, r - 0.32 - 0.3 * h1(n + 7.0)) * 3.0);
    if (s <= a && s > lo) { lo = s; sector = n; } if (s > a && s < hi) hi = s;
  }
  float along = r * cos(a - (lo + hi) * 0.5), ring = 0.0, R = 0.030;
  for (float j = 0.0; j < 7.0; j++) {
    float n = sector * 3.0 + j * 57.0, at = R * (0.6 + 0.9 * h1(n)); R *= 1.72;
    if (h1(n + 11.0) > mix(0.42, 0.90, smoothstep(0.04, 0.16, r))) { d = min(d, abs(along - at) + max(0.0, r - 0.75) * 0.2); if (along > at) ring = j + 1.0; }
  }
  d = min(d, max(0.0, r - 0.006));
  float shard = sector * 13.0 + ring * 71.0;
  gl_FragColor = vec4(min(1.0, d / 0.02), h1(shard), h1(shard + 2.0), min(1.0, born + r / 1.75));
}`;

const FRAG = /* glsl */`
#include <tonemapping_pars_fragment>
uniform highp sampler3D tGrade; uniform sampler2D tHot; uniform sampler2D tScene, tCrack, tText, tDepth; uniform vec2 size, crackFit; uniform vec4 textRect;
uniform float aspect, fear, lens, hurt, expo, time, cut, back, calm, rain, fog, shut, frost, shape, wipe, wetness, spent, flood, drone, turn;
uniform bool uFastBloom;
varying vec2 vUv; varying float vDark;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 safe(vec3 c) { return any(isnan(c)) || any(isinf(c)) ? vec3(0.0) : clamp(c, 0.0, 64.0); }
/** B-spline from four bilinear taps: hides the blocks of the small mip levels. */
vec3 softly(sampler2D t0, vec2 dim, vec2 uv, float lod) {
  vec2 s = floor(dim / exp2(lod)), t = uv * s - 0.5, f = fract(t); t -= f;
  vec2 f2 = f * f, f3 = f2 * f, w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, a = (t - 0.5 + w1 / g0) / s, b = (t + 1.5 + w3 / g1) / s;
  return (safe(textureLod(t0, a, lod).rgb) * g0.x + safe(textureLod(t0, vec2(b.x, a.y), lod).rgb) * g1.x) * g0.y
       + (safe(textureLod(t0, vec2(a.x, b.y), lod).rgb) * g0.x + safe(textureLod(t0, b, lod).rgb) * g1.x) * g1.y;
}
vec3 soft(vec2 uv, float lod) { return softly(tScene, size, uv, lod); }
/** One layer of drops, never crossing a cell edge. xy = refraction, z = coverage. */
vec3 drops(vec2 p, float n, float edge, float seed) {
  vec2 c = floor(p * n), f = fract(p * n) - 0.5; float a = hash(c + seed), b = hash(c + seed + 19.0), e = hash(c + seed + 41.0);
  if (e > hurt * edge) return vec3(0.0);
  float R = 0.07 + 0.15 * a * a; vec2 d = f - (vec2(a, b) - 0.5) * 0.45;
  if (d.y > 0.0) d.y *= mix(0.9, 0.42, b); d.x += sin(d.y * 14.0 + a * 6.0) * 0.012;
  return vec3(d / R, 1.0) * smoothstep(R, R * 0.82, length(d));
}
/** Rain on the glass: beads that grow and dry in their own time, and below them one in three that lets go and runs. xy = refraction, z = coverage. */
vec3 wet(vec2 p, float n, float seed) {
  vec2 c = floor(p * n), f = fract(p * n) - 0.5; float a = hash(c + seed), b = hash(c + seed + 23.0), life = time * (1.0 - calm) * (0.05 + 0.06 * a) + b * 7.0, k = fract(life), e = hash(c + seed + floor(life) * 1.7);
  if (e > rain * 0.55) return vec3(0.0);
  float R = (0.09 + 0.17 * b * b) * smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.75, 1.0, k)), run = step(0.66, hash(c + seed + 5.0)) * smoothstep(0.45, 1.0, k) * 0.55; if (R < 0.012) return vec3(0.0);
  vec2 d = f - (vec2(hash(c + e * 91.0), b) - 0.5) * vec2(0.5, 0.3); d.y += run; if (d.y > 0.0) d.y *= mix(0.82, 0.30, run * 1.8);
  return vec3(d / R, 1.0) * (1.0 - smoothstep(R * 0.80, R, length(d)));
}
float lump(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
float rod(vec2 p, vec2 a, vec2 b, float r) { vec2 u = p - a, v = b - a; return length(u - v * clamp(dot(u, v) / dot(v, v), 0.0, 1.0)) - r; }
/** Frost on the glass. x = how much of it is here, y = the bare part the hand has made, z = the hand itself. */
vec3 rime(vec2 c, float r2) {
  vec2 p = c * vec2(aspect, 1.0); float n = lump(p * 3.1) * 0.55 + lump(p * 9.0 + 7.0) * 0.30 + lump(p * 31.0) * 0.15, needle = lump(vec2(atan(p.y, p.x) * 26.0, length(p) * 3.0 + n * 2.0));
  float at = mix(1.16, -0.52, frost), ice = smoothstep(at, at + 0.42, sqrt(r2) + (n - 0.5) * 0.26 + (needle - 0.5) * 0.10) * (0.80 + 0.20 * n) * smoothstep(0.0, 0.06, frost), bare = 0.0, palm = 0.0;
  if (wipe >= 0.0) {
    // One stroke in a flat arc, from the upper left to the lower right; the heel of the hand leaves nothing, the fingers leave lines.
    float x = mix(-1.35, 1.45, wipe) * aspect; vec2 h = vec2(x, 0.34 - 0.52 * wipe - 0.30 * sin(wipe * 3.1416)); float gone = h.x - 0.10 * aspect + 0.10 * sin(p.y * 5.0) - 0.22 * p.y * p.y;
    bare = (1.0 - smoothstep(gone - 0.10, gone + 0.04, p.x)) * (1.0 - 0.16 * smoothstep(0.55, 0.8, lump(vec2(p.x * 1.3, p.y * 34.0))));
    vec2 q = p - h; q = mat2(0.94, 0.34, -0.34, 0.94) * q; float d = min(length(q * vec2(1.0, 0.86)) - 0.25, rod(q, vec2(-0.05, -0.2), vec2(-0.28, -0.95), 0.17));
    for (int i = 0; i < 4; i++) { float k = float(i); d = min(d, rod(q, vec2(-0.16 + 0.11 * k, 0.16), vec2(-0.22 + 0.15 * k, 0.56 - 0.05 * abs(k - 1.4)), 0.058)); } d = min(d, rod(q, vec2(0.18, -0.02), vec2(0.42, 0.20), 0.062));
    palm = (1.0 - smoothstep(-0.02, 0.05, d)) * (1.0 - smoothstep(0.85, 1.0, wipe));
  }
  return vec3(ice * (1.0 - bare), bare, palm);
}
void main() {
  vec2 rs = vec2(turn * (vUv.y - 0.5) * 0.007, 0.0); // rolling shutter: lower rows arrive late, so a turn leans the frame
  vec2 c = (vUv + rs) * 2.0 - 1.0; float r2 = dot(c * vec2(aspect, 1.0), c * vec2(aspect, 1.0)) / (aspect * aspect + 1.0);
  vec2 q = vec2(c.x * (1.0 + ${CURVE} * r2 + ${SIDE} * c.x * c.x) / (1.0 + ${CURVE} + ${SIDE}), c.y * (1.0 + ${CURVE} * r2) / (1.0 + ${CURVE})); float line = 0.0, tint = 1.0, glint = 0.0;
  if (lens > 0.001) {
    vec4 g = texture2D(tCrack, 0.5 + 0.5 * c * crackFit); float on = smoothstep(0.0, 0.05, lens - g.a), px = 1.0 / size.y, d = g.r * 0.02;
    vec2 tilt = g.gb - 0.5; q += tilt * on * 0.030; tint = 1.0 + (g.g - 0.5) * 0.30 * on;
    float w = mix(0.0, 0.0008, smoothstep(0.0, 0.45, lens - g.a)); line = on * (1.0 - smoothstep(w, w + px * 1.2, d)); tint *= 1.0 - 0.45 * on * (1.0 - smoothstep(w, w + px * 4.0, d)); glint = on * (1.0 - smoothstep(0.0, 0.010, d)) * g.b;
  }
  // Signal loss: torn bands, a picture that will not hold still, then snow. 20 steps a second, all from the clock.
  float beat = floor(time * 20.0), snow = 0.0;
  if (cut > 0.001) {
    float band = floor(vUv.y * (4.0 + 10.0 * hash(vec2(beat, 3.0))) + beat * 0.37), row = floor(vUv.y * 120.0);
    q.x += (hash(vec2(band, beat)) - 0.5) * 0.7 * cut * step(1.0 - 0.8 * cut, hash(vec2(band, beat + 7.0))) + (hash(vec2(row, beat)) - 0.5) * 0.05 * cut * cut;
    q.y += (hash(vec2(beat, 11.0)) - 0.5) * 0.5 * smoothstep(0.6, 1.0, cut);
    snow = clamp(smoothstep(0.35, 1.0, cut) * 0.92 + step(1.0 - 0.22 * cut, hash(vec2(band, beat + 13.0))) * 0.45 + step(0.985 - 0.03 * cut, hash(vec2(row, beat + 5.0))) * 0.6, 0.0, 0.95);
  }
  vec3 blood = vec3(0.0);
  if (hurt > 0.001) {
    vec2 p = c * vec2(aspect, 1.0) * 0.5; float edge = smoothstep(0.06, 0.85, r2);
    blood = drops(p + vec2(0.0, time * 0.006), 7.0, edge, 3.0); vec3 fine = drops(p, 19.0, edge * 0.9, 8.0); if (fine.z > blood.z) blood = fine; q -= blood.xy * 0.05;
  }
  float bead = 0.0;
  if (rain > 0.003) { vec2 p = c * vec2(aspect, 1.0) * 0.5; vec3 w = wet(p, 6.0, 1.0), s = wet(p + 0.37, 13.0, 61.0); if (s.z > w.z) w = s; q -= w.xy * w.z * 0.055; bead = w.z * (0.35 + 0.65 * smoothstep(0.1, 1.0, length(w.xy))) * (0.5 - 0.5 * w.y); }
  vec3 ice = vec3(0.0); if (frost > 0.003) { ice = rime(c, r2); q += (vec2(hash(floor(c * 190.0)), hash(floor(c * 190.0) + 9.0)) - 0.5) * 0.012 * ice.x; }
  if (wetness > 0.003) q.x += (lump(vec2(c.x * 2.0, c.y * 46.0)) - 0.5) * 0.016 * wetness; // what the hand has smeared runs along its way
  float rim = smoothstep(0.34, 1.0, r2) * (1.0 + 0.55 * c.x * c.x); vec2 uv = 0.5 + 0.5 * q, ca = c * rim * (0.0017 + 0.0025 * fear); // colours part at the edge of the glass, never where you aim
  vec3 mid = safe(texture2D(tScene, uv).rgb), col = vec3(safe(texture2D(tScene, uv + ca).rgb).r, mid.g, safe(texture2D(tScene, uv - ca).rgb).b);
  { // Contrast adaptive sharpening (FidelityFX CAS, five taps, linear light). Where something is brighter than 1 the weight is 0: no rings round a flare.
    vec2 px = 1.0 / size; vec3 n = safe(texture2D(tScene, uv + vec2(0.0, px.y)).rgb), s = safe(texture2D(tScene, uv - vec2(0.0, px.y)).rgb), e = safe(texture2D(tScene, uv + vec2(px.x, 0.0)).rgb), w = safe(texture2D(tScene, uv - vec2(px.x, 0.0)).rgb);
    vec3 lo = min(mid, min(min(n, s), min(e, w))), hi = max(mid, max(max(n, s), max(e, w)));
    vec3 k = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3(1e-5)), 0.0, 1.0)) * -1.0 / mix(8.0, 5.0, ${SHARP.toFixed(2)});
    col = max(vec3(0.0), col + clamp((mid + (n + s + e + w) * k) / (1.0 + 4.0 * k), lo * 0.5, hi * 1.5) - mid);
  }
  vec3 near, glow, hot;
  if (uFastBloom) { // No mips: four plain taps on a wide cross, turned and stretched per pixel, so a flare leaves a grainy halo and not four copies of itself.
    float turn = hash(gl_FragCoord.xy) * 1.5708; vec2 r = vec2(cos(turn), sin(turn)) * size.y * 0.016 * (0.45 + 1.1 * hash(gl_FragCoord.xy + 17.0)), a = r / size, b = vec2(-r.y, r.x) / size;
    vec3 g0 = safe(texture2D(tScene, uv + a).rgb), g1 = safe(texture2D(tScene, uv - a).rgb), g2 = safe(texture2D(tScene, uv + b).rgb), g3 = safe(texture2D(tScene, uv - b).rgb);
    glow = (g0 + g1 + g2 + g3) * 0.25; near = mix(mid, glow, 0.5); hot = (max(g0 - 1.0, 0.0) + max(g1 - 1.0, 0.0) + max(g2 - 1.0, 0.0) + max(g3 - 1.0, 0.0)) * 0.10;
  } else {
    near = soft(uv, 2.0); glow = soft(uv, 4.0); vec2 half_ = floor(size * 0.5);
    hot = softly(tHot, half_, uv, 1.0) * 0.16 + softly(tHot, half_, uv, 2.5) * 0.15 + softly(tHot, half_, uv, 4.0) * 0.14 + softly(tHot, half_, uv, 5.5) * 0.10;
  }
  // Bloom: only from what is brighter than the sensor can hold.
  col += hot / (1.0 + 0.45 * max(hot.r, max(hot.g, hot.b)));
  col = mix(col, near, 0.20 * smoothstep(0.55, 1.0, r2)); // the edges of a cheap wide lens go soft
  float around = dot(glow, vec3(0.3, 0.6, 0.1));
  col = mix(col, vec3(0.20, 0.006, 0.010) * (around * 1.6 + 0.05) + col * vec3(0.30, 0.02, 0.02), blood.z * 0.90);
  col = col * (1.0 - 0.10 * bead) + glow * bead * 0.55;
  if (fog > 0.003) { // breath comes from below and clears from the middle outwards
    float m = fog * smoothstep(1.15, 0.10, length(vec2(c.x * 0.75, c.y + 0.95))) * (0.72 + 0.28 * hash(floor(gl_FragCoord.xy / 3.0))); col = mix(col, glow * 0.80 + around * 0.30 + vec3(0.070, 0.080, 0.092), clamp(m * 0.82, 0.0, 0.80));
  }
  if (frost > 0.003) {
    // It is lit by what it lets through, and by itself it is nearly nothing. Behind it, close to the glass, something is darker than the night.
    vec2 b = c * vec2(aspect, 1.0) - vec2(0.05 * sin(time * 0.31), -0.05 + 0.012 * sin(time * 1.9)); float body = min(length(b * vec2(1.0, 0.76) - vec2(0.0, 0.16)) - 0.33, length((b - vec2(0.0, -1.12)) * vec2(0.62, 1.0)) - 0.58);
    vec3 white = glow * 0.95 + around * vec3(0.40, 0.46, 0.52) + vec3(0.050, 0.060, 0.072); white *= 1.0 - 0.80 * shape * (1.0 - smoothstep(-0.10, 0.20, body)); col = mix(col, white, ice.x * 0.78);
    col = mix(col, glow * 0.10 + vec3(0.004, 0.003, 0.003), ice.z * 0.93);
  }
  col += flood * (vec3(1.5, 1.6, 1.7) + glow * 2.0);
  col *= tint; col = mix(col, vec3(around * 2.4 + 0.13), line * 0.80) + glint * (around * 0.16 + 0.004);
  // The drone's eye reads shapes from 62 m: a little local contrast on the scene (unsharp against its own blur).
  if (drone > 0.0005) col += (mid - near) * 0.55 * drone;
  float vig = smoothstep(0.30, 1.05, r2);
  float ae = expo * (1.0 + vDark * (0.08 + 0.03 * sin(time * 0.63 + 1.7))) * (1.0 + 0.02 * sin(time * 0.9) * (0.4 + 0.6 * vDark));
  float wb = 0.028 * sin(time * 0.11) + 0.014 * sin(time * 0.27 + 2.1); // white balance never quite settles
  col *= vec3(1.0 + wb, 1.0, 1.0 - wb);
  col *= ae * (1.0 + 1.3 * smoothstep(0.0, 0.2, cut)) * (1.0 - vig * (0.30 + 0.34 * fear)) * (1.0 + 0.05 * (1.0 - vig));
  if (spent > 0.001) col *= 1.0 - spent * 0.55 * smoothstep(0.38, 1.05, r2);
  if (shut > 0.001) { float in_ = mix(1.25, 0.10, shut); vec2 e = c * vec2(1.0, 1.0 + 0.25 * shut); col *= 1.0 - shut * 0.97 * smoothstep(in_ - 0.25 - 0.3 * shut, in_ + 0.35, length(e)); } // no air: it closes to a tunnel
  col = AgXToneMapping(col);
  // Grade: cold and thin where little light falls, left alone where there is plenty. Firelight and blood keep their colour.
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722)), warm = clamp((col.r - col.b) * 4.0 / (col.r + 0.02), 0.0, 1.0), low = 1.0 - smoothstep(0.0, 0.30, l), cold = (0.35 + 0.65 * vDark) * (1.0 - 0.75 * warm);
  col = mix(col, vec3(l), 0.22 * cold) * mix(vec3(1.0), vec3(0.86, 1.0, 1.10), low * cold);
  col = mix(col, vec3(l) * vec3(0.94, 1.0, 1.04), 0.26 * fear);
  col = sRGBTransferOETF(vec4(col, 1.0)).rgb;
  col = texture(tGrade, clamp(col, 0.0, 1.0) * (31.0 / 32.0) + 0.5 / 32.0).rgb;
  if (back > 0.001) {
    // Lightning behind everything: distance decides, not light. Near is a flat black shape, far fades into the glare, the sky is gone.
    float d = ${(NEAR * FAR).toFixed(3)} / (${FAR.toFixed(1)} - texture2D(tDepth, uv).r * ${(FAR - NEAR).toFixed(3)}), open = smoothstep(${(FAR * 0.8).toFixed(1)}, ${(FAR * 0.97).toFixed(1)}, d), haze = 1.0 - exp(-max(0.0, d - 7.0) * 0.050);
    vec3 glare = mix(vec3(0.62, 0.78, 1.0), vec3(0.90, 0.955, 1.0), haze) * mix(haze * sqrt(haze) * 0.86, 1.0, open) * (1.0 - 0.10 * vig);
    col = mix(col, max(glare, col * smoothstep(0.93, 0.99, l) * (1.0 - open)), back); // eyes, flames and arcs shine through
  }
  // The drone's eye: cold, thin, a little gain, local contrast for shapes on the ground at 6x, scan noise. One uniform; switching lens compiles nothing.
  if (drone > 0.0005) {
    vec3 d = col; float dl = dot(d, vec3(0.2126, 0.7152, 0.0722));
    d = mix(d, vec3(dl) * vec3(0.80, 0.96, 1.10), 0.42);
    d = mix(vec3(dl), d, 0.88) * 1.10 + vec3(0.018, 0.026, 0.034);
    d = clamp((d - 0.20) * 1.18 + 0.20, 0.0, 1.0);
    float scan = 0.5 + 0.5 * sin(gl_FragCoord.y * 2.094 + time * 9.0);
    d *= 1.0 - 0.055 * scan;
    float roll = fract(vUv.y * 0.35 - time * 0.21); d += smoothstep(0.0, 0.05, roll) * (1.0 - smoothstep(0.05, 0.10, roll)) * 0.022;
    d += (hash(vec2(floor(gl_FragCoord.x * 0.5), floor(gl_FragCoord.y * 0.5 + time * 240.0))) - 0.5) * 0.045;
    col = mix(col, d, drone);
  }
  // Grain: the darker the scene and the spot, the more of it. Same size on every screen.
  vec2 at = floor(gl_FragCoord.xy / max(1.0, size.y / 900.0)) + fract(time * 7.13) * 911.0; float n0 = hash(at) - 0.5, n1 = hash(at + 37.7) - 0.5, shade = 1.0 - smoothstep(0.02, 0.45, dot(col, vec3(0.3, 0.6, 0.1)));
  col += (vec3(n0) + vec3(0.45, -0.25, 0.60) * n1) * (0.026 + 0.040 * fear + shade * (0.010 + 0.034 * vDark)) * (1.0 - 0.6 * l) * (1.0 - 0.45 * calm);
  if (cut > 0.001) {
    vec2 g = floor(gl_FragCoord.xy / max(1.0, size.y / 420.0)); float n = hash(g * vec2(0.37, 1.0) + fract(beat * 0.173) * 517.0);
    col = mix(col, vec3(l) * vec3(0.90, 1.02, 1.0), min(1.0, cut * 1.6)) * (1.0 - 0.16 * min(1.0, cut * 2.0) * step(0.5, fract(vUv.y * 210.0)));
    col = mix(col, vec3(0.05 + 0.42 * n * n) * vec3(0.90, 0.97, 1.10), snow);
  }
  vec2 t = (gl_FragCoord.xy - textRect.xy) / textRect.zw;
  if (textRect.z > 0.0 && t.x > 0.0 && t.x < 1.0 && t.y > 0.0 && t.y < 1.0) { vec4 s = texture2D(tText, t); col = mix(col, s.rgb, s.a); }
  // Interleaved gradient noise with the weight of a triangle, last of all: dark fog has fewer steps than the eye has.
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy + fract(time * 3.1) * 64.0, vec2(0.06711056, 0.00583715)))) * 2.0 - 1.0;
  col += sign(ign) * (1.0 - sqrt(1.0 - abs(ign))) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

/** What is brighter than the sensor can hold, at half size. Its mips are the bloom: a lit wall gives nothing to it. */
const HOT = /* glsl */`
uniform sampler2D tScene; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tScene, vUv).rgb; if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0); float b = max(c.r, max(c.g, c.b)), knee = clamp(b - 0.8, 0.0, 0.4);
  gl_FragColor = vec4(min(c, vec3(24.0)) * max(b - 1.0, knee * knee * 1.25) / max(b, 1e-4), 1.0);
}`;

const keep = () => { /* see render */ };
/** Out of ACES and back, for unmap. */
const _out = new THREE.Matrix3(), _in = new THREE.Matrix3(), _v = new THREE.Vector3();

export class BodycamPass {
  enabled = true;
  /** Reduced flashes: no silhouette, no static, half the grain. App copies the setting. */
  gentle = false; private flash = 0; private span = 0; private wall = 0; private readonly gate = new FlashGate();
  /** CS19. 0 = the bodycam's lens, 1 = the drone's (uniform `drone`). */
  drone = 0;
  /** CS19. Signal loss of the drone feed 0..1, added to `cut` while the drone is open. */
  droneTear = 0;
  /** Scene whose plain background colour needs care: on the canvas three.js leaves it out of tone mapping, here it cannot. */
  backdrop: THREE.Scene | null = null;
  private sky = new THREE.Color(); private skyFrom = new THREE.Color(-1, -1, -1);
  private target: THREE.WebGLRenderTarget; private cracks: THREE.WebGLRenderTarget; private baked = false;
  private geo = new THREE.BufferGeometry(); private scene = new THREE.Scene(); private cam = new THREE.Camera(); private quad: THREE.Mesh;
  private bake: THREE.ShaderMaterial; private mat: THREE.ShaderMaterial; private hotMat: THREE.ShaderMaterial; private hot: THREE.WebGLRenderTarget; private lut = grade();
  private canvas = document.createElement('canvas'); private ink = this.canvas.getContext('2d'); private text = new THREE.CanvasTexture(this.canvas);
  private shown = -1; private shownCam = -1; private time = 0; private after = 0;
  private buf = new THREE.Vector2();
  /** Dark where things touch, see ContactShadows.ts. Without this pass there are none. */
  readonly contact: ContactShadows;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType), resolveDepthBuffer: false });
    this.contact = new ContactShadows(renderer, this.target);
    this.cracks = new THREE.WebGLRenderTarget(1280, 720, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); this.geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    const flat = { vertexShader: VERT, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending };
    this.bake = new THREE.ShaderMaterial({ ...flat, fragmentShader: BAKE });
    this.text.minFilter = this.text.magFilter = THREE.LinearFilter; this.text.generateMipmaps = false;
    this.hot = new THREE.WebGLRenderTarget(1, 1, { type: this.target.texture.type, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.hotMat = new THREE.ShaderMaterial({ ...flat, fragmentShader: HOT, uniforms: { tScene: { value: this.target.texture } } });
    this.mat = new THREE.ShaderMaterial({ ...flat, vertexShader: METER, fragmentShader: FRAG, uniforms: {
      tScene: { value: this.target.texture }, tHot: { value: this.hot.texture }, tGrade: { value: this.lut }, tCrack: { value: this.cracks.texture }, tText: { value: this.text }, tDepth: { value: this.target.depthTexture }, back: { value: 0 }, calm: { value: 0 }, size: { value: new THREE.Vector2() }, crackFit: { value: new THREE.Vector2(1, 1) }, textRect: { value: new THREE.Vector4() },
      uFastBloom: { value: false }, aspect: { value: 1 }, fear: { value: 0 }, lens: { value: 0 }, hurt: { value: 0 }, expo: { value: 1 }, time: { value: 0 }, cut: { value: 0 }, rain: { value: 0 }, fog: { value: 0 }, shut: { value: 0 }, frost: { value: 0 }, shape: { value: 0 }, wipe: { value: -1 }, wetness: { value: 0 }, spent: { value: 0 }, flood: { value: 0 }, drone: { value: 0 }, turn: { value: 0 }, toneMappingExposure: { value: renderer.toneMappingExposure },
    } });
    this.quad = new THREE.Mesh(this.geo, this.mat); this.quad.frustumCulled = false; this.scene.add(this.quad); this.scene.matrixWorldAutoUpdate = false;
  }

  /** CSS pixels. Call after every change of size or pixel ratio; nothing is reallocated when the result is the same. */
  setSize(w: number, h: number) {
    const r = this.renderer.getPixelRatio(); this.resize(Math.max(1, Math.floor(w * r)), Math.max(1, Math.floor(h * r)), r);
  }
  private resize(pw: number, ph: number, r: number) {
    if (pw === this.target.width && ph === this.target.height) return;
    this.target.setSize(pw, ph); this.hot.setSize(Math.max(1, pw >> 1), Math.max(1, ph >> 1)); this.contact.resize();
    const u = this.mat.uniforms, aspect = pw / ph, wide = aspect / (16 / 9); u.size.value.set(pw, ph); u.aspect.value = aspect; u.crackFit.value.set(Math.min(1, wide), Math.min(1, 1 / wide));
    const k = r * THREE.MathUtils.clamp(ph / r / 720, 1, 1.5), tw = Math.ceil(TEXT_W * k), th = Math.ceil(TEXT_H * k); // grows with the picture, like the lines in styles.css
    if (tw !== this.canvas.width || th !== this.canvas.height) { this.canvas.width = tw; this.canvas.height = th; this.text.dispose(); }
    u.textRect.value.set(pw - tw - Math.round(TEXT_RIGHT * r), ph - th - Math.round(TEXT_TOP * r), tw, th); this.shown = -1;
  }

  /** Samples and mips of the HDR picture. The target stays the same object (ContactShadows holds it); only its storage on the card goes, and
   *  three makes it anew when it is next drawn into. Nothing happens when nothing changes. */
  setQuality(q: QualitySpec) {
    this.mat.uniforms.uFastBloom.value = q.fastBloom;
    const t = this.target, mips = !q.fastBloom; if (t.samples === q.msaa && t.texture.generateMipmaps === mips) return;
    t.dispose(); t.samples = q.msaa; t.texture.generateMipmaps = mips; t.texture.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  }

  /**
   * Lightning: for `seconds` (0.12) the sky blows out behind flat black shapes. Nothing with Reduced flashes, and never more
   * than three in a second.
   */
  silhouette(seconds: number) { if (this.gentle || !this.enabled || !(seconds > 0) || !this.gate.pass(this.wall)) return; this.flash = this.span = Math.min(0.2, seconds); }

  /** Compiles a scene's shaders for this target, so the first frame and the P key do not hitch. */
  warm(scene: THREE.Object3D, camera: THREE.Camera) {
    const was = this.renderer.getRenderTarget(); this.renderer.setRenderTarget(this.target); this.renderer.compile(scene, camera); this.renderer.setRenderTarget(was);
  }

  /** Where a point of the undistorted picture lands on screen, in NDC. DOM overlays use it to stay on target. */
  warp(v: THREE.Vector2): THREE.Vector2 {
    if (!this.enabled) return v;
    const a = this.target.width / this.target.height, D = a * a + 1, kx = 1 + CURVE + SIDE, ky = 1 + CURVE, qx = v.x, qy = v.y;
    if (Math.abs(qx) + Math.abs(qy) < 1e-6) return v;
    // Newton on the two-axis lens map in the shader (q = screen): undo it so labels and the aim point stay on target.
    let x = qx, y = qy;
    const f = (x: number, y: number) => { const r2 = (a * a * x * x + y * y) / D;
      return [x * (1 + CURVE * r2 + SIDE * x * x) / kx - qx, y * (1 + CURVE * r2) / ky - qy, r2]; };
    for (let i = 0; i < 6; i++) {
      const [fx, fy, r2] = f(x, y), drx = 2 * a * a * x / D, dry = 2 * y / D;
      const jxx = (1 + CURVE * r2 + SIDE * x * x + x * (CURVE * drx + 2 * SIDE * x)) / kx, jxy = x * CURVE * dry / kx;
      const jyx = y * CURVE * drx / ky, jyy = (1 + CURVE * r2 + y * CURVE * dry) / ky, det = jxx * jyy - jxy * jyx;
      if (Math.abs(det) < 1e-9) break;
      const dx = (jyy * fx - jxy * fy) / det, dy = (jxx * fy - jyx * fx) / det; x -= dx; y -= dy;
      if (Math.abs(dx) + Math.abs(dy) < 1e-7) break;
    }
    return v.set(x, y);
  }

  render(draw: () => void, s: BodycamState, dt: number) {
    const R = this.renderer;
    if (!this.enabled) { draw(); return; }
    R.getDrawingBufferSize(this.buf); this.resize(this.buf.x, this.buf.y, R.getPixelRatio()); // costs nothing unless the canvas changed
    const was = R.getRenderTarget();
    if (!this.baked) { this.baked = true; this.quad.material = this.bake; R.setRenderTarget(this.cracks); R.render(this.scene, this.cam); this.quad.material = this.mat; }
    // dt 0 repeats the last frame's grain and exposure exactly, so two states can be compared pixel by pixel.
    this.wall += dt; const back = this.gentle ? 0 : this.flash > 0 ? Math.min(1, this.flash / this.span / 0.3) : 0; this.flash = Math.max(0, this.flash - dt);
    const flash = THREE.MathUtils.clamp(s.flash || 0, 0, 1); this.time = (this.time + dt) % 3600;
    glass.flood = glass.flood < 0.01 ? 0 : glass.flood * Math.exp(-2.1 * dt); this.after = Math.max(flash, this.after * Math.exp(-4.5 * dt));
    const u = this.mat.uniforms, c01 = (v: number) => THREE.MathUtils.clamp(v || 0, 0, 1);
    const droneOn = this.drone > 0.0005; this.mat.uniforms.drone.value = c01(this.drone);
    u.fear.value = c01(s.fear); u.lens.value = c01(s.lens); u.hurt.value = c01(s.hurt); u.cut.value = this.gentle ? 0 : c01(Math.max(s.cut ?? 0, droneOn ? this.droneTear : 0)); u.rain.value = c01(s.rain ?? 0); u.fog.value = c01(s.fog ?? 0); u.shut.value = c01(1 - (s.air ?? 1)) ** 1.3; u.back.value = back; u.frost.value = c01(glass.frost); u.shape.value = c01(glass.shape); u.wipe.value = glass.wipe; u.wetness.value = c01(glass.wet); u.spent.value = c01(glass.spent); u.flood.value = c01(glass.flood) * (this.gentle ? 0.15 : 1); u.calm.value = this.gentle ? 1 : 0; u.time.value = this.time; u.toneMappingExposure.value = R.toneMappingExposure;
    u.expo.value = 1 + flash * 0.45 - (this.after - flash) * 0.28;
    u.turn.value = THREE.MathUtils.clamp(s.turn ?? 0, -3, 3);
    this.stamp(s.seconds, droneOn ? 0 : s.cam);
    const bg = this.backdrop?.background; if ((bg as THREE.Color | null)?.isColor) this.backdrop!.background = this.unmap(bg as THREE.Color, R.toneMappingExposure);
    // Depth is only copied out of the multisampled buffer while somebody reads it. For those frames the arms share it with the
    // world, so they are shapes as well; that a barrel may poke into a wall does not show in flat black.
    this.target.resolveDepthBuffer = back > 0; const clear = R.clearDepth; if (back > 0) R.clearDepth = keep;
    // The drone flies over a shadow map that is already drawn: one scene per frame, and no shadow pass on top.
    const shadows = R.shadowMap.autoUpdate, due = R.shadowMap.needsUpdate; if (droneOn) { R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false; }
    R.setRenderTarget(this.target); this.contact.begin(); draw(); this.contact.end(); R.clearDepth = clear; if (bg) this.backdrop!.background = bg;
    if (droneOn) { R.shadowMap.autoUpdate = shadows; R.shadowMap.needsUpdate = due; }
    if (!u.uFastBloom.value) { this.quad.material = this.hotMat; R.setRenderTarget(this.hot); R.render(this.scene, this.cam); this.quad.material = this.mat; }
    R.setRenderTarget(was); R.render(this.scene, this.cam);
  }

  /** The scene colour that comes out as c (skies are dark: the ACES part of the curve). Solved once per colour, by bisection. */
  private unmap(c: THREE.Color, exposure: number): THREE.Color {
    if (this.skyFrom.equals(c)) return this.sky; this.skyFrom.copy(c);
    const curve = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081), inv = (y: number) => { let a = 0, b = 60; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (curve(m) < y) a = m; else b = m; } return a; };
    const o = _out.set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert(), i = _in.set(0.59719, 0.35458, 0.04823, 0.07600, 0.90834, 0.01566, 0.02840, 0.13383, 0.83777).invert();
    const v = _v.set(c.r, c.g, c.b).applyMatrix3(o); v.set(inv(v.x), inv(v.y), inv(v.z)).applyMatrix3(i).multiplyScalar(0.6 / exposure);
    return this.sky.setRGB(Math.max(0, v.x), Math.max(0, v.y), Math.max(0, v.z), THREE.LinearSRGBColorSpace);
  }

  /** Redraws the clock once a second. */
  private stamp(seconds: number, cam: number) {
    const t = Math.max(0, Math.floor(seconds || 0)); this.mat.uniforms.textRect.value.z = cam > 0 ? this.canvas.width : 0;
    if (cam <= 0 || !this.ink || (t === this.shown && cam === this.shownCam)) return; this.shown = t; this.shownCam = cam;
    const g = this.ink, k = this.canvas.height / TEXT_H, two = (n: number) => String(n).padStart(2, '0'), line = `${two(Math.floor(t / 3600))}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}`;
    g.setTransform(this.canvas.width / TEXT_W, 0, 0, k, 0, 0); g.clearRect(0, 0, TEXT_W, TEXT_H); g.textAlign = 'right'; g.textBaseline = 'middle'; g.shadowColor = 'rgb(0 0 0 / .9)'; g.shadowBlur = 4 * k; g.lineWidth = 2.5; g.lineJoin = 'round'; g.strokeStyle = 'rgb(0 0 0 / .5)';
    g.fillStyle = 'rgb(236 240 250 / .82)'; g.font = "700 16px 'Barlow Condensed', sans-serif"; g.strokeText(line, TEXT_W - 4, 10); g.fillText(line, TEXT_W - 4, 10);
    const x = TEXT_W - 4 - g.measureText(line).width - 14; g.strokeText('REC', x, 10); g.fillText('REC', x, 10); if (t % 2 === 0) { g.fillStyle = 'rgb(232 48 40 / .95)'; g.beginPath(); g.arc(x - g.measureText('REC').width - 9, 9.5, 4.2, 0, 7); g.fill(); }
    this.text.needsUpdate = true;
  }
  dispose() { this.contact.dispose(); this.target.depthTexture?.dispose(); this.target.dispose(); this.hot.dispose(); this.hotMat.dispose(); this.lut.dispose(); this.cracks.dispose(); this.bake.dispose(); this.mat.dispose(); this.geo.dispose(); this.text.dispose(); }
}
