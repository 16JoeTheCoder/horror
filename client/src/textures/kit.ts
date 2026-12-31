// The one material behind every wall, roof and thing of a big map (world/Kit.ts). All its surfaces lie in one pair of array
// textures, so timber, stone, tin and bone share a draw call. Unlike triplanar.ts it reads each texture once, at the uv the
// builder gave: boards follow a wall in whatever direction it runs, and a pixel costs two fetches instead of nine.
import * as THREE from 'three';
import { generatedLayer, kitArrays, layers, type PbrKind } from './generate';
import { SCANNED, bindRenderer, enqueueUpload, finishMipmaps, initTexture, onScansChanged, requestKit, scansEnabled, setScans, upscaleGenerated } from './scans';
export { setScans };
import { KIND, roofedLights, roofedMaps } from './triplanar';
import { TIDE_GLSL, weather } from './weather';

export const LAYERS = ['timber', 'corrugate', 'rock', 'concrete', 'metal', 'bark', 'ground', 'canvas', 'masonry', 'brick', 'slate', 'ossuary', 'caution', 'tile', 'plaster'] as const satisfies readonly PbrKind[];
export type Layer = (typeof LAYERS)[number];

/** Light of a lamp in Oakhaven: a filament. */
export const FILAMENT = new THREE.Vector3(4.3, 2.55, 1.15);
/** Written by world/Oakhaven.ts, and by world/Blackwater.ts on the other map. */
export const kitLight = {
  /** Brightness of the lamps: x the ones that burn by themselves, y the ones on the pumps' line, z candles. At the dam: its own power, the mine's lamps, what passes the lift. */
  lamps: { value: new THREE.Vector3(1, 0, 1) },
  /** Colour of the light on each of the three lines. */
  tones: { value: [FILAMENT.clone(), FILAMENT.clone(), FILAMENT.clone()] },
  /** Red lamps that turn: place and strength. They light what is under a roof. */
  beacons: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  /** Angle of their mirrors, and 1 = they do not turn, they glow. */
  spin: { value: new THREE.Vector2() },
};
/** The wall that runs past the cage of the lift (world/Lift.ts): how far it has sunk, and between which heights it shows. */
export const shaft = { value: new THREE.Vector3(0, -7, 0.45) };
const VERT_PARS = /* glsl */`
attribute vec2 aUv; attribute vec3 aInfo, aLamp;
varying vec2 vKitUv; varying vec3 vInfo, vLamp; flat varying float vLayer; varying vec3 vKitP; varying float vOpen;
#ifdef KIT_SHAFT
  uniform vec3 kitShaft;
#endif
#ifdef KIT_JUDE
  uniform float judeTime; attribute vec4 aFlood; varying vec4 vFlood;
  #ifdef USE_INSTANCING
    attribute vec3 aLampI; attribute vec4 aFloodI;
  #endif
#endif
`;
const VERT = /* glsl */`
{
  #if defined( KIT_SWAY ) && defined( USE_INSTANCING )
    // Hangs from its origin: the further down, the further it swings. Phase from where it hangs, so no two swing together.
    { vec3 ip = instanceMatrix[3].xyz; float ph = ip.x * 1.7 + ip.z * 1.3, h = max( 0.0, - position.y ); transformed.x += sin( judeTime * 1.1 + ph ) * h * 0.035; transformed.z += sin( judeTime * 0.83 + ph * 1.9 ) * h * 0.03; }
  #endif
  vKitUv = aUv; vLayer = aInfo.x; vInfo = aInfo; vLamp = aLamp; vOpen = color.a;
  #ifdef KIT_JUDE
    vFlood = aFlood;
  #endif
  vec4 kp = vec4( position, 1.0 );
  #ifdef USE_BATCHING
    kp = batchingMatrix * kp;
    int ki = int( getIndirectIndex( gl_DrawID ) ), kw = textureSize( batchingColorTexture, 0 ).x; vOpen *= texelFetch( batchingColorTexture, ivec2( ki % kw, ki / kw ), 0 ).a;
  #endif
  #ifdef USE_INSTANCING
    kp = instanceMatrix * kp;
    #ifdef KIT_JUDE
      vLamp = aLampI; vFlood = aFloodI;
    #endif
  #endif
  vKitP = ( modelMatrix * kp ).xyz;
  #ifdef KIT_SHAFT
    transformed.y -= kitShaft.x; vKitP.y -= kitShaft.x;
  #endif
}
`;
const FRAG_PARS = /* glsl */`
varying vec2 vKitUv; varying vec3 vInfo, vLamp; flat varying float vLayer; varying vec3 vKitP; varying float vOpen;
uniform mediump sampler2DArray kitAlbedo, kitDetail; uniform vec2 kitTile[${LAYERS.length}]; uniform float kitWet, kitFlash; uniform vec3 kitLamps, kitTones[3]; uniform vec4 kitBeacons[4]; uniform vec2 kitSpin;
#ifdef KIT_SHAFT
  uniform vec3 kitShaft;
#endif
#ifdef KIT_JUDE
  uniform float judeCircuit[ 64 ]; varying vec4 vFlood;
#endif
${TIDE_GLSL}
`;
const SAMPLE = /* glsl */`
#ifdef KIT_SHAFT
  if ( vKitP.y < kitShaft.y || vKitP.y > kitShaft.z ) discard;
#endif
int kl = int( vLayer + 0.5 ); vec3 kuv = vec3( vKitUv * kitTile[ kl ].x, float( kl ) );
vec3 kitC = texture( kitAlbedo, kuv ).rgb; vec4 kitD = texture( kitDetail, kuv );
float kitRough = kitD.a, kitWetness = kitWet * vOpen;
vec2 kitTide = tideAt( vKitP, kitD.b * 1.6 - 0.8 + sin( vKitP.x * 2.3 + vKitP.z * 1.7 ) * 0.5 );
kitC = mix( kitC, vec3( 0.030, 0.042, 0.018 ) * ( 0.35 + 1.5 * kitD.b ), kitTide.y * 0.78 );
kitC *= 1.0 - 0.45 * kitTide.x; kitRough = mix( kitRough, 0.24 + 0.3 * kitD.b, max( kitTide.x * 0.85, vInfo.z ) );
kitRough = mix( kitRough * ( 1.0 - 0.18 * kitWetness ), 1.0, 0.7 * kitFlash * vOpen );
// Damp that has crept in, as in triplanar.ts: dark, smooth patches that catch the light which grazes a wall.
{ vec3 dp = vKitP; float dn = 0.5 + 0.16 * sin( dp.x * 0.83 + 1.9 * sin( dp.z * 0.61 + 1.3 ) ) + 0.16 * sin( dp.z * 0.97 + 1.7 * sin( dp.y * 0.74 + 0.4 ) ) + 0.14 * sin( dp.y * 1.31 + 1.6 * sin( dp.x * 0.52 + 2.1 ) ) + ( kitD.b - 0.45 ) * 0.55;
  float damp = smoothstep( 0.62, 0.82, dn ) * 0.75; kitC *= 1.0 - 0.30 * damp; kitRough = mix( kitRough, 0.18 + 0.24 * kitRough, damp ); }
diffuseColor.rgb *= kitC * ( 1.0 - 0.34 * kitWetness );
`;
const NORMAL = /* glsl */`
{
  vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition ); vec2 s0 = dFdx( vKitUv ), s1 = dFdy( vKitUv );
  vec3 q1p = cross( q1, normal ), q0p = cross( normal, q0 ), T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y; float det = max( dot( T, T ), dot( B, B ) );
  vec2 b = kitD.xy * 2.0 - 1.0; b *= 1.0 - 0.6 * kitTide.y; float bz = sqrt( max( 0.0, 1.0 - dot( b, b ) ) );
  if ( det > 0.0 ) normal = normalize( ( T * b.x + B * b.y ) * inversesqrt( det ) * faceDirection + normal * bz );
}
`;
/** aLamp: light that reaches this point from lamps of their own, from the pumps' line and from candles, baked by world/Kit.ts. aInfo.y: what glows by itself, 0..2 on the first, 2..4 on the second, 4..6 on the third. */
const LAMPS = /* glsl */`
{
  #ifdef KIT_JUDE
    // St. Jude: x = light of the nearest lamp, y = which circuit it hangs on, z = the warm light of fire and candles.
    float judeOn = judeCircuit[ int( vLamp.y + 0.5 ) ]; totalEmissiveRadiance += diffuseColor.rgb * ( kitTones[0] * vLamp.x * judeOn + kitTones[2] * vLamp.z * kitLamps.z );
    // The four floods, circuits 1 to 4, on top of it. The last is stored as 1 - x: a mesh without aFlood reads (0, 0, 0, 1) and gets nothing.
    totalEmissiveRadiance += diffuseColor.rgb * kitTones[0] * 1.9 * dot( vec4( vFlood.xyz, 1.0 - vFlood.w ), vec4( judeCircuit[1], judeCircuit[2], judeCircuit[3], judeCircuit[4] ) );
  #else
    totalEmissiveRadiance += diffuseColor.rgb * ( kitTones[0] * vLamp.x * kitLamps.x + kitTones[1] * vLamp.y * kitLamps.y + kitTones[2] * vLamp.z * kitLamps.z );
  #endif
  if ( kitBeacons[0].w > 0.0 && vOpen < 0.5 ) {
    vec3 bn = ( vec4( normal, 0.0 ) * viewMatrix ).xyz;
    for ( int i = 0; i < 4; i ++ ) {
      vec3 bd = kitBeacons[i].xyz - vKitP; float b2 = dot( bd, bd ); if ( b2 > 324.0 ) continue;
      float ba = kitSpin.x + float( i ) * 1.9, beam = mix( 0.05 + 2.2 * pow( max( 0.0, - dot( bd.xz, vec2( sin( ba ), cos( ba ) ) ) / ( length( bd.xz ) + 0.05 ) ), 14.0 ), 0.34, kitSpin.y );
      totalEmissiveRadiance += diffuseColor.rgb * vec3( 5.5, 0.22, 0.12 ) * kitBeacons[i].w * beam * ( 0.2 + 0.8 * max( 0.0, dot( bn, bd ) * inversesqrt( b2 ) ) ) * pow( 1.0 - b2 / 324.0, 2.0 ) / ( 0.6 + 0.045 * b2 );
    }
  }
  if ( vInfo.y > 0.0 ) { float gk = floor( vInfo.y * 0.5 ), gv = vInfo.y - gk * 2.0; 
    #ifdef KIT_JUDE
      totalEmissiveRadiance += vColor.rgb * gv * 2.4 * ( gk < 0.5 ? judeOn : gk < 1.5 ? kitLamps.y : kitLamps.z ); }
    #else
      totalEmissiveRadiance += vColor.rgb * gv * 2.4 * ( gk < 0.5 ? kitLamps.x : gk < 1.5 ? kitLamps.y : kitLamps.z ); }
    #endif
}
`;

