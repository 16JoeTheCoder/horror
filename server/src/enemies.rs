//! v0.2 monster hook. Runs once per playing tick, after players and projectiles move and all
//! noise is pushed, before the snapshot is built. v0.1 intentionally spawns nothing.
use crate::sim::Sim;

#[derive(Debug, Default)]
pub struct EnemySystem {
    pub ticks: u64,
}

impl EnemySystem {
    /// v0.2: perceive (`sim.noise.loudest_at(pos)`), steer, move with `sim.phys`,
    /// attack with `combat::damage`.
    pub fn tick(&mut self, _sim: &mut Sim, _dt: f32) {
        self.ticks += 1;
    }
}
