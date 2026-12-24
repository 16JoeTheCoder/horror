// The one thing in the building that nothing likes to come near, for as long as it plays: a table radio, green dial, amber cloth. As its tape runs down so does its light.
import * as THREE from 'three';
import { Gear, piece, solid } from '../../world/props/gear';
import type { Vec3 } from '../../../../shared/protocol';
import { wall } from '../../world/props/chalk';
import type { Make } from './types';

/** The pitch at which it dies, and metres of glow round it. */
const LAST = 0.45, HALO = 1.5;
export const make: Make = stage => {
  const gear = Gear.of(stage.scene), root = gear.add(new THREE.Group());
  const box = solid([
    { g: new THREE.BoxGeometry(0.40, 0.235, 0.17), c: [0.115, 0.045, 0.016], kind: 'wood', at: [0, 0.130, 0] }, { g: new THREE.CylinderGeometry(0.0848, 0.0848, 0.399, 24).rotateZ(Math.PI / 2).scale(1, 0.40, 1), c: [0.13, 0.052, 0.018], kind: 'wood', at: [0, 0.2475, 0] },
    { g: new THREE.BoxGeometry(0.365, 0.198, 0.004), c: [0.33, 0.25, 0.11], kind: 'metal', rough: 0.35, at: [0, 0.130, 0.0855] }, ...[-0.155, 0.155].map(x => ({ g: new THREE.CylinderGeometry(0.014, 0.010, 0.014, 10), c: [0.02, 0.018, 0.016] as const, at: [x, 0.007, 0] as const })),
    ...[0, 1, 2, 3, 4, 5, 6].map(i => ({ g: new THREE.BoxGeometry(0.0055, 0.150, 0.007), c: [0.10, 0.038, 0.014] as const, at: [-0.158 + i * 0.027, 0.130, 0.0905] as const })), ...[0.055, 0.145].map(x => ({ g: new THREE.CylinderGeometry(0.019, 0.021, 0.022, 18).rotateX(Math.PI / 2), c: [0.30, 0.24, 0.14] as const, kind: 'metal' as const, rough: 0.3, at: [x, 0.070, 0.098] as const })),
  ]);
  const cloth = piece(solid([{ g: new THREE.BoxGeometry(0.178, 0.150, 0.003), c: [0.80, 0.30, 0.045], kind: 'glow', at: [-0.077, 0.130, 0.0875] }])), dial = piece(solid([{ g: new THREE.BoxGeometry(0.142, 0.052, 0.003), c: [0.10, 0.95, 0.30], kind: 'glow', at: [0.100, 0.160, 0.0885] }]));
  const needle = piece(solid([{ g: new THREE.BoxGeometry(0.003, 0.046, 0.003), c: [0.012, 0.010, 0.010], at: [0, 0.160, 0.0905] }]));
  root.add(piece(box), cloth, dial, needle);
  // What it throws on the wall behind it and into the haze. Two soft lights in one disc that always faces the lens; no lamp, or every shader would be compiled anew.
  const uniforms = { uAmber: { value: 0 }, uGreen: { value: 0 }, uFog: { value: 0 } };
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ name: 'radio_halo', uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`varying vec2 vAt; varying float vFar; void main() { vAt = position.xy; vec4 p = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); p.xy += position.xy * ${HALO.toFixed(2)}; p.z += 0.12; vFar = -p.z; gl_Position = projectionMatrix * p; }`,
    fragmentShader: /* glsl */`uniform float uAmber, uGreen, uFog; varying vec2 vAt; varying float vFar; void main() {
      float r = length( vAt ), a = pow( max( 0.0, 1.0 - r ), 2.6 ), g = pow( max( 0.0, 1.0 - 2.4 * length( vAt - vec2( 0.05, 0.02 ) ) ), 2.0 ); if ( r > 1.0 ) discard;
      gl_FragColor = vec4( ( vec3( 0.30, 0.115, 0.018 ) * a * uAmber + vec3( 0.010, 0.085, 0.028 ) * g * uGreen ) * exp( - uFog * uFog * vFar * vFar ), 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` })); halo.name = 'mist_radio'; halo.frustumCulled = false; halo.visible = false; halo.renderOrder = 3; stage.scene.add(halo);
  const c = new THREE.Color(); let at: Vec3 = [NaN, 0, 0], time = 0, level = 0, lit = 1, wait = 0, on = false;
  /** Nobody says where it looks, so it looks where there is most room: the same for everybody. */
  const open = (p: Vec3) => { let best = -1, yaw = 0; const o = { x: p[0], y: p[1] + 0.2, z: p[2] }; for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, d = wall(stage, o, Math.sin(a), 0, Math.cos(a), 9)?.d ?? 9; if (d > best + 0.05) { best = d; yaw = a; } } return yaw; };
  const off = () => { root.visible = halo.visible = false; level = 0; on = false; gear.sleep(); };
  return {
    clear: off,
    update(dt) {
      const r = stage.snap?.radio; if (!r) { if (root.visible) off(); return; } time += dt; root.visible = true; root.position.fromArray(r.p); if (r.p[0] !== at[0] || r.p[1] !== at[1] || r.p[2] !== at[2]) { at = r.p; root.rotation.y = open(at); }
      const k = THREE.MathUtils.clamp((r.pitch - LAST) / (1 - LAST), 0, 1), weak = 1 - k;
      if (r.on !== on) { on = r.on; level = on ? level : 0; } // the tape is dead, and so is every light on it, in one frame
      if (on) level += (0.22 + 0.78 * k - level) * (1 - Math.exp(-4 * dt));
      // The slower it runs the oftener it sinks away for a moment; with reduced flashes it only gets darker.
      if ((wait -= dt) <= 0) { const dip = !stage.gentle && Math.random() < 0.10 + 0.55 * weak; lit = dip ? 0.25 + 0.5 * Math.random() * (1 - 0.6 * weak) : 1; wait = dip ? 0.04 + 0.08 * Math.random() : 0.10 + 0.5 * Math.random() * (0.25 + k); }
      const v = level * lit * (1 + 0.04 * Math.sin(time * 13)), green = level * (0.65 + 0.35 * lit); gear.tint(cloth, c.setScalar(on ? 0.03 + 0.75 * v : 0.012)); gear.tint(dial, c.setScalar(on ? 0.05 + 0.85 * green : 0.010)); needle.position.x = 0.100 + 0.045 * Math.sin(time * 0.21) * k - 0.040 * weak;
      halo.visible = on; halo.position.set(r.p[0], r.p[1] + 0.14, r.p[2]); uniforms.uAmber.value = v; uniforms.uGreen.value = green; uniforms.uFog.value = (stage.scene.fog as THREE.FogExp2 | null)?.density ?? 0; gear.tick();
    },
  };
};
