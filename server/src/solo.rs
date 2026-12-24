//! Nobody comes for somebody who is alone: there is one needle for each stage and each night. It throws back what stands near and
//! wants to be held down while the clock runs.
use crate::combat::fallen;
use crate::constants::*;
use crate::pacing;
use crate::protocol::GameEvent;
use crate::sim::Sim;
use crate::tune::{self, T};

/// Whoever stands nearer than this lets go and runs, for this long.
pub const REPEL: [f32; 2] = [12.0, 6.0];

/// Measures everything by the number of people who are here. True = something changed.
pub fn measure(sim: &mut Sim) -> bool {
    let n = sim.players.iter().filter(|p| p.connected).count().max(1);
    if sim.scaling.players as usize == n {
        return false;
    }
    let was = sim.scaling.players;
    sim.scaling = pacing::scaling(n);
    if n == 1 && was > 1 && !sim.injected {
        grant(sim);
    } else if n > 1 {
        sim.players.iter_mut().for_each(|p| (p.injector, p.needle) = (0, 0.0));
    }
    true
}

/// A new stage, a new night.
pub fn grant(sim: &mut Sim) {
    sim.injected = false;
    let n = (sim.scaling.players == 1) as u8;
    sim.players.iter_mut().filter(|p| p.connected).for_each(|p| p.injector = n);
}

/// Can this one still get up without anybody?
pub fn hopes(sim: &Sim, i: usize) -> bool {
    let p = &sim.players[i];
    p.connected && p.downed && p.injector > 0 && sim.scaling.players == 1
}

/// Called when somebody goes down.
pub fn fell(sim: &mut Sim, i: usize) {
    if !hopes(sim, i) {
        return;
    }
    let p = &mut sim.players[i];
    (p.bleedout, p.needle) = (tune::get(T::InjectTime), 0.0);
    let (target, at) = (p.pid, p.m.pos);
    sim.repel = Some((at, REPEL[0], REPEL[1]));
    sim.events.push(GameEvent::Injector { target, what: "start" });
}

pub fn step(sim: &mut Sim, dt: f32) {
    for i in 0..sim.players.len() {
        if !fallen(sim, i) || !hopes(sim, i) {
            sim.players[i].needle = 0.0;
            continue;
        }
        let p = &mut sim.players[i];
        p.needle = if p.input.revive { p.needle + dt } else { 0.0 };
        if p.needle < INJECT_SEC - 1e-4 {
            continue;
        }
        (p.downed, p.hp, p.bleedout, p.revive, p.needle) = (false, tune::get(T::InjectHp), 0.0, 0.0, 0.0);
        p.injector -= 1;
        sim.injected = true;
        let target = p.pid;
        sim.events.push(GameEvent::Injector { target, what: "saved" });
    }
}
