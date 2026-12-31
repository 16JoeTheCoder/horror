// Triplanar MeshStandardMaterials and their cache. Texture space is the mesh's own space scaled to metres, so
// textures stick to moving props, instances of any scale keep the same texel size, and no UVs are needed.
// Do not clone() these materials: three.js drops onBeforeCompile on copy. Ask for another variant instead.
import * as THREE from 'three';
import { generate, type PbrKind, type TextureSet } from './generate';
import { bindRenderer, enqueueUpload, initTexture, onScansChanged, requestTri, scansEnabled, setScans } from './scans';
export { setScans };
import { kitLight } from './kit';
import { addSway, TIDE_GLSL, weather, type SwayShape } from './weather';

/** Metres covered by one tile, and metalness (kept low: there is no environment map to reflect). */
export const KIND: Record<PbrKind, { tile: number; metal: number }> = {
  timber: { tile: 0.9, metal: 0 }, corrugate: { tile: 0.8, metal: 0.25 }, rock: { tile: 1.7, metal: 0 }, concrete: { tile: 1.6, metal: 0 }, caution: { tile: 0.7, metal: 0.1 },
  blood: { tile: 0.8, metal: 0 }, metal: { tile: 0.8, metal: 0.3 }, bark: { tile: 0.7, metal: 0 }, ground: { tile: 1.5, metal: 0 }, canvas: { tile: 0.7, metal: 0 },
  masonry: { tile: 1.9, metal: 0 }, brick: { tile: 0.9, metal: 0 }, slate: { tile: 1.5, metal: 0.05 }, ossuary: { tile: 1.05, metal: 0 }, tile: { tile: 1.2, metal: 0.05 }, plaster: { tile: 2.4, metal: 0 },
};
export interface TriOptions { repeat?: [number, number]; tint?: number; /** Multiply by the geometry's colour attribute. */ vertexColors?: boolean; doubleSided?: boolean; /** Bends with the wind. Instanced meshes only. */ sway?: SwayShape; /** Trunks: a vertex colour of 4 turns the bark into birch paper (world/Variation.ts). */ paper?: boolean; /** Carpentry. The colour attribute has a fourth channel: 1 = open sky, 0 = under a roof, out of the moon and the rain. `aGrain` says along which axis a board runs (0 = y, 1 = x, 2 = z); its fraction picks another piece of the texture. */ cover?: boolean }

const sets = new Map<PbrKind, TextureSet>(), genSets = new Map<PbrKind, TextureSet>(), scanSets = new Map<PbrKind, TextureSet>(), scanActive = new Set<PbrKind>(), materials = new Map<string, THREE.MeshStandardMaterial>();
/** One uniform for every triplanar material, so the switch compiles nothing. */
const fast = { value: 0 };
/** On = each spot reads its textures once, from the axis it faces most, in place of three blended projections (QualitySpec.fastTriplanar). */
export function setTriplanarFast(on: boolean) { fast.value = on ? 1 : 0; }

/** Materials reading a kind, so a scan that lands later can point them at its textures without touching the program. */
const users = new Map<PbrKind, { u: Record<string, THREE.IUniform>; k: [string, string, string] }[]>();
interface Building { token: number; set: Partial<TextureSet>; maps: (ImageBitmap | undefined)[] }
const building = new Map<PbrKind, Building>();
let token = 0;
const KEYS = ['albedo', 'normal', 'rough'] as const;

function aim(kind: PbrKind, s: Partial<TextureSet>) {
  for (const e of users.get(kind) ?? []) for (let i = 0; i < 3; i++) { const t = s[KEYS[i]]; if (t) e.u[e.k[i]].value = t; }
}
function genSet(kind: PbrKind): TextureSet {
  let s = genSets.get(kind);
  if (!s) { const t = performance.now(); genSets.set(kind, s = generate(kind)); performance.measure(`pbr:${kind}`, { start: t }); }
  return s;
}
function scanTexture(bm: ImageBitmap, srgb: boolean): THREE.Texture {
  const t = new THREE.Texture(bm); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
}
function disposeSet(s: Partial<TextureSet>) { s.albedo?.dispose(); s.normal?.dispose(); s.rough?.dispose(); }
function closeMaps(m: (ImageBitmap | undefined)[]) { for (const b of m) b?.close(); m.length = 0; }

