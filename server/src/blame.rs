//! Whose fault it was. Only what the server saw itself, and with no clear cause it was an act of God.
use rapier3d::prelude::Vector;

use crate::constants::TICK_HZ;
use crate::protocol::GameEvent;
use crate::sim::Sim;

/// A cause older than this began nothing.
const SPAN: u64 = 20 * TICK_HZ as u64;
/// How far a noise can be the reason that something came for somebody.
const NOISE: f32 = 70.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stamp {
    ActOfGod,
    RangBell,
    OwnTrap,
    SealedIn,
    Screamed,
    ShotFriend,
    HeldPipe,
    ReloadedRunning,
    OwnGrenade,
    CrashedMule,
    BreakerTripped,
    FireWentLow,
    CameraLied,
    LockedOut,
    DroppedBulkhead,
    IgnoredBag,
    SecretBasement,
    CampedCorpse,
}
impl Stamp {
    pub fn key(self) -> &'static str {
        use Stamp::*;
        match self {
            ActOfGod => "act_of_god",
            RangBell => "rang_bell",
            OwnTrap => "own_trap",
            SealedIn => "sealed_in",
            Screamed => "screamed",
            ShotFriend => "shot_friend",
            HeldPipe => "held_pipe",
            ReloadedRunning => "reloaded_running",
            OwnGrenade => "own_grenade",
            CrashedMule => "crashed_mule",
            BreakerTripped => "breaker_tripped",
            FireWentLow => "fire_went_low",
            CameraLied => "camera_lied",
            LockedOut => "locked_out",
            DroppedBulkhead => "dropped_bulkhead",
            IgnoredBag => "ignored_bag",
            SecretBasement => "secret_basement",
            CampedCorpse => "camped_corpse",
        }
    }
    /// St. Jude has its own five, and says them at once: the byte in the cue.
    pub fn code(self) -> Option<u8> {
        use Stamp::*;
        [LockedOut, DroppedBulkhead, IgnoredBag, SecretBasement, CampedCorpse].iter().position(|s| *s == self).map(|k| k as u8)
    }
    /// Counts for everybody near, not only for the one it happened to.
    fn spreads(self) -> bool {
        use Stamp::*;
        matches!(self, RangBell | Screamed | BreakerTripped | FireWentLow)
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Cause {
    pub tick: u64,
    pub stamp: Stamp,
    /// Who did it, 0 = nobody.
    pub by: u32,
    /// To whom, 0 = to whoever was near.
    pub to: u32,
    pub at: Vector,
    /// Share of full scale, for a scream.
    pub level: f32,
}

/// Remembers it. The same thing by the same person within a second is one thing.
pub fn note(sim: &mut Sim, stamp: Stamp, by: u32, to: u32, at: Vector, level: f32) {
    let tick = sim.tick;
    sim.causes.retain(|c| c.tick + SPAN >= tick);
    if let Some(c) = sim.causes.iter_mut().rev().find(|c| c.stamp == stamp && c.by == by && c.to == to && c.tick + TICK_HZ as u64 >= tick) {
        c.level = c.level.max(level);
        return;
    }
    sim.causes.push(Cause { tick, stamp, by, to, at, level });
}

/// What began the chain that ended with this one on the ground.
pub fn verdict(sim: &Sim, target: u32) -> Cause {
    let at = sim.players.iter().find(|p| p.pid == target).map_or(Vector::ZERO, |p| p.m.pos);
    let fits = |c: &&Cause| c.tick + SPAN >= sim.tick && (c.to == target || c.stamp.spreads() && (c.at - at).length() < NOISE);
    sim.causes.iter().filter(fits).min_by_key(|c| c.tick).copied().unwrap_or(Cause { tick: sim.tick, stamp: Stamp::ActOfGod, by: 0, to: target, at, level: 0.0 })
}

/// Reads this tick's events. What an event does not say is noted where it happens.
pub fn watch(sim: &mut Sim) {
    let mut found = vec![];
    for e in &sim.events {
        match e {
            GameEvent::Bell { by, p } if *by != 0 => found.push((Stamp::RangBell, *by, 0, (*p).into())),
            GameEvent::RodHum { target, .. } => found.push((Stamp::HeldPipe, *target, *target, Vector::ZERO)),
            // By weapon 0 it was the blast of something thrown.
            GameEvent::HitImpulse { target, by, weapon, dmg, p, .. } if *by != 0 && *dmg > 0.0 && (*by != *target || *weapon == 0) => {
                found.push((if by == target { Stamp::OwnGrenade } else { Stamp::ShotFriend }, *by, *target, (*p).into()));
            }
            GameEvent::VehicleCrash { id, p, .. } => {
                let aboard = sim.players.iter().filter(|q| q.vehicle == *id);
                let driver = aboard.clone().find(|q| q.seat == 0).map_or(0, |q| q.pid);
                if driver != 0 {
                    found.extend(aboard.map(|q| (Stamp::CrashedMule, driver, q.pid, (*p).into())));
                }
            }
            _ => {}
        }
    }
    for (stamp, by, to, at) in found {
        note(sim, stamp, by, to, at, 0.0);
    }
}
