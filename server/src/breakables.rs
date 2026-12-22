//! Doors, windows, fuse boxes and floodlights: static colliders with hit points. A broken one lets
//! players, bullets, sight and monsters through on the very same tick, on both sides of the wire.
use rapier3d::prelude::*;

use crate::protocol::{BreakableKind, BreakableSnap, GameEvent};
use crate::sim::Sim;

pub fn hit_points(kind: BreakableKind) -> f32 {
    match kind {
        // Five swings of the pipe, nine seconds of a Crawler, three blows of the Brute.
        BreakableKind::Door => 90.0,
        BreakableKind::Window => 20.0,
        BreakableKind::Fusebox => 60.0,
        BreakableKind::Floodlight => 45.0,
    }
}

pub fn surface(kind: BreakableKind) -> &'static str {
    if kind == BreakableKind::Door { "wood" } else { "metal" }
}

#[derive(Debug, Clone)]
pub struct Breakable {
    pub id: u32,
    pub kind: BreakableKind,
    pub hp: f32,
    /// Powered: floodlights and fuse boxes.
    pub on: bool,
    /// None once it is broken.
    pub collider: Option<ColliderHandle>,
}

impl Breakable {
    /// `hp` goes out as a share of its full health.
    pub fn snap(&self) -> BreakableSnap {
        BreakableSnap { id: self.id, hp: (self.hp / hit_points(self.kind)).max(0.0), on: self.on && self.hp > 0.0 }
    }
}

pub fn index_of(sim: &Sim, c: ColliderHandle) -> Option<usize> {
    sim.breakables.iter().position(|b| b.collider == Some(c))
}

pub fn damage(sim: &mut Sim, k: usize, dmg: f32, at: Vector, impulse: Vector) {
    let b = &mut sim.breakables[k];
    let Some(c) = b.collider else { return };
    b.hp -= dmg;
    let (id, broken) = (b.id, b.hp <= 0.0);
    if broken {
        b.hp = 0.0;
        b.collider = None;
        sim.phys.remove_collider(c);
    }
    sim.breakables_changed = true;
    sim.events.push(GameEvent::BreakableHit { id, p: at.into(), impulse: impulse.into(), broken });
}