/** Asks the worker for the three 512 px maps; each lands one texture per animation frame, then every material of the kind is aimed at them. */
function startScan(kind: PbrKind) {
  if (!scansEnabled() || scanSets.has(kind) || building.has(kind)) return;
  const b: Building = { token, set: {}, maps: [] };
  building.set(kind, b);
  void requestTri(kind).then(res => {
    if (!res || b.token !== token || !scansEnabled()) {
      if (res) { res.albedo.close(); res.normal.close(); res.rough.close(); }
      if (building.get(kind) === b) building.delete(kind);
      return;
    }
    b.maps = [res.albedo, res.normal, res.rough];
    for (let i = 0; i < 3; i++) enqueueUpload(() => {
      if (b.token !== token || !scansEnabled()) {
        if (building.get(kind) === b) { b.maps[i]?.close(); b.maps[i] = undefined; if (i === 2) { closeMaps(b.maps); disposeSet(b.set); building.delete(kind); } }
        return;
      }
      const bm = b.maps[i]; if (!bm) return;
      const t = scanTexture(bm, i === 0);
      initTexture(t);
      // The bitmap has been uploaded; keep only its size so the closed ImageBitmap is not read again.
      (t as unknown as { image: { width: number; height: number } }).image = { width: bm.width, height: bm.height };
      bm.close(); b.maps[i] = undefined;
      b.set[KEYS[i]] = t;
      // A material keeps the generated set until all three maps are on the card; only then are its uniforms moved over.
      if (i === 2) {
        const full = b.set as TextureSet; scanSets.set(kind, full); scanActive.add(kind); building.delete(kind);
        sets.set(kind, full); aim(kind, full);
        // The generated set is no longer referenced: free it rather than keep it beside the scan.
        const g = genSets.get(kind); if (g) { disposeSet(g); genSets.delete(kind); }
      }
    });
  });
}
function revert(kind: PbrKind) { if (scanActive.delete(kind)) { sets.set(kind, genSet(kind)); aim(kind, genSet(kind)); } }
function watch(kind: PbrKind) { if (scansEnabled()) startScan(kind); }
function link(kind: PbrKind, u: Record<string, THREE.IUniform>, k: [string, string, string]) {
  let l = users.get(kind); if (!l) users.set(kind, l = []); l.push({ u, k }); watch(kind);
}
function textures(kind: PbrKind): TextureSet {
  let s = sets.get(kind);
  if (!s) {
    const sc = scansEnabled() ? scanSets.get(kind) : undefined;
    if (sc) { s = sc; scanActive.add(kind); } else s = genSet(kind);
    sets.set(kind, s); watch(kind);
  }
  return s;
}
onScansChanged(on => {
  token++;
  for (const [kind, b] of building) { closeMaps(b.maps); disposeSet(b.set); building.delete(kind); void kind; }
  if (!on) {
    for (const k of [...scanActive]) revert(k);
    for (const s of scanSets.values()) disposeSet(s);
    scanSets.clear();
    return;
  }
  for (const kind of users.keys()) startScan(kind);
});

