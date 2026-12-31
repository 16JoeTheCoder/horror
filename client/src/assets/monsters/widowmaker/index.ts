// The Widowmaker: 4.2 m of dead tree. One narrow trunk flaring into roots, a forked crown of bare broken branches of uneven
// length, a bark knot low on the trunk. Bark is the scanned pine the forest uses, so at rest and by torch it is one more
// tree. Behind the knot: the hollow and the sideways face, cut along the lip line, eyes of its own that turn to you before
// the mouth opens. Only when it moves do the roots stride and the broken branch tips unfold into twig fingers. Shot, it
// burns and splits down the seam of the trunk.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ArchetypeBody, ArchetypeModel, BodyCtx } from '../../../horror/types';
import type { MonsterPose } from '../../../net/MonsterPose';
import { type Dials, type Near, Puppet, clothe, dials, dice, faceMaterial, mix, mouth, scene, sizeOf, skin, smooth } from '../hollow/kit';
import bodyUrl from './body.glb?url';
import faceUrl from './face.glb?url';
import colUrl from './a_col.webp?url';
import norUrl from './a_nor.webp?url';
import ormUrl from './a_orm.webp?url';

const HIGH = 4.22, EMBERS = 52;
/** The face hangs on the head bone this far forward, this large, and on its side: brow to +X, jaw to -X. */
const FACE_SCALE = 1.30, FACE_Z = 0.055, FACE_TILT = -Math.PI / 2;
const LID_OPEN = 2.90, HAND_FOLD = -2.55;
/** The four held pictures of one step (state_t / 0.35 s): [thigh_l, shin_l, thigh_r, shin_r, spine, spine_02, upperArm_l, upperArm_r, dip, yaw]. */
const STEP: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0.06, 0.06, 0, 0, 0, 0],
  [-1.05, 0.42, 0.16, 0.10, 0.16, 0.14, 0.20, -0.18, 0.02, 0.10],
  [-0.62, 0.18, 0.26, 0.20, 0.24, 0.18, -0.14, 0.18, -0.02, -0.08],
  [0.12, 0.05, -0.12, 0.12, 0.12, 0.08, 0.06, 0.04, -0.06, 0.04],
];

