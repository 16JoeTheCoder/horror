// Its teeth, in the player's face (plan 3.2): its own scene and lens over everything, so the gun never cuts through it and every key stays alive.
// 0-120 ms the hands take the edges of the picture, 120-500 ms the jaw works, 500-750 ms it is shoved off.
import * as THREE from 'three';
import { Bodies, livePose } from './bodies';
import type { Kit } from './context';
import { Skeleton } from './skeleton';

const TINT = new THREE.Color(0x35d6ee);
const _el = new THREE.Vector3(), _fo = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const MS = 750, PUNCH = 22, { clamp, smoothstep, lerp } = THREE.MathUtils, DOWN = new THREE.Vector3(0, -1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

/** Turns a bone so that what hangs below it points along `dir`. */
function aim(bone: THREE.Object3D, dir: THREE.Vector3) { bone.parent!.updateWorldMatrix(true, false); bone.parent!.getWorldQuaternion(_q).invert(); bone.quaternion.setFromUnitVectors(DOWN, _c.copy(dir).normalize()).premultiply(_q); }

function splatter() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!; let seed = 91; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const ink = (a: number) => `rgba(${26 + r() * 34},0,${r() * 3},${a})`;
  // Thrown outwards from the bite: heavy and torn at the edges, a fine spray further in. No round drops, nothing hangs.
  for (let i = 0; i < 1500; i++) {
    const a = r() * Math.PI * 2, far = 1 - r() * r() * 0.55, x = 256 + Math.cos(a) * 300 * far, y = 256 + Math.sin(a) * 300 * far, k = Math.max(0, (far - 0.45) / 0.55), s = 0.5 + r() * r() * 3 + (r() < 0.12 ? k * k * 26 * r() : 0), long = 1 + r() * 2.6;
    g.fillStyle = ink(0.45 + r() * 0.45); g.beginPath(); for (let n = 0; n < 9; n++) { const w = n / 9 * Math.PI * 2, d = s * (0.6 + r() * 0.75), u = Math.cos(w) * d * long, v = Math.sin(w) * d; g.lineTo(x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)); } g.fill();
  }
  const edge = g.createRadialGradient(256, 256, 170, 256, 256, 340); edge.addColorStop(0, 'rgba(20,0,0,0)'); edge.addColorStop(1, 'rgba(20,0,0,.85)'); g.fillStyle = edge; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class BiteScare {
  private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(90, 16 / 9, 0.05, 8);
  private bodies: Bodies; private pose = livePose(1); private skeleton = new Skeleton(); private chin = new THREE.PointLight(0xff5530, 0, 3, 1.6); private blood: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private ms = -1; private hold: number | null = null; private look = 0; private bent = false; private wasFov = 0; private warm = true;
  gentle = false;
  constructor(kit: Kit) {
    this.bodies = new Bodies(kit.fine, { name: 'redline_bite', capacity: 1, pose: this.pose.tex, skin: kit.skin, time: kit.time });
    const rim = new THREE.DirectionalLight(0x8fb0cc, 0.7); rim.position.set(-0.7, 0.8, -1.2); const key = new THREE.DirectionalLight(0xffe2c4, 0.55); key.position.set(0.35, 0.2, 1);
    this.blood = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: splatter(), transparent: true, depthTest: false, depthWrite: false, opacity: 0 })); this.blood.renderOrder = 10; this.blood.frustumCulled = false; this.blood.position.z = -0.2;
    this.chin.position.set(0.05, -0.34, -0.04);
    this.scene.add(this.camera, this.bodies.mesh, this.chin, rim, key, new THREE.HemisphereLight(0x46525e, 0x1a0806, 0.5), this.blood);
    this.bodies.show(0, true); this.bodies.set(0, 0, 0, 0, 0);
  }
  get active() { return this.ms >= 0; }
  /** pauseAt: for checks, stands still at that many ms until `clear`. */
  play(look: number, pauseAt?: number) { this.look = look; this.ms = 0; this.hold = pauseAt === undefined ? null : clamp(pauseAt, 0, MS - 1); this.bodies.look(0, look); this.bodies.tint(0, TINT, 1); this.apply(this.hold ?? 0); }
  /** Somebody got it off early. */
  release() { if (this.active && this.hold === null) this.ms = Math.max(this.ms, 500); }
  clear() { this.ms = -1; this.hold = null; this.chin.intensity = 0; this.blood.material.opacity = 0; }
  update(dt: number) {
    if (this.ms < 0) return; this.ms = this.hold ?? this.ms + dt * 1000; if (this.ms >= MS) { this.clear(); return; } this.apply(this.ms);
  }
  private apply(ms: number) {
    const s = this.skeleton, n = s.nodes, t = ms / 1000, soft = this.gentle ? 0.35 : 1, rush = smoothstep(ms, 0, 130), off = smoothstep(ms, 500, MS), gnash = Math.abs(Math.sin(t * 24 + 1.13)), shake = (ms > 120 && ms < 520 ? 1 : 0) * soft;
    s.rest(); s.set('spine_01', 0.14); s.set('spine_02', 0.2 - 0.4 * off);
    s.set('neck', -0.08, 0.12 * Math.sin(t * 33) * shake, 0.1 * Math.sin(t * 19) * shake); s.set('head', -0.16 - 0.45 * off + 0.08 * Math.sin(t * 41) * shake, 0.1 * Math.sin(t * 27 + 1) * shake, (this.look >= 4 ? 0.55 : 0.2) + 0.14 * Math.sin(t * 13) * shake);
    s.set('jaw', ms < 120 ? 0.2 + 0.6 * rush : 0.1 + 0.75 * gnash * (1 - off * 0.6)); s.turn('hose', 0.5 * Math.sin(t * 29), 0, 0.5 * Math.sin(t * 17));
    s.root.updateMatrixWorld(true);
    // Where the eyes are is where the lens is measured from.
    _p.set(0, 0.095, 0.092).applyMatrix4(n['head'].matrixWorld);
    for (const [side, k] of [['l', 1], ['r', -1]] as const) {
      const ua = n[`upperArm_${side}`], fa = n[`forearm_${side}`]; ua.getWorldPosition(_a);
      // The hand goes to the edge of the picture; the elbow hangs out and down.
      _b.set(_p.x + k * lerp(0.45, 0.3, rush) + k * 0.25 * off, _p.y - lerp(0.45, 0.14, rush) - 0.25 * off + 0.012 * Math.sin(t * 37 + k) * shake, _p.z + lerp(-0.15, 0.02, rush) - 0.3 * off).sub(_a);
      const d = clamp(_b.length(), 0.1, 0.565), along = (0.3 * 0.3 - 0.27 * 0.27 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, 0.09 - along * along)); _b.normalize();
      _c.set(k * 0.45, -1, -0.2); _c.addScaledVector(_b, -_c.dot(_b)).normalize(); _el.copy(_b).multiplyScalar(along).addScaledVector(_c, out); _fo.copy(_b).multiplyScalar(d).sub(_el);
      aim(ua, _el); aim(fa, _fo); aim(n[`hand_${side}`], _el.set(-k * 0.25, 0.9, 0.3 + 0.2 * gnash));
    }
    s.write(this.pose.data, 0); this.pose.tex.needsUpdate = true;
    // The head fills the lens: from a metre out to 45 cm and back off again.
    const near = lerp(lerp(0.9, 0.22, rush), 1.1, off) - 0.025 * gnash * shake;
    _m.compose(_s.set(-_p.x + 0.012 * Math.sin(t * 47) * shake, -_p.y + 0.015 - 0.04 * off, -_p.z - near), _q.identity(), ONE); this.bodies.place(0, _m);
    this.chin.color.set(Math.floor(t * 9) % 2 && !this.gentle ? 0xff8a2a : 0xff3b22); this.chin.intensity = 0.75 * (1 - off);
    this.blood.material.opacity = smoothstep(ms, 130, 230) * (1 - smoothstep(ms, 600, MS)) * (this.gentle ? 0.5 : 0.95);
  }
  private punch() { return smoothstep(this.ms, 100, 320) * (1 - smoothstep(this.ms, 520, MS)); }
  bend(camera: THREE.PerspectiveCamera) { if (this.ms < 0 || this.bent) return; this.bent = true; this.wasFov = camera.fov; camera.fov = this.wasFov + PUNCH * this.punch() * (this.gentle ? 0.3 : 1); camera.updateProjectionMatrix(); }
  unbend(camera: THREE.PerspectiveCamera) { if (!this.bent) return; this.bent = false; camera.fov = this.wasFov; camera.updateProjectionMatrix(); }
  draw(renderer: THREE.WebGLRenderer, player: THREE.PerspectiveCamera) {
    if (this.warm) { this.warm = false; this.bodies.show(0, true); renderer.compile(this.scene, this.camera); renderer.initTexture(this.blood.material.map!); }
    if (this.ms < 0) return; const c = this.camera, fov = player.fov; if (c.fov !== fov || c.aspect !== player.aspect) { c.fov = fov; c.aspect = player.aspect; c.updateProjectionMatrix(); }
    const h = Math.tan(THREE.MathUtils.degToRad(c.fov) / 2) * 0.2; this.blood.scale.set(h * c.aspect, h, 1);
    renderer.clearDepth(); renderer.render(this.scene, c);
  }
  dispose() { this.bodies.dispose(); this.pose.tex.dispose(); this.blood.material.map!.dispose(); this.blood.material.dispose(); this.blood.geometry.dispose(); }
}
