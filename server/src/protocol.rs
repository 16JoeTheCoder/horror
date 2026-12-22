//! Typed JSON wire protocol. Mirrors `shared/protocol.ts`.
use serde::{Deserialize, Serialize};

use crate::characters::CharacterDef;
use crate::combat::WeaponDef;

fn r3<S: serde::Serializer>(v: &f32, s: S) -> Result<S::Ok, S::Error> {
    // Through f64 so 0.1 prints as 0.1, and never emit NaN/inf (JSON null would crash clients).
    let v = if v.is_finite() { *v as f64 } else { 0.0 };
    s.serialize_f64((v * 1000.0).round() / 1000.0)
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
    pub clear_jam: bool,
    pub revive: bool,
    pub flashlight: bool,
    /// -1 left, 0 none, 1 right.
    pub roll_dir: i8,
    /// 1 rifle, 2 pistol, 3 pipe. Anything else keeps the current weapon.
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
    InputFrame(InputFrame),
    VoiceLevel { level: u8 },
    RtcSignal { to_id: u32, kind: String, payload: serde_json::Value },
    DevAction { kind: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Lobby,
    Playing,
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

#[derive(Debug, Clone, Serialize)]
pub struct WorldInit<'a> {
    pub room_code: &'a str,
    pub auth_id: &'a str,
    /// This client's public id, as used in snapshots, events and RTC signalling.
    pub player_id: u32,
    pub seed: u32,
    /// Row-major: heights[iz * grid_res + ix], x and z spanning -map_size/2..map_size/2.
    pub heights: &'a [f32],
    pub grid_res: usize,
    pub map_size: f32,
    pub trees: &'a [TreeInit],
    pub rocks: &'a [RockInit],
    pub weapons: &'a [WeaponDef],
    pub characters: &'a [CharacterDef],
    pub dev_actions: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlayerSnap {
    pub id: u32,
    pub name: String,
    pub char_id: u8,
    pub slot: u8,
    pub ready: bool,
    pub connected: bool,
    /// Last InputFrame.seq applied; the client replays everything newer.
    pub ack: u32,
    /// Feet position.
    #[serde(serialize_with = "r3a")]
    pub p: [f32; 3],
    #[serde(serialize_with = "r3a")]
    pub v: [f32; 3],
    #[serde(serialize_with = "r3")]
    pub yaw: f32,
    #[serde(serialize_with = "r3")]
    pub pitch: f32,
    #[serde(serialize_with = "r3")]
    pub height: f32,
    pub grounded: bool,
    pub crouch: bool,
    pub sprint: bool,
    pub aiming: bool,
    pub roll_dir: i8,
    #[serde(serialize_with = "r3")]
    pub roll_t: f32,
    #[serde(serialize_with = "r3")]
    pub roll_cd: f32,
    #[serde(serialize_with = "r3a")]
    pub roll_v: [f32; 2],
    #[serde(serialize_with = "r3")]
    pub stagger: f32,
    #[serde(serialize_with = "r3")]
    pub hp: f32,
    pub downed: bool,
    pub dead: bool,
    #[serde(serialize_with = "r3")]
    pub bleedout: f32,
    #[serde(serialize_with = "r3")]
    pub revive: f32,
    pub reviving: bool,
    pub weapon: u8,
    /// [mag, reserve] of the held weapon.
    pub ammo: [u16; 2],
    pub jammed: bool,
    #[serde(serialize_with = "r3")]
    pub reload_t: f32,
    #[serde(serialize_with = "r3")]
    pub clear_t: f32,
    pub light: bool,
    pub voice: u8,
    pub limbs: u16,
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
pub struct Snapshot {
    pub tick: u64,
    pub phase: Phase,
    pub host_id: u32,
    pub players: Vec<PlayerSnap>,
    pub projectiles: Vec<ProjectileSnap>,
    /// Only props that moved; the full set is resent every second.
    pub props: Vec<PropSnap>,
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
        /// "world", "prop" or "player".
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
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type")]
pub enum ServerMsg<'a> {
    WorldInit(WorldInit<'a>),
    Snapshot(&'a Snapshot),
    GameEvent(&'a GameEvent),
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
        let s = ServerMsg::GameEvent(&GameEvent::JamClick { by: 2 }).json();
        assert_eq!(s, r#"{"type":"GameEvent","kind":"jam_click","by":2}"#);
    }
}
