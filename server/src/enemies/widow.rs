//! CS19: the Widowmaker. It stands between the trunks and is a tree. It moves when somebody is loud, and only then.
use super::*;
use crate::protocol::{ArchetypeId, MapId, TakeKind, ThrowKind};

/// Length of one step on the wire: `Chase` for this long, then a tree again.
const STEP_SEC: f32 = 0.35;
/// Nearest it will step to somebody without grabbing them.
const MIN_GAP: f32 = 1.8;
/// From this near, and in this cone, a lens on it holds it still.
const SEEN_RANGE: f32 = 30.0;
const SEEN_CONE: f32 = 0.55;
/// Where it appears: this far from the squad, never nearer to anybody than the second, and between trunks.
const FROM_SQUAD: [f32; 2] = [24.0, 40.0];
const FROM_PERSON: f32 = 20.0;
const TRUNKS_IN: f32 = 7.0;
/// Steps owed at most, so a whole magazine does not cross the map in one go.
const OWED_MOST: u8 = 9;

/// What it remembers of the loud things it heard. Not on the wire.
#[derive(Debug, Clone, Copy, Default)]
pub struct Mind {
    /// Steps still owed: three a shot, two a scream, one a run or a shout.
    pub owed: u8,
    from: Vector,
    to: Vector,
}

/// Only where there are woods: not in St. Jude's yards, not in Sector-9.
pub fn woods(sim: &Sim) -> bool {
    !sim.data.trees.is_empty()
        && DESIGN.archetypes.get(&ArchetypeId::Widowmaker).is_some_and(|d| d.woods)
        && !matches!(sim.data.map, MapId::StJude | MapId::RedlineSector9)
}

fn burning(sim: &Sim) -> Vec<Vector> {
    let mut out: Vec<Vector> = sim.data.landmarks.iter().filter(|l| l.key == "campfire" && sim.memory.fire_low <= 0.0).map(|l| Vector::from(l.p)).collect();
    out.extend(sim.thrown.iter().filter(|t| t.kind == ThrowKind::Flare && t.fuse > 0.0).map(|t| t.pos));
    out
}

fn fire_near(sim: &Sim, at: Vector) -> bool {
    let r = tune::get(T::WidowFire);
    r > 0.0 && burning(sim).iter().any(|f| dist2(*f, at) < r)
}

/// A lens on it from near: it does not move while somebody watches.
fn observed(sim: &Sim, e: &Enemy) -> bool {
    let body = e.pos + Vector::Y * (e.def.height * 0.55);
    sim.players.iter().filter(|p| huntable(p)).any(|p| dist2(p.m.pos, e.pos) < SEEN_RANGE && watched_by(p, body, SEEN_CONE) && sees(sim, p.eye(), body))
}

fn screamed(sim: &Sim, n: &NoiseEvent) -> bool {
    sim.tape.takes.iter().rev().any(|t| t.kind == TakeKind::Scream && t.tick == n.tick && t.by == n.source)
}

/// How many steps a noise is worth.
fn steps_of(sim: &Sim, n: &NoiseEvent) -> u32 {
    match n.kind {
        NoiseKind::Gunshot => 3,
        NoiseKind::Voice => if screamed(sim, n) { 2 } else { 1 },
        NoiseKind::Step if n.radius >= tune::get(T::StepRun) - 0.5 => 1,
        _ => 0,
    }
}

