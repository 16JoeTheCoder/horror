//! CS19: what each host does when somebody fires. The word is in `game_design.json` ("gun"), the behaviour is here.
use super::*;
use crate::design::GunReaction;

/// How long a charge keeps its speed, and how much faster it is.
const CHARGE_SEC: f32 = 4.0;
const CHARGE_SPEED: f32 = 1.45;
/// A Crawler lies flat for this long, then runs this much faster.
pub(super) const FREEZE_SEC: f32 = 3.0;
const FRENZY_SEC: f32 = 4.0;
const FRENZY_SPEED: f32 = 1.5;
/// A Lurker leaves for this long and comes back from behind.
const CIRCLE_SEC: [f32; 2] = [8.0, 14.0];
/// A Mimic or Hollow waits this long before the shot answers itself.
const ANSWER_SEC: [f32; 2] = [20.0, 50.0];

/// Only the first shot of a fight surprises it: this long until another can, or a rifle would freeze or drive it for good.
const AGAIN_SEC: f32 = 25.0;

/// What a host remembers about the last gunshots. Not on the wire.
#[derive(Debug, Clone, Copy)]
pub struct State {
    /// Seconds of extra pace left (a charge, or a Crawler's run after its freeze).
    pub haste: f32,
    /// Seconds until a shot can surprise it again.
    pub again: f32,
    /// Lurker: seconds until it comes back, and whom behind.
    pub circle: f32,
    pub circle_by: u32,
    /// Mimic/Hollow: seconds until it answers, then `answer_due` until the tape plays it.
    pub answer: f32,
    pub answer_due: bool,
    /// Where it was waiting the last time it stood still: echoes come from there, not from a walking body.
    pub wait_at: Vector,
    /// Already waiting there, so a body that moves does not drag the place with it.
    pub(crate) waiting: bool,
}

impl Default for State {
    fn default() -> Self {
        State { haste: 0.0, again: 0.0, circle: 0.0, circle_by: 0, answer: 0.0, answer_due: false, wait_at: Vector::ZERO, waiting: false }
    }
}

/// How much faster this host walks right now because of a gunshot.
pub(super) fn speed(e: &Enemy) -> f32 {
    if e.react.haste <= 0.0 {
        return 1.0;
    }
    match e.def.gun {
        GunReaction::Freeze => FRENZY_SPEED,
        GunReaction::Charge => CHARGE_SPEED,
        _ => 1.0,
    }
}

/// Called from `sense` with the loudest thing it has heard, if that was a shot. True = it has decided for itself.
pub(super) fn shot(sim: &mut Sim, e: &mut Enemy, n: &NoiseEvent, shrieks: &mut Vec<(u32, Vector, f32, u32)>) -> bool {
    // Already hunting or striking, or it has done this a moment ago: a shot is a noise like any other.
    let calm = matches!(e.state, S::Idle | S::Stalk);
    if e.def.gun != GunReaction::Answer && (!calm || e.react.again > 0.0) {
        return false;
    }
    let at = Vector::from(n.pos);
    if !matches!(e.def.gun, GunReaction::Ignore | GunReaction::Step | GunReaction::Answer) {
        e.react.again = AGAIN_SEC;
    }
    match e.def.gun {
        GunReaction::Ignore | GunReaction::Step => false,
        GunReaction::Charge => {
            // Straight at the sound, and faster than it has ever come.
            if n.source == 0 {
                e.hunt(0, at, 0.0);
                e.wander_t = 20.0;
            } else {
                e.hunt(n.source, at, SCENT);
            }
            e.react.haste = CHARGE_SEC;
            alert(sim, e, shrieks);
            if e.state == S::Stalk {
                e.set(S::Idle);
            }
            true
        }
        GunReaction::Circle => {
            e.target = n.source;
            e.flee_from = at;
            e.set(S::Flee);
            e.react.circle = sim.rng.range(CIRCLE_SEC[0], CIRCLE_SEC[1]);
            e.react.circle_by = n.source;
            true
        }
        GunReaction::Answer => {
            if n.source == 0 || !calm {
                return false;
            }
            // It does not move for the sound. A while later the tape speaks; more shots do not put that off.
            if e.react.answer <= 0.0 && !e.react.answer_due {
                e.react.answer = sim.rng.range(ANSWER_SEC[0], ANSWER_SEC[1]);
            }
            true
        }
        GunReaction::Freeze => {
            if n.source == 0 {
                e.hunt(0, at, 0.0);
                e.wander_t = 20.0;
            } else {
                e.hunt(n.source, at, SCENT);
            }
            e.react.haste = FREEZE_SEC + FRENZY_SEC;
            e.vel = Vector::ZERO;
            e.set(S::Stagger);
            e.state_t = 0.4 - FREEZE_SEC;
            true
        }
    }
}

