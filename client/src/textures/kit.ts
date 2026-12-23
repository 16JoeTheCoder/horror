// The one material behind every wall, roof and thing of a big map (world/Kit.ts). All its surfaces lie in one pair of array
// textures, so timber, stone, tin and bone share a draw call. Unlike triplanar.ts it reads each texture once, at the uv the
// builder gave: boards follow a wall in whatever direction it runs, and a pixel costs two fetches instead of nine.
import * as THREE from 'three';
import { layers, type PbrKind } from './generate';
import { KIND, roofedLights } from './triplanar';
import { TIDE_GLSL, weather } from './weather';

export const LAYERS = ['timber', 'corrugate', 'rock', 'concrete', 'metal', 'bark', 'ground', 'canvas', 'masonry', 'brick', 'slate', 'ossuary'] as const satisfies readonly PbrKind[];
export type Layer = (typeof LAYERS)[number];

/** Written by world/Oakhaven.ts. */
export const kitLight = {
  /** Brightness of the lamps: x the ones that burn by themselves, y the ones on the pumps' line, z candles. */
  lamps: { value: new THREE.Vector3(1, 0, 1) },
};
const VERT_PARS = /* glsl */`
attribute vec2 aUv; attribute vec3 aInfo, aLamp;
varying vec2 vKitUv; varying vec3 vInfo, vLamp; flat varying float vLayer; varying vec3 vKitP; varying float vOpen;
`;
const VERT = /* glsl */`
{
  vKitUv = aUv; vLayer = aInfo.x; vInfo = aInfo; vLamp = aLamp; vOpen = color.a;
  vec4 kp = vec4( position, 1.0 );
  #ifdef USE_BATCHING
    kp = batchingMatrix * kp;
    int ki = int( getIndirectIndex( gl_DrawID ) ), kw = textureSize( batchingColorTexture, 0 ).x; vOpen *= texelFetch( batchingColorTexture, ivec2( ki % kw, ki / kw ), 0 ).a;
  #endif
  vKitP = ( modelMatrix * kp ).xyz;
}
`;
const FRAG_PARS = /* glsl */`
varying vec2 vKitUv; varying vec3 vInfo, vLamp; flat varying float vLayer; varying vec3 vKitP; varying float vOpen;
uniform mediump sampler2DArray kitAlbedo, kitDetail; uniform vec2 kitTile[${LAYERS.length}]; uniform float kitWet, kitFlash; uniform vec3 kitLamps;
${TIDE_GLSL}
`;
const SAMPLE = /* glsl */`
int kl = int( vLayer + 0.5 ); vec3 kuv = vec3( vKitUv * kitTile[ kl ].x, float( kl ) );
vec3 kitC = texture( kitAlbedo, kuv ).rgb; vec4 kitD = texture( kitDetail, kuv );
float kitRough = kitD.a, kitWetness = kitWet * vOpen;
vec2 kitTide = tideAt( vKitP, kitD.b * 1.6 - 0.8 + sin( vKitP.x * 2.3 + vKitP.z * 1.7 ) * 0.5 );
kitC = mix( kitC, vec3( 0.030, 0.042, 0.018 ) * ( 0.35 + 1.5 * kitD.b ), kitTide.y * 0.78 );
kitC *= 1.0 - 0.45 * kitTide.x; kitRough = mix( kitRough, 0.24 + 0.3 * kitD.b, max( kitTide.x * 0.85, vInfo.z ) );
kitRough = mix( kitRough * ( 1.0 - 0.18 * kitWetness ), 1.0, 0.7 * kitFlash * vOpen );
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
  totalEmissiveRadiance += diffuseColor.rgb * vec3( 4.3, 2.55, 1.15 ) * dot( vLamp, kitLamps.xyz );
  if ( vInfo.y > 0.0 ) { float gk = floor( vInfo.y * 0.5 ), gv = vInfo.y - gk * 2.0; totalEmissiveRadiance += vColor.rgb * gv * 2.4 * ( gk < 0.5 ? kitLamps.x : gk < 1.5 ? kitLamps.y : kitLamps.z ); }
}
`;

let material: THREE.MeshStandardMaterial | null = null, maps: ReturnType<typeof layers> | null = null;
/** Geometry needs aUv (metres), aInfo (layer, glow, gloss), aLamp and color with four channels (tint, 1 = open sky). Meant for a BatchedMesh with instance colours, whose alpha is the roof over the whole instance. */
export function kitMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  const t = maps = layers(LAYERS), uniforms = { kitAlbedo: { value: t.albedo }, kitDetail: { value: t.detail }, kitTile: { value: LAYERS.map(k => new THREE.Vector2(1 / KIND[k].tile, KIND[k].metal)) }, kitWet: weather.wet, kitFlash: weather.flash, kitLamps: kitLight.lamps, uTide: weather.tide, uPools: weather.pools };
  const m = material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.BackSide }); m.name = 'kit';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}`).replace('#include <map_fragment>', SAMPLE).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * kitRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = kitTile[ kl ].y;')
      .replace('#include <normal_fragment_maps>', NORMAL).replace('#include <emissivemap_fragment>', LAMPS).replace('#include <lights_fragment_begin>', roofedLights('vOpen'));
  };
  m.customProgramCacheKey = () => 'kit'; return m;
}
export function disposeKit(): void { material?.dispose(); maps?.albedo.dispose(); maps?.detail.dispose(); material = maps = null; }
