// Rain, wind, wet ground and lightning. The server owns the weather: `env` sets every level, and `flash` only
// ever answers a `lightning` event. Nothing is created here after the constructor.
import * as THREE from 'three';
import type { EnvSnap, IndoorInit, Vec3 } from '../../../shared/protocol';
import { BEAM, beamGlsl } from '../lighting/Torches';
import { weather } from '../textures/weather';
import { FIRE, type Forest } from './Forest';
import { rng } from './terrain';

/** Weather before the first snapshot: title screen and tests. */
export const CALM: EnvSnap = { storm: 0.12, rain: 0, wind: [0, 2.8], daylight: 0, blackout: false, tension: 0, masked: false, water: -0.55, turbines: false, lift: -1 };

/** Drops at full rain, the box they fill (metres) and how fast they fall. */
const DROPS = 5200, BOX = new THREE.Vector3(30, 15, 30), FALL = 11, AHEAD = 9, GALE = 12.5;
/** Roofs the rain knows about, how far they reach over the inner walls and how thick they are (House::raise). */
const ROOFS = 20, EAVES = 0.4, SLAB = 0.2;
const _f = new THREE.Vector3(), _at = new THREE.Vector3();

const VERT = /* glsl */`
uniform vec3 uBox, uFall, uVel, uMid; uniform float uPixel, uFlash; uniform vec4 uTorch[ ${BEAM.lights} ]; uniform vec3 uAim[ ${BEAM.lights} ]; uniform vec4 uFire;
uniform vec4 uRoof[ ${ROOFS} ]; uniform vec3 uTurn[ ${ROOFS} ]; uniform int uRoofs;
attribute vec4 aSeed; varying vec3 vC; varying vec2 vQ;
void main() {
  // Each drop repeats once per box, so a box that follows the camera never shows a seam.
  vec3 p = mod( aSeed.xyz * uBox + uFall - uMid, uBox ) - 0.5 * uBox + uMid, eye = p - cameraPosition; float d = length( eye );
  vec3 dir = normalize( uVel ), side = normalize( cross( dir, eye ) );
  // Never thinner than a pixel: far streaks get wider and fainter instead of breaking up into dots.
  float w = 0.0035 + 0.002 * aSeed.w, wide = max( w, d * uPixel * 0.55 );
  vec3 q = abs( p - uMid ) / ( 0.5 * uBox ); float fade = ( 1.0 - smoothstep( 0.75, 1.0, max( q.x, q.z ) ) ) * smoothstep( 0.7, 2.6, d );
  vec3 light = vec3( 0.014, 0.017, 0.028 ) + uFlash * vec3( 0.30, 0.35, 0.48 );
  for ( int i = 0; i < ${BEAM.lights}; i ++ ) {
    vec3 t = p - uTorch[ i ].xyz; float r = max( length( t ), 0.4 );
    light += vec3( 1.0, 0.93, 0.80 ) * uTorch[ i ].w * 0.45 * ${beamGlsl('dot( t / r, uAim[ i ] )')} * 1.9 / ( 1.0 + 0.035 * r * r );
  }
  vec3 h = p - uFire.xyz; light += vec3( 1.0, 0.45, 0.16 ) * uFire.w * 1.3 / ( 1.0 + 0.30 * dot( h, h ) );
  vC = light * fade * ( w / wide ) * ( 0.55 + 0.45 * aSeed.w ); vQ = position.xy;
  // Dry below a roof, and in the lee of it: a drop that would have come through the slab was never there.
  for ( int i = 0; i < ${ROOFS}; i ++ ) {
    if ( i >= uRoofs ) break; float up = uTurn[ i ].z - p.y; if ( up < 0.0 ) continue;
    vec2 a = p.xz - uRoof[ i ].xy, b = a + uVel.xz / uVel.y * up, t = uTurn[ i ].xy;
    a = abs( vec2( a.x * t.y - a.y * t.x, a.x * t.x + a.y * t.y ) ); b = abs( vec2( b.x * t.y - b.y * t.x, b.x * t.x + b.y * t.y ) );
    if ( all( lessThan( a, uRoof[ i ].zw ) ) || all( lessThan( b, uRoof[ i ].zw ) ) ) { vC = vec3( 0.0 ); gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); return; }
  }
  gl_Position = projectionMatrix * viewMatrix * vec4( p + dir * position.y * ( 0.30 + 0.34 * aSeed.w ) + side * position.x * wide, 1.0 );
}`;
const FRAG = /* glsl */`
varying vec3 vC; varying vec2 vQ;
void main() { gl_FragColor = vec4( vC * smoothstep( 0.5, 0.1, abs( vQ.y ) ), 1.0 ); }`;

