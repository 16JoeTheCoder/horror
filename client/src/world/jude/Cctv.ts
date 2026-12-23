// The two screens on the desk. Sixteen cameras, two of them on the screens, each picture drawn six times a second from the world as it
// stands: never both in one frame, never without somebody near enough to see them. What is broken, far below or too much for the machine is snow.
import * as THREE from 'three';
import { CUE, type WatchSnap } from '../../../../shared/protocol';
import { Lights } from './Lights';
import { DESK, type Plan } from './plan';

const W = 256, H = 144, PERIOD = 1 / 6, NEAR = 14, FAR = 35;
/** FogExp2 that leaves 2% of what stands at FAR. */
const FOG = 1.98 / FAR;
/** The two in the basement never had a proper line (bits 14 and 15). */
const BLIND = 15;
/** A frame has to be made in this many seconds; ten in a row that were not, and the pictures stop. */
const SLOW = 0.0155, STREAK = 10;
/** How far away the middle of each picture is, and how high above the floor: `cameras()` in st_jude.rs. */
const REACH = [15.6, 13.9, 9.4, 11.2, 31.8, 22.2, 13.0, 10.1, 18.9, 15.7, 5.0, 19.4, 10.0, 23.6, 12.0, 13.2], AIM = 0.9;
/** Left out of the picture: weather, dust, and what only the player's eye needs. */
const NEVER = /^(motes|dust|mist|tracers|thrown|rain|fog|screen|pipe arcs|casters|grass|debris|clouds|bark|embers|stars)/;
/** All sixteen hang indoors: the woods, and what dresses other maps, are not worth a draw call. */
const OUTSIDE = /^(crowns|trunks|pebbles|stones|parish|hill|chapel|swinging|hanging|kit|jude_hatch|jude_grate)$/;
/** The walls each camera can see (names from Shell.ts): its own wing, and the hall or the morgue where it looks out of it. */
const WALLS = /^jude_(a|b|c|d|hub|deep)$/, SEES = ['a hub', 'a', 'a', 'a hub', 'b hub', 'b hub', 'b', 'b hub', 'c hub', 'c', 'c', 'd hub', 'd', 'd', 'deep a', 'deep'].map(k => k.split(' ').map(n => `jude_${n}`));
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
  l = 1.0 - exp( - l * clamp( 0.42 / ( avg + 0.004 ), 0.8, 26.0 ) );
  float grain = hash( px + time * 91.0 ); l = 0.02 + 0.86 * l + ( grain - 0.5 ) * 0.13 * ( 1.0 - 0.5 * calm );
  float white = mix( grain * ( 0.42 + 0.4 * hash( vec2( floor( px.y / 9.0 ), time ) ) ), 0.20 + 0.10 * grain, calm ); l = mix( l, white, snow );
  l *= ( 0.78 + 0.22 * step( 0.5, fract( px.y * 0.5 ) ) ) * ( 1.0 - 0.30 * r ) * ( 1.0 + 0.10 * smoothstep( 0.10, 0.0, abs( fract( vUv.y + time * 0.043 ) - 0.5 ) ) * ( 1.0 - calm ) );
  vec3 col = max( l, 0.0 ) * vec3( 0.68, 0.95, 0.70 ) * live; vec4 t = texture2D( tText, vUv ); col = mix( col, t.rgb * 0.95, t.a );
  gl_FragColor = vec4( col + vec3( 0.004, 0.006, 0.004 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Screen { cam: number; out: THREE.WebGLRenderTarget; mat: THREE.ShaderMaterial; text: THREE.CanvasTexture; ink: CanvasRenderingContext2D | null; said: string; clock: number; snow: number; live: number; fresh: boolean; mesh: THREE.Mesh | null; own: THREE.Material | THREE.Material[] | null }

/** Two live pictures at 6 a second each, never two in one frame. Targets live as long as the app. */
export class Cctv {
  /** Reduced flashes: snow is a still grey that fades in, no tearing, no bursts. */
  gentle = false;
  /** For tests: pictures drawn so far, draw calls and triangles of the last one, seconds of snow because the machine is slow. */
  readonly stats = { passes: 0, calls: 0, triangles: 0, shed: 0, near: false };
  private two: Screen[]; private eye = new THREE.PerspectiveCamera(58, W / H, 0.12, FAR); private views: { p: THREE.Vector3; to: THREE.Vector3 }[] = [];
  private plan: Plan | null = null; private clutter: readonly THREE.Object3D[] = []; private leave: THREE.Object3D[] = []; private viewers: { at: THREE.Vector3; was: THREE.Vector3 }[] = []; private walls: THREE.Object3D[] = []; private hidden: THREE.Object3D[] = []; private sorted = 0;
  private bits = 0; private out = false; private code = ''; private clear_ = new Float32Array(17); private burst = new Float32Array(17); private breach = 0; private t = 0; private mark = -1; private pace = 1 / 60; private streak = 0; private shed = 0; private spared = 0;

  constructor(readonly scene: THREE.Scene, readonly renderer: THREE.WebGLRenderer) {
    this.two = [0, 1].map(i => {
      const out = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }), c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; const text = new THREE.CanvasTexture(c); text.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.ShaderMaterial({ name: 'cctv', vertexShader: VERT, fragmentShader: FRAG, uniforms: { tRaw: { value: out.texture }, tText: { value: text }, time: { value: 0 }, calm: { value: 0 }, snow: { value: 1 }, live: { value: 1 } } });
      return { cam: i ? 9 : 1, out, mat, text, ink: c.getContext('2d'), said: '', clock: 0, snow: 1, live: 1, fresh: false, mesh: null, own: null };
    });
    // Now, not when somebody first walks up to the desk.
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.two[0].mat), was = renderer.getRenderTarget(); renderer.setRenderTarget(this.two[1].out); renderer.compile(quad, this.eye); renderer.setRenderTarget(was); quad.geometry.dispose();
  }

  build(plan: Plan, screens: readonly THREE.Mesh[], clutter: readonly THREE.Object3D[]): void {
    this.clear(); this.plan = plan; this.clutter = clutter;
    for (let n = 1; n <= 16; n++) {
      const m = plan.one(`cam_${String(n).padStart(2, '0')}`), p = new THREE.Vector3(0, 3, 0), yaw = m?.yaw ?? 0; if (m) p.fromArray(m.p); const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), d = REACH[n - 1], to = p.clone().addScaledVector(f, d); to.y = (n >= BLIND ? -4 : n === 14 ? 4 : 0) + AIM;
      this.views.push({ p: p.addScaledVector(f, 0.34), to }); // in front of its own housing
    }
    this.two.forEach((s, i) => { const m = screens[i]; if (!m) return; s.mesh = m; s.own = m.material; m.material = s.mat; });
  }
  clear(): void {
    for (const s of this.two) { if (s.mesh && s.own) s.mesh.material = s.own; s.mesh = s.own = null; s.snow = 1; s.live = 1; s.fresh = false; s.clock = 0; } this.two[0].cam = 1; this.two[1].cam = 9;
    this.plan = null; this.clutter = []; this.views = []; this.leave.length = this.walls.length = this.viewers.length = 0; this.bits = this.breach = this.streak = this.shed = this.spared = 0; this.out = this.stats.near = false; this.code = ''; this.clear_.fill(0); this.burst.fill(0); this.mark = -1;
  }
  cue(id: number, b: Uint8Array): void {
    if (id === CUE.breach) this.breach = 3.5; if (id !== CUE.cam) return; const n = b[0]; if (n < 1 || n > 16) return;
    if (b[1] < 2) this.bits = b[1] ? this.bits | 1 << n - 1 : this.bits & ~(1 << n - 1);
    // Half a second: of picture where there never is one, of snow where there is. Whoever wants no flashes gets a slow second instead.
    else if (n >= BLIND) { this.clear_[n] = this.gentle ? 1.2 : 0.5; for (const s of this.two) if (s.cam === n) s.clock = PERIOD; } else this.burst[n] = 0.5;
  }
  sync(s: WatchSnap): void { this.bits = s.cams; this.out = (s.flags & 1) !== 0; const t = s.task; this.code = t?.kind === 'code' ? `${t.code.join('')}${t.step}` : ''; }

  /** Before the main pass. `eye` = the player's camera, `cams` = 1..16 or 0. */
  render(dt: number, eye: THREE.Vector3, cams: readonly [number, number]): void {
    if (!this.plan || !this.two[0].mesh) return; this.t += dt; const near = eye.distanceToSquared(DESK) < NEAR * NEAR, soft = this.gentle; this.strain(dt, near);
    for (let n = 1; n <= 16; n++) { this.clear_[n] = Math.max(0, this.clear_[n] - dt); this.burst[n] = Math.max(0, this.burst[n] - dt); } this.breach = Math.max(0, this.breach - dt);
    if (near && (!this.stats.near || (this.sorted -= dt) <= 0)) this.sort(); if (near && !this.stats.near) { this.two[0].clock = PERIOD; this.two[1].clock = PERIOD / 2; } this.stats.near = near; if (!near) return;
    let due: Screen | null = null; const time = Math.floor(this.t * (soft ? 2 : 15)) % 977;
    this.two.forEach((s, i) => {
      if (!s.mesh) return; const want = cams[i]; if (want > 0 && want <= 16 && want !== s.cam) { s.cam = want; s.fresh = false; s.clock = PERIOD; if (!soft) s.snow = 1; }
      const n = s.cam, blind = n >= BLIND && this.clear_[n] <= 0, dead = blind || (this.bits >> n - 1 & 1) === 1 && this.clear_[n] <= 0 || this.shed > 0, off = this.out;
      s.clock = Math.min(s.clock + dt, PERIOD * 1.5); if (!dead && !off && s.clock >= PERIOD && (!due || s.clock > due.clock)) due = s;
      // In the basement the last picture that came through stays behind the snow, only just.
      let snow = !s.fresh ? 1 : dead ? blind && !this.shed ? 0.93 : 1 : this.burst[n] > 0 ? 0.85 : 0; if (this.breach > 0) snow = Math.max(snow, soft ? 0.3 : Math.sin(this.breach * 31) * Math.sin(this.breach * 7.3) > 0.1 ? 0.8 : 0.15);
      s.snow += THREE.MathUtils.clamp(snow - s.snow, -dt * (soft ? 1.6 : 7), dt * (soft ? 1.6 : 14)); s.live += THREE.MathUtils.clamp((off ? 0 : 1) - s.live, -dt * (soft ? 0.8 : 9), dt * (soft ? 0.8 : 3));
      const u = s.mat.uniforms; u.time.value = time + i * 41; u.calm.value = soft ? 1 : 0; u.snow.value = s.snow; u.live.value = s.live; this.write(s, i, dead, off);
    });
    if (due) this.shoot(due);
  }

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
    const v = this.views[s.cam - 1], fog = S.fog as THREE.FogExp2 | null, thick = fog?.density ?? 0, target = R.getRenderTarget(), shadows = R.shadowMap.autoUpdate, due = R.shadowMap.needsUpdate, auto = S.matrixWorldAutoUpdate, wipe = R.autoClear, calls = info.calls, tris = info.triangles;
    s.clock = Math.min(s.clock - PERIOD, PERIOD / 2); this.eye.position.copy(v.p); this.eye.lookAt(v.to); this.eye.updateMatrixWorld(true); const lights = Lights.now;
    try {
      for (const o of this.leave) if (o.visible) { o.visible = false; this.hidden.push(o); } for (const o of this.walls) if (o.visible && !SEES[s.cam - 1].includes(o.name)) { o.visible = false; this.hidden.push(o); } for (const o of this.viewers) o.was.copy(o.at);
      lights?.borrow(_p.copy(v.to).sub(v.p).multiplyScalar(0.45).add(v.p)); if (fog) fog.density = Math.max(thick, FOG);
      R.shadowMap.autoUpdate = R.shadowMap.needsUpdate = false; S.matrixWorldAutoUpdate = false; R.autoClear = false; R.setRenderTarget(s.out); R.clear(); R.render(S, this.eye); s.fresh = true;
    } finally {
      R.setRenderTarget(target); R.autoClear = wipe; R.shadowMap.autoUpdate = shadows; R.shadowMap.needsUpdate = due; S.matrixWorldAutoUpdate = auto; if (fog) fog.density = thick; lights?.giveBack();
      for (const o of this.viewers) o.at.copy(o.was); for (const o of this.hidden) o.visible = true; this.hidden.length = 0;
    }
    this.mark = info.frame; this.stats.passes++; this.stats.calls = info.calls - calls; this.stats.triangles = info.triangles - tris;
  }

  /** Number, name of the fault, and on screen B the order of the three switches in wing B, as one sees them standing in front of them. */
  private write(s: Screen, i: number, dead: boolean, off: boolean) {
    const code = i === 1 && !off ? this.code : '', fault = off ? 'NO POWER' : dead ? 'NO SIGNAL' : '', key = `${s.cam}${fault}${code}`; if (key === s.said || !s.ink) return; s.said = key;
    const g = s.ink, w = g.canvas.width, h = g.canvas.height, font = (px: number) => { g.font = `700 ${px}px ui-monospace, 'DejaVu Sans Mono', monospace`; }; g.clearRect(0, 0, w, h); g.textBaseline = 'middle'; g.fillStyle = off ? '#3a4a3c' : '#d6f2da'; g.textAlign = 'left'; font(38); g.fillText(`CAM ${String(s.cam).padStart(2, '0')}`, 22, 34);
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
const _p = new THREE.Vector3();
