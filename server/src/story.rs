//! Chapter 1 as a row of stages. A stage ends when its thing is done, brings the dead back beside the living, and moves
//! the place where people return to. Wiped, a stage starts again; what was seated in the pumps stays seated.
use rapier3d::prelude::Vector;

use crate::combat;
use crate::constants::*;
use crate::design::{DESIGN, StageDef};
use crate::director::Loot;
use crate::enemies::{EnemySystem, dist2};
use crate::maps::{self, pinefall};
use crate::noise::NoiseKind;
use crate::protocol::{EnemyKind, GameEvent, InteractKind, MapId, MatchSnap};
use crate::sim::Sim;

/// Seconds the water takes to leave.
const DRAIN_SEC: f32 = 20.0;
/// The pumps are heard this far, once a second.
const PUMP_NOISE: f32 = 70.0;
/// A little more room than the zone itself, for those who defend it from outside.
const HOLD_ROOM: f32 = 5.0;
/// Who counts as gathered for the crossing.
const TOGETHER: f32 = 4.0;
/// Guards of the causeway until the Matriarch takes over (CS09).
const GUARDS: usize = 3;

/// Bell: how long until the rope answers again, and what it does.
pub const BELL_AGAIN: f32 = 25.0;
pub const BELL_FEAR: f32 = 60.0;
pub const BELL_SEC: f32 = 20.0;
const BELL_NOISE: f32 = 600.0;

/// Where people come back in each stage.
const BACK: [[f32; 2]; 6] = [[-92.0, 84.0], [-92.0, 84.0], [-42.0, 65.0], [-56.0, -8.0], [-56.0, -8.0], [-58.0, -51.0]];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Turn {
    Clear,
    Won,
}

#[derive(Debug, Default)]
pub struct Story {
    pub on: bool,
    pub stage: usize,
    pub progress: u32,
    /// Seconds left in a timed stage.
    pub left: f32,
    bell_t: f32,
    guarded: bool,
}

fn stages() -> &'static [StageDef] {
    &DESIGN.stages["story1"]
}
fn id_of(sim: &Sim, kind: InteractKind, key: &str) -> Option<u32> {
    sim.data.interacts.iter().find(|t| t.kind == kind && t.key == key).map(|t| t.id)
}

impl Story {
    /// The first stage, on a map that has one.
    pub fn start(&mut self, sim: &mut Sim) {
        *self = Story { on: sim.data.map == MapId::Pinefall, ..Default::default() };
        if !self.on {
            return;
        }
        for home in pinefall::CORES {
            sim.next_drop += 1;
            let id = sim.next_drop;
            sim.lay_core(id, home);
            sim.core_homes.push((id, home));
        }
        // Rusted fast until there is a reason to turn it.
        sim.used.extend(id_of(sim, InteractKind::Gate, "sluice"));
        self.enter(sim, 0);
    }

    fn enter(&mut self, sim: &mut Sim, stage: usize) {
        self.stage = stage;
        self.progress = 0;
        self.left = stages()[stage].timer;
        sim.back = Some(BACK[stage]);
        if stages()[stage].key == "sluice"
            && let Some(id) = id_of(sim, InteractKind::Gate, "sluice")
        {
            sim.used.remove(&id);
            sim.used_changed = true;
        }
    }

    /// Dev: on to the next stage, as if this one were done.
    pub fn skip(&mut self, sim: &mut Sim) {
        if self.on && self.stage + 1 < stages().len() {
            self.enter(sim, self.stage + 1);
        }
    }

    pub fn key(&self) -> &'static str {
        if self.on { &stages()[self.stage].key } else { "" }
    }
    /// What the director may spend, 1 = as in the open.
    pub fn intensity(&self) -> f32 {
        if self.on { 0.3 + stages()[self.stage].intensity } else { 1.0 }
    }

    /// After a wipe. Cores nobody seated go back to where they were found.
    pub fn restart(&mut self, sim: &mut Sim) {
        if !self.on {
            return;
        }
        let seated = self.progress;
        self.enter(sim, self.stage);
        self.guarded = false;
        if self.key() == "cores" {
            self.progress = seated;
        }
        sim.drops.retain(|d| d.what != Loot::Core);
        sim.players.iter_mut().for_each(|p| p.core = 0);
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
                (InteractKind::FuseSlot, "core_a" | "core_b", _) => self.progress += 1,
                _ => {}
            }
        }
        if !self.on {
            return None;
        }
        let zone = maps::def(MapId::Pinefall).zones[&stages()[self.stage].zone];
        let inside = |p: Vector, room: f32| dist2(p, Vector::new(zone[0], 0.0, zone[1])) < zone[2] + room;
        match self.key() {
            // Whoever walks on without reading has arrived as well.
            "arrive" => {
                let [x, z, r] = maps::def(MapId::Pinefall).zones["village"];
                done |= sim.players.iter().any(|p| p.connected && p.alive() && dist2(p.m.pos, Vector::new(x, 0.0, z)) < r);
            }
            "cores" => done = self.progress >= stages()[self.stage].goal,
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
            "cross" => {
                sim.water = (sim.water - (WATER_HIGH - WATER_LOW) / DRAIN_SEC * dt).max(WATER_LOW);
                if sim.water == WATER_LOW && !self.guarded {
                    self.guarded = true;
                    let [_, _, a, b] = pinefall::CAUSEWAY;
                    for k in 0..GUARDS {
                        let t = k as f32 / (GUARDS - 1) as f32;
                        let at = Vector::new(a[0] + (b[0] - a[0]) * t, 0.0, a[2] + (b[2] - a[2]) * t);
                        enemies.spawn(sim, EnemyKind::Brute, at);
                    }
                }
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

    pub fn snap(&self) -> MatchSnap {
        if !self.on {
            return MatchSnap::default();
        }
        let s = &stages()[self.stage];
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
