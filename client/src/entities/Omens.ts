// What the ground knows before you do. Where a boss is about to hit, the mud cracks from the rim of the blow inwards, stones begin to hop and dust stands on the edge; when the
// cracks meet in the middle, it lands. A stomp runs outwards as a low wave of earth. Nothing here is a marker: it is the terrain itself, lifted a finger's breadth, lit by your torch and
// by the little light a night has. One mesh, one draw call, none while nothing threatens; everything moves in the vertex shader, only a new blow writes to the buffers.
import * as THREE from 'three';
import type { GameEvent, WorldInit } from '../../../shared/protocol';
import { heightAt } from '../world/terrain';

type Told = Extract<GameEvent, { kind: 'boss' }>;
/** Small places at once; the wave has the last slot. */
const SPOTS = 9, WAVE = SPOTS, SLOTS = SPOTS + 1, RINGS = 9, SIDES = 36, REACH = 1.28, STONES = 16, PUFFS = 14, LINGER = 5;
const FAR = 18, W_RINGS = 44, W_SIDES = 76, W_PUFFS = 90, SPEED = 10, RUN = 17;
/** What a slot is: a blow, dust alone, earth that something climbs out of, steam, the wave. */
const BLOW = 1, DUST = 2, BURST = 3, STEAM = 4, RIPPLE = 5;
/** What a vertex is. */
const EARTH = 0, STONE = 1, PUFF = 2;

