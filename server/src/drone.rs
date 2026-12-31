//! CS19: the drone over the squad is the map. The server owns where it hangs, how badly its picture tears and whether it flies at
//! all; it never says what is wrong, or where. Clients draw it (`client/src/drone/Drone.ts`).
use std::collections::{BTreeSet, HashMap};

use rapier3d::prelude::*;

use crate::constants::*;
use crate::enemies::{EnemySystem, dist2};
use crate::protocol::{DroneSnap, MapId};
use crate::sim::Sim;
use crate::tune::{self, T};

/// Metres over the middle of the living squad.
pub const HEIGHT: f32 = 62.0;
/// Seconds from full to empty while somebody looks through it, and twice that back again.
const DRAIN: f32 = 90.0;
const REFILL: f32 = 180.0;
/// Share of the tear that is the storm, and that is a host close by.
const STORM_JAM: f32 = 0.35;
const HOST_JAM: f32 = 0.55;
/// Seconds after patience has run out before the lens is taken, within this range.
const SWAT_WAIT: [f32; 2] = [0.2, 1.8];

#[derive(Debug, Default)]
pub struct Drone {
    at: Vector,
    /// Who is looking through it.
    watching: BTreeSet<u32>,
    /// Seconds each of them has watched without looking away.
    watch_t: HashMap<u32, f32>,
    jam: f32,
    down: f32,
    battery: f32,
    /// Countdown to the swat once somebody has watched too long, -1 = not counting.
    swat_t: f32,
}

impl Drone {
    pub fn start() -> Drone {
        Drone { battery: 1.0, swat_t: -1.0, ..Default::default() }
    }

    /// Nothing flies under a roof or in a trench.
    pub fn flies(map: MapId) -> bool {
        !matches!(map, MapId::StJude | MapId::RedlineSector9)
    }

    pub fn watch(&mut self, pid: u32, open: bool) {
        if open {
            self.watching.insert(pid);
            self.watch_t.entry(pid).or_insert(0.0);
        } else {
            self.watching.remove(&pid);
            self.watch_t.remove(&pid);
        }
    }

    pub fn tick(&mut self, sim: &mut Sim, enemies: &EnemySystem, dt: f32) {
        let up: Vec<Vector> = sim.players.iter().filter(|p| p.connected && !p.dead).map(|p| p.m.pos).collect();
        if !up.is_empty() {
            let mid = up.iter().fold(Vector::ZERO, |a, b| a + *b) / up.len() as f32;
            self.at = Vector::new(mid.x, mid.y + HEIGHT, mid.z);
        }
        // Somebody who is gone, dead or put down no longer holds the lens.
        let alive: Vec<u32> = sim.players.iter().filter(|p| p.connected && !p.dead).map(|p| p.pid).collect();
        self.watching.retain(|pid| alive.contains(pid));
        self.watch_t.retain(|pid, _| self.watching.contains(pid));

        self.down = (self.down - dt).max(0.0);
        let watched = !self.watching.is_empty() && self.down <= 0.0;
        self.battery = if watched { (self.battery - dt / DRAIN).max(0.0) } else { (self.battery + dt / REFILL).min(1.0) };

        // Empty: it has to come down for a while.
        if watched && self.battery <= 0.0 {
            self.down = tune::get(T::DroneDown);
            self.watching.clear();
            self.watch_t.clear();
        }

        // How close a host is to the squad, or standing under the lens. Only the distance, never which one or where.
        let reach = tune::get(T::DroneReach).max(0.01);
        let near = enemies.list.iter().filter(|e| e.state != crate::protocol::EnemyState::Dead && !e.disguised).map(|e| {
            let squad = up.iter().map(|p| dist2(*p, e.pos)).fold(f32::MAX, f32::min);
            squad.min(dist2(self.at, e.pos))
        }).fold(f32::MAX, f32::min);
        let host = if near.is_finite() { (1.0 - near / reach).clamp(0.0, 1.0) } else { 0.0 };
        // Storm: thunder rolling, lightning in the sky, or a night made to be one.
        let storm = if sim.mods & MOD_STORM != 0 {
            1.0
        } else {
            sim.storm.max(sim.mask_t / THUNDER_MASK_SEC).max(sim.flash_t / 1.2).clamp(0.0, 1.0)
        };
        let target = (STORM_JAM * storm + HOST_JAM * host).clamp(0.0, 1.0);
        self.jam += (target - self.jam) * (dt / 0.6).min(1.0);

        // The longer somebody stares, the likelier something close crosses the lens.
        if self.down > 0.0 || !watched {
            self.swat_t = -1.0;
            return;
        }
        let patience = tune::get(T::DronePatience);
        for pid in &self.watching {
            *self.watch_t.entry(*pid).or_insert(0.0) += dt;
        }
        let staring = self.watching.iter().any(|pid| self.watch_t.get(pid).is_some_and(|t| *t > patience));
        let squad_near = enemies.list.iter().filter(|e| e.state != crate::protocol::EnemyState::Dead && !e.disguised).any(|e| up.iter().any(|p| dist2(*p, e.pos) < reach));
        if !(staring && squad_near) {
            self.swat_t = -1.0;
            return;
        }
        if self.swat_t < 0.0 {
            self.swat_t = sim.rng.range(SWAT_WAIT[0], SWAT_WAIT[1]);
        }
        self.swat_t -= dt;
        if self.swat_t <= 0.0 {
            self.down = tune::get(T::DroneDown);
            self.swat_t = -1.0;
            self.watching.clear();
            self.watch_t.clear();
        }
    }

    pub fn snap(&self) -> DroneSnap {
        DroneSnap { p: self.at.into(), jam: self.jam, down: self.down, battery: self.battery }
    }
}
