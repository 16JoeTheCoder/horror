// Weather as seen by the materials: a few shared uniforms and the wind hook. Everything is compiled at load;
// play only ever writes numbers here (world/Storm.ts does), so no weather can recompile a shader.
import * as THREE from 'three';

export const weather = {
  /** 0 dry .. 1 soaked. */
  wet: { value: 0 },
  /** Lightning, 0..1. Distant bodies turn into silhouettes with it. */
  flash: { value: 0 },
  /** 0 night .. 1 dawn. Forest.setDay eases it; the sky reads it. */
  day: { value: 0 },
  /** World x and z of the last strike: the clouds glow around it. */
  strike: { value: new THREE.Vector2() },
  /** xy = wind direction times strength (0..1), z and w = slow and fast phase. */
  sway: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** The water of the map (world/Water.ts): height now, height it stood at for sixty years, how wet what it left behind still is, slime 0..1. */
  tide: { value: new THREE.Vector4(-99, -99, 0, 0) },
  /** Up to four pools: x, z, radius. A radius of 0 is none. */
  pools: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
};

/** Fog that lies low (world/Endless.ts writes it, the fog of every material reads it): x = how much thicker the air is in it, y = height
 *  at which it is gone; four metres below that it is full. A plain object on purpose: three.js then shares it between materials instead of copying it. */
export const mist = { x: 0, y: -1 };

/** base = local y of the root, height = metres above it at which a plant leans `amp` metres in a full storm. */
export interface SwayShape { base: number; height: number; amp: number; flutter: number;
  /** A branch: its instance starts in the middle of the trunk, `at` metres above the root, and runs along y. It goes with the trunk there and is still from `still` metres on, where somebody sits. */
  limb?: { at: number; still: number } }

const n = (v: number) => v.toFixed(4);
/**
 * Bends each instance about its root, in world space, then goes back to local space, so every later chunk
 * (view position, shadow lookup) sees the bent plant. Trunk, crown and their depth materials share this code
 * and take the phase from the tree's position: they always bend as one.
 */
function hook(s: THREE.WebGLProgramParametersWithUniforms, o: SwayShape) {
  s.uniforms.uSway = weather.sway;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uSway;').replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
{
  #ifdef USE_BATCHING
    mat4 swM = batchingMatrix;
  #else
    mat4 swM = instanceMatrix;
  #endif
  mat3 swR = mat3( swM ); vec3 swS = vec3( dot( swR[0], swR[0] ), dot( swR[1], swR[1] ), dot( swR[2], swR[2] ) );
  vec2 swAt = swM[3].xz; float swY = ${o.limb ? n(o.limb.at) : `max( 0.0, ( position.y - ${n(o.base)} ) * sqrt( swS.y ) )`}, swK = swY / ${n(o.height)}, swId = swAt.x * 1.7 + swAt.y * 2.3;
  float swGust = 0.55 + 0.33 * sin( uSway.z - dot( swAt, uSway.xy ) * 0.12 + swId * 0.13 ) + 0.13 * sin( uSway.w + swId );
  vec3 swOff = vec3( uSway.x, 0.0, uSway.y ) * swGust * ${n(o.amp)} * swK * swK;
  swOff += vec3( 0.7, 0.5, -0.7 ) * ${n(o.flutter)} * length( uSway.xy ) * min( swK, 1.0 ) * sin( uSway.w * 2.7 + swId + position.x * 31.0 + position.z * 23.0 + swY * 3.0 );
  swOff.y -= dot( swOff.xz, swOff.xz ) * 0.5 / max( swY, 0.05 );
${o.limb ? `  swOff *= 1.0 - smoothstep( 0.0, ${n(o.limb.still)}, position.y * sqrt( swS.y ) );\n` : ''}  transformed += ( swOff * swR ) / swS;
}`);
}

/** Adds the wind to a material that draws an InstancedMesh or a BatchedMesh. Call before its first use. */
export function addSway<T extends THREE.Material>(m: T, o: SwayShape): T {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => { before.call(m, s, r); hook(s, o); };
  m.customProgramCacheKey = () => `${key}|sway${o.base},${o.height},${o.amp},${o.flutter}${o.limb ? `,${o.limb.at},${o.limb.still}` : ''}`;
  return m;
}
/** What a torch's shadow map draws a swaying plant with. One per mesh: three.js sets its side to match the caster. */
export const swayDepth = (o: SwayShape) => addSway(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), o);

/** GLSL: how much of a point at world `p` was under water until lately (x: soaked, y: grown over). Needs `uTide` and `uPools`. */
export const TIDE_GLSL = /* glsl */`
uniform vec4 uTide; uniform vec3 uPools[4];
vec2 tideAt( vec3 p, float ragged ) {
  if ( uTide.y < -50.0 || p.y > uTide.y + 0.5 ) return vec2( 0.0 );
  float in4 = 0.0; for ( int i = 0; i < 4; i ++ ) in4 = max( in4, 1.0 - smoothstep( uPools[i].z - 1.0, uPools[i].z + 0.5, distance( p.xz, uPools[i].xy ) ) );
  float line = uTide.y + 0.10 + ragged * 0.16;
  return in4 * vec2( ( 1.0 - smoothstep( line - 0.03, line + 0.05, p.y ) ) * uTide.z, ( 1.0 - smoothstep( line - 0.10, line - 0.02, p.y ) ) * uTide.w );
}
`;
