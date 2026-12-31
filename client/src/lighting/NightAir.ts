// The light that comes from nowhere: a very dim picture of the night round every surface, so that wet stone and steel outside a beam still give something
// back instead of nothing. One small prefiltered cube, made once; only its strength changes, so nothing is ever compiled again.
import * as THREE from 'three';
import { MOON_DIR } from '../world/Forest';

/** Sky overhead, the haze at the horizon, the pale patch round the moon, and the ground. */
const SKY = new THREE.Color(0x111c2d), HAZE = new THREE.Color(0x1c2b3a), MOON = new THREE.Color(0x8fa6cc), GROUND = new THREE.Color(0x0d0907);
/** Of the sky above, at the strength of a normal night. */
const POWER = 3.2;

export class NightAir {
  private readonly texture: THREE.Texture; private readonly target: THREE.WebGLRenderTarget;
  constructor(renderer: THREE.WebGLRenderer, private readonly scenes: THREE.Scene[]) {
    const v = (c: THREE.Color) => ({ value: new THREE.Vector3(c.r, c.g, c.b) }), s = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer);
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms: { uSky: v(SKY), uHaze: v(HAZE), uMoon: v(MOON), uGround: v(GROUND), uDir: { value: MOON_DIR } },
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: /* glsl */`uniform vec3 uSky, uHaze, uMoon, uGround, uDir; varying vec3 vD; void main() {
        vec3 d = normalize( vD ); float m = max( dot( d, uDir ), 0.0 ); vec3 c = mix( uHaze, uSky, smoothstep( 0.0, 0.55, d.y ) );
        c += uMoon * ( pow( m, 4.0 ) * 0.10 + pow( m, 40.0 ) * 0.55 ); gl_FragColor = vec4( mix( c, uGround * ( 1.0 + 0.8 * pow( m, 3.0 ) ), smoothstep( 0.02, - 0.12, d.y ) ), 1.0 ); }` });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), m); s.add(dome); this.target = pm.fromScene(s, 0, 0.1, 20); this.texture = this.target.texture; pm.dispose(); dome.geometry.dispose(); m.dispose();
  }
  /** Off for the two lowest qualities. Changes what is compiled: only when the setting changes. */
  set(on: boolean) { for (const s of this.scenes) s.environment = on ? this.texture : null; }
  /** k = 1 on a normal night (Forest.skylight). */
  power(k: number) { for (const s of this.scenes) s.environmentIntensity = POWER * k; }
}
