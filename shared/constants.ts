// Shared gameplay constants. Mirrors server/src/constants.rs, which stays the source of truth.
// `cargo test --test constants_sync` parses this file and fails if a value drifts. Numbers only.
// Tunables that are not needed for prediction live in shared/game_design.json.
export const MAX_PLAYERS = 6;
/** Haunters there are: the length of every list in the order of ArchetypeId. */
export const ARCHETYPES = 7;
/** Companions a room may take along (CS19). */
export const MAX_BOTS = 2;
export const TICK_HZ = 30;
export const MAP_SIZE = 100.0;
export const GRID_RES = 65;
export const STAND_HEIGHT = 1.80;
export const CROUCH_HEIGHT = 1.15;
export const CAPSULE_RADIUS = 0.35;
export const WALK_SPEED = 2.5;
export const SPRINT_SPEED = 3.9;
export const CROUCH_SPEED = 1.45;
export const ADS_SPEED_MULT = 0.55;
export const ROLL_DURATION = 0.5;
export const ROLL_COOLDOWN = 1.6;
export const ROLL_SPEED = 4.6;
export const FRIENDLY_FIRE_SCALE = 0.4;
export const REVIVE_HOLD_SEC = 2.5;
export const REVIVE_RANGE = 2.5;
export const BLEEDOUT_SEC = 35.0;
export const REVIVE_HP = 40.0;
export const MAX_HP = 100.0;
export const GRAVITY = 18.0;
export const JUMP_SPEED = 5.4;
/** Upwards, while somebody walks into a watch platform. */
export const CLIMB_SPEED = 2.6;
export const GROUND_ACCEL = 42.0;
export const AIR_ACCEL = 14.0;
export const DOWNED_SPEED = 0.7;
export const KCC_OFFSET = 0.02;
export const STEP_HEIGHT = 0.35;
export const STEP_MIN_WIDTH = 0.2;
export const SNAP_DISTANCE = 0.35;
export const SNAG_RATIO = 0.85;
export const SNAG_LIFT = 0.04;
/** Water of the parish before and after the sluice, and what wading costs: from ankle to chest. */
export const WATER_HIGH = -0.55;
export const WATER_LOW = -3;
export const WADE_FROM = 0.2;
export const WADE_DEEP = 1.3;
export const WADE_SLOW = 0.6;
export const MAX_SLOPE_DEG = 50.0;
export const EYE_STAND = 1.62;
export const EYE_CROUCH = 1.02;
export const EYE_DOWNED = 0.45;
/** A jam is hammered free (CS15): share per press of R, what a pause costs a second, what counts as a pause, and the shortest gap between two presses. */
export const JAM_TAP = 0.075;
export const JAM_DECAY = 0.14;
export const JAM_IDLE_SEC = 0.22;
export const JAM_DEBOUNCE_SEC = 0.04;
export const RELOAD_SEC = 2.2;
/** Active reload (CS14): middle of the window as a share of the bar, its width when calm and when terrified. */
export const TAP_AT = 0.55;
export const TAP_CALM = 0.18;
export const TAP_FEAR = 0.08;
/** What fumbling it costs. */
export const TAP_JAM_SEC = 0.9;
export const VOICE_NOISE_MIN = 40;
export const CAMP_RADIUS = 14.0;
export const CLIFF_RADIUS = 46.0;
export const FIRE_RADIUS = 0.7;
export const PROP_COUNT = 10;
// ---------- bodycam / fear (CS02) ----------
export const LENS_CRACK_DMG = 14.0;
export const LENS_HEAL_PER_SEC = 0.02;
export const FEAR_RISE_PER_SEC = 0.9;
export const FEAR_FALL_PER_SEC = 0.12;
export const FEAR_CLIP_THRESHOLD = 0.85;
export const MAG_CHECK_SEC = 1.2;
// ---------- enemies (CS03) ----------
export const MAX_ENEMIES = 35;
export const MIMIC_VOICE_RANGE = 26.0;
export const EXTRA_DELAY_SEC = 60.0;
export const FEED_CUT_SEC = 2.0;
export const FEED_CUT_COOLDOWN = 180.0;
export const WIPE_SEC = 3.0;
export const MAX_LIVE_DOLLS = 6;
// ---------- storm (CS04) ----------
export const THUNDER_MASK_SEC = 3.5;
export const THUNDER_SPEED = 120.0;
// ---------- carry (CS05) ----------
export const CARRY_RANGE = 2.2;
export const CARRY_SPEED_MULT = 0.75;
export const CORE_SPEED_MULT = 0.75;
/** A full drum (CS14) goes by this id, and is heavier than a core. */
export const DRUM_ID = 90;
export const DRUM_SPEED_MULT = 0.72;
export const DRUM_SPEED_ALONE = 0.85;
/** The passenger's feet hang this high above the carrier's. */
export const CARRY_LIFT = 0.8;
export const INTERACT_RANGE = 2.6;
// ---------- building (CS06) ----------
export const BUILD_RANGE = 5.0;
export const BUILD_GRID = 0.5;
export const MAX_STRUCTURES = 80;
// ---------- vehicle (CS07) ----------
export const CART_SEATS = 6;
export const CART_MAX_SPEED = 11.0;
export const CART_EJECT_DV = 6.5;
export const HORN_NOISE = 60.0;
// ---------- voice (CS10) ----------
export const RADIO_NEAR = 18.0;
export const RADIO_FAR = 45.0;
// ---------- opening (CS13): the film, and the last seconds of it in which the squad arrives ----------
export const OPENING_SEC = 42.0;
export const ARRIVAL_SEC = 12.0;
// ---------- CS15 ----------
export const LAMP_PING_CD = 20.0;
export const LAMP_PING_SEC = 2.5;
export const FLOOD_SEC = 6.0;
export const FLOOD_CD = 20.0;
export const POLE_FIX_SEC = 3.0;
/** What a hunter needs for a shut door. */
export const BASH_SEC = 3.5;
export const TELL_RADIUS = 15.0;
// ---------- CS16 ----------
/** Breath for running (CS18): heavy, slow legs. A second costs 26, it waits 2.4 s and comes back slowly. Under PANT_BELOW everybody near hears it. */
export const STAMINA_MAX = 100.0;
export const STAMINA_DRAIN = 26.0;
export const STAMINA_DELAY = 2.4;
export const STAMINA_REGEN = 8.0;
/** Whoever has run out needs this much before the next step. */
export const STAMINA_START = 10.0;
export const PANT_BELOW = 32.0;
export const CHALK_RANGE = 3.0;
export const WIRE_SPAN = 3.2;
export const TAPE_MAX_SEC = 10.0;
export const TAPE_PLAY_SEC = 20.0;
/** Around the radio while it plays. */
export const SAFE_RADIUS = 8.0;
export const INJECT_SEC = 2.8;
