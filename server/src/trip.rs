//! Clumsiness with a cause: whoever runs backwards with the sprint key held goes down over a corpse, a limb or a crate,
//! never over nothing. 1.1 s on the ground. Corpses and limbs are ragdolls on the clients, so they count where the server
//! saw them fall; crates are the server's own.
use rapier3d::prelude::*;

use crate::constants::*;
use crate::enemies::{dist2, huntable};
use crate::noise::{NoiseEvent, NoiseKind};
use crate::protocol::GameEvent;
use crate::sim::Sim;

/// How long somebody lies there, and how long until they can fall again.
pub const TRIP_SEC: f32 = 1.1;
const AGAIN: f32 = 5.0;
/// Slower than this is a careful step back.
const SPEED: f32 = 0.7 * WALK_SPEED;
/// How far the fall is heard, metres.
const THUD: f32 = 9.0;
/// Clients keep about this many bodies and pieces, for about this long.
const KEEP: usize = 24;
const LIFE: f32 = 45.0;

#[derive(Debug, Clone, Copy)]
pub struct Litter {
    pub what: &'static str,
    pub pos: Vector,
    pub age: f32,
}

/// Remembers what fell this tick. `at` finds a monster by id. Call before the events go out.
pub fn watch(sim: &mut Sim, at: impl Fn(u32) -> Option<Vector>, dt: f32) {
    for l in &mut sim.litter {
        l.age += dt;
    }
    let fell: Vec<Litter> = sim
        .events
        .iter()
        .filter_map(|e| {
            let (what, pos) = match e {
                GameEvent::EnemyDied { p, .. } => ("corpse", Vector::from(*p)),
                GameEvent::EnemySever { id, .. } => ("limb", at(*id)?),
                GameEvent::LimbSever { target, .. } => ("limb", sim.players.iter().find(|p| p.pid == *target)?.m.pos),
                _ => return None,
            };
            Some(Litter { what, pos, age: 0.0 })
        })
        .collect();
    sim.litter.extend(fell);
    sim.litter.retain(|l| l.age < LIFE);
    let over = sim.litter.len().saturating_sub(KEEP);
    sim.litter.drain(..over);
}

/// What lies right behind a body moving along `dir`, and how near its middle has to come.
fn underfoot(sim: &Sim, pid: u32, from: Vector, dir: Vector) -> Option<(&'static str, Vector)> {
    let near = |p: Vector, r: f32| {
        let d = Vector::new(p.x - from.x, 0.0, p.z - from.z);
        let ahead = d.dot(dir);
        // In the way, not beside it and not already behind.
        ahead > 0.0 && ahead < r && (d - dir * ahead).length() < r * 0.8 && (p.y - from.y).abs() < 0.9
    };
    let lying = sim.litter.iter().filter(|l| near(l.pos, if l.what == "corpse" { 0.65 } else { 0.4 })).map(|l| (l.what, l.pos));
    let dead = sim.players.iter().filter(|p| p.pid != pid && p.dead && p.carried_by == 0 && near(p.m.pos, 0.65)).map(|p| ("corpse", p.m.pos));
    let crates = sim.props.iter().zip(&sim.data.props).filter_map(|(h, init)| {
        let p = sim.phys.bodies[*h].translation();
        // A stack is a wall. Knee-high things are what people fall over.
        let low = p.y - from.y < 0.7;
        (low && near(Vector::new(p.x, from.y, p.z), init.half[0].max(init.half[2]) + CAPSULE_RADIUS + 0.12)).then_some(("crate", p))
    });
    lying.chain(dead).chain(crates).next()
}

pub fn step(sim: &mut Sim, dt: f32) {
    for i in 0..sim.players.len() {
        let p = &mut sim.players[i];
        p.trip_t = (p.trip_t - dt).max(0.0);
        p.trip_cd = (p.trip_cd - dt).max(0.0);
        let flat = Vector::new(p.m.vel.x, 0.0, p.m.vel.z);
        let back = p.input.sprint && p.input.move_z < -0.5 && p.m.grounded && p.m.roll_t <= 0.0 && !p.m.crouched();
        if !back || p.trip_cd > 0.0 || !huntable(p) || p.held() || p.carrying != 0 || p.input.ads {
            continue;
        }
        let (pid, from, moved) = (p.pid, p.m.pos, dist2(p.m.pos, p.trip_from));
        p.trip_from = from;
        // A crate stops the body before it can fall over it: what counts is the speed it wanted, once it was running.
        let running = moved > SPEED * dt || flat.length() > SPEED;
        let (sin, cos) = p.m.yaw.sin_cos();
        let (x, z) = (p.input.move_x, p.input.move_z);
        let dir = Vector::new(-cos * x + sin * z, 0.0, sin * x + cos * z).normalize_or_zero();
        let Some((over, at)) = running.then(|| underfoot(sim, pid, from, dir)).flatten() else { continue };
        let p = &mut sim.players[i];
        (p.trip_t, p.trip_cd, p.reload_t, p.mag_t, p.reviving) = (TRIP_SEC, TRIP_SEC + AGAIN, 0.0, 0.0, false);
        p.m.vel = dir * 2.0;
        sim.events.push(GameEvent::Trip { target: pid, over, p: at.into() });
        let tick = sim.tick;
        sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Fall, source: pid, pos: from.into(), radius: THUD });
    }
}
