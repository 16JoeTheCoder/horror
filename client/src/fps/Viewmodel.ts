// First-person arms and weapon: the player's own skinned rig, arms only, in a depth-cleared pass.
// Arms and weapon are one batched draw call, the muzzle flash is the other.
// The same CharacterAnimController plays recoil, reload, jam and swing, so both views always agree.
import * as THREE from 'three';
import type { CharacterAnimController } from '../entities/CharacterAnimController';
import { CHOP_JOINTS } from '../entities/CharacterAnimController';
import { STANCES, type CharacterAssets } from '../entities/Characters';
import { PartBatch } from '../entities/PartBatch';
import { PUMP, dress as equip, pumpAt, rack } from '../entities/Weapons';
import { FlashGate, flashGeo } from '../fx/Effects';
import { dress, type Curl } from './ArmShapes';
import { type HandTask, type Palm } from './Hands';
import { FreeHands } from './hands/FreeHands';
import { tint } from './Torch';

const ARM = /^(upperArm|forearm|hand)_[lr]$/;
// Weapon grip position in camera space, from the hip. Aimed, the eye goes behind the real sights: see RELIEF.
const HIP = [new THREE.Vector3(0.17, -0.24, -0.47), new THREE.Vector3(0.14, -0.20, -0.68), new THREE.Vector3(0.18, -0.145, -0.60), new THREE.Vector3(0.165, -0.255, -0.45)];
/** Metres from the eye to the rear sight, rifle, pistol, (pipe,) shotgun; to the glass of a red dot it is GLASS more. The aimed lens is a little narrower than the one from the hip. */
const RELIEF = [0.22, 0.34, 0, 0.23], GLASS = 0.02, HIP_FOV = 52, ADS_FOV = 44;
// Both arms hang from shoulders of their own, just outside the picture: from the body's real one the left arm is as good as
// straight when it reaches the handguard, and the right one shows its open end. Camera space; elbows bend towards ELBOW.
const SHOULDER = [new THREE.Vector3(-0.17, -0.37, -0.36), new THREE.Vector3(-0.19, -0.36, -0.34), new THREE.Vector3(-0.17, -0.37, -0.36), new THREE.Vector3(-0.17, -0.37, -0.36)];
const ELBOW = new THREE.Vector3(-0.86, -0.50, 0.12).normalize(), TUCKED = new THREE.Vector3(-0.30, -0.95, 0.10).normalize(), STRETCH = 0.90;
const WARM = new THREE.Color(0xfff0d0);
const RIGHT = new THREE.Vector3(0.34, -0.44, -0.30), ELBOW_R = new THREE.Vector3(0.55, -0.82, 0.10).normalize(), SPREAD = new THREE.Vector3(0.72, -0.68, 0.10).normalize();
/** Support hand in the weapon's own space: where the middle of the palm lies, the way back to the wrist, and where the back of the hand looks.
 *  Rifle: from below, fingers forward and across. Pistol: cupped round the other hand from the left. Pipe: at the end of it, below the right hand. Shotgun: under the pump, and along with it. */
const HOLDS = [{ palm: [0.004, 0.074, 0.285], wrist: [0.60, -0.40, -0.69], back: [0, -1, 0] }, { palm: [0.021, -0.034, 0.016], wrist: [0.42, -0.62, -0.66], back: [1, -0.15, 0.2] }, { palm: [0, -0.118, 0], wrist: [0.22, -0.62, -0.75], back: [1, 0, 0.3] }, { palm: [0.004, 0.074, 0.285], wrist: [0.60, -0.40, -0.69], back: [0, -1, 0] }];
const IN_HAND = new THREE.Vector3(-0.030, -0.088, 0.006);
/** Shoulders and elbows of arms that hold something else than a gun; the right one mirrors x. */
const FREE = new THREE.Vector3(-0.30, -0.46, -0.24), FREE_ELBOW = new THREE.Vector3(-0.72, -0.68, 0.10).normalize(), _p = new THREE.Vector3(), _pq = new THREE.Quaternion(), _f = new THREE.Vector3(), _fe = new THREE.Vector3();
const _t = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _e = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _hq = new THREE.Quaternion(), _ru = new THREE.Quaternion(), _rf = new THREE.Quaternion(), _w = new THREE.Quaternion();
const _torchPos = new THREE.Vector3();
/** Rotation whose y runs along `y` and whose x is as near to `x` as that allows. */
const frame = (x: THREE.Vector3, y: THREE.Vector3, out: THREE.Quaternion) => { _y.copy(y).normalize(); _x.copy(x).addScaledVector(_y, -x.dot(_y)).normalize(); return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z.crossVectors(_x, _y))); };

const ARM_R = ['upperArm_r', 'forearm_r', 'hand_r'] as const;
interface Spot { p: THREE.Vector3; q: THREE.Quaternion }
/** Where the left hand is, in the weapon's space, when its palm lies on `palm`. */
const spot = (palm: readonly number[], wrist: readonly number[], back: readonly number[]): Spot => { const q = frame(_o.fromArray(back), _e.fromArray(wrist), new THREE.Quaternion()); return { p: _t.copy(IN_HAND).applyQuaternion(q).negate().add(_s.fromArray(palm)).clone(), q }; };
const GRIPS = HOLDS.map(h => spot(h.palm, h.wrist, h.back));
// Reload and jam are made for this camera: the clips were made for people who watch from outside, and swing a sleeve through
// the lens. The gun tips over so its magazine shows, and the left hand takes the magazine out, away and back.
/** Palm on the magazine, from its socket. */
const ON_MAG = [[0.016, -0.095, 0.012], [0.014, -0.004, -0.006]], MAG_WRIST = [0.42, -0.42, -0.80], BACK_OUT = [1, 0.1, 0.1];
/** Slap: palm on the receiver, and how far the hand draws back from it. */
const SLAP = spot([0.036, 0.095, 0.02], [0.45, -0.45, -0.77], BACK_OUT), DRAW = new THREE.Vector3(0.13, 0.03, -0.05);
/** Seconds, 0 = the hold and 1 = the magazine, metres off it. The magazine is in the hand between OUT and IN. */
const KEYS = [[0, 0, 0, 0, 0], [0.15, 1, 0, 0, 0], [0.21, 1, 0, 0, 0], [0.33, 1, 0, -0.15, 0], [0.46, 1, 0.10, -0.46, -0.12], [0.62, 1, 0.10, -0.46, -0.12], [0.78, 1, 0, -0.13, 0], [0.88, 1, 0, 0, 0], [0.97, 1, 0, 0, 0], [1.25, 0, 0, 0, 0]] as const;
const OUT = 0.2, IN = 0.88, DONE = 1.34, AFTER = 0.25;
/** The shotgun eats one shell at a time, all of them inside the server's RELOAD_SEC: first and last moment, how many can be seen at all, and what the hand does with each:
 *  part of its time, 0 = at the pouch and 1 = at the gate, metres pushed in. Then the pump goes home once. */