const VERT_PARS = /* glsl */`
attribute vec4 aPolar; attribute vec3 aOff; attribute vec4 aRnd;
uniform vec4 uOmen[ ${SLOTS} ]; uniform float uGentle;
varying vec4 vOm; varying vec4 vWhat; varying vec2 vUvo;
vec3 omenPos; vec3 omenNor;
void omen() {
  int si = int( aPolar.z + 0.5 ); vec4 A = uOmen[ si ]; float age = A.x, due = A.y, r = A.z, kind = A.w, type = aPolar.w, ta = age - due, pr = clamp( age / max( due, 0.01 ), 0.0, 1.0 );
  omenPos = position; omenNor = normal; vWhat = vec4( type, kind, ta, pr ); vOm = vec4( aPolar.xy, r, 1.0 ); vUvo = aOff.xy;
  if ( age < 0.0 || kind < 0.5 ) { omenPos = vec3( 0.0, -999.0, 0.0 ); return; }
  vec3 right = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ), up = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ); float calm = 1.0 - 0.7 * uGentle;
  vec2 dir = normalize( aPolar.xy + 1e-4 ); float d = length( aPolar.xy );
  if ( kind > 4.5 ) {
    float run = ta * ${SPEED}.0, end = 1.0 - smoothstep( ${RUN - 2}.0, ${RUN + 0.6}, run ), on = step( 0.0, ta ) * end;
    if ( type < 0.5 ) { float k = ( d - run ) / 0.55, h = on * mix( 0.42, 0.26, uGentle ) * exp( -k * k ), slope = -2.0 * k / 0.55 * h; omenPos.y += 0.03 + h + 0.015 * calm * pr * ( 1.0 - step( 0.0, ta ) ) * sin( age * 60.0 + d * 5.0 ); omenNor = normalize( normal - vec3( dir.x, 0.0, dir.y ) * slope ); }
    else { float w = run - aRnd.x * 0.8 - d, tp = w / ${SPEED}.0; float k = clamp( tp / ( 0.7 + aRnd.y * 0.6 ), 0.0, 1.0 ); if ( tp <= 0.0 || k >= 1.0 || run > ${RUN}.5 + 6.0 ) { omenPos = vec3( 0.0, -999.0, 0.0 ); return; } float s = 0.25 + 0.75 * k; omenPos += ( right * aOff.x + up * aOff.y ) * s; omenPos.y += 0.20 + 0.45 * k * aRnd.z; vOm.w = ( 1.0 - k ) * 0.34; }
    return;
  }
  if ( type < 0.5 ) {
    if ( kind > 1.5 && kind < 2.5 || kind > 3.5 ) { omenPos = vec3( 0.0, -999.0, 0.0 ); return; }
    float rim = exp( -pow( ( d - 1.0 ) * 5.0, 2.0 ) ), q = step( 0.0, ta ); omenPos.y += 0.025 + rim * mix( 0.05 * pr, 0.17, q ) * r / 3.0 + ( 1.0 - q ) * calm * 0.012 * pr * sin( age * 70.0 + aPolar.x * 9.0 ) ; omenNor = normalize( normal + vec3( dir.x, 0.0, dir.y ) * ( d - 1.0 ) * 8.0 * rim * mix( 0.12, 0.45, q ) );
    vOm.w = 1.0 - smoothstep( ${LINGER - 1.5}, ${LINGER}.0, ta ); return;
  }
  if ( type < 1.5 ) {
    if ( kind > 1.5 && kind < 2.5 || kind > 3.5 ) { omenPos = vec3( 0.0, -999.0, 0.0 ); return; }
    float s = ( 0.035 + 0.055 * aRnd.x ); vec3 p = vec3( 0.0 ); if ( ta < 0.0 ) { p.y = calm * pr * pr * ( 0.05 + 0.16 * aRnd.y ) * abs( sin( age * ( 11.0 + aRnd.z * 9.0 ) + aRnd.w * 6.0 ) ); }
    else { float v = 1.6 + 3.4 * aRnd.y, vy = 3.0 + 3.5 * aRnd.z; p.xz = dir * v * min( ta, vy / 7.0 ); p.y = max( 0.0, vy * ta - 7.0 * ta * ta ); }
    float a = age * ( 3.0 + aRnd.w * 6.0 ) * step( 0.001, p.y ) + aRnd.w * 6.0, ca = cos( a ), sa = sin( a ); vec3 o = aOff; o.yz = mat2( ca, sa, -sa, ca ) * o.yz; omenPos += p + o * s + vec3( 0.0, s * 0.5, 0.0 ); omenNor = normalize( o ); vOm.w = 1.0 - smoothstep( ${LINGER - 1.5}, ${LINGER}.0, ta ); return;
  }
  float k, s, a; vec3 p = vec3( 0.0 );
  if ( kind > 3.5 ) { k = fract( age * ( 0.55 + 0.3 * aRnd.x ) + aRnd.y ); p = vec3( dir.x, 0.0, dir.y ) * r * ( 0.15 + 0.9 * k ); p.y = 2.3 + 2.2 * k; s = 0.25 + 0.9 * k; a = 0.20 * sin( k * 3.14159 ) * smoothstep( 0.0, 0.5, age ) * ( 1.0 - smoothstep( due - 0.5, due + 0.4, age ) ); }
  else if ( ta < 0.0 ) { k = fract( age * ( 0.9 + 0.5 * aRnd.x ) + aRnd.y ); p.y = 0.05 + 0.35 * k; s = 0.16 + 0.34 * k; a = 0.30 * pr * sin( k * 3.14159 ); }
  else { k = clamp( ta / ( 1.1 + 0.9 * aRnd.x ), 0.0, 1.0 ); float o = 1.0 - pow( 1.0 - k, 3.0 ); p.xz = dir * o * r * ( 0.25 + 0.75 * aRnd.y ); p.y = 0.15 + ( 0.5 + 1.1 * aRnd.z ) * o; s = ( 0.45 + 1.1 * o ) * ( 0.6 + 0.2 * r ); a = 0.55 * ( 1.0 - k ) * ( 1.0 - k ); }
  if ( a <= 0.003 ) { omenPos = vec3( 0.0, -999.0, 0.0 ); return; } omenPos += p + ( right * aOff.x + up * aOff.y ) * s; vOm.w = a;
}
`;
const FRAG_PARS = /* glsl */`
varying vec4 vOm; varying vec4 vWhat; varying vec2 vUvo; vec3 omenLit;
vec2 omH( vec2 p ) { return fract( sin( vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 ); }
float omN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( omH( i ).x, omH( i + vec2( 1.0, 0.0 ) ).x, f.x ), mix( omH( i + vec2( 0.0, 1.0 ) ).x, omH( i + 1.0 ).x, f.x ), f.y ); }
/** Distance to the nearest edge between two clods. */
float omCrack( vec2 p ) { vec2 n = floor( p ), f = fract( p ), mr; float md = 8.0; vec2 mg; for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) { vec2 g = vec2( i, j ), r = g + omH( n + g ) - f; float d = dot( r, r ); if ( d < md ) { md = d; mr = r; mg = g; } } md = 8.0; for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) { vec2 g = mg + vec2( i, j ), r = g + omH( n + g ) - f; if ( dot( mr - r, mr - r ) > 0.0001 ) md = min( md, dot( 0.5 * ( mr + r ), normalize( r - mr ) ) ); } return md; }
vec4 omenPaint() {
  float type = vWhat.x, kind = vWhat.y, ta = vWhat.z, pr = vWhat.w; omenLit = vec3( 0.0 );
  if ( type > 1.5 ) { float d = length( vUvo ), a = vOm.w * ( 1.0 - smoothstep( 0.15, 1.0, d ) ); vec3 c = kind > 3.5 ? vec3( 0.16, 0.20, 0.19 ) : vec3( 0.150, 0.125, 0.095 ); omenLit = c * vec3( 0.11, 0.13, 0.18 ); return vec4( c, a ); }
  if ( type > 0.5 ) { omenLit = vec3( 0.010, 0.011, 0.014 ); return vec4( vec3( 0.20, 0.18, 0.155 ), vOm.w ); }
  if ( kind > 4.5 ) {
    float d = length( vOm.xy ), run = ta * ${SPEED}.0, on = step( 0.0, ta ) * ( 1.0 - smoothstep( ${RUN - 2}.0, ${RUN + 0.6}, run ) ), k = ( d - run ) / 0.62, crest = on * exp( -k * k ), e = omCrack( vOm.xy * 2.3 ), e2 = omCrack( vOm.xy * 6.1 ), n = 0.6 * omN( vOm.xy * 3.1 ) + 0.4 * omN( vOm.xy * 11.0 ), gap = max( 1.0 - smoothstep( 0.02, 0.12, e ), 0.6 * ( 1.0 - smoothstep( 0.02, 0.09, e2 ) ) );
    float wake = step( d, run ) * step( 0.0, ta ) * exp( ( d - run ) * 0.55 ) * ( 1.0 - smoothstep( 1.7, 2.6, ta ) ), start = ( 1.0 - step( 0.0, ta ) ) * pr * ( 1.0 - smoothstep( 1.2 + pr, 2.0 + pr, d ) );
    vec3 c = mix( vec3( 0.075, 0.052, 0.036 ), vec3( 0.21, 0.170, 0.125 ), crest * ( 0.15 + 0.55 * n + 0.30 * smoothstep( 0.1, 0.4, e ) ) ); c *= 1.0 - 0.85 * gap; omenLit = vec3( 0.030, 0.032, 0.040 ) * crest * ( 0.4 + 0.6 * n ) * ( 1.0 - gap ); return vec4( c, clamp( crest * 1.1 + ( wake + start ) * ( 0.25 + 0.65 * gap ), 0.0, 0.96 ) );
  }
  float d = length( vOm.xy ), r = vOm.z, q = step( 0.0, ta ); vec2 m = vOm.xy * r; float n = 0.5 * omN( m * 4.0 ) + 0.5 * omN( m * 15.0 ), e = omCrack( m * 1.5 ), e2 = omCrack( m * 4.1 + 3.7 ), ang = atan( vOm.y, vOm.x ), ragged = d + ( e - 0.25 ) * 0.22 + 0.030 * sin( ang * 5.0 + r * 9.0 ) + 0.022 * sin( ang * 13.0 + 1.7 ), torn = smoothstep( 0.18, 0.62, omN( m * 2.6 + 5.0 ) + 0.25 * sin( ang * 7.0 + 2.0 ) );
  // Cracks close in from the rim; before that only the rim itself shows, a line of dry dust that something shakes loose.
  float front = mix( 1.02 - 1.02 * pr, 0.0, q ), broken = smoothstep( front - 0.05, front + 0.05, ragged ) * ( 1.0 - smoothstep( 1.0, 1.10, ragged ) ), wide = mix( 0.035 + 0.055 * pr, 0.13, q ), gap = max( 1.0 - smoothstep( wide * 0.4, wide, e ), 0.7 * ( 1.0 - smoothstep( 0.02, 0.07, e2 ) ) ) * broken;
  float rim = exp( -pow( ( ragged - 1.0 ) * 11.0, 2.0 ) ) * ( 0.35 + 0.65 * n ) * ( 0.35 + 0.65 * torn ), lip = exp( -pow( ( ragged - front ) * 13.0, 2.0 ) ) * ( 1.0 - q ) * step( 0.02, pr ) * n * torn;
  float dusty = clamp( rim * ( 0.55 + 0.45 * pr ) + lip * 0.75, 0.0, 1.0 ) * ( 1.0 - gap * 0.8 ), dark = broken * 0.55 + ( 1.0 - q ) * 0.35 * pr * ( 1.0 - smoothstep( 0.0, 1.0, d ) );
  vec3 c = mix( vec3( 0.085, 0.060, 0.042 ), vec3( 0.40, 0.345, 0.265 ), dusty ) * ( 1.0 - 0.93 * gap ); omenLit = vec3( 0.105, 0.108, 0.125 ) * dusty * mix( 0.55 + 0.45 * pr, 0.35 * ( 1.0 - smoothstep( 0.0, 1.2, ta ) ), q );
  return vec4( c, clamp( max( max( dusty * 0.9, gap ), dark ), 0.0, 0.96 ) * vOm.w * ( 1.0 - smoothstep( 1.12, 1.25, d ) ) );
}
`;

