// Wire protocol, frozen in CS01. Mirrors server/src/protocol.rs field for field.
// `cargo test --test protocol_sync` parses the interfaces below and fails if a field name drifts.
// Systems that are not built yet send their neutral value ([], null, 0, false), never a missing field.
export * from './constants';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type Phase = 'lobby' | 'playing';
export type Mode = 'story1' | 'story2' | 'survival' | 'watch' | 'lockdown' | 'zombies_redline';
/** What has been broken this time in St. Jude (CS14). */
export type TaskKind = 'keys' | 'fuse' | 'drum' | 'code';
/** camp = the v0.1 clearing: lobby backdrop, and the map of every mode until its own map ships. */
/** `flat` is the proving ground, dev only. */
export type MapId = 'camp' | 'pinefall' | 'site09' | 'endless' | 'flat' | 'st_jude' | 'redline_sector9';
export type ZombieVariant = 'trench_corpse' | 'cave_spelunker' | 'barbed_strangler' | 'gas_mask_soldier' | 'turned_teammate';
export type ZombieState = 'prowling' | 'sound_converging' | 'enraged_sprint' | 'lunge_bite' | 'legless_crawl' | 'ragdoll_dead';
export type HitZone = 'head' | 'torso' | 'leg';
/** 1 rifle, 2 pistol, 3 pipe, 4 shotgun. Slot 4 is empty until a shotgun is picked up. */
export type WeaponSlot = 1 | 2 | 3 | 4;
/** 5 = the gun hangs on its sling and both hands are free. */
export type HandSlot = WeaponSlot | 5;
/** Bits of PlayerSnap.atts and of every *_mods mask on a weapon. */
export const ATT = { suppressor: 1, extmag: 2, reddot: 4, torch: 8 } as const;
/** Bits of Snapshot.modifiers and LobbySetModifiers.mask. */
export const MOD = { allMimics: 1, butterfingers: 2, hyperRagdoll: 4, permaStorm: 8 } as const;
export type EnemyKind = 'shrieker' | 'lurker' | 'mimic' | 'crawler' | 'brute' | 'matriarch' | 'abomination' | ArchetypeId;
/** The six haunters of CS15: numbers in game_design.json, names and colours in monsters.ts. */
export type ArchetypeId = 'confessor' | 'spindle' | 'seamstress' | 'frame_skip' | 'hollow' | 'warden' | 'widowmaker';
/** CS19. What the forest has kept on its tape. */
export type TakeKind = 'shot' | 'scream' | 'voice';
export type ScareWindow = 'quiet_drift' | 'cctv_exit' | 'map_close' | 'quiet_door_open' | 'mid_reload_or_jam' | 'cabinet_peek' | 'dark_turnaround' | 'cold_open_sting';
export type EnemyState = 'idle' | 'stalk' | 'chase' | 'windup' | 'attack' | 'stagger' | 'flee' | 'smash' | 'grab' | /** Shot until it hurt: 1.3 s of screaming (the Warden 4 s on its knees), then smoke. */ 'recoil' | 'dead';
export type BuildKind = 'barricade' | 'spikes' | 'platform' | 'floodlight' | 'bench' | 'boards';
/** support holds a tunnel, rockfall is a tunnel that is open until it is not, shutter opens by the story only, drum explodes. */
export type BreakableKind = 'door' | 'floodlight' | 'fusebox' | 'window' | 'support' | 'rockfall' | 'shutter' | 'drum';
export type ThrowKind = 'flare' | 'frag';
export type NpcState = 'wait' | 'follow' | 'odd' | 'flee' | 'held' | 'dead' | 'cower' | /** Told to stand there, at the end of a gun. */ 'stay';
export type InteractKind = 'note' | 'fuse' | 'fuse_slot' | 'switch' | 'gate' | 'radio' | 'flare_box' | 'keycard' | 'terminal' | 'campfire'
  /** PA desk: hold F and your live voice leaves every landmark with the key `speaker`. */
  | 'pa'
  /** F: in and out. Dark and quiet inside, nothing finds you. */
  | 'locker'
  /** Only in events: `id` is then the breakable, `key` 'open' or 'shut'. */
  | 'door'
  /** Only in events: `id` is the cart, `key` 'in', 'out', 'over' (slid to the wheel) or 'load' (put there by a carrier). */
  | 'seat'
  /** Hold F: blast door crank (`crank_0`..`crank_3`), bulkhead `lever` and `release`, `generator`. Progress is in `WatchSnap.holds`. */
  | 'crank'
  /** The security desk: E looks through its cameras on the whole screen. St. Jude and the chapel of Gallows Hill. */
  | 'console'
  /** A camera pole (`pole_1`..`pole_6`): hold F to repair a smashed one. */
  | 'pole'
  | 'duck' | 'cushion' | 'fish' | 'red_button' | 'bed' | 'lift_button' | 'mg' | 'med' | 'ammo_crate' | 'flood_switch' | 'claymore_switch';
export type TorchFault = 'none' | 'dim' | 'flicker' | 'dead';
export type ZoneKind = 'forest' | 'village' | 'chapel' | 'crypt' | 'trench' | 'cave' | 'waterfall' | 'dam' | 'turbine' | 'mine';
/** mag = a half-full magazine somebody dropped by reloading at a run. core = taken with F, never by walking over it. */
export type PickupKind = 'ammo' | 'mag' | 'core' | 'torch' | 'medkit' | 'scrap' | 'shotgun' | 'flare' | 'frag' | 'att_suppressor' | 'att_extmag' | 'att_reddot' | 'att_torch' | 'fuse' | 'keycard' | 'recorder';

