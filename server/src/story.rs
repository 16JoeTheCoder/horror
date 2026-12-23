//! The chapters as rows of stages. A stage ends when its thing is done, brings the dead back beside the living, and moves
//! the place where people return to. Wiped, a stage starts again; what was seated in the pumps stays seated.
use rapier3d::prelude::Vector;

use crate::breakables;
use crate::combat;
use crate::constants::*;
use crate::design::{DESIGN, StageDef};
use crate::director::Loot;
use crate::enemies::{EnemySystem, dist2};
use crate::maps::{self, pinefall, site09};
use crate::noise::NoiseKind;
use crate::protocol::{BreakableKind, EnemyKind, GameEvent, InteractKind, MapId, MatchSnap, ZoneKind};
use crate::sim::Sim;

/// Seconds the water takes to leave.
const DRAIN_SEC: f32 = 20.0;
/// The pumps are heard this far, once a second.
const PUMP_NOISE: f32 = 70.0;
/// A little more room than the zone itself, for those who defend it from outside.
const HOLD_ROOM: f32 = 5.0;
/// Who counts as gathered for the crossing.
const TOGETHER: f32 = 4.0;

/// Bell: how long until the rope answers again, and what it does.
pub const BELL_AGAIN: f32 = 25.0;
pub const BELL_FEAR: f32 = 60.0;
pub const BELL_SEC: f32 = 20.0;
const BELL_NOISE: f32 = 600.0;

