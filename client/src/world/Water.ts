// All water of a map in one mesh: the pools, whose height is one number from the server, the film on the floor of the falls
// and the falls themselves. The surface is cut from the very triangles of the ground, so depth is exact at every shore.
// It costs one draw call and no second look at the scene: what shines on it is the torch, the moon and the haze.
import * as THREE from 'three';
import { waves } from '../textures/generate';
import { roofedLights } from '../textures/triplanar';
import { weather } from '../textures/weather';
import { inRoom, placesOf } from './Places';
import { air } from './Zones';
import { canyonX, FLOOD, HILL, isDam, isHill, outside, type WorldShape } from './terrain';

/** Somebody or something that moves. A MonsterPose is one. */
export interface Body { x: number; y: number; z: number; speed: number }
const RINGS = 8, FILM = 0.045, /** The river below the dam. */ RIVER = -15.2;

const VERT_PARS = /* glsl */`
attribute vec4 aWater; uniform float uLevel, uTime; varying vec4 vWater; varying vec3 vAt;`;
/** aWater: height of the ground below, own level (-99 = the pools'), 1 = under the open sky, 0..1 = down the falls (+1). */
const VERT = /* glsl */`
vWater = aWater; vAt = position;
if ( aWater.w < 0.5 ) { float level = aWater.y < -50.0 ? uLevel : aWater.y; transformed.y = level; vWater.x = level - aWater.x; }
else { transformed.x += 0.05 * sin( uTime * 7.0 + position.y * 3.0 + position.x * 5.0 ); transformed.z += 0.04 * sin( uTime * 9.0 + position.y * 2.3 + position.x * 7.0 ); }
vAt.y = transformed.y;`;
const FRAG_PARS = /* glsl */`
varying vec4 vWater; varying vec3 vAt; uniform sampler2D uWaves; uniform float uTime, uRain, uSky; uniform vec4 uRings[${RINGS}]; uniform vec3 uFoot;
float wetness = 0.0, foam = 0.0;`;
const SURFACE = /* glsl */`
bool falling = vWater.w > 0.5; vec2 slope = vec2( 0.0 ); float depth = vWater.x;
if ( ! falling ) {
  if ( depth < 0.004 ) discard;
  vec3 w1 = texture2D( uWaves, vAt.xz * 0.21 + uTime * vec2( 0.010, 0.006 ) ).xyz, w2 = texture2D( uWaves, vAt.zx * 0.47 - uTime * vec2( 0.013, -0.009 ) ).xyz, w3 = texture2D( uWaves, vAt.xz * 1.7 + uTime * vec2( -0.05, 0.07 ) ).xyz;
  slope = ( w1.xy - 0.5 ) * 0.34 + ( w2.xy - 0.5 ) * 0.22 + ( w3.xy - 0.5 ) * ( 0.05 + 0.40 * uRain * vWater.z ); slope *= smoothstep( 0.0, 0.25, depth ) * 0.8 + 0.2;
  for ( int i = 0; i < ${RINGS}; i ++ ) { vec4 r = uRings[i]; if ( r.z <= 0.0 ) continue; vec2 d = vAt.xz - r.xy; float l = length( d ) + 1e-4, e = r.z * exp( - l * 0.85 ) * smoothstep( 0.0, 0.25, l ); slope += d / l * cos( l * 11.0 - r.w ) * e * 0.55; foam += e * smoothstep( 0.45, 1.0, sin( l * 11.0 - r.w ) ) * 0.30; }
  if ( vWater.y > -50.0 && vWater.y < -10.0 ) slope *= 0.30; // far below: one dark sheet, no glitter
  // Where the falls come down the film boils.
  float splash = uFoot.z > 0.0 ? 1.0 - smoothstep( 0.2, 2.6, distance( vAt.xz, uFoot.xy ) ) : 0.0; if ( splash > 0.0 && vWater.y > -50.0 ) { vec2 c = texture2D( uWaves, vAt.xz * 1.3 + vec2( uTime * 0.6, - uTime * 0.8 ) ).xy; slope += ( c - 0.5 ) * splash * 1.6; foam += splash * smoothstep( 0.52, 0.75, c.x * 0.5 + c.y * 0.5 ) * 0.8; }
  // Scum along the shore, moving with the waves.
  foam += ( 1.0 - smoothstep( 0.02, 0.13, depth + ( w2.z - 0.35 ) * 0.10 ) ) * 0.16;
  wetness = smoothstep( 0.0, 1.5, depth );
  diffuseColor = vec4( mix( vec3( 0.045, 0.050, 0.030 ), vec3( 0.006, 0.010, 0.011 ), wetness ) + vec3( 0.16, 0.17, 0.14 ) * min( foam, 1.0 ), 0.62 * smoothstep( 0.0, 0.25, depth ) + 0.36 * wetness );
} else {
  float across = vWater.y, down = vWater.w - 1.0, t = uTime * 1.5; vec2 s = vec2( across * 2.1, down * 0.75 + t * 0.55 );
  float a = texture2D( uWaves, s * vec2( 1.0, 0.36 ) ).z, b = texture2D( uWaves, s * vec2( 2.7, 0.5 ) + 0.3 ).z, strand = smoothstep( 0.18, 0.55, a * 0.62 + b * 0.58 - 0.10 * abs( across ) );
  slope = ( texture2D( uWaves, s * vec2( 1.4, 0.5 ) ).xy - 0.5 ) * 0.9; foam = strand;
  float edge = 1.0 - smoothstep( 0.62, 1.0, abs( across ) + ( b - 0.35 ) * 0.7 ); diffuseColor = vec4( vec3( 0.018, 0.024, 0.026 ) + vec3( 0.10, 0.115, 0.115 ) * strand * strand * strand, edge * ( 0.30 + 0.62 * strand ) );
}`;