const FEED = [0.16, 1.03], MOST = 6, GATE = spot([0.012, 0.028, 0.075], [0.50, -0.62, -0.60], [0.75, -0.65, 0.1]), POUCH = new THREE.Vector3(0.10, -0.23, -0.07), SHUT = 1.06;
/** Middle of a shell when the hand is at the gate, in the gun's space. */
const AT_GATE = new THREE.Vector3(0, 0.050, 0.060);
const SHELL = [[0, 0, 0], [0.42, 1, 0], [0.55, 1, 0], [0.80, 1, 0.045], [1, 0, 0]] as const;
/** How the gun is held meanwhile: x, y, z in metres, then pitch, yaw, roll. */
const TIP = [[-0.06, 0.095, -0.05, 0.24, 0.38, -0.40], [-0.06, 0.09, -0.02, 0.38, 0.50, -0.30], [0, 0, 0, 0, 0, 0], [-0.075, 0.115, -0.05, 0.20, 0.34, -0.78]], JOLT = [[-0.05, 0.055, -0.03, 0.10, 0.44, -0.50], [-0.05, 0.07, 0.02, 0.2, 0.45, -0.4], [0, 0, 0, 0, 0, 0], [-0.05, 0.055, -0.03, 0.10, 0.44, -0.50]];
/** The pipe in both hands: seconds since the blow, then the right hand from its hold in metres and where the tip points, in camera space.
 *  Up over the right shoulder, through the middle of the picture, out low on the left and back underneath. */
const SWING = [[0, 0, 0, 0, -0.32, 0.74, -0.59], [0.085, 0.08, 0.05, 0.10, 0.32, 0.92, 0.22], [0.165, -0.06, 0.02, -0.06, -0.16, 0.40, -0.90], [0.235, -0.21, -0.02, -0.03, -0.74, -0.06, -0.66], [0.32, -0.26, -0.06, 0.03, -0.88, 0.04, -0.44], [0.48, 0, 0, 0, -0.32, 0.74, -0.59]] as const, SWUNG = SWING[SWING.length - 1][0];
/** The pipe lies across the right palm at a slant, or the wrist would have to break. */
const SLANT = 0.75;
const ramp = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

/** Lower and upper end of the pipe in its own space, and its radius. */
export const PIPE = [-0.16, 0.55, 0.018] as const;