let material: THREE.MeshStandardMaterial | null = null, moving: THREE.MeshStandardMaterial | null = null, maps: ReturnType<typeof layers> | null = null;
/** The kit uniforms of every material made so far, so the scanned arrays can replace the generated ones in place. */
const kitUsers: Record<string, THREE.IUniform>[] = [];
let kitWatching = false, kitUpgraded = false, kitBuilding = false, kitToken = 0, kitPending: { albedo: THREE.DataArrayTexture; detail: THREE.DataArrayTexture; token: number } | null = null;
const SCANNED_LAYERS = LAYERS.filter(k => SCANNED.includes(k)), LAYER_BYTES = 512 * 512 * 4;

function abortKitBuild() {
  kitToken++;
  if (kitPending) {
    const p = kitPending; kitPending = null;
    p.albedo.dispose(); p.detail.dispose();
    p.albedo.image.data = null as unknown as Uint8Array; p.detail.image.data = null as unknown as Uint8Array;
  }
  kitBuilding = false;
}
/** Asks the worker for the fourteen scanned layers (and has it enlarge the generated `caution` layer), assembles the 512 px
 *  buffers, then uploads one layer per animation frame through the one renderer; every kit material is aimed at the new arrays
 *  only after the last layer is uploaded with its mipmaps. */
