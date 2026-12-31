//! Typed view of `shared/game_design.json`, compiled into the binary. A typo, a missing key or an
//! unknown key fails `cargo test` instead of a live match.
use std::collections::BTreeMap;
use std::sync::LazyLock;

use serde::Deserialize;

use crate::protocol::{ArchetypeId, BuildKind, EnemyKind};

pub static DESIGN: LazyLock<Design> =
    LazyLock::new(|| serde_json::from_str(include_str!("../../shared/game_design.json")).expect("shared/game_design.json matches server/src/design.rs"));

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Design {
    pub version: u32,
    pub enemies: BTreeMap<EnemyKind, EnemyDef>,
    pub archetypes: BTreeMap<ArchetypeId, ArchetypeDef>,
    /// Remaining health fractions at which a boss enters phase 2 and 3.
    pub boss_phases: [f32; 2],
    pub scaling: Scaling,
    pub director: DirectorDef,
    pub storm: StormDef,
    pub fear: FearDef,
    pub dread: DreadDef,
    pub buildables: BTreeMap<BuildKind, BuildDef>,
    pub survival: SurvivalDef,
    pub vehicle: VehicleDef,
    pub attachments: BTreeMap<String, AttachmentDef>,
    pub throwables: BTreeMap<String, ThrowDef>,
    pub modifiers: Vec<ModifierDef>,
    pub awards: Vec<AwardDef>,
    pub maps: BTreeMap<String, MapDef>,
    pub stages: BTreeMap<String, Vec<StageDef>>,
    pub notes: BTreeMap<String, NoteDef>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EnemyDef {
    pub name: String,
    pub hp: f32,
    pub speed: f32,
    pub stalk_speed: f32,
    pub accel: f32,
    pub radius: f32,
    pub height: f32,
    pub mass: f32,
    pub dmg: f32,
    pub reach: f32,
    pub windup: f32,
    pub cooldown: f32,
    pub knock: f32,
    pub lift: f32,
    /// Multiplier on every noise radius.
    pub hearing: f32,
    pub sight: f32,
    pub light_aggro: f32,
    pub shriek_radius: f32,
    pub shriek_cooldown: f32,
    /// Fear added at point-blank range.
    pub scare: f32,
    pub limbs: Vec<String>,
    pub limb_hp: Vec<f32>,
    pub head_mult: f32,
    /// Director budget points.
    pub cost: f32,
    /// What it does when somebody fires (`enemies/react.rs`).
    pub gun: GunReaction,
}

/// CS19. How a host takes a gunshot.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GunReaction {
    /// Comes, straight at the sound and faster.
    Charge,
    /// Leaves, and comes back from behind.
    Circle,
    /// Does not move. Later the shot, or a voice, comes back out of the woods.
    Answer,
    /// Flat on the ground, then low and fast.
    Freeze,
    /// One step nearer for every shot, and never while it is watched.
    Step,
    Ignore,
}

/// The haunters of CS15 do not die. Shot often enough they scream, and are gone for a while.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ArchetypeDef {
    pub height_m: f32,
    /// One body shot of the rifle is 1.
    pub stagger_threshold: f32,
    pub body_dmg_mult: f32,
    pub head_dmg_mult: f32,
    pub banish_sec: [f32; 2],
    pub recoil_sec: f32,
    /// Further than this the naked eye hardly sees it; a camera does.
    pub cctv_only_past_m: Option<f32>,
    /// Only on maps with trees.
    pub woods: bool,
}

/// Indexed by squad size - 1.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scaling {
    pub hp: [f32; 6],
    pub count: [f32; 6],
    pub dmg: [f32; 6],
}

