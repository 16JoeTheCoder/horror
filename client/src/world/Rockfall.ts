// The dust of a tunnel that comes down. Breakables.ts drops the rock itself; this is what everybody sees before and after:
// 1.2 s of grit and dust out of the roof (event `collapse`, done false), then the blow that drives a wall of it up the passage
// on both sides (done true), and ten seconds until it has settled. One draw call while it lasts, none otherwise.
import * as THREE from 'three';
import { MAX_PLAYERS, type GameEvent } from '../../../shared/protocol';
import { rng } from './terrain';

const GRIT = 520, PUFFS = 260, SETTLE = 10, ROOF = 2.72, _a = new THREE.Vector3();

export class Rockfall {
  /** 0..1: how hard the ground shakes now. MAIN may add it to the camera. */ shake = 0;
  private points: THREE.Points; private age = Infinity; private slam = -1; private yaw = 0;
  private torch = Array.from({ length: MAX_PLAYERS }, () => new THREE.Vector4()); private aim = Array.from({ length: MAX_PLAYERS }, () => new THREE.Vector3(0, 0, 1));
  private u = { uAt: { value: new THREE.Vector3() }, uTurn: { value: new THREE.Vector2(0, 1) }, uAge: { value: 0 }, uSlam: { value: -1 }, uSize: { value: 600 }, uTorch: { value: this.torch }, uAim: { value: this.aim } };
  /** `lights` = Forest.flashlights: dust shows where a torch goes through it. */
  constructor(scene: THREE.Object3D, private lights: readonly THREE.SpotLight[]) {
    const r = rng(77), n = GRIT + PUFFS, seed = new Float32Array(n * 4), kind = new Float32Array(n); for (let i = 0; i < n; i++) { seed.set([r(), r(), r(), r()], i * 4); kind[i] = +(i >= GRIT); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); g.setAttribute('aPuff', new THREE.BufferAttribute(kind, 1));
    this.points = new THREE.Points(g, dustMaterial(this.u)); this.points.name = 'dust'; this.points.frustumCulled = false; this.points.visible = false; this.points.renderOrder = 5; scene.add(this.points);
    this.points.onBeforeRender = (r, _s, c) => {
      this.u.uSize.value = (r.getRenderTarget()?.height ?? r.domElement.height) * (c as THREE.PerspectiveCamera).projectionMatrix.elements[5] * 0.5;
      for (let i = 0; i < this.lights.length; i++) { const l = this.lights[i], p = l.position; this.torch[i].set(p.x, p.y, p.z, l.intensity / 95); this.aim[i].copy(_a.copy(l.target.position).sub(p)).normalize(); }
    };
  }
  /** On every WorldInit. */
  build(w: { breakables: readonly { kind: string; yaw: number }[] }) { this.yaw = w.breakables.find(b => b.kind === 'rockfall')?.yaw ?? 0; this.clear(); }
  clear() { this.age = Infinity; this.slam = -1; this.shake = 0; this.points.visible = false; }
  event(e: GameEvent) { if (e.kind !== 'collapse') return; this.u.uAt.value.fromArray(e.p); this.u.uTurn.value.set(Math.sin(this.yaw), Math.cos(this.yaw)); if (e.done) { if (this.age > 5) this.age = 1.2; this.slam = 0; } else { this.age = 0; this.slam = -1; } this.points.visible = true; }
  update(dt: number) {
    if (!this.points.visible) return; this.age += dt; if (this.slam >= 0) this.slam += dt; if (this.slam > SETTLE || (this.slam < 0 && this.age > 4)) { this.clear(); return; }
    this.u.uAge.value = this.age; this.u.uSlam.value = this.slam; this.shake = this.slam < 0 ? 0.12 + 0.25 * Math.min(1, this.age / 1.2) : Math.exp(-this.slam * 2.6);
  }
  dispose() { this.points.removeFromParent(); this.points.geometry.dispose(); (this.points.material as THREE.Material).dispose(); }
}

