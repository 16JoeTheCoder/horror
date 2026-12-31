//! CS19: what each host does when somebody fires. The word is in `game_design.json` ("gun"), the behaviour is here.
use super::*;

/// Called from `sense` with the loudest thing it has heard, if that was a shot. True = it has decided for itself.
pub(super) fn shot(_sim: &mut Sim, _e: &mut Enemy, _n: &NoiseEvent) -> bool {
    false
}
