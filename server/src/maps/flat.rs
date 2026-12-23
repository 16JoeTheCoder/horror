//! The proving ground: 280 m, a level yard with a slalom and a wall, hills and woods around it. Reached with a dev
//! action only. Driving is learnt and measured here, and so is what a map this size costs.
use super::*;

/// The slalom runs along +Z from here, one post every `GAP` metres.
pub const POSTS: [f32; 2] = [20.0, -40.0];
pub const GAP: f32 = 12.0;
/// A wall across the yard, for driving into.
pub const WALL_Z: f32 = 60.0;

pub fn build(seed: u32) -> WorldData {
    let mut rng = Rng::new(seed ^ 0xF1A7);
    let mut w = terrain(MapId::Flat, &mut rng);
    w.seed = seed;
    w.fire([-30.0, 0.0, 0.0]);
    w.spawns = ring(&w, 0.0, 0.0, 5.0);
    for i in 0..8 {
        w.solid_box([POSTS[0], 0.9, POSTS[1] + i as f32 * GAP], [0.15, 0.9, 0.15], 0.0);
    }
    w.solid_box([0.0, 1.2, WALL_Z], [8.0, 1.2, 0.3], 0.0);
    w.carts = vec![([0.0, 0.0, 12.0], 0.0), ([-12.0, 0.0, 12.0], 0.0)];
    forest(&mut w, &mut rng, 60, 700);
    w
}
