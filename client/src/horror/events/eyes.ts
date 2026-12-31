// CS19. The torch finds eyes in the haze. They are always further away than the animal would have to be, they go out when you walk towards them,
// and all at once when something else is close. One draw call, no light, nothing the server knows of.
import * as THREE from 'three';
import { rng } from '../../world/terrain';
import { air } from '../../world/Zones';
import type { Make } from './types';

const PAIRS = 7, NEAR = 8, FAR = 17, SHY = 7;
/** Half the way between two eyes, and how wide one shines. */
const GAP = 0.060, SIZE = 0.15;
const DOWN = { x: 0, y: -1, z: 0 }, { smoothstep } = THREE.MathUtils;
interface Pair { x: number; y: number; z: number; /** 0..1 how far they are open. */ open: number; want: number; next: number; seen: number; bears: number; wide: number; warm: number }

export const make: Make = stage => {
  const r = rng(1907), list: Pair[] = Array.from({ length: PAIRS }, () => ({ x: 0, y: -99, z: 0, open: 0, want: 0, next: 3 + r() * 20, seen: 0, bears: 1, wide: 1, warm: 0 }));
  const mat = new THREE.ShaderMaterial({ name: 'eyes', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    vertexShader: /* glsl */`varying vec2 vAt; varying vec3 vC; varying float vOpen; void main() { vec4 c = viewMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ); float gap = instanceMatrix[ 0 ].x, size = instanceMatrix[ 1 ].y; vOpen = instanceMatrix[ 2 ].z; vC = instanceColor; vAt = position.xy * 2.0; c.x += ( uv.x < 0.0 ? - gap : gap ) + position.x * size; c.y += position.y * size; gl_Position = projectionMatrix * c; }`,
    fragmentShader: /* glsl */`varying vec2 vAt; varying vec3 vC; varying float vOpen; void main() { vec2 p = vec2( vAt.x, vAt.y / max( vOpen, 0.05 ) ); float d = dot( p, p ), k = exp( - d * 9.0 ) * 1.5 + exp( - d * 2.4 ) * 0.22; gl_FragColor = vec4( vC * k * smoothstep( 1.0, 0.7, length( vAt ) ), 1.0 ); }` });
  // Two quads in one instance: the sign of uv.x says which eye.
  const g = new THREE.BufferGeometry(), pos: number[] = [], uv: number[] = []; for (const s of [-1, 1]) for (const [x, y] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) { pos.push(x, y, 0); uv.push(s, 0); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const m = new THREE.InstancedMesh(g, mat, PAIRS), at = new THREE.Matrix4(), c = new THREE.Color(), look = new THREE.Vector3(), to = new THREE.Vector3(); m.name = 'eyes'; m.frustumCulled = false; m.renderOrder = 3; m.setColorAt(0, c.setScalar(0)); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.visible = false; stage.scene.add(m);

  const settle = (p: Pair) => {
    const phys = stage.phys, eye = stage.camera.position; p.next = 2 + r() * 6; if (!phys || stage.world?.map_id === 'redline_sector9' || air.moon < 0.9 || stage.forest.bright) return;
    const a = Math.atan2(look.x, look.z) + (r() - 0.5) * 2.6, d = NEAR + 3 + r() * (FAR - NEAR - 3), x = eye.x + Math.sin(a) * d, z = eye.z + Math.cos(a) * d, fall = phys.ray({ x, y: eye.y + 5, z }, DOWN, 12); if (fall >= 12 || fall < 0.2) return;
    // Mostly low, like something that hunts at night. Now and then at the height of a man, and once in a while higher than that.
    const k = r(), up = k < 0.62 ? 0.35 + r() * 0.4 : k < 0.9 ? 1.45 + r() * 0.35 : 2.6 + r() * 0.9; p.x = x; p.z = z; p.y = eye.y + 5 - fall + up; if (phys.walled(eye, x - eye.x, p.y - eye.y, z - eye.z)) return;
    p.want = 1; p.seen = 0; p.bears = 0.8 + r() * 2.4; p.wide = up > 1.3 ? 1.35 : 0.9; p.warm = r(); p.next = 10 + r() * 22;
  };
  const shut = () => { for (const p of list) { p.want = p.open = 0; p.next = 4 + r() * 20; } m.visible = false; };
  return {
    build: shut, clear: shut,
    update(dt) {
      const me = stage.me; if (!me || me.dead) { if (m.visible) shut(); return; }
      stage.camera.getWorldDirection(look); const eye = stage.camera.position, dens = (stage.scene.fog as THREE.FogExp2 | null)?.density ?? 0, light = me.light ? 1 : 0, hush = stage.forest.hold > 0.5; let n = 0;
      for (const p of list) {
        p.next -= dt; if (p.open < 0.01 && !p.want) { if (p.next <= 0 && !hush) settle(p); continue; }
        to.set(p.x - eye.x, p.y - eye.y, p.z - eye.z); const d = to.length(), aim = to.dot(look) / Math.max(d, 0.01), lit = light * smoothstep(aim, 0.80, 0.96) * (1 - stage.forest.out); p.seen += dt * smoothstep(aim, 0.97, 0.995) * light;
        if (p.want && (hush || d < SHY || d > FAR + 9 || p.seen > p.bears || p.next <= 0)) { p.want = 0; p.next = 5 + r() * 16; }
        // A blink every few seconds; when they go, they close and do not fade.
        const blink = Math.sin(p.next * 1.9 + p.warm * 9) > 0.985 ? 0 : 1; p.open += (p.want * blink - p.open) * (1 - Math.exp(-dt * (p.want ? 16 : 22))); if (lit < 0.01) continue;
        const veil = Math.exp(-dens * dens * d * d * 0.42), k = 3.4 * lit * veil; at.makeScale(GAP * p.wide, SIZE * p.wide * (0.8 + d * 0.03), p.open).setPosition(p.x, p.y, p.z); m.setMatrixAt(n, at); m.setColorAt(n++, c.setRGB(k * (0.75 + 0.35 * p.warm), k * 0.85, k * (0.62 - 0.42 * p.warm)));
      }
      m.visible = n > 0; if (n) { m.count = n; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
    },
  };
};
