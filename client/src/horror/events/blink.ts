// CS19. Two quick presses of the torch: "here". A friend answers with their torch. After a while, something else does.
// No text, no new light: one small warm billboard in the fog, only drawn while it answers.
import * as THREE from 'three';
import type { Synth } from '../../audio/Synth';
import { Outlet } from '../../audio/events/outlet';
import type { Make } from './types';

/** A false light: on and off, the last one a little late. */
const ON = 0.13, OFF = 0.13, LATE = 0.35;
/** Reduced flashes: one slow swell instead. */
const SWELL = 0.8;
/** Diameter of the glow in metres. Small at thirty metres, a point of a torch through the haze. */
const SIZE = 3.0;
/** Warm, linear, as the practical glows of the forest are. */
const WARM = [2.45, 1.12, 0.46] as const;

const click = (s: Synth, g: AudioNode, at: number, v: number) => {
  s.burst(g, 'bandpass', 1900 * (0.94 + Math.random() * 0.12), 1300, 0.03, 0.9 * v, 3, { delay: at });
  s.tone(g, 'sine', 176, 92, 0.07, 0.7 * v, { delay: at + 0.012 });
  s.burst(g, 'bandpass', 2800, 2200, 0.02, 0.5 * v, 5, { delay: at + 0.05 });
};

export const make: Make = stage => {
  const out = new Outlet(stage);
  // Built and added at boot: `pass.warm(scene, camera)` compiles this program before the first match, so showing it later
  // costs no compile. One quad, one draw call, hidden between answers.
  const uniforms = { uLevel: { value: 0 }, uDensity: { value: 0.046 }, uColor: { value: new THREE.Vector3(WARM[0], WARM[1], WARM[2]) } };
  const mat = new THREE.ShaderMaterial({ name: 'blink_glow', uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    vertexShader: /* glsl */`varying vec2 vUv; varying float vFogD;
      void main() {
        vec4 c = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        float size = length( modelMatrix[ 0 ].xyz );
        c.xy += position.xy * size;
        vUv = uv;
        vFogD = - c.z;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */`uniform float uLevel, uDensity; uniform vec3 uColor; varying vec2 vUv; varying float vFogD;
      void main() {
        vec2 d = vUv * 2.0 - 1.0; float r = length( d );
        float halo = pow( max( 0.0, 1.0 - r ), 3.0 ), core = exp( - r * r * 75.0 );
        float shape = ( halo * 0.30 + core * 1.20 ) * smoothstep( 1.0, 0.84, r );
        float fogF = exp( - uDensity * uDensity * vFogD * vFogD * 0.55 );
        gl_FragColor = vec4( uColor * shape * uLevel * ( 0.28 + 0.72 * fogF ), 1.0 );
      }` });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  glow.name = 'blink_glow'; glow.scale.setScalar(SIZE); glow.frustumCulled = false; glow.renderOrder = 3; glow.visible = false; stage.scene.add(glow);
  let on = false, t = 0, n = 3, total = 0;
  const stop = () => { on = false; glow.visible = false; uniforms.uLevel.value = 0; t = 0; };
  const clickAt = (p: [number, number, number], self: boolean, faint: boolean) => {
    if (!out.on) return;
    const s = stage.sfx.synth, c = stage.camera.position, d = Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z);
    const delay = self ? 0 : Math.min(0.35, d / 343);
    if (self) { const g = out.at(null, 0.16, 1.2, 4, 1.1, 60); click(s, g, delay, 0.8); click(s, g, delay + 0.14, 0.65); return; }
    const g = out.at(p, faint ? 0.42 : 0.36, 1.6, faint ? 3.5 : 4, faint ? 1.5 : 1.3, 70);
    click(s, g, delay, faint ? 0.55 : 0.8); click(s, g, delay + (faint ? 0.16 : 0.14), faint ? 0.45 : 0.65);
  };
  return {
    clear() { stop(); out.clear(); },
    event(e) {
      if (e.kind !== 'blink') return;
      if (e.by !== 0) { clickAt(e.p, e.by === stage.id, false); return; }
      // The light out between the trees, where nobody is.
      glow.position.fromArray(e.p);
      on = true; t = 0; n = Math.max(1, e.n); total = n * (ON + OFF) + LATE;
      glow.visible = !stage.gentle; uniforms.uLevel.value = 0;
      clickAt(e.p, false, true);
    },
    update(dt) {
      if (!on) { if (glow.visible) glow.visible = false; return; }
      t += dt;
      uniforms.uDensity.value = (stage.scene.fog as THREE.FogExp2 | null)?.density ?? 0.046;
      if (stage.gentle) {
        // One slow swell for the whole blink.
        if (t >= SWELL) { stop(); return; }
        const k = t / SWELL;
        uniforms.uLevel.value = 0.5 - 0.5 * Math.cos(Math.PI * 2 * k);
        glow.visible = true;
        return;
      }
      if (t >= total) { stop(); return; }
      let lit = false;
      for (let i = 0; i < n; i++) {
        const start = i * (ON + OFF) + (i === n - 1 && i > 0 ? LATE : 0);
        if (t >= start && t < start + ON) { lit = true; break; }
      }
      uniforms.uLevel.value = lit ? 1 : 0;
      glow.visible = lit;
    },
  };
};