// ---------- client -> server ----------
export interface InputFrame {
  seq: number;
  move_x: number;       // +1 = right (D), -1 = left (A). Steering when driving.
  move_z: number;       // +1 = forward (W). Throttle when driving.
  yaw: number;          // 0 faces +Z, forward = (sin yaw, 0, cos yaw)
  pitch: number;        // + looks up
  jump: boolean; sprint: boolean; crouch: boolean; ads: boolean; fire: boolean;
  reload: boolean;
  /** Pulse: one hammered press of R on a jam (never `event.repeat`). */
  clear_jam: boolean;
  /** Hold F: revive, else use the nearest interactable, else board or leave the cart. */
  revive: boolean;
  flashlight: boolean;
  /** Hold T: crank the torch. A press on a failing one is a smack. */
  crank: boolean;
  /** Hold B: hold your breath. 9 s of air, then a gasp everything near hears. */
  hold: boolean;
  /** Pulse, Space while reloading: the one try at a faster reload (`TAP_AT`, `TAP_CALM`, `TAP_FEAR`). */
  tap: boolean;
  /** V. */
  mag_check: boolean;
  /** G pulse: hoist a downed or legless teammate, or put them down. */
  carry: boolean;
  /** H held while driving. */
  horn: boolean;
  /** Pulse: 1 flare (Z), 2 frag (X). */
  throw_kind: 0 | 1 | 2;
  roll_dir: -1 | 0 | 1; // -1 left (Q), 1 right (E)
  weapon_slot: HandSlot;
}
/** hit = 25 damage from nobody, end = finish the match, die = bleed out now, horde = fill up to MAX_ENEMIES,
 *  calm = no more automatic spawns, thunder = one noise mask, extra = a Mimic wearing you, dawn = survival's revival. */
export type DevKind = 'ammo' | 'ragdoll' | 'down' | 'heal' | 'hit' | 'end' | 'die' | 'stage_clear' | 'dawn' | 'mule' | 'map_flat' | 'map_endless' | 'map_watch' | 'map_lockdown' | 'watch_ring' | 'watch_crank' | 'watch_three' | `watch_${TaskKind}` | 'watch_dark' | 'watch_breach' | 'watch_vent' | 'watch_open' | 'unlock'
  | 'horde' | 'clear_enemies' | 'calm' | 'thunder' | 'blackout' | 'strike' | 'storm' | 'drop' | 'extra' | 'feed_cut' | `spawn_${EnemyKind}` | 'scrap' | 'skip' | 'fort' | 'legless' | 'map_camp' | 'map_pinefall'
  | 'hush' | 'perch' | 'peek' | 'scare_twig' | 'scare_breath' | 'scare_knock' | 'scare_whisper' | 'scare_steps' | 'jam' | 'unjam' | `cue_${ArchetypeId}` | 'console' | 'locker' | 'smash_pole';
export type ClientMsg =
  | { type: 'JoinRoom'; room_code?: string; auth_id: string; name: string }
  | { type: 'LobbySelectChar'; char_id: number }
  | { type: 'LobbyToggleReady' }
  | { type: 'LobbyStartMatch' }
  /** Host only. */
  | { type: 'LobbySetMode'; mode: Mode }
  /** Anybody in the lobby. Bits that mean nothing are dropped. */
  | { type: 'LobbySetModifiers'; mask: number }
  /** CS19. How many companions come along, 0 to MAX_BOTS. Anybody may say so; they are in `players` with `bot`. */
  | { type: 'LobbyBots'; n: number }
  /** CS19. Looking through the drone, or not any more. Send on change. */
  | { type: 'Drone'; open: boolean }
  | ({ type: 'InputFrame' } & InputFrame)
  | { type: 'VoiceLevel'; level: number }
  /** Muted or micless players are easier prey for the director. */
  | { type: 'MicState'; on: boolean }
  /** "I have no microphone." Without one of the two nobody gets ready, and everybody sees which it is. */
  | { type: 'NoMic'; on: boolean }
  /** N: the walkie. Off: you hear nobody by radio, and no voice comes out of your pocket. */
  | { type: 'Radio'; on: boolean }
  /** Cameras (1 to 16) on the two screens of the desk in St. Jude, 0 = walked away from it. Send on change. */
  | { type: 'Cctv'; a: number; b: number }
  /** The M map was folded away. */
  | { type: 'MapClosed' }
  /** The dead: a lamp near this living player flickers. */
  | { type: 'LampPing'; target: number }
  /** From the desk on Gallows Hill: 6 s of light on this pole (1 to 6). */
  | { type: 'Floodlight'; cam: number }
  /** Host only. */
  | { type: 'HostMod'; id: number; block: boolean }
  /** Host only, in the lobby. levels in the order of ARCHETYPE_IDS, 0 (stays away) to 20; quick: ten minutes instead of twenty. */
  | { type: 'NightSetup'; custom: boolean; levels: number[]; quick: boolean }
  /** Index 0 to 2 into the `choices` of `excuse_prompt`. */
  | { type: 'Excuse'; pick: number }
  | { type: 'Overtime'; stay: boolean }
  /** V over a frosted lens. */
  | { type: 'LensWipe' }
  /** Key 5. p on the wall, at most 3 m from the eye, n its normal. */
  | { type: 'Chalk'; p: Vec3; n: Vec3; glyph: ChalkGlyph }
  /** G in a doorway, with nobody to carry. Both ends at shin height, at most 3.2 m apart. */
  | { type: 'Tripwire'; a: Vec3; b: Vec3 }
  /** Key 6 held. The sound goes from player to player over WebRTC, never here. */
  | { type: 'TapeRecord'; on: boolean }
  /** Key 6 let go: thrown where you look. ms = how much is on it. */
  | { type: 'TapeThrow'; ms: number }
  /** Sector-9 (CS17): bursts of three instead of full automatic (B), and the own laser (L). */
  | { type: 'RedlineRifle'; burst: boolean; laser: boolean }
  | { type: 'Build'; kind: BuildKind; p: Vec3; yaw: number }
  | { type: 'Demolish'; id: number }
  /** Telemetry only: a highlight was captured locally. No media ever leaves the client. */
  | { type: 'ClipCaptured'; reason: ClipReason }
  | { type: 'RtcSignal'; to_id: number; kind: string; payload: unknown }
  | { type: 'DevAction'; kind: DevKind };