/// Where people come back in each stage.
const BACK1: [[f32; 2]; 7] = [[-92.0, 84.0], [-92.0, 84.0], [-42.0, 65.0], [-56.0, -8.0], [-56.0, -8.0], [-58.0, -51.0], [-58.0, -51.0]];
const BACK2: [[f32; 2]; 9] = [[-88.0, 80.0], [-88.0, 80.0], [-37.0, 76.0], [66.0, 57.0], [92.0, 12.5], [78.0, -76.5], [79.0, -106.0], [79.0, -106.0], [79.0, -106.0]];
/// The cage needs this long, and says so all the way.
const LIFT_NOISE: f32 = 40.0;
/// What stays locked until its stage: kind, key, stage.
const LOCKS: [(InteractKind, &str, &str); 5] = [
    (InteractKind::Gate, "sluice", "sluice"),
    (InteractKind::Terminal, "crest", "crest"),
    (InteractKind::Switch, "breaker", "breaker"),
    (InteractKind::Switch, "lift", "lift"),
    (InteractKind::Gate, "blast", "blast"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Turn {
    Clear,
    Won,
}

#[derive(Debug, Default)]
pub struct Story {
    pub on: bool,
    /// The second chapter, on Blackwater.
    second: bool,
    pub stage: usize,
    pub progress: u32,
    /// Seconds left in a timed stage.
    pub left: f32,
    bell_t: f32,
    guarded: bool,
}

fn id_of(sim: &Sim, kind: InteractKind, key: &str) -> Option<u32> {
    sim.data.interacts.iter().find(|t| t.kind == kind && t.key == key).map(|t| t.id)
}

/// The shutter that stands here.
fn shutter(sim: &mut Sim, x: f32, z: f32, open: bool) {
    let k = sim.data.breakables.iter().position(|b| b.kind == BreakableKind::Shutter && (b.p[0] - x).hypot(b.p[2] - z) < 1.6);
    if let Some(k) = k {
        breakables::set(sim, k, open);
    }
}

/// The turbines stop. From here on every step in the hall is heard.
fn quiet(sim: &mut Sim) {
    sim.turbines = false;
    sim.noise.zones.iter_mut().filter(|z| z.kind == ZoneKind::Turbine).for_each(|z| z.mask = 0.0);
}

impl Story {
    fn stages(&self) -> &'static [StageDef] {
        &DESIGN.stages[if self.second { "story2" } else { "story1" }]
    }
    fn zone(&self) -> [f32; 3] {
        maps::def(if self.second { MapId::Site09 } else { MapId::Pinefall }).zones[&self.stages()[self.stage].zone]
    }

    /// The first stage, on a map that has one.
    pub fn start(&mut self, sim: &mut Sim) {
        let map = sim.data.map;
        *self = Story { on: matches!(map, MapId::Pinefall | MapId::Site09), second: map == MapId::Site09, ..Default::default() };
        if !self.on {
            return;
        }
        let cores: &[[f32; 2]] = if self.second { &[site09::CORE] } else { &pinefall::CORES };
        for &home in cores {
            sim.next_drop += 1;
            let id = sim.next_drop;
            sim.lay_core(id, home);
            sim.core_homes.push((id, home));
        }
        // Rusted fast, or without power, until there is a reason to touch it.
        let locked: Vec<u32> = LOCKS.iter().filter_map(|(kind, key, _)| id_of(sim, *kind, key)).collect();
        sim.used.extend(locked);
        self.enter(sim, 0);
    }

    fn enter(&mut self, sim: &mut Sim, stage: usize) {
        self.stage = stage;
        self.progress = 0;
        self.guarded = false;
        self.left = self.stages()[stage].timer;
        sim.back = Some(if self.second { BACK2[stage] } else { BACK1[stage] });
        let name = self.key();
        for (kind, key, _) in LOCKS.iter().filter(|l| l.2 == name) {
            if let Some(id) = id_of(sim, *kind, key) {
                sim.used.remove(&id);
                sim.used_changed = true;
            }
        }
        // What earlier stages opened is open, also when a dev action skipped them.
        if self.second {
            for (from, x, z) in [(2, -39.5, 78.9), (3, site09::CREST[0] - 1.5, site09::CREST_Z), (4, 92.0, -9.5), (8, site09::EXIT[0], site09::EXIT[1] - 6.1)] {
                if stage >= from {
                    shutter(sim, x, z, true);
                }
            }
            if stage >= 4 {
                quiet(sim);
            }
        }
        // Nobody meets them on the last leg: patched up, and what lies about is loaded.
        if matches!(name, "matriarch" | "array") {
            for p in sim.players.iter_mut().filter(|p| p.alive()) {
                p.hp = MAX_HP;
                p.refill();
            }
        }
        // The doors of the cage: open to the mine while it waits, shut on both sides before that.
        if name == "lift" {
            let [x, z, _] = site09::CAGE;
            shutter(sim, x, z + 4.0, true);
            shutter(sim, x, z - 4.0, false);
            sim.lift = -1.0;
        }
    }

    /// Dev: on to the next stage, as if this one were done.
    pub fn skip(&mut self, sim: &mut Sim) {
        if self.on && self.stage + 1 < self.stages().len() {
            self.enter(sim, self.stage + 1);
        }
    }

    pub fn key(&self) -> &'static str {
        if self.on { &self.stages()[self.stage].key } else { "" }
    }
    /// What the director may spend, 1 = as in the open.
    pub fn intensity(&self) -> f32 {
        if self.on { 0.3 + self.stages()[self.stage].intensity } else { 1.0 }
    }

    /// After a wipe. Cores nobody seated go back to where they were found.
    pub fn restart(&mut self, sim: &mut Sim) {
        if !self.on {
            return;
        }
        let seated = self.progress;
        self.enter(sim, self.stage);
        if matches!(self.key(), "cores" | "mine") {
            self.progress = seated;
        }
        sim.drops.retain(|d| d.what != Loot::Core);
        sim.players.iter_mut().for_each(|p| p.core = 0);
        sim.trolleys.iter_mut().for_each(|t| t.core = 0);
        for (id, home) in sim.core_homes.clone() {
            sim.lay_core(id, home);
        }
    }

    /// Reads what happened this tick. Call before the events go out.
    pub fn tick(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) -> Option<Turn> {
        self.bell_t = (self.bell_t - dt).max(0.0);
        let mut done = false;
        for k in 0..sim.events.len() {
            let GameEvent::Interact { what, key, by, .. } = &sim.events[k] else { continue };
            let by = *by;
            match (what, key.as_str(), self.key()) {
                (InteractKind::Switch, "bell", _) if self.bell_t <= 0.0 => {
                    self.bell_t = BELL_AGAIN;
                    let at = sim.data.landmarks.iter().find(|l| l.key == "bell").map_or(Vector::ZERO, |l| l.p.into());
                    sim.events.push(GameEvent::Bell { by, p: at.into() });
                    combat::make_noise(sim, NoiseKind::Horn, by, at, BELL_NOISE);
                    enemies.bell(sim, at, by);
                }
                (InteractKind::Note, "ranger1", "arrive") | (InteractKind::Radio, "parish", "radio") | (InteractKind::Gate, "sluice", "sluice") => done = true,
                (InteractKind::FuseSlot, "core_a" | "core_b" | "core_lift", _) => self.progress += 1,
                (InteractKind::Keycard, "morgue", "town") | (InteractKind::Note, "shift_c", "code") => done = true,
                (InteractKind::Terminal, "morgue", _) => shutter(sim, -39.5, 78.9, true),
                (InteractKind::Terminal, "crest", _) => shutter(sim, site09::CREST[0] - 1.5, site09::CREST_Z, true),
                (InteractKind::Switch, "breaker", "breaker") => {
                    quiet(sim);
                    shutter(sim, 92.0, -9.5, true);
                    done = true;
                }
                (InteractKind::Switch, "lift", "lift") => {
                    // Nobody is left behind, and nobody stands in the door.
                    let [x, z, r] = site09::CAGE;
                    let mut here = sim.players.iter().filter(|p| p.connected && !p.dead);
                    if sim.lift < 0.0 && here.all(|p| (p.m.pos.x - x).abs() < r && (p.m.pos.z - z).abs() < r && p.m.pos.y < -2.0) {
                        shutter(sim, x, z + 4.0, false);
                        sim.lift = self.left;
                    }
                }
                (InteractKind::Gate, "blast", "blast") => {
                    shutter(sim, site09::EXIT[0], site09::EXIT[1] - 6.1, true);
                    done = true;
                }
                _ => {}
            }
        }
        if !self.on {
            return None;
        }
        let zone = self.zone();
        let inside = |p: Vector, room: f32| dist2(p, Vector::new(zone[0], 0.0, zone[1])) < zone[2] + room;
        match self.key() {
            // Whoever walks on without reading has arrived as well.
            "arrive" => {
                let [x, z, r] = maps::def(MapId::Pinefall).zones["village"];
                done |= sim.players.iter().any(|p| p.connected && p.alive() && dist2(p.m.pos, Vector::new(x, 0.0, z)) < r);
            }
            "crest" => done |= sim.players.iter().any(|p| p.connected && p.alive() && inside(p.m.pos, 0.0)),
            "lift" if sim.lift >= 0.0 => {
                sim.lift = (sim.lift - dt).max(0.0);
                self.left = sim.lift;
                let [x, z, _] = site09::CAGE;
                if sim.tick.is_multiple_of(TICK_HZ as u64) {
                    combat::make_noise(sim, NoiseKind::Engine, 0, Vector::new(x, -3.0, z), LIFT_NOISE);
                }
                if sim.lift <= 0.0 {
                    shutter(sim, x, z - 4.0, true);
                    sim.lift = -1.0;
                    done = true;
                }
            }
            "drive" => {
                let mut here = sim.players.iter().filter(|p| p.connected && !p.dead).peekable();
                let [x, z] = site09::EXIT;
                if here.peek().is_some() && here.all(|p| (p.m.pos.x - x).abs() < 4.5 && (p.m.pos.z - z).abs() < 6.0) {
                    return Some(Turn::Won);
                }
            }
            "cores" | "mine" => done = self.progress >= self.stages()[self.stage].goal,
            "pumps" => {
                // Nobody there, nothing pumped.
                let holder = sim.players.iter().find(|p| p.connected && p.alive() && inside(p.m.pos, HOLD_ROOM)).map(|p| p.pid);
                if let Some(by) = holder {
                    self.left -= dt;
                    if sim.tick.is_multiple_of(TICK_HZ as u64) {
                        combat::make_noise(sim, NoiseKind::Engine, by, Vector::new(zone[0], 1.0, zone[1]), PUMP_NOISE);
                    }
                }
                done = self.left <= 0.0;
            }
            "matriarch" => {
                self.drain(sim, dt);
                if sim.water == WATER_LOW {
                    done = self.fight(sim, enemies, EnemyKind::Matriarch, pinefall::NEST, pinefall::ARENA);
                }
            }
            "array" => done = self.fight(sim, enemies, EnemyKind::Abomination, site09::NEST, site09::ARENA),
            "cross" => {
                self.drain(sim, dt);
                // Everybody who still breathes, carried ones too. The dead wait for no one.
                let mut here = sim.players.iter().filter(|p| p.connected && !p.dead).peekable();
                if here.peek().is_some() && here.all(|p| inside(p.m.pos, TOGETHER)) {
                    return Some(Turn::Won);
                }
            }
            _ => {}
        }
        done.then(|| {
            self.enter(sim, self.stage + 1);
            Turn::Clear
        })
    }

    fn drain(&self, sim: &mut Sim, dt: f32) {
        sim.water = (sim.water - (WATER_HIGH - WATER_LOW) / DRAIN_SEC * dt).max(WATER_LOW);
    }

    /// Wakes it when somebody comes near, once per try. True when it is dead.
    fn fight(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, kind: EnemyKind, nest: [f32; 2], home: [f32; 3]) -> bool {
        if !self.guarded {
            let near = |p: &crate::sim::PlayerState| p.connected && p.alive() && (p.m.pos.x - home[0]).hypot(p.m.pos.z - home[1]) < home[2] + 7.0;
            if sim.players.iter().any(near) {
                self.guarded = enemies.wake(sim, kind, Vector::new(nest[0], 0.0, nest[1]), home).is_some();
            }
            return false;
        }
        enemies.boss_hp() < 0.0
    }

    pub fn snap(&self) -> MatchSnap {
        if !self.on {
            return MatchSnap::default();
        }
        let s = &self.stages()[self.stage];
        MatchSnap { stage: s.key.clone(), objective: s.objective.clone(), progress: self.progress, goal: s.goal, timer: if s.timer < 0.0 { -1.0 } else { self.left.max(0.0) }, ..Default::default() }
    }
}

