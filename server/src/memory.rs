//! What this match has taught them. The loudest is hunted, whoever hides too often is looked for in lockers, and flares
//! are trodden out. And, twice a match at the very most, a rule everybody trusts does not hold.
use std::collections::BTreeMap;

use rapier3d::prelude::Vector;

use crate::blame::{self, Stamp};
use crate::constants::DT;
use crate::director::Director;
use crate::enemies::{dist2, huntable};
use crate::protocol::{GameEvent, InteractKind, MapId};
use crate::sim::Sim;

/// Seconds of shouting at full voice before anybody is known for it, and how much more than the next one.
const KNOWN: f32 = 6.0;
const CLEARLY: f32 = 1.4;
/// Much likelier to be the one they come for.
pub const LOUD: f32 = 3.0;
/// From these counts on they look in lockers, and tread on flares.
pub const HIDES: u32 = 3;
pub const FLARES: u32 = 3;
/// Below this a voice teaches nothing.
const WHISPER: u8 = 45;

const BREAKS: u8 = 2;
/// Chance that something just repaired fails again, and when.
const FAILS: f32 = 0.35;
const AFTER: [f32; 2] = [15.0, 35.0];
/// Somebody watches a screen, or sits by the fire, this near; how long, and the chance each time.
const SCREEN: f32 = 6.0;
const FIRE: f32 = 7.0;
const EVERY: f32 = 12.0;
const CHANCE: f32 = 0.12;
/// Seconds the fire keeps nothing away.
const LOW: f32 = 14.0;

#[derive(Debug, Clone, Default)]
pub struct Memory {
    pub loud: BTreeMap<u32, f32>,
    pub hides: u32,
    pub flares: u32,
    /// Rules broken so far.
    pub breaks: u8,
    /// Seconds until the lights fail again, and the one who had repaired them.
    trip: Option<(f32, u32)>,
    look_t: f32,
    /// Seconds the campfire protects nobody. See `dread.rs`.
    pub fire_low: f32,
}

impl Memory {
    /// Heard of all of them the most, and by far.
    pub fn loudest(&self) -> Option<u32> {
        let mut v: Vec<(f32, u32)> = self.loud.iter().map(|(p, s)| (*s, *p)).collect();
        v.sort_by(|a, b| b.0.total_cmp(&a.0));
        let next = v.get(1).map_or(0.0, |n| n.0);
        v.first().filter(|f| f.0 > KNOWN && f.0 > next * CLEARLY).map(|f| f.1)
    }
    pub fn weight(&self, pid: u32) -> f32 {
        if self.loudest() == Some(pid) { LOUD } else { 1.0 }
    }
}

fn broken(sim: &mut Sim, what: &'static str, target: u32, at: Vector) {
    sim.memory.breaks += 1;
    let stamp = match what {
        "breaker" => Stamp::BreakerTripped,
        "fire" => Stamp::FireWentLow,
        _ => Stamp::CameraLied,
    };
    blame::note(sim, stamp, 0, target, at, 0.0);
    sim.events.push(GameEvent::Sabotage { what, target, p: at.into() });
}

/// Once per tick, before the events go out.
pub fn step(sim: &mut Sim, director: &mut Director) {
    for p in sim.players.iter().filter(|p| p.connected && p.alive() && p.voice_level > WHISPER) {
        *sim.memory.loud.entry(p.pid).or_default() += p.voice_level as f32 / 255.0 * DT;
    }
    sim.memory.fire_low = (sim.memory.fire_low - DT).max(0.0);
    let repaired = sim.events.iter().find_map(|e| match e {
        GameEvent::Interact { by, what: InteractKind::FuseSlot | InteractKind::Switch, key, .. } if *by != 0 && matches!(key.as_str(), "generator" | "floodlights" | "core_b") => Some(*by),
        _ => None,
    });
    if let Some(by) = repaired
        && sim.memory.trip.is_none()
        && sim.memory.breaks < BREAKS
        && sim.rng.f() < FAILS
    {
        sim.memory.trip = Some((sim.rng.range(AFTER[0], AFTER[1]), by));
    }
    if let Some((t, by)) = sim.memory.trip.as_mut().map(|t| {
        t.0 -= DT;
        *t
    }) && t <= 0.0
    {
        sim.memory.trip = None;
        // Lights that are out already teach nobody anything.
        if director.on && director.blackout_t <= 0.0 && sim.memory.breaks < BREAKS {
            let at = sim.players.iter().find(|p| p.pid == by).map_or(Vector::ZERO, |p| p.m.pos);
            director.blackout(sim);
            broken(sim, "breaker", 0, at);
        }
    }
    sim.memory.look_t += DT;
    if sim.memory.look_t < EVERY || !director.on {
        return;
    }
    sim.memory.look_t = 0.0;
    if sim.memory.breaks >= BREAKS || sim.rng.f() >= CHANCE {
        return;
    }
    let near = |key: &str, r: f32| {
        let at: Vec<Vector> = sim.data.landmarks.iter().filter(|l| l.key.starts_with(key)).map(|l| l.p.into()).collect();
        sim.players.iter().filter(|p| huntable(p)).find_map(|p| at.iter().find(|a| dist2(**a, p.m.pos) < r).map(|a| (p.pid, *a)))
    };
    if let Some((pid, at)) = near("screen_", SCREEN) {
        broken(sim, "screen", pid, at);
    } else if sim.data.map == MapId::Endless
        && let Some((_, at)) = near("campfire", FIRE)
    {
        sim.memory.fire_low = LOW;
        broken(sim, "fire", 0, at);
    }
}
