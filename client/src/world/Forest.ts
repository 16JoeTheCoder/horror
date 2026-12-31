// Night forest: terrain, instanced pines and rocks, campfire, sky, flashlights, props.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropSnap, RockInit } from '../../../shared/protocol';
import { CAMP_RADIUS } from '../../../shared/protocol';
import { Cones } from '../lighting/Cones';
import { torchLights, Torches } from '../lighting/Torches';
import type { PbrKind } from '../textures/generate';
import { pbr } from '../textures/pbr';
import { terrainMaterial, triMaterial } from '../textures/triplanar';
import { addSway, mist, swayDepth, weather, type SwayShape } from '../textures/weather';
import { Batch, shortened } from './Batch';
import { collectLights, type LightPoint } from './Beats';
import { landmarkBatch } from './props/landmarks';
import { canopyAtlas } from './Canopy';
import { kitLight } from '../textures/kit';
import { CRYPT, hillOf, isStone, pitAt, type Pit } from './Hill';
import { furniture, thingOf } from './Kit';
import { lampLight, placesOf, zoneOf } from './Places';
import { air as zoneAir } from './Zones';
import { barren, bigOf, CAGE, drowned, dug, flush, heightAt, isDam, isHill, onDam, outside, rng, roadDist, woods, type WorldShape } from './terrain';
import { crownMatrix, crowns, pebbleMesh, planWoods, stone, trunkMatrix, trunks, type TreeClass, type Woods } from './Variation';

/** Night air, as the bare canvas shows it and as the graded pass needs it. A cold blue-grey haze, lighter than a trunk in
 *  shadow: trees and monsters read as black shapes against it at 10 to 30 m, brighter towards the moon and near the ground. */
const NIGHT = 0x0d1118, GRADED = new THREE.Color(0.0150, 0.0198, 0.0300);
/** FogExp2 of the night: at ground level half of a trunk is gone by 8 m and all but a twentieth by 17 m. Zones.ts has the factors, the banks below open and close it. */
const THICK = 0.071;
/** How much further the haze closes in: with the tension of the match, and while something holds its breath (`hold`). It swells by itself, slower than anyone notices. */
const CLOSE = 0.30, HELD = 0.38, SWELL = 0.13;
/** Banks of haze that drift through the wood. xy = how far they have drifted, z = their own slow turning, w = how much of them there is. */
const bank = new THREE.Vector4(0, 0, 0, 1);
/** What the open sky has over the air, linear. */
const GLOW = new THREE.Color(0.003, 0.004, 0.007);
/** Direction from the eye towards the moon: the haze is brightest there, and the light of the night comes from it. */
export const MOON_DIR = new THREE.Vector3(-0.62, 0.25, -0.745).normalize();
/** Peak colour the haze takes on towards the moon, linear. Fades to nothing towards dawn. */
const MOON_HAZE = new THREE.Color(0.046, 0.056, 0.074);
export const moonDir = { value: MOON_DIR }, moonHaze = { value: MOON_HAZE };
/** The moon in calm weather. Lightning borrows this light and gives it back exactly like this. */
const MOON = { color: new THREE.Color(0x9aa6f2), power: 0.44, at: MOON_DIR.clone().multiplyScalar(84) };
const BOLT = new THREE.Color(0xdfe6ff), BOLT_POWER = 3.6;
/** What a full flash adds to the haze and the open sky, linear. */
const HAZE = new THREE.Color(0.052, 0.070, 0.120);
/** Skylight at night, and the dawn: the one warm, clean light in the game (STORY_BIBLE.md). `haze` is linear for the graded
 *  picture, `raw` the same for the bare canvas. The sun stands where the clouds glow (Sky.ts). */
const DOME = { sky: new THREE.Color(0x7482d6), ground: new THREE.Color(0x3a3358), power: 0.44 };
export const SUN = new THREE.Vector3(46, 15, -24), DAWN_HAZE = new THREE.Color(0.50, 0.275, 0.135);
/** The sky's own gradient, shared between the dome and the fog so distant trees fade into exactly the sky behind them. */
const fogSky = { uFogZenith: { value: new THREE.Vector3(0.0042, 0.0062, 0.0125) }, uFogDawnHaze: { value: new THREE.Vector3().fromArray(DAWN_HAZE.toArray()) }, uFogDawnUp: { value: new THREE.Vector3(0.085, 0.185, 0.330) }, uFogDawnSun: { value: new THREE.Vector3(1.0, 0.46, 0.16) }, uFogDawnDir: { value: SUN.clone().normalize() }, uFogDay: weather.day };
const DAWN = { sun: new THREE.Color(1.0, 0.60, 0.28), power: 5.6, sky: new THREE.Color(1.0, 0.82, 0.74), ground: new THREE.Color(0.40, 0.27, 0.20), dome: 1.75, haze: DAWN_HAZE, raw: new THREE.Color(0.62, 0.42, 0.28), thick: 0.013, sec: 4 };
/** The graves that open by themselves lie open. Endless.ts decides when. */
export const unrest = { open: false };
/** How big the campfire burns. 1 = the story's campfire; Endless.ts turns it from embers (0.3) to a bonfire. */
export const blaze = { want: 1 };
/** Strength of the campfire. The one safe place has to carry further now that the sky no longer helps. */
export const FIRE = 46;
/** A blackout leaves this much of the fire, in this colour. */
const EMBER = 0.045, FIRE_HOT = new THREE.Color(0xffa662), FIRE_LOW = new THREE.Color(0xff4a1c), DARK_SEC = 0.3, RELIGHT_SEC = 1;
/** Density by the height of what is seen: a quarter more near the ground and in trenches, all of it gone at 1.8 m, a little cleaner above.
 *  Deeper than six metres nothing changes: Blackwater lies at -18 as a whole. In the
 *  shared chunk and not material by material: half of them have a hook of their own, and a body must not fade otherwise than the wall behind it. */
const BANKS = /* glsl */`uniform vec4 fogBank;
// 0 = a gap, 1 = the middle of a bank. A few sines folded into each other: no texture unit, no seam, and it never repeats where anyone could see it.
float fogWisp( vec3 p ) {
  vec2 q = p.xz * 0.40 + fogBank.xy; q += 1.1 * vec2( sin( q.y * 0.83 + fogBank.z ), sin( q.x * 0.71 - fogBank.z * 0.8 ) );
  float n = sin( q.x + 1.3 * sin( q.y * 0.6 ) ) * sin( q.y * 1.1 + p.y * 0.35 ) + 0.55 * sin( q.x * 2.3 + fogBank.z * 1.7 + p.y * 0.9 ) * sin( q.y * 2.7 - p.y * 0.6 );
  return smoothstep( -0.85, 0.95, n );
}
// What hangs in the first metres along a look: what it hides, and how pale the haze behind it is. The sky dome asks the same, so the two never part.
float fogVeil( vec3 r, float d ) { return 0.45 * fogWisp( cameraPosition + r * min( d * 0.5, 5.0 ) ) + 0.55 * fogWisp( cameraPosition + r * min( d, 12.5 ) ); }
float fogPale( float veil, float up ) { return 1.0 + fogBank.w * ( 1.15 * veil - 0.62 ) * ( 1.0 - smoothstep( 0.10, 0.55, up ) ); }`;
const LOW_FOG = BANKS + /* glsl */`
float fogLow() { return fogDensity * mix( 1.0, mix( 1.42, 0.98, smoothstep( 0.5, 2.2, vFogY ) ), smoothstep( -6.0, -4.5, vFogY ) ); }
// Far things do not fade to one flat colour: they fade into the very sky behind them, which is the horizon haze low down and the zenith overhead, with the moon's scatter. Same terms as the sky dome so a tree at 100% fog matches the sky it stands against.
vec3 fogAir( vec3 r ) {
  float up = clamp( r.y, 0.0, 1.0 );
  vec3 night = mix( fogColor, uFogZenith, pow( up, 0.55 ) ); float m = max( dot( r, fogMoonDir ), 0.0 );
  night += fogMoon * ( pow( m, 5.0 ) * 0.26 + pow( m, 40.0 ) * 0.42 + pow( m, 360.0 ) * 0.42 ); night = mix( night, fogColor, smoothstep( 0.0, -0.06, r.y ) );
  float s = max( dot( r, uFogDawnDir ), 0.0 );
  vec3 dawn = mix( uFogDawnHaze, uFogDawnUp, smoothstep( 0.02, 0.50, r.y ) ) + uFogDawnSun * ( 0.40 * pow( s, 5.0 ) + 1.6 * pow( s, 60.0 ) + 9.0 * smoothstep( 0.9982, 0.9992, s ) );
  float open = clamp( dot( fogColor, vec3( 0.3333 ) ) / 0.0216, 0.0, 1.0 );
  return mix( fogColor, mix( night, dawn, uFogDay ), open );
}
vec3 fogTint( vec3 r, float veil ) { return fogAir( r ) * fogPale( veil, r.y ) * ( 1.0 + 0.55 * vFogMist ) + vec3( 0.010, 0.013, 0.019 ) * vFogMist; }`;
// The same haze with a floor of fog under it: each ray counts how much of it runs through the low, thick part, and that part is paler.
THREE.ShaderChunk.fog_pars_vertex = THREE.ShaderChunk.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth, vFogMist, vFogY; varying vec3 vFogView; uniform vec2 fogMist;');
THREE.ShaderChunk.fog_vertex = THREE.ShaderChunk.fog_vertex.replace('vFogDepth = - mvPosition.z;', /* glsl */`vFogDepth = - mvPosition.z; vFogView = mvPosition.xyz;
	{ float fogY = cameraPosition.y + dot( viewMatrix[ 1 ].xyz, mvPosition.xyz ); vFogY = fogY; vec3 fogK = clamp( ( fogMist.y - vec3( cameraPosition.y, 0.5 * ( cameraPosition.y + fogY ), fogY ) ) * 0.25, 0.0, 1.0 ); vFogMist = fogMist.x * dot( fogK, vec3( 0.25, 0.5, 0.25 ) ); vFogDepth *= 1.0 + vFogMist; }`);
