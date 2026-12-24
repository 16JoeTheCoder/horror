// Frozen by MAIN in CS15 (phase 0): what the six haunters are made of. A lane fills in its own files and never changes this one.
import type * as THREE from 'three';
import type { ArchetypeId } from '../../../shared/protocol';
import type { Synth } from '../audio/Synth';
import type { MonsterPose } from '../net/MonsterPose';

/** `eye` = the camera the frame is drawn with. `time` in seconds, `gentle` = reduced flashes. */
export interface BodyCtx { dt: number; time: number; eye: THREE.Vector3; gentle: boolean }

/** One of them in the world. At most 3 draw calls. */
export interface ArchetypeBody {
  /** Feet at the origin, facing +Z. Haunters.ts puts it at the pose; `update` may move its children, not it. */
  readonly root: THREE.Object3D;
  /** Where its sounds come from, and the voice of a dead player in Dead Air. */
  readonly mouth: THREE.Object3D;
  /** Every frame that it exists. pose.state: stalk, chase, windup, attack, recoil (it was hurt), dormant (it waits on a wall, phase 4) and so on. */
  update(pose: MonsterPose, ctx: BodyCtx): void;
  /** Before and after a security camera (or the dead) looks: true = this picture is not seen by an eye. */
  lens?(feed: boolean): void;
  dispose(): void;
}

/** `load` of client/src/assets/monsters/<id>/index.ts. Geometry, maps and materials are shared by everything the model hands out. */
export interface ArchetypeModel {
  body(): ArchetypeBody;
  /** The head, hands and whatever else fills the lens: made once, kept, reused by every scare. Named nodes are what the script moves. */
  close(): THREE.Object3D;
}

/** What a scare does to the lens. The driver resets it before every `at`. */
export interface ScareView {
  /** Vertical degrees of the overlay camera. The driver has already put its own punch (68 to 88) in; a script may change it. */
  fov: number;
  /** Radians, on top of where the player looks: they keep the mouse. */
  roll: number; pitch: number; yaw: number;
  /** 0..1 trauma. The driver shakes the camera with it and caps it for reduced flashes. */
  shake: number;
  /** 0..1 how much of the world behind goes dark. */
  dark: number;
  /** The light under its chin: colour, candela, and where it is (camera space, metres, -Z is forward; never nearer than 0.34 m). */
  chin: { color: number; intensity: number; x: number; y: number; z: number };
}
export interface ScareAct {
  /** Camera space: the lens at the origin, looking down -Z. A model that faces +Z looks into the lens. */
  readonly root: THREE.Object3D;
  /** Puts everything where it is `ms` after the start. A pure function of (ms, seed): checks step it to 0, 120, 280, 480 and 700. */
  at(ms: number, view: ScareView, gentle: boolean, seed: number): void;
}
/** `scare` of client/src/horror/scares/<id>.ts. */
export interface ScareScript { id: ArchetypeId; /** Length in ms, 820 unless there is a reason. */ ms: number; build(model: ArchetypeModel): ScareAct }

/** The three layers of every sting. The master (audio/scares/master.ts) sums and limits them to -1.5 .. -1.0 dBFS. */
export interface StingBus { /** 45 to 70 Hz, felt. */ sub: AudioNode; /** 800 Hz to 3 kHz: the scream. */ mid: AudioNode; /** 6 kHz and up: the edge. */ high: AudioNode }
/** `voice` of client/src/audio/scares/<id>.ts. Only Web Audio nodes, so it also renders in an OfflineAudioContext. */
export interface ArchetypeVoice {
  /** Schedules the whole scare from `at` (context time). `clip` = a short piece of a living teammate, Hollow only; null = nobody has spoken. */
  sting(s: Synth, bus: StingBus, at: number, seed: number, clip: AudioBuffer | null): void;
  /** What gives it away within 15 m, dry. Plays one phrase into dst now and returns the seconds until the next. `heat` 0 it wanders .. 1 it has heard you. */
  tell(s: Synth, dst: AudioNode, heat: number): number;
  /** The scream when it has been shot enough: 1.3 s, heard in every wing. */
  pain(s: Synth, dst: AudioNode): number;
}