/** The pistol comes as one piece. Its slide is what lies above the seam and between hammer and suppressor, but not the barrel inside it. Metres in the gun's space, and how far it goes back for a shot and in a jam. */
const SEAM = 0.0495, SLIDE = [-0.0385, 0.1575], BORE = [0.0092, 0.0540, 0.0785, 0.0300], TRAVEL = 0.034, HALF = 0.026, halves = new Map<string, [THREE.BufferGeometry, THREE.BufferGeometry]>();
/** Splits it in two, once per model: what stays, and the slide. */
function parted(g: THREE.BufferGeometry): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const old = halves.get(g.uuid); if (old) return old; const p = g.attributes.position, idx = g.index, n = idx ? idx.count : p.count, stay: number[] = [], move: number[] = [];
  for (let i = 0; i < n; i += 3) { const t = [0, 1, 2].map(k => idx ? idx.getX(i + k) : i + k), slides = t.every(v => p.getY(v) > SEAM && p.getZ(v) > SLIDE[0] && p.getZ(v) < SLIDE[1]), bore = t.every(v => Math.abs(p.getX(v)) < BORE[0] && p.getY(v) > BORE[1] && p.getY(v) < BORE[2] && p.getZ(v) > BORE[3]); (slides && !bore ? move : stay).push(...t); }
  // Each half brings only the corners it uses: the batch copies all it is given.
  const take = (list: number[]) => { const o = new THREE.BufferGeometry(), at = new Map<number, number>(), from: number[] = [], index = list.map(v => { let k = at.get(v); if (k === undefined) { at.set(v, k = from.length); from.push(v); } return k; }); for (const name of Object.keys(g.attributes)) { const a = g.attributes[name], f = new Float32Array(from.length * a.itemSize); from.forEach((v, i) => { for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(v, k); }); o.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize)); } o.setIndex(index); return o; };
  const both: [THREE.BufferGeometry, THREE.BufferGeometry] = [take(stay), take(move)]; halves.set(g.uuid, both); return both;
}

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(HIP_FOV, 1, 0.01, 10);
  /** Turns the weapon about the eye, so the barrel and the sights stay on the aim point while the camera lags. */
  private pivot = new THREE.Group();
  private holder = new THREE.Group();
  private align = new THREE.Group();
  /** 0..1: a teammate on the left shoulder. CarryView sets it: that arm is busy, the pistol is alone in the right hand and heavier. */
  load = 0; private heave = 0;
  /** What the hands do instead of holding the gun. Hands.ts owns it and moves it. */
  task: HandTask | null = null;
  private root!: THREE.Object3D; private ctrl!: CharacterAnimController;
  private weapons: THREE.Object3D[] = [];
  private rest: { inv: THREE.Matrix4; /** Rear sight in the weapon's own space. */ y: number; z: number }[] = [];
  /** Skins that were dressed once: their shapes are kept, or the batch would fill up with copies. */
  private dressed = new Map<number, ReturnType<typeof dress>>(); private hands: ReturnType<typeof dress> = { l: null, r: null };
  private slot = 0; private charId = -1; private bob = 0; private raise = 0;
  /** CS19: the slung hands, GLB and atlas in hands/, one draw call and one program compiled at boot. */
  private handsFree: FreeHands; private wasSlung = false;
  /** Damped springs: sideways, up, and roll about the barrel. They move the gun, never where it points. */
  /** Magazine check: x, y, z in metres, then pitch, yaw, roll. */
  private readonly magPose = [-0.04, 0.10, -0.05, 0.35, 0.8, 0];
  private pos = [0, 0, 0]; private vel = [0, 0, 0]; private check = 0; /** 1 = lowered out of the way, both hands are building. */ private stow = 0; private kick = 0; private flash: THREE.Mesh; private flashT = 0; private gate = new FlashGate(); private clock = 0; private shot = -9;
  private key = new THREE.DirectionalLight(0xffb27a, 1.2); private hemi = new THREE.HemisphereLight(0xa9b0cc, 0x2a2730, 1.1); private torch = new THREE.PointLight(0xfff0d0, 0, 3, 1.5);
  /** Seconds into the reload, -1 = none; how much of the jam is on, and for how long; seconds the gun still ignores its clip. */
  private at = -1; private stuck = 0; private stuckT = 0; private free = 0; private mags: { o: THREE.Object3D | undefined; p: THREE.Vector3; q: THREE.Quaternion; hold: Spot }[] = []; private readonly pose = [0, 0, 0, 0, 0, 0];
  /** Seconds into the blow, SWUNG = at rest; the pipe now, and where it was when the blow began. */
  private blow: number = SWUNG; private club: number[] = [...SWING[0]]; private clubWas: number[] = [...SWING[0]];
  private reloading = false; private jammed = false; private t = 0; private readonly socket = new THREE.Vector3(); private readonly socketR = new THREE.Vector3(); private readonly clipR = ARM_R.map(() => new THREE.Quaternion()); private moved = false;
  /** Current on the pipe, 0..1, and the light it throws on the hand. fx/PipeArcs.ts sets it; the light is always there, mostly at 0. */
  charge = 0; private spark = new THREE.PointLight(0x7fa6ff, 0, 1.6, 1.4);
  /** Slide of the pistol, the case that stands in its port, and seconds since the last blow on a jammed gun. */
  private top: THREE.Object3D | null = null; private stove: THREE.Mesh; private hitT = 9;
  private batch = new PartBatch(this.scene);
  /** Shotgun: seconds since the shot, shells to go in this time and how many are in, and the one in the hand. */
  private pumped = 9; private feeding = 0; private fed = 0; private racked = false; private slide = 0; private round = new THREE.Group();
  /** Told when a shell goes in, and when the pump goes home after the last. FpsController makes it heard. */
  onShell: ((last: boolean) => void) | null = null;
  /** Red dot: the glass, the dot, and where the eye has to be for what is on the gun now, in the weapon's space. */
  private glass: THREE.Mesh; private dot: THREE.Mesh; private atts = 0; private lens3: THREE.Object3D | null = null; private eyeY = NaN; private eyeZ = 0;

  constructor(readonly assets: CharacterAssets) {
    this.scene.add(this.camera, this.hemi, this.key, this.torch, this.spark); this.camera.add(this.pivot); this.pivot.rotation.order = 'YXZ'; this.pivot.add(this.holder); this.holder.rotation.y = Math.PI; this.holder.add(this.align);
    this.align.matrixAutoUpdate = false; this.torch.position.set(0.1, 0.05, -0.9);
    this.handsFree = new FreeHands(this.scene);
    this.flash = new THREE.Mesh(flashGeo(), new THREE.MeshBasicMaterial({ color: 0xffcf80, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })); this.flash.visible = false; this.scene.add(this.flash);
    const clear = (color: number, opacity: number, add: boolean) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    this.glass = new THREE.Mesh(new THREE.PlaneGeometry(0.0314, 0.0318), clear(0x3a6a72, 0.10, false)); this.dot = new THREE.Mesh(new THREE.CircleGeometry(1, 14), clear(0xff2a14, 1, false)); (this.dot.material as THREE.MeshBasicMaterial).color.setRGB(1.5, 0.02, 0.012); this.dot.renderOrder = 2; this.glass.renderOrder = 1; for (const o of [this.glass, this.dot]) { o.visible = false; o.frustumCulled = false; this.pivot.add(o); }
    const hull = new THREE.MeshStandardMaterial({ color: 0x7a1712, roughness: 0.6 }), brass = new THREE.MeshStandardMaterial({ color: 0xb08a3c, roughness: 0.35 }); hull.name = 'gunpaint_hull'; brass.name = 'gunmetal_brass';
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.0098, 0.0098, 0.050, 12).rotateX(Math.PI / 2), hull), base = new THREE.Mesh(new THREE.CylinderGeometry(0.0104, 0.0104, 0.016, 12).rotateX(Math.PI / 2), brass); base.position.z = -0.030; this.round.add(tube, base); this.round.visible = false;
    this.stove = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.021, 10, 1, true).translate(0, 0.0085, 0), brass); this.stove.name = 'stove'; this.stove.position.set(-0.0095, 0.0755, 0.046); this.stove.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.62, 0.74, -0.26).normalize()); this.stove.visible = false; // the hull is in the scene from the start, so BodycamPass.warm compiles it and the first shot does not
  }

  setCharacter(id: number) {
    if (id === this.charId) return; this.charId = id;
    if (this.root) { this.batch.release(this.root); this.root.removeFromParent(); }
    const c = this.assets.spawn(id); this.root = c.root; this.ctrl = c.ctrl;
    this.weapons = [1, 2, 3, 4].map(s => this.gun(s)); this.rest = []; this.part(this.weapons[1]);
    // Measure where each hold pose puts the weapon, then cancel it: the camera decides placement,
    // the clips only contribute motion around it.
    for (let s = 1; s <= 4; s++) {
      this.ctrl.setStance(STANCES[s - 1], this.weapons[s - 1]);
      for (let i = 0; i < 30; i++) this.ctrl.update(1 / 30);
      this.root.updateMatrixWorld(true);
      const w = this.weapons[s - 1], p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); w.matrixWorld.decompose(p, q, sc);
      const rear = w.getObjectByName('sightRear'), at = rear ? w.worldToLocal(rear.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(0, 0.1, 0);
      this.rest.push({ inv: new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)).invert(), y: at.y, z: at.z });
    }
    this.socket.copy(this.ctrl.bones['upperArm_l'].position); this.socketR.copy(this.ctrl.bones['upperArm_r'].position); this.moved = false;
    this.mags = this.weapons.slice(0, 2).map((w, i) => { const o = w.getObjectByName('magSocket'), p = o?.position.clone() ?? new THREE.Vector3(); return { o, p, q: o?.quaternion.clone() ?? new THREE.Quaternion(), hold: spot(ON_MAG[i].map((v, k) => v + p.getComponent(k)), MAG_WRIST, BACK_OUT) }; });
    this.align.add(this.root); this.slot = 0; this.at = -1; this.stuck = this.free = 0; this.check = this.stow = 0; this.wasSlung = false; this.reloading = this.jammed = false; this.pumped = 9; this.atts = 0; this.lens3 = null; this.eyeY = NaN; this.weapons[3].add(this.round); this.round.visible = false;
    // Only the arms and what they hold belong in this picture. The rest of the body is a clone nobody else uses: take it out.
    const spare: THREE.Object3D[] = [];
    this.root.traverse(o => {
      if (!(o as THREE.Mesh).isMesh) return;
      let b: THREE.Object3D | null = o; while (b && !(b.name in this.ctrl.bones && !/^(seg|stump)_/.test(b.name) && (b as THREE.Bone).isBone)) b = b.parent;
      let inWeapon = false; for (let k: THREE.Object3D | null = o; k; k = k.parent) if (this.weapons.includes(k)) inWeapon = true;
      if (!inWeapon && !(b && ARM.test(b.name))) spare.push(o); o.frustumCulled = false; o.castShadow = o.receiveShadow = false;
    });
    for (const o of spare) o.removeFromParent();
    this.hands = this.wear(id); this.batch.adopt(this.root);
    for (const w of this.weapons) w.traverse(o => { o.frustumCulled = false; });
  }

  /** A copy of the weapon in that slot. A model that is not there yet must not stop anybody: the rifle stands in for it. */
  private gun(s: number): THREE.Object3D { try { return this.assets.weapon(s); } catch { return this.assets.weapon(1); } }
  private part(w: THREE.Object3D) {
    this.top = null; const body = w.getObjectByName('pistol_silenced_body') as THREE.Mesh | undefined; w.add(this.stove); this.stove.visible = false; if (!body?.isMesh) return;
    const [stay, move] = parted(body.geometry); if (!move.index!.count || !stay.index!.count) return; body.geometry = stay; const m = new THREE.Mesh(move, body.material); m.name = 'pistol_silenced_slide'; body.parent!.add(m); this.top = m;
  }
  private wear(id: number): ReturnType<typeof dress> {
    const h = dress(this.ctrl.bones), old = this.dressed.get(id); if (!old) { this.dressed.set(id, h); this.shapes.set(id, ['upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r'].map(b => this.shell(b)?.geometry)); return h; }
    ['upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r'].forEach((b, i) => { const m = this.shell(b), g = this.shapes.get(id)![i]; if (m && g) { m.geometry.dispose(); m.geometry = g; } });
    for (const s of ['l', 'r'] as const) { const a = h[s], b = old[s]; if (a && b) { for (const k in a.as) a.as[k as Curl].dispose(); a.as = b.as; a.mesh.geometry = b.as[s === 'r' ? 'trigger' : 'grip']; } }
    return h;
  }
  private shapes = new Map<number, (THREE.BufferGeometry | undefined)[]>();
  private shell(b: string) { return this.ctrl.bones[b]?.children.find(o => (o as THREE.Mesh).isMesh && /_shell_/.test(o.name)) as THREE.Mesh | undefined; }
  private close(side: 'l' | 'r', how: Curl) { const h = this.hands[side]; if (h && h.mesh.geometry !== h.as[how]) h.mesh.geometry = h.as[how]; }

  /** Hangs something in front of the camera, drawn in the same call as the arms. Hide it with `visible`. */
  hang(o: THREE.Object3D) { this.camera.add(o); this.batch.adopt(o); }
  /** Side to side and up and down with each step, about -1..1. Shared with CarryView, so shoulder and pistol move together. */
  get step() { return this.bob; }

  /** Active reload locked: the magazine goes home now. */
  snap() { if (this.at < 0) return; if (this.slot === 4) { this.fed = this.feeding; this.at = Math.max(this.at, SHUT); } else this.at = Math.max(this.at, 0.82); }
  /** Fumbled: the hand goes back for it, 0.9 s (TAP_JAM_SEC). */
  fumble() { if (this.at >= 0) this.at = Math.max(OUT + 0.01, this.at - 0.9); }
  fire(slot: number) {
    if (slot === 3) { this.blow = 0; for (let i = 1; i < 7; i++) this.clubWas[i] = this.club[i]; return; }
    this.ctrl.fire(); this.kick = slot === 4 ? 2.1 : slot === 1 ? 1.9 : 1; if (slot === 4) this.pumped = 0; const chain = this.clock - this.shot < 0.3; this.shot = this.clock;
    if (this.flashT <= 0 && !this.gate.pass(this.clock)) return; this.flashT = chain ? 0.13 : 0.045; // full auto is one flame that dances, not ten that blink
    const m = this.weapons[slot - 1].getObjectByName('muzzleSocket'); if (m) { m.add(this.flash); this.flash.visible = true; this.flash.rotation.z = Math.random() * 6; this.flash.scale.setScalar(this.atts & 1 ? 0.2 : slot === 4 ? 1.05 : slot === 1 ? 0.8 : 0.28); }
  }
  /** One press on R while it is jammed: the hand comes down on the gun once. */
  strike() { this.hitT = 0; const v = this.vel; v[0] += (Math.random() - 0.5) * 0.7; v[1] -= 0.55; v[2] += (Math.random() < 0.5 ? -1 : 1) * 2.4; }
  /** Pushes the springs: aim movement in radians, sideways and landing speed in m/s. */
  push(yaw: number, pitch: number, side: number, drop: number) {
    const v = this.vel; v[0] += THREE.MathUtils.clamp(yaw * 2.2, -0.35, 0.35) - side * 0.05; v[1] -= THREE.MathUtils.clamp(pitch * 1.8, -0.3, 0.3) + drop * 0.05; v[2] += THREE.MathUtils.clamp(yaw * 9, -1.6, 1.6) + side * 0.35;
  }
  /** The pipe while it is in the hand, else null. Its length runs along its own y, from PIPE[0] to PIPE[1]. */
  get pipe(): THREE.Object3D | null { return this.slot === 3 ? this.weapons[2] : null; }

  /** Reload and jam: takes the gun off its clip, tips it, and carries the magazine. */
  private handle(dt: number, slot: number, reloading: boolean, jammed: boolean) {
    const c = this.ctrl, gun = slot !== 3 ? this.weapons[slot - 1] : null, h = this.pose;
    if (this.at >= 0) { this.at += dt; if (!reloading && this.at < 0.97) this.at = 0.97; if (this.at > DONE) this.at = -1; }
    this.stuck += ((jammed ? 1 : 0) - this.stuck) * (1 - Math.exp(-(jammed ? 16 : 13) * dt)); if (this.stuck < 0.01) this.stuck = 0; this.stuckT = this.stuck ? this.stuckT + dt : 0; this.hitT += dt;
    if (this.at >= 0 || this.stuck > 0 || c.upperOneShot === 'reload') this.free = AFTER; else this.free -= dt;
    for (let i = 0; i < 6; i++) h[i] = 0; if (!gun) return;
    if (this.free > 0) { gun.updateWorldMatrix(true, false); this.align.matrix.copy(this.root.matrixWorld).invert().multiply(gun.matrixWorld).invert(); }
    if (this.at >= 0) { const e = ramp(0, 0.17, this.at) * (1 - ramp(1.02, 1.3, this.at)), push = slot === 4 ? 0 : ramp(0.82, 0.88, this.at) * (1 - ramp(0.88, 1.0, this.at)), pull = slot === 4 ? 0 : ramp(0.2, 0.24, this.at) * (1 - ramp(0.24, 0.36, this.at)); for (let i = 0; i < 6; i++) h[i] = TIP[slot - 1][i] * e; h[1] += push * 0.018 - pull * 0.012; h[3] += push * 0.05 - pull * 0.03; }
    if (this.stuck > 0) { const e = Math.exp(-this.hitT * 13) * this.stuck, beat = e * Math.cos(this.hitT * 46); for (let i = 0; i < 6; i++) h[i] += JOLT[slot - 1][i] * this.stuck; h[0] -= beat * 0.012; h[1] -= e * 0.014; h[3] += beat * 0.07; h[5] += beat * 0.10 + 0.008 * this.stuck * Math.sin(this.stuckT * 31); } // every shake is a press on R, and between two of them it only trembles
    if (slot === 2) { const jam = ramp(0.15, 0.6, this.stuck); if (this.top) this.top.position.z = -Math.max(Math.min(1, this.kick) ** 2 * TRAVEL, jam * (HALF + 0.005 * Math.exp(-this.hitT * 18) * Math.sin(this.hitT * 60))); this.stove.visible = jam > 0.5; }
    if (slot === 4) { this.feed(dt); return; }
    const m = this.mags[slot - 1], loose = this.at > OUT && this.at < IN; if (!m.o) return;
    // The controller hides the magazine and hangs a copy in the hand. Here one magazine makes the whole trip.
    m.o.visible = true; const copy = c.bones['hand_l'].getObjectByName('magSocket'); if (copy) copy.visible = false;
    if (loose) { this.hand(slot, _t, _hq); _w.copy(m.hold.q).invert(); m.o.position.copy(m.p).sub(m.hold.p).applyQuaternion(_w).applyQuaternion(_hq).add(_t); m.o.quaternion.copy(m.q).premultiply(_w).premultiply(_hq); }
    else { m.o.position.copy(m.p); m.o.quaternion.copy(m.q); }
  }
  /** Pump and shells. `at` runs like that of a magazine; what the hand does with it is in `load1`. */
  private feed(dt: number) {
    this.pumped += dt; const w = this.weapons[3], on = this.at >= 0, last = on ? ramp(SHUT, SHUT + 0.09, this.at) * (1 - ramp(SHUT + 0.12, SHUT + 0.22, this.at)) : 0; this.slide = Math.max(pumpAt(this.pumped), last, 0.22 * this.check, this.stuck * (0.45 + 0.5 * Math.exp(-this.hitT * 9))); rack(w, this.slide);
    const { n, f } = this.beat(), seen = on && n >= 0 && f > 0.06 && f < 0.80; this.round.visible = seen;
    if (on) { const done = this.at >= FEED[1] ? this.feeding : n + (f > 0.8 ? 1 : 0); while (this.fed < done) { this.fed++; this.onShell?.(false); } if (this.at >= SHUT && !this.racked) { this.racked = true; if (this.fed) this.onShell?.(true); } }
    if (seen) { this.hand(4, _t, _hq); _w.copy(GATE.q).invert(); this.round.position.copy(AT_GATE).sub(GATE.p).applyQuaternion(_w).applyQuaternion(_hq).add(_t); this.round.quaternion.copy(_w).premultiply(_hq); } // it lies in the hand as it would at the gate
  }
  /** Which shell is on its way (-1 = none), and how far along it is, 0..1. */
  private beat() { const b = this.beats, n = this.feeding, x = n ? (this.at - FEED[0]) / (FEED[1] - FEED[0]) * n : -1; if (this.at < 0 || x < 0 || x >= n) { b.n = -1; b.f = 0; } else { b.n = Math.floor(x); b.f = x - b.n; } return b; }
  private readonly beats = { n: -1, f: 0 };
  /** The pipe, held and swung. The clips have no say: they were made for people who watch from outside. */
  private wield(dt: number) {
    const c = this.club, w = this.weapons[2]; this.blow = Math.min(SWUNG, this.blow + dt); let i = 1; while (i < SWING.length - 1 && this.blow > SWING[i][0]) i++;
    // A curve through the keys, so the hands never stop on the way; a new blow starts from wherever the last one had got to.
    const a = SWING[i - 1], b = SWING[i], z = SWING[Math.max(0, i - 2)], n = SWING[Math.min(SWING.length - 1, i + 1)], h = b[0] - a[0], t = Math.min(1, (this.blow - a[0]) / h), t2 = t * t, t3 = t2 * t, on = ramp(0, 0.07, this.blow);
    for (let k = 1; k < 7; k++) {
      const ma = i > 1 ? (b[k] - z[k]) / (b[0] - z[0]) * h : 0, mb = i < SWING.length - 1 ? (n[k] - a[k]) / (n[0] - a[0]) * h : 0;
      c[k] = (this.clubWas[k] * (1 - on)) + on * ((2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * mb);
    }
    // The holder looks back at the camera, so x and z change sign. Fingers forward and down, whichever way the tip points.
    _y.set(-c[4], c[5], -c[6]).normalize(); _d.set(0.20, -0.45, 0.87); _z.copy(_d).addScaledVector(_y, -_d.dot(_y)).normalize(); _x.crossVectors(_y, _z);
    w.quaternion.setFromAxisAngle(_e.set(1, 0, 0), SLANT); w.updateWorldMatrix(true, false); _m2.copy(this.root.matrixWorld).invert().multiply(w.matrixWorld).invert();
    this.align.matrix.makeBasis(_x, _y, _z).setPosition(-c[1], c[2], -c[3]).multiply(_m2);
  }
  /** Left hand in the weapon's space. */
  private hand(slot: number, p: THREE.Vector3, q: THREE.Quaternion) {
    const g = GRIPS[slot - 1]; p.copy(g.p); q.copy(g.q); if (slot === 3) return;
    if (slot === 4) { this.load1(p, q); if (this.stuck <= 0) p.z -= this.slide * PUMP.travel; }
    const m = slot === 4 ? null : this.mags[slot - 1].hold;
    if (m && this.at >= 0) {
      let i = 1; while (i < KEYS.length - 1 && this.at > KEYS[i][0]) i++; const a = KEYS[i - 1], b = KEYS[i], k = ramp(a[0], b[0], this.at), on = a[1] + (b[1] - a[1]) * k;
      p.lerp(m.p, on); q.slerp(m.q, on); p.x += a[2] + (b[2] - a[2]) * k; p.y += a[3] + (b[3] - a[3]) * k; p.z += a[4] + (b[4] - a[4]) * k;
      const arc = Math.sin(Math.PI * on) * 0.05; p.x += arc; p.y -= arc; // round the gun, not through it
    }
    if (this.stuck > 0) { const back = ramp(0.04, 0.22, this.hitT) * 0.9; p.lerp(_e.copy(SLAP.p).addScaledVector(DRAW, back * back), this.stuck); q.slerp(SLAP.q, this.stuck); }
  }

  /** The left hand with a shell: from the pump to the pouch, up to the gate, in with it, and down for the next. */
  private load1(p: THREE.Vector3, q: THREE.Quaternion) {
    if (this.at < 0 || !this.feeding) return; const off = ramp(0.02, FEED[0], this.at) * (1 - ramp(FEED[1], FEED[1] + 0.08, this.at)), { n, f } = this.beat(); let up = 0, push = 0;
    if (n >= 0) { let i = 1; while (i < SHELL.length - 1 && f > SHELL[i][0]) i++; const a = SHELL[i - 1], b = SHELL[i], k = ramp(a[0], b[0], f); up = a[1] + (b[1] - a[1]) * k; push = a[2] + (b[2] - a[2]) * k; }
    const quick = Math.min(1, 3 / this.feeding); _e.copy(GATE.p).addScaledVector(POUCH, (1 - up) * (0.45 + 0.55 * quick)); _e.z += push; p.lerp(_e, off); q.slerp(GATE.q, off);
  }

  /**
   * The arms behind the gun, solved anew after the clips. The right hand stays where the clip put it, because the gun hangs
   * from it; the left goes where the hold, the reload or the jam wants it.
   */
  private support(slot: number) {
    const c = this.ctrl, b = c.bones; this.camera.updateMatrixWorld(true);
    if (!c.severed.has('upperArm_r') && !c.severed.has('forearm_r')) {
      ARM_R.forEach((n, i) => this.clipR[i].copy(b[n].quaternion)); this.moved = true;
      b['hand_r'].matrixWorld.decompose(_t, _hq, _z); const k = this.reachFor('r'), wide = slot === 3 ? SPREAD : ELBOW_R; this.close('r', k > 0.5 ? this.task!.r.curl : slot === 3 ? 'grip' : 'trigger');
      this.solve(b['upperArm_r'], b['forearm_r'], b['hand_r'], k ? _f.set(-FREE.x, FREE.y, FREE.z).lerp(RIGHT, 1 - k) : RIGHT, k ? _fe.set(-FREE_ELBOW.x, FREE_ELBOW.y, FREE_ELBOW.z).lerp(wide, 1 - k) : wide, k ? _fe : wide);
    }
    if (!b['upperArm_l'].visible || c.severed.has('upperArm_l') || c.severed.has('forearm_l')) return;
    this.hand(slot, _t, _hq); this.weapons[slot - 1].matrixWorld.decompose(_s, _w, _z); _t.applyQuaternion(_w).add(_s); _hq.premultiply(_w);
    const k = this.reachFor('l'), wide = slot === 3 ? TUCKED : ELBOW; this.close('l', k > 0.5 ? this.task!.l.curl : 'grip');
    this.solve(b['upperArm_l'], b['forearm_l'], b['hand_l'], k ? _f.copy(SHOULDER[slot - 1]).lerp(FREE, k) : SHOULDER[slot - 1], k ? _fe.copy(wide).lerp(FREE_ELBOW, k) : wide, k ? _fe : TUCKED);
  }
  /** Takes the wrist in _t and _hq towards where the task wants that palm. Returns how far. */
  private reachFor(side: 'l' | 'r'): number {
    const T = this.task, a: Palm | undefined = T?.[side]; if (!T || !a?.on || T.k <= 0) return 0; const m = side === 'l' ? 1 : -1;
    frame(_o.copy(a.back).multiplyScalar(m), a.wrist, _pq); _p.set(IN_HAND.x * m, IN_HAND.y, IN_HAND.z).applyQuaternion(_pq).negate().add(a.p); _t.lerp(_p, T.k); _hq.slerp(_pq, T.k); return T.k;
  }
  /** Two bones from `from` to the wrist in _t and _hq. The elbow leans towards `wide`, or `tight` when the hand is close. */
  private solve(ua: THREE.Object3D, fa: THREE.Object3D, hd: THREE.Object3D, from: THREE.Vector3, wide: THREE.Vector3, tight: THREE.Vector3) {
    const L1 = fa.position.length(), L2 = hd.position.length(), S = _s.copy(from); _d.subVectors(_t, S); let d = _d.length(); _d.divideScalar(d || 1);
    const far = (L1 + L2) * STRETCH, near = 0.24; if (d > far || d < near) { d = d > far ? far : near; S.copy(_t).addScaledVector(_d, -d); } // the shoulder gives way, never the arm
    const along = (L1 * L1 + d * d - L2 * L2) / (2 * d), out = Math.sqrt(Math.max(0, L1 * L1 - along * along)); _o.lerpVectors(tight, wide, ramp(0.30, 0.50, d)); _o.addScaledVector(_d, -_o.dot(_d)).normalize(); // a hand close by folds the arm under the picture
    _e.copy(S).addScaledVector(_d, along).addScaledVector(_o, out); _z.crossVectors(_o, _d).normalize().negate(); const hinge = _d.copy(_z);
    frame(hinge, _o.subVectors(S, _e), _ru); frame(hinge, _o.subVectors(_e, _t), _rf);
    _w.copy(_rf).invert().multiply(_hq); _w.set(0, _w.y, 0, _w.w); if (_w.lengthSq() > 1e-8) _rf.multiply(_w.normalize()); // the forearm turns with the wrist
    _m.copy(ua.parent!.matrixWorld).invert(); ua.position.copy(S).applyMatrix4(_m); ua.parent!.matrixWorld.decompose(_x, _w, _y);
    ua.quaternion.copy(_w.invert().multiply(_ru)); fa.quaternion.copy(_ru.invert().multiply(_rf)); hd.quaternion.copy(_rf.invert().multiply(_hq)); ua.updateMatrixWorld(true);
  }

  /** What hangs on the gun has changed. The model's own glass is solid, for people who watch from outside: here a clear one takes its place. */
  private fit(slot: number, atts: number) {
    this.atts = atts; const w = this.weapons[slot - 1], l = atts & 4 ? w.getObjectByName('lens') ?? null : null; this.lens3 = l; if (!l) return;
    w.updateWorldMatrix(true, true); const p = w.worldToLocal(l.getWorldPosition(new THREE.Vector3())); l.userData.y = p.y; l.userData.z = p.z; for (const o of l.children) if ((o as THREE.Mesh).isMesh) o.visible = false;
  }
  /** The dot is light at infinity: it stands where the barrel points, wherever the glass is, and ends at the edge of it. */
  private sight(ads: number, held: boolean) {
    const l = held ? this.lens3 : null; this.glass.visible = !!l; if (!l) { this.dot.visible = false; return; }
    l.updateWorldMatrix(true, false); _m.copy(this.pivot.matrixWorld).invert().multiply(l.matrixWorld); this.glass.position.setFromMatrixPosition(_m); this.glass.quaternion.setFromRotationMatrix(_m);
    const g = this.glass.position, off = Math.max(Math.abs(g.x) / 0.0150, Math.abs(g.y) / 0.0152), k = THREE.MathUtils.clamp((1 - off) * 6, 0, 1) * ads; this.dot.visible = k > 0.02; this.dot.position.set(0, 0, g.z + 0.001); this.dot.scale.setScalar(0.00078 * (1 + 0.10 * Math.sin(this.t * 61))); (this.dot.material as THREE.MeshBasicMaterial).opacity = k;
  }

  /** Muzzle position in the main camera's world. The arms use a narrower lens, so x and y are rescaled to match the screen. */
  muzzle(cam: THREE.Camera, out: THREE.Vector3) {
    const m = this.weapons[this.slot - 1]?.getObjectByName('muzzleSocket'); if (!m) return cam.getWorldPosition(out);
    m.getWorldPosition(out); const k = this.lens(cam); out.x *= k; out.y *= k; return out.applyMatrix4(cam.matrixWorld);
  }
  /** What a point off the middle of the arms' picture has to grow by to lie in the same place of the world's. */
  lens(cam: THREE.Camera) { const f = (cam as THREE.PerspectiveCamera).fov; return f ? Math.tan(f * Math.PI / 360) / Math.tan(this.camera.fov * Math.PI / 360) : 1; }
  /** Points the barrel at a direction given in the main camera's space. */
  aim(cam: THREE.Camera, d: THREE.Vector3) { const k = this.lens(cam), z = Math.max(0.05, -d.z), x = d.x / z / k, y = d.y / z / k; this.pivot.rotation.set(Math.atan(y / Math.hypot(1, x)), -Math.atan(x), 0); }

  update(dt: number, s: { slot: number; slung?: boolean; ads: number; speed: number; grounded: boolean; roll: number; rollDir: number; reloading: boolean; jammed: boolean; magCheck: boolean; stow: boolean; crouch?: boolean; use?: number; fear: number; limbs: number; fire: number; /** What the torch gives, 0..1. */ light: number; flash: number; /** Bits of what is on the gun. */ atts: number; /** Shells the reload will put in, from the snapshot. */ shells: number }) {
    const c = this.ctrl;
    if (s.limbs === 0 && c.severed.size) { c.reset(); this.slot = 0; }
    CHOP_JOINTS.forEach((j, i) => { if (s.limbs & (1 << i) && !c.severed.has(j) && /_l$/.test(j) && /Arm|arm/.test(j)) c.chop(j); });
    if (s.slot !== this.slot) { this.slot = s.slot; c.setStance(STANCES[s.slot - 1], this.weapons[s.slot - 1]); this.raise = 1; this.reloading = this.jammed = false; this.at = -1; this.stuck = this.free = 0; this.pumped = 9; this.round.visible = false; rack(this.weapons[3], 0); this.eyeY = NaN; }
    equip(this.weapons[s.slot - 1], s.atts); if (s.atts !== this.atts || !this.lens3 !== !(s.atts & 4)) this.fit(s.slot, s.atts);
    if (s.reloading && !this.reloading) { if (s.slot !== 4) c.reload(); this.at = 0; this.feeding = THREE.MathUtils.clamp(s.shells, 1, MOST); this.fed = 0; this.racked = false; } this.reloading = s.reloading;
    if (s.jammed !== this.jammed) { this.jammed = s.jammed; c.jam(s.jammed); }
    // The clips were made for the real shoulders, and the mixer does not rewrite what it thinks it already wrote.
    c.bones['upperArm_l'].position.copy(this.socket); if (this.moved) { this.moved = false; c.bones['upperArm_r'].position.copy(this.socketR); ARM_R.forEach((n, i) => c.bones[n].quaternion.copy(this.clipR[i])); }
    c.update(dt);
    // Checking the pistol takes one hand: the other would hide the magazine.
    if (!c.severed.has('upperArm_l')) c.bones['upperArm_l'].visible = (this.load < 0.3 || !!(this.task?.l.on && this.task.k > 0.3)) && !(s.slot === 2 && this.check > 0.2);
    const away = this.task && this.task.stow ? this.task.k : 0;
    this.align.matrix.copy(this.rest[s.slot - 1].inv); this.align.matrixWorldNeedsUpdate = true; this.handle(dt, s.slot, s.reloading, s.jammed); if (s.slot === 3) this.wield(dt); else this.blow = SWUNG;

    this.raise *= Math.exp(-11 * dt); this.kick *= Math.exp(-17 * dt);
    for (let left = dt; left > 1e-5; left -= 1 / 60) { const h = Math.min(left, 1 / 60); for (let i = 0; i < 3; i++) { this.vel[i] += (-150 * this.pos[i] - 13 * this.vel[i]) * h; this.pos[i] += this.vel[i] * h; } }
    // Magazine check: the gun comes up and rolls over so the magazine faces the lens.
    const want = s.magCheck ? 1 : 0; this.check += (want - this.check) * (1 - Math.exp(-(want ? 11 : 9) * dt)); this.t += dt;
    this.stow += ((s.stow || away > 0.05 ? 1 : 0) - this.stow) * (1 - Math.exp(-(s.stow ? 9 : 13) * dt));
    const run = s.grounded && s.roll <= 0 ? Math.min(1, s.speed / 7) : 0; this.bob += dt * (6 + s.speed * 1.15) * (1 - 0.28 * this.load); this.heave += (this.load - this.heave) * (1 - Math.exp(-8 * dt));
    const L = this.heave, big = 1 + 1.7 * L, calm = 1 - s.ads * 0.88, hip = HIP[s.slot - 1], h = this.pose, ads = s.slot === 3 ? 0 : s.ads, cl = THREE.MathUtils.clamp, m = this.check, tap = m * Math.sin(this.t * 9) * 0.5;
    // Fear: the hands shake. Position only, so shots still go where the barrel points.
    const q = s.fear * s.fear * 0.0032 * (1 - s.ads * 0.6), qx = q * (Math.sin(this.t * 47) + Math.sin(this.t * 71 + 1)), qy = q * (Math.sin(this.t * 53 + 2) + Math.sin(this.t * 83));
    // Aimed, the eye lies behind the iron sights, or behind the glass when there is one. Which of them it is changes softly.
    const rest = this.rest[s.slot - 1], ey = this.lens3 ? this.lens3.userData.y as number : rest.y, ez = this.lens3 ? (this.lens3.userData.z as number) - GLASS : rest.z; if (Number.isNaN(this.eyeY)) { this.eyeY = ey; this.eyeZ = ez; } else { const k = 1 - Math.exp(-14 * dt); this.eyeY += (ey - this.eyeY) * k; this.eyeZ += (ez - this.eyeZ) * k; }
    const x = hip.x * (1 - ads), y = THREE.MathUtils.lerp(hip.y, -this.eyeY, ads), z = THREE.MathUtils.lerp(hip.z, this.eyeZ - RELIEF[s.slot - 1], ads);
    this.holder.position.set(
      x + L * 0.045 * (1 - ads) + Math.sin(this.bob) * 0.012 * run * calm * big + cl(this.pos[0], -0.05, 0.05) * calm + qx + m * (this.magPose[0] - x * 0.35) + h[0],
      y - L * 0.02 * (1 - ads) - Math.abs(Math.cos(this.bob)) * 0.014 * run * calm * big - this.raise * 0.32 - this.stow * 0.75 - s.roll * 0.16 + cl(this.pos[1], -0.045, 0.045) * calm + qy + m * this.magPose[1] + h[1],
      z + this.kick * (s.slot === 1 ? 0.035 : 0.022 + 0.02 * L) + m * this.magPose[2] + h[2]);
    this.holder.rotation.set(-this.raise * 0.7 - this.stow * 0.25 + this.kick * -0.035 * calm + m * this.magPose[3] + tap * 0.03 + h[3], Math.PI + m * this.magPose[4] + h[4], s.roll * s.rollDir * 0.35 + L * (0.13 + Math.sin(this.bob) * 0.05 * run) * calm + cl(this.pos[2], -0.22, 0.22) * calm + m * this.magPose[5] + h[5]);
    this.camera.fov = HIP_FOV + (ADS_FOV - HIP_FOV) * ads;
    // Slung: one textured mesh of gloves, canvas and torch replaces the arm rig and the gun (one draw call, no overlap).
    if (this.wasSlung && !s.slung) this.raise = Math.max(this.raise, 0.85); this.wasSlung = !!s.slung;
    const taskOn = !!this.task && this.task.k > 0.05, slungPose = !!s.slung && !taskOn;
    this.root.visible = !slungPose; this.batch.batch.visible = !slungPose;
    this.weapons[s.slot - 1].visible = !slungPose && away < 0.6;
    this.handsFree.update(dt, { visible: slungPose, run, crouch: !!s.crouch, use: s.use ?? 0, bob: this.bob, time: this.t, roll: s.roll * s.rollDir, fear: s.fear, swayX: qx, swayY: qy, light: s.light });
    this.support(s.slot); this.sight(ads, !slungPose && away < 0.6);
    this.clock += dt; if (this.flashT > 0 && (this.flashT -= dt) <= 0) this.flash.visible = false;
    this.batch.update();
    // Borrow the world's light: warm near the fire, brighter with the torch or a muzzle flash.
    const pipe = this.pipe; this.spark.intensity = pipe ? this.charge * 1.5 : 0; if (pipe && this.charge > 0) this.spark.position.set(-0.02, 0.22, 0.05).applyMatrix4(pipe.matrixWorld);
    this.key.intensity = (0.25 + s.fire * 2.4) * (1 - 0.7 * ads); this.key.position.set(0.4, 0.8, 0.6); this.hemi.intensity = 1.1 + 1.5 * ads;
    if (slungPose) { // a soft warm fill from the lens: the glove reads, without blow-out glints on the leather
      this.torch.intensity = 0.45 * s.light + s.flash * 0.12; this.torch.position.copy(this.handsFree.lens(_torchPos));
    } else {
      this.torch.intensity = 0.7 * s.light * (1 - 0.6 * ads) + s.flash * 0.12; this.torch.position.set(0.1, 0.05 - 0.42 * ads, -0.9);
    }
    tint(this.torch.color, WARM, s.light);
  }
}