function ensureKitScans() {
  if (!scansEnabled() || kitUpgraded || kitBuilding || !maps) return;
  kitBuilding = true; const token = kitToken;
  // The one generated layer (caution) is enlarged in the worker while the scans are on their way; its 256 px pixels are small.
  const g = generatedLayer('caution'), caution = upscaleGenerated(g.albedo, g.detail, g.w);
  void (async () => {
    try {
      const res = await Promise.all(SCANNED_LAYERS.map(k => requestKit(k)));
      const up = await caution;
      const dropRes = () => { for (const r of res) if (r) { r.albedo = new Uint8Array(0); r.detail = new Uint8Array(0); } };
      if (token !== kitToken || !scansEnabled() || kitUpgraded || !maps) { dropRes(); return; }
      if (res.some(r => !r) || !up) { dropRes(); kitBuilding = false; return; } // worker failed: the generated surface stays
      const n = LAYERS.length, aData = new Uint8Array(LAYER_BYTES * n), dData = new Uint8Array(LAYER_BYTES * n);
      const srcA: (Uint8Array | null)[] = [], srcD: (Uint8Array | null)[] = [];
      LAYERS.forEach(k => {
        const i = SCANNED_LAYERS.indexOf(k), r = i >= 0 ? res[i]! : k === 'caution' ? up : null;
        srcA.push(r ? r.albedo : null); srcD.push(r ? r.detail : null);
        if (i >= 0) { res[i]!.albedo = new Uint8Array(0); res[i]!.detail = new Uint8Array(0); } // the arrays below own the pixels now
      });
      const pair = kitArrays(aData, dData, n), pend = { albedo: pair.albedo, detail: pair.detail, token };
      kitPending = pend;
      let uploaded = 0, dropped = false;
      const dropBuild = () => {
        if (dropped) return; dropped = true;
        if (kitPending === pend) { pend.albedo.dispose(); pend.detail.dispose(); kitPending = null; }
        pend.albedo.image.data = null as unknown as Uint8Array; pend.detail.image.data = null as unknown as Uint8Array;
        for (let i = 0; i < n; i++) { srcA[i] = null; srcD[i] = null; }
        if (token === kitToken) kitBuilding = false;
      };
      // 2 * n frames, one layer each: copy that layer's bytes, upload it, and drop the worker buffer. Mipmaps are made once
      // per array by finishMipmaps after the last layer; the old generated set stays bound until then.
      for (let s = 0; s < n * 2; s++) enqueueUpload(() => {
        if (token !== kitToken || !scansEnabled() || kitPending !== pend) { dropBuild(); return; }
        const isA = s % 2 === 0, arr = isA ? pend.albedo : pend.detail, layer = s >> 1, src = isA ? srcA[layer] : srcD[layer];
        if (src) { (isA ? aData : dData).set(src, layer * LAYER_BYTES); if (isA) srcA[layer] = null; else srcD[layer] = null; }
        arr.addLayerUpdate(layer); arr.needsUpdate = true; initTexture(arr);
        if (++uploaded === n * 2) {
          if (token !== kitToken || !scansEnabled() || kitUpgraded || !maps) { dropBuild(); return; }
          finishMipmaps(pend.albedo); finishMipmaps(pend.detail);
          kitUpgraded = true; kitBuilding = false; kitPending = null;
          const old = maps; maps = pend;
          for (const u of kitUsers) { u.kitAlbedo.value = pend.albedo; u.kitDetail.value = pend.detail; }
          old.albedo.dispose(); old.detail.dispose();
          old.albedo.image.data = null as unknown as Uint8Array; old.detail.image.data = null as unknown as Uint8Array;
          // Uploaded: the CPU copies are not needed any more.
          pend.albedo.image.data = null as unknown as Uint8Array; pend.detail.image.data = null as unknown as Uint8Array;
        }
      });
    } catch { if (token === kitToken) kitBuilding = false; }
  })();
}
/** Back to the generated 256 px arrays (Very low / Low): the scanned arrays are freed and nothing is downloaded. */
function revertKit() {
  abortKitBuild();
  if (!kitUpgraded || !maps) return;
  const prev = maps, gen = layers(LAYERS); kitUpgraded = false; maps = gen;
  for (const u of kitUsers) { u.kitAlbedo.value = gen.albedo; u.kitDetail.value = gen.detail; }
  prev.albedo.dispose(); prev.detail.dispose();
}
function watchKit() {
  if (!kitWatching) {
    kitWatching = true;
    // Registered once for the life of the page (disposeKit never adds another).
    onScansChanged(on => { if (on) ensureKitScans(); else revertKit(); });
  }
  ensureKitScans();
}