THREE.ShaderChunk.fog_pars_fragment = THREE.ShaderChunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth, vFogMist, vFogY; varying vec3 vFogView; uniform vec3 fogMoonDir, fogMoon, uFogZenith, uFogDawnHaze, uFogDawnUp, uFogDawnSun, uFogDawnDir; uniform float uFogDay;').replace('uniform float fogDensity;', `uniform float fogDensity;\n${LOW_FOG}`);
// Colour goes before shape does: half of it is lost to the haze a little ahead of the rest. Here and not in the bodycam pass, which knows no distances.
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('exp( - fogDensity * fogDensity * vFogDepth * vFogDepth )', 'exp( - fogThick * fogThick * vFogDepth * vFogDepth )').replace('float fogFactor', `vec3 fogRay = normalize( ( vec4( vFogView, 0.0 ) * viewMatrix ).xyz ); float fogVeiled = fogVeil( fogRay, length( vFogView ) ), fogThick = fogLow() * ( 1.0 + fogBank.w * ( 1.05 * fogVeiled - 0.45 ) );
	float fogFactor`).replace('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', /* glsl */`float fogK = 1.0;
#ifdef FOLIAGE
  fogK = 0.86;
#endif
gl_FragColor.rgb = mix( mix( gl_FragColor.rgb, vec3( dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.62 * fogFactor ), fogTint( fogRay, fogVeiled ) * fogK, fogFactor );`);
for (const s of Object.values(THREE.ShaderLib)) if (s.uniforms.fogColor) Object.assign(s.uniforms, { fogMist: { value: mist }, fogBank: { value: bank }, fogMoonDir: moonDir, fogMoon: moonHaze, ...fogSky });
/** Practical glows: camera-facing additive quads, one instanced draw call for every lantern, candle and the fire. */
const glowU = { uDensity: { value: THICK } };
const glowMat = new THREE.ShaderMaterial({ uniforms: glowU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vColor; varying float vFogD;
    void main() { vec4 c = modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); float size = length( instanceMatrix[ 0 ].xyz ); c.xy += position.xy * size; vUv = uv; vColor = instanceColor; vFogD = - c.z; gl_Position = projectionMatrix * c; }`,
  fragmentShader: /* glsl */`uniform float uDensity; varying vec2 vUv; varying vec3 vColor; varying float vFogD;
    void main() { vec2 d = vUv * 2.0 - 1.0; float r = length( d ); float halo = pow( max( 0.0, 1.0 - r ), 3.0 ), core = exp( - r * r * 95.0 );
      float shape = ( halo * 0.22 + core * 2.6 ) * smoothstep( 1.0, 0.84, r ); float fogF = exp( - uDensity * uDensity * vFogD * vFogD * 0.55 );
      gl_FragColor = vec4( vColor * shape * ( 0.28 + 0.72 * fogF ), 1.0 ); }` });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0), _f = new THREE.Frustum(), _ball = new THREE.Sphere(), Z_AXIS = new THREE.Vector3(0, 0, 1), _skyP = new THREE.Vector3(), _skyN = new THREE.Vector3();
/** Sky dome: the haze at the horizon to a cold zenith, the moon's light scattered across it, and dawn in the colours of Sky.ts. */
const DOME_VERT = /* glsl */`varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;
const DOME_FRAG = /* glsl */`
uniform vec3 uHorizon, uZenith, uMoonDir, uMoonGlow, uDawnHaze, uDawnUp, uDawnSun, uDawnDir; uniform float uDay; varying vec3 vDir;
${BANKS}
void main() {
  vec3 d = normalize( vDir ); float up = clamp( d.y, 0.0, 1.0 );
  vec3 night = mix( uHorizon, uZenith, pow( up, 0.55 ) );
  float m = max( dot( d, normalize( uMoonDir ) ), 0.0 );
  night += uMoonGlow * ( pow( m, 5.0 ) * 0.26 + pow( m, 40.0 ) * 0.42 + pow( m, 360.0 ) * 0.42 );
  night = mix( night, uHorizon, smoothstep( 0.0, -0.06, d.y ) );
  float s = max( dot( d, uDawnDir ), 0.0 );
  vec3 dawn = mix( uDawnHaze, uDawnUp, smoothstep( 0.02, 0.50, d.y ) ) + uDawnSun * ( 0.40 * pow( s, 5.0 ) + 1.6 * pow( s, 60.0 ) + 9.0 * smoothstep( 0.9982, 0.9992, s ) );
  gl_FragColor = vec4( mix( night, dawn, uDay ) * fogPale( fogVeil( d, 1000.0 ), d.y ), 1.0 );
}`;
/** The moon's face: sharp limb, cold white light, grey-blue maria and a handful of pale craters. */
function moonFace(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!, r = rng(91);
  const g = x.createRadialGradient(128, 128, 8, 128, 128, 124); g.addColorStop(0, '#ffffff'); g.addColorStop(0.80, '#f3f6ff'); g.addColorStop(0.93, '#cfd9f3'); g.addColorStop(0.972, '#8e9dc6'); g.addColorStop(1, 'rgba(90,104,140,0)');
  x.fillStyle = g; x.beginPath(); x.arc(128, 128, 124, 0, 7); x.fill();
  x.save(); x.beginPath(); x.arc(128, 128, 121, 0, 7); x.clip();
  for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 102, s = 8 + r() * 26, gx = 128 + Math.cos(a) * d, gy = 128 + Math.sin(a) * d, gr = x.createRadialGradient(gx, gy, 0, gx, gy, s); gr.addColorStop(0, `rgba(128,141,174,${0.10 + r() * 0.14})`); gr.addColorStop(1, 'rgba(128,141,174,0)'); x.fillStyle = gr; x.beginPath(); x.arc(gx, gy, s, 0, 7); x.fill(); }
  for (let i = 0; i < 44; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 110, s = 1 + r() * 3.2, gx = 128 + Math.cos(a) * d, gy = 128 + Math.sin(a) * d; x.fillStyle = `rgba(110,123,158,${0.10 + r() * 0.16})`; x.beginPath(); x.arc(gx, gy, s, 0, 7); x.fill(); }
  x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** Its halo: a broad icy scatter that fades without a hard edge. */
function haloFace(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!, g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(232,240,255,0.95)'); g.addColorStop(0.09, 'rgba(176,198,255,0.50)'); g.addColorStop(0.26, 'rgba(116,142,226,0.19)'); g.addColorStop(0.56, 'rgba(66,88,158,0.065)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function tint(g: THREE.BufferGeometry, f: (x: number, y: number, z: number, out: THREE.Color) => void) {
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { f(p.getX(i), p.getY(i), p.getZ(i), _c); _c.toArray(a, i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Moves a part into place and strips it to what a merged triplanar mesh needs. */
function place(g: THREE.BufferGeometry, m: THREE.Matrix4, shade = 1) {
  g.applyMatrix4(m); const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv');
  return n.attributes.color ? n : tint(n, (_x, _y, _z, c) => c.setScalar(shade));
}

// Crown and trunk have the same shape in metres above the root, so they bend together.
const CROWN: SwayShape = { base: 0, height: 11, amp: 1.05, flutter: 0.05 }, TRUNK: SwayShape = { base: 0, height: 11, amp: 1.05, flutter: 0 };
// Foliage is plain Lambert with the painted branch atlas, alpha-tested, and lives as long as the page like the shared pbr() materials.
const needles = new THREE.MeshLambertMaterial({ map: canopyAtlas(), vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.42 });
// Cards are lit from above on both faces, like grass: the default flip would turn half of every crown black.
needles.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n#define FOLIAGE').replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;'); };
needles.customProgramCacheKey = () => 'needles'; addSway(needles, CROWN);
const grass = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
// Blades are lit from above on both faces. The default flip would turn every second blade black.
grass.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;'); };
grass.customProgramCacheKey = () => 'grass'; addSway(grass, { base: 0, height: 0.42, amp: 0.10, flutter: 0.03 });
const crownDepth = swayDepth(CROWN), trunkDepth = swayDepth(TRUNK);

// An InstancedMesh or BatchedMesh with a count of 0 issues no draw call: that is how parts sit out a pass below.
interface Prop { kind: 0 | 1; at: THREE.Vector3; rot: THREE.Quaternion; size: THREE.Vector3; p: THREE.Vector3; q: THREE.Quaternion }

export class Forest {
  readonly group = new THREE.Group();
  /** The four real torches, the first one yours. `torches` hands them out, `beams` is what shows of light in the air. */
  readonly flashlights: THREE.SpotLight[] = torchLights(); readonly beams: Cones; readonly torches: Torches;
  readonly fireLight = new THREE.PointLight(FIRE_HOT, FIRE, 34, 1.45);
  /** Soft key from the lobby camera so faces and outfits read; off while playing. */
  readonly lobbyKey = new THREE.DirectionalLight(0xcdd6ff, 0);
  readonly moon = new THREE.DirectionalLight(MOON.color, MOON.power); private dome = new THREE.HemisphereLight(DOME.sky, DOME.ground, DOME.power);
  /** Moon and air without lightning: equal to MOON and `calm` at night, the sun and its haze at dawn. */
  private key = { color: MOON.color.clone(), power: MOON.power, at: MOON.at.clone() }; private air = new THREE.Color(NIGHT); private graded = false;
  private day = 0; private dayWant = 0; private stars!: THREE.PointsMaterial; private disc!: THREE.Mesh; private halo!: THREE.Sprite; private moonMat!: THREE.MeshBasicMaterial; private domeMat!: THREE.ShaderMaterial; private blaze = 1;
  /** Night sky dome: a cold gradient from the haze at the horizon to the zenith, the moon's scattered light, and dawn in the same colours as Sky.ts. */
  private skyU = { uHorizon: { value: new THREE.Color() }, fogBank: { value: bank }, uZenith: fogSky.uFogZenith, uMoonDir: moonDir, uMoonGlow: moonHaze, uDay: weather.day, uDawnHaze: fogSky.uFogDawnHaze, uDawnUp: fogSky.uFogDawnUp, uDawnSun: fogSky.uFogDawnSun, uDawnDir: fogSky.uFogDawnDir };
  /** Patches of ground over the late graves: whole, and with the hole in them. */
  private turf: { b: Batch; shut: number[]; open: number[] } | null = null; private opened = false;
  heights: number[] = [];
  /** What grows and lies here (Variation.ts), with counts per family in `stats`. */
  plan!: Woods;
  /** Fog and sky without lightning. */
  private calm = new THREE.Color(NIGHT); private lit = false;
  /** 1 = powered, 0 = blackout. */
  private power = 1; private powered = true;
  private world = new THREE.Group(); private batches: Batch[] = []; private grass: { m: THREE.InstancedMesh; x: number; z: number; full: number; half: number }[] = [];
  /** Everything of the campfire but its light, which others look up in world space. `hearth` is where it burns. */
  private fire = new THREE.Group(); private hearth = new THREE.Vector3(); private burning = true;
  private flames!: THREE.Mesh; private flameBase!: Float32Array;
  private embers!: THREE.Points;
  private props = new Map<number, Prop>(); private propList: Prop[] = []; private propMesh: THREE.InstancedMesh[] = []; private propsMoved = false;
  /** Solids that never move, gathered for the shadow passes. Sorted by distance from the fire. */
  private casters: { g: THREE.BufferGeometry; d: number }[] = [];
  private t = 0; private frame = 0;
  /** Trees of the map and their LOD bookkeeping (one instance each in the stem and crown batches). */
  private trees: { x: number; y: number; z: number; cls: TreeClass; stem: number; crown: number; ns: number; ms: number; nc: number; mc: number; fc: number; lod: number; thin: boolean }[] = [];
  private treeStems: THREE.BatchedMesh | null = null; private treeTops: THREE.BatchedMesh | null = null;
  private sproutIds: number[] = []; private thinCrowns = false; private lodAt = { x: 1e9, z: 1e9, y: 1e9 };
  /** Practicals of the map: their glow sprites and the pools they paint on the ground. */
  private lights: LightPoint[] = []; private glow: THREE.InstancedMesh | null = null; private glowBase: THREE.Color[] = [];
  /** For photosensitive players. App sets Storm.gentle, which passes it on. */
  gentle = false;
  /** The failing torch: how badly (0..1), seconds left of this flicker and of its dark part, how dark that is, and what the filament gives now. */
  private strobe = 0; private beat = 0; private dark = 0; private low = 0; private lamp = 1; private sag = 0;

  constructor(readonly scene: THREE.Scene) {
    scene.fog = new THREE.FogExp2(NIGHT, THICK);
    scene.background = new THREE.Color(NIGHT);
    scene.add(this.group); this.group.add(this.world, this.fire);
    this.group.add(this.dome);
    this.moon.position.copy(MOON.at); this.group.add(this.moon);
    this.lobbyKey.position.set(2.5, 4, 9); this.group.add(this.lobbyKey);
    this.buildSky(); this.buildFire();
    // Always present and only dimmed: changing the light count would recompile every material.
    for (const l of this.flashlights) this.group.add(l, l.target);
    this.beams = new Cones(scene); this.torches = new Torches(this.flashlights, this.beams);
  }

  /**
   * Fog and sky are drawn as display colours when rendering straight to the canvas. A post pass that applies
   * ACES (exposure 1.25) and sRGB itself needs the linear value that comes out as NIGHT, or the night turns black.
   */
  setPostGraded(on: boolean) {
    if (on) this.calm.copy(GRADED); else this.calm.setHex(NIGHT);
    this.graded = on; this.daylight();
  }
  private haze(k: number) {
    const c = (this.scene.fog as THREE.FogExp2).color.copy(this.air); k *= zoneAir.moon; if (k > 0) { c.r += HAZE.r * k; c.g += HAZE.g * k; c.b += HAZE.b * k; }
    const s = (this.scene.background as THREE.Color).copy(c), n = 1 - weather.day.value; s.r += GLOW.r * n; s.g += GLOW.g * n; s.b += GLOW.b * n;
    this.skyU.uHorizon.value.copy(c);
  }

  /** Lightning, driven by Storm every frame: the moon light turns to come from `at` as seen from `eye`. 0 restores the calm night exactly. */
  setFlash(light: number, at: THREE.Vector3, eye: THREE.Vector3) {
    const m = this.moon; if (light <= 0) { if (this.lit) { this.lit = false; m.color.copy(this.key.color); m.intensity = this.key.power; m.position.copy(this.key.at); this.haze(0); } return; }
    this.lit = true; const x = at.x - eye.x, z = at.z - eye.z;
    m.position.set(x, Math.max(30, Math.hypot(x, z) * 0.62), z); m.color.lerpColors(this.key.color, BOLT, light); m.intensity = this.key.power + BOLT_POWER * light * zoneAir.moon; this.haze(light);
  }

  /** 0..1, App.ts writes it: the tension of the match. The haze comes closer, slowly, and goes again; it never says from where. */
  close = 0;
  /** 0..1: something holds its breath. The banks stop where they are and the haze draws in within a second (horror/events/ambush.ts). */
  hold = 0;
  private thick = THICK; private near = 0; private held = 0; private swell = Math.random() * 600;
  /** Every frame: the banks drift and the air opens and closes. Only numbers in uniforms, nothing is compiled again. */
  private breathe(dt: number) {
    const still = 1 - 0.96 * this.held, k = weather.day.value, u = this.swell += dt; this.near += (this.close - this.near) * (1 - Math.exp(-dt / 5)); this.held += (this.hold - this.held) * (1 - Math.exp(-dt / (this.hold > this.held ? 0.55 : 1.6)));
    bank.x += dt * 0.085 * still; bank.y += dt * 0.050 * still; bank.z += dt * 0.105 * still; bank.w = (1 - 0.7 * k) * (0.30 + 0.70 * zoneAir.moon);
    // Two slow waves that never meet twice: 47 and 81 seconds.
    const swell = SWELL * (0.6 * Math.sin(u * 0.1337) + 0.4 * Math.sin(u * 0.0776 + 1)) * bank.w;
    (this.scene.fog as THREE.FogExp2).density = this.thick * (1 + (1 - k) * (swell + (CLOSE * this.near + HELD * this.held) * (0.35 + 0.65 * zoneAir.moon)));
  }

  /** How much light the sky gives where the camera is, 1 = a normal night in the open. For lighting/NightAir.ts. */
  get skylight() { return this.dome.intensity / DOME.power; }
  /** Any daylight: the haze is thin then and hides nothing that is left out at a distance. */
  get bright() { return this.day > 0; }
  /** 0 = night, 1 = dawn. Call it with the same value as often as you like: the light takes four seconds to get there. */
  setDay(k: number) { this.dayWant = THREE.MathUtils.clamp(k, 0, 1); }
  /** Writes the light of the current hour. At 0 every number is the night's own, bit for bit. */
  private daylight() {
    const d = this.day, k = d * d * (3 - 2 * d), key = this.key, lerp = THREE.MathUtils.lerp; weather.day.value = k;
    key.color.copy(MOON.color); key.at.copy(MOON.at); this.air.copy(this.calm); this.dome.color.copy(DOME.sky); this.dome.groundColor.copy(DOME.ground);
    if (k > 0) { key.color.lerp(DAWN.sun, k); key.at.lerp(SUN, k); this.air.lerp(this.graded ? DAWN.haze : DAWN.raw, k); this.dome.color.lerp(DAWN.sky, k); this.dome.groundColor.lerp(DAWN.ground, k); }
    key.power = k > 0 ? lerp(MOON.power, DAWN.power, k) : MOON.power; this.dome.intensity = k > 0 ? lerp(DOME.power, DAWN.dome, k) : DOME.power; this.thick = k > 0 ? lerp(THICK, DAWN.thick, k) : THICK;
    // The place the camera is in (Zones.ts): below ground there is no moon and the haze is its own.
    key.power *= zoneAir.moon; this.air.r *= zoneAir.fog[0]; this.air.g *= zoneAir.fog[1]; this.air.b *= zoneAir.fog[2]; const c = this.dome.color; c.setRGB(c.r * zoneAir.tint[0], c.g * zoneAir.tint[1], c.b * zoneAir.tint[2]); this.dome.intensity *= zoneAir.dome; this.thick *= zoneAir.thick;
    // The moon goes down behind the trees while the stars fade, and its light on the haze goes with it.
    this.stars.opacity = 0.30 * (1 - k); moonHaze.value.copy(MOON_HAZE).multiplyScalar(1 - k);
    if (!this.lit) { this.moon.color.copy(key.color); this.moon.intensity = key.power; this.moon.position.copy(key.at); this.haze(0); }
  }

  /** The player's own torch fails: 0 = steady, 1 = goes out between flickers, 3 to 6 of them a second. It keeps the last value, so call it every frame or on every change.
   *  With Reduced flashes it only sags, once and slowly, to 40% and comes back when k returns to 0. */
  torchStrobe(k: number) { this.strobe = Math.max(THREE.MathUtils.clamp(k, 0, 1), this.falter); }
  /** 0..1, written by horror/events/ambush.ts: the least the torch falters by, and how far it is out altogether. */
  falter = 0; out = 0; private gone = 0;
  private failing(dt: number): number {
    const k = this.strobe; this.sag = THREE.MathUtils.clamp(this.sag + (this.gentle && k > 0 ? dt : -dt) / 1.4, 0, 1);
    if (this.gentle || k <= 0) { this.beat = this.dark = 0; if (this.gentle) this.lamp = 1; } // the switch itself must not flash either
    else if ((this.beat -= dt) <= 0) { this.beat = 0.167 + 0.166 * Math.random(); this.dark = this.beat * (0.35 + 0.3 * Math.random()); this.low = 1 - k * (0.72 + 0.28 * Math.random()); }
    // A filament cools and heats: no edge is one frame hard.
    const to = this.beat > 0 && this.beat <= this.dark ? this.low : 1; this.lamp += (to - this.lamp) * (1 - Math.exp(-(to < this.lamp ? 42 : 30) * dt));
    this.gone += (this.out - this.gone) * (1 - Math.exp(-(this.gentle ? 3 : this.out > this.gone ? 26 : 40) * dt));
    return (1 - 0.985 * this.gone) * this.lamp * (1 - 0.6 * this.sag * this.sag * (3 - 2 * this.sag));
  }

  /** Power cut: the fire collapses to embers in a third of a second and catches again within one. Torches are the players' own. */
  setBlackout(on: boolean) { this.powered = !on; }

  build(w: WorldShape) {
    // Every material in here is shared and outlives the world: free only geometry and instance buffers.
    for (const b of this.batches) b.dispose(); this.batches.length = 0;
    this.world.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); if ((o as THREE.InstancedMesh).isInstancedMesh || (o as THREE.BatchedMesh).isBatchedMesh) (o as THREE.InstancedMesh).dispose(); } });
    this.grass.length = 0; this.world.clear(); this.props.clear(); this.propList.length = 0; this.propMesh = [this.propPool(crate(), 8), this.propPool(barrel(), 8)]; this.glow = null;
    this.heights = w.heights; woods.trees = w.trees;
    // A map without a fire keeps the light, at zero: the light count never changes.
    const f = w.landmarks.find(l => l.key === 'campfire'); this.burning = !!f; this.fire.visible = this.burning; if (f) this.hearth.fromArray(f.p); this.fire.position.copy(this.hearth); this.fireLight.position.copy(this.hearth).y += 1.15;
    this.lights = collectLights(w, this.hearth, this.burning);
    this.buildTerrain(w); this.buildTrees(w); this.buildRocks(w); this.buildCasters(); this.buildGrass(w); this.buildPracticals();
    const marks = landmarkBatch(w); if (marks) {
      // The props are one merged piece spanning the whole map: they cast torch shadows, but the fire's six cube faces would draw every prop on every face.
      const cull = marks.mesh.onBeforeShadow; marks.mesh.onBeforeShadow = (r, o, c, light, g, d, gr) => { if (this.isFire(light)) Batch.skip(marks.mesh); else cull.call(marks.mesh, r, o, c, light, g, d, gr); };
      this.batches.push(marks); this.world.add(marks.mesh);
    }
  }

  private buildTerrain(w: WorldShape) {
    const n = w.grid_res, size = w.map_size, pos: number[] = [], idx: number[] = [];
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) pos.push((ix / (n - 1) - 0.5) * size, w.heights[iz * n + ix], (iz / (n - 1) - 0.5) * size);
    for (let iz = 0; iz < n - 1; iz++) for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, c, b, b, c, d);           // diagonal b-c, as in Rapier
    }
    const g0 = new THREE.BufferGeometry(); g0.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g0.setIndex(idx);
    g0.computeVertexNormals();
    const p0 = g0.attributes.position, n0 = g0.attributes.normal, col = new Float32Array(n * n * 4), mix = new Float32Array(n * n * 3), lit = new Float32Array(n * n * 3), r = rng(5), P = placesOf(w), porch = isHill(w) ? P.lamps.filter(l => l.room < 0) : [], here = new THREE.Vector3(), sum = new THREE.Vector3();
    for (let i = 0; i < n * n; i++) {
      _c.setHSL(0.08 + r() * 0.14, 0.12, 0.8 + r() * 0.14).toArray(col, i * 4); col[i * 4 + 3] = 1;
      const x = p0.getX(i), y = p0.getY(i), z = p0.getZ(i), hole = dug(w, x, z, y), silt = drowned(w, x, z, y), stony = hole > 0 && /cave|waterfall|mine/.test(zoneOf(w, x, z, 2.2)?.kind ?? ''), road = THREE.MathUtils.smoothstep(roadDist(w, x, z), 1.5, 3.0);
      mix[i * 3] = hole > 0 || silt ? -1 : this.wild(w, x, z) * (0.5 + r() * 0.25) - 0.75 * (1 - road);
      mix[i * 3 + 1] = THREE.MathUtils.smoothstep(0.93 - n0.getY(i), 0, 0.22) * (silt ? 0.35 : 1) * (stony ? 1 : 1 - 0.8 * hole); if (hole > 0) for (let e = 0; e < 3; e++) col[i * 4 + e] *= 1 - 0.5 * Math.min(1, hole * 3); mix[i * 3 + 2] = hole > 0 ? 0.75 : silt ? 0.4 : 0.55 * (1 - road);
      if (!P.ways.length) continue; here.set(x, y + 0.05, z); let under = -1; for (const o of P.ways) if (outside(o.room, x, z) < 0.9 && y < o.roof - 0.3) under = w.indoors.indexOf(o.room);
      if (under >= 0) col[i * 4 + 3] = 0; else if (hole > 0) col[i * 4 + 3] = 1 - 0.75 * hole; if (hole > 0 || under >= 0) lampLight(P.lamps, here, UP, under, sum).toArray(lit, i * 3); else if (porch.some(l => l.p.distanceToSquared(here) < 64)) lampLight(porch, here, UP, -1, sum).toArray(lit, i * 3);
    }
    // Practicals paint their pools on the ground: the terrain shader already multiplies the albedo by aLamp * kitTones * kitLamps.
    for (const l of this.lights) {
      if (!(l.groundR > 0) || !(l.groundPower > 0)) continue; const R = l.groundR, li = l.line, at = (v: number) => (v / size + 0.5) * (n - 1), ix0 = Math.max(0, Math.floor(at(l.p[0] - R))), ix1 = Math.min(n - 1, Math.ceil(at(l.p[0] + R))), iz0 = Math.max(0, Math.floor(at(l.p[2] - R))), iz1 = Math.min(n - 1, Math.ceil(at(l.p[2] + R)));
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) { const i = iz * n + ix, d = Math.hypot(p0.getX(i) - l.p[0], p0.getZ(i) - l.p[2]); if (d >= R) continue; const k = 1 - d / R; lit[i * 3 + li] += k * k * (3 - 2 * k) * l.groundPower; }
    }
    g0.setAttribute('color', new THREE.BufferAttribute(col, 4)); g0.setAttribute('aMix', new THREE.BufferAttribute(mix, 3)); g0.setAttribute('aLamp', new THREE.BufferAttribute(lit, 3));
    // Soil is smooth, cliffs keep hard facets.
    const g = g0.toNonIndexed(), p = g.attributes.position, nrm = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c).normalize();
      if (b.y < 0.72) for (let k = 0; k < 3; k++) nrm.setXYZ(i + k, b.x, b.y, b.z);
    }
    // Cut into squares, so that only what the camera sees is drawn.
    const floors = this.floors(w), cells = Math.max(1, Math.round(size / 24)), lists: number[][] = Array.from({ length: cells * cells }, () => []), index = (v: number) => Math.min(cells - 1, Math.max(0, Math.floor((v / size + 0.5) * cells)));
    // Behind the bars of the lift there is rock that moves (Lift.ts), not the slope of the dig.
    // In the walls of the crypts there are niches where the slope of that dig would be.
    const hill = isHill(w), pits = hillOf(w).pits, lift = isDam(w) || hill, gone = (i: number) => { if (hill) { const c = Math.floor(i / 6), cx = c % (n - 1), cz = Math.floor(c / (n - 1)); if (pits.some(({ cells: [a, b, d, e] }) => cx >= a && cx <= b && cz >= d && cz <= e)) return true; const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3 * Math.sign(x), d = Math.abs(Math.abs(x) - CRYPT.x); return d > CRYPT.half + 0.12 && d < 3.1 && z > CRYPT.gate && z < CRYPT.back; }
      const x = Math.abs((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3 - CAGE.x), z = Math.abs((p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3 - CAGE.z); return x > CAGE.half && x < CAGE.half + 1.4 && z < CAGE.bars; };
    for (let i = 0; i < p.count; i += 3) if (!lift || !gone(i)) lists[index((p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3) * cells + index((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3)].push(i, i + 1, i + 2);
    const pieces = lists.filter(l => l.length).map(l => { const o = new THREE.BufferGeometry(); for (const [name, a] of Object.entries(g.attributes)) { const k = a.itemSize, out = new Float32Array(l.length * k); l.forEach((v, j) => { for (let e = 0; e < k; e++) out[j * k + e] = a.array[v * k + e]; }); o.setAttribute(name, new THREE.BufferAttribute(out, k)); } return { g: o }; });
    const holes = pits.map(o => ({ late: o.late, open: this.patch(w, g0, o, true), shut: o.late ? this.patch(w, g0, o, false) : null })), extra = holes.flatMap(o => o.shut ? [o.open, o.shut] : [o.open]), first = pieces.length + floors.length;
    const ground = this.batch(terrainMaterial(), [...pieces, ...floors.map(g => ({ g })), ...extra.map(g => ({ g })), ...this.lids(w).map(g => ({ g }))], 'ground'); this.turf = null; this.opened = false;
    if (holes.length) { const id = (o: THREE.BufferGeometry | null) => ground.ids[first + extra.indexOf(o!)], late = holes.filter(o => o.late); this.turf = { b: ground, open: late.map(o => id(o.open)), shut: late.map(o => id(o.shut)) }; for (const i of this.turf.open) ground.mesh.setVisibleAt(i, false); } g.dispose(); g0.dispose();
  }
  /** The squares of the terrain a grave lies in, cut anew along its edges, with the hole or without. Heights and paint are those of the ground around. */
  private patch(w: WorldShape, g0: THREE.BufferGeometry, o: Pit, open: boolean): THREE.BufferGeometry {
    const n = w.grid_res, at = (i: number) => (i / (n - 1) - 0.5) * w.map_size, line = (a: number, b: number, e0: number, e1: number) => [...new Set([...Array.from({ length: b - a + 2 }, (_, i) => at(a + i)), ...(open ? [e0, e1] : [])])].sort((x, y) => x - y), [a, b, c, d] = o.cells, xs = line(a, b, o.x0, o.x1), zs = line(c, d, o.z0, o.z1), out = new THREE.BufferGeometry();
    const at4: [number, number][] = []; for (let k = 0; k + 1 < zs.length; k++) for (let i = 0; i + 1 < xs.length; i++) { const mx = (xs[i] + xs[i + 1]) / 2, mz = (zs[k] + zs[k + 1]) / 2; if (open && mx > o.x0 && mx < o.x1 && mz > o.z0 && mz < o.z1) continue; at4.push([xs[i], zs[k]], [xs[i], zs[k + 1]], [xs[i + 1], zs[k]], [xs[i + 1], zs[k]], [xs[i], zs[k + 1]], [xs[i + 1], zs[k + 1]]); }
    for (const [name, s] of Object.entries(g0.attributes)) { const k = s.itemSize, v = new Float32Array(at4.length * k); at4.forEach(([x, z], j) => { if (name === 'position') { v.set([x, heightAt(w, x, z), z], j * 3); return; } const gx = (x / w.map_size + 0.5) * (n - 1), gz = (z / w.map_size + 0.5) * (n - 1), i = Math.min(n - 2, Math.floor(gx + 1e-6)), h = Math.min(n - 2, Math.floor(gz + 1e-6)), u = gx - i, t = gz - h; for (let e = 0; e < k; e++) v[j * k + e] = (s.getComponent(h * n + i, e) * (1 - u) + s.getComponent(h * n + i + 1, e) * u) * (1 - t) + (s.getComponent(h * n + n + i, e) * (1 - u) + s.getComponent(h * n + n + i + 1, e) * u) * t; }); out.setAttribute(name, new THREE.BufferAttribute(v, k)); }
    return out;
  }
  private batch(material: THREE.Material, pieces: { g: THREE.BufferGeometry }[], name: string, far?: number) { const b = new Batch(material, [], pieces, { name, far }); this.batches.push(b); this.world.add(b.mesh); return b; }
  /** 0 = trodden bare, 1 = wild: soil around the fire, inside houses and on a step around them. */
  private wild(w: WorldShape, x: number, z: number) {
    let k = this.burning ? THREE.MathUtils.clamp((Math.hypot(x - this.hearth.x, z - this.hearth.z) - CAMP_RADIUS + 5) / 9, 0, 1) : 1;
    for (const r of w.indoors) k = Math.min(k, THREE.MathUtils.clamp((outside(r, x, z) - 0.6) / 2.4, 0, 1)); return k;
  }
  /** Lids over the ditches beside a dig: planks with earth on them, trodden like the ground around. */
  private lids(w: WorldShape) {
    const r = rng(9); return w.solids.filter(s => flush(s) && !onDam(w, s.p[0], s.p[2])).map(s => {
      const [hx, hy, hz] = s.half, nx = Math.max(2, Math.round(hx / 0.4)), nz = Math.max(1, Math.round(hz / 0.5)), g = new THREE.PlaneGeometry(hx * 2, hz * 2, nx, nz).rotateX(-Math.PI / 2).applyQuaternion(_q.fromArray(s.q).normalize()).translate(s.p[0], 0, s.p[2]), p = g.attributes.position, n = p.count, top = s.p[1] + hy, col = new Float32Array(n * 4), mix = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const x = p.getX(i), z = p.getZ(i); p.setY(i, Math.max(top, Math.min(top + 0.3, heightAt(w, x, z))) + 0.010 + 0.012 * r()); _c.setHSL(0.08 + r() * 0.14, 0.12, 0.8 + r() * 0.14).toArray(col, i * 4); col[i * 4 + 3] = 1; const road = THREE.MathUtils.smoothstep(roadDist(w, x, z), 1.5, 3.0); mix[i * 3] = this.wild(w, x, z) * (0.5 + r() * 0.25) - 0.75 * (1 - road); mix[i * 3 + 2] = 0.55 * (1 - road);
      }
      g.deleteAttribute('uv'); g.computeVertexNormals(); g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setAttribute('aMix', new THREE.BufferAttribute(mix, 3)); g.setAttribute('aLamp', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const o = g.toNonIndexed(); g.dispose(); return o;
    });
  }
  /** Dry earth floors, a finger above the ground they cover: no puddles and no moonlight under a roof. */
  private floors(w: WorldShape) {
    if (w.map_id === 'st_jude') return []; // world/jude/Shell.ts lays its own, exact round the booth
    return w.indoors.filter(r => r.p[1] - r.half[1] > -1.5).map(r => { // the ground of a passage is its floor
      const [hx, , hz] = r.half, g = new THREE.PlaneGeometry(hx * 2 + 0.24, hz * 2 + 0.24, 6, 6).rotateX(-Math.PI / 2).rotateY(r.yaw).translate(r.p[0], 0, r.p[2]).toNonIndexed(), p = g.attributes.position, n = p.count, col = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        p.setY(i, heightAt(w, p.getX(i), p.getZ(i)) + 0.012);
        const wall = -outside(r, p.getX(i), p.getZ(i)); col.fill(0.52 + 0.3 * THREE.MathUtils.clamp(wall / 0.8, 0, 1), i * 4, i * 4 + 3); // alpha stays 0: covered
      }
      g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setAttribute('aMix', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const lit = new Float32Array(n * 3), at = new THREE.Vector3(), sum = new THREE.Vector3(), P = placesOf(w); if (P.lamps.length) for (let i = 0; i < n; i++) lampLight(P.lamps, at.fromBufferAttribute(p, i), UP, w.indoors.indexOf(r), sum).toArray(lit, i * 3); g.setAttribute('aLamp', new THREE.BufferAttribute(lit, 3)); return g;
    });
  }

  private buildTrees(w: WorldShape) {
    const plan = this.plan = planWoods(w, (x, z) => this.wild(w, x, z)), make = (shapes: THREE.BufferGeometry[], n: number, mat: THREE.Material) => {
      // All shapes in one call, culled tree by tree.
      const m = new THREE.BatchedMesh(Math.max(1, n), shapes.reduce((k, g) => k + g.attributes.position.count, 0), 0, mat); m.sortObjects = false; m.frustumCulled = false;
      const ids = shapes.map(g => { const id = m.addGeometry(g); g.dispose(); return id; });
      return { m, ids, add: (shape: number, at: THREE.Matrix4, tint: THREE.Color) => { const id = m.addInstance(ids[shape]); m.setMatrixAt(id, at); m.setColorAt(id, tint); return id; } };
    };
    const stems = make(trunks(), plan.trees.length + plan.fallen.length, triMaterial('bark', { sway: TRUNK, vertexColors: true, paper: true })), tops = make(crowns(), plan.trees.length + plan.sprouts.length + plan.ring.length, needles);
    this.treeStems = stems.m; this.treeTops = tops.m; this.trees = []; this.sproutIds = [];
    for (const l of plan.trees) {
      trunkMatrix(l, _m); const stem = stems.add(l.trunk, _m, l.bark);
      crownMatrix(l, _m); const crown = tops.add(l.crown >= 0 ? l.crown : l.farCrown, _m, l.leaf);
      this.trees.push({ x: l.t.p[0], y: l.t.p[1], z: l.t.p[2], cls: l.family, stem, crown, ns: stems.ids[l.trunk], ms: stems.ids[l.midStem], nc: l.crown >= 0 ? tops.ids[l.crown] : -1, mc: tops.ids[l.midCrown], fc: tops.ids[l.farCrown], lod: -1, thin: l.family !== 'giant' && ((Math.imul(Math.round(l.t.p[0] * 37) | 0, 374761393) ^ Math.imul(Math.round(l.t.p[2] * 41) | 0, 668265263)) & 3) === 0 });
    }
    // Twin crowns of forked trunks ride along as undergrowth entries: same batch, no LOD of their own.
    for (const o of plan.sprouts) { const id = tops.add(o.crown, _m.compose(_p.set(o.x, o.y, o.z), _q.setFromAxisAngle(UP, o.yaw), _s.set(o.wide, o.tall, o.wide)), o.leaf); this.sproutIds.push(id); }
    // The horizon ring: far silhouette cards beyond the playable edge in the same fogged foliage batch, never a collider.
    for (const o of plan.ring) tops.add(o.crown, _m.compose(_p.set(o.x, o.y, o.z), _q.setFromAxisAngle(UP, o.yaw), _s.set(o.wide, o.tall, o.wide)), o.tone);
    // A fallen giant caught in its neighbours: its near trunk, laid down.
    const e = new THREE.Euler();
    for (const f of plan.fallen) stems.add(f.trunk, _m.compose(_p.set(f.x, f.y, f.z), _q.setFromEuler(e.set(f.pitch, f.yaw, f.roll, 'YXZ')), _s.set(f.r, f.h, f.r)), f.tone);
    // The woods start where the fire's shadow map ends, so only torches cast them.
    for (const [m, depth] of [[stems.m, trunkDepth], [tops.m, crownDepth]] as const) {
      const cull = m.onBeforeShadow; m.onBeforeShadow = (...a) => { if (this.isFire(a[3])) (m as unknown as { _multiDrawCount: number })._multiDrawCount = 0; else cull.apply(m, a); };
      m.customDepthMaterial = depth; m.castShadow = m.receiveShadow = true; this.world.add(m);
    }
    // Behind this much haze a trunk is gone; its crown may still stand out against the sky for a while. LOD switches per tree in updateTrees.
    for (const [m, thick] of [[stems.m, 1.6], [tops.m, 2.1]] as const) { const cull = m.onBeforeRender; m.onBeforeRender = (r, s, c, g, mat, group) => cull.call(m, r, s, s ? shortened(c, thick / (this.scene.fog as THREE.FogExp2).density) as THREE.PerspectiveCamera : c, g, mat, group); }
    stems.m.name = 'trunks'; tops.m.name = 'crowns'; this.lodAt.x = 1e9;
  }
  /** Per-tree level of detail: near mesh, mid cards, or one crossed silhouette card; low presets keep every trunk and thin crowns and undergrowth. */
  private updateTrees(cam: THREE.Vector3) {
    const stems = this.treeStems, tops = this.treeTops; if (!stems || !tops) return;
    const thin = Batch.lowDetail();
    if (thin !== this.thinCrowns) { this.thinCrowns = thin; for (const t of this.trees) t.lod = -1; this.sproutIds.forEach((id, i) => tops.setVisibleAt(id, !thin || i % 2 === 0)); }
    // Re-evaluate when the eye has moved a little; trees do not move.
    if (Math.abs(cam.x - this.lodAt.x) < 0.6 && Math.abs(cam.y - this.lodAt.y) < 0.6 && Math.abs(cam.z - this.lodAt.z) < 0.6) return;
    this.lodAt.x = cam.x; this.lodAt.y = cam.y; this.lodAt.z = cam.z;
    for (const t of this.trees) {
      const dx = t.x - cam.x, dz = t.z - cam.z, d = Math.hypot(dx, dz), [n, m, f] = t.cls === 'giant' ? [20, 34, 44] : t.cls === 'grown' ? [17, 32, 44] : [12, 27, 42], lod = d < n ? 0 : d < m ? 1 : d < f ? 2 : 3;
      if (lod === t.lod) continue; t.lod = lod;
      if (lod === 0) { stems.setVisibleAt(t.stem, true); stems.setGeometryIdAt(t.stem, t.ns); if (t.nc >= 0) { tops.setVisibleAt(t.crown, true); tops.setGeometryIdAt(t.crown, t.nc); } else tops.setVisibleAt(t.crown, false); }
      else if (lod === 1) { stems.setVisibleAt(t.stem, true); stems.setGeometryIdAt(t.stem, t.ms); const show = !(this.thinCrowns && t.thin); tops.setGeometryIdAt(t.crown, t.mc); tops.setVisibleAt(t.crown, show); }
      else if (lod === 2) { stems.setVisibleAt(t.stem, false); tops.setGeometryIdAt(t.crown, t.fc); tops.setVisibleAt(t.crown, true); }
      else { stems.setVisibleAt(t.stem, false); tops.setVisibleAt(t.crown, false); }
    }
  }

  private isFire(c: THREE.Camera) { return c === this.fireLight.shadow.camera; }
  private fireEvery = 3;
  /** The fire's shadows are drawn every nth frame; 0 = it throws none (QualitySpec.fireShadowInterval). */
  setFireShadowInterval(n: number) { this.fireEvery = n; this.fireLight.castShadow = n > 0; }

  private buildRocks(w: WorldShape) {
    // Stones and logs never move, so each kind is baked into one mesh. Logs keep their own space for the bark grain.
    const stones: THREE.BufferGeometry[] = [], logs = w.rocks.filter(o => o.kind === 'log'), tents = w.rocks.filter(o => o.kind === 'tent'); this.casters = [];
    this.buildLogs(logs); this.buildTents(tents);
    w.rocks.forEach((o, i) => {
      if (o.kind === 'log' || o.kind === 'tent') return;
      stones.push(this.caster(stone(o, i, w.seed ?? 77).applyMatrix4(_m.compose(_p.fromArray(o.p), _q.setFromAxisAngle(UP, o.yaw), _s.set(1, 1, 1)))));
    });
    // Houses are drawn by Landmarks.ts, but cast from here: walls, stones and logs together are one call per pass.
    for (const s of w.solids) if (s.shape === 'box' && !bigOf(s) && !flush(s) && !isStone(s) && thingOf(s) !== 'locker' && !(isDam(w) && furniture(thingOf(s)))) { const g = new THREE.BoxGeometry(s.half[0] * 2, s.half[1] * 2, s.half[2] * 2).applyMatrix4(_m.compose(_p.fromArray(s.p), _q.fromArray(s.q).normalize(), _s.set(1, 1, 1))); this.caster(g); g.dispose(); }
    // Pebbles are too low to cast anything worth a triangle, and nobody sees one from far away.
    const near = new Map<string, typeof this.plan.pebbles>(); for (const o of this.plan.pebbles) { const k = `${Math.floor(o.x / 14)},${Math.floor(o.z / 14)}`; const l = near.get(k); if (l) l.push(o); else near.set(k, [o]); }
    const small = [...near.values()].map(l => ({ g: pebbleMesh(l)! })); if (stones.length) this.batch(triMaterial('rock', { vertexColors: true }), stones.map(g => ({ g })), 'stones'); if (small.length) this.batch(triMaterial('rock', { vertexColors: true }), small, 'pebbles', 32);
  }

  /** Remembers a placed solid for buildCasters. */
  private caster(g: THREE.BufferGeometry) {
    const c = new THREE.BufferGeometry(); c.setAttribute('position', (g.index ? g.toNonIndexed() : g).attributes.position.clone()); c.computeBoundingSphere();
    this.casters.push({ g: c, d: this.burning ? c.boundingSphere!.center.distanceTo(this.hearth) - c.boundingSphere!.radius : Infinity }); return g;
  }
  /** Stones, logs, tents and houses as one shadow caster that no camera draws. The fire only takes the ones in its reach. */
  private buildCasters() {
    if (!this.casters.length) return; this.casters.sort((a, b) => a.d - b.d);
    const reach = this.fireLight.shadow.camera.far, fire = this.casters.some(c => c.d < reach), pieces = this.casters.map(c => ({ g: c.g })); for (const p of pieces) p.g.setAttribute('normal', p.g.attributes.position); this.casters = [];
    const m = new Batch(pbr('bark'), [], pieces, { name: 'casters', cast: true, receive: false }); this.batches.push(m); this.world.add(m.mesh); m.mesh.onBeforeRender = () => Batch.skip(m.mesh);
    const cull = THREE.BatchedMesh.prototype.onBeforeRender as unknown as (...a: unknown[]) => void;
    // A map that is kept for a floodlight takes both faces of a wall: with the far one alone, light creeps in along the ceiling.
    m.mesh.onBeforeShadow = (r, _o, _c, light, g, depth) => { if (light.userData.still) depth.side = THREE.DoubleSide; if (this.isFire(light) && !fire) Batch.skip(m.mesh); else cull.call(m.mesh, r, null, light, g, depth); };
  }

  /** One unit log, stretched per instance: the triplanar bark keeps its size and its grain on any scale. */
  private buildLogs(list: RockInit[]) {
    if (!list.length) return; const g = new THREE.CylinderGeometry(1, 1.05, 1, 12), m = new THREE.InstancedMesh(g, pbr('bark'), list.length), e = new THREE.Euler();
    list.forEach((o, i) => {
      m.setMatrixAt(i, _m.compose(_p.fromArray(o.p), _q.setFromEuler(e.set(0, o.yaw, Math.PI / 2)), _s.set(o.half[1], o.half[0] * 2, o.half[1])));
      const c = g.clone().applyMatrix4(_m); this.caster(c); c.dispose();
    });
    m.receiveShadow = true; m.computeBoundingSphere(); this.world.add(m);
  }

  private addMerged(parent: THREE.Object3D, parts: THREE.BufferGeometry[], mat: THREE.Material) {
    const m = new THREE.Mesh(mergeGeometries(parts)!, mat); parts.forEach(g => g.dispose()); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  }

  private buildGrass(w: WorldShape) {
    // A clump: six thin tapered blades bent outwards, one quad per half, dark at the root and paler at the tip.
    const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], r = rng(311), BLADES = 8;
    for (let b = 0; b < BLADES; b++) {
      const a = b / BLADES * 6.283 + r() * 0.9, rad = 0.04 + r() * 0.2, bx = Math.cos(a) * rad, bz = Math.sin(a) * rad, lean = 0.20 + r() * 0.42, az = a + (r() - 0.5) * 1.3, h = 0.12 + r() * 0.34, w = 0.0068 + r() * 0.0052;
      const dx = Math.cos(az), dz = Math.sin(az), sx = -dz, sz = dx, base = pos.length / 3;
      for (let k = 0; k < 3; k++) {
        const t = [0, 0.56, 1][k], out = lean * (k === 0 ? 0 : k === 1 ? 0.34 : 1), ww = k === 0 ? w : k === 1 ? w * 0.6 : 0.0012, g = [0.38, 0.68, 0.98][k], py = h * t * (k === 2 ? 0.96 : 1), px = bx + dx * out, pz = bz + dz * out;
        pos.push(px - sx * ww, py, pz - sz * ww, px + sx * ww, py, pz + sz * ww); nor.push(0, 1, 0, 0, 1, 0); col.push(g * 0.94, g, g * 0.82, g * 0.94, g, g * 0.82);
      }
      for (let k = 0; k < 2; k++) { const o = base + k * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    const clump = new THREE.BufferGeometry(); clump.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); clump.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); clump.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); clump.setIndex(idx);
    // By the moss mask of the terrain shader: on mossy wild ground, thickest on the verges of paths, never on the path or under a roof.
    const reach = w.map_size / 2 - 5.5, CHUNK = 9, step = 2.1, n = Math.floor(reach / step), cells = new Map<string, { m: THREE.Matrix4; c: THREE.Color }[]>(), r2 = rng(21);
    for (let iz = -n; iz < n; iz++) for (let ix = -n; ix < n; ix++) for (let k = 0; k < 16; k++) {
      const x = (ix + r2()) * step, z = (iz + r2()) * step, s = r2(), h = r2(), hu = r2(), tone = r2(), keep = r2();
      if (Math.max(Math.abs(x), Math.abs(z)) > reach) continue;
      if (this.burning && Math.hypot(x - this.hearth.x, z - this.hearth.z) < 7.5) continue;
      // road: 0 on the path, 1 well off it.
      const road = THREE.MathUtils.smoothstep(roadDist(w, x, z), 1.5, 3.0); if (road < 0.02) continue;
      const wildness = this.wild(w, x, z), moss = THREE.MathUtils.smoothstep(wildness * (0.5 + 0.25 * h) - 0.75 * (1 - road), 0.40, 0.56);
      if (moss <= 0.02) continue;
      const edge = road < 0.92 ? 1 : 0; if (keep > moss * (0.50 + 0.45 * edge)) continue;
      if ((w.indoors.length > 0 && w.indoors.some(o => outside(o, x, z) < 0.5)) || barren(w, x, z) || pitAt(w, x, z, 0.1)) continue;
      if (w.solids.some(o => o.shape === 'box' && o.half[1] > 0.15 && Math.abs(x - o.p[0]) < o.half[0] + 0.1 && Math.abs(z - o.p[2]) < o.half[2] + 0.1)) continue;
      const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`; let l = cells.get(key); if (!l) cells.set(key, l = []);
      const sc = 0.66 + s * 0.62;
      l.push({ m: new THREE.Matrix4().compose(_p.set(x, heightAt(w, x, z) - 0.02, z), _q.setFromAxisAngle(UP, tone * 6.28), _s.set(sc * (0.85 + 0.3 * s), sc, sc * (0.85 + 0.3 * s))), c: new THREE.Color().setHSL(0.205 + hu * 0.085, 0.26 + 0.14 * hu, 0.062 + 0.058 * tone) });
    }
    // One instanced call per 9 m chunk; only chunks whose far corner is inside 26 m are drawn, so a blade is a pixel and nothing beyond the fog edge costs a frame.
    for (const [key, l] of cells) { const [i, k] = key.split(',').map(Number), m = new THREE.InstancedMesh(clump, grass, l.length); l.forEach((o, q) => { m.setMatrixAt(q, o.m); m.setColorAt(q, o.c); }); m.name = 'grass'; m.receiveShadow = true; m.computeBoundingSphere(); this.world.add(m); this.grass.push({ m, x: (i + 0.5) * CHUNK, z: (k + 0.5) * CHUNK, full: l.length, half: Math.ceil(l.length * 0.5) }); }
  }

  /** One instanced draw call for every practical glow, plus two slots the fire flickers. */
  private buildPracticals() {
    const n = this.lights.length, total = n + 2, g = this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glowMat, total);
    g.name = 'practicals'; g.frustumCulled = false; g.renderOrder = 3; g.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.glowBase = this.lights.map(l => new THREE.Color(l.color[0], l.color[1], l.color[2]));
    _q.identity();
    for (let i = 0; i < n; i++) { const l = this.lights[i]; _m.compose(_p.set(l.p[0], l.p[1], l.p[2]), _q, _s.setScalar(Math.max(l.core, l.halo))); g.setMatrixAt(i, _m); g.setColorAt(i, _c.setRGB(0, 0, 0)); }
    _m.makeScale(0.0001, 0.0001, 0.0001); g.setMatrixAt(n, _m); g.setMatrixAt(n + 1, _m); g.setColorAt(n, _c.setRGB(0, 0, 0)); g.setColorAt(n + 1, _c.setRGB(0, 0, 0));
    this.world.add(g);
  }
  private updateGlow(t: number, big: number, on: number) {
    const g = this.glow; if (!g) return; glowU.uDensity.value = (this.scene.fog as THREE.FogExp2).density;
    const lamps = kitLight.lamps.value, n = this.lights.length;
    for (let i = 0; i < n; i++) {
      const l = this.lights[i]; if (!(l.halo > 0)) { g.setColorAt(i, _c.setRGB(0, 0, 0)); continue; }
      let k = (l.line === 0 ? lamps.x : l.line === 1 ? lamps.y : lamps.z) * l.power; if (l.flicker) k *= 0.86 + 0.09 * Math.sin(t * 13 + l.flicker) + 0.05 * Math.sin(t * 29 + l.flicker * 2.1);
      g.setColorAt(i, _c.copy(this.glowBase[i]).multiplyScalar(k));
    }
    const flick = 0.86 + Math.sin(t * 11) * 0.06 + Math.sin(t * 17.3 + 1) * 0.05 + Math.sin(t * 29.7) * 0.04, b = big > 1 ? 0.45 + 0.55 * big : 0.1 + 0.9 * big;
    if (this.burning && on > 0.001) {
      _q.identity();
      _m.compose(_p.set(this.hearth.x, this.hearth.y + 0.55, this.hearth.z), _q, _s.setScalar((1.1 + 0.35 * big) * b)); g.setMatrixAt(n, _m); g.setColorAt(n, _c.setRGB(3.0, 1.35, 0.48).multiplyScalar(flick * (0.35 + 0.65 * on)));
      _m.compose(_p.set(this.hearth.x, this.hearth.y + 0.9, this.hearth.z), _q, _s.setScalar((4.2 + 1.2 * big) * b)); g.setMatrixAt(n + 1, _m); g.setColorAt(n + 1, _c.setRGB(2.4, 0.95, 0.34).multiplyScalar(0.30 * flick * (0.4 + 0.6 * on)));
    } else { _m.makeScale(0.0001, 0.0001, 0.0001); g.setMatrixAt(n, _m); g.setMatrixAt(n + 1, _m); g.setColorAt(n, _c.setRGB(0, 0, 0)); g.setColorAt(n + 1, _c.setRGB(0, 0, 0)); }
    g.instanceColor!.needsUpdate = true; g.instanceMatrix.needsUpdate = true;
  }

  private buildTents(list: RockInit[]) {
    if (!list.length) return; const g = new THREE.BufferGeometry(), l = 1;
    // Both ends are closed flaps, because the collider is solid.
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, l, -1, 0, -l, 0, 1, -l, -1, 0, l, 0, 1, -l, 0, 1, l, 1, 0, -l, 1, 0, l, 0, 1, l, 1, 0, -l, 0, 1, l, 0, 1, -l, 1, 0, -l, 0, 1, -l, -1, 0, -l, -1, 0, l, 0, 1, l, 1, 0, l], 3));
    g.computeVertexNormals();
    const m = new THREE.InstancedMesh(g, triMaterial('canvas', { doubleSided: true }), list.length);
    list.forEach((o, i) => {
      m.setMatrixAt(i, _m.compose(_p.fromArray(o.p), _q.setFromAxisAngle(UP, o.yaw), _s.fromArray(o.half))); m.setColorAt(i, _c.setHex(o.p[0] < 0 ? 0xb8604a : 0x7d9ca3));
      const c = g.clone().applyMatrix4(_m); this.caster(c); c.dispose();
    });
    m.receiveShadow = true; m.computeBoundingSphere(); this.world.add(m);
  }

  private buildSky() {
    const r = rng(3), pos: number[] = [], R = 156;
    for (let i = 0; i < 900; i++) { const a = r() * 6.283, y = 0.05 + r() * 0.95, h = Math.sqrt(1 - y * y); pos.push(Math.cos(a) * h * R, y * R, Math.sin(a) * h * R); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const stars = new THREE.Points(g, this.stars = new THREE.PointsMaterial({ color: 0xcdd8ff, size: 1.5, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.30, depthWrite: false }));
    stars.renderOrder = -5;
    // The moon itself: a plane facing the eye, bright enough to bloom in the bodycam pass, with its maria painted in.
    this.moonMat = new THREE.MeshBasicMaterial({ map: moonFace(), color: new THREE.Color(2.0, 2.1, 2.4), transparent: true, depthWrite: false, fog: false });
    this.disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.moonMat); this.disc.scale.setScalar(12); this.disc.renderOrder = -4; this.disc.frustumCulled = false;
    // A wide soft halo around it: ice-blue, additive, in front of the stars and behind the cloud sheet (Sky.ts).
    const hm = new THREE.SpriteMaterial({ map: haloFace(), color: 0x9fb4ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.halo = new THREE.Sprite(hm); this.halo.scale.setScalar(92); this.halo.renderOrder = -3; this.halo.frustumCulled = false;
    // The dome under everything: horizon haze to a colder zenith, with the moon's glow laid over it.
    this.domeMat = new THREE.ShaderMaterial({ uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(150, 24, 12), this.domeMat); dome.renderOrder = -6; dome.frustumCulled = false;
    this.sky.add(dome, stars, this.disc, this.halo); this.group.add(this.sky);
  }
  private sky = new THREE.Group();

  private buildFire() {
    const logs: THREE.BufferGeometry[] = [], stones: THREE.BufferGeometry[] = [], one = new THREE.Vector3(1, 1, 1), e = new THREE.Euler();
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * 6.283; _q.setFromEuler(e.set(Math.sin(a) * 0.75, 0, Math.cos(a) * 0.75));
      logs.push(place(new THREE.CylinderGeometry(0.055, 0.075, 0.85, 8), _m.compose(_p.set(Math.cos(a) * 0.17, 0.27, Math.sin(a) * 0.17), _q, one), 0.55));
    }
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * 6.283; _q.setFromEuler(e.set(i, i * 2, i * 3));
      stones.push(place(new THREE.DodecahedronGeometry(0.13 + (i % 3) * 0.02), _m.compose(_p.set(Math.cos(a) * 0.6, 0.07, Math.sin(a) * 0.6), _q, one), 0.8));
    }
    // The fire's own light sits inside the ring, so neither part may cast into it.
    this.addMerged(this.fire, logs, triMaterial('bark', { vertexColors: true })).castShadow = false;
    this.addMerged(this.fire, stones, triMaterial('rock', { vertexColors: true })).castShadow = false;
    // Three nested cones in one mesh; `update` twists each about its own axis.
    const cones = [[0.30, 0.85, 0xff5a14], [0.21, 0.66, 0xff9a26], [0.11, 0.42, 0xffe08a]].map(([r, h, c]) => { const g = new THREE.ConeGeometry(r, h, 7, 4, true); g.translate(0, h / 2, 0); return tint(g, (_x, _y, _z, o) => o.setHex(c)); });
    const fg = mergeGeometries(cones)!; for (const g of cones) g.dispose(); this.flameBase = (fg.attributes.position.array as Float32Array).slice();
    this.flames = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.flames.position.y = 0.12; this.flames.frustumCulled = false; this.fire.add(this.flames);
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * 3), 3));
    this.embers = new THREE.Points(eg, new THREE.PointsMaterial({ color: 0xffa040, size: 0.035, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.embers.frustumCulled = false; this.fire.add(this.embers);
    this.fireLight.position.set(0, 1.15, 0); this.fireLight.castShadow = true;
    this.fireLight.shadow.mapSize.set(512, 512); this.fireLight.shadow.camera.near = 0.35; this.fireLight.shadow.camera.userData.hearth = true; this.fireLight.shadow.camera.far = 16; this.fireLight.shadow.bias = -0.01; this.fireLight.shadow.radius = 3;
    this.group.add(this.fireLight);
  }

  setProps(list: PropSnap[], snap: boolean) {
    for (const s of list) {
      let e = this.props.get(s.id), fresh = snap;
      if (!e) {
        const kind = s.kind === 'crate' ? 0 : 1, size = kind ? new THREE.Vector3(s.half[0], s.half[1], s.half[0]) : new THREE.Vector3().setScalar(s.half[0]);
        this.props.set(s.id, e = { kind, size, at: new THREE.Vector3(), rot: new THREE.Quaternion(), p: new THREE.Vector3(), q: new THREE.Quaternion() }); this.propList.push(e); fresh = true;
        const old = this.propMesh[kind], n = this.propList.reduce((k, x) => k + +(x.kind === kind), 0);
        if (n > old.instanceMatrix.count) { this.propMesh[kind] = this.propPool(old.geometry, n * 2); old.removeFromParent(); old.dispose(); }
        this.propMesh[kind].userData.live = n;
      }
      e.p.fromArray(s.p); e.q.fromArray(s.q); this.propsMoved = true;
      if (fresh) { e.at.copy(e.p); e.rot.copy(e.q); }
    }
  }
  /** One call for all crates, one for all barrels, and none on fire shadow faces that see neither. */
  private propPool(g: THREE.BufferGeometry, n: number) {
    const m = new THREE.InstancedMesh(g, triMaterial(g.userData.kind, { vertexColors: true }), n); m.count = 0; m.userData.live = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    const seen = (c: THREE.Camera) => {
      m.count = 0; if (c.userData.still) return; _f.setFromProjectionMatrix(_m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
      for (const e of this.propList) if (this.propMesh[e.kind] === m) { _ball.center.copy(e.at); _ball.radius = e.size.length(); if (_f.intersectsSphere(_ball)) { m.count = m.userData.live; return; } }
    };
    m.onBeforeRender = (_r, _s2, c) => seen(c); m.onBeforeShadow = (_r, _o, _c2, c) => seen(c); this.world.add(m); return m;
  }
  private moveProps(dt: number) {
    if (!this.propsMoved) return; this.propsMoved = false; const k = 1 - Math.exp(-18 * dt); let crates = 0, barrels = 0;
    for (const e of this.propList) {
      e.at.lerp(e.p, k); e.rot.slerp(e.q, k); if (e.at.distanceToSquared(e.p) > 1e-7 || e.rot.angleTo(e.q) > 1e-3) this.propsMoved = true;
      this.propMesh[e.kind].setMatrixAt(e.kind ? barrels++ : crates++, _m.compose(e.at, e.rot, e.size));
    }
    for (const m of this.propMesh) m.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, cam: THREE.Vector3) {
    this.t += dt; const t = this.t;
    // Six shadow faces are the priciest pass in the frame: refresh them every third one (fireEvery), near the fire only.
    this.fireLight.shadow.autoUpdate = false; this.fireLight.shadow.needsUpdate = this.fireEvery > 0 && this.frame++ % this.fireEvery === 0 && this.burning && cam.distanceToSquared(this.hearth) < 34 * 34;
    this.sky.position.copy(cam); this.updateTrees(cam); this.flashlights[0].intensity *= this.failing(dt); // App has just set it
    // The moon keeps its place in the sky and sets as dawn comes; the dome and stars ride with the eye.
    { const k = weather.day.value, fade = Math.max(0, 1 - k * 1.4), mp = _skyP.copy(MOON_DIR).multiplyScalar(184); mp.y -= 150 * k;
      this.disc.position.copy(mp); this.disc.quaternion.setFromUnitVectors(Z_AXIS, _skyN.copy(mp).negate().normalize());
      this.halo.position.copy(mp).multiplyScalar(0.982);
      this.moonMat.opacity = Math.min(0.72, fade * 2.2); this.disc.visible = this.halo.visible = fade > 0.004; (this.halo.material as THREE.SpriteMaterial).opacity = 0.55 * fade; }
    if (this.turf && unrest.open !== this.opened) { this.opened = unrest.open; for (const i of this.turf.open) this.turf.b.mesh.setVisibleAt(i, this.opened); for (const i of this.turf.shut) this.turf.b.mesh.setVisibleAt(i, !this.opened); }
    this.moveProps(dt); // Twice the clumps inside 14 m, the base density in the ring out to 26 m, none beyond.
    for (const o of this.grass) { const d2 = (o.x - cam.x) ** 2 + (o.z - cam.z) ** 2; o.m.visible = d2 < 19.4 * 19.4; if (o.m.visible) o.m.count = d2 < 7.6 * 7.6 ? o.full : o.half; }
    if (this.day !== this.dayWant) { const step = dt / DAWN.sec; this.day = this.day < this.dayWant ? Math.min(this.dayWant, this.day + step) : Math.max(this.dayWant, this.day - step); this.daylight(); } else if (!zoneAir.still) this.daylight(); this.breathe(dt);
    this.power = THREE.MathUtils.clamp(this.power + (this.powered ? dt / RELIGHT_SEC : -dt / DARK_SEC), 0, 1); const on = this.power * this.power * (3 - 2 * this.power);
    const f = 0.86 + Math.sin(t * 11) * 0.05 + Math.sin(t * 17.3 + 1) * 0.045 + Math.sin(t * 29.7) * 0.035;
    // A bigger fire is a stronger, higher and further light, never another one. All factors are 1 for the story's fire.
    const big = this.blaze += (blaze.want - this.blaze) * Math.min(1, dt * 1.5); if (Math.abs(blaze.want - big) < 1e-3) this.blaze = blaze.want;
    this.fireLight.intensity = !this.burning ? 0 : FIRE * (big < 1 ? big ** 0.6 : big) * f * (EMBER + (1 - EMBER) * on); this.fireLight.color.lerpColors(FIRE_LOW, FIRE_HOT, on * Math.min(1, 0.5 + 0.5 * big)); this.fireLight.distance = 34 * (0.6 + 0.4 * big); this.fireLight.position.y = this.hearth.y + 1.15 * (0.6 + 0.4 * big);
    this.flames.scale.set(0.55 + 0.45 * on, 0.1 + 0.9 * on, 0.55 + 0.45 * on); if (big !== 1) this.flames.scale.multiplyScalar(big > 1 ? 0.45 + 0.55 * big : 0.1 + 0.9 * big); (this.flames.material as THREE.Material).opacity = 0.3 + 0.52 * on; (this.embers.material as THREE.Material).opacity = 0.35 + 0.55 * on;
    this.updateGlow(t, big, on);
    if (!this.burning) return;
    this.fireLight.position.x = this.hearth.x + Math.sin(t * 9) * 0.03; this.fireLight.position.z = this.hearth.z + Math.cos(t * 7.3) * 0.03;
    const fp = this.flames.geometry.attributes.position as THREE.BufferAttribute, b = this.flameBase, per = fp.count / 3;
    for (let v = 0; v < fp.count; v++) {
      const i = Math.floor(v / per), y = b[v * 3 + 1], w = y * y * 0.55, x = b[v * 3] + Math.sin(t * 9 + y * 7 + i * 2) * w * 0.35, z = b[v * 3 + 2] + Math.cos(t * 8 + y * 6 + i) * w * 0.35, a = t * (0.6 + i * 0.4), c = Math.cos(a), n = Math.sin(a);
      fp.setXYZ(v, x * c + z * n, y * (0.9 + 0.16 * Math.sin(t * 13 + i * 1.7)), z * c - x * n);
    }
    fp.needsUpdate = true;
    const e = this.embers.geometry.attributes.position as THREE.BufferAttribute;
    const rise = big > 1 ? 0.4 + 0.6 * big : big; // sparks fly as high as the fire is big
    for (let i = 0; i < e.count; i++) {
      const l = (t * (0.28 + (i % 5) * 0.05) + i * 0.37) % 1, a = i * 2.4 + l * 2;
      e.setXYZ(i, Math.cos(a) * (0.1 + l * 0.45), 0.3 + l * 2.6 * rise, Math.sin(a) * (0.1 + l * 0.45));
    }
    e.needsUpdate = true;
  }
}

// Unit props, scaled per instance. Trim and hoops are told apart by vertex colour.
function solid(parts: THREE.BufferGeometry[], kind: PbrKind) { const g = mergeGeometries(parts)!; parts.forEach(p => p.dispose()); g.userData.kind = kind; return g; }
function crate() {
  const parts: THREE.BufferGeometry[] = [], add = (x: number, y: number, z: number, px: number, py: number, pz: number, shade: number) => parts.push(place(new THREE.BoxGeometry(x, y, z), _m.makeTranslation(px, py, pz), shade));
  add(1.88, 1.88, 1.88, 0, 0, 0, 1);
  const e = 0.91, w = 0.18;
  for (const a of [-1, 1]) for (const b of [-1, 1]) { add(2, w, w, 0, a * e, b * e, 0.42); add(w, 2, w, a * e, 0, b * e, 0.42); add(w, w, 2, a * e, b * e, 0, 0.42); }
  return solid(parts, 'timber');
}
function barrel() {
  const paint = (g: THREE.BufferGeometry, y: number, hex: number) => place(tint(g, (_x, _y, _z, c) => c.setHex(hex)), _m.makeTranslation(0, y, 0));
  const parts = [paint(new THREE.CylinderGeometry(0.96, 0.96, 2, 18), 0, 0x9a5a3c)];
  for (const y of [-0.92, -0.33, 0.33, 0.92]) parts.push(paint(new THREE.CylinderGeometry(1, 1, 0.09, 18), y, 0x6d747c));
  return solid(parts, 'metal');
}