// ---------- the body's one material: scanned pine bark, wet hide, eyes, void ----------
const SCANS = '/assets/world/scans/';
type BarkMaps = { a: THREE.Texture; n: THREE.Texture; r: THREE.Texture };
async function barkMaps(): Promise<BarkMaps> {
  // A missing bark file is an error on the console, never a silent flat colour: the body must wear the forest's own scan.
  const load = async (file: string, srgb: boolean) => new Promise<THREE.Texture>((res, rej) => new THREE.TextureLoader().load(SCANS + file, t => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; res(t); }, undefined, e => { console.error('Widowmaker: missing bark scan ' + file, e); rej(e); }));
  const [a, n, r] = await Promise.all([load('bark_ta.webp', true), load('bark_tn.webp', false), load('bark_tr.webp', false)]); return { a, n, r };
}
const BODY_F = /* glsl */`
varying vec3 vRest; varying vec3 vRestN; varying vec4 vPaint; varying vec3 vFin; varying vec2 vBarkUv;
uniform sampler2D barkA, barkN, barkR;
float bRough; vec3 bBump;
float h3( vec3 p ) { p = fract( p * 0.3183099 + vec3( 0.71, 0.113, 0.419 ) ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
vec4 hills( vec3 x ) {
  vec3 i = floor( x ), f = fract( x ), u = f * f * ( 3.0 - 2.0 * f ), du = 6.0 * f * ( 1.0 - f );
  float a = h3( i ), b = h3( i + vec3( 1, 0, 0 ) ), c = h3( i + vec3( 0, 1, 0 ) ), d = h3( i + vec3( 1, 1, 0 ) ), e = h3( i + vec3( 0, 0, 1 ) ), g = h3( i + vec3( 1, 0, 1 ) ), h = h3( i + vec3( 0, 1, 1 ) ), j = h3( i + vec3( 1, 1, 1 ) );
  float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g, k7 = - a + b + c - d + e - g - h + j;
  return vec4( du * ( vec3( k1, k2, k3 ) + u.yzx * vec3( k4, k5, k6 ) + u.zxy * vec3( k6, k4, k5 ) + k7 * u.yzx * u.zxy ), a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z );
}
void surface( out vec3 alb ) {
  vec3 c = vPaint.rgb * vPaint.rgb, p = vRest; int k = int( vFin.z * 255.0 + 0.5 ); bRough = vPaint.a; bBump = vec3( 0.0 );
  if ( k == 7 ) { alb = vec3( 0.0 ); bRough = 1.0; return; }
  if ( k == 0 ) { // bark: the same scan the pines round it are drawn with, one shade under them, creases darker
    alb = texture2D( barkA, vBarkUv ).rgb * vec3( 0.90, 0.95, 1.02 ) * ( 0.34 + 0.60 * vFin.y ) * 0.135 + vec3( 0.001, 0.0015, 0.001 ) * smoothstep( 0.55, 0.9, hills( p * 9.0 ).w );
    bRough = clamp( 0.70 + 0.35 * texture2D( barkR, vBarkUv ).g, 0.3, 1.0 ); return;
  }
  if ( k == 5 ) { // wet hide stretched over the timber: veins, mottle, shine
    vec4 a = hills( p * 7.0 ), b = hills( p * 41.0 );
    float vein = 1.0 - smoothstep( 0.0, 0.07, abs( hills( p * 19.0 ).w - 0.5 ) );
    c *= ( 0.62 + 0.55 * a.w ) * ( 0.82 + 0.3 * b.w ); c *= mix( vec3( 1.0 ), vec3( 0.55, 0.48, 0.60 ), vein * 0.55 );
    alb = c; bRough = 0.36 + 0.22 * b.w; return;
  }
  if ( k == 6 ) { // eyes and iris: pale and cloudy, a few red threads through the white
    vec4 a = hills( p * 26.0 );
    c *= 0.80 + 0.38 * a.w; float vein = 1.0 - smoothstep( 0.0, 0.06, abs( hills( p * 15.0 + 3.0 ).w - 0.5 ) );
    alb = mix( c, vec3( 0.30, 0.06, 0.05 ), vein * 0.40 * smoothstep( 0.8, 1.6, dot( vPaint.rgb, vec3( 1.0 ) ) ) ); bRough = vPaint.a; return;
  }
  alb = c; bRough = vPaint.a;
}`;
/** One material for the whole tree: scanned bark where the finish says cloth, hide where it says skin, eyes where nail. */
function treeMaterial(d: Dials, size: number, bark: BarkMaps): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 }); m.name = 'widowmaker_tree';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uSize: { value: size }, barkA: { value: bark.a }, barkN: { value: bark.n }, barkR: { value: bark.r } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 _paint; attribute vec4 _finish; uniform float uSize; varying vec3 vRest; varying vec3 vRestN; varying vec4 vPaint; varying vec3 vFin; varying vec2 vBarkUv;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position * uSize; vRestN = normal; vPaint = _paint; vFin = _finish.xyz; vBarkUv = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${BODY_F}`)
      .replace('#include <map_fragment>', 'vec3 bkAlb; surface( bkAlb ); diffuseColor.rgb *= bkAlb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( bRough, 0.06, 1.0 );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      // Bark normal from the scan, in the tangent frame the UV coordinates and the screen's own slopes give.
      .replace('#include <normal_fragment_maps>', `if ( int( vFin.z * 255.0 + 0.5 ) == 0 ) { vec3 dp1 = dFdx( - vViewPosition ), dp2 = dFdy( - vViewPosition ); vec2 du1 = dFdx( vBarkUv ), du2 = dFdy( vBarkUv ); vec3 dp2perp = cross( dp2, normal ), dp1perp = cross( normal, dp1 ); vec3 T = dp2perp * du1.x + dp1perp * du2.x, B = dp2perp * du1.y + dp1perp * du2.y; float invmax = inversesqrt( max( dot( T, T ), dot( B, B ) ) ); vec3 tn = texture2D( barkN, vBarkUv ).xyz * 2.0 - 1.0; normal = normalize( mat3( T * invmax, B * invmax, normal ) * tn ); }`);
  };
  m.customProgramCacheKey = () => m.name; return m;
}

// ---------- embers ----------
function embers(n: number, px: number): THREE.Points {
  const g = new THREE.BufferGeometry(), at = new THREE.BufferAttribute(new Float32Array(n * 3), 3), col = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
  at.setUsage(THREE.DynamicDrawUsage); col.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', at); g.setAttribute('color', col); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.8, 0), 4.5);
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size: px, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); p.name = 'embers'; p.frustumCulled = false; return p;
}
/** Colour of a splitting fibre `t` 0..1 into its burning, times how bright. */
export function ember(c: THREE.BufferAttribute, i: number, t: number, v: number): void { const k = v * (1 - t * t); c.setXYZ(i, 1.9 * k, 1.05 * k * (1 - 0.4 * t), 0.50 * k * (1 - t) * (1 - t)); }

/** Turns both eyes (their bones' rest look direction is +Z, out of the face) towards a world point, within what lids allow. */
const _h = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);
function aimEyes(p: Puppet, head: THREE.Object3D, target: THREE.Vector3, rate: number, t: number, saccade: number): void {
  _h.copy(target); head.worldToLocal(_h);
  for (const n of ['head_eye_l', 'head_eye_r']) {
    const eye = p.bone(n); _d.copy(_h).sub(eye.position); const len = _d.length() || 1;
    let yaw = Math.atan2(_d.x, _d.z), pitch = Math.asin(Math.max(-1, Math.min(1, _d.y / len)));
    yaw = Math.max(-0.62, Math.min(0.62, yaw)) + saccade * 0.055 * Math.sin(t * 9.1 + (n === 'head_eye_l' ? 0 : 0.7)); pitch = Math.max(-0.42, Math.min(0.42, pitch)) + saccade * 0.04 * Math.sin(t * 7.3 + 1);
    _d.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); _q.setFromUnitVectors(_z, _d); eye.quaternion.slerp(_q, rate);
  }
}

export async function load(): Promise<ArchetypeModel> {
  const bark = await barkMaps();
  const [src, look, gltf] = await Promise.all([scene(bodyUrl), skin(colUrl, norUrl, ormUrl), new GLTFLoader().loadAsync(faceUrl)]), size = sizeOf(src);
  // The atlas is written with v = 0 in its first row, the shared loader turns pictures over: turn these back.
  for (const t of [look.map, look.normal, look.orm]) { t.flipY = false; t.needsUpdate = true; }
  const faceGeo = (gltf.scene.getObjectByName('face') as THREE.Mesh).geometry; faceGeo.morphTargetsRelative = true;
  const make = (near: boolean) => {
    const d = dials(), body = SkeletonUtils.clone(src), p = new Puppet(body), m = treeMaterial(d, size, bark), fm = faceMaterial(look, d);
    // double-sided: the mouth sac and the raw edges behind the lips are looked into from the front; its own program name
    fm.side = THREE.DoubleSide; fm.name = 'face_wide';
    const f = new THREE.Mesh(faceGeo, fm); f.name = 'face'; f.scale.setScalar(FACE_SCALE); f.position.set(0, 0, FACE_Z); f.rotation.z = FACE_TILT; f.castShadow = !near; f.receiveShadow = !near; f.updateMorphTargets();
    p.bone('head').add(f); clothe(body, m, HIGH, !near); return { d, body, p, m, fm, f };
  };
  return {
    body(): ArchetypeBody {
      const { body, p, m, fm, f } = make(false), root = new THREE.Group(), jaw = new THREE.Object3D(), fly = embers(EMBERS, 0.036); root.add(body, fly);
      jaw.position.set(0, 0.03, FACE_Z + 0.14); p.bone('head').add(jaw);
      const at = fly.geometry.attributes.position as THREE.BufferAttribute, col = fly.geometry.attributes.color as THREE.BufferAttribute, vel = new Float32Array(EMBERS * 3), age = new Float32Array(EMBERS).fill(9);
      let id = 0, fold = 0, burn = 0, open = 0, stepW = 0, split = 0, lid = 0, next = 0;
      return {
        root, mouth: jaw,
        update(pose: MonsterPose, ctx: BodyCtx) {
          const dt = Math.min(0.1, ctx.dt), s = pose.state, ease = (r: number) => 1 - Math.exp(-r * dt), fresh = id !== pose.id, t = ctx.time + pose.id * 1.7;
          if (fresh) { id = pose.id; fold = burn = open = stepW = split = lid = 0; age.fill(9); col.setXYZ(0, 0, 0, 0); }
          const hunts = s === 'grab' || s === 'attack', wind = s === 'windup';
          // The cage folds over you in half a second; the bark knot splits first, then the face, then the jaw.
          const wantFold = hunts ? 1 : wind ? 0.88 * smooth(pose.state_t, 0, 0.5) : 0; fold += (wantFold - fold) * ease(wind || hunts ? 18 : 9);
          const wantLid = hunts || s === 'recoil' ? 1 : wind ? smooth(pose.state_t, 0.0, 0.34) : 0; lid += (wantLid - lid) * ease(wind ? 26 : hunts ? 16 : 10);
          // The fire takes it from the seam outward.
          const wantBurn = s === 'recoil' ? 1 : 0; burn += (wantBurn - burn) * ease(wantBurn ? 16 : 3);
          if (s === 'recoil') split = Math.max(split, smooth(pose.state_t, 0.03, 0.40)); else split += (0 - split) * ease(2.5);
          const live = burn * (ctx.gentle ? 0.35 : 1), shiver = live * (0.6 * Math.sin(t * 47) + 0.4 * Math.sin(t * 83 + 1.3));
          const stepping = s === 'chase'; stepW += ((stepping ? 1 : 0) - stepW) * ease(stepping ? 55 : 15);
          const st = STEP[Math.min(3, Math.floor(Math.min(0.999, Math.max(0, pose.state_t / 0.35)) * 4))], w = stepW;
          // One branch creaks now and then, and that is all the motion in a tree.
          const still = s === 'stalk' || s === 'idle' ? Math.max(0, 1 - stepW - fold - burn - lid) : 0, cyc = Math.floor(t / 5.7), cu = t - cyc * 5.7, creak = cu < 0.55 ? Math.sin(cu / 0.55 * Math.PI) : 0, ck = creak * still, branch = ((cyc % 3) + 3) % 3;
          const F = fold, B = burn, SP = split, G = F * (0.55 + 0.45 * F);
          p.turn('hips', 0.04 * w + 0.05 * G - 0.10 * B, 0.14 * w * st[9], 0.03 * w * st[9]);
          p.shift('hips', 0, -0.05 * G - 0.025 * Math.abs(st[8]) * w - 0.10 * B, 0.04 * G);
          p.turn('spine', 0.05 + st[4] * w + 0.56 * G - 0.30 * B + 0.05 * shiver, 0.06 * G, 0.07 * shiver + 0.02 * ck * (branch === 0 ? 1 : 0));
          p.turn('spine_02', 0.05 + st[5] * w + 0.52 * G - 0.42 * B - 0.07 * shiver, -0.10 * G, 0.09 * shiver + 0.10 * Math.sin(t * 31) * F * (ctx.gentle ? 0.3 : 1));
          p.turn('spine_r', -0.10 * G - 0.26 * SP, -0.62 * SP + 0.04 * SP * Math.sin(t * 61), -0.16 * SP + 0.03 * SP * Math.sin(t * 47 + 0.6));
          // head: looks up out of the hollow as the trunk folds; the face is on its side already
          p.turn('head', -0.62 * G - 0.50 * B + 0.06 * B * Math.sin(t * 71), 0.10 * Math.sin(t * 0.23) * still + 0.10 * G + 0.05 * B * Math.sin(t * 53), 0.14 * G + 0.05 * shiver + 0.10 * SP * Math.sin(t * 39));
          // the knot opens on its side hinges
          p.turn('head_lid_l', 0, LID_OPEN * lid + 0.05 * shiver, 0.06 * lid); p.turn('head_lid_r', 0, -LID_OPEN * lid - 0.05 * shiver, -0.06 * lid);
          for (const [k, e] of [['l', 1], ['r', -1]] as const) {
            const da = k === 'l' ? st[6] : st[7];
            // Arms: bare branches up and out; in the cage they come forward and down, the broken tips unfold into fingers.
            p.turn(`upperArm_${k}`, da * w + (k === 'l' ? 1.30 : 1.40) * G - 0.55 * B + 0.10 * shiver * e, 0, e * (0.05 + 0.40 * G - 0.50 * B) + 0.05 * shiver);
            p.turn(`forearm_${k}`, (k === 'l' ? 0.58 : 0.66) * G + 0.55 * B + 0.14 * shiver * e, 0, e * (-0.34 * G + 0.36 * B));
            p.turn(`forearm_${k}_2`, (k === 'l' ? 0.74 : 0.62) * G - 0.70 * B + 0.12 * shiver * e, 0, e * (-0.28 * G + 0.25 * B));
            // fingers: folded away along the branch at rest (a blunt broken end), splayed in the grab
            const fo = Math.min(1, Math.max(G, B * 0.8));
            p.turn(`hand_${k}`, mix(HAND_FOLD, 0.42, fo) + 0.10 * shiver * e, e * 0.10 * fo, e * 0.38 * fo + 0.04 * ck * (branch === 1 ? 1 : 0));
            if (ck > 0.001 && branch === 1) p.turn('forearm_r_2', p.bone('forearm_r_2').rotation.x + 0.03 * ck, 0, -0.03 * ck);
            // Legs: the root bundles are flush in the flare at rest; they tear out for a step, brace, then buckle.
            const th = k === 'l' ? st[0] : st[2], sh = k === 'l' ? st[1] : st[3];
            p.turn(`thigh_${k}`, th * w - 0.14 * G - 0.20 * B + (k === 'l' ? 0.08 : 0.05) * G, 0, e * (0.05 * G + 0.10 * B));
            p.turn(`shin_${k}`, sh * w + 0.20 * G + 0.30 * B, 0, 0);
          }
          // eyes: they find the player as the knot opens, before the mouth does
          root.updateMatrixWorld(true);
          const looking = Math.max(lid, (still > 0.5 && ctx.eye.distanceTo(root.position) < 9) ? 0.55 : 0);
          if (looking > 0.05) aimEyes(p, p.bone('head'), ctx.eye, 1 - Math.exp(-dt * (wind ? 26 : hunts ? 20 : 9)), t, still);
          else for (const n of ['head_eye_l', 'head_eye_r']) p.bone(n).quaternion.slerp(_q.identity(), 1 - Math.exp(-dt * 6));
          const wantOpen = s === 'recoil' ? 1 : hunts ? 1 : wind ? smooth(pose.state_t, 0.22, 0.5) * 0.95 : 0;
          open += (Math.max(wantOpen, pose.voice) - open) * ease(14); mouth(f, Math.min(1, open * (1 + 0.04 * Math.sin(t * 61))));
          // Embers out of the split: each has its own second, so any frame can be looked at alone.
          fly.visible = burn > 0.02; if (fly.visible) {
            next -= dt * 60 * burn;
            for (let i = 0; i < EMBERS; i++) {
              age[i] += dt * (0.8 + 0.6 * dice(i * 3.1));
              if (age[i] >= 1) {
                if (next < 0 && burn > 0.15) { next++; const q = dice(i + t * 0.13), z0 = 0.10 + 0.14 * Math.sin(q * 9.1), a = Math.random() * 6.283, b = 0.5 + Math.random() * 1.9; age[i] = 0; at.setXYZ(i, 0.04 + 0.05 * (Math.random() - 0.5), 0.65 + 1.85 * q, z0); vel[i * 3] = Math.cos(a) * b; vel[i * 3 + 1] = 0.7 + Math.random() * 2.3; vel[i * 3 + 2] = Math.abs(Math.sin(a)) * b * 0.8 + 0.3; }
                else { col.setXYZ(i, 0, 0, 0); continue; }
              }
              vel[i * 3 + 1] -= 2.6 * dt; at.setXYZ(i, at.getX(i) + vel[i * 3] * dt, Math.max(0.02, at.getY(i) + vel[i * 3 + 1] * dt), at.getZ(i) + vel[i * 3 + 2] * dt); ember(col, i, age[i], (0.55 + 0.45 * burn) * (0.6 + 0.4 * dice(i * 7.3)));
            }
            at.needsUpdate = col.needsUpdate = true;
          } else if (age[0] < 9) { age.fill(9); for (let i = 0; i < EMBERS; i++) col.setXYZ(i, 0, 0, 0); col.needsUpdate = true; }
        },
        dispose() { m.dispose(); fm.dispose(); fly.geometry.dispose(); (fly.material as THREE.Material).dispose(); },
      };
    },
    close() { return closeRig(faceGeo, look, bark); },
  };
}

// ---------- the close-up: upright face in a dark hood, eyes of its own, two long hands that grip the picture ----------
/** Face-local eye centres, metres (shared with tools/sculta/haunters/widowmaker_face.py). */
const EX = 0.0315, EY = 0.0070, EYE_Z = 0.0635, ERAD = 0.0172;
const EL = new THREE.Vector3(EX, EY, EYE_Z), ERV = new THREE.Vector3(-EX, EY - 0.0015, EYE_Z - 0.003);
const NOSE_U = new THREE.Vector3(0, -0.020, 0.100);
export interface WidowClose extends Near { hood: THREE.Mesh; eyeL: THREE.Group; eyeR: THREE.Group; handL: THREE.Group; handR: THREE.Group }

/** Dark cowl around the face: an oval opening just inside the face's rim, widening and falling back into shadow. */
function buildHood(): THREE.BufferGeometry {
  const NU = 40, NV = 9, pos: number[] = [], idx: number[] = [];
  for (let j = 0; j < NV; j++) { const v = j / (NV - 1); for (let i = 0; i < NU; i++) {
    const a = i / NU * Math.PI * 2, fold = 1 + 0.10 * Math.sin(3 * a + 1.2) * v + 0.05 * Math.sin(7 * a + v * 4) * v;
    const rx = mix(0.089, 0.64, Math.pow(v, 0.85)) * fold, ry = mix(0.133, 0.72, Math.pow(v, 0.85)) * fold;
    pos.push(Math.cos(a) * rx, -0.004 + Math.sin(a) * ry, 0.076 - 0.46 * Math.pow(v, 1.15) - 0.02 * Math.sin(5 * a + 2) * v);
  } }
  for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU; i++) { const a = j * NU + i, b = j * NU + (i + 1) % NU, c = b + NU, d = a + NU; idx.push(a, b, c, a, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** One eye: wet pale sclera, cloudy threads, a grey-green iris and a small dark pupil facing +Z. Drawn once on a canvas. */
function eyeTexture(): THREE.Texture {
  const W = 256, H = 128, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d')!;
  c.fillStyle = 'rgb(188,182,158)'; c.fillRect(0, 0, W, H);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 170; i++) { const x = rnd() * W, y = rnd() * H, r = 4 + rnd() * 16, g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rnd() > 0.5 ? 'rgba(212,202,168,0.20)' : 'rgba(132,118,98,0.20)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
  for (let i = 0; i < 28; i++) { c.strokeStyle = `rgba(${Math.round(112 + rnd() * 50)}, ${Math.round(34 + rnd() * 20)}, ${Math.round(28 + rnd() * 16)}, ${(0.20 + rnd() * 0.25).toFixed(2)})`; c.lineWidth = 0.8 + rnd() * 1.2; c.beginPath(); const x0 = rnd() < 0.5 ? 0 : W, y0 = rnd() * H; c.moveTo(x0, y0); c.bezierCurveTo(x0 + (rnd() - 0.5) * 90, y0 + (rnd() - 0.5) * 40, W * 0.5 + (rnd() - 0.5) * 60, y0 + (rnd() - 0.5) * 30, W * 0.5 + (rnd() - 0.5) * 36, H * 0.5 + (rnd() - 0.5) * 26); c.stroke(); }
  const cx = W * 0.25, cy = H * 0.5, ir = H * 0.235, ig = c.createRadialGradient(cx, cy, ir * 0.3, cx, cy, ir);
  ig.addColorStop(0, 'rgb(124,138,130)'); ig.addColorStop(0.55, 'rgb(86,104,106)'); ig.addColorStop(0.85, 'rgb(50,64,68)'); ig.addColorStop(1, 'rgb(16,20,22)');
  c.fillStyle = ig; c.beginPath(); c.arc(cx, cy, ir, 0, Math.PI * 2); c.fill();
  for (let i = 0; i < 70; i++) { const a = rnd() * Math.PI * 2; c.strokeStyle = rnd() > 0.5 ? 'rgba(150,164,150,0.25)' : 'rgba(30,40,46,0.30)'; c.lineWidth = 1; c.beginPath(); c.moveTo(cx + Math.cos(a) * ir * 0.42, cy + Math.sin(a) * ir * 0.42); c.lineTo(cx + Math.cos(a) * ir * 0.95, cy + Math.sin(a) * ir * 0.95); c.stroke(); }
  c.fillStyle = 'rgb(6,6,8)'; c.beginPath(); c.arc(cx, cy, ir * 0.36, 0, Math.PI * 2); c.fill();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}

/** A long twig hand: palm outside the picture, four fingers curving in over its edge (dir +1 = from the left edge). */
function buildHand(mat: THREE.Material, dir: number): THREE.Group {
  const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), parts: THREE.BufferGeometry[] = [];
  const palm = new THREE.SphereGeometry(0.046, 12, 8); palm.scale(1.08, 1.12, 0.60); parts.push(palm);
  for (const [fy, fl, fr] of [[-0.040, 0.185, 0.0150], [-0.014, 0.228, 0.0135], [0.014, 0.218, 0.0125], [0.040, 0.176, 0.0110]] as const) {
    const c = new THREE.CatmullRomCurve3([V3(dir * 0.020, fy, 0.0), V3(dir * fl * 0.45, fy * 1.06 + 0.004, 0.010), V3(dir * fl * 0.80, fy * 1.02 - 0.006, 0.028), V3(dir * fl, fy * 0.96 - 0.016, 0.044)]);
    parts.push(new THREE.TubeGeometry(c, 10, fr, 6, false));
    const tip = new THREE.SphereGeometry(fr * 0.98, 6, 4); tip.translate(dir * fl, fy * 0.96 - 0.016, 0.044); parts.push(tip);
    const knuckle = new THREE.SphereGeometry(fr * 1.28, 6, 4); knuckle.translate(dir * 0.026, fy, 0.002); parts.push(knuckle);
  }
  { const c = new THREE.CatmullRomCurve3([V3(dir * 0.010, -0.040, 0.004), V3(dir * 0.055, -0.070, 0.020), V3(dir * 0.098, -0.080, 0.034)]); parts.push(new THREE.TubeGeometry(c, 7, 0.0140, 6, false)); const t = new THREE.SphereGeometry(0.0138, 6, 4); t.translate(dir * 0.098, -0.080, 0.034); parts.push(t); }
  { const c = new THREE.CatmullRomCurve3([V3(dir * -0.52, -0.02, -0.05), V3(dir * -0.25, -0.012, -0.02), V3(dir * -0.04, 0, 0)]); parts.push(new THREE.TubeGeometry(c, 6, 0.030, 7, false)); }
  const mesh = new THREE.Mesh(mergeGeometries(parts, false)!, mat); mesh.frustumCulled = false; const g = new THREE.Group(); g.add(mesh); return g;
}

function closeRig(faceGeo: THREE.BufferGeometry, look: Awaited<ReturnType<typeof skin>>, _bark: BarkMaps): THREE.Group {
  const d = dials(), fm = faceMaterial(look, d); fm.side = THREE.DoubleSide; fm.name = 'face_wide';
  const it = new THREE.Group(), headBone = new THREE.Bone(); headBone.name = 'head'; it.add(headBone);
  const face = new THREE.Mesh(faceGeo, fm); face.name = 'face'; face.frustumCulled = false; face.updateMorphTargets(); it.add(face);
  const hoodMat = new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.74, metalness: 0, side: THREE.DoubleSide }); hoodMat.name = 'wm_hood';
  const hood = new THREE.Mesh(buildHood(), hoodMat); hood.frustumCulled = false; it.add(hood);
  const back = new THREE.Mesh(new THREE.CircleGeometry(0.26, 20), new THREE.MeshBasicMaterial({ color: 0x020304 })); back.position.set(0, -0.01, -0.07); back.frustumCulled = false; it.add(back);
  const eyeMat = new THREE.MeshStandardMaterial({ map: eyeTexture(), roughness: 0.10, metalness: 0 }); eyeMat.name = 'wm_eye';
  const eyeGeo = new THREE.SphereGeometry(ERAD, 20, 14);
  const mkEye = (name: string, pos: THREE.Vector3) => { const g = new THREE.Group(); g.name = name; g.position.copy(pos); const m = new THREE.Mesh(eyeGeo, eyeMat); m.frustumCulled = false; g.add(m); it.add(g); return g; };
  const eyeL = mkEye('eyeL', EL), eyeR = mkEye('eyeR', ERV);
  const handMat = new THREE.MeshStandardMaterial({ color: 0x140e0a, roughness: 0.64, metalness: 0 }); handMat.name = 'wm_hand';
  const handL = buildHand(handMat, 1), handR = buildHand(handMat, -1); handL.scale.setScalar(1 / 2.4); handR.scale.setScalar(1 / 2.4); handL.visible = handR.visible = false; it.add(handL, handR);
  it.userData = { puppet: new Puppet(it), face, dials: d, nose: NOSE_U.clone(), hood, eyeL, eyeR, handL, handR } satisfies WidowClose;
  return it;
}
