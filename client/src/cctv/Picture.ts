// What a security camera sees, over the whole view or on the glass of the console: green, hard in contrast, opened up in the dark. Drawn
// before everything else at the front of the depth buffer, so the world behind it costs corners but no pixels.
import * as THREE from 'three';

export const W = 256, H = 144;
const FRAG = /* glsl */`
uniform sampler2D tRaw; uniform float time, calm, snow, live, alert, flood, aspect; varying vec2 vUv;
float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
void main() {
  vec2 c = vUv * 2.0 - 1.0;
  #ifdef FULL
    float wide = aspect / ${(W / H).toFixed(5)}; if ( wide > 1.0 ) c.x *= wide; else c.y /= wide;
    if ( max( abs( c.x ), abs( c.y ) ) > 1.0 ) { gl_FragColor = vec4( 0.0008, 0.0011, 0.0009, 1.0 ); return; }
  #endif
  float r = dot( c, c ); vec2 at = 0.5 + 0.5 * c, px = floor( at * vec2( ${W * 2}.0, ${H * 2}.0 ) ), uv = 0.5 + 0.5 * c * ( 0.955 + 0.022 * r );
  float tear = step( 0.996 - 0.30 * snow, hash( vec2( floor( px.y / 5.0 ), time ) ) ) * ( 1.0 - calm ); uv.x += ( hash( vec2( px.y, time ) ) - 0.5 ) * ( 0.0008 + ( 0.03 + 0.2 * snow ) * tear );
  // The smallest mipmap is the average of the picture: in the dark it opens up, in the light of the flood it closes.
  vec3 raw = clamp( textureLod( tRaw, uv, 0.0 ).rgb, 0.0, 8.0 ), mean = clamp( textureLod( tRaw, vec2( 0.5 ), 8.0 ).rgb, 0.0, 8.0 ); const vec3 eye = vec3( 0.35, 0.5, 0.15 );
  float l = dot( raw, eye ), avg = dot( mean, eye ); if ( !( l >= 0.0 ) ) l = 0.0; if ( !( avg >= 0.0 ) ) avg = 0.1;
  l = 1.0 - exp( - l * clamp( mix( 0.27, 0.20, flood ) / ( avg + 0.003 ), 0.9, 60.0 ) ); l = mix( l, smoothstep( 0.05, 0.90, l ), 0.65 );
  float grain = hash( px + time * 91.0 ); l = 0.02 + 0.94 * l + ( grain - 0.5 ) * 0.09 * ( 1.0 - 0.6 * calm );
  float white = mix( grain * ( 0.34 + 0.4 * hash( vec2( floor( px.y / 17.0 ), time ) ) ), 0.16 + 0.08 * grain, calm ); l = mix( l, white, snow );
  l *= ( 0.86 + 0.14 * step( 0.5, fract( px.y * 0.5 ) ) ) * ( 1.0 - 0.30 * r );
  vec3 col = max( l, 0.0 ) * mix( vec3( 0.34, 1.0, 0.42 ), vec3( 0.62, 1.0, 0.70 ), flood ) * live;
  #ifndef FULL
    float edge = smoothstep( 0.86, 0.95, max( abs( c.x ), abs( c.y ) ) ); col = mix( col, vec3( 0.9, 0.03, 0.02 ), edge * alert ); col *= 0.8;
  #endif
  gl_FragColor = vec4( col + vec3( 0.002, 0.004, 0.002 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Picture {
  readonly uniforms = { tRaw: { value: null as THREE.Texture | null }, time: { value: 0 }, calm: { value: 0 }, snow: { value: 1 }, live: { value: 1 }, alert: { value: 0 }, flood: { value: 0 }, aspect: { value: 16 / 9 } };
  /** For a plane in the world. */ readonly glass: THREE.ShaderMaterial;
  /** Over the whole view. The name keeps it out of every picture a camera takes. */ readonly quad: THREE.Mesh;
  constructor(scene: THREE.Scene) {
    this.glass = new THREE.ShaderMaterial({ name: 'console', uniforms: this.uniforms, fragmentShader: FRAG, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }' });
    const full = new THREE.ShaderMaterial({ name: 'full console', defines: { FULL: '' }, uniforms: this.uniforms, fragmentShader: FRAG, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, - 1.0, 1.0 ); }', depthFunc: THREE.AlwaysDepth, depthWrite: true });
    const q = this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), full); q.name = 'screen_desk'; q.frustumCulled = false; q.renderOrder = -1e6; q.visible = false; q.matrixAutoUpdate = false; scene.add(q);
  }
}
