//! Typed JSON wire protocol. Mirrors `shared/protocol.ts`.
use serde::{Deserialize, Serialize};

use crate::characters::CharacterDef;
use crate::combat::WeaponDef;
use crate::constants::ARCHETYPES;

fn r3<S: serde::Serializer>(v: &f32, s: S) -> Result<S::Ok, S::Error> {
    // Through f64 so 0.1 prints as 0.1, and never emit NaN/inf (JSON null would crash clients).
    let v = if v.is_finite() { *v as f64 } else { 0.0 };
    s.serialize_f64((v * 1000.0).round() / 1000.0)
}
/// Two decimals, for what is only shown. Nothing a client predicts from goes through here.
fn r2<S: serde::Serializer>(v: &f32, s: S) -> Result<S::Ok, S::Error> {
    let v = if v.is_finite() { *v as f64 } else { 0.0 };
    s.serialize_f64((v * 100.0).round() / 100.0)
}
fn r2a<S: serde::Serializer, const N: usize>(v: &[f32; N], s: S) -> Result<S::Ok, S::Error> {
    s.collect_seq(v.map(|x| if x.is_finite() { (x as f64 * 100.0).round() / 100.0 } else { 0.0 }))
}
/// Left off the wire: the client fills it in again, see shared/whole.ts.
fn zero<T: Default + PartialEq>(v: &T) -> bool {
    *v == T::default()
}
fn r3a<S: serde::Serializer, const N: usize>(v: &[f32; N], s: S) -> Result<S::Ok, S::Error> {
    use serde::ser::SerializeSeq;
    let mut q = s.serialize_seq(Some(N))?;
    for x in v {
        let x = if x.is_finite() { *x as f64 } else { 0.0 };
        q.serialize_element(&((x * 1000.0).round() / 1000.0))?;
    }
    q.end()
}

#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(default)]
pub struct InputFrame {
    pub seq: u32,
    pub move_x: f32,
    pub move_z: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub jump: bool,
    pub sprint: bool,
    pub crouch: bool,
    pub ads: bool,
    pub fire: bool,
    pub reload: bool,
    /// Pulse: one hammered press of R on a jam. A held key is one press.
    pub clear_jam: bool,
    /// Hold F: revive, else interact, else board or leave the cart.
    pub revive: bool,
    pub flashlight: bool,
    pub mag_check: bool,
    /// Pulse.
    pub carry: bool,
    pub horn: bool,
    /// Hold T: crank the torch. A press on a failing one is a smack.
    pub crank: bool,
    /// Hold B: hold your breath.
    pub hold: bool,
    /// Pulse: the one try at a faster reload.
    pub tap: bool,
    /// Pulse: 1 flare, 2 frag.
    pub throw_kind: u8,
    /// -1 left, 0 none, 1 right.
    pub roll_dir: i8,
    /// 1 rifle, 2 pistol, 3 pipe, 4 shotgun, 5 slung: both hands free. Anything else keeps what is held.
    pub weapon_slot: u8,
}

impl InputFrame {
    /// Clamp hostile values so the simulation never sees NaN, huge moves or bad angles.
    pub fn sanitize(mut self) -> Self {
        let f = |v: f32| if v.is_finite() { v } else { 0.0 };
        self.move_x = f(self.move_x).clamp(-1.0, 1.0);
        self.move_z = f(self.move_z).clamp(-1.0, 1.0);
        self.yaw = f(self.yaw).rem_euclid(std::f32::consts::TAU);
        self.pitch = f(self.pitch).clamp(-1.5, 1.5);
        self.roll_dir = self.roll_dir.signum();
        self
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "type")]
pub enum ClientMsg {
    JoinRoom {
        #[serde(default)]
        room_code: Option<String>,
        auth_id: String,
        name: String,
    },
    LobbySelectChar { char_id: u8 },
    LobbyToggleReady,
    LobbyStartMatch,
    LobbySetMode { mode: Mode },
    LobbySetModifiers { mask: u8 },
    /// CS19. How many companions come along, 0 to 2. Anybody may say so.
    LobbyBots { n: u8 },
    /// CS19. Looking through the drone, or not any more.
    Drone { open: bool },
    InputFrame(InputFrame),
    VoiceLevel { level: u8 },
    MicState { on: bool },
    NoMic { on: bool },
    Radio { on: bool },
    /// Cameras on the two screens of the desk, 0 = walked away from it.
    Cctv { a: u8, b: u8 },
    /// The map was folded away: a moment nobody is ready in.
    MapClosed,
    /// The dead make a lamp near this living one flicker.
    LampPing { target: u32 },
    /// Light on the pole of this camera, from the desk on the hill.
    Floodlight { cam: u8 },
    /// Host only.
    HostMod { id: u32, block: bool },
    /// Host only, in the lobby: how fierce each of the six is on a custom night (0 = stays away, 20), and a shift of ten minutes instead of twenty.
    NightSetup { custom: bool, levels: [u8; ARCHETYPES], quick: bool },
    /// Which of the three excuses offered.
    Excuse { pick: u8 },
    /// At six in the morning: stay for three more minutes, or leave.
    Overtime { stay: bool },
    /// The hand over the glass (V).
    LensWipe,
    /// A mark on the wall in reach, `p` on its surface.
    Chalk { p: [f32; 3], n: [f32; 3], glyph: ChalkGlyph },
    /// Cans on a string across this doorway.
    Tripwire { a: [f32; 3], b: [f32; 3] },
    /// The tape recorder in the hand: it is recording. The sound itself goes from player to player.
    TapeRecord { on: bool },
    /// Away with it, with this much on the tape.
    TapeThrow { ms: u16 },
    /// Sector-9 (CS17): bursts of three instead of full automatic (B), and the own laser (L).
    RedlineRifle { burst: bool, laser: bool },
    Build { kind: BuildKind, p: [f32; 3], yaw: f32 },
    Demolish { id: u32 },
    ClipCaptured { reason: ClipReason },
    RtcSignal { to_id: u32, kind: String, payload: serde_json::Value },
    DevAction { kind: String },
}