export type BillKey = 'bullets' | 'doors' | 'dropped' | 'friendly_fire' | 'props' | 'ambulance';
export type ClipReason = 'fear' | 'limb' | 'crash' | 'death';
/** The last three are only ever written by something else. */
export type ChalkGlyph = 'arrow' | 'cross' | 'safe' | 'behind' | 'empty' | 'back';
export type ComicKind = 'duck' | 'cushion' | 'fish';
export type VoiceBadge = 'none' | 'helium' | 'tape_slow';
export type LiftLoad = 'empty' | 'crate' | 'bag' | 'guest';

// ---------- server -> client ----------
export interface TreeInit { p: Vec3; r: number; h: number }
export interface RockInit { /** tent: solid prism, p = ground centre, half = [half width, full height, half length]. */ kind: 'ball' | 'box' | 'log' | 'tent'; p: Vec3; half: Vec3; yaw: number }
/** Authoritative solid with no look of its own; landmarks and terrain dress it. p = centre. */
/** Every box is drawn as a timber wall or roof; cylinders are never drawn. */
export interface SolidInit { shape: 'box' | 'cylinder'; p: Vec3; half: Vec3; q: Quat }
/** Visual only: /assets/world/{key}.glb with its origin at p, except `campfire`, which the forest builds. */
export interface LandmarkInit { key: string; p: Vec3; yaw: number }
/** p = bottom centre of the closed leaf or post. */
export interface BreakableInit { id: number; kind: BreakableKind; p: Vec3; half: Vec3; yaw: number }
export interface InteractInit { id: number; kind: Exclude<InteractKind, 'door' | 'seat'>; /** Note id, zone or puzzle key. */ key: string; p: Vec3; yaw: number }
/** Walled volume that uses indoor reverb and no rain. */
export interface IndoorInit { p: Vec3; half: Vec3; yaw: number }
export interface WeaponInit {
  slot: WeaponSlot; key: 'ar_rust' | 'pistol_silenced' | 'melee_pipe' | 'shotgun_pump'; mag: number; reserve: number; dmg: number;
  speed: number; interval: number; auto: boolean; spread: number; jam: number; noise: number; knock: number;
  /** Projectiles per trigger pull. */
  pellets: number;
}
export interface CharacterInit {
  char_id: number; key: string; name: string; role: string;
  jam_clear_speed: number; revive_speed: number; melee_speed: number; melee_knockback: number;
  bleedout_mult: number; roll_distance: number; roll_cooldown: number;
}
/** Sent on join, on match start and on return to the lobby. Each one fully replaces the world. */
/** Box turned by yaw. mask = share of a noise that never leaves it. */
export interface ZoneInit { key: string; kind: ZoneKind; p: Vec3; half: Vec3; yaw: number; mask: number }
export interface TrapSnap { id: number; p: Vec3; yaw: number; /** Jaws open. */ set: boolean }
/** Somebody who was here before you. What they are is not on the wire. */
/** A survivor who left with the squad, or something that did. */
export interface Aboard { char_id: number; name: string; real: boolean }
export interface NpcSnap { id: number; char_id: number; name: string; p: Vec3; yaw: number; state: NpcState; speed: number }
export interface ThrownSnap { id: number; kind: ThrowKind; p: Vec3; fuse: number }
/** core: a fuse core lies in it. */
export interface TrolleySnap { id: number; p: Vec3; yaw: number; pitch: number; v: number; core: boolean }
/** A camera on a pole of Gallows Hill, numbered from 1. p = the lens; pitch + looks up. */
export interface CameraInit { id: number; label: string; p: Vec3; yaw: number; pitch: number }
export interface WorldInit {
  room_code: string; auth_id: string;
  /** This client's public id, used in snapshots, events and RTC. auth_id stays private. */
  player_id: number;
  seed: number; map_id: MapId; mode: Mode;
  /** Row-major: heights[iz * grid_res + ix]. */
  heights: number[];
  /** Per map. Never assume the GRID_RES / MAP_SIZE constants, which describe the camp map. */
  grid_res: number; map_size: number;
  trees: TreeInit[]; rocks: RockInit[]; solids: SolidInit[]; landmarks: LandmarkInit[];
  breakables: BreakableInit[]; interacts: InteractInit[]; indoors: IndoorInit[];
  /** Branches a monster can wait on. */
  perches: Vec3[];
  /** Places with their own fog, grade and echo. The smallest one around a point counts. */
  zones: ZoneInit[];
  /** Circles [x, z, radius] with water in them, all at the height `EnvSnap.water`. */
  pools: Vec3[];
  /** Lines the mine trolleys run on. */
  rails: Vec3[][];
  /** The six poles of Gallows Hill. Empty everywhere else. */
  cameras: CameraInit[];
  weapons: WeaponInit[]; characters: CharacterInit[];
  dev_actions: boolean;
}
export interface PlayerSnap {
  id: number; name: string; char_id: number; slot: number; ready: boolean; connected: boolean;
  /** CS19. A companion: a body like any other, and nobody behind it. Says so in the squad list and nowhere in the world. */
  bot: boolean;
  /** CS19. The gun hangs on its sling, both hands are free. weapon_slot 5 puts it there; 1 to 4 or the trigger brings it back in a quarter of a second. */
  slung: boolean;
  ack: number;
  p: Vec3; v: Vec3; yaw: number; pitch: number; height: number;
  grounded: boolean; crouch: boolean; sprint: boolean; aiming: boolean;
  roll_dir: -1 | 0 | 1; roll_t: number; roll_cd: number; roll_v: [number, number]; stagger: number;
  hp: number; downed: boolean; dead: boolean; bleedout: number;
  /** 0..1 */
  revive: number; reviving: boolean;
  weapon: WeaponSlot; ammo: [number, number]; jammed: boolean; reload_t: number; clear_t: number;
  light: boolean;
  /** Light that really comes out of the torch 0..1, its charge 0..1, and what is wrong with it. */
  beam: number; charge: number; fault: TorchFault; cranking: boolean;
  voice: number; mic: boolean;
  /** Bit i set = CHOP_JOINTS[i] is severed. */
  limbs: number;
  /** 0..1 */
  fear: number;
  /** 0 clean .. 1 shattered glass. */
  lens: number;
  mag_check: boolean;
  /** Dead Air: the monster this dead player's live voice comes out of, 0 = none (then it stays at the body). */
  haunts: number;
  /** Player id, 0 = none. */
  carried_by: number; carrying: number;
  /** Monster id that has this player in its hands, 0 = none. `p` is then where it holds them. */
  grabbed_by: number;
  /** Seconds left on the ground after a fall, 0 = up. Low, no weapon, no steps. */
  trip_t: number;
  /** Seconds left in a bear trap: no steps, the weapon still works. */
  snare_t: number;
  /** Bear traps in the pocket, at most 2. G lays one. */
  traps: number;
  /** Speaking through the PA. */
  on_air: boolean;
  /** Pickup id of the fuse core in both hands, 0 = none. No weapon, slower; G puts it down. */
  core: number;
  /** Interact id of the locker they hide in, 0 = none. */
  locker: number;
  /** Where something has put this body: 0 = where it fell, 1 = sat against a wall, 2 = stood up. */
  propped: 0 | 1 | 2;
  /** Vehicle id (0 = on foot) and seat 0..4, 0 = driver. */
  vehicle: number; seat: number;
  scrap: number;
  /** [flares, frags] */
  nades: [number, number];
  /** ATT bits on the held weapon. */
  atts: number;
  has_shotgun: boolean;
  /** Has said that they have no microphone. */
  no_mic: boolean;
  radio_off: boolean;
  /** 0 fresh .. 1 out of air. */
  breath: number; holding: boolean;
  /** Dead: seconds until a lamp can be touched again. */
  ping_cd: number;
  /** Breath for running that is gone, 0..STAMINA_MAX, and seconds until it comes back. */
  tired: number; rest_t: number;
  /** Alone only: injectors left. Hold F while down; `revive` is how far the needle is. */
  injector: number;
  /** Pieces of chalk, strings of cans. */
  chalk: number; wires: number;
  /** 0 none, 1 has the recorder, 2 is recording. */
  tape: 0 | 1 | 2;
  /** What the last match has done to their voice. */
  badge: VoiceBadge;
  /** Frost on the glass 0..1, until it is wiped. */
  frost: number;
}
/** weapon: 1..4 = WeaponSlot, 5 flare, 6 frag. */
export interface ProjectileSnap { id: number; owner: number; weapon: number; p: Vec3; v: Vec3 }
export interface PropSnap { id: number; kind: 'crate' | 'barrel'; half: Vec3; p: Vec3; q: Quat }
export interface EnemySnap {
  id: number; kind: EnemyKind; p: Vec3; yaw: number; state: EnemyState;
  /** Seconds spent in state; drives windups and one-shots. */
  state_t: number;
  /** 0..1 */
  hp: number;
  /** Bit per severed part, in the order of game_design.json enemies[kind].limbs. */
  limbs: number;
  /** Player id it hunts, 0 = none. */
  target: number;
  /** Boss phase 1..3. A mimic with phase 1 is The Extra: draw it as the player in `target`, without label or torch.
   *  0 for everything else, and for a mimic that has been unmasked.
   *  2 / 3 = half behind a trunk, leaning out to its left / right. 4 = on a perch, 5 = falling from it. */
  phase: number;
}
/** p = bottom centre. hp 0..1. */
/** hp = share of full health. */
export interface StructureSnap { id: number; kind: BuildKind; owner: number; p: Vec3; yaw: number; hp: number; tier: number }
/** hp 0..1; 0 = broken and no longer solid. on = lit or powered. */
/** hp = share of full health, 0 = broken. `on` = powered: floodlights and fuse boxes. For a door: open, and nothing is in the way. */
export interface BreakableSnap { id: number; hp: number; on: boolean }
export interface PickupSnap { id: number; kind: PickupKind; p: Vec3 }
/** p = chassis centre. seats[i] = player id or 0. */
export interface VehicleSnap {
  id: number; p: Vec3; q: Quat; v: Vec3; steer: number; speed: number;
  seats: [number, number, number, number, number, number]; hp: number; light: boolean; horn: boolean;
}
export interface EnvSnap {
  /** 0 calm .. 1 full storm. */
  storm: number; rain: number; wind: [number, number];
  /** 0 midnight, 0.5 dawn, 1 day. */
  daylight: number;
  blackout: boolean;
  /** Director curve 0..1; drives music and ambience. */
  tension: number;
  /** Thunder currently swallows gunfire noise. */
  masked: boolean;
  /** Height of the water in every pool of the map. */
  water: number;
  /** Turbines running: nobody hears a step near them. */
  turbines: boolean;
  /** Seconds until the lift arrives, -1 = it stands. */
  lift: number;
}
export interface MatchSnap {
  /** Story: stage key from game_design.json. Survival: 'day' | 'night'. */
  stage: string;
  objective: string;
  progress: number; goal: number;
  /** Seconds left in a timed stage or phase, -1 = untimed. */
  timer: number;
  elapsed: number;
  night: number; campfire: number; enemies_left: number;
  /** 0..1, -1 = no boss. */
  boss_hp: number;
  /** Seconds until the match belongs to the players, 0 = it does. It starts at OPENING_SEC: a film (`film` = which), then ARRIVAL_SEC in which the squad stands there and talks. */
  opening: number; film: number;
  /** The night shift, ten times a second. Left out in between and in every other mode: keep the last one. */
  watch?: WatchSnap;
  /** Where to go now. Left out while nothing changed since the last second: keep the last list. */
  beacons?: BeaconSnap[];
  /** Gallows Hill, a few times a second: keep the last list. */
  poles?: PoleSnap[];
  /** In the first snapshot of a match and every second after it: keep the last one. The same for `setup`, also in the lobby. */
  scaling?: ScalingProfile;
  setup?: NightSetup;
  /** St. Jude, together with `watch`: keep the last one. */
  shift?: ShiftSnap;
  /** CS19. The drone over the squad, five times a second: keep the last one. Never there in St. Jude and in Sector-9. */
  drone?: DroneSnap;
  /** Sector-9. On the wire ten times a second and whenever a hand, a bite or a burst changes; `unpackSnapshot` puts the last one into the snapshots between. */
  redline?: RedlineSnap;
}
/** CS19. Where it hangs, how badly the picture tears 0..1, seconds until it flies again (0 = it does), battery 0..1. */
export interface DroneSnap { p: Vec3; jam: number; down: number; battery: number }
/** What this many players are measured by, see shared/pacing.ts. Seconds and metres. */
export interface ScalingProfile {
  players: number; stagger_mult: number; power_drain_mult: number; dual_key_window: number;
  /** How long the lever of a wing keeps its door open by itself, 0 = somebody has to hold it. */
  bulkhead_latch: number;
  /** 0 = nobody is there to do it: the injector. */
  revive_time: number;
  linger: [number, number];
  /** 0 = nobody has to be relieved. */
  handover_every: number;
  isolation_dist: number; crank_time: number;
}
export interface NightSetup { custom: boolean; levels: number[]; quick: boolean }
/** Times are seconds left, -1 = not now. */
export interface ShiftSnap {
  /** The whole shift: midnight to six. */
  length: number;
  /** Until whoever sits at the desk has to be relieved (shown from 15 on), and until a locked desk opens again. */
  handover: number; locked: number;
  /** The night guard: the camera he stands before (0 = none), whether he looks into it, whether he is on his way to the booth, and where he is. */
  guard_cam: number; guard_looks: boolean; guard_comes: boolean; guard_p: Vec3; guard_yaw: number;
  /** The bed that calls (1 to 12), 0 = none. Its interact is `bed_<n>`. */
  bed: number; bed_t: number;
  /** Two cameras whose LABELS have changed places. Never say so. */
  swapped: [number, number];
  /** Arrival 1 to 3, 0 = elsewhere; how far it has come up and how far its doors are open, 0..1. */
  lift: number; lift_way: number; lift_door: number; lift_load: LiftLoad;
  /** Player whose face knocks at the gate, 0 = nobody. */
  visitor: number;
  /** Fire drill: until it begins (60 at most), and until the doors may shut again. */
  drill: number; drill_open: number;
  vote: number; stay: number[]; leave: number[]; overtime: boolean;
  /** Alone: the order of the switches, for ten seconds. */
  pager: [number, number, number] | null;
}
/** CS17. One of the horde. Dead ones are not in the list any more: `gore` with `dead` was the last anybody heard of them. of: whose body this was, 0 = nobody's. */
export interface ZombieSnap { id: number; variant: ZombieVariant; state: ZombieState; p: Vec3; yaw: number; legs: boolean; of: number }
/** All of Sector-9. Times are seconds left; `zones` and `gear` go by zone: 0 bunker, 1 north, 2 east, 3 south, 4 west. */
export interface RedlineSnap {
  /** 0..100, and where it is loudest. */
  heat: number; hottest: Vec3; enraged: boolean;
  zones: PressureSnap[]; mgs: MgSnap[]; gear: OutpostSnap[]; squad: SoldierSnap[];
  kills: number; rotated: number; cured: number; turned: number;
}
/** How long they have sat in one place, 0..100. Tremor from 65, overrun from 95 until it is down to 35. */
export interface PressureSnap { pressure: number; tremor: boolean; overrun: boolean }
/** The gun of an outpost, standing at the interact `mg_<zone>`. operator 0 = nobody. heat 0..100, steam = seconds of overheat left. */
export interface MgSnap { zone: number; operator: number; yaw: number; pitch: number; heat: number; steam: number; firing: boolean }
export interface OutpostSnap { flood: number; flood_cd: number; armed: boolean; clay_cd: number; med_cd: number }
/** What only this mode knows of a player. infected: seconds until they turn, 0 = clean. biter: zombie with its teeth in them, shove 0..1. hold: 0..1 of whatever they hold F for. */
export interface SoldierSnap { id: number; infected: number; biter: number; shove: number; syringe: boolean; ammo_cd: number; hold: number; burst: boolean; laser: boolean }
export interface RedlineEnd { survived: number; kills: number; rotated: number; cured: number; turned: number }
/** Chalk on a wall. by 0 = none of you wrote this. */
export interface MarkSnap { id: number; by: number; glyph: ChalkGlyph; p: Vec3; n: Vec3 }
export interface WireSnap { id: number; a: Vec3; b: Vec3 }
/** The recorder where somebody threw it; it talks for `left` more seconds. */
export interface TapeSnap { id: number; owner: number; p: Vec3; left: number }
/** While it plays, nothing comes within 8 m of it. pitch 1 down to 0.45. */
export interface RadioSnap { p: Vec3; on: boolean; pitch: number }
/** One line of the bill, in whole dollars. */
export interface BillItem { key: BillKey; count: number; each: number }
/** label: two to four words. */
export interface BeaconSnap { id: number; p: Vec3; label: string }
/** Times are seconds left. fix: 0..1 of a repair. */
export interface PoleSnap { id: number; sabotaged: boolean; flood: number; flood_cd: number; alert: number; fix: number }
/** A cabinet (id of its interact): open 0 shut, 0.15 a crack to look through, 1 open. */
export interface HideSnap { id: number; open: number; occupant: number; forced: boolean }
/** A door (id of its breakable) under attack: bash 0..1 over BASH_SEC. */
export interface DoorSnap { id: number; bash: number }
/** What the desk in St. Jude knows (CS14). */
export interface WatchSnap {
  power: number;
  /** Bits: 0 blackout, 1 steam in wing D, 2 the gate is open, 3 one may do the work of two, 4 lockdown. */
  flags: number;
  /** Floodlights, by wing (A = bit 0). */
  lights: number;
  /** Cameras that show nothing, bit 0 = camera 1. 15 and 16 show nothing anyway. */
  cams: number;
  /** Bodies that are not on their table any more, bit 0 = `body_1`. */
  gone: number;
  /** Seconds until the generator can be cranked again. */
  cool: number;
  valves: number;
  /** Something climbs: 1 in the dumbwaiter, 2 in the vent. */
  breach: number;
  /** Tables without a name in the register (`jude_tags`), bit 0 = `body_1`. These get up, but for one of them. */
  tags: number;
  /** The telephone on the desk rings (`phone`). F picks it up; who it was comes as a `radio` event. */
  ring: boolean;
  /** Dead player, and the monster over them. Their live voice comes out of it (`haunts`). */
  guards: [number, number][];
  holds: HoldSnap[];
  task: TaskSnap | null;
}
/** How far somebody is with the thing they hold: `id` of the interact, 0..1. */
export interface HoldSnap { id: number; k: number }
export interface TaskSnap {
  kind: TaskKind;
  /** keys: which pair, `key_<pair>_0` and `key_<pair>_1`. */
  pair: number;
  /** Seconds until it costs power. */
  due: number;
  keys: [boolean, boolean];
  /** code: the order of `code_0`..`code_2`. Shown on screen B, and nowhere else. */
  code: Vec3;
  step: number;
}
/** Binary frames (CS14): one or more cues, each its id and this many bytes. -1 travels as 255. */
export const CUE = { cascade: 1, twitch: 2, riser: 3, door: 4, cam: 5, breach: 6, slam: 7, reload: 8, power: 9, blame: 10 } as const;
export const CUE_LEN = [0, 3, 2, 2, 2, 2, 1, 1, 2, 2, 2] as const;
export interface Snapshot {
  tick: number; phase: Phase; host_id: number;
  /** Lobby choice, then the running match. */
  mode: Mode; modifiers: number;
  players: PlayerSnap[]; projectiles: ProjectileSnap[];
  /** Moving props only; the full set arrives on join and match start. */
  props: PropSnap[];
  /** 15 Hz: null on odd ticks = keep the last list. */
  enemies: EnemySnap[] | null;
  /** CS17, 15 Hz like the monsters. Missing on odd ticks and everywhere but in Sector-9. */
  zombies?: ZombieSnap[];
  vehicles: VehicleSnap[];
  env: EnvSnap; match: MatchSnap;
  /** Full lists, sent on join, at match start and when something changed. null = keep the last one. */
  structures: StructureSnap[] | null; breakables: BreakableSnap[] | null; pickups: PickupSnap[] | null;
  /** Ids of used interactables. Same null rule. */
  used: number[] | null;
  /** Bear traps on the ground. Same null rule. */
  traps: TrapSnap[] | null;
  /** Cabinets that are not shut and empty, and doors under attack. Same null rule. */
  hides: HideSnap[] | null; bashed: DoorSnap[] | null;
  thrown: ThrownSnap[]; npcs: NpcSnap[]; trolleys: TrolleySnap[];
  /** null = unchanged since the last list. */
  marks: MarkSnap[] | null; wires: WireSnap[] | null;
  tapes: TapeSnap[];
  /** null = this map has none. */
  radio: RadioSnap | null;
}
export type BlameStamp = 'act_of_god' | 'rang_bell' | 'own_trap' | 'sealed_in' | 'screamed' | 'shot_friend' | 'held_pipe' | 'reloaded_running' | 'own_grenade' | 'crashed_mule' | 'breaker_tripped' | 'fire_went_low' | 'camera_lied'
  | 'locked_out' | 'dropped_bulkhead' | 'ignored_bag' | 'secret_basement' | 'camped_corpse';