function dustMaterial(u: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, toneMapped: false, name: 'dust', vertexShader: /* glsl */`
    attribute vec4 aSeed; attribute float aPuff; uniform vec3 uAt; uniform vec2 uTurn; uniform float uAge, uSlam, uSize; uniform vec4 uTorch[ ${MAX_PLAYERS} ]; uniform vec3 uAim[ ${MAX_PLAYERS} ]; varying vec4 vC; varying float vPuff;
    void main() {
      vec4 s = aSeed; vec3 p; float a, size, side = s.z < 0.5 ? -1.0 : 1.0, half_ = 1.45; vPuff = aPuff;
      if ( aPuff < 0.5 ) {
        // Grit: falls in streaks, more and more of it, until there is no roof left for it to fall from.
        float start = s.w * 1.25, t = mod( uAge - start, 0.85 ) + 0.02, live = step( start, uAge ) * ( uSlam < 0.0 ? 1.0 : step( uSlam, t ) );
        p = vec3( ( s.x - 0.5 ) * 3.5 + 0.12 * sin( s.w * 90.0 ) * t, ${ROOF.toFixed(2)} - 0.2 * t - 4.9 * t * t, ( s.y - 0.5 ) * 5.4 );
        if ( uSlam >= 0.0 ) { float o = uSlam; p = vec3( ( s.x - 0.5 ) * 3.4, max( 0.03, 0.4 + 2.2 * s.y + ( 1.0 + 3.0 * s.w ) * o - 4.9 * o * o ), side * ( half_ + ( 1.5 + 6.5 * s.y ) * ( 1.0 - exp( - o * 1.6 ) ) ) ); live = 1.0 - smoothstep( 1.0, 2.2, o ); }
        p.y = max( p.y, 0.02 ); size = 0.018 + 0.05 * s.z * s.z; a = 0.85 * live;
      } else if ( uSlam < 0.0 ) {
        float t = uAge * ( 0.6 + s.w ), out_ = 0.5 + 0.9 * s.y; p = vec3( ( s.x - 0.5 ) * 3.2, ${ROOF.toFixed(2)} - 0.3 - 1.5 * s.w * t, side * out_ * ( 1.0 + 0.7 * t ) ); size = 0.5 + 0.9 * t; a = 0.13 * smoothstep( 0.0, 0.6, uAge - 0.3 * s.y );
      } else {
        // The blow: both ways along the tunnel, fast, then hanging there and sinking.
        float o = uSlam, run = ( 1.5 + 8.5 * s.y ) * ( 1.0 - exp( - o * ( 1.3 + s.w ) ) ); p = vec3( ( s.x - 0.5 ) * 3.0 * ( 1.0 + 0.1 * run ), 0.25 + 2.2 * s.w * exp( - o * 0.10 ) + 0.3 * sin( o * 0.7 + s.x * 9.0 ), side * ( half_ - 0.2 + run ) );
        size = 0.9 + 1.9 * ( 1.0 - exp( - o * 1.2 ) ) * ( 0.6 + s.x ); a = 0.30 * smoothstep( 0.0, 0.08, o ) * exp( - o * 0.30 ) * ( 1.0 - smoothstep( 6.5, 10.0, o ) );
      }
      vec3 w = uAt + vec3( p.x * uTurn.y + p.z * uTurn.x, p.y, - p.x * uTurn.x + p.z * uTurn.y ), light = vec3( 0.020, 0.017, 0.013 );
      for ( int i = 0; i < ${MAX_PLAYERS}; i ++ ) { vec3 t = w - uTorch[ i ].xyz; float r = max( length( t ), 0.5 ), c = dot( t / r, uAim[ i ] ); light += vec3( 0.62, 0.55, 0.45 ) * uTorch[ i ].w * ( smoothstep( 0.93, 0.985, c ) + 0.08 * smoothstep( 0.82, 0.95, c ) ) * 0.55 / ( 1.0 + 0.05 * r * r ); }
      vec4 v = viewMatrix * vec4( w, 1.0 ); float near = smoothstep( 0.25, 1.4, - v.z ); vC = vec4( light * ( 0.75 + 0.4 * s.x ), a * ( aPuff > 0.5 ? near : 1.0 ) ); gl_Position = projectionMatrix * v; gl_PointSize = clamp( uSize * size / max( - v.z, 0.2 ), aPuff > 0.5 ? 2.0 : 1.5, 900.0 );
    }`, fragmentShader: /* glsl */`varying vec4 vC; varying float vPuff; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot( p, p ); if ( r > 1.0 ) discard; gl_FragColor = vec4( vC.rgb, vC.a * ( vPuff > 0.5 ? ( 1.0 - r ) * ( 1.0 - r ) : 1.0 ) ); }` });
}
