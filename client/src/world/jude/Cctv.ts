// The two screens on the desk. Sixteen cameras, two of them on the screens, each picture drawn six times a second from the world as it
// stands: never both in one frame, never without somebody near enough to see them. What is broken, far below or too much for the machine is snow.
import * as THREE from 'three';
import { OPENING_SEC } from '../../../../shared/constants';
import { CUE, type WatchSnap } from '../../../../shared/protocol';
import { paintOf } from '../../entities/partMaterial';
import { Lights } from './Lights';
import { CORE, DESK, type Plan } from './plan';

const W = 256, H = 144, PERIOD = 1 / 6, FULL = 1 / 8, FOV = 72, NEAR = 14, FAR = 35;
/** FogExp2 that leaves 2% of what stands at FAR. */
const FOG = 1.98 / FAR;
/** The two in the basement never had a proper line (bits 14 and 15). */
const BLIND = 15;
/** A frame has to be made in this many seconds; ten in a row that were not, and the pictures stop. */
const SLOW = 0.0155, STREAK = 10;
/** How far away the middle of each picture is, and how high above the floor: `cameras()` in st_jude.rs. */
const REACH = [15.6, 13.9, 9.4, 11.2, 31.8, 22.2, 13.0, 10.1, 18.9, 15.7, 5.0, 19.4, 10.0, 23.6, 12.0, 13.2], AIM = 0.9;
/** The camera that is not in the directory: how long it is seen, not before, not sooner after the last time, how often in a shift, and the chance each time screen B is turned to another one. */
const GHOST = { cam: 17, sec: 1.6, after: OPENING_SEC + 120, apart: 100, most: 2, chance: 0.16 };
/** Somebody has moved a camera: when in the shift (the second time only in one shift out of two), and by how many degrees. */
const MOVED = { first: [110, 190], second: [240, 330], turn: [12, 20] };
/** Left out of the picture: weather, dust, and what only the player's eye needs. */
const NEVER = /^(motes|dust|mist|tracers|thrown|rain|fog|screen|pipe arcs|casters|grass|debris|clouds|bark|embers|stars|beacons)/;
/** All sixteen hang indoors: the woods, and what dresses other maps, are not worth a draw call. */
const OUTSIDE = /^(crowns|trunks|pebbles|stones|parish|hill|chapel|swinging|hanging|kit|jude_hatch|jude_grate)$/;
/** The walls each camera can see (names from Shell.ts): its own wing, and the hall or the morgue where it looks out of it. */
const WALLS = /^jude_(a|b|c|d|hub|deep)$/, SEES = ['a hub', 'a', 'a', 'a hub', 'b hub', 'b hub', 'b', 'b hub', 'c hub', 'c', 'c', 'd hub', 'd', 'd', 'deep a', 'deep', 'hub'].map(k => k.split(' ').map(n => `jude_${n}`));
const VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;
const FRAG = /* glsl */`
uniform sampler2D tRaw, tText; uniform float time, calm, snow, live; varying vec2 vUv;
float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
void main() {
  vec2 c = vUv * 2.0 - 1.0; float r = dot( c, c ); vec2 px = floor( vUv * vec2( ${W}.0, ${H}.0 ) ), uv = 0.5 + 0.5 * c * ( 0.91 + 0.045 * r );
  float tear = step( 0.990 - 0.30 * snow, hash( vec2( floor( px.y / 3.0 ), time ) ) ) * ( 1.0 - calm ); uv.x += ( hash( vec2( px.y, time ) ) - 0.5 ) * ( 0.003 + ( 0.05 + 0.2 * snow ) * tear );
  // It opens up by itself in the dark: the smallest mipmap is the average of the picture.
  vec3 raw = clamp( textureLod( tRaw, uv, 0.0 ).rgb, 0.0, 8.0 ), mean = clamp( textureLod( tRaw, vec2( 0.5 ), 8.0 ).rgb, 0.0, 8.0 ); const vec3 eye = vec3( 0.35, 0.5, 0.15 );
  float l = dot( raw, eye ), avg = dot( mean, eye ); if ( !( l >= 0.0 ) ) l = 0.0; if ( !( avg >= 0.0 ) ) avg = 0.1;
  l = 1.0 - exp( - l * clamp( 0.62 / ( avg + 0.003 ), 0.9, 44.0 ) ); l = mix( l, smoothstep( 0.05, 0.92, l ), 0.6 );
  float grain = hash( px + time * 91.0 ); l = 0.02 + 0.86 * l + ( grain - 0.5 ) * 0.13 * ( 1.0 - 0.5 * calm );
  float white = mix( grain * ( 0.42 + 0.4 * hash( vec2( floor( px.y / 9.0 ), time ) ) ), 0.20 + 0.10 * grain, calm ); l = mix( l, white, snow );
  l *= ( 0.78 + 0.22 * step( 0.5, fract( px.y * 0.5 ) ) ) * ( 1.0 - 0.30 * r ) * ( 1.0 + 0.10 * smoothstep( 0.10, 0.0, abs( fract( vUv.y + time * 0.043 ) - 0.5 ) ) * ( 1.0 - calm ) );
  vec3 col = max( l, 0.0 ) * vec3( 0.68, 0.95, 0.70 ) * live; vec4 t = texture2D( tText, vUv ); col = mix( col, t.rgb * 0.95, t.a );
  gl_FragColor = vec4( col + vec3( 0.004, 0.006, 0.004 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Screen { cam: number; out: THREE.WebGLRenderTarget; mat: THREE.ShaderMaterial; text: THREE.CanvasTexture; ink: CanvasRenderingContext2D | null; said: string; clock: number; snow: number; live: number; fresh: boolean; mesh: THREE.Mesh | null; own: THREE.Material | THREE.Material[] | null }

/** A body of the squad, standing with its arms down (the rig at rest), as one mesh. `ink` = flat black, else its own colours, as bright as `lit` says for a normal: by itself the tubes of the booth, seen from behind. */
export function stand(root: THREE.Object3D, ink: boolean, lit = (n: THREE.Vector3) => 0.16 + 0.75 * Math.max(0, n.y) + 0.35 * Math.max(0, n.z) + 0.22 * Math.abs(n.x)): THREE.BufferGeometry {
  const at: number[] = [], paint: number[] = [], v = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color(), q0 = new THREE.Quaternion();
  const walk = (o: THREE.Object3D, up: THREE.Matrix4) => {
    if (!o.visible && o !== root || /^(weaponMount|stump_|bleedEmitter)/.test(o.name)) return; const rest = o === root || /^(root|hips|spine_|neck$|head$|clavicle_|upperArm_|forearm_|hand_|thigh_|shin_|foot_)/.test(o.name) && !(o as THREE.Mesh).isMesh;
    const m = new THREE.Matrix4().compose(o === root ? v.set(0, 0, 0) : o.name === 'hips' ? v.set(0, 0.94, 0) : o.position, rest ? q0 : o.quaternion, o.scale).premultiply(up), mesh = o as THREE.Mesh, mat = mesh.material as THREE.Material;
    if (mesh.isMesh && !Array.isArray(mat) && !mat.transparent) {
      const g = mesh.geometry, p = g.attributes.position, nn = g.attributes.normal, turn = new THREE.Matrix3().getNormalMatrix(m); paintOf(mat, o.name, c); const count = g.index?.count ?? p.count;
      for (let i = 0; i < count; i++) {
        const k = g.index ? g.index.getX(i) : i; v.fromBufferAttribute(p, k).applyMatrix4(m); at.push(v.x, v.y, v.z); if (ink) { paint.push(0.0012, 0.0014, 0.0016); continue; }
        n.set(0, 1, 0); if (nn) n.fromBufferAttribute(nn, k).applyMatrix3(turn).normalize(); const e = lit(n); paint.push(c.r * e, c.g * e, c.b * e);
      }
    }
    for (const k of o.children) walk(k, m);
  };
  walk(root, new THREE.Matrix4()); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(paint, 3)); g.computeBoundingSphere(); return g;
}
const roll = (seed: number, n: number) => { const s = Math.sin(seed * 0.0137 + n * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Two live pictures at 6 a second each, or one at 8 for the whole screen, never two in one frame. Targets live as long as the app. */
export class Cctv {
  /** Reduced flashes: snow is a still grey that fades in, no tearing, no bursts. */
  gentle = false;
  /** 1 to 16: this one is on the whole screen, and nothing else is drawn. 0 = the two on the desk. */
  full = 0;
  /** Called with true before and with false after each picture. */
  lens: (feed: boolean, cam: number) => void = () => {};
  /** The picture for the whole screen, how much snow is on it, whether there is power, and whether nothing will come. */
  readonly big = { picture: null as THREE.Texture | null, snow: 1, live: 1, dead: false };
  /** The order of the three switches in wing B, from left to right as they hang; '' while nobody needs it. */
  get order(): string { if (!this.code) return ''; const seq = [...this.code].map(Number); return [2, 1, 0].map(n => { const at = seq.indexOf(n); return at < seq[3] ? '-' : String(at + 1); }).join(' · '); }
  /** For tests: pictures drawn so far, draw calls and triangles of the last one, seconds of snow because the machine is slow. */
  readonly stats = { passes: 0, calls: 0, triangles: 0, shed: 0, near: false };
  private two: Screen[]; private eye = new THREE.PerspectiveCamera(FOV, W / H, 0.12, FAR); private views: { p: THREE.Vector3; to: THREE.Vector3 }[] = [];
  private plan: Plan | null = null; private clutter: readonly THREE.Object3D[] = []; private leave: THREE.Object3D[] = []; private viewers: { at: THREE.Vector3; was: THREE.Vector3 }[] = []; private walls: THREE.Object3D[] = []; private hidden: THREE.Object3D[] = []; private sorted = 0;
  private ghost = 0; private seen = 0; private last = -Infinity; private moves: { at: number; cam: number; deg: number }[] = []; private exits: THREE.Vector3[] = []; private odd = new Set<number>(); private you: THREE.Mesh; private it: THREE.Mesh;
  private bits = 0; private out = false; private code = ''; private clear_ = new Float32Array(17); private burst = new Float32Array(17); private breach = 0; private t = 0; private mark = -1; private pace = 1 / 60; private streak = 0; private shed = 0; private spared = 0;

  constructor(readonly scene: THREE.Scene, readonly renderer: THREE.WebGLRenderer) {
    this.two = [0, 1].map(i => {
      const out = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }), c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; const text = new THREE.CanvasTexture(c); text.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.ShaderMaterial({ name: 'cctv', vertexShader: VERT, fragmentShader: FRAG, uniforms: { tRaw: { value: out.texture }, tText: { value: text }, time: { value: 0 }, calm: { value: 0 }, snow: { value: 1 }, live: { value: 1 } } });
      return { cam: i ? 9 : 1, out, mat, text, ink: c.getContext('2d'), said: '', clock: 0, snow: 1, live: 1, fresh: false, mesh: null, own: null };
    });
    this.big.picture = this.two[0].out.texture;
    // Two bodies that stand in the world only while camera seventeen looks. Unlit, so their shader does not depend on the lamps.
    const flat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), none = new THREE.BufferGeometry(); none.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)); none.setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    [this.you, this.it] = ['you', 'it'].map(name => { const m = new THREE.Mesh(none, flat); m.name = `cam17_${name}`; m.matrixAutoUpdate = false; m.visible = false; scene.add(m); return m; });
    const first = new THREE.Mesh(none, flat), rt = renderer.getRenderTarget(); renderer.setRenderTarget(this.two[1].out); renderer.compile(first, this.eye, scene); renderer.setRenderTarget(rt);
    // Now, not when somebody first walks up to the desk.
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.two[0].mat), was = renderer.getRenderTarget(); renderer.setRenderTarget(this.two[1].out); renderer.compile(quad, this.eye); renderer.setRenderTarget(was); quad.geometry.dispose();
  }

  build(plan: Plan, screens: readonly THREE.Mesh[], clutter: readonly THREE.Object3D[]): void {
    this.clear(); this.plan = plan; this.clutter = clutter;
    for (let n = 1; n <= 16; n++) {
      const m = plan.one(`cam_${String(n).padStart(2, '0')}`), p = new THREE.Vector3(0, 3, 0), yaw = m?.yaw ?? 0; if (m) p.fromArray(m.p); const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), d = REACH[n - 1], to = p.clone().addScaledVector(f, d); to.y = (n >= BLIND ? -4 : n === 14 ? 4 : 0) + AIM;
      this.views.push({ p: p.addScaledVector(f, 0.34), to }); // in front of its own housing
    }
    this.views.push({ p: new THREE.Vector3(2.1, CORE + 3.2, -3.9), to: new THREE.Vector3(0, CORE + 1.0, 2.9) });
    const w = plan.w, r = (n: number) => roll(w.seed, n), span = (o: readonly number[], n: number) => o[0] + (o[1] - o[0]) * r(n), pick = (n: number) => 1 + Math.floor(r(n) * 14);
    this.exits = [DESK.clone(), ...w.breakables.filter(b => b.kind === 'door' || b.kind === 'shutter').map(b => new THREE.Vector3(...b.p))];
    this.moves = [{ at: OPENING_SEC + span(MOVED.first, 1), cam: pick(2), deg: span(MOVED.turn, 3) }]; if (r(4) < 0.5) this.moves.push({ at: OPENING_SEC + span(MOVED.second, 5), cam: pick(6), deg: span(MOVED.turn, 7) });
    this.two.forEach((s, i) => { const m = screens[i]; if (!m) return; s.mesh = m; s.own = m.material; m.material = s.mat; });
  }
  clear(): void {
    for (const s of this.two) { if (s.mesh && s.own) s.mesh.material = s.own; s.mesh = s.own = null; s.snow = 1; s.live = 1; s.fresh = false; s.clock = 0; } this.two[0].cam = 1; this.two[1].cam = 9;
    this.t = this.ghost = this.seen = 0; this.last = -Infinity; this.moves = []; this.exits = []; this.odd.clear(); this.strip(); this.you.visible = this.it.visible = false;
    this.plan = null; this.clutter = []; this.views = []; this.leave.length = this.walls.length = this.viewers.length = 0; this.bits = this.breach = this.streak = this.shed = this.spared = 0; this.out = this.stats.near = false; this.code = ''; this.clear_.fill(0); this.burst.fill(0); this.mark = -1;
  }
  cue(id: number, b: Uint8Array): void {
    if (id === CUE.breach) this.breach = 3.5; if (id !== CUE.cam) return; const n = b[0]; if (n < 1 || n > 16) return;
    if (b[1] < 2) this.bits = b[1] ? this.bits | 1 << n - 1 : this.bits & ~(1 << n - 1);
    // Half a second: of picture where there never is one, of snow where there is. Whoever wants no flashes gets a slow second instead.
    else if (n >= BLIND) { this.clear_[n] = this.gentle ? 1.2 : 0.5; for (const s of this.two) if (s.cam === n) s.clock = PERIOD; } else this.burst[n] = 0.5;
  }
  sync(s: WatchSnap): void { this.bits = s.cams; this.out = (s.flags & 1) !== 0; const t = s.task; this.code = t?.kind === 'code' ? `${t.code.join('')}${t.step}` : ''; }

  /** One of them is turned a little, towards the nearest way out of its picture or the booth, and stays so. The same one for everybody, as soon as it is on nobody's screen here. */
  private move(cams: readonly [number, number]) {
    const m = this.moves[0]; if (!m || this.t < m.at || cams.includes(m.cam) || this.two.some(s => s.cam === m.cam)) return; this.moves.shift();
    const v = this.views[m.cam - 1], yaw = Math.atan2(v.to.x - v.p.x, v.to.z - v.p.z); let by = m.deg, near = Infinity;
    for (const e of this.exits) { const x = e.x - v.p.x, z = e.z - v.p.z, d = Math.hypot(x, z), a = Math.atan2(Math.sin(Math.atan2(x, z) - yaw), Math.cos(Math.atan2(x, z) - yaw)); if (d > 1 && d < near && Math.abs(a) > 0.2) { near = d; by = Math.sign(a) * m.deg; } }
    v.to.sub(v.p).applyAxisAngle(UP, by * Math.PI / 180).add(v.p); this.odd.add(m.cam);
  }
  private strip() { for (const m of [this.you, this.it]) if (m.geometry.attributes.position.count > 1) { m.geometry.dispose(); m.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)).setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 0], 3)); } }
  /** The one at the desk, and somebody of the same build two metres behind. Nobody else will ever see either. False = there is no body to show. */
  private haunt(eye: THREE.Vector3): boolean {
    let who: THREE.Object3D | null = null, near = 1.2; for (const o of this.scene.children) { const d = Math.hypot(o.position.x - eye.x, o.position.z - eye.z); if (d >= near || Math.abs(eye.y - o.position.y) > 2.5) continue; const b = o.getObjectByName('hips'); if (b) { near = d; who = b; } }
    while (who && who.name !== 'root' && who.parent && who.parent.parent !== this.scene) who = who.parent; if (!who) return false;
    if (this.you.geometry.attributes.position.count <= 1) { this.you.geometry = stand(who, false); this.it.geometry = stand(who, true); }
    this.you.matrix.makeTranslation(eye.x, CORE, eye.z); this.it.matrix.makeRotationY(0.06).setPosition(eye.x - 0.42, CORE, eye.z - 2); for (const m of [this.you, this.it]) m.matrixWorld.copy(m.matrix); const v = this.views[GHOST.cam - 1]; v.p.set(eye.x + 1.9, CORE + 3.1, Math.max(-5.6, eye.z - 5.6)); v.to.set(eye.x - 0.2, CORE + 0.95, eye.z - 0.7); return true;
  }

  /** Before the main pass. `eye` = the player's camera, `cams` = 1..16 or 0. */
  render(dt: number, eye: THREE.Vector3, cams: readonly [number, number]): void {
    if (!this.plan || !this.two[0].mesh) return; this.t += dt; const near = eye.distanceToSquared(DESK) < NEAR * NEAR, soft = this.gentle; if (this.full) this.shed = this.streak = 0; else this.strain(dt, near);
    for (let n = 1; n <= 16; n++) { this.clear_[n] = Math.max(0, this.clear_[n] - dt); this.burst[n] = Math.max(0, this.burst[n] - dt); } this.breach = Math.max(0, this.breach - dt);
    if (near && (!this.stats.near || (this.sorted -= dt) <= 0)) this.sort(); this.move(cams); if (near && !this.stats.near) { this.two[0].clock = PERIOD; this.two[1].clock = PERIOD / 2; } this.stats.near = near; if (!near) return;
    let due: Screen | null = null; const time = Math.floor(this.t * (soft ? 2 : 15)) % 977;
    this.two.forEach((s, i) => {
      if (!s.mesh || (this.full && i)) return; const want = i ? cams[1] : this.full || cams[0]; if (want > 0 && want <= 16 && want !== s.cam) {
        const turned = s.cam; s.cam = want; s.fresh = false; s.clock = PERIOD; if (!soft) s.snow = 1; if (i === 1) this.ghost = 0;
        if (i === 1 && turned !== want && want < BLIND && !this.out && !this.shed && !(this.bits >> want - 1 & 1) && !this.code && this.seen < GHOST.most && this.t > GHOST.after && this.t - this.last > GHOST.apart && Math.random() < GHOST.chance && this.haunt(eye)) { this.ghost = GHOST.sec; this.seen++; this.last = this.t; }
      } else if (i === 1 && this.ghost > 0 && (this.ghost -= dt) <= 0) { this.ghost = 0; s.fresh = false; s.clock = PERIOD; if (!soft) s.snow = 1; }
      const every = this.full ? FULL : PERIOD, n = this.shown(s), blind = n >= BLIND && n < GHOST.cam && this.clear_[n] <= 0, dead = blind || (n < GHOST.cam && this.bits >> n - 1 & 1) === 1 && this.clear_[n] <= 0 || this.shed > 0, off = this.out;
      s.clock = Math.min(s.clock + dt, PERIOD * 1.5); if (!dead && !off && s.clock >= every && (!due || s.clock > due.clock)) due = s;
      // In the basement the last picture that came through stays behind the snow, only just.
      let snow = !s.fresh ? 1 : dead ? blind && !this.shed ? 0.93 : 1 : this.burst[n] > 0 ? 0.85 : 0; if (this.breach > 0) snow = Math.max(snow, soft ? 0.3 : Math.sin(this.breach * 31) * Math.sin(this.breach * 7.3) > 0.1 ? 0.8 : 0.15);
      s.snow += THREE.MathUtils.clamp(snow - s.snow, -dt * (soft ? 1.6 : 7), dt * (soft ? 1.6 : 14)); s.live += THREE.MathUtils.clamp((off ? 0 : 1) - s.live, -dt * (soft ? 0.8 : 9), dt * (soft ? 0.8 : 3));
      const u = s.mat.uniforms; u.time.value = time + i * 41; u.calm.value = soft ? 1 : 0; u.snow.value = s.snow; u.live.value = s.live; if (!i) { this.big.snow = s.snow; this.big.live = s.live; this.big.dead = dead; } this.write(s, i, dead, off);
    });
    if (due) this.shoot(due);
  }

  /** What a screen really shows. */
  private shown(s: Screen): number { return this.ghost > 0 && s === this.two[1] ? GHOST.cam : s.cam; }

  /** Too slow, ten frames in a row: no pictures for a while. A display that waits for its own 60 Hz is not slow, so a frame must be over the budget and late.
   *  If it is no faster without them, they were not the reason, and somebody has a desk to run: then they come back and stay for half a minute. */
  private strain(dt: number, near: boolean) {
    this.pace += (Math.min(dt, 0.04) - this.pace) * 0.25; const late = this.pace > Math.max(SLOW, 1 / 60 * 1.12); this.spared = Math.max(0, this.spared - dt);
    if (this.shed > 0) { this.stats.shed += dt; if (!late) this.streak++; else this.streak = 0; this.shed -= dt; if (this.shed <= 0 || this.streak > 60) { this.spared = late ? 30 : 4; this.shed = this.streak = 0; } return; }
    this.streak = near && late && this.spared <= 0 ? this.streak + 1 : 0; if (this.streak >= STREAK) { this.shed = 3; this.streak = 0; }
  }

  /** What no camera needs to see. Never something with a lamp in it: the number of lamps is compiled into every shader. */
  private sort() {
    this.sorted = 5; this.leave.length = this.walls.length = this.viewers.length = 0; const dark = (o: THREE.Object3D) => { let ok = true; o.traverse(c => { if ((c as THREE.Light).isLight) ok = false; }); return ok; };
    this.scene.traverse(o => { if ((NEVER.test(o.name) || OUTSIDE.test(o.name) || (o as THREE.Points).isPoints) && dark(o)) this.leave.push(o); else if (WALLS.test(o.name) && dark(o)) this.walls.push(o); const v = (o as unknown as { viewer?: THREE.Vector3 }).viewer; if (v?.isVector3) this.viewers.push({ at: v, was: new THREE.Vector3() }); });
    for (const o of this.clutter) if (dark(o)) this.leave.push(o); for (const s of this.two) if (s.mesh) this.leave.push(s.mesh);
  }

  private shoot(s: Screen) {
    const R = this.renderer, S = this.scene, info = R.info.render; if (info.frame === this.mark) return; // nothing was drawn since the last picture: this is still the same frame
    const n = this.shown(s), ghost = n === GHOST.cam, v = this.views[n - 1], fog = S.fog as THREE.FogExp2 | null, thick = fog?.density ?? 0, target = R.getRenderTarget(), shadows = R.shadowMap.autoUpdate, due = R.shadowMap.needsUpdate, auto = S.matrixWorldAutoUpdate, wipe = R.autoClear, calls = info.calls, tris = info.triangles;
    s.clock = Math.min(s.clock - (this.full ? FULL : PERIOD), PERIOD / 2); this.eye.position.copy(v.p); this.eye.lookAt(v.to); this.eye.fov = ghost ? 36 : FOV; this.lens(true, n); this.eye.updateProjectionMatrix(); this.eye.updateMatrixWorld(true); const lights = Lights.now;
    try {
      this.you.visible = this.it.visible = ghost; for (const o of this.leave) if (o.visible && !(ghost && o === this.two[0].mesh)) { o.visible = false; this.hidden.push(o); } for (const o of this.walls) if (o.visible && !SEES[n - 1].includes(o.name) && !(o.name === 'jude_hub' && this.odd.has(n))) { o.visible = false; this.hidden.push(o); } for (const o of this.viewers) o.was.copy(o.at);
      lights?.borrow(_p.copy(v.to).sub(v.p).multiplyScalar(0.45).add(v.p)); if (fog) fog.density = Math.max(thick, FOG);
      R.shadowMap.autoUpdate = R.shadowMap.needsUpdate = false; S.matrixWorldAutoUpdate = false; R.autoClear = false; R.setRenderTarget(s.out); R.clear(); R.render(S, this.eye); s.fresh = true;
    } finally {
      this.you.visible = this.it.visible = false;
      R.setRenderTarget(target); R.autoClear = wipe; R.shadowMap.autoUpdate = shadows; R.shadowMap.needsUpdate = due; S.matrixWorldAutoUpdate = auto; if (fog) fog.density = thick; lights?.giveBack();
      for (const o of this.viewers) o.at.copy(o.was); for (const o of this.hidden) o.visible = true; this.hidden.length = 0; this.lens(false, n);
    }
    this.mark = info.frame; this.stats.passes++; this.stats.calls = info.calls - calls; this.stats.triangles = info.triangles - tris;
  }

  /** Number, name of the fault, and on screen B the order of the three switches in wing B, as one sees them standing in front of them. */
  private write(s: Screen, i: number, dead: boolean, off: boolean) {
    const code = i === 1 && !off ? this.code : '', fault = off ? 'NO POWER' : dead ? 'NO SIGNAL' : '', n = this.shown(s), key = `${n}${fault}${code}`; if (key === s.said || !s.ink) return; s.said = key;
    const g = s.ink, w = g.canvas.width, h = g.canvas.height, font = (px: number) => { g.font = `700 ${px}px ui-monospace, 'DejaVu Sans Mono', monospace`; }; g.clearRect(0, 0, w, h); g.textBaseline = 'middle'; g.fillStyle = off ? '#3a4a3c' : '#d6f2da'; g.textAlign = 'left'; font(38); g.fillText(`CAM ${String(n).padStart(2, '0')}`, 22, 34);
    g.textAlign = 'right'; font(24); if (!off) g.fillText('REC', w - 22, 32); if (fault && !code) { g.textAlign = 'center'; font(30); g.fillText(fault, w / 2, h / 2); }
    if (code) {
      const seq = [...code].map(Number), step = seq[3]; g.fillStyle = 'rgba(4,10,5,0.86)'; g.fillRect(56, 82, w - 112, 168); g.textAlign = 'center'; g.fillStyle = '#d6f2da'; font(24); g.fillText('WING B SWITCHES, IN ORDER', w / 2, 106);
      // code_0 hangs furthest west; who faces that wall has it on the right.
      [2, 1, 0].forEach((n, k) => { const at = seq.indexOf(n), x = w / 2 + (k - 1) * 122, done = at < step; g.lineWidth = 4; g.strokeStyle = g.fillStyle = done ? '#55705a' : at === step ? '#ffe9a0' : '#d6f2da'; g.strokeRect(x - 48, 130, 96, 100); font(68); g.fillText(done ? '-' : String(at + 1), x, 184); });
    }
    s.text.needsUpdate = true;
  }
  dispose(): void { this.clear(); for (const s of this.two) { s.out.dispose(); s.text.dispose(); s.mat.dispose(); } }
}
const _p = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