export type GameEvent =
  | { kind: 'hit_impulse'; target: number; by: number; weapon: number; dmg: number; p: Vec3; impulse: Vec3; ragdoll: boolean }
  | { kind: 'shot_fx'; by: number; weapon: WeaponSlot; p: Vec3; dir: Vec3 }
  | { kind: 'impact'; p: Vec3; n: Vec3; surface: 'world' | 'prop' | 'player' | 'enemy' | 'wood' | 'metal' }
  | { kind: 'jam_click'; by: number }
  | { kind: 'limb_sever'; target: number; limb: string; impulse: Vec3 }
  | { kind: 'player_downed'; target: number; by: number; impulse: Vec3 }
  | { kind: 'player_revived'; target: number; by: number }
  | { kind: 'player_died'; target: number }
  | { kind: 'player_respawned'; target: number }
  /** clear and dawn bring the dead back whole; restart follows a full wipe in story mode. */
  | { kind: 'stage'; what: 'clear' | 'restart' | 'dawn' | 'task' | 'mended' | 'gate' }
  /** Wrong Camera: `target` sees through the monster `source` for at most 2 s. Input keeps working. */
  | { kind: 'feed_cut'; target: number; source: number; seconds: number }
  | { kind: 'lens_crack'; target: number; amount: number }
  /** One small scare for one player. side: -1 left, 1 right. The client decides how it sounds. */
  /** One of the haunters, in the face of this player, with every key still alive. */
  | { kind: 'scare_cue'; target: number; archetype: ArchetypeId; non_lethal: boolean; window: ScareWindow; seed: number }
  /** stagger: it screams, heard everywhere. vanish: black smoke. back: it hunts again. */
  | { kind: 'haunt'; id: number; archetype: ArchetypeId; what: 'stagger' | 'vanish' | 'back'; p: Vec3 }
  | { kind: 'lamp_flicker'; source: number; target: number; p: Vec3; seconds: number }
  /** This dead player speaks out of that monster from now on, 0 = into the ears of the squad again. */
  | { kind: 'dead_air'; target: number; monster: number }
  | { kind: 'pole'; id: number; what: 'motion' | 'smash' | 'fixed' | 'flood'; p: Vec3 }
  | { kind: 'scare'; target: number; what: 'twig' | 'breath' | 'knock' | 'whisper' | 'steps'; side: number }
  /** CS16. One wet step behind somebody who has just stopped. */
  | { kind: 'extra_footstep'; target: number; p: Vec3 }
  /** Something holds this door from the far side. need: how many have to push together, 0 = it has let go. cracked: it gave a hand's breadth and was slammed. */
  | { kind: 'door_hold'; door: number; need: number; cracked: boolean }
  /** CS19. Somebody screams, and it is not their microphone. The same seed is the same scream everywhere. */
  | { kind: 'scream'; by: number; seed: number }
  /** CS19. The forest plays back what `by` did, from `p`. id = the monster it comes out of, 0 = none. Numbers only: the sound is in the memory of each client. */
  | { kind: 'echo'; id: number; take: TakeKind; by: number; char_id: number; weapon: number; p: Vec3; seed: number }
  /** CS19. A companion says something. `key`: a line the client knows. */
  | { kind: 'callout'; by: number; key: string }
  /** Two quick presses of the torch: "here". by = who, 0 = nobody. n = how often it goes off and on. p = where the light is. */
  | { kind: 'blink'; by: number; n: number; p: Vec3 }
  /** A friend's gun in an empty room: as many rounds as `target` has left in the magazine. */
  | { kind: 'phantom_gunshots'; target: number; weapon: number; count: number; p: Vec3 }
  /** Something breathes on this lens. wiped: the hand went over it. face: and there it is, for a blink. */
  | { kind: 'lens_breath'; target: number; wiped: boolean; face: boolean }
  /** Something walks past a window with a dead friend in its arms. `target` sees it. */
  | { kind: 'window_carry'; target: number; from: Vec3; to: Vec3; seconds: number }
  | { kind: 'corporate_pa'; line: number }
  /** Only for the killer. Ten seconds. */
  | { kind: 'excuse_prompt'; killer: number; victim: number; choices: [number, number, number] }
  | { kind: 'excuse'; killer: number; victim: number; excuse: number }
  | { kind: 'comic_prop'; id: number; prop: ComicKind; by: number; p: Vec3 }
  /** real: once a match it does something. */
  | { kind: 'red_button'; id: number; by: number; real: boolean; p: Vec3 }
  | { kind: 'wire'; id: number; what: 'set' | 'snap'; by: number; p: Vec3 }
  /** CS17. A zombie was hit. off: the head burst or the leg came off; dead: this was the last of it, let it fall along `dir`. */
  | { kind: 'gore'; id: number; variant: ZombieVariant; zone: HitZone; p: Vec3; dir: Vec3; off: boolean; dead: boolean }
  /** shove: got it off, or a friend did. tear: nobody did. */
  | { kind: 'bite'; target: number; id: number; variant: ZombieVariant; what: 'grab' | 'shove' | 'tear' }
  | { kind: 'cured'; target: number; by: number }
  /** The minute is over: `target` is dead, and `id` gets up. */
  | { kind: 'turned'; target: number; id: number }
  /** One round of a mounted gun, and where it ended. */
  | { kind: 'mg_shot'; zone: number; by: number; p: Vec3; to: Vec3 }
  | { kind: 'claymore'; zone: number; p: Vec3; yaw: number }
  /** rotation: a new outpost held, syringes are full again. */
  | { kind: 'redline'; what: 'tremor' | 'overrun' | 'clear' | 'enraged' | 'calm' | 'rotation'; zone: number; p: Vec3 }
  | { kind: 'tape'; id: number; what: 'record' | 'throw' | 'done'; by: number; p: Vec3 }
  | { kind: 'injector'; target: number; what: 'start' | 'saved' }
  /** St. Jude, for the ears. n: warn = seconds, call and answered = bed, ding = arrival, drill = seconds, knock = player whose face it has. */
  | { kind: 'shift'; what: 'warn' | 'buzzer' | 'relieved' | 'call' | 'answered' | 'ding' | 'sent' | 'knock' | 'drill' | 'doors' | 'vote' | 'overtime'; n: number; p: Vec3 }
  /** Wind, rain and crickets fall silent for this player. A `scare` ends it; 0 seconds = something real did. */
  | { kind: 'silence'; target: number; seconds: number }
  /** Bark falls from p; the monster `id` follows about a second later. */
  | { kind: 'perch_drop'; id: number; p: Vec3 }
  | { kind: 'enemy_hit'; id: number; by: number; weapon: number; dmg: number; p: Vec3; impulse: Vec3; weak: boolean }
  | { kind: 'enemy_sever'; id: number; limb: string; impulse: Vec3 }
  | { kind: 'enemy_died'; id: number; enemy: EnemyKind; by: number; p: Vec3; impulse: Vec3 }
  | { kind: 'enemy_attack'; id: number; target: number; p: Vec3 }
  | { kind: 'shriek'; id: number; p: Vec3; radius: number }
  /** victim_id is the public player id. auth_id never goes on the wire: it is a login secret. */
  | { kind: 'mimic_broadcast'; monster_id: number; victim_id: number; clip_seed: number }
  | { kind: 'boss_phase'; id: number; phase: number }
  | { kind: 'lightning'; p: Vec3; power: number; delay: number }
  /** A strike is coming for this player's pipe. Putting it away in time cancels it. */
  | { kind: 'rod_hum'; target: number; seconds: number }
  | { kind: 'blackout'; on: boolean }
  | { kind: 'breakable_hit'; id: number; p: Vec3; impulse: Vec3; broken: boolean }
  | { kind: 'structure_built'; id: number; by: number; p: Vec3 }
  | { kind: 'structure_hit'; id: number; p: Vec3; impulse: Vec3; destroyed: boolean; build: BuildKind }
  | { kind: 'carry'; by: number; target: number; on: boolean }
  /** A monster lifts somebody (`seconds` until they are down) or drags them off into the woods. 60 damage frees them. */
  | { kind: 'grab'; target: number; by: number; drag: boolean; seconds: number }
  | { kind: 'grab_end'; target: number; by: number; saved: boolean }
  /** Fell over it while running backwards; `PlayerSnap.trip_t` counts the seconds on the ground. */
  | { kind: 'trip'; target: number; over: 'corpse' | 'limb' | 'crate'; p: Vec3 }
  /** Fuse core: taken with F, put down with G or by falling, seated in a pump. Lying ones are pickups of the kind `core`. */
  | { kind: 'core'; id: number; what: 'take' | 'drop' | 'seat'; by: number; p: Vec3 }
  /** fail: this torch begins to fail. crank, smack: heard by everybody near. */
  | { kind: 'torch'; target: number; what: 'fail' | 'crank' | 'smack' }
  /** The loud one of a pack beats on whatever is near, so that you look at it. */
  | { kind: 'decoy'; id: number; p: Vec3 }
  /** A hand on the handle of a shut door. After the third beat it breaks in, or goes away. */
  | { kind: 'rattle'; id: number; door: number; beat: number }
  /** The chapel bell rings. by 0 = nobody. */
  | { kind: 'bell'; by: number; p: Vec3 }
  /** Bear trap. snap: it closed on `target` (player or monster id, 0 = shot). arm, take, lay: what `by` did with it. */
  | { kind: 'trap'; id: number; what: 'snap' | 'arm' | 'take' | 'lay'; by: number; target: number; p: Vec3 }
  /** Tunnel `id` (its rockfall): cracking for 1.2 s, then done = shut for good. */
  | { kind: 'collapse'; id: number; p: Vec3; done: boolean }
  /** The trolley hit somebody (player id), or the end of the line (0). */
  | { kind: 'trolley_hit'; id: number; target: number; p: Vec3; v: number }
  /** Something has carried this body away while nobody looked, along `path`. */
  | { kind: 'hoard'; target: number; path: Vec3[]; pose: 'sit' | 'stand' }
  /** what: found, says (`key` = which line), turns (it was never on your side), torn (`by` = monster). */
  | { kind: 'npc'; id: number; what: 'found' | 'says' | 'turns' | 'torn'; key: string; by: number; p: Vec3 }
  /** A boss announces where it will hit, `t` seconds from now, `r` metres wide. phase: `r` = which. */
  | { kind: 'boss'; id: number; what: 'rise' | 'slam' | 'throw' | 'land' | 'call' | 'ring' | 'charge' | 'crash' | 'vent' | 'phase'; p: Vec3; r: number; t: number }
  /** Keep the snapshots tick_from..tick_to as tape `slot` (0..2). `stamp` is what began it, `by` who (0 = nobody), `level` how loud a scream was, 0..1. */
  | { kind: 'highlight'; slot: number; tick_from: number; tick_to: number; subject: number; reason: 'death' | 'limb' | 'grab' | 'crash' | 'guest' | 'boss' | 'fear'; stamp: BlameStamp; by: number; level: number }
  /** A rule that always held did not, twice a match at most. screen: only `target` sees somebody on it who is not there. fire: it keeps nothing away for 14 s. */
  | { kind: 'sabotage'; what: 'breaker' | 'fire' | 'screen'; target: number; p: Vec3 }
  | { kind: 'explosion'; p: Vec3; radius: number }
  | { kind: 'pickup'; id: number; by: number; item: PickupKind }
  | { kind: 'interact'; id: number; by: number; what: InteractKind; key: string }
  | { kind: 'objective'; stage: string; text: string }
  | { kind: 'radio'; speaker: string; text: string }
  | { kind: 'wave'; night: number; day: boolean }
  | { kind: 'horn'; id: number; by: number }
  | { kind: 'vehicle_crash'; id: number; p: Vec3; dv: number }
  | { kind: 'eject'; target: number; vehicle: number; impulse: Vec3 };