/// Unit enums that travel as snake_case strings.
macro_rules! wire_enum {
    ($($(#[$m:meta])* $name:ident { $($v:ident),* $(,)? })*) => {$(
        $(#[$m])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        #[serde(rename_all = "snake_case")]
        pub enum $name { $($v),* }
        impl $name {
            /// In order: `as` of a variant is its place here.
            pub const ALL: &'static [$name] = &[$($name::$v),*];
        }
    )*};
}
wire_enum! {
    Phase { Lobby, Playing }
    Mode { Story1, Story2, Survival, Watch, Lockdown, ZombiesRedline }
    /// What has been broken this time (CS14).
    TaskKind { Keys, Fuse, Drum, Code }
    MapId { Camp, Pinefall, Site09, Endless, Flat, StJude, RedlineSector9 }
    /// CS17.
    ZombieVariant { TrenchCorpse, CaveSpelunker, BarbedStrangler, GasMaskSoldier, TurnedTeammate }
    ZombieState { Prowling, SoundConverging, EnragedSprint, LungeBite, LeglessCrawl, RagdollDead }
    HitZone { Head, Torso, Leg }
    EnemyKind { Shrieker, Lurker, Mimic, Crawler, Brute, Matriarch, Abomination, Confessor, Spindle, Seamstress, FrameSkip, Hollow, Warden, Widowmaker }
    /// The six haunters of CS15.
    ArchetypeId { Confessor, Spindle, Seamstress, FrameSkip, Hollow, Warden, Widowmaker }
    /// CS19. What the forest has kept on its tape.
    TakeKind { Shot, Scream, Voice }
    ScareWindow { QuietDrift, CctvExit, MapClose, QuietDoorOpen, MidReloadOrJam, CabinetPeek, DarkTurnaround, ColdOpenSting }
    EnemyState { Idle, Stalk, Chase, Windup, Attack, Stagger, Flee, Smash, Grab, Recoil, Dead }
    BuildKind { Barricade, Spikes, Platform, Floodlight, Bench, Boards }
    BreakableKind { Door, Floodlight, Fusebox, Window, Support, Rockfall, Shutter, Drum }
    ThrowKind { Flare, Frag }
    NpcState { Wait, Follow, Odd, Flee, Held, Dead, Cower, Stay }
    InteractKind { Note, Fuse, FuseSlot, Switch, Gate, Radio, FlareBox, Keycard, Terminal, Campfire, Pa, Locker, Door, Seat, Crank, Console, Pole, Duck, Cushion, Fish, RedButton, Bed, LiftButton, Mg, Med, AmmoCrate, FloodSwitch, ClaymoreSwitch }
    ZoneKind { Forest, Village, Chapel, Crypt, Trench, Cave, Waterfall, Dam, Turbine, Mine }
    TorchFault { None, Dim, Flicker, Dead }
    PickupKind { Ammo, Mag, Core, Torch, Medkit, Scrap, Shotgun, Flare, Frag, AttSuppressor, AttExtmag, AttReddot, AttTorch, Fuse, Keycard, Recorder }
    ClipReason { Fear, Limb, Crash, Death }
    /// CS16. The last three are only ever written by something else.
    ChalkGlyph { Arrow, Cross, Safe, Behind, Empty, Back }
    ComicKind { Duck, Cushion, Fish }
    VoiceBadge { None, Helium, TapeSlow }
    LiftLoad { Empty, Crate, Bag, Guest }
}

impl Default for VoiceBadge {
    fn default() -> Self {
        VoiceBadge::None
    }
}
impl Default for LiftLoad {
    fn default() -> Self {
        LiftLoad::Empty
    }
}
impl Default for TorchFault {
    fn default() -> Self {
        TorchFault::None
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct TreeInit {
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    /// Trunk collider radius and total height.
    #[serde(serialize_with = "r3")]
    pub r: f32,
    #[serde(serialize_with = "r3")]
    pub h: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct RockInit {
    /// "ball" (half[0] = radius), "box" or "log" (both cuboids), or "tent" (solid prism: p is the
    /// ground centre, half = [half width, full height, half length]).
    pub kind: &'static str,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub half: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
}

/// Authoritative solid with no look of its own.
#[derive(Debug, Clone, Serialize)]
pub struct SolidInit {
    /// "box" or "cylinder" (half[0] = radius, half[1] = half height). p is the centre.
    pub shape: &'static str,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub half: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub q: [f32; 4],
}

/// Visual only: `/assets/world/{key}.glb`.
#[derive(Debug, Clone, Serialize)]
pub struct LandmarkInit {
    pub key: String,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct BreakableInit {
    pub id: u32,
    pub kind: BreakableKind,
    /// Bottom centre.
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub half: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct InteractInit {
    pub id: u32,
    pub kind: InteractKind,
    pub key: String,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct IndoorInit {
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub half: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct ZoneInit {
    pub key: String,
    pub kind: ZoneKind,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub half: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    /// Share of a noise's radius that never leaves, 0..1.
    #[serde(serialize_with = "r3")]
    pub mask: f32,
}

/// A camera on a pole of Gallows Hill, numbered from 1.
#[derive(Debug, Clone, Serialize)]
pub struct CameraInit {
    pub id: u8,
    pub label: &'static str,
    /// The lens.
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    #[serde(serialize_with = "r3")]
    pub pitch: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorldInit<'a> {
    pub room_code: &'a str,
    pub auth_id: &'a str,
    /// This client's public id, as used in snapshots, events and RTC signalling.
    pub player_id: u32,
    pub seed: u32,
    pub map_id: MapId,
    pub mode: Mode,
    /// Row-major: heights[iz * grid_res + ix], x and z spanning -map_size/2..map_size/2.
    pub heights: &'a [f32],
    pub grid_res: usize,
    pub map_size: f32,
    pub trees: &'a [TreeInit],
    pub rocks: &'a [RockInit],
    pub solids: &'a [SolidInit],
    pub landmarks: &'a [LandmarkInit],
    pub breakables: &'a [BreakableInit],
    pub interacts: &'a [InteractInit],
    pub indoors: &'a [IndoorInit],
    pub perches: &'a [[f32; 3]],
    pub zones: &'a [ZoneInit],
    /// Circles [x, z, radius] with water in them, all at the height `EnvSnap.water`.
    pub pools: &'a [[f32; 3]],
    /// Lines the mine trolleys run on.
    pub rails: &'a [Vec<[f32; 3]>],
    pub cameras: &'a [CameraInit],
    pub weapons: &'a [WeaponDef],
    pub characters: &'a [CharacterDef],
    pub dev_actions: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlayerSnap {
    pub id: u32,
    pub name: String,
    #[serde(skip_serializing_if = "zero")]
    pub char_id: u8,
    #[serde(skip_serializing_if = "zero")]
    pub slot: u8,
    #[serde(skip_serializing_if = "zero")]
    pub ready: bool,
    #[serde(skip_serializing_if = "zero")]
    pub connected: bool,
    /// CS19. A companion: a body like any other, and nobody behind it.
    #[serde(skip_serializing_if = "zero")]
    pub bot: bool,
    /// CS19. The gun hangs on its sling, both hands are free.
    #[serde(skip_serializing_if = "zero")]
    pub slung: bool,
    /// Last InputFrame.seq applied; the client replays everything newer.
    #[serde(skip_serializing_if = "zero")]
    pub ack: u32,
    /// Feet position.
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a", skip_serializing_if = "zero")]
    pub v: [f32; 3],
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub yaw: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub pitch: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub height: f32,
    #[serde(skip_serializing_if = "zero")]
    pub grounded: bool,
    #[serde(skip_serializing_if = "zero")]
    pub crouch: bool,
    #[serde(skip_serializing_if = "zero")]
    pub sprint: bool,
    #[serde(skip_serializing_if = "zero")]
    pub aiming: bool,
    #[serde(skip_serializing_if = "zero")]
    pub roll_dir: i8,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub roll_t: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub roll_cd: f32,
    #[serde(serialize_with = "r3a", skip_serializing_if = "zero")]
    pub roll_v: [f32; 2],
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub stagger: f32,
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub hp: f32,
    #[serde(skip_serializing_if = "zero")]
    pub downed: bool,
    #[serde(skip_serializing_if = "zero")]
    pub dead: bool,
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub bleedout: f32,
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub revive: f32,
    #[serde(skip_serializing_if = "zero")]
    pub reviving: bool,
    #[serde(skip_serializing_if = "zero")]
    pub weapon: u8,
    /// [mag, reserve] of the held weapon.
    #[serde(skip_serializing_if = "zero")]
    pub ammo: [u16; 2],
    #[serde(skip_serializing_if = "zero")]
    pub jammed: bool,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub reload_t: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub clear_t: f32,
    #[serde(skip_serializing_if = "zero")]
    pub light: bool,
    /// Light that really comes out of the torch, 0..1, its charge, and what is wrong with it.
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub beam: f32,
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub charge: f32,
    #[serde(skip_serializing_if = "zero")]
    pub fault: TorchFault,
    #[serde(skip_serializing_if = "zero")]
    pub cranking: bool,
    #[serde(skip_serializing_if = "zero")]
    pub voice: u8,
    #[serde(skip_serializing_if = "zero")]
    pub mic: bool,
    #[serde(skip_serializing_if = "zero")]
    pub limbs: u16,
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub fear: f32,
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub lens: f32,
    #[serde(skip_serializing_if = "zero")]
    pub mag_check: bool,
    /// Dead Air: the monster a dead player speaks through, 0 = none.
    #[serde(skip_serializing_if = "zero")]
    pub haunts: u32,
    #[serde(skip_serializing_if = "zero")]
    pub carried_by: u32,
    #[serde(skip_serializing_if = "zero")]
    pub grabbed_by: u32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub trip_t: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub snare_t: f32,
    #[serde(skip_serializing_if = "zero")]
    pub traps: u8,
    #[serde(skip_serializing_if = "zero")]
    pub on_air: bool,
    /// Pickup id of the fuse core in both hands, 0 = none.
    #[serde(skip_serializing_if = "zero")]
    pub core: u32,
    /// Interact id of the locker somebody hides in, 0 = none.
    #[serde(skip_serializing_if = "zero")]
    pub locker: u32,
    /// Where something has put this body: 0 = where it fell, 1 = sat against a wall, 2 = stood up.
    #[serde(skip_serializing_if = "zero")]
    pub propped: u8,
    #[serde(skip_serializing_if = "zero")]
    pub carrying: u32,
    #[serde(skip_serializing_if = "zero")]
    pub vehicle: u32,
    #[serde(skip_serializing_if = "zero")]
    pub seat: u8,
    #[serde(skip_serializing_if = "zero")]
    pub scrap: u16,
    /// [flares, frags]
    #[serde(skip_serializing_if = "zero")]
    pub nades: [u8; 2],
    #[serde(skip_serializing_if = "zero")]
    pub atts: u8,
    #[serde(skip_serializing_if = "zero")]
    pub has_shotgun: bool,
    /// Has said that they have no microphone.
    #[serde(skip_serializing_if = "zero")]
    pub no_mic: bool,
    #[serde(skip_serializing_if = "zero")]
    pub radio_off: bool,
    /// 0 fresh .. 1 out of air.
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub breath: f32,
    #[serde(skip_serializing_if = "zero")]
    pub holding: bool,
    /// Seconds until a dead player can make a lamp flicker again.
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub ping_cd: f32,
    /// How much of the breath for running is gone, 0..100, and seconds until it comes back. Prediction needs both.
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub tired: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub rest_t: f32,
    /// Injectors that work without a friend. Alone only; `revive` is how far the needle is.
    #[serde(skip_serializing_if = "zero")]
    pub injector: u8,
    #[serde(skip_serializing_if = "zero")]
    pub chalk: u8,
    #[serde(skip_serializing_if = "zero")]
    pub wires: u8,
    /// 0 none, 1 has the recorder, 2 is recording.
    #[serde(skip_serializing_if = "zero")]
    pub tape: u8,
    #[serde(skip_serializing_if = "zero")]
    pub badge: VoiceBadge,
    /// Frost on the glass, 0..1, until it is wiped.
    #[serde(serialize_with = "r2", skip_serializing_if = "zero")]
    pub frost: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectileSnap {
    pub id: u32,
    pub owner: u32,
    pub weapon: u8,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub v: [f32; 3],
}

#[derive(Debug, Clone, Serialize)]
pub struct PropSnap {
    pub id: u8,
    /// "crate" or "barrel".
    pub kind: &'static str,
    #[serde(serialize_with = "r3a")]
    pub half: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub q: [f32; 4],
}

#[derive(Debug, Clone, Serialize)]
pub struct EnemySnap {
    pub id: u32,
    pub kind: EnemyKind,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    pub state: EnemyState,
    #[serde(serialize_with = "r3")]
    pub state_t: f32,
    /// 0..1
    #[serde(serialize_with = "r3")]
    pub hp: f32,
    pub limbs: u8,
    pub target: u32,
    /// On a boss: 16 + 16 per phase + its move (1 slam, 2 throw, 3 call, 4 ring, 5 charge, 6 vent, 7 rise), and `state_t` runs
    /// with the move. 1 on a mimic: The Extra, disguised as `target`.
    pub phase: u8,
}

#[derive(Debug, Clone, Serialize)]
pub struct StructureSnap {
    pub id: u32,
    pub kind: BuildKind,
    pub owner: u32,
    /// Bottom centre.
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    #[serde(serialize_with = "r3")]
    pub hp: f32,
    pub tier: u8,
}

#[derive(Debug, Clone, Serialize)]
pub struct BreakableSnap {
    pub id: u32,
    #[serde(serialize_with = "r3")]
    pub hp: f32,
    pub on: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PickupSnap {
    pub id: u32,
    pub kind: PickupKind,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
}

#[derive(Debug, Clone, Serialize)]
pub struct VehicleSnap {
    pub id: u32,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub q: [f32; 4],
    #[serde(serialize_with = "r3a")]
    pub v: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub steer: f32,
    #[serde(serialize_with = "r3")]
    pub speed: f32,
    pub seats: [u32; 6],
    #[serde(serialize_with = "r3")]
    pub hp: f32,
    pub light: bool,
    pub horn: bool,
}

/// See `shared/protocol.ts` for units.
#[derive(Debug, Clone, Default, Serialize)]
pub struct EnvSnap {
    #[serde(serialize_with = "r2")]
    pub storm: f32,
    #[serde(serialize_with = "r2")]
    pub rain: f32,
    #[serde(serialize_with = "r2a")]
    pub wind: [f32; 2],
    #[serde(serialize_with = "r2")]
    pub daylight: f32,
    pub blackout: bool,
    #[serde(serialize_with = "r2")]
    pub tension: f32,
    pub masked: bool,
    /// Height of the water in every pool of the map.
    #[serde(serialize_with = "r3")]
    pub water: f32,
    /// Turbines running: nobody hears a step near them.
    pub turbines: bool,
    /// Seconds until the lift arrives, -1 = it stands.
    #[serde(serialize_with = "r3")]
    pub lift: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct MatchSnap {
    pub stage: String,
    pub objective: String,
    pub progress: u32,
    pub goal: u32,
    /// Seconds left, -1 = untimed.
    #[serde(serialize_with = "r3")]
    pub timer: f32,
    #[serde(serialize_with = "r3")]
    pub elapsed: f32,
    pub night: u32,
    pub campfire: u8,
    pub enemies_left: u32,
    /// 0..1, -1 = no boss.
    #[serde(serialize_with = "r3")]
    pub boss_hp: f32,
    /// Seconds until the match belongs to the players, 0 = it does. Until then: a film, then the squad arrives and talks.
    #[serde(serialize_with = "r3")]
    pub opening: f32,
    /// Which film.
    pub film: u8,
    /// The night shift, ten times a second; left out in between and in every other mode.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub watch: Option<WatchSnap>,
    /// Where to go now. Left out while nothing has changed since the last second.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub beacons: Option<Vec<BeaconSnap>>,
    /// The six poles, three times a second, on Gallows Hill only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poles: Option<Vec<PoleSnap>>,
    /// What this many players are measured by. In the first snapshot of a match, then every second.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scaling: Option<ScalingProfile>,
    /// What the host has set up in the lobby. Same rhythm.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub setup: Option<NightSetup>,
    /// What St. Jude has in store tonight, with `watch`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shift: Option<ShiftSnap>,
    /// CS19. The drone over the squad, five times a second. Left out in between, indoors and in St. Jude.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drone: Option<DroneSnap>,
    /// Sector-9, in every snapshot there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub redline: Option<RedlineSnap>,
}

/// CS19. Where the drone hangs, how badly the picture tears (0..1), seconds until it flies again (0 = it does), and its battery 0..1.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct DroneSnap {
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r2")]
    pub jam: f32,
    #[serde(serialize_with = "r2")]
    pub down: f32,
    #[serde(serialize_with = "r2")]
    pub battery: f32,
}

/// CS16. `server/src/pacing.rs` and `shared/pacing.ts` hold the same three.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct ScalingProfile {
    pub players: u8,
    pub stagger_mult: f32,
    pub power_drain_mult: f32,
    pub dual_key_window: f32,
    /// How long the lever of a wing keeps its door open by itself, 0 = somebody has to hold it.
    pub bulkhead_latch: f32,
    /// 0 = nobody is there to do it: the injector.
    pub revive_time: f32,
    /// How far the thing over a body goes, near and far.
    pub linger: [f32; 2],
    /// 0 = nobody has to be relieved.
    pub handover_every: f32,
    pub isolation_dist: f32,
    pub crank_time: f32,
}
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize)]
pub struct NightSetup {
    pub custom: bool,
    /// In the order of ArchetypeId.
    pub levels: [u8; ARCHETYPES],
    pub quick: bool,
}
/// Times are seconds left; -1 = not now.
#[derive(Debug, Clone, Serialize)]
pub struct ShiftSnap {
    /// Length of the whole shift, so that a client can tell the hour.
    pub length: f32,
    /// Until whoever sits at the desk has to be relieved, and until the desk opens again.
    #[serde(serialize_with = "r3")]
    pub handover: f32,
    #[serde(serialize_with = "r3")]
    pub locked: f32,
    /// The night guard: the camera he stands before (0 = none), whether he looks into it, whether he is on his way to the booth.
    pub guard_cam: u8,
    pub guard_looks: bool,
    pub guard_comes: bool,
    #[serde(serialize_with = "r3a")]
    pub guard_p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub guard_yaw: f32,
    /// The bed that calls, 0 = none.
    pub bed: u8,
    #[serde(serialize_with = "r3")]
    pub bed_t: f32,
    /// Two cameras whose labels have changed places, 0 0 = none.
    pub swapped: [u8; 2],
    /// Which arrival of the lift (1 to 3, 0 = it is elsewhere), how far it has come up, how far its doors are open, and what is in it.
    pub lift: u8,
    #[serde(serialize_with = "r3")]
    pub lift_way: f32,
    #[serde(serialize_with = "r3")]
    pub lift_door: f32,
    pub lift_load: LiftLoad,
    /// Whose face knocks at the gate, 0 = nobody.
    pub visitor: u32,
    /// Fire drill: until it begins, and until the doors may shut again.
    #[serde(serialize_with = "r3")]
    pub drill: f32,
    #[serde(serialize_with = "r3")]
    pub drill_open: f32,
    /// The vote at six: time left, who stays, who leaves.
    #[serde(serialize_with = "r3")]
    pub vote: f32,
    pub stay: Vec<u32>,
    pub leave: Vec<u32>,
    pub overtime: bool,
    /// Alone: the order of the switches on your pager, for ten seconds.
    pub pager: Option<[u8; 3]>,
}
impl Default for ShiftSnap {
    fn default() -> Self {
        ShiftSnap { length: 0.0, handover: -1.0, locked: -1.0, guard_cam: 0, guard_looks: false, guard_comes: false, guard_p: [0.0; 3], guard_yaw: 0.0, bed: 0, bed_t: -1.0, swapped: [0; 2], lift: 0, lift_way: 0.0, lift_door: 0.0, lift_load: LiftLoad::Empty, visitor: 0, drill: -1.0, drill_open: -1.0, vote: -1.0, stay: vec![], leave: vec![], overtime: false, pager: None }
    }
}
/// Chalk on a wall. `by` 0 = none of you wrote this.
#[derive(Debug, Clone, Serialize)]
pub struct MarkSnap {
    pub id: u32,
    pub by: u32,
    pub glyph: ChalkGlyph,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub n: [f32; 3],
}
#[derive(Debug, Clone, Serialize)]
pub struct WireSnap {
    pub id: u32,
    #[serde(serialize_with = "r3a")]
    pub a: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub b: [f32; 3],
}
/// The recorder where somebody threw it. `left` = seconds it still talks.
#[derive(Debug, Clone, Serialize)]
pub struct TapeSnap {
    pub id: u32,
    pub owner: u32,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub left: f32,
}
/// The one safe place, while it plays. `pitch` runs from 1 down to 0.45.
#[derive(Debug, Clone, Serialize)]
pub struct RadioSnap {
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    pub on: bool,
    #[serde(serialize_with = "r3")]
    pub pitch: f32,
}
/// One line of the bill, in whole dollars.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BillItem {
    pub key: &'static str,
    pub count: u32,
    pub each: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BeaconSnap {
    pub id: u32,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    /// Two to four words.
    pub label: String,
}
/// CS17. One of the horde. Dead ones are not in the list any more: `Gore` with `dead` was the last anybody heard of them.
#[derive(Debug, Clone, Serialize)]
pub struct ZombieSnap {
    pub id: u32,
    pub variant: ZombieVariant,
    pub state: ZombieState,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    /// Has both legs.
    pub legs: bool,
    /// Whose body this was, 0 = nobody's you knew.
    pub of: u32,
}
/// All of Sector-9. Times are seconds left, `zones` and `gear` go by zone: 0 bunker, 1 north, 2 east, 3 south, 4 west.
#[derive(Debug, Clone, Default, Serialize)]
pub struct RedlineSnap {
    /// 0..100, and where it is loudest.
    #[serde(serialize_with = "r3")]
    pub heat: f32,
    #[serde(serialize_with = "r3a")]
    pub hottest: [f32; 3],
    pub enraged: bool,
    pub zones: Vec<PressureSnap>,
    pub mgs: Vec<MgSnap>,
    pub gear: Vec<OutpostSnap>,
    pub squad: Vec<SoldierSnap>,
    pub kills: u32,
    pub rotated: u16,
    pub cured: u16,
    pub turned: u8,
}
/// How long they have sat in one place, 0..100. Tremor from 65, overrun from 95 until it is down to 35.
#[derive(Debug, Clone, Default, Serialize)]
pub struct PressureSnap {
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub pressure: f32,
    #[serde(skip_serializing_if = "zero")]
    pub tremor: bool,
    #[serde(skip_serializing_if = "zero")]
    pub overrun: bool,
}
/// The gun of an outpost. It stands at the interact `mg_<zone>`.
#[derive(Debug, Clone, Default, Serialize)]
pub struct MgSnap {
    #[serde(skip_serializing_if = "zero")]
    pub zone: u8,
    /// Player at the grips, 0 = nobody.
    #[serde(skip_serializing_if = "zero")]
    pub operator: u32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub yaw: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub pitch: f32,
    /// 0..100, and seconds of steam once it has been there.
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub heat: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub steam: f32,
    #[serde(skip_serializing_if = "zero")]
    pub firing: bool,
}
#[derive(Debug, Clone, Default, Serialize)]
pub struct OutpostSnap {
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub flood: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub flood_cd: f32,
    #[serde(skip_serializing_if = "zero")]
    pub armed: bool,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub clay_cd: f32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub med_cd: f32,
}
/// What only this mode knows of a player.
#[derive(Debug, Clone, Default, Serialize)]
pub struct SoldierSnap {
    #[serde(skip_serializing_if = "zero")]
    pub id: u32,
    /// Seconds until they turn, 0 = clean.
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub infected: f32,
    /// Zombie that has its teeth in them, 0 = none, and how far they have pushed it off, 0..1.
    #[serde(skip_serializing_if = "zero")]
    pub biter: u32,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub shove: f32,
    #[serde(skip_serializing_if = "zero")]
    pub syringe: bool,
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub ammo_cd: f32,
    /// 0..1 of whatever they hold F for: med station, ammo crate, a friend's cure.
    #[serde(serialize_with = "r3", skip_serializing_if = "zero")]
    pub hold: f32,
    #[serde(skip_serializing_if = "zero")]
    pub burst: bool,
    #[serde(skip_serializing_if = "zero")]
    pub laser: bool,
}
/// The debrief of Sector-9.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct RedlineEnd {
    #[serde(serialize_with = "r3")]
    pub survived: f32,
    pub kills: u32,
    pub rotated: u16,
    pub cured: u16,
    pub turned: u8,
}

/// Times are seconds left.
#[derive(Debug, Clone, Serialize)]
pub struct PoleSnap {
    pub id: u8,
    pub sabotaged: bool,
    #[serde(serialize_with = "r3")]
    pub flood: f32,
    #[serde(serialize_with = "r3")]
    pub flood_cd: f32,
    #[serde(serialize_with = "r3")]
    pub alert: f32,
    /// 0..1 of a repair.
    #[serde(serialize_with = "r3")]
    pub fix: f32,
}
/// A cabinet: 0 shut, 0.15 a crack to look through, 1 open.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HideSnap {
    pub id: u32,
    #[serde(serialize_with = "r3")]
    pub open: f32,
    pub occupant: u32,
    pub forced: bool,
}
/// A door somebody shut that something wants open.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DoorSnap {
    pub id: u32,
    #[serde(serialize_with = "r3")]
    pub bash: f32,
}

/// What the desk in St. Jude knows (CS14).
#[derive(Debug, Clone, Default, Serialize)]
pub struct WatchSnap {
    #[serde(serialize_with = "r3")]
    pub power: f32,
    /// Bits: 0 blackout, 1 steam in wing D, 2 the gate is open, 3 one may do the work of two, 4 lockdown.
    pub flags: u8,
    /// Floodlights, by wing.
    pub lights: u8,
    /// Cameras that show nothing, bit 0 = camera 1.
    pub cams: u16,
    /// Bodies that are not on their table any more, bit 0 = table 1.
    pub gone: u32,
    /// Seconds until the generator can be cranked again.
    pub cool: u8,
    pub valves: u8,
    /// Something climbs: 1 in the dumbwaiter, 2 in the vent.
    pub breach: u8,
    /// Tables without a name in the register, bit 0 = table 1.
    pub tags: u32,
    /// The telephone on the desk.
    pub ring: bool,
    /// Dead player, and what stands over them.
    pub guards: Vec<[u32; 2]>,
    pub holds: Vec<HoldSnap>,
    pub task: Option<TaskSnap>,
}
/// How far somebody is with the thing they hold.
#[derive(Debug, Clone, Serialize)]
pub struct HoldSnap {
    pub id: u32,
    #[serde(serialize_with = "r3")]
    pub k: f32,
}
#[derive(Debug, Clone, Serialize)]
pub struct TaskSnap {
    pub kind: TaskKind,
    /// Which pair of switches.
    pub pair: u8,
    /// Seconds until it costs power.
    #[serde(serialize_with = "r3")]
    pub due: f32,
    pub keys: [bool; 2],
    /// The order of the three switches. Shown on screen B, and nowhere else.
    pub code: [u8; 3],
    pub step: u8,
}

impl Default for MatchSnap {
    fn default() -> Self {
        MatchSnap { stage: String::new(), objective: String::new(), progress: 0, goal: 0, timer: -1.0, elapsed: 0.0, night: 0, campfire: 0, enemies_left: 0, boss_hp: -1.0, opening: 0.0, film: 0, watch: None, beacons: None, poles: None, scaling: None, setup: None, shift: None, drone: None, redline: None }
    }
}

/// A survivor who left with the squad, or something that did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Aboard {
    pub char_id: u8,
    pub name: &'static str,
    pub real: bool,
}

/// Somebody who was here before you. What they are is not on the wire.
#[derive(Debug, Clone, Serialize)]
pub struct NpcSnap {
    pub id: u32,
    pub char_id: u8,
    pub name: &'static str,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    pub state: NpcState,
    #[serde(serialize_with = "r3")]
    pub speed: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct ThrownSnap {
    pub id: u32,
    pub kind: ThrowKind,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub fuse: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct TrolleySnap {
    pub id: u32,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    #[serde(serialize_with = "r3")]
    pub pitch: f32,
    #[serde(serialize_with = "r3")]
    pub v: f32,
    /// A fuse core lies in it.
    pub core: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TrapSnap {
    pub id: u32,
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    /// Jaws open.
    pub set: bool,
}

// ---------- the packed horde: most of what a snapshot weighs ----------
// shared/whole.ts undoes it; the order of the tuples and of the enum names is its contract.

/// Hundredths as a whole number: cm for places.
fn whole(v: f32, per: f32) -> i32 {
    if v.is_finite() { (v * per).round() as i32 } else { 0 }
}
/// 256ths of a turn from -PI.
fn turn(yaw: f32) -> u8 {
    use std::f32::consts::{PI, TAU};
    if yaw.is_finite() { (((yaw + PI).rem_euclid(TAU) / TAU * 256.0).round() as u32 & 255) as u8 } else { 128 }
}
fn pack_enemies<S: serde::Serializer>(v: &Option<Vec<EnemySnap>>, s: S) -> Result<S::Ok, S::Error> {
    s.collect_seq(v.iter().flatten().map(|e| {
        let [x, y, z] = e.p.map(|v| whole(v, 100.0));
        (e.id, e.kind as u8, x, y, z, turn(e.yaw), e.state as u8, whole(e.state_t, 100.0), whole(e.hp, 1000.0), e.limbs, e.target, e.phase)
    }))
}
struct Packed<'a>(&'a ZombieSnap);
impl Serialize for Packed<'_> {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeSeq;
        let z = self.0;
        let [x, y, z_] = z.p.map(|v| whole(v, 100.0));
        let mut q = s.serialize_seq(None)?;
        for n in [z.id as i64, z.variant as i64, z.state as i64, x as i64, y as i64, z_ as i64, turn(z.yaw) as i64, z.legs as i64] {
            q.serialize_element(&n)?;
        }
        if z.of != 0 {
            q.serialize_element(&z.of)?;
        }
        q.end()
    }
}
fn pack_zombies<S: serde::Serializer>(v: &Option<Vec<ZombieSnap>>, s: S) -> Result<S::Ok, S::Error> {
    s.collect_seq(v.iter().flatten().map(Packed))
}

#[derive(Debug, Clone, Serialize)]
pub struct Snapshot {
    pub tick: u64,
    pub phase: Phase,
    pub host_id: u32,
    pub mode: Mode,
    pub modifiers: u8,
    /// To everybody only what is new of each, see told.rs.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub players: Vec<PlayerSnap>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub projectiles: Vec<ProjectileSnap>,
    /// Only props that are awake, or just fell asleep; the full set on joining and with every new world.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub props: Vec<PropSnap>,
    /// 15 Hz. None on odd ticks. Packed, see `EnemyTuple` in shared/whole.ts.
    #[serde(rename = "en", serialize_with = "pack_enemies", skip_serializing_if = "Option::is_none")]
    pub enemies: Option<Vec<EnemySnap>>,
    /// CS17, 15 Hz like the monsters. None on odd ticks and everywhere but in Sector-9.
    #[serde(rename = "zb", serialize_with = "pack_zombies", skip_serializing_if = "Option::is_none")]
    pub zombies: Option<Vec<ZombieSnap>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub vehicles: Vec<VehicleSnap>,
    pub env: EnvSnap,
    #[serde(rename = "match")]
    pub match_: MatchSnap,
    /// None (left out) = unchanged since the last list; the full list only on joining and with every new world.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub structures: Option<Vec<StructureSnap>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub breakables: Option<Vec<BreakableSnap>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pickups: Option<Vec<PickupSnap>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub used: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub traps: Option<Vec<TrapSnap>>,
    /// Only cabinets that are not shut and empty, and only doors under attack.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hides: Option<Vec<HideSnap>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bashed: Option<Vec<DoorSnap>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub thrown: Vec<ThrownSnap>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub npcs: Vec<NpcSnap>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub trolleys: Vec<TrolleySnap>,
    /// None = unchanged since the last list.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marks: Option<Vec<MarkSnap>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wires: Option<Vec<WireSnap>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tapes: Vec<TapeSnap>,
    /// None = this map has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub radio: Option<RadioSnap>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GameEvent {
    HitImpulse {
        target: u32,
        by: u32,
        weapon: u8,
        #[serde(serialize_with = "r3")]
        dmg: f32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
        /// Dev-forced ragdoll, no damage dealt.
        ragdoll: bool,
    },
    ShotFx {
        by: u32,
        weapon: u8,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        dir: [f32; 3],
    },
    Impact {
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        n: [f32; 3],
        /// "world", "prop", "player", "enemy", "wood" or "metal".
        surface: &'static str,
    },
    JamClick { by: u32 },
    LimbSever {
        target: u32,
        limb: &'static str,
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
    },
    PlayerDowned {
        target: u32,
        by: u32,
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
    },
    PlayerRevived { target: u32, by: u32 },
    PlayerDied { target: u32 },
    PlayerRespawned { target: u32 },
    /// "clear", "restart" or "dawn".
    Stage { what: &'static str },
    FeedCut {
        target: u32,
        source: u32,
        #[serde(serialize_with = "r3")]
        seconds: f32,
    },
    /// One small scare. `what`: "twig", "breath", "knock", "whisper" or "steps"; `side`: -1 left, 1 right.
    Scare { target: u32, what: &'static str, side: i8 },
    /// One of them, in the face of this player, with every key still alive.
    ScareCue { target: u32, archetype: ArchetypeId, non_lethal: bool, window: ScareWindow, seed: u32 },
    /// What: stagger (it screams, everywhere), vanish (black smoke), back.
    Haunt {
        id: u32,
        archetype: ArchetypeId,
        what: &'static str,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// Somebody dead has touched the lamp nearest to `target`.
    LampFlicker {
        source: u32,
        target: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3")]
        seconds: f32,
    },
    /// This dead player now speaks out of that monster, 0 = has the ear of the squad again.
    DeadAir { target: u32, monster: u32 },
    /// What: motion, smash, fixed, flood.
    Pole {
        id: u8,
        what: &'static str,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// CS16. One wet step behind somebody who has just stopped.
    ExtraFootstep {
        target: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// Something holds this door. `cracked`: it gave a hand's breadth and was slammed again. `need` = how many have to push, 0 = it has let go.
    DoorHold { door: u32, need: u8, cracked: bool },
    /// CS19. Somebody screams, and it is not their microphone. The same seed is the same scream everywhere.
    Scream { by: u32, seed: u32 },
    /// CS19. The forest plays back what `by` did, from `p`. `id` = the monster it comes out of, 0 = none. Numbers only: each client has its own memory of the sound.
    Echo {
        id: u32,
        take: TakeKind,
        by: u32,
        char_id: u8,
        weapon: u8,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        seed: u32,
    },
    /// CS19. A companion says something. `key` is a line the client knows.
    Callout { by: u32, key: &'static str },
    /// CS19. Two quick presses of the torch: "here". `by` = who, 0 = nobody. `n` = how often it goes off and on.
    Blink {
        by: u32,
        n: u8,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// A friend's gun in an empty room, as many rounds as `target` has left.
    PhantomGunshots {
        target: u32,
        weapon: u8,
        count: u8,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// Something breathes on this lens. `wiped`: the hand went over it; `face`: and there it is.
    LensBreath { target: u32, wiped: bool, face: bool },
    /// Something walks past this window with a dead friend in its arms.
    WindowCarry {
        target: u32,
        #[serde(serialize_with = "r3a")]
        from: [f32; 3],
        #[serde(serialize_with = "r3a")]
        to: [f32; 3],
        #[serde(serialize_with = "r3")]
        seconds: f32,
    },
    /// The company speaks. `line` = index into PA_LINES (shared/pacing.ts).
    CorporatePa { line: u8 },
    /// Only for the killer: three of EXCUSES (shared/pacing.ts).
    ExcusePrompt { killer: u32, victim: u32, choices: [u8; 3] },
    Excuse { killer: u32, victim: u32, excuse: u8 },
    ComicProp {
        id: u32,
        prop: ComicKind,
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// `real`: once a match it does something.
    RedButton {
        id: u32,
        by: u32,
        real: bool,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// Cans on a string: what = set, snap.
    Wire {
        id: u32,
        what: &'static str,
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// CS17. A zombie was hit. `off`: the head burst or the leg came off; `dead`: this was the last of it, let it fall along `dir`.
    Gore {
        id: u32,
        variant: ZombieVariant,
        zone: HitZone,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        dir: [f32; 3],
        off: bool,
        dead: bool,
    },
    /// What = grab, shove (got it off, or a friend did), tear (nobody did).
    Bite { target: u32, id: u32, variant: ZombieVariant, what: &'static str },
    Cured { target: u32, by: u32 },
    /// The minute is over: `target` is dead, and `id` gets up.
    Turned { target: u32, id: u32 },
    /// One round of a mounted gun, and where it ended.
    MgShot {
        zone: u8,
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        to: [f32; 3],
    },
    Claymore {
        zone: u8,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3")]
        yaw: f32,
    },
    /// What = tremor, overrun, clear, enraged, calm, rotation (a new outpost held: syringes are full again).
    Redline {
        what: &'static str,
        zone: u8,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// What = record, throw, done.
    Tape {
        id: u32,
        what: &'static str,
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// Alone and down: what = start, saved.
    Injector { target: u32, what: &'static str },
    /// The night in St. Jude, for the ears: warn, buzzer, relieved, call, answered, ding, sent, knock, drill, doors, vote, overtime.
    Shift {
        what: &'static str,
        n: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// The world goes quiet for this player. 0 = something real broke it.
    Silence {
        target: u32,
        #[serde(serialize_with = "r3")]
        seconds: f32,
    },
    /// Something overhead is about to let go.
    PerchDrop {
        id: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    LensCrack {
        target: u32,
        #[serde(serialize_with = "r3")]
        amount: f32,
    },
    EnemyHit {
        id: u32,
        by: u32,
        weapon: u8,
        #[serde(serialize_with = "r3")]
        dmg: f32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
        weak: bool,
    },
    EnemySever {
        id: u32,
        limb: String,
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
    },
    EnemyDied {
        id: u32,
        enemy: EnemyKind,
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
    },
    EnemyAttack {
        id: u32,
        target: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    Shriek {
        id: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3")]
        radius: f32,
    },
    MimicBroadcast { monster_id: u32, victim_id: u32, clip_seed: u32 },
    BossPhase { id: u32, phase: u8 },
    Lightning {
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3")]
        power: f32,
        #[serde(serialize_with = "r3")]
        delay: f32,
    },
    /// A strike is coming for this player's pipe. Putting it away in time cancels it.
    RodHum {
        target: u32,
        #[serde(serialize_with = "r3")]
        seconds: f32,
    },
    Blackout { on: bool },
    BreakableHit {
        id: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
        broken: bool,
    },
    StructureBuilt {
        id: u32,
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    StructureHit {
        id: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
        destroyed: bool,
        build: BuildKind,
    },
    Carry { by: u32, target: u32, on: bool },
    Grab {
        target: u32,
        by: u32,
        drag: bool,
        #[serde(serialize_with = "r3")]
        seconds: f32,
    },
    GrabEnd { target: u32, by: u32, saved: bool },
    Trip {
        target: u32,
        over: &'static str,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    Core {
        id: u32,
        what: &'static str,
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    Torch { target: u32, what: &'static str },
    Decoy {
        id: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    Rattle { id: u32, door: u32, beat: u8 },
    Bell {
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    Trap {
        id: u32,
        what: &'static str,
        by: u32,
        target: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// A tunnel: cracking (done = false), then shut for good.
    Collapse {
        id: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        done: bool,
    },
    TrolleyHit {
        id: u32,
        target: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3")]
        v: f32,
    },
    /// Something has carried this body away while nobody looked, along `path`.
    Hoard {
        target: u32,
        path: Vec<[f32; 3]>,
        pose: &'static str,
    },
    /// What: found, says (`key` = which line), turns (it was never on your side), torn (`by` = monster).
    Npc {
        id: u32,
        what: &'static str,
        key: &'static str,
        by: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    /// A boss announces where it will hit (`t` seconds from now, `r` metres), and says what it does. What: rise, slam,
    /// throw, land, call, ring, charge, crash, vent, phase (`r` = which).
    Boss {
        id: u32,
        what: &'static str,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3")]
        r: f32,
        #[serde(serialize_with = "r3")]
        t: f32,
    },
    /// The last seconds were worth keeping: tape `slot` (0..2) now holds snapshots `tick_from..tick_to`. `stamp` is what
    /// began it and `by` who, 0 = nobody. `level` is the share of full scale of a scream.
    Highlight {
        slot: u8,
        tick_from: u64,
        tick_to: u64,
        subject: u32,
        reason: &'static str,
        stamp: &'static str,
        by: u32,
        #[serde(serialize_with = "r3")]
        level: f32,
    },
    /// A rule that always held did not, twice a match at most. What: breaker, fire, screen (only `target` sees it).
    Sabotage {
        what: &'static str,
        target: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
    },
    Explosion {
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3")]
        radius: f32,
    },
    Pickup { id: u32, by: u32, item: PickupKind },
    Interact { id: u32, by: u32, what: InteractKind, key: String },
    Objective { stage: String, text: String },
    Radio { speaker: String, text: String },
    Wave { night: u32, day: bool },
    Horn { id: u32, by: u32 },
    VehicleCrash {
        id: u32,
        #[serde(serialize_with = "r3a")]
        p: [f32; 3],
        #[serde(serialize_with = "r3")]
        dv: f32,
    },
    Eject {
        target: u32,
        vehicle: u32,
        #[serde(serialize_with = "r3a")]
        impulse: [f32; 3],
    },
}

#[derive(Debug, Clone, Serialize)]
pub struct Award {
    pub key: String,
    pub title: String,
    pub player_id: u32,
    #[serde(serialize_with = "r3")]
    pub value: f32,
}

/// Per-match tallies for the debrief.
#[derive(Debug, Clone, Default, Serialize)]
pub struct PlayerTotals {
    pub player_id: u32,
    pub kills: u32,
    pub downs: u32,
    pub deaths: u32,
    pub revives: u32,
    pub jams: u32,
    #[serde(serialize_with = "r3")]
    pub ff_dmg: f32,
    #[serde(serialize_with = "r3")]
    pub dmg: f32,
    pub loudest: u8,
    pub built: u32,
    pub clips: u32,
    pub limbs_lost: u32,
}

/// Persisted per auth_id.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Lifetime {
    pub matches: u32,
    pub wins: u32,
    pub kills: u32,
    pub deaths: u32,
    pub revives: u32,
    pub jams: u32,
    pub clips: u32,
    pub best_night: u32,
    /// Seconds.
    pub playtime: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type")]
pub enum ServerMsg<'a> {
    WorldInit(WorldInit<'a>),
    Snapshot(&'a Snapshot),
    /// Everything that happened in one tick, in order.
    Events { list: &'a [GameEvent] },
    MatchEnd { won: bool, mode: Mode, elapsed: f32, night: u32, awards: &'a [Award], totals: &'a [PlayerTotals], bill: &'a [BillItem], badge: u32, voice: VoiceBadge,
        /// CS19. Who came along on the boat. `real` is told here for the first time.
        aboard: &'a [Aboard],
        /// Sector-9 only.
        redline: Option<RedlineEnd> },
    Profile { stats: &'a Lifetime, badges: &'a [String], unlocked: u8 },
    /// What the owner has turned on `/admin`, as far as a client has to reckon with it. After the world, and at every change.
    /// `burst_rest` and `reload`: of the rifle in Sector-9.
    Tuning { speed: f32, stamina: f32, bleedout: f32, intervals: [f32; 4], burst_rest: f32, reload: f32 },
    RtcSignal { from_id: u32, kind: &'a str, payload: &'a serde_json::Value },
    Error { code: &'a str, message: &'a str },
}

impl ServerMsg<'_> {
    pub fn json(&self) -> String {
        serde_json::to_string(self).expect("protocol types always serialize")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_messages_parse_and_hostile_input_is_sanitized() {
        let m: ClientMsg = serde_json::from_str(r#"{"type":"InputFrame","seq":3,"move_x":9,"yaw":-1.0,"roll_dir":-7}"#).unwrap();
        let ClientMsg::InputFrame(f) = m else { panic!() };
        let f = f.sanitize();
        assert_eq!((f.seq, f.move_x, f.roll_dir), (3, 1.0, -1));
        assert!((0.0..std::f32::consts::TAU).contains(&f.yaw));
        assert!(matches!(serde_json::from_str(r#"{"type":"LobbyToggleReady"}"#), Ok(ClientMsg::LobbyToggleReady)));
        assert!(serde_json::from_str::<ClientMsg>(r#"{"type":"VoiceLevel","level":999}"#).is_err());
    }

    #[test]
    fn events_carry_type_and_kind() {
        let s = ServerMsg::Events { list: &[GameEvent::JamClick { by: 2 }] }.json();
        assert_eq!(s, r#"{"type":"Events","list":[{"kind":"jam_click","by":2}]}"#);
    }

    /// The quoted names of one table in shared/whole.ts.
    fn table(name: &str) -> Vec<String> {
        let ts = include_str!("../../shared/whole.ts");
        let at = ts.find(&format!("export const {name} = [")).unwrap();
        let list = &ts[at..];
        list[list.find('[').unwrap() + 1..list.find(']').unwrap()].split(',').map(|n| n.trim().trim_matches('\'').to_owned()).collect()
    }
    fn names<T: Serialize>(all: &[T]) -> Vec<String> {
        all.iter().map(|v| serde_json::to_value(v).unwrap().as_str().unwrap().to_owned()).collect()
    }

    #[test]
    fn the_tables_of_the_client_are_the_enums_in_order() {
        assert_eq!(table("ENEMY_KINDS"), names(EnemyKind::ALL));
        assert_eq!(table("ENEMY_STATES"), names(EnemyState::ALL));
        assert_eq!(table("ZOMBIE_VARIANTS"), names(ZombieVariant::ALL));
        assert_eq!(table("ZOMBIE_STATES"), names(ZombieState::ALL));
    }

    #[test]
    fn the_horde_travels_packed_and_empty_things_not_at_all() {
        let e = EnemySnap { id: 7, kind: EnemyKind::Lurker, p: [1.234, -0.5, f32::NAN], yaw: 0.0, state: EnemyState::Chase, state_t: -0.25, hp: 0.5, limbs: 3, target: 2, phase: 0 };
        let z = ZombieSnap { id: 9, variant: ZombieVariant::CaveSpelunker, state: ZombieState::LungeBite, p: [2.0, 0.0, -3.456], yaw: std::f32::consts::PI, legs: true, of: 0 };
        let mut s = crate::room::Room::new("AAAAA".into(), 1, false).snapshot(true);
        (s.enemies, s.zombies) = (Some(vec![e]), Some(vec![z.clone(), ZombieSnap { of: 4, legs: false, ..z }]));
        let text = serde_json::to_string(&s).unwrap();
        assert!(text.contains(r#""en":[[7,1,123,-50,0,128,2,-25,500,3,2,0]]"#), "{text}");
        assert!(text.contains(r#""zb":[[9,1,3,200,0,-346,0,1],[9,1,3,200,0,-346,0,0,4]]"#), "{text}");
        assert!(!text.contains(r#""enemies""#) && !text.contains(r#""projectiles""#) && !text.contains(r#""hides":null"#), "{text}");
    }
}
