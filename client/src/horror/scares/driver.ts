// Plays a scare over the living picture: its own scene and camera, after the weapon, so nothing clips and every key stays alive.
// Lane 1 owns this file; the public names and types below are fixed, App.ts calls them.
//
// For whoever writes a ScareScript: the driver switches off culling below `root`, hides it while nobody is scared, and sets
// `root.parent.userData.aspect` (width / height of the picture) before every `at`, for hands that must find the edge of the screen, and
// `root.parent.userData.base` (the player's own lens, vertical degrees) for whoever writes `view.fov` himself.
// Everything visible is lit by the chin light, a weak cold fill and a rim from behind; bring no lamps of your own, their number is compiled in.
import * as THREE from 'three';
import { ARCHETYPE_IDS } from '../../../../shared/monsters';
import type { ArchetypeId } from '../../../../shared/protocol';
import type { Sfx } from '../../audio/Sfx';
import { playSting, prepareStings } from '../../audio/scares/master';
import { settings } from '../../ui/Settings';
import type { ArchetypeModel, ScareAct, ScareScript, ScareView } from '../types';
import { SCARES } from './registry';

/** Degrees the picture opens by when it strikes, on top of the lens the player has chosen. */
const PUNCH = 27, { clamp, smoothstep } = THREE.MathUtils, DEG = Math.PI / 180;
/** Nearer than this the light burns a hole into the chin. */
const CHIN_MIN = 0.34;
/** After a run-up (events/ambush.ts) the slow opening of a scare is wasted time: ms at which it starts then, and the stretch at its height that goes by at DWELL speed. */
const HARD = 225, HARD_CUT = 500, HEIGHT = [380, 560] as const, DWELL = 0.42;
interface Ready { script: ScareScript; act: ScareAct }

export class ScareDriver {
  gentle = false;
  /** The one App.ts has made, for the features. */
  static one: ScareDriver | null = null;
  /** A short piece of a living teammate's voice, for the Hollow. App.ts sets it. */
  clip: () => AudioBuffer | null = () => null;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(settings.lens, 1, 0.05, 20);
  private acts = new Map<ArchetypeId, Ready>(); private now: ArchetypeId | null = null; private seed = 0; private ms = -1; private hold: number | null = null; private left = 0; private hard = false;
  private readonly view: ScareView = { fov: 68, roll: 0, pitch: 0, yaw: 0, shake: 0, dark: 0, chin: { color: 0xffffff, intensity: 0, x: 0, y: 0, z: 0 } };
  private chin = new THREE.PointLight(0xffffff, 0, 6, 2); private night: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private cold: ArchetypeId[] = [...ARCHETYPE_IDS]; private stamp: THREE.WebGLRenderTarget | null = null;
  private bent = false; private wasFov = 0; private wasTurn = new THREE.Quaternion();

