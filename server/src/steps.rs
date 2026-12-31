//! Whoever walks is heard next door, whoever runs in the whole wing, and whoever has run is heard getting their breath back.
use crate::combat::make_noise;
use crate::constants::*;
use crate::noise::NoiseKind;
use crate::sim::{PlayerState, Sim};
use crate::tune::{self, T};

/// Ticks between two steps that count.
const EVERY: u64 = 10;
const MOVING: f32 = 0.6;

/// How far this one is heard by the feet and the lungs, 0 = not at all.
pub fn loudness(p: &PlayerState) -> f32 {
    if !p.connected || !p.alive() || p.held() {
        return 0.0;
    }
    let moving = p.m.grounded && p.m.vel.x.hypot(p.m.vel.z) > MOVING;
    let feet = if p.m.roll_t > 0.0 { tune::get(T::StepRoll) } else if !moving || p.m.crouched() { 0.0 } else if p.running() { tune::get(T::StepRun) } else { tune::get(T::StepWalk) };
    let lungs = if STAMINA_MAX - p.m.tired < PANT_BELOW && !p.holding() { tune::get(T::StepPant) } else { 0.0 };
    feet.max(lungs)
}

pub fn step(sim: &mut Sim) {
    for i in 0..sim.players.len() {
        let p = &sim.players[i];
        if !(sim.tick + p.pid as u64).is_multiple_of(EVERY) {
            continue;
        }
        let (r, pid, at) = (loudness(p), p.pid, p.m.pos);
        if r > 0.0 {
            make_noise(sim, NoiseKind::Step, pid, at, r);
        }
    }
}
