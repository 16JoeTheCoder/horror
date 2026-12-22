// Storm clouds: one faceted sheet over the camera. It rides a lattice that is fixed to the wind, so facets travel
// instead of swimming, and every shape comes from a hash of the lattice cell. One draw call, nothing on the CPU.
import * as THREE from 'three';
import type { EnvSnap } from '../../../shared/protocol';
import { weather } from '../textures/weather';

/** Metres per lattice cell, cells per side, height overhead and distance at which the sheet meets the horizon. */
const CELL = 11, SIDE = 36, HIGH = 50, REACH = 198;

const VERT = /* glsl */`
uniform vec2 uCell, uSlide, uStrike, uEye; uniform float uStorm;
varying vec3 vP; varying float vThick, vCover, vGlow;
float hash( ivec2 c ) { uint h = uint( c.x ) * 374761393u + uint( c.y ) * 668265263u; h = ( h ^ ( h >> 13 ) ) * 1274126177u; return float( ( h ^ ( h >> 16 ) ) & 65535u ) / 65535.0; }
float cells( ivec2 c, int k ) {
  ivec2 a = ivec2( floor( vec2( c ) / float( k ) ) ); vec2 f = ( vec2( c ) - vec2( a * k ) ) / float( k ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( a ), hash( a + ivec2( 1, 0 ) ), f.x ), mix( hash( a + ivec2( 0, 1 ) ), hash( a + ivec2( 1, 1 ) ), f.x ), f.y );
}
void main() {
  ivec2 c = ivec2( position.xz ) + ivec2( uCell );
  // Big towers, lumps, and a ragged cell-sized edge. The jitter hides the grid.
  float n = cells( c, 7 ) * 0.52 + cells( c + 31, 3 ) * 0.32 + hash( c + 77 ) * 0.16;
  vec2 jitter = vec2( hash( c + 5 ), hash( c + 9 ) ) - 0.5;
  vec2 at = ( position.xz + jitter * 0.7 ) * ${CELL.toFixed(1)} + uSlide; float r = length( at ) / ${REACH.toFixed(1)};
  float rim = 1.0 - smoothstep( 0.80, 0.98, r ), edge = mix( 0.70, 0.0, smoothstep( 0.1, 0.85, uStorm ) );
  vThick = n; vCover = smoothstep( edge - 0.10, edge + 0.12, n ) * rim;
  vP = vec3( at.x, ${HIGH.toFixed(1)} * ( 1.0 - r * r ) - ( n - 0.4 ) * mix( 10.0, 26.0, uStorm ) * ( 1.0 - r * 0.7 ), at.y );
  vec2 d = ( at + uEye - uStrike ) / 62.0; vGlow = exp( - dot( d, d ) );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( vP, 1.0 );
}`;
const FRAG = /* glsl */`
uniform vec3 uSky; uniform float uStorm, uFlash;
varying vec3 vP; varying float vThick, vCover, vGlow;
void main() {
  vec3 n = normalize( cross( dFdx( vP ), dFdy( vP ) ) ); if ( n.y > 0.0 ) n = - n;
  // Moonlight rakes the facets while the sheet is thin. A storm is darker than the sky it hides.
  float facet = dot( n, normalize( vec3( -0.75, -0.55, -0.5 ) ) ), rim = 1.0 - smoothstep( 0.0, 0.9, vCover );
  vec3 c = uSky * mix( 1.75, 0.62, uStorm ) * ( 0.80 + 0.75 * facet ) * ( 1.0 + rim * 0.9 * ( 1.0 - uStorm ) );
  // Lightning sits inside: thin parts let it out, thick ones stay dark, and it fades with distance from the strike.
  float inside = ( vGlow * 1.3 + 0.12 ) * mix( 1.35, 0.16, smoothstep( 0.25, 0.72, vThick ) ) * ( 0.72 + 0.55 * facet );
  c += vec3( 0.23, 0.285, 0.48 ) * uFlash * max( inside, 0.0 );
  gl_FragColor = vec4( c, vCover );
  #include <colorspace_fragment>
}`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private u = {
    uCell: { value: new THREE.Vector2() }, uSlide: { value: new THREE.Vector2() }, uStrike: weather.strike, uEye: { value: new THREE.Vector2() },
    uStorm: { value: 0 }, uFlash: weather.flash, uSky: { value: new THREE.Color(0.01041, 0.01421, 0.04151) },
  };
  /** How far the wind has carried the sheet, in metres. */
  private x = 0; private z = 0;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry(), pos: number[] = [], idx: number[] = [], h = SIDE / 2, row = SIDE + 1;
    for (let z = -h; z <= h; z++) for (let x = -h; x <= h; x++) pos.push(x, 0, z);
    for (let z = 0; z < SIDE; z++) for (let x = 0; x < SIDE; x++) {
      if (Math.hypot(x + 0.5 - h, z + 0.5 - h) * CELL > REACH + CELL) continue;
      const a = z * row + x, b = a + 1, c = a + row, d = c + 1; if ((x + z) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'clouds'; this.mesh.frustumCulled = false; this.mesh.renderOrder = -2; scene.add(this.mesh);
  }

  update(env: EnvSnap, camera: THREE.Vector3, dt: number) {
    const u = this.u; u.uStorm.value = env.storm;
    // Clouds outrun the wind on the ground. The sheet follows the camera, the lattice does not.
    this.x += env.wind[0] * 1.1 * dt; this.z += env.wind[1] * 1.1 * dt;
    const x = camera.x - this.x, z = camera.z - this.z, cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    u.uCell.value.set(cx, cz); u.uSlide.value.set(cx * CELL - x, cz * CELL - z);
    u.uEye.value.set(camera.x, camera.z); this.mesh.position.set(camera.x, Math.max(0, camera.y), camera.z);
  }
}