export class Storm {
  readonly rain: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  private torch = Array.from({ length: BEAM.lights }, () => new THREE.Vector4()); private aim = Array.from({ length: BEAM.lights }, () => new THREE.Vector3(0, 0, 1));
  private u = {
    uBox: { value: BOX }, uFall: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3(0, -FALL, 0) }, uMid: { value: new THREE.Vector3() }, uPixel: { value: 0.001 }, uFlash: weather.flash,
    uTorch: { value: this.torch }, uAim: { value: this.aim }, uFire: { value: new THREE.Vector4() },
    uRoof: { value: Array.from({ length: ROOFS }, () => new THREE.Vector4()) }, uTurn: { value: Array.from({ length: ROOFS }, () => new THREE.Vector3()) }, uRoofs: { value: 0 },
  };
  private wet = -1;
  /** For photosensitive players: each strike is one slow, dim swell instead of a flicker. */
  get gentle() { return this.forest.gentle; } set gentle(on: boolean) { this.forest.gentle = on; }
  /** The running flash: when each flicker starts, how bright it is and how fast it dies. */
  private start = new Float32Array(4); private peak = new Float32Array(4); private decay = new Float32Array(4); private flickers = 0; private age = 0; private span = 0; private at = new THREE.Vector3(); private now = 0;
  /** 0..1. MAIN feeds it into cine.flash. */
  get light() { return this.now; }

  constructor(scene: THREE.Scene, private forest: Forest) {
    const g = this.geo, r = rng(41), seed = new Float32Array(DROPS * 4); for (let i = 0; i < seed.length; i++) seed[i] = r();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = 0; // 0 drops = no draw call
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    this.rain = new THREE.Mesh(g, m); this.rain.name = 'rain'; this.rain.frustumCulled = false; this.rain.renderOrder = 3; scene.add(this.rain);
    // Read here, not in update: torches and the final camera are only known when the frame is drawn.
    this.rain.onBeforeRender = (renderer, _s, camera) => this.aimRain(renderer, camera);
  }

  /** Houses that keep the rain out. Call after every world build; an empty list takes them all away. */
  roofs(list: readonly IndoorInit[]) {
    const u = this.u; u.uRoofs.value = Math.min(ROOFS, list.length);
    for (let i = 0; i < u.uRoofs.value; i++) { const r = list[i]; u.uRoof.value[i].set(r.p[0], r.p[2], r.half[0] + EAVES, r.half[2] + EAVES); u.uTurn.value[i].set(Math.sin(r.yaw), Math.cos(r.yaw), r.p[1] + r.half[1] + SLAB + 0.15); } // a streak hangs 15 cm below its drop
  }

  update(env: EnvSnap, camera: THREE.Vector3, dt: number) {
    const [x, z] = env.wind, speed = Math.hypot(x, z), k = Math.min(1, speed / GALE) ** 1.4, s = weather.sway.value, inv = speed > 1e-3 ? k / speed : 0;
    // Phases are integrated, so a rising wind speeds the trees up without making them jump.
    s.set(x * inv, z * inv, (s.z + dt * (0.5 + 1.3 * k)) % 62.8318531, (s.w + dt * (1.2 + 2.6 * k)) % 62.8318531);
    // Soaks within seconds, dries within a minute. Whoever joins mid-storm finds it wet already.
    // A night in the backwoods is never dry: the ground keeps a base wetness (damp hollows, glossy mud) even when it is not raining.
    this.wet = this.wet < 0 ? env.rain : this.wet + (env.rain - this.wet) * (1 - Math.exp(-dt / (env.rain > this.wet ? 5 : 25))); weather.wet.value = Math.max(0.55, this.wet);
    const u = this.u, v = u.uVel.value.set(x * 0.55, -FALL, z * 0.55), f = u.uFall.value.addScaledVector(v, dt); f.set(f.x % BOX.x, f.y % BOX.y, f.z % BOX.z);
    this.geo.instanceCount = env.rain < 0.01 ? 0 : Math.ceil(DROPS * Math.min(1, env.rain) ** 1.3);
    this.flicker(camera, dt);
  }

  /** Answers one `lightning` event. The flicker pattern comes from the strike itself, so every player sees the same one. */
  flash(p: Vec3, power: number) {
    const r = rng(Math.round((p[0] * 131 + p[2] * 977) * 16)); this.flickers = 2 + Math.floor(r() * 1.99); // never more than three in a second: that is where flicker starts to be dangerous
    const main = Math.floor(r() * this.flickers); let t = 0;
    for (let i = 0; i < this.flickers; i++) { this.start[i] = t; this.peak[i] = Math.min(1, power) * (i === main ? 1 : 0.35 + 0.35 * r()); this.decay[i] = i === main ? 0.075 : 0.03 + 0.03 * r(); t += 0.07 + 0.09 * r(); }
    this.span = this.gentle ? 1.4 : Math.min(0.62, this.start[this.flickers - 1] + 0.24); this.soft = this.gentle ? 0.4 * Math.min(1, power) : 0; this.age = 0; this.at.fromArray(p); this.fresh = true; weather.strike.value.set(p[0], p[2]);
  }
  private fresh = false; private soft = 0;
  private flicker(camera: THREE.Vector3, dt: number) {
    if (!this.span) return;
    // The first frame shows the first flicker at its peak, however long the frame took.
    if (this.fresh) this.fresh = false; else this.age += dt; let l = 0;
    if (this.age >= this.span) this.span = 0;
    else if (this.soft) l = this.soft * Math.sin(Math.PI * this.age / this.span) ** 2;
    else { for (let i = 0; i < this.flickers; i++) if (this.age >= this.start[i]) l = Math.max(l, this.peak[i] * Math.exp((this.start[i] - this.age) / this.decay[i])); l *= Math.min(1, (this.span - this.age) / 0.1); }
    this.now = weather.flash.value = l; this.forest.setFlash(l, this.at, camera);
  }

  private aimRain(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    const u = this.u, e = camera.matrixWorld.elements; _f.set(-e[8], 0, -e[10]).normalize();
    // Most of the box goes in front of the lens. Drops stay where they are in the world when it turns.
    u.uMid.value.setFromMatrixPosition(camera.matrixWorld).addScaledVector(_f, AHEAD);
    u.uPixel.value = 2 / (camera.projectionMatrix.elements[5] * renderer.domElement.height);
    const l = this.forest.flashlights; for (let i = 0; i < l.length; i++) { const p = l[i].position; this.torch[i].set(p.x, p.y, p.z, l[i].intensity / 95); this.aim[i].copy(_at.copy(l[i].target.position).sub(p)).normalize(); }
    const fire = this.forest.fireLight; u.uFire.value.set(fire.position.x, fire.position.y, fire.position.z, fire.intensity / FIRE);
  }
}
