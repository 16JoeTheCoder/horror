// What the three haunters of lane 2 (frame_skip, hollow, warden) are put together with: a face that is a grid of points with a second
// shape in it, a body in one skin whose surfaces are worked out in the shader, and the names of its bones. The files come out of
// tools/sculta/haunters.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const gltf = new GLTFLoader(), maps = new THREE.TextureLoader();
export const scene = async (url: string): Promise<THREE.Object3D> => (await gltf.loadAsync(url)).scene;
export async function map(url: string, color = false): Promise<THREE.Texture> { const t = await maps.loadAsync(url); t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t; }

// ---------- faces ----------
/** The points of a face, once at full count and once with every `skip`th for the world. Morph 0 = the mouth open. */
export interface Clay { near: THREE.BufferGeometry; far: THREE.BufferGeometry; /** The file counts in whole numbers: metres per unit. */ size: number }
export async function clay(url: string, skip: number): Promise<Clay> {
  const node = (await scene(url)).getObjectByName('face') as THREE.Mesh, g = node.geometry, lines = node.userData as { u: number[]; v: number[] }, n = lines.u.length, uv = new Uint16Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { uv[(j * n + i) * 2] = Math.round(lines.u[i] * 65535); uv[(j * n + i) * 2 + 1] = Math.round(lines.v[j] * 65535); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true)); g.morphTargetsRelative = true; const net = (s: number) => {
    const o = new THREE.BufferGeometry(), idx: number[] = []; o.setAttribute('position', g.attributes.position); o.setAttribute('uv', g.attributes.uv); o.morphAttributes = g.morphAttributes; o.morphTargetsRelative = true;
    for (let j = 0; j < n - 1; j += s) for (let i = 0; i < n - 1; i += s) { const a = j * n + i, b = a + s, d = a + s * n, c = d + s; idx.push(a, b, c, a, c, d); } o.setIndex(idx); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.6); return o; };
  return { near: net(1), far: net(skip), size: node.scale.x };
}
/** Pictures of a face: colour, the way the surface looks (in the space of the head), and roughness in green. */
export interface Skin { map: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture }
export async function skin(col: string, nor: string, orm: string): Promise<Skin> { const [a, b, c] = await Promise.all([map(col, true), map(nor), map(orm)]); return { map: a, normal: b, orm: c }; }
/** fade 0..1: how much of it an eye gets to see, the rest is snow. turn 0..1: from the first face into the second. */
export interface Dials { fade: { value: number }; turn: { value: number }; tick: { value: number } }
export const dials = (): Dials => ({ fade: { value: 1 }, turn: { value: 0 }, tick: { value: 0 } });

/** What is not there is thrown away pixel by pixel, in torn lines: no sorting, no blending, and it looks like a bad signal because it is one. */
const SNOW = /* glsl */`if ( uFade < 0.999 ) { vec2 sq = floor( gl_FragCoord.xy / 2.0 ); float sn = fract( sin( dot( sq + uTick * 7.0, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), ln = fract( sin( ( sq.y + uTick * 13.0 ) * 91.17 ) * 4375.85 ); if ( mix( sn, ln, 0.35 ) > uFade ) discard; }`;
const TURN = /* glsl */`float turnAt = clamp( uTurn * 2.5 - min( length( ( vMapUv - vec2( 0.5, 0.70 ) ) * vec2( 5.0, 3.4 ) ), 1.5 ), 0.0, 1.0 );`;
export function faceMaterial(a: Skin, d: Dials, b: Skin | null = null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: a.map, normalMap: a.normal, normalMapType: THREE.ObjectSpaceNormalMap, roughnessMap: a.orm, roughness: 1, metalness: 0 }); m.name = b ? 'face_two' : 'face_one';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uFade: d.fade, uTurn: d.turn, uTick: d.tick }, b ? { mapB: { value: b.map }, norB: { value: b.normal }, ormB: { value: b.orm } } : {});
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uFade, uTurn, uTick;${b ? ' uniform sampler2D mapB, norB, ormB;' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', b ? `${SNOW} ${TURN} diffuseColor *= mix( texture2D( map, vMapUv ), texture2D( mapB, vMapUv ), turnAt );` : `${SNOW}\n#include <map_fragment>`);
    if (b) s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( texture2D( roughnessMap, vMapUv ).g, texture2D( ormB, vMapUv ).g, turnAt );')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( normalMatrix * ( mix( texture2D( normalMap, vMapUv ).xyz, texture2D( norB, vMapUv ).xyz, turnAt ) * 2.0 - 1.0 ) );');
  };
  m.customProgramCacheKey = () => m.name; return m;
}
/** A face, ready to be hung on a head bone. `scale` = how much larger than a man's. */
export function face(c: Clay, near: boolean, m: THREE.Material, scale: number): THREE.Mesh {
  const f = new THREE.Mesh(near ? c.near : c.far, m); f.name = 'face'; f.scale.setScalar(c.size * scale); f.castShadow = !near; f.receiveShadow = !near; f.updateMorphTargets(); return f;
}
export const mouth = (f: THREE.Mesh, open: number) => { f.morphTargetInfluences![0] = open; };