impl EnemySystem {
    /// Runs on state the enemy keeps: charge pace, a Lurker's trip round the back, a Mimic's answer, a Crawler's flat seconds.
    pub(super) fn react_tick(&mut self, sim: &mut Sim, e: &mut Enemy, dt: f32) {
        if e.state == S::Dead || e.disguised {
            return;
        }
        e.react.haste = (e.react.haste - dt).max(0.0);
        e.react.again = (e.react.again - dt).max(0.0);
        if matches!(e.state, S::Idle | S::Stalk) {
            if !e.react.waiting {
                e.react.wait_at = e.pos;
                e.react.waiting = true;
            }
        } else {
            e.react.waiting = false;
        }
        if e.react.circle > 0.0 {
            e.react.circle -= dt;
            if e.react.circle <= 0.0 {
                e.react.circle = 0.0;
                let by = e.react.circle_by;
                e.react.circle_by = 0;
                if by != 0 && !self.circle_back(sim, e, by) {
                    e.react.circle = 0.2;
                    e.react.circle_by = by;
                }
            }
        }
        if e.react.answer > 0.0 {
            e.react.answer -= dt;
            if e.react.answer <= 0.0 {
                e.react.answer = 0.0;
                e.react.answer_due = true;
            }
        }
        if e.react.answer_due && e.kind != EnemyKind::Widowmaker && crate::tape::play_answer(sim, e.id, e.react.wait_at) {
            e.react.answer_due = false;
        }
    }

    /// A Lurker that left at a shot comes back behind whoever fired it, out of sight.
    fn circle_back(&mut self, sim: &mut Sim, e: &mut Enemy, by: u32) -> bool {
        let Some(p) = sim.players.iter().find(|p| p.pid == by && huntable(p)) else { return true };
        let (at, yaw) = (p.m.pos, p.m.yaw);
        let size = Nav::size_of(e.def.radius);
        let mut spot = None;
        for k in 0..16 {
            let (a, r) = (yaw + std::f32::consts::PI + (k as f32 / 8.0 - 0.5) * 1.6, 13.0 + (k % 4) as f32 * 2.0);
            let (x, z) = (at.x + a.sin() * r, at.z + a.cos() * r);
            if sim.data.edge(x, z) > sim.data.limit - 2.0 || sim.data.indoors_at(x, z) {
                continue;
            }
            let Some([x, z]) = self.nav.nearest([x, z], size) else { continue };
            let to = Vector::new(x, sim.data.height_at(x, z), z);
            let body = to + Vector::Y * 1.0;
            let seen = sim.players.iter().filter(|q| huntable(q)).any(|q| dist2(q.m.pos, to) < 30.0 && watched_by(q, body, 0.35) && sees(sim, q.eye(), body));
            if dist2(to, at) > 6.0 && !seen {
                spot = Some(to);
                break;
            }
        }
        let Some(to) = spot else { return false };
        (e.pos, e.was, e.vel) = (to, flat(to), Vector::ZERO);
        e.hunt(by, at, SCENT);
        e.set(S::Stalk);
        true
    }
}