export class Omens {
  /** Reduced motion: the ground says the same, it only shakes less. */
  set gentle(v: boolean) { this.uniforms.uGentle.value = v ? 1 : 0; }
  private uniforms = { uOmen: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(-1, 1, 1, 0)) }, uGentle: { value: 0 } };
  private mesh: THREE.Mesh; private w: WorldInit | null = null; private next = 0; private spots = Array.from({ length: SLOTS }, () => ({ x: 0, z: 0, boss: 0 })); private busy = 0;
  private at: { from: number; count: number }[] = [];
  constructor(scene: THREE.Object3D) {
    const pol: number[] = [], off: number[] = [], rnd: number[] = [], idx: number[] = []; let n = 0, seed = 7; const h = () => (seed = (seed * 16807) % 2147483647) / 2147483647, vert = (x: number, z: number, slot: number, type: number, ox = 0, oy = 0, oz = 0, q: readonly number[] = ZERO) => { pol.push(x, z, slot, type); off.push(ox, oy, oz); rnd.push(q[0], q[1], q[2], q[3]); return n++; };
    for (let s = 0; s < SLOTS; s++) {
      const from = n, wave = s === WAVE, rings = wave ? W_RINGS : RINGS, sides = wave ? W_SIDES : SIDES, reach = wave ? FAR : REACH;
      const c = vert(0, 0, s, EARTH); for (let i = 1; i <= rings; i++) for (let k = 0; k < sides; k++) { const a = k / sides * 6.2832, r = reach * i / rings, v = vert(Math.cos(a) * r, Math.sin(a) * r, s, EARTH), nx = k + 1 < sides ? v + 1 : v + 1 - sides; if (i === 1) idx.push(c, nx, v); else idx.push(v - sides, nx, v, v - sides, nx - sides, nx); }
      if (!wave) for (let i = 0; i < STONES; i++) { const a = h() * 6.2832, r = 0.25 + 0.8 * Math.sqrt(h()), x = Math.cos(a) * r, z = Math.sin(a) * r, q = [h(), h(), h(), h()], v = n; for (const [ox, oy, oz] of [[1, 0, 0], [-0.8, 0.1, 0.1], [0, 0.7, 0], [0.1, -0.7, 0], [0, 0.1, 0.9], [0.1, 0, -1]]) vert(x, z, s, STONE, ox, oy, oz, q); for (const [a1, b1, c1] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]]) idx.push(v + a1, v + b1, v + c1); }
      for (let i = 0; i < (wave ? W_PUFFS : PUFFS); i++) { const a = h() * 6.2832, r = wave ? 1 + (RUN - 1.5) * Math.sqrt(h()) : 0.75 + 0.35 * h(), q = [h(), h(), h(), h()], v = n; for (const [ox, oy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vert(Math.cos(a) * r, Math.sin(a) * r, s, PUFF, ox, oy, 0, q); idx.push(v, v + 1, v + 2, v, v + 2, v + 3); }
      this.at.push({ from, count: n - from });
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.57), 3)); g.setAttribute('aPolar', new THREE.Float32BufferAttribute(pol, 4)); g.setAttribute('aOff', new THREE.Float32BufferAttribute(off, 3)); g.setAttribute('aRnd', new THREE.Float32BufferAttribute(rnd, 4)); g.setIndex(idx);
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide }); m.name = 'omens';
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <beginnormal_vertex>', 'omen(); vec3 objectNormal = omenNor;').replace('#include <begin_vertex>', 'vec3 transformed = omenPos;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}`).replace('#include <color_fragment>', 'vec4 om = omenPaint(); if ( om.a < 0.01 ) discard; diffuseColor = om;').replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += omenLit;');
    };
    m.customProgramCacheKey = () => 'omens'; this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'omens'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 2; scene.add(this.mesh);
  }
  /** On every WorldInit. */
  build(w: WorldInit) { this.clear(); this.w = w; }

  event(e: Told) {
    const [x, y, z] = e.p; switch (e.what) {
      case 'slam': case 'throw': this.open(BLOW, x, y, z, e.r, e.t, e.id); break;
      case 'land': { let best = -1, d = 0.6; for (let i = 0; i < SPOTS; i++) { const u = this.uniforms.uOmen.value[i], s = this.spots[i], k = Math.hypot(s.x - x, s.z - z); if (u.w === BLOW && u.x < u.y + 0.5 && k < d) { d = k; best = i; } } if (best < 0) this.open(BLOW, x, y, z, e.r, 0, e.id); else { const u = this.uniforms.uOmen.value[best]; u.x = u.y; } break; }
      case 'ring': this.open(RIPPLE, x, y, z, e.r, e.t, e.id); break;
      case 'rise': this.open(BURST, x, y, z, 2.4, 0.45, e.id); break;
      case 'crash': this.open(DUST, x, y, z, 2.2, 0, e.id); break;
      case 'vent': this.open(STEAM, x, y, z, 1.4, e.t, e.id); break;
    }
  }
  /** A boss that is broken off in the middle of a move does not hit: what it had announced goes back to being ground. */
  cancel(boss: number) { for (let i = 0; i < SLOTS; i++) { const u = this.uniforms.uOmen.value[i]; if (this.spots[i].boss === boss && u.w && u.x < u.y && u.w !== BURST) u.w = 0; } }
  /** Dust alone, for whatever falls: a dead boss, for one. */
  dust(at: THREE.Vector3, r: number) { this.open(DUST, at.x, at.y, at.z, r, 0, 0); }

  update(dt: number) {
    if (!this.busy) { this.mesh.visible = false; return; } this.busy = 0; const U = this.uniforms.uOmen.value; for (let i = 0; i < SLOTS; i++) { const u = U[i]; if (!u.w) continue; u.x += dt; if (u.x > u.y + (u.w === RIPPLE ? 2.8 : u.w === STEAM ? 0.5 : LINGER)) { u.w = 0; u.x = -1; } else this.busy++; } this.mesh.visible = this.busy > 0;
  }
  private open(kind: number, x: number, y: number, z: number, r: number, due: number, boss: number) {
    let i = WAVE; if (kind !== RIPPLE) { i = this.next; for (let k = 0; k < SPOTS; k++) { const c = (this.next + k) % SPOTS; if (!this.uniforms.uOmen.value[c].w) { i = c; break; } } this.next = (i + 1) % SPOTS; }
    const g = this.mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, nor = g.attributes.normal as THREE.BufferAttribute, pol = g.attributes.aPolar.array as Float32Array, P = pos.array as Float32Array, N = nor.array as Float32Array, { from, count } = this.at[i], s = kind === RIPPLE ? 1 : r, w = this.w, e = kind === RIPPLE ? 0.5 : 0.25;
    // Not every floor is the terrain: in a hall or on a wall the blow lands where the server says, and the ground there is flat.
    const base = w ? heightAt(w, x, z) : y, flat = !w || Math.abs(base - y) > 0.6;
    for (let k = from; k < from + count; k++) {
      const px = x + pol[k * 4] * s, pz = z + pol[k * 4 + 1] * s, h = flat ? y : heightAt(w!, px, pz); P[k * 3] = px; P[k * 3 + 1] = h; P[k * 3 + 2] = pz;
      if (pol[k * 4 + 3] !== EARTH) continue; let nx = 0, nz = 0; if (!flat) { nx = h - heightAt(w!, px + e, pz); nz = h - heightAt(w!, px, pz + e); } const l = Math.hypot(nx, e, nz); N[k * 3] = nx / l; N[k * 3 + 1] = e / l; N[k * 3 + 2] = nz / l;
    }
    for (const a of [pos, nor]) { a.addUpdateRange(from * 3, count * 3); a.needsUpdate = true; }
    this.uniforms.uOmen.value[i].set(0, due, r, kind); const q = this.spots[i]; q.x = x; q.z = z; q.boss = boss; this.busy++; this.mesh.visible = true;
  }
  clear() { for (const u of this.uniforms.uOmen.value) u.set(-1, 1, 1, 0); this.busy = 0; this.mesh.visible = false; }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
const ZERO = [0, 0, 0, 0] as const;
