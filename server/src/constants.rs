//! Single source of truth for gameplay constants. `shared/constants.ts` mirrors every value;
//! `tests/constants_sync.rs` parses that file and fails when the two drift apart.

macro_rules! constants {
    ($($(#[$m:meta])* $name:ident : $ty:ty = $val:expr;)*) => {
        $($(#[$m])* pub const $name: $ty = $val;)*
        /// (name, value) of every shared constant, for the drift test.
        pub const ALL: &[(&str, f64)] = &[$((stringify!($name), $name as f64)),*];
    };
}

constants! {
    MAX_PLAYERS: usize = 6;
    /// Haunters there are: the length of every list in the order of ArchetypeId.
    ARCHETYPES: usize = 7;
    /// Companions a room may take along (CS19).
    MAX_BOTS: usize = 2;
    TICK_HZ: u32 = 30;
    MAP_SIZE: f32 = 100.0;
    GRID_RES: usize = 65;
    STAND_HEIGHT: f32 = 1.80;
    CROUCH_HEIGHT: f32 = 1.15;
    CAPSULE_RADIUS: f32 = 0.35;
    WALK_SPEED: f32 = 2.5;
    SPRINT_SPEED: f32 = 3.9;
    CROUCH_SPEED: f32 = 1.45;
    ADS_SPEED_MULT: f32 = 0.55;
    ROLL_DURATION: f32 = 0.5;
    ROLL_COOLDOWN: f32 = 1.6;
    ROLL_SPEED: f32 = 4.6;
    FRIENDLY_FIRE_SCALE: f32 = 0.4;
    REVIVE_HOLD_SEC: f32 = 2.5;
    REVIVE_RANGE: f32 = 2.5;
    BLEEDOUT_SEC: f32 = 35.0;
    REVIVE_HP: f32 = 40.0;
    MAX_HP: f32 = 100.0;
    GRAVITY: f32 = 18.0;
    JUMP_SPEED: f32 = 5.4;
    CLIMB_SPEED: f32 = 2.6;
    GROUND_ACCEL: f32 = 42.0;
    AIR_ACCEL: f32 = 14.0;
    DOWNED_SPEED: f32 = 0.7;
    KCC_OFFSET: f32 = 0.02;
    STEP_HEIGHT: f32 = 0.35;
    STEP_MIN_WIDTH: f32 = 0.2;
    SNAP_DISTANCE: f32 = 0.35;
    SNAG_RATIO: f32 = 0.85;
    SNAG_LIFT: f32 = 0.04;
    MAX_SLOPE_DEG: f32 = 50.0;
    WATER_HIGH: f32 = -0.55;
    WATER_LOW: f32 = -3.0;
    WADE_FROM: f32 = 0.2;
    WADE_DEEP: f32 = 1.3;
    WADE_SLOW: f32 = 0.6;
    EYE_STAND: f32 = 1.62;
    EYE_CROUCH: f32 = 1.02;
    EYE_DOWNED: f32 = 0.45;
    /// A jam is hammered free (CS15): share per press of R, what a pause costs a second, what counts as a pause, and the shortest gap between two presses.
    JAM_TAP: f32 = 0.075;
    JAM_DECAY: f32 = 0.14;
    JAM_IDLE_SEC: f32 = 0.22;
    JAM_DEBOUNCE_SEC: f32 = 0.04;
    RELOAD_SEC: f32 = 2.2;
    /// Active reload (CS14): middle of the window as a share of the bar, its width when calm and when terrified.
    TAP_AT: f32 = 0.55;
    TAP_CALM: f32 = 0.18;
    TAP_FEAR: f32 = 0.08;
    /// What fumbling it costs.
    TAP_JAM_SEC: f32 = 0.9;
    VOICE_NOISE_MIN: u8 = 40;
    CAMP_RADIUS: f32 = 14.0;
    CLIFF_RADIUS: f32 = 46.0;
    FIRE_RADIUS: f32 = 0.7;
    PROP_COUNT: usize = 10;
    // bodycam / fear (CS02)
    LENS_CRACK_DMG: f32 = 14.0;
    LENS_HEAL_PER_SEC: f32 = 0.02;
    FEAR_RISE_PER_SEC: f32 = 0.9;
    FEAR_FALL_PER_SEC: f32 = 0.12;
    FEAR_CLIP_THRESHOLD: f32 = 0.85;
    MAG_CHECK_SEC: f32 = 1.2;
    // enemies (CS03)
    MAX_ENEMIES: usize = 35;
    MIMIC_VOICE_RANGE: f32 = 26.0;
    /// The Extra replays its original's path this much later.
    EXTRA_DELAY_SEC: f32 = 60.0;
    FEED_CUT_SEC: f32 = 2.0;
    FEED_CUT_COOLDOWN: f32 = 180.0;
    /// How long a squad with nobody standing lies there before the stage restarts or the run ends.
    WIPE_SEC: f32 = 3.0;
    MAX_LIVE_DOLLS: usize = 6;
    // storm (CS04)
    THUNDER_MASK_SEC: f32 = 3.5;
    THUNDER_SPEED: f32 = 120.0;
    // carry (CS05)
    CARRY_RANGE: f32 = 2.2;
    CARRY_SPEED_MULT: f32 = 0.75;
    CORE_SPEED_MULT: f32 = 0.75;
    /// A full drum (CS14) goes by this id, and is heavier than a core.
    DRUM_ID: u32 = 90;
    DRUM_SPEED_MULT: f32 = 0.72;
    DRUM_SPEED_ALONE: f32 = 0.85;
    CARRY_LIFT: f32 = 0.8;
    INTERACT_RANGE: f32 = 2.6;
    // building (CS06)
    BUILD_RANGE: f32 = 5.0;
    BUILD_GRID: f32 = 0.5;
    MAX_STRUCTURES: usize = 80;
    // vehicle (CS07)
    CART_SEATS: usize = 6;
    CART_MAX_SPEED: f32 = 11.0;
    CART_EJECT_DV: f32 = 6.5;
    HORN_NOISE: f32 = 60.0;
    // voice (CS10)
    RADIO_NEAR: f32 = 18.0;
    RADIO_FAR: f32 = 45.0;
    OPENING_SEC: f32 = 42.0;
    ARRIVAL_SEC: f32 = 12.0;
    // CS15
    LAMP_PING_CD: f32 = 20.0;
    LAMP_PING_SEC: f32 = 2.5;
    FLOOD_SEC: f32 = 6.0;
    FLOOD_CD: f32 = 20.0;
    POLE_FIX_SEC: f32 = 3.0;
    BASH_SEC: f32 = 3.5;
    /// How far a haunter is heard by its own sound.
    TELL_RADIUS: f32 = 15.0;
    // CS16
    /// Breath for running (CS18): heavy, slow legs. A second costs 26, it waits 2.4 s and comes back slowly. Under PANT_BELOW everybody near hears it.
    STAMINA_MAX: f32 = 100.0;
    STAMINA_DRAIN: f32 = 26.0;
    STAMINA_DELAY: f32 = 2.4;
    STAMINA_REGEN: f32 = 8.0;
    /// Whoever has run out needs this much before the next step.
    STAMINA_START: f32 = 10.0;
    PANT_BELOW: f32 = 32.0;
    CHALK_RANGE: f32 = 3.0;
    WIRE_SPAN: f32 = 3.2;
    TAPE_MAX_SEC: f32 = 10.0;
    TAPE_PLAY_SEC: f32 = 20.0;
    /// Around the radio while it plays.
    SAFE_RADIUS: f32 = 8.0;
    INJECT_SEC: f32 = 2.8;
}

pub const DT: f32 = 1.0 / TICK_HZ as f32;

/// Bits of a match's modifiers, as in `game_design.json`.
pub const MOD_VOICES: u8 = 1;
pub const MOD_JAMS: u8 = 2;
pub const MOD_RUDE: u8 = 4;
pub const MOD_STORM: u8 = 8;
/// Hyper-Ragdoll.
pub const RUDE: f32 = 2.5;