/** Geometry needs aUv (metres), aInfo (layer, glow, gloss), aLamp and color with four channels (tint, 1 = open sky). Meant for a BatchedMesh with instance colours, whose alpha is the roof over the whole instance. */
export const kitMaterial = (): THREE.MeshStandardMaterial => material ??= make(false);
/** The same surfaces on a plain mesh that sinks by `shaft`. */
export const shaftMaterial = (): THREE.MeshStandardMaterial => moving ??= make(true);
function make(sinks: boolean): THREE.MeshStandardMaterial {
  const t = maps ??= layers(LAYERS), uniforms = { kitAlbedo: { value: t.albedo }, kitDetail: { value: t.detail }, kitTile: { value: LAYERS.map(k => new THREE.Vector2(1 / KIND[k].tile, KIND[k].metal)) }, kitWet: weather.wet, kitFlash: weather.flash, kitLamps: kitLight.lamps, kitTones: kitLight.tones, kitBeacons: kitLight.beacons, kitSpin: kitLight.spin, kitShaft: shaft, uTide: weather.tide, uPools: weather.pools };
  kitUsers.push(uniforms); watchKit();
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.BackSide }); m.name = sinks ? 'shaft' : 'kit'; if (sinks) m.defines = { ...m.defines, KIT_SHAFT: '' };
  m.onBeforeCompile = (s, renderer) => {
    bindRenderer(renderer);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}`).replace('#include <map_fragment>', SAMPLE).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * kitRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = kitTile[ kl ].y;')
      .replace('#include <normal_fragment_maps>', NORMAL).replace('#include <emissivemap_fragment>', LAMPS).replace('#include <lights_fragment_begin>', roofedLights('vOpen')).replace('#include <lights_fragment_maps>', roofedMaps('vOpen'));
  };
  m.customProgramCacheKey = () => 'kit'; return m;
}
/** St. Jude (world/jude): each lamp on a circuit of its own, `judeCircuit[i]` 0..1. `sway` = hangs and swings; instanced meshes give aLampI per instance. aFlood / aFloodI: what the four floods add, see world/jude/Sight.ts. */
export const jude = { circuit: { value: new Array<number>(64).fill(1) }, time: { value: 0 } };
const judes = new Map<string, THREE.MeshStandardMaterial>();
export function judeMaterial(sway = false): THREE.MeshStandardMaterial {
  const key = sway ? 'sway' : 'still', had = judes.get(key); if (had) return had;
  const m = make(false); m.name = `jude_${key}`; m.defines = { ...m.defines, KIT_JUDE: '', ...(sway ? { KIT_SWAY: '' } : {}) }; const inner = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => { inner.call(m, s, r); Object.assign(s.uniforms, { judeCircuit: jude.circuit, judeTime: jude.time }); }; m.customProgramCacheKey = () => `kit_jude_${key}`; judes.set(key, m); return m;
}
export function disposeKit(): void { abortKitBuild(); for (const m of judes.values()) m.dispose(); judes.clear(); material?.dispose(); moving?.dispose(); maps?.albedo.dispose(); maps?.detail.dispose(); if (maps) { maps.albedo.image.data = null as unknown as Uint8Array; maps.detail.image.data = null as unknown as Uint8Array; } material = moving = maps = null; kitUsers.length = 0; kitUpgraded = false; }