const VERT_PARS = /* glsl */`
varying vec3 vTriP; varying vec3 vTriN; flat varying mat3 vTriR;
#ifdef TRI_TERRAIN
attribute vec3 aMix, aLamp; varying vec3 vMix, vLamp;
#endif
#ifdef TRI_HOUSE
attribute float aGrain;
#endif
`;
const VERT = /* glsl */`
{
  mat3 triM = mat3( modelMatrix );
  #ifdef USE_BATCHING
    triM = triM * mat3( batchingMatrix );
  #endif
  #ifdef USE_INSTANCING
    triM = triM * mat3( instanceMatrix );
  #endif
  vec3 triS = max( vec3( length( triM[0] ), length( triM[1] ), length( triM[2] ) ), vec3( 1e-6 ) );
  vTriP = position * triS; vTriN = normal / triS;
  vTriR = mat3( viewMatrix ) * mat3( triM[0] / triS.x, triM[1] / triS.y, triM[2] / triS.z );
  #ifdef TRI_TERRAIN
    vMix = aMix; vLamp = aLamp;
  #endif
  #ifdef TRI_HOUSE
    // The grain of the texture runs along y: swap that axis with the one the board runs along.
    mat3 triG = aGrain < 1.0 ? mat3( 1.0 ) : aGrain < 2.0 ? mat3( 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0 ) : mat3( 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0 );
    vTriP = triG * vTriP + fract( aGrain ) * vec3( 7.3, 3.1, 5.7 ); vTriN = triG * vTriN; vTriR = vTriR * triG;
  #endif
}
`;
const FRAG_PARS = /* glsl */`
varying vec3 vTriP; varying vec3 vTriN; flat varying mat3 vTriR;
uniform sampler2D triAlbedo, triNormal, triRough; uniform vec2 triRepeat; uniform float triWet, triFlash, triFast, triDamp;
#ifdef USE_COLOR_ALPHA
  #define TRI_OPEN vColor.a
#else
  #define TRI_OPEN 1.0
#endif
// The far side of a wall lies exactly on what the shadow map stored. The true normal keeps light out of its bumps.
#ifdef TRI_HOUSE
  #define TRI_FACE( d ) smoothstep( 0.0, 0.12, dot( normalize( vNormal ), d ) )
#else
  #define TRI_FACE( d ) 1.0
#endif
struct Tri { vec3 albedo; vec3 bump; vec2 hr; };
vec3 triWeights( vec3 n ) { vec3 w = n * n; w *= w; return w / ( w.x + w.y + w.z ); }
Tri triSample( sampler2D a, sampler2D n, sampler2D r, vec2 rep, vec3 w ) {
  if ( triFast > 0.5 ) {
    // The slopes are taken from the position before the axis is picked: derivatives of the picked uv would jump where the axis changes and draw a seam.
    vec3 dx = dFdx( vTriP ), dy = dFdy( vTriP );
    int k = w.x >= w.y && w.x >= w.z ? 0 : w.y >= w.z ? 1 : 2;
    vec2 uv = ( k == 0 ? vTriP.zy : k == 1 ? vTriP.xz : vTriP.xy ) * rep, gx = ( k == 0 ? dx.zy : k == 1 ? dx.xz : dx.xy ) * rep, gy = ( k == 0 ? dy.zy : k == 1 ? dy.xz : dy.xy ) * rep;
    vec2 b = textureGrad( n, uv, gx, gy ).xy * 2.0 - 1.0;
    Tri f; f.albedo = textureGrad( a, uv, gx, gy ).rgb; f.hr = textureGrad( r, uv, gx, gy ).rg;
    f.bump = k == 0 ? vec3( 0.0, b.y, b.x ) : k == 1 ? vec3( b.x, 0.0, b.y ) : vec3( b.x, b.y, 0.0 );
    return f;
  }
  vec2 x = vTriP.zy * rep, y = vTriP.xz * rep, z = vTriP.xy * rep;
  vec2 bx = texture2D( n, x ).xy * 2.0 - 1.0, by = texture2D( n, y ).xy * 2.0 - 1.0, bz = texture2D( n, z ).xy * 2.0 - 1.0;
  Tri t;
  t.albedo = texture2D( a, x ).rgb * w.x + texture2D( a, y ).rgb * w.y + texture2D( a, z ).rgb * w.z;
  t.hr = texture2D( r, x ).rg * w.x + texture2D( r, y ).rg * w.y + texture2D( r, z ).rg * w.z;
  t.bump = vec3( 0.0, bx.y, bx.x ) * w.x + vec3( by.x, 0.0, by.y ) * w.y + vec3( bz.x, bz.y, 0.0 ) * w.z;
  return t;
}
#ifdef TRI_TERRAIN
varying vec3 vMix, vLamp; uniform vec3 kitLamps, kitTones[3];
${TIDE_GLSL}
uniform sampler2D rockAlbedo, rockNormal, rockRough; uniform vec2 rockRepeat; uniform vec3 mossColor;
/** Dirt and moss from above (one projection), stone on slopes. Height decides the borders, so they stay crisp. */
Tri triTerrain( vec3 w ) {
  vec2 p = vTriP.xz * triRepeat, q = p.yx * 0.23 + 0.37;
  vec3 dirt = texture2D( triAlbedo, p ).rgb; vec2 hr = texture2D( triRough, p ).rg, wide = texture2D( triRough, q ).rg;
  vec2 b = texture2D( triNormal, p ).xy * 2.0 - 1.0;
  vec2 fineUv = p * 2.3; float tuft = texture2D( triRough, fineUv ).r; vec2 mb = texture2D( triNormal, fineUv ).xy * 2.0 - 1.0;
  float moss = smoothstep( 0.40, 0.56, vMix.x + ( wide.r - 0.38 ) * 1.1 + ( hr.r - 0.38 ) * 0.5 );
  Tri t; t.albedo = mix( dirt, mossColor * ( 0.35 + 0.95 * tuft ), moss ) * ( 0.7 + 0.65 * wide.r );
  b = mix( b, mb * 0.65, moss ); t.bump = vec3( b.x, 0.0, b.y ); t.hr = vec2( hr.r, mix( 0.62 + 0.38 * hr.g, 1.0, moss ) ); // leaves are damp, not polished: only the hollows shine
  Tri s = triSample( rockAlbedo, rockNormal, rockRough, rockRepeat, w );
  // Rain fills the hollows: dark, flat and glossy. Ground between them only darkens.
  float low = wide.r * 0.75 + hr.r * 0.25, pool = max( triWet * TRI_OPEN * smoothstep( 0.40, 0.27, low ), vMix.z * smoothstep( 0.50, 0.34, low ) );
  t.albedo *= 1.0 - 0.45 * vMix.z;
  t.albedo *= 1.0 - 0.5 * pool; t.bump *= 1.0 - 0.9 * pool; t.hr.g = mix( t.hr.g, 0.22, pool );
  float k = smoothstep( 0.4, 0.6, vMix.y + ( s.hr.r - 0.5 ) * 0.5 );
  t.albedo = mix( t.albedo, s.albedo, k ); t.bump = mix( t.bump, s.bump, k ); t.hr = mix( t.hr, s.hr, k );
  // What the water left behind: silt, black and shining, with slime where it stood longest. The mesh lies at the origin, so its own space is the world's.
  vec2 tide = tideAt( vTriP, wide.r * 2.0 - 1.0 ); t.albedo = mix( t.albedo, vec3( 0.040, 0.036, 0.024 ) * ( 0.5 + 1.1 * hr.r ), tide.y * 0.75 ); t.albedo *= 1.0 - 0.45 * tide.x; t.hr.g = mix( t.hr.g, 0.26 + 0.3 * hr.r, tide.x * 0.85 );
  return t;
}
#endif
`;
const FRAG_SAMPLE = /* glsl */`
vec3 triN = normalize( vTriN );
#ifdef TRI_TERRAIN
  Tri tri = triTerrain( triWeights( triN ) );
#else
  Tri tri = triSample( triAlbedo, triNormal, triRough, triRepeat, triWeights( triN ) );
#endif
#ifdef TRI_PAPER
  // White bark with dark, level scars. The plates of the bark texture run upright, so it is read lying down.
  if ( vColor.r > 2.0 ) {
    vec3 pw = triWeights( triN ); vec2 lie = triRepeat * vec2( 1.9, 0.42 );
    float scar = texture2D( triRough, vTriP.yz * lie ).r * pw.x + texture2D( triRough, vTriP.yx * lie + 0.37 ).r * ( pw.y + pw.z ), old = texture2D( triRough, vTriP.yy * triRepeat * 0.21 + 0.1 ).r;
    tri.albedo = mix( vec3( 0.115, 0.110, 0.098 ), vec3( 0.012, 0.011, 0.010 ), smoothstep( 0.40, 0.27, scar + ( old - 0.5 ) * 0.22 ) ) * ( 0.80 + 0.35 * tri.hr.r ); tri.bump *= 0.25; tri.hr.g = 0.8;
  }
#endif
#ifndef TRI_TERRAIN
  // Damp that has crept in: dark, smooth patches between dry ones, so light that grazes a wall has something to catch on.
  { vec3 dp = vTriP; float dn = 0.5 + 0.16 * sin( dp.x * 0.83 + 1.9 * sin( dp.z * 0.61 + 1.3 ) ) + 0.16 * sin( dp.z * 0.97 + 1.7 * sin( dp.y * 0.74 + 0.4 ) ) + 0.14 * sin( dp.y * 1.31 + 1.6 * sin( dp.x * 0.52 + 2.1 ) ) + ( tri.hr.r - 0.45 ) * 0.55;
    float damp = triDamp * smoothstep( 0.60, 0.80, dn ); tri.albedo *= 1.0 - 0.30 * damp; tri.bump *= 1.0 - 0.30 * damp; tri.hr.g = mix( tri.hr.g, 0.16 + 0.22 * tri.hr.g, 0.85 * damp ); }
#endif
// A flash on wet ground would burn out into snow, so it loses its gloss for that instant.
tri.hr.g = mix( tri.hr.g * ( 1.0 - 0.18 * triWet * TRI_OPEN ), 1.0, 0.7 * triFlash * TRI_OPEN );
diffuseColor.rgb *= tri.albedo * ( 1.0 - 0.34 * triWet * TRI_OPEN );
`;