export interface Award { key: string; title: string; player_id: number; value: number }
export interface PlayerTotals {
  player_id: number; kills: number; downs: number; deaths: number; revives: number; jams: number; ff_dmg: number; dmg: number;
  loudest: number; built: number; clips: number; limbs_lost: number;
}
export interface Lifetime {
  matches: number; wins: number; kills: number; deaths: number; revives: number; jams: number; clips: number; best_night: number; playtime: number;
}
export type ServerMsg =
  | ({ type: 'WorldInit' } & WorldInit)
  | ({ type: 'Snapshot' } & Snapshot)
  /** Everything that happened in one tick, in order. Never empty. */
  | { type: 'Events'; list: GameEvent[] }
  /** Match over; a lobby WorldInit follows. */
  | { type: 'MatchEnd'; won: boolean; mode: Mode; elapsed: number; night: number; awards: Award[]; totals: PlayerTotals[]; /** What the company wants for it. */ bill: BillItem[]; /** Who died most, 0 = nobody, and what that does to their voice in the next match. */ badge: number; voice: VoiceBadge; /** Who came along on the boat. `real` is told here for the first time. */ aboard: Aboard[]; /** Sector-9 only. */ redline: RedlineEnd | null }
  /** Private to its owner, after join and after each match. */
  | { type: 'Profile'; stats: Lifetime; badges: string[]; unlocked: number }
  /** What the owner has turned on `/admin`, as far as a client has to reckon with it. `intervals` by weapon slot - 1. */
  | { type: 'Tuning'; speed: number; stamina: number; bleedout: number; intervals: number[]; /** Both of the rifle in Sector-9. */ burst_rest: number; reload: number }
  | { type: 'RtcSignal'; from_id: number; kind: string; payload: unknown }
  | { type: 'Error'; code: string; message: string };