export class Water {
  readonly mesh: THREE.Mesh; /** Height the picture shows now. */ level = -99;
  private u = { uLevel: { value: -99 }, uTime: { value: 0 }, uRain: weather.wet, uSky: { value: 1 }, uWaves: { value: null as THREE.Texture | null }, uFoot: { value: new THREE.Vector3() }, uRings: { value: Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, 0, 0)) } };
  private pools: readonly (readonly number[])[] = []; private near = new Float64Array(RINGS); private has = false; private low = -Infinity;
  /** Who made which ring: rings stay with whoever wades, and die where they stood still. */
  private owner: (Body | null)[] = new Array(RINGS).fill(null); private want: (Body | null)[] = new Array(RINGS).fill(null);

  constructor(scene: THREE.Object3D) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.13, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.name = 'water'; this.u.uWaves.value = waves();
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}`).replace('#include <map_fragment>', SURFACE).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( roughness + 0.5 * foam + ( falling ? 0.35 : 0.0 ), 0.05, 1.0 ); if ( vWater.y > -50.0 && vWater.y < -10.0 && ! falling ) roughnessFactor = 0.42;')
        .replace('#include <normal_fragment_maps>', 'if ( falling ) normal = normalize( normal + vec3( slope, 0.0 ) ); else normal = normalize( mat3( viewMatrix ) * vec3( slope.x, 1.0, slope.y ) );').replace('#include <lights_fragment_begin>', roofedLights('vWater.z'))
        // There is no sky to mirror, so the haze stands in for it: the flatter the look, the brighter. Lightning lies on the water for an instant.
        .replace('#include <emissivemap_fragment>', `float graze = pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 4.0 );
          #ifdef USE_FOG
            if ( ! falling ) totalEmissiveRadiance += ( fogColor * 1.3 + vec3( 0.0030, 0.0046, 0.0100 ) * vWater.z * uSky ) * ( 0.10 + 2.6 * graze ) * ( 0.25 + 0.75 * vWater.z );
          #endif
          diffuseColor.a = min( 1.0, diffuseColor.a + ( falling ? 0.0 : graze * 0.5 * wetness ) );`);
    };
    m.customProgramCacheKey = () => 'water';
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), m); this.mesh.name = 'water'; this.mesh.matrixAutoUpdate = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 1; this.shape([0, 0, 0, 0, 0, 0, 0, 0, 0], new Array(12).fill(0)); scene.add(this.mesh);
  }
  private shape(pos: number[], water: number[]) { const g = new THREE.BufferGeometry(), up = new Float32Array(pos.length); for (let i = 1; i < up.length; i += 3) up[i] = 1; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(up, 3)); g.setAttribute('aWater', new THREE.Float32BufferAttribute(water, 4)); g.computeBoundingSphere(); this.mesh.geometry.dispose(); this.mesh.geometry = g; }

  /** After every world build. A map without water hides the mesh; its shader stays compiled. */
  build(w: WorldShape): void {
    const pos: number[] = [], wat: number[] = [], n = w.grid_res, at = (i: number) => (i / (n - 1) - 0.5) * w.map_size; this.pools = w.pools ?? []; this.u.uFoot.value.set(0, 0, 0);
    const open = (x: number, z: number) => w.indoors.some(r => outside(r, x, z) < 0.1) ? 0 : 1, cell = (inside: (x: number, z: number) => boolean, top: number, level: number) => {
      for (let iz = 0; iz < n - 1; iz++) for (let ix = 0; ix < n - 1; ix++) {
        const cx = at(ix + 0.5), cz = at(iz + 0.5); if (!inside(cx, cz)) continue; const q = [[ix, iz], [ix, iz + 1], [ix + 1, iz], [ix + 1, iz], [ix, iz + 1], [ix + 1, iz + 1]]; // as Forest.ts splits it
        for (const t of [0, 3]) { const h = [0, 1, 2].map(k => w.heights[q[t + k][1] * n + q[t + k][0]]); if (Math.min(...h) >= top) continue; for (let k = 0; k < 3; k++) { const x = at(q[t + k][0]), z = at(q[t + k][1]); pos.push(x, FLOOD, z); wat.push(h[k], level, open(x, z), 0); } }
      }
    };
    const hill = isHill(w), flood = hill ? HILL.flood : FLOOD; this.low = hill ? HILL.bed : -Infinity; if (this.pools.length) cell((x, z) => hill ? Math.abs(Math.hypot(x, z) - HILL.ring) < HILL.rim : this.pools.some(p => Math.hypot(x - p[0], z - p[1]) < p[2] + 1), flood, -99);
    if (isDam(w)) cell((x, z) => Math.abs(x - canyonX(z)) < 19, RIVER, RIVER);
    for (const o of placesOf(w).ways) if (o.kind === 'waterfall') {
      // A film on the floor, too thin to slow anybody, and a veil down the long wall.
      const level = o.floor + FILM; cell((x, z) => outside(o.room, x, z) < 1.4, level, level); const hx = o.room.half[0], a = new THREE.Vector3(), W = 1.9, top = o.roof + 0.02, H = top - o.floor, N = 14, M = 10, foot = inRoom(o.room, -hx + 0.75, 0, 0, a); this.u.uFoot.value.set(foot.x, foot.z, 1);
      const p = (u: number, v: number) => { const q = inRoom(o.room, -hx + 0.22 + 0.42 * v ** 0.6 + 0.10 * Math.cos(u * 5), (u - 0.5) * 2 * W * (0.72 + 0.28 * v), 0); return [q.x, top - v * H, q.z]; };
      for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) for (const [du, dv] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) { const u = (i + du) / N, v = (j + dv) / M; pos.push(...p(u, v)); wat.push(0, u * 2 - 1, 0, 1 + v * H / 4.4 * 0.999); }
    }
    this.has = pos.length > 0; this.mesh.visible = this.has; this.shape(this.has ? pos : [0, 0, 0, 0, 0, 0, 0, 0, 0], this.has ? wat : new Array(12).fill(0));
    // The falls face the room, everything else looks up.
    const nor = this.mesh.geometry.attributes.normal as THREE.BufferAttribute, a = this.mesh.geometry.attributes.aWater as THREE.BufferAttribute, f = placesOf(w).ways.find(o => o.kind === 'waterfall'); if (f) { const d = inRoom(f.room, 1, 0).sub(inRoom(f.room, 0, 0)); for (let i = 0; i < a.count; i++) if (a.getW(i) > 0.5) nor.setXYZ(i, d.x, 0, d.z); }
    weather.pools.value.forEach((v, i) => { const p = this.pools[i]; if (p) v.set(p[0], p[1], p[2]); else v.set(0, 0, 0); }); weather.tide.value.set(-99, this.pools.length ? flood : -99, hill ? 0 : 1, hill ? 0 : 1); this.level = -99; for (const r of this.u.uRings.value) r.set(0, 0, 0, 0); this.owner.fill(null);
  }
  /** How deep somebody with their feet at y stands in it. */
  depth(x: number, y: number, z: number): number { for (const p of this.pools) if ((x - p[0]) ** 2 + (z - p[1]) ** 2 < p[2] * p[2]) return Math.max(0, this.level - y); return 0; }

  /** Every frame. `height` = EnvSnap.water. The eight wading bodies nearest to `eye` make rings; `bodies` is only read. */
  update(dt: number, height: number, eye: THREE.Vector3, bodies: readonly Body[]): void {
    if (!this.has) return; this.mesh.visible = height > this.low || this.level > this.low; // a trench is dry until its night comes
    this.u.uSky.value = air.moon; this.u.uTime.value = (this.u.uTime.value + dt) % 3600; this.u.uLevel.value = weather.tide.value.x = this.level = this.level < -50 ? height : this.level + (height - this.level) * Math.min(1, dt * 8);
    const near = this.near.fill(Infinity), want = this.want.fill(null); for (const b of bodies) {
      const wet = this.depth(b.x, b.y, b.z), d = (b.x - eye.x) ** 2 + (b.z - eye.z) ** 2; if (wet < 0.02 || d > 900) continue; let k = -1, worst = d; for (let i = 0; i < RINGS; i++) if (near[i] > worst) { worst = near[i]; k = i; } if (k >= 0) { near[k] = d; want[k] = b; }
    }
    const rings = this.u.uRings.value, owner = this.owner; for (let i = 0; i < RINGS; i++) { const o = owner[i]; if (o) { const k = want.indexOf(o); if (k < 0) owner[i] = null; else want[k] = null; } }
    for (const b of want) if (b) { let k = -1, low = 0.05; for (let i = 0; i < RINGS; i++) if (!owner[i] && rings[i].z <= low) { low = rings[i].z; k = i; } if (k >= 0) { owner[k] = b; rings[k].set(b.x, b.z, 0, 0); } }
    for (let i = 0; i < RINGS; i++) { const r = rings[i], o = owner[i], to = o ? Math.min(1, 0.10 + o.speed * 0.28) : 0; if (o) { const k = Math.min(1, dt * 14); r.x += (o.x - r.x) * k; r.y += (o.z - r.y) * k; } r.z += (to - r.z) * Math.min(1, dt * (to > r.z ? 7 : 1.4)); if (!o && r.z < 0.004) r.z = 0; r.w = (r.w + dt * 8.5) % (Math.PI * 200); }
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.u.uWaves.value?.dispose(); }
}
