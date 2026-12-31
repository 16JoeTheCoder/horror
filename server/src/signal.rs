//! Stand-in while lane 3a works on the real one.
use crate::enemies::EnemySystem;
use crate::sim::Sim;
#[derive(Debug, Default)]
pub struct Signals {}
impl Signals {
    pub fn tick(&mut self, _sim: &mut Sim, _enemies: &mut EnemySystem, _haunted: bool, _dt: f32) {}
}