// ---------- bodies ----------
export const KIND = { cloth: 0, apron: 1, leather: 2, rust: 3, steel: 4, skin: 5, nail: 6, void: 7 } as const;
const BODY_V = /* glsl */`attribute vec4 _paint; attribute vec4 _finish; uniform float uSize; varying vec3 vRest; varying vec3 vRestN; varying vec4 vPaint; varying vec3 vFin;`;
const BODY_F = /* glsl */`varying vec3 vRest; varying vec3 vRestN; varying vec4 vPaint; varying vec3 vFin; uniform float uFade, uTick; float bRough, bMetal; vec3 bBump;
float h3( vec3 p ) { p = fract( p * 0.3183099 + vec3( 0.71, 0.113, 0.419 ) ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
/** Height in w, its slope in xyz. */
vec4 hills( vec3 x ) {
  vec3 i = floor( x ), f = fract( x ), u = f * f * ( 3.0 - 2.0 * f ), du = 6.0 * f * ( 1.0 - f );
  float a = h3( i ), b = h3( i + vec3( 1, 0, 0 ) ), c = h3( i + vec3( 0, 1, 0 ) ), d = h3( i + vec3( 1, 1, 0 ) ), e = h3( i + vec3( 0, 0, 1 ) ), g = h3( i + vec3( 1, 0, 1 ) ), h = h3( i + vec3( 0, 1, 1 ) ), j = h3( i + vec3( 1, 1, 1 ) );
  float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g, k7 = - a + b + c - d + e - g - h + j;
  return vec4( du * ( vec3( k1, k2, k3 ) + u.yzx * vec3( k4, k5, k6 ) + u.zxy * vec3( k6, k4, k5 ) + k7 * u.yzx * u.zxy ), a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z );
}
vec3 surface() {
  vec3 c = vPaint.rgb * vPaint.rgb, p = vRest; int k = int( vFin.z * 255.0 + 0.5 ); bRough = vPaint.a; bMetal = vFin.x; bBump = vec3( 0.0 ); if ( k == 7 ) { bRough = 1.0; return vec3( 0.0 ); }
  vec4 a = hills( p * 7.0 ), b = hills( p * 41.0 ), f = hills( p * 190.0 ); float open = vFin.y;
  if ( k == 0 ) { float px = max( length( dFdx( p ) ), length( dFdy( p ) ) ), nap = ( f.w - 0.5 ) * ( 1.0 - smoothstep( 0.0012, 0.0045, px ) ); c *= ( 0.55 + 0.6 * a.w ) * ( 0.75 + 0.45 * b.w ) * ( 1.0 + 0.35 * nap ); // no threads: anything regular turns into stripes on a screen
    c += vec3( 0.012, 0.011, 0.010 ) * smoothstep( 0.55, 0.9, b.w * 0.5 + a.w * 0.5 ); bBump = a.xyz * 0.10 + b.xyz * 0.20 + f.xyz * 0.10; bRough = 0.95; }
  else if ( k == 1 ) { // canvas that has been wiped, never washed
    float run = hills( vec3( p.x * 16.0, p.y * 1.3, p.z * 16.0 ) ).w, old = smoothstep( 0.42, 0.62, a.w * 0.65 + run * 0.40 - 0.10 * abs( p.x ) ), wet = smoothstep( 0.60, 0.72, run * 0.55 + a.w * 0.42 + 0.10 * smoothstep( 1.7, 1.2, p.y ) );
    c *= ( 0.55 + 0.5 * b.w ) * mix( vec3( 1.0 ), vec3( 0.78, 0.66, 0.46 ), a.w ); c = mix( c, vec3( 0.085, 0.030, 0.017 ) * ( 0.6 + 0.7 * b.w ), old * 0.85 ); c = mix( c, vec3( 0.060, 0.006, 0.005 ), wet ); bBump = a.xyz * 0.12 + b.xyz * 0.13 * ( 1.0 - wet ) + f.xyz * 0.05; bRough = mix( 0.62 + 0.2 * b.w, 0.17, wet );
  } else if ( k == 2 ) { float scuff = smoothstep( 0.55, 0.8, b.w * 0.6 + a.w * 0.45 ); c = c * ( 0.55 + 0.8 * a.w ) + vec3( 0.055, 0.043, 0.032 ) * scuff; bBump = b.xyz * 0.16 + f.xyz * 0.16; bRough = 0.40 + 0.40 * scuff; }
  else if ( k == 3 ) { float flake = smoothstep( 0.38, 0.60, a.w * 0.45 + b.w * 0.55 ), bare = smoothstep( 0.70, 0.82, b.w * 0.55 + a.w * 0.5 ); c = mix( c * vec3( 0.38, 0.34, 0.40 ), c * vec3( 1.75, 1.25, 0.85 ), flake ) * ( 0.6 + 0.8 * f.w ); c = mix( c, vec3( 0.26, 0.24, 0.22 ), bare * 0.7 ); bBump = b.xyz * 0.32 + f.xyz * 0.30; bRough = mix( 0.92, 0.36, bare ); bMetal = mix( 0.25, 0.75, bare ); }
  else if ( k == 4 ) { float spot = smoothstep( 0.52, 0.70, a.w * 0.5 + b.w * 0.5 ); c = mix( c * ( 0.6 + 0.6 * hills( p * vec3( 220.0, 14.0, 14.0 ) ).w ), vec3( 0.11, 0.045, 0.02 ), spot ); bBump = f.xyz * 0.06 + b.xyz * 0.2 * spot; bRough = mix( bRough, 0.9, spot ); bMetal = mix( 0.6, 0.1, spot ); }
  else if ( k == 5 ) { float vein = 1.0 - smoothstep( 0.0, 0.07, abs( hills( p * 19.0 ).w - 0.5 ) ); c *= ( 0.62 + 0.55 * a.w ) * ( 0.82 + 0.3 * b.w ); c *= mix( vec3( 1.0 ), vec3( 0.55, 0.48, 0.60 ), vein * 0.55 ); bBump = b.xyz * 0.10 + f.xyz * 0.12; bRough = 0.46 + 0.2 * b.w; }
  return c * mix( 0.16, 1.0, open );
}`;
/** Everything that is not a face: one program for all three. size = metres per unit of the file. */
export function bodyMaterial(d: Dials, size: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, side: THREE.DoubleSide }); m.name = 'haunter_body';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uFade: d.fade, uTick: d.tick, uSize: { value: size } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${BODY_V}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position * uSize; vRestN = normal; vPaint = _paint; vFin = _finish.xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${BODY_F}`).replace('#include <map_fragment>', `${SNOW} diffuseColor.rgb = surface();`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( bRough, 0.05, 1.0 );').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = bMetal;')
      // The slope is known where the thing was made, not where the bone has turned it: the way from there to here is read off the picture.
      .replace('#include <normal_fragment_maps>', `{ vec3 rn = normalize( vRestN ), gx = dFdx( vRest ), gy = dFdy( vRest ), sx = dFdx( - vViewPosition ), sy = dFdy( - vViewPosition ); vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx ); float det = dot( sx, r1 ); vec3 g = sign( det ) * ( dot( bBump, gx ) * r1 + dot( bBump, gy ) * r2 ); normal = normalize( abs( det ) * normal - g * faceDirection ); }`);
  };
  m.customProgramCacheKey = () => m.name; return m;
}

/** A body and its bones by name. Limbs hang along -Y; a negative turn about X swings them forward. */
export class Puppet {
  readonly bones = new Map<string, THREE.Object3D>(); private rest = new Map<string, THREE.Vector3>();
  constructor(readonly root: THREE.Object3D) { root.traverse(o => { if ((o as THREE.Bone).isBone) { this.bones.set(o.name, o); this.rest.set(o.name, o.position.clone()); } }); }
  bone(n: string) { return this.bones.get(n)!; }
  turn(n: string, x = 0, y = 0, z = 0) { this.bones.get(n)!.rotation.set(x, y, z); }
  /** Metres away from where the bone was made. */
  shift(n: string, x = 0, y = 0, z = 0) { const r = this.rest.get(n)!; this.bones.get(n)!.position.set(r.x + x, r.y + y, r.z + z); }
}
/** Every skinned mesh under `o` gets this material, its shadow, and a ball to be culled by (worked out from the bones it would cost more than it saves). */
export function clothe(o: THREE.Object3D, m: THREE.Material, high: number, shadow: boolean): void {
  o.traverse(c => { const s = c as THREE.SkinnedMesh; if (!s.isSkinnedMesh) return; s.material = m; s.castShadow = s.receiveShadow = shadow; s.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, high / 2, 0), high * 1.1); });
}
export const sizeOf = (o: THREE.Object3D): number => { let v = 1; o.traverse(c => { const s = c as THREE.SkinnedMesh; if (s.isSkinnedMesh) v = s.skeleton.boneInverses[0].elements[0]; }); return v; };
export const smooth = (x: number, a = 0, b = 1): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Always the same number between 0 and 1 for the same n. */
export const dice = (n: number): number => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// ---------- in front of the lens ----------
/** Built this much too large and as much too far away: the same picture, and the lamp under the chin has room to stand before the face. */
export const BIG = 2.4;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _m = new THREE.Matrix4(), DOWN = new THREE.Vector3(0, -1, 0);
/** What `close()` leaves in userData. nose = the bridge of it, as the head bone sees it. */
export interface Near { puppet: Puppet; face: THREE.Mesh; dials: Dials; nose: THREE.Vector3; sparks?: THREE.Points }
export class Stage {
  /** Turn and move this for the whole of it; what is in it counts in metres before the lens. */
  readonly root = new THREE.Group(); readonly near: Near;
  constructor(readonly it: THREE.Object3D) { this.near = it.userData as Near; this.root.scale.setScalar(BIG); this.root.add(it); }
  /** Last thing of a pose (size = how much larger than in the world: a face that has to fill the picture): moves the whole of it so that the bridge of the nose is exactly there, whatever the spine is doing. */
  put(x: number, y: number, z: number, size = 1): void {
    this.it.scale.setScalar(size); this.it.position.set(0, 0, 0); this.root.updateMatrixWorld(true); this.at('head', this.near.nose); this.it.position.set(x - _a.x, y - _a.y, z - _a.z); this.it.updateMatrixWorld(true);
  }
  private at(bone: string, p: THREE.Vector3) { return this.root.worldToLocal(this.near.puppet.bone(bone).localToWorld(_a.copy(p))); }
  /** After `put`: this hand goes there (metres before the lens), fingers and palm the way (x, y, z) turns them, the elbow out to the side. */
  reach(s: 'l' | 'r', x: number, y: number, z: number, rx: number, ry: number, rz: number, elbow = 0.5): void {
    const p = this.near.puppet, up = p.bone(`upperArm_${s}`), low = p.bone(`forearm_${s}`), hand = p.bone(`hand_${s}`), e = s === 'l' ? 1 : -1, l1 = low.position.length(), l2 = hand.position.length();
    const to = up.parent!.worldToLocal(this.root.localToWorld(_a.set(x, y, z))).sub(up.position), d = Math.min(to.length(), (l1 + l2) * 0.995), dir = to.normalize(), bend = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    const side = _b.set(e * elbow, -0.6, -0.25).addScaledVector(dir, -_b.dot(dir)).normalize(), knee = _c.copy(dir).multiplyScalar(Math.cos(bend)).addScaledVector(side, Math.sin(bend)); up.quaternion.setFromUnitVectors(DOWN, knee);
    const rest = dir.multiplyScalar(d).addScaledVector(knee, -l1).normalize().applyQuaternion(_q.copy(up.quaternion).invert()); low.quaternion.setFromUnitVectors(DOWN, rest); low.updateWorldMatrix(true, false);
    _r.setFromRotationMatrix(_m.extractRotation(low.matrixWorld)); hand.quaternion.copy(_r.invert()).multiply(_q.setFromRotationMatrix(_m.extractRotation(this.root.matrixWorld))).multiply(_r.setFromEuler(_e.set(rx, ry, rz)));
  }
}
const _e = new THREE.Euler();