  constructor(readonly models: Record<ArchetypeId, ArchetypeModel>, readonly sfx: Sfx) {
    ScareDriver.one = this;
    // Darkness first and then the face: it must not be `transparent`, or three.js would draw it over everything that is not.
    this.night = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ color: 0x000000, depthTest: false, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
    this.night.renderOrder = -1000; this.night.frustumCulled = false; this.night.position.z = -15; this.night.scale.set(80, 80, 1); this.night.visible = false;
    const fill = new THREE.HemisphereLight(0x8fa6b8, 0x141010, 0.8), rim = new THREE.DirectionalLight(0x9fc0d8, 0.55); rim.position.set(-0.6, 1.1, -1.5); rim.target.position.set(0, 0, -0.4);
    this.scene.add(this.camera, this.chin, fill, rim, rim.target, this.night);
    for (const id of ARCHETYPE_IDS) { const script = SCARES[id], act = script.build(models[id]); act.root.traverse(o => { o.frustumCulled = false; }); act.root.visible = false; this.scene.add(act.root); this.acts.set(id, { script, act }); }
    void prepareStings();
  }
  /** The one that plays now. */
  get active(): ArchetypeId | null { return this.now; }
  /** pauseAt: for checks, stands still at that many ms until `clear`, and makes no sound. */
  play(id: ArchetypeId, seed: number, pauseAt?: number, hard = false): void {
    this.clear(); const r = this.acts.get(id); if (!r) return; this.now = id; this.seed = seed; this.ms = -1; this.hold = pauseAt === undefined ? null : clamp(pauseAt, 0, r.script.ms); r.act.root.visible = true; document.body.classList.add('scared');
    this.hard = hard; const from = hard ? id === 'frame_skip' ? HARD_CUT : HARD : 0; if (hard) this.ms = from;
    if (this.hold === null) playSting(this.sfx, id, seed, this.clip(), from / 1000);
  }
  /** Only the face, silent and still, for `sec` seconds: what a wiped lens uncovers. Not while a real one plays. */
  glimpse(id: ArchetypeId, seed: number, sec: number): void { if (this.now) return; this.play(id, seed, 300); this.left = sec; }
  /** Once a frame. aspect of the picture. */
  update(dt: number, aspect: number): void {
    const c = this.camera; if (!this.now) return; const r = this.acts.get(this.now)!;
    // The first picture is always the first millisecond, however long the frame before it was.
    if (this.left > 0 && (this.left -= dt) <= 0) { this.clear(); return; }
    this.ms = this.hold ?? (this.ms < 0 ? 0 : this.ms + Math.min(dt, 0.1) * 1000 * (this.hard && this.ms > HEIGHT[0] && this.ms < HEIGHT[1] ? DWELL : 1)); if (this.hold === null && this.ms >= r.script.ms) { this.clear(); return; }
    this.pose(r, this.ms, aspect); const v = this.view, s = v.shake, t = this.ms / 1000, p = this.seed % 17, wave = (a: number, b: number) => Math.sin(t * a + p) * 0.6 + Math.sin(t * b + p * 2.3) * 0.4;
    c.position.set(s * 0.016 * wave(173, 291), s * 0.016 * wave(197, 263), 0); c.rotation.set(s * 0.022 * wave(151, 239), s * 0.022 * wave(181, 307), s * 0.05 * wave(127, 211));
    if (c.fov !== v.fov || c.aspect !== aspect) { c.fov = v.fov; c.aspect = aspect; c.updateProjectionMatrix(); }
    this.night.visible = v.dark > 0.003; this.night.material.opacity = clamp(v.dark, 0, 1);
    this.chin.color.set(v.chin.color); this.chin.intensity = Math.max(0, v.chin.intensity); this.chin.position.set(v.chin.x, v.chin.y, Math.min(-CHIN_MIN, v.chin.z));
  }
  /** Before the world is drawn: tilts and widens the player's camera for this picture only. `unbend` puts it back, exactly. */
  bend(camera: THREE.PerspectiveCamera): void {
    if (!this.now || this.bent) return; this.bent = true; this.wasFov = camera.fov; this.wasTurn.copy(camera.quaternion); const v = this.view, c = this.camera;
    camera.rotateY(v.yaw); camera.rotateX(v.pitch + c.rotation.x * 0.6); camera.rotateZ(v.roll + c.rotation.z * 0.6); camera.fov = clamp(this.wasFov + (v.fov - settings.lens) * 0.3, 20, 120); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  }
  unbend(camera: THREE.PerspectiveCamera): void {
    if (!this.bent) return; this.bent = false; camera.quaternion.copy(this.wasTurn); camera.fov = this.wasFov; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  }
  /** Last thing in the picture, after the weapon. */
  draw(renderer: THREE.WebGLRenderer): void {
    if (this.now) { renderer.clearDepth(); renderer.render(this.scene, this.camera); return; }
    if (this.cold.length) this.warm(renderer, this.cold.pop()!);
  }
  clear(): void { if (this.now) { this.acts.get(this.now)!.act.root.visible = false; document.body.classList.remove('scared'); } this.now = null; this.left = 0; this.hold = null; this.ms = -1; this.night.visible = false; this.chin.intensity = 0; }

  private pose(r: Ready, ms: number, aspect: number) {
    const v = this.view, up = 1 - (1 - clamp((ms - 120) / 260, 0, 1)) ** 3, back = smoothstep(ms, 570, 800);
    const base = settings.lens; v.fov = base + PUNCH * up * (1 - back); v.roll = v.pitch = v.yaw = v.shake = v.dark = 0; Object.assign(v.chin, { color: 0xcfe4ea, intensity: 0.6, x: 0, y: -0.24, z: -0.36 });
    this.scene.userData.aspect = aspect; this.scene.userData.base = base; r.act.at(ms, v, this.gentle, this.seed);
    v.shake = Math.min(clamp(v.shake, 0, 1), this.gentle ? 0.3 : 1); v.fov = clamp(v.fov, 20, 120); if (this.gentle) { v.roll *= 0.4; v.pitch *= 0.4; v.yaw *= 0.4; } else v.roll = clamp(v.roll, -35 * DEG, 35 * DEG);
  }
  /** One face a frame while nobody is scared yet: programs, maps and geometry go to the card through a stamp of 4 by 4 pixels, so the first scare does not stutter. */
  private warm(renderer: THREE.WebGLRenderer, id: ArchetypeId) {
    const r = this.acts.get(id)!, to = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel(); this.stamp ??= new THREE.WebGLRenderTarget(4, 4); r.act.root.visible = this.night.visible = true; this.pose(r, 280, 16 / 9);
    const later: THREE.Object3D[] = []; r.act.root.traverse(o => { if (!o.visible) { later.push(o); o.visible = true; } }); // what only shows for a moment later on, like the ash of the Confessor
    renderer.setRenderTarget(this.stamp); renderer.render(this.scene, this.camera); renderer.setRenderTarget(to, face, mip); for (const o of later) o.visible = false; r.act.root.visible = this.night.visible = false; if (!this.cold.length) { this.stamp.dispose(); this.stamp = null; }
  }
}