/// F on a core with empty arms.
pub fn take_core(sim: &mut Sim, i: usize, k: usize) {
    let d = sim.drops.remove(k);
    sim.drops_changed = true;
    let p = &mut sim.players[i];
    (p.core, p.reload_t, p.mag_t) = (d.id, 0.0, 0.0);
    let by = p.pid;
    sim.events.push(GameEvent::Core { id: d.id, what: "take", by, p: d.pos.into() });
}

/// Lets go of it, where the squad can get at it again.
pub fn drop_core(sim: &mut Sim, i: usize) {
    let p = &mut sim.players[i];
    let id = std::mem::take(&mut p.core);
    if id == 0 {
        return;
    }
    let (by, at) = (p.pid, p.m.pos);
    let lost = sim.data.depth(sim.water, at) > WADE_DEEP || sim.data.edge(at.x, at.z) > sim.data.limit - 1.0;
    let home = sim.core_homes.iter().find(|h| h.0 == id).map_or([at.x, at.z], |h| h.1);
    sim.lay_core(id, if lost { home } else { [at.x, at.z] });
    sim.events.push(GameEvent::Core { id, what: "drop", by, p: at.into() });
}

/// Falling, being carried off or leaving ends it.
pub fn step(sim: &mut Sim) {
    for i in 0..sim.players.len() {
        let p = &sim.players[i];
        if p.core != 0 && (!p.connected || !p.alive() || p.held() || p.carrying != 0) {
            drop_core(sim, i);
        }
    }
}
