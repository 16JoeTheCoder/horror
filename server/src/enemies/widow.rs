//! CS19: the Widowmaker. It stands between the trunks and is a tree. It moves when somebody is loud, and only then.
use super::*;

impl EnemySystem {
    /// Its whole mind. The shared states are not for it.
    pub(super) fn step_widow(&mut self, _sim: &mut Sim, _e: &mut Enemy, _dt: f32) {}
}
