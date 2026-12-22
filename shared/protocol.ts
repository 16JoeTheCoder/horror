// Wire protocol and gameplay constants. Mirrors server/src/constants.rs and server/src/protocol.rs.
// `cargo test --test constants_sync` parses the constants below and fails if a value drifts.

export const MAX_PLAYERS = 5;
export const TICK_HZ = 30;
export const MAP_SIZE = 100.0;
export const GRID_RES = 65;
export const STAND_HEIGHT = 1.80;
export const CROUCH_HEIGHT = 1.15;
export const CAPSULE_RADIUS = 0.35;
export const WALK_SPEED = 4.6;
export const SPRINT_SPEED = 7.2;
export const CROUCH_SPEED = 2.6;
export const ADS_SPEED_MULT = 0.65;
export const ROLL_DURATION = 0.55;
export const ROLL_COOLDOWN = 0.95;
export const ROLL_SPEED = 8.5;
export const FRIENDLY_FIRE_SCALE = 0.25;
export const REVIVE_HOLD_SEC = 2.5;
export const REVIVE_RANGE = 2.5;
export const BLEEDOUT_SEC = 35.0;
export const REVIVE_HP = 40.0;
export const MAX_HP = 100.0;
export const RESPAWN_SEC = 4.0;
export const GRAVITY = 18.0;
export const JUMP_SPEED = 6.2;
export const GROUND_ACCEL = 60.0;
export const AIR_ACCEL = 14.0;
export const DOWNED_SPEED = 0.7;
export const KCC_OFFSET = 0.02;
export const STEP_HEIGHT = 0.35;
export const STEP_MIN_WIDTH = 0.2;
export const SNAP_DISTANCE = 0.35;
export const SNAG_RATIO = 0.85;
export const SNAG_LIFT = 0.04;
export const MAX_SLOPE_DEG = 50.0;
export const EYE_STAND = 1.62;
export const EYE_CROUCH = 1.02;
export const EYE_DOWNED = 0.45;
export const JAM_CLEAR_SEC = 0.85;
export const RELOAD_SEC = 1.35;
export const VOICE_NOISE_MIN = 40;
export const CAMP_RADIUS = 14.0;
export const CLIFF_RADIUS = 46.0;
export const FIRE_RADIUS = 0.7;
export const PROP_COUNT = 10;

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type Phase = 'lobby' | 'playing';
/** 1 rifle, 2 pistol, 3 pipe. */
export type WeaponSlot = 1 | 2 | 3;

// ---------- client -> server ----------
export interface InputFrame {
  seq: number;
  move_x: number;       // +1 = right (D), -1 = left (A)
  move_z: number;       // +1 = forward (W)
  yaw: number;          // 0 faces +Z, forward = (sin yaw, 0, cos yaw)
  pitch: number;        // + looks up
  jump: boolean; sprint: boolean; crouch: boolean; ads: boolean; fire: boolean;
  reload: boolean; clear_jam: boolean; revive: boolean; flashlight: boolean;
  roll_dir: -1 | 0 | 1; // -1 left (Q), 1 right (E)
  weapon_slot: WeaponSlot;
}
export type DevKind = 'ammo' | 'ragdoll' | 'down' | 'heal';
export type ClientMsg =
  | { type: 'JoinRoom'; room_code?: string; auth_id: string; name: string }
  | { type: 'LobbySelectChar'; char_id: number }
  | { type: 'LobbyToggleReady' }
  | { type: 'LobbyStartMatch' }
  | ({ type: 'InputFrame' } & InputFrame)
  | { type: 'VoiceLevel'; level: number }
  | { type: 'RtcSignal'; to_id: number; kind: string; payload: unknown }
  | { type: 'DevAction'; kind: DevKind };

// ---------- server -> client ----------
export interface TreeInit { p: Vec3; r: number; h: number }
export interface RockInit { /** tent: solid prism, p = ground centre, half = [half width, full height, half length]. */ kind: 'ball' | 'box' | 'log' | 'tent'; p: Vec3; half: Vec3; yaw: number }
export interface WeaponInit {
  slot: WeaponSlot; key: 'ar_rust' | 'pistol_silenced' | 'melee_pipe'; mag: number; reserve: number; dmg: number;
  speed: number; interval: number; auto: boolean; spread: number; jam: number; noise: number; knock: number;
}
export interface CharacterInit {
  char_id: number; key: string; name: string; role: string;
  jam_clear_speed: number; revive_speed: number; melee_speed: number; melee_knockback: number;
  bleedout_mult: number; roll_distance: number; roll_cooldown: number;
}
export interface WorldInit {
  room_code: string; auth_id: string;
  /** This client's public id, used in snapshots, events and RTC. auth_id stays private. */
  player_id: number;
  seed: number;
  /** Row-major: heights[iz * grid_res + ix]. */
  heights: number[];
  grid_res: number; map_size: number;
  trees: TreeInit[]; rocks: RockInit[]; weapons: WeaponInit[]; characters: CharacterInit[];
  dev_actions: boolean;
}
export interface PlayerSnap {
  id: number; name: string; char_id: number; slot: number; ready: boolean; connected: boolean;
  ack: number;
  p: Vec3; v: Vec3; yaw: number; pitch: number; height: number;
  grounded: boolean; crouch: boolean; sprint: boolean; aiming: boolean;
  roll_dir: -1 | 0 | 1; roll_t: number; roll_cd: number; roll_v: [number, number]; stagger: number;
  hp: number; downed: boolean; dead: boolean; bleedout: number;
  /** 0..1 */
  revive: number; reviving: boolean;
  weapon: WeaponSlot; ammo: [number, number]; jammed: boolean; reload_t: number; clear_t: number;
  light: boolean; voice: number;
  /** Bit i set = CHOP_JOINTS[i] is severed. */
  limbs: number;
}
export interface ProjectileSnap { id: number; owner: number; weapon: WeaponSlot; p: Vec3; v: Vec3 }
export interface PropSnap { id: number; kind: 'crate' | 'barrel'; half: Vec3; p: Vec3; q: Quat }
export interface Snapshot {
  tick: number; phase: Phase; host_id: number;
  players: PlayerSnap[]; projectiles: ProjectileSnap[];
  /** Moving props only; the full set arrives on join, match start and once a second. */
  props: PropSnap[];
}
export type GameEvent =
  | { kind: 'hit_impulse'; target: number; by: number; weapon: number; dmg: number; p: Vec3; impulse: Vec3; ragdoll: boolean }
  | { kind: 'shot_fx'; by: number; weapon: WeaponSlot; p: Vec3; dir: Vec3 }
  | { kind: 'impact'; p: Vec3; n: Vec3; surface: 'world' | 'prop' | 'player' }
  | { kind: 'jam_click'; by: number }
  | { kind: 'limb_sever'; target: number; limb: string; impulse: Vec3 }
  | { kind: 'player_downed'; target: number; by: number; impulse: Vec3 }
  | { kind: 'player_revived'; target: number; by: number }
  | { kind: 'player_died'; target: number }
  | { kind: 'player_respawned'; target: number };
export type ServerMsg =
  | ({ type: 'WorldInit' } & WorldInit)
  | ({ type: 'Snapshot' } & Snapshot)
  | ({ type: 'GameEvent' } & GameEvent)
  | { type: 'RtcSignal'; from_id: number; kind: string; payload: unknown }
  | { type: 'Error'; code: string; message: string };
