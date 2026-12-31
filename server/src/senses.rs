//! CS19: what a person standing there would know. The only place where companions meet the world: `companion.rs` never sees a
//! list of monsters, it is handed percepts.
use rapier3d::prelude::*;

use crate::enemies::EnemySystem;
use crate::sim::Sim;

/// What somebody takes a thing for, which is not always what it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Seems {
    /// This player, as far as anybody can tell. A Mimic and the Hollow are taken for one too.
    Friend(u32),
    /// Nothing human.
    Wrong,
    Stranger,
    Shot,
    Scream,
    Voice,
    Noise,
}

#[derive(Debug, Clone, Copy)]
pub struct Percept {
    pub what: Seems,
    /// Where they think it is. For a sound: a rough place, rougher the farther it was.
    pub at: Vector,
    /// 0..1
    pub sure: f32,
}

/// Everything player `i` can make out right now.
pub fn scan(_sim: &mut Sim, _enemies: &EnemySystem, _i: usize) -> Vec<Percept> {
    vec![]
}
