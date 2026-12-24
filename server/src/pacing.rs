//! CS16: what a squad of a given size is measured by, how long a shift is, and the breath for running. `shared/pacing.ts` holds the
//! same table; `tests/pacing.rs` compares them.
use crate::constants::*;
use crate::protocol::ScalingProfile;

pub const SCALING: [ScalingProfile; 3] = [
    ScalingProfile { players: 1, stagger_mult: 0.6, power_drain_mult: 0.55, dual_key_window: 14.0, bulkhead_latch: 12.0, revive_time: 0.0, linger: [12.0, 18.0], handover_every: 0.0, isolation_dist: 14.0, crank_time: 4.0 },
    ScalingProfile { players: 2, stagger_mult: 0.75, power_drain_mult: 0.65, dual_key_window: 4.5, bulkhead_latch: 0.0, revive_time: 2.5, linger: [12.0, 18.0], handover_every: 180.0, isolation_dist: 14.0, crank_time: 4.0 },
    ScalingProfile { players: 3, stagger_mult: 1.0, power_drain_mult: 1.0, dual_key_window: 3.0, bulkhead_latch: 0.0, revive_time: 4.0, linger: [8.0, 14.0], handover_every: 150.0, isolation_dist: 18.0, crank_time: 6.0 },
];
pub fn scaling(players: usize) -> ScalingProfile {
    let n = players.clamp(1, MAX_PLAYERS);
    ScalingProfile { players: n as u8, ..SCALING[n.min(3) - 1] }
}

pub const SHIFT_STANDARD: f32 = 1200.0;
pub const SHIFT_QUICK: f32 = 600.0;
pub const OVERTIME_SEC: f32 = 180.0;
pub const HANDOVER_WARN: f32 = 15.0;
pub const DESK_LOCK_SEC: f32 = 10.0;
pub const DRILL_WARN: f32 = 60.0;
pub const DRILL_OPEN: f32 = 20.0;
pub const EXCUSE_SEC: f32 = 10.0;
/// How many lines and excuses `shared/pacing.ts` has.
pub const PA_LINES: u8 = 8;
pub const EXCUSES: u8 = 8;

/// One tick of running, or of not running. `tired` 0..STAMINA_MAX, `rest` = seconds until it comes back; it stands at STAMINA_DELAY
/// while somebody runs, and that is how the next tick knows. `spend`: how fast it goes, 1 = as designed. True = they may run now.
/// The client does the same in `Prediction.ts`.
pub fn run(tired: &mut f32, rest: &mut f32, wants: bool, spend: f32, dt: f32) -> bool {
    let running = *rest >= STAMINA_DELAY;
    let may = wants && *tired < if running { STAMINA_MAX } else { STAMINA_MAX - STAMINA_START };
    if may {
        *tired = (*tired + STAMINA_DRAIN * spend * dt).min(STAMINA_MAX);
        *rest = STAMINA_DELAY;
    } else if *rest > 0.0 {
        *rest = (*rest - dt).max(0.0);
    } else {
        *tired = (*tired - STAMINA_REGEN * dt).max(0.0);
    }
    may
}