impl EnemySystem {
    /// Its whole mind. The shared states are not for it.
    pub(super) fn step_widow(&mut self, sim: &mut Sim, e: &mut Enemy, dt: f32) {
        if e.state == S::Dead {
            return;
        }
        e.vel = Vector::ZERO;
        // It hates fire: nearer than `widow.fire` to the camp fire or a burning flare it goes.
        if fire_near(sim, e.pos) {
            if !self.widow_leave(sim, e) {
                e.widow.owed = 0;
            }
            return;
        }
        match e.state {
            S::Recoil => {
                let def = &DESIGN.archetypes[&ArchetypeId::Widowmaker];
                if e.state_t >= def.recoil_sec && !self.widow_leave(sim, e) {
                    // Nowhere unseen yet: it stays split until there is somewhere to be a tree.
                    e.state_t = def.recoil_sec;
                }
                return;
            }
            S::Grab => {
                self.widow_grab(sim, e, dt);
                return;
            }
            S::Windup => {
                let Some(i) = sim.players.iter().position(|p| p.pid == e.target && huntable(p)) else {
                    e.target = 0;
                    e.set(S::Stalk);
                    return;
                };
                e.yaw = heading(e.pos, sim.players[i].m.pos);
                if e.state_t >= e.def.windup {
                    let reach = tune::get(T::WidowReach);
                    if dist2(e.pos, sim.players[i].m.pos) <= reach * 1.25 {
                        e.grip = Some(grab::start(sim, e, i, false, e.pos));
                        e.set(S::Grab);
                    } else {
                        e.target = 0;
                        e.set(S::Stalk);
                    }
                }
                return;
            }
            S::Chase => {
                // One step: in 0.35 s the silhouette is a little nearer than it was.
                let k = (e.state_t / STEP_SEC).clamp(0.0, 1.0);
                let p = e.widow.from.lerp(e.widow.to, k * k * (3.0 - 2.0 * k));
                e.pos = Vector::new(p.x, sim.data.height_at(p.x, p.z), p.z);
                if e.state_t >= STEP_SEC {
                    let to = e.widow.to;
                    e.pos = Vector::new(to.x, sim.data.height_at(to.x, to.z), to.z);
                    e.widow.owed = e.widow.owed.saturating_sub(1);
                    e.set(S::Stalk);
                }
                return;
            }
            _ => {}
        }
        // A tree, perfectly still, with no eyes and only ears.
        if e.state != S::Stalk {
            e.set(S::Stalk);
        }
        let reach = tune::get(T::WidowReach);
        let mut owed = 0u32;
        let mut grab_at: Option<usize> = None;
        // One tick behind the room, so a noise made after the monsters moved (a trap, a thrown thing) is still heard.
        for n in sim.noise.recent() {
            if n.tick <= e.heard || n.tick >= sim.tick {
                continue;
            }
            let at = Vector::from(n.pos);
            let ear = n.radius * e.def.hearing * tune::get(T::MobHearing);
            if dist2(e.pos, at) > ear.max(0.01) {
                continue;
            }
            let steps = steps_of(sim, n);
            if steps == 0 {
                continue;
            }
            if let Some(i) = sim.players.iter().position(|p| p.pid == n.source && huntable(p) && dist2(p.m.pos, e.pos) <= reach) {
                grab_at = Some(i);
            }
            owed += steps;
        }
        e.heard = sim.tick.saturating_sub(1);
        if let Some(i) = grab_at {
            e.target = sim.players[i].pid;
            e.lead = sim.players[i].m.pos;
            e.yaw = heading(e.pos, sim.players[i].m.pos);
            e.widow.owed = 0;
            e.set(S::Windup);
            return;
        }
        e.widow.owed = e.widow.owed.saturating_add(owed as u8).min(OWED_MOST);
        if e.widow.owed == 0 {
            e.target = 0;
            e.sees = 0;
            return;
        }
        if observed(sim, e) {
            return;
        }
        let Some(target) = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| dist2(a.m.pos, e.pos).total_cmp(&dist2(b.m.pos, e.pos))) else {
            e.widow.owed = 0;
            return;
        };
        let d = dist2(e.pos, target.m.pos);
        let length = tune::get(T::WidowStep).min((d - MIN_GAP).max(0.0));
        if length < 0.2 {
            e.widow.owed = 0;
            return;
        }
        let dir = Vector::new(target.m.pos.x - e.pos.x, 0.0, target.m.pos.z - e.pos.z).normalize_or_zero();
        let mut to = [e.pos.x + dir.x * length, e.pos.z + dir.z * length];
        self.nav.resolve(&mut to, e.def.radius);
        if (to[0] - e.pos.x).hypot(to[1] - e.pos.z) < length * 0.35 {
            e.widow.owed = e.widow.owed.saturating_sub(1);
            return;
        }
        e.widow.from = e.pos;
        e.widow.to = Vector::new(to[0], sim.data.height_at(to[0], to[1]), to[1]);
        e.yaw = heading(e.pos, target.m.pos);
        e.set(S::Chase);
    }

    /// It folds over whoever is within reach and holds them through `grab.rs`.
    fn widow_grab(&mut self, sim: &mut Sim, e: &mut Enemy, dt: f32) {
        let mut g = e.grip.take();
        let end = g.as_mut().map_or(Some(End::Saved), |g| {
            // A flare in its face is fire too.
            let r = tune::get(T::WidowFire);
            if sim.thrown.iter().any(|t| t.kind == ThrowKind::Flare && t.fuse > 0.0 && dist2(t.pos, e.pos) < r) {
                g.hurt = g.hurt.max(grab::BREAK);
            }
            grab::hold(sim, e, g, dt)
        });
        match (g, end) {
            (Some(g), None) if sim.players.iter().any(|p| p.pid == g.pid && p.grabbed_by == e.id && huntable(p)) => {
                e.grip = Some(g);
            }
            (g, end) => {
                if let Some(g) = g
                    && let Some(i) = sim.players.iter().position(|p| p.pid == g.pid && p.grabbed_by == e.id)
                {
                    grab::release(sim, i, Some(e), g.drag, end.unwrap_or(End::Saved));
                }
                // It lets go and is a tree again somewhere else.
                if !self.widow_leave(sim, e) {
                    e.set(S::Stalk);
                }
            }
        }
    }

    /// Lets go of anybody, forgets the noise, and stands between the trunks somewhere else out of sight.
    fn widow_leave(&mut self, sim: &mut Sim, e: &mut Enemy) -> bool {
        if let Some(g) = e.grip.take()
            && let Some(i) = sim.players.iter().position(|p| p.pid == g.pid && p.grabbed_by == e.id)
        {
            grab::release(sim, i, Some(e), g.drag, End::Saved);
        }
        e.widow.owed = 0;
        e.target = 0;
        e.sees = 0;
        let Some(at) = self.widow_spot(sim, Some(e.pos)) else { return false };
        (e.pos, e.was, e.vel) = (at, flat(at), Vector::ZERO);
        e.set(S::Stalk);
        e.heard = sim.tick;
        true
    }

    /// Ground between the trunks, 24 to 40 m from the squad, never nearer any person than 20, never in view and never
    /// beside fire.
    fn widow_spot(&self, sim: &mut Sim, other_than: Option<Vector>) -> Option<Vector> {
        let who: Vec<Vector> = sim.players.iter().filter(|p| huntable(p)).map(|p| p.m.pos).collect();
        if who.is_empty() {
            return None;
        }
        let mid = who.iter().fold(Vector::ZERO, |a, b| a + *b) / who.len() as f32;
        let fire = burning(sim);
        let min_fire = tune::get(T::WidowFire) + 1.0;
        let size = Nav::size_of(DESIGN.enemies[&EnemyKind::Widowmaker].radius);
        for _ in 0..180 {
            let (a, r) = (sim.rng.range(0.0, std::f32::consts::TAU), sim.rng.range(FROM_SQUAD[0], FROM_SQUAD[1]));
            let (x, z) = (mid.x + a.sin() * r, mid.z + a.cos() * r);
            if sim.data.edge(x, z) > sim.data.limit - 2.0 || sim.data.indoors_at(x, z) {
                continue;
            }
            let Some([x, z]) = self.nav.nearest([x, z], size) else { continue };
            let at = Vector::new(x, sim.data.height_at(x, z), z);
            let centre = dist2(at, mid);
            if !(FROM_SQUAD[0]..=FROM_SQUAD[1]).contains(&centre) || who.iter().any(|p| dist2(*p, at) < FROM_PERSON) {
                continue;
            }
            if sim.data.trees.iter().filter(|t| dist2(Vector::from(t.p), at) < TRUNKS_IN).count() < 2 {
                continue;
            }
            if fire.iter().any(|f| dist2(*f, at) < min_fire) {
                continue;
            }
            if other_than.is_some_and(|o| dist2(o, at) < 14.0) || self.in_view(sim, at) {
                continue;
            }
            return Some(at);
        }
        None
    }

    /// Where the Widowmaker comes from: one per match, between the trunks, unseen.
    pub(super) fn send_widow(&mut self, sim: &mut Sim) -> bool {
        if self.list.iter().chain(&self.away).any(|e| e.kind == EnemyKind::Widowmaker) {
            return true;
        }
        let Some(at) = self.widow_spot(sim, None) else { return false };
        if self.spawn(sim, EnemyKind::Widowmaker, at).is_none() {
            return false;
        }
        let e = self.list.last_mut().unwrap();
        (e.pos, e.was) = (at, flat(at));
        e.state = S::Stalk;
        e.state_t = 0.0;
        e.yaw = sim.rng.range(0.0, std::f32::consts::TAU);
        e.target = 0;
        e.lead = at;
        e.react.wait_at = at;
        true
    }
}