/// Pairs are [min, max].
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DirectorDef {
    pub calm_sec: [f32; 2],
    pub build_sec: [f32; 2],
    pub peak_sec: [f32; 2],
    pub relax_sec: [f32; 2],
    pub isolation_dist: f32,
    pub min_spawn_dist: f32,
    pub max_spawn_dist: f32,
    pub budget_calm: f32,
    pub budget_build: f32,
    pub budget_peak: f32,
    pub blackout_on_jam_chance: f32,
    pub blackout_sec: [f32; 2],
    pub blackout_cooldown: f32,
    pub mimic_cooldown: [f32; 2],
    /// Below this share of total ammo the director eases off.
    pub ammo_mercy: f32,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StormDef {
    pub cycle_sec: [f32; 2],
    pub ramp_sec: f32,
    pub peak_sec: [f32; 2],
    pub flash_gap_sec: [f32; 2],
    /// Share of a noise radius that thunder swallows.
    pub thunder_mask: f32,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FearDef {
    pub enemy_near: f32,
    pub los_bonus: f32,
    pub low_hp: f32,
    pub low_hp_add: f32,
    pub jam_add: f32,
    pub lightning_add: f32,
    pub scream_voice: u8,
    pub scream_add: f32,
    pub alone_add: f32,
    /// Added for `hurt_sec` after any hit that cost health.
    pub hurt_add: f32,
    pub hurt_sec: f32,
}

/// Quiet dread, see `dread.rs`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DreadDef {
    /// Seconds of quiet, and the fear, that a small scare needs.
    pub quiet_sec: f32,
    pub fear_min: f32,
    /// Seconds a player is left alone after one.
    pub lock_sec: [f32; 2],
    pub pocket_sec: [f32; 2],
    pub pocket_chance: f32,
    /// How often the lights go out when a pocket ends.
    pub lights_chance: f32,
    /// Fear that a long silence alone adds at most.
    pub quiet_add: f32,
    /// Bark falls this long before whatever sits above does.
    pub tell_sec: f32,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BuildDef {
    pub name: String,
    pub cost: u16,
    pub hp: f32,
    pub half: [f32; 3],
    pub solid: bool,
    pub dps: f32,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SurvivalDef {
    /// [first, last], interpolated over the run.
    pub day_sec: [f32; 2],
    pub night_sec: [f32; 2],
    pub max_nights: u32,
    pub start_scrap: u16,
    pub campfire_cost: [u16; 3],
    pub campfire_heal: [f32; 4],
    pub budget_base: f32,
    pub budget_per_night: f32,
    pub boss_every: u32,
    pub bosses: Vec<EnemyKind>,
    pub unlock_night: BTreeMap<EnemyKind, u32>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VehicleDef {
    pub half: [f32; 3],
    pub mass: f32,
    pub wheel_radius: f32,
    pub wheel_base: f32,
    pub track: f32,
    pub suspension: f32,
    pub engine: f32,
    pub brake: f32,
    pub steer_deg: f32,
    pub hp: f32,
    /// Seat anchors in chassis space; 0 is the driver. +Z is forward, +X is left.
    pub seats: [[f32; 3]; 6],
}

/// Multipliers on the weapon it is fitted to.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AttachmentDef {
    pub name: String,
    pub fits: Vec<String>,
    pub noise: f32,
    pub dmg: f32,
    pub spread: f32,
    pub mag: f32,
    pub ads_spread: f32,
    pub light: f32,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ThrowDef {
    pub max: u8,
    pub speed: f32,
    pub fuse: f32,
    pub radius: f32,
    pub dmg: f32,
    pub knock: f32,
    pub noise: f32,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModifierDef {
    pub bit: u8,
    pub key: String,
    pub name: String,
    pub text: String,
    pub unlock: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AwardDef {
    pub key: String,
    pub title: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MapDef {
    pub name: String,
    pub size: f32,
    pub grid: usize,
    /// [x, z, radius]
    pub zones: BTreeMap<String, [f32; 3]>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StageDef {
    pub key: String,
    pub zone: String,
    pub objective: String,
    pub goal: u32,
    /// Seconds, -1 = untimed.
    pub timer: f32,
    /// Director ceiling 0..1 during the stage.
    pub intensity: f32,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NoteDef {
    pub title: String,
    pub text: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn design_parses_and_is_internally_consistent() {
        let d = &*DESIGN;
        assert_eq!(d.enemies.len(), 14);
        assert_eq!(d.archetypes.len(), crate::constants::ARCHETYPES);
        for (k, e) in &d.enemies {
            assert_eq!(e.limbs.len(), e.limb_hp.len(), "{k:?} limbs and limb_hp differ in length");
            assert!(e.height >= e.radius * 2.0, "{k:?} is not a valid capsule");
        }
        assert_eq!(d.buildables.len(), 6);
        for (mode, map) in [("story1", "pinefall"), ("story2", "site09")] {
            for s in &d.stages[mode] {
                assert!(d.maps[map].zones.contains_key(&s.zone), "{mode}/{} points at unknown zone {}", s.key, s.zone);
            }
        }
        for (name, m) in &d.maps {
            for (zone, [x, z, r]) in &m.zones {
                assert!(x.abs().max(z.abs()) + r <= m.size * 0.5, "{name}/{zone} leaves the map");
            }
        }
        let bits: u8 = d.modifiers.iter().map(|m| m.bit).sum();
        assert_eq!(bits, 0b1111, "modifier bits overlap or are missing");
    }
}
