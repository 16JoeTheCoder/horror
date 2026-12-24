// Any number of bodies of any look in one draw call: a BatchedMesh whose vertices are skinned in the shader from rows of bone matrices.
// Per slot, two texels: (row A, row B, blend, flags) and (tint, rage).
import * as THREE from 'three';
import { shortened } from '../world/Batch';
import { N, ROW } from './skeleton';

/** Fog depth at which 0.03 % of somebody is left. */
const GONE = 3;

export const FLAG = { headless: 1, legL: 2, legR: 4, sway: 8 } as const;
/** What a vertex belongs to, see sculpt.ts. */
export const PART = { body: 0, head: 1, neckStump: 2, lowerL: 3, stumpL: 4, lowerR: 5, stumpR: 6, rim: 7 } as const;

export function floatTexture(data: Float32Array, w: number, h: number) {
  const t = new THREE.DataTexture(data as Float32Array<ArrayBuffer>, w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
}

const VERT = /* glsl */`
attribute vec3 aSkin; attribute vec3 aSurf; attribute float aPart;
uniform highp sampler2D uPose, uData; uniform float uTime;
varying vec3 vSurf, vRest, vTint; varying float vRage;
mat4 zBone( int bone, int row ) {
  vec4 a = texelFetch( uPose, ivec2( bone * 3, row ), 0 ), b = texelFetch( uPose, ivec2( bone * 3 + 1, row ), 0 ), c = texelFetch( uPose, ivec2( bone * 3 + 2, row ), 0 );
  return mat4( a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0 );
}`;
const SKIN = /* glsl */`
int zid = int( getIndirectIndex( gl_DrawID ) );
vec4 zd = texelFetch( uData, ivec2( 0, zid ), 0 ), zt = texelFetch( uData, ivec2( 1, zid ), 0 );
int zf = int( zd.w ), rowA = int( zd.x ), rowB = int( zd.y ), b0 = int( aSkin.x ), b1 = int( aSkin.y ), part = int( aPart + 0.5 );
mat4 sk = zBone( b0, rowA ) * ( ( 1.0 - zd.z ) * ( 1.0 - aSkin.z ) );
if ( aSkin.z > 0.0 ) sk += zBone( b1, rowA ) * ( ( 1.0 - zd.z ) * aSkin.z );
if ( zd.z > 0.0 ) { sk += zBone( b0, rowB ) * ( zd.z * ( 1.0 - aSkin.z ) ); if ( aSkin.z > 0.0 ) sk += zBone( b1, rowB ) * ( zd.z * aSkin.z ); }
bool gone = ( part == 1 && ( zf & 1 ) != 0 ) || ( part == 2 && ( zf & 1 ) == 0 ) || ( part == 3 && ( zf & 2 ) != 0 ) || ( part == 4 && ( zf & 2 ) == 0 ) || ( part == 5 && ( zf & 4 ) != 0 ) || ( part == 6 && ( zf & 4 ) == 0 );
objectNormal = normalize( mat3( sk ) * objectNormal );
vec3 zpos = ( sk * vec4( position, 1.0 ) ).xyz;
if ( ( zf & 8 ) != 0 ) { float hang = max( 0.0, 2.1 - zpos.y ); float ph = uTime * 0.9 + float( zid ) * 2.1; zpos.x += sin( ph ) * 0.045 * hang; zpos.z += cos( ph * 0.73 ) * 0.03 * hang; }
if ( gone ) zpos = vec3( 0.0, 0.9, 0.0 );
vSurf = aSurf; vRest = position; vRage = zt.w; vTint = part == 7 ? zt.rgb : vec3( -1.0 );
`;
const FRAG = /* glsl */`
uniform sampler2D uSkin;
varying vec3 vSurf, vRest, vTint; varying float vRage;
`;
/** Mottling, veins and spatter projected on the body as it was sculpted, so that they stick to it whatever it does. */
const SURFACE = /* glsl */`
vec3 zw = abs( normalize( cross( dFdx( vRest ), dFdy( vRest ) ) ) ); zw /= zw.x + zw.y + zw.z;
vec4 zs = texture2D( uSkin, vRest.zy * 2.6 ) * zw.x + texture2D( uSkin, vRest.xz * 2.6 ) * zw.y + texture2D( uSkin, vRest.xy * 2.6 ) * zw.z;
if ( vTint.r >= 0.0 ) diffuseColor.rgb = vTint;
diffuseColor.rgb *= mix( 1.0, 0.35 + 1.3 * zs.r, vSurf.y );
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.62, 0.72, 0.9 ), zs.b * vSurf.y * 0.7 );
float zblood = smoothstep( 0.45, 0.75, zs.g ) * vSurf.y;
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.07, 0.004, 0.003 ), zblood );
`;

export interface BodiesOptions { name: string; capacity: number; pose: THREE.DataTexture; skin: THREE.Texture; time: { value: number } }
export class Bodies {
  readonly mesh: THREE.BatchedMesh; readonly data: Float32Array; readonly looks: number[] = [];
  private tex: THREE.DataTexture; private material: THREE.MeshStandardMaterial;
  constructor(geos: readonly THREE.BufferGeometry[], o: BodiesOptions) {
    this.data = new Float32Array(o.capacity * 8); this.tex = floatTexture(this.data, 2, o.capacity);
    const m = this.material = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0 }), u = { uPose: { value: o.pose }, uData: { value: this.tex }, uSkin: { value: o.skin }, uTime: o.time };
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT}`).replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${SKIN}`).replace('#include <begin_vertex>', 'vec3 transformed = zpos;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG}`).replace('#include <color_fragment>', `#include <color_fragment>\n${SURFACE}`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( vSurf.x, 0.1, zblood );')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vSurf.z * ( 0.05 + 2.2 * vRage );')
        // Pores and folds: the mottling as height.
        .replace('#include <normal_fragment_maps>', '{ vec2 dh = vec2( dFdx( zs.r ), dFdy( zs.r ) ) * 0.0035 * vSurf.y; vec3 sx = dFdx( - vViewPosition ), sy = dFdy( - vViewPosition ), r1 = cross( sy, normal ), r2 = cross( normal, sx ); float det = dot( sx, r1 ); normal = normalize( abs( det ) * normal - sign( det ) * ( dh.x * r1 + dh.y * r2 ) ); }');
    };
    m.customProgramCacheKey = () => 'redline-bodies';
    const verts = geos.reduce((n, g) => n + g.attributes.position.count, 0), index = geos.reduce((n, g) => n + g.index!.count, 0);
    const mesh = this.mesh = new THREE.BatchedMesh(o.capacity, verts, index, m); mesh.name = o.name; mesh.sortObjects = false; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
    // Nobody is drawn whom the fog has swallowed whole. By the camera that looks and its fog, so the screens at the desk keep theirs.
    const cull = mesh.onBeforeRender; mesh.onBeforeRender = (r, scene, c, g, mat, group) => { const thick = (scene?.fog as THREE.FogExp2 | null)?.density; cull.call(mesh, r, scene, thick ? shortened(c, GONE / thick) as THREE.PerspectiveCamera : c, g, mat, group); };
    // Bones move what the geometry's own bounds do not know about: one generous ball for all.
    for (const g of geos) { g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.9); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1.9, -1, -1.9), new THREE.Vector3(1.9, 2.8, 1.9)); this.looks.push(mesh.addGeometry(g)); }
    for (let i = 0; i < o.capacity; i++) { mesh.addInstance(this.looks[0]); mesh.setVisibleAt(i, false); }
  }
  show(slot: number, on: boolean) { if (this.mesh.getVisibleAt(slot) !== on) this.mesh.setVisibleAt(slot, on); }
  look(slot: number, look: number) { const g = this.looks[look] ?? this.looks[0]; if (this.mesh.getGeometryIdAt(slot) !== g) this.mesh.setGeometryIdAt(slot, g); }
  place(slot: number, m: THREE.Matrix4) { this.mesh.setMatrixAt(slot, m); }
  set(slot: number, rowA: number, rowB: number, blend: number, flags: number) { const d = this.data, i = slot * 8; d[i] = rowA; d[i + 1] = rowB; d[i + 2] = blend; d[i + 3] = flags; this.tex.needsUpdate = true; }
  tint(slot: number, c: THREE.Color, rage: number) { const d = this.data, i = slot * 8 + 4; d[i] = c.r; d[i + 1] = c.g; d[i + 2] = c.b; d[i + 3] = rage; this.tex.needsUpdate = true; }
  flags(slot: number) { return this.data[slot * 8 + 3]; }
  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.material.dispose(); this.tex.dispose(); }
}
/** A pose texture that is written at run time: one row per slot. */
export function livePose(rows: number) { const data = new Float32Array(rows * ROW); return { data, tex: floatTexture(data, N * 3, rows) }; }
