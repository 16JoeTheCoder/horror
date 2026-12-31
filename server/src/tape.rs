//! CS19: "The forest keeps a tape." The server keeps what happened, the clients keep what it sounded like. Only numbers here.
//! An echo that drives nothing is not played: each one is also a noise with nobody behind it (`source` 0).
use rapier3d::prelude::*;

use crate::enemies::EnemySystem;
use crate::protocol::TakeKind;
use crate::sim::Sim;

pub const LENGTH: usize = 32;

/// Something worth keeping.
#[derive(Debug, Clone, Copy)]
pub struct Take {
    pub kind: TakeKind,
    pub by: u32,
    pub char_id: u8,
    /// Wire slot, 0 = no gun.
    pub weapon: u8,
    pub at: Vector,
    pub tick: u64,
}

#[derive(Debug, Default)]
pub struct Tape {
    pub takes: std::collections::VecDeque<Take>,
    /// Seconds until the next echo may be played.
    pub quiet: f32,
}

/// A body in the jaws of something screams, microphone or not.
pub fn scream(_sim: &mut Sim, _i: usize) {}

/// Once per tick, after the traps: keeps what was heard, and lets something play it back now and then.
pub fn step(_sim: &mut Sim, _enemies: &EnemySystem, _dt: f32) {}