/** three's light loop with a roof: the moon and the lightning have no shadow map, so a roof takes them away here, and most of the skylight too. */
export const roofedLights = (open: string) => THREE.ShaderChunk.lights_fragment_begin
  .replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= ${open};`)
  .replace('irradiance += getHemisphereLightIrradiance(', `irradiance += ( 0.42 + 0.58 * ${open} ) * getHemisphereLightIrradiance(`);
/** The same roof for the light of the night air (lighting/NightAir.ts). */
export const roofedMaps = (open: string) => THREE.ShaderChunk.lights_fragment_maps.replace('+= getIBLIrradiance(', `+= ( 0.62 + 0.38 * ${open} ) * getIBLIrradiance(`).replace('radiance += getIBLRadiance( geometryViewDir, geometryNormal,', `radiance += ( 0.70 + 0.30 * ${open} ) * getIBLRadiance( geometryViewDir, geometryNormal,`);
const LIGHTS = roofedLights('TRI_OPEN').replace(/get(Point|Spot)LightInfo\( .*?\);/g, s => `${s} directLight.color *= TRI_FACE( directLight.direction );`);

function make(kind: PbrKind, o: TriOptions, terrain: boolean): THREE.MeshStandardMaterial {
  const t = textures(kind), k = KIND[kind], [ru, rv] = o.repeat ?? [1, 1];
  const uniforms: Record<string, THREE.IUniform> = {
    triAlbedo: { value: t.albedo }, triNormal: { value: t.normal }, triRough: { value: t.rough }, triRepeat: { value: new THREE.Vector2(ru / k.tile, rv / k.tile) }, triWet: weather.wet, triFlash: weather.flash, triFast: fast, triDamp: { value: kind === 'bark' ? 0.12 : kind === 'timber' ? 0.55 : 1 },
  };
  if (terrain) {
    const r = textures('rock'), s = 0.55 / KIND.rock.tile;
    Object.assign(uniforms, { rockAlbedo: { value: r.albedo }, rockNormal: { value: r.normal }, rockRough: { value: r.rough }, rockRepeat: { value: new THREE.Vector2(s, s) }, mossColor: { value: new THREE.Color(0x3f4735) }, uTide: weather.tide, uPools: weather.pools, kitLamps: kitLight.lamps, kitTones: kitLight.tones });
  }
  link(kind, uniforms, ['triAlbedo', 'triNormal', 'triRough']);
  if (terrain) link('rock', uniforms, ['rockAlbedo', 'rockNormal', 'rockRough']);
  const m = new THREE.MeshStandardMaterial({ color: o.tint ?? 0xffffff, roughness: 1, metalness: k.metal, vertexColors: !!o.vertexColors, side: o.doubleSided ? THREE.DoubleSide : THREE.FrontSide });
  m.name = kind; if (terrain) m.defines = { ...m.defines, TRI_TERRAIN: '' }; if (o.cover) m.defines = { ...m.defines, TRI_HOUSE: '' }; if (o.paper) m.defines = { ...m.defines, TRI_PAPER: '' };
  m.onBeforeCompile = (shader, renderer) => {
    bindRenderer(renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_pars_fragment>', `#include <color_pars_fragment>\n${FRAG_PARS}`).replace('#include <lights_fragment_begin>', LIGHTS).replace('#include <lights_fragment_maps>', roofedMaps('TRI_OPEN'))
      .replace('#include <map_fragment>', FRAG_SAMPLE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * tri.hr.g;').replace('#include <emissivemap_fragment>', '#ifdef TRI_TERRAIN\n  totalEmissiveRadiance += diffuseColor.rgb * ( kitTones[0] * vLamp.x * kitLamps.x + kitTones[1] * vLamp.y * kitLamps.y + kitTones[2] * vLamp.z * kitLamps.z );\n#endif')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( normal + vTriR * ( normalize( triN + tri.bump ) - triN ) * faceDirection );');
  };
  // Every kind runs the same GLSL; three.js adds its own defines (instancing, vertex colours, sides) to this key.
  m.customProgramCacheKey = () => 'triplanar';
  return o.sway ? addSway(m, o.sway) : m;
}

export function triMaterial(kind: PbrKind, o: TriOptions = {}): THREE.MeshStandardMaterial {
  const key = `${kind}|${(o.repeat ?? [1, 1]).join()}|${o.tint ?? 0xffffff}|${o.vertexColors ? 1 : 0}${o.doubleSided ? 1 : 0}${o.cover ? 1 : 0}${o.paper ? 1 : 0}|${o.sway ? JSON.stringify(o.sway) : ''}`;
  let m = materials.get(key); if (!m) materials.set(key, m = make(kind, o, false)); return m;
}
/** Terrain needs a colour attribute (large-scale tint, cover in alpha) aMix = (moss, rock, standing water) and aLamp = light of lamps nearby (kit.ts). Moss below 0 grows nowhere. */
export function terrainMaterial(): THREE.MeshStandardMaterial {
  let m = materials.get('terrain'); if (!m) materials.set('terrain', m = make('ground', { vertexColors: true }, true)); return m;
}
export function disposeAll() {
  for (const m of materials.values()) m.dispose();
  const all = new Set<TextureSet>([...sets.values(), ...genSets.values(), ...scanSets.values()]);
  for (const s of all) { s.albedo.dispose(); s.normal.dispose(); s.rough.dispose(); }
  for (const b of building.values()) { closeMaps(b.maps); disposeSet(b.set); } building.clear();
  materials.clear(); sets.clear(); genSets.clear(); scanSets.clear(); scanActive.clear(); users.clear();
}
