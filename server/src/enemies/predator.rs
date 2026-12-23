//! What makes them hunters and not a queue. A few numbers per monster, nothing that searches: beams make them dart aside,
//! one of a pack makes a noise in front of you while another walks round behind, handles are tried before doors are
//! broken, and a torch lying in the leaves is not always lost.
use crate::memory;
use super::*;
use crate::director::Loot;
use crate::protocol::ThrowKind;
use crate::torch;

/// Seconds a dart lasts, and until the same monster shies again.
const DART: f32 = 0.7;
const DART_CD: [f32; 2] = [2.5, 5.0];
/// Nearer than this it is past being shy.
const COMMIT: f32 = 5.0;
/// Beats on a handle before anything breaks, and between two of them.
pub const RATTLES: u8 = 3;
pub const RATTLE_GAP: f32 = 1.5;
/// A flare keeps a Lurker this far off, and calls a Shrieker from this far.
/// Seconds a trodden flare still glows, and from how far one goes to tread on it.
const DYING: f32 = 0.5;
const TREAD: f32 = 16.0;
const FLARE: [f32; 2] = [9.0, 32.0];
/// How often packs are looked at, how near its members have to be, and how long one plan holds.
const LOOK: u64 = 30;
const PACK: f32 = 30.0;
const PLAN: f32 = 9.0;
const PLAN_CD: f32 = 35.0;
/// Where the loud one waits, and where the quiet one wants to be behind you.
const DECOY_AT: f32 = 9.0;
const BEHIND: f32 = 8.0;
const BANG: f32 = 1.3;
/// Whoever comes this near to a bait springs it.
const BAIT_REACH: f32 = 4.5;
const BAIT_SEC: f32 = 75.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Role {
    #[default]
    None,
    /// Loud, in front, and in no hurry.
    Decoy,
    /// Silent, and on its way round.
    Flank,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Cunning {
    dart_t: f32,
    dart_cd: f32,
    side: f32,
    pub role: Role,
    role_t: f32,
    bang_t: f32,
    rattles: u8,
    rattle_t: f32,
    /// Drop it lies in wait beside.
    bait: u32,
    /// The Extra carries a torch of its own.
    pub torch: bool,
}

/// One per player: until their next pack.
pub type Plans = HashMap<u32, f32>;

impl Enemy {
    pub(super) fn waits(&self) -> bool {
        self.wit.bait != 0
    }
}

impl EnemySystem {
    /// Bends where a hunter wants to go. Only monsters in the open field ask, so a bite is never called off by a torch.
    pub(super) fn wits(&mut self, sim: &mut Sim, e: &mut Enemy, prey: Option<usize>, want: &mut Option<(Vector, f32)>, dt: f32) {
        let w = &mut e.wit;
        for t in [&mut w.dart_t, &mut w.dart_cd, &mut w.role_t, &mut w.bang_t, &mut w.rattle_t] {
            *t = (*t - dt).max(0.0);
        }
        if w.rattle_t <= 0.0 {
            w.rattles = 0;
        }
        if w.role_t <= 0.0 {
            w.role = Role::None;
        }
        let Some(p) = prey.map(|i| &sim.players[i]) else { return };
        if e.state != S::Chase && !(e.state == S::Stalk && w.role == Role::Flank) {
            return;
        }
        let d = dist2(e.pos, p.m.pos);
        let look = combat::aim_dir(p.m.yaw, 0.0);
        match w.role {
            Role::Flank if d > COMMIT * 0.8 => {
                // Round the outside: never through the picture.
                let from = Vector::new(e.pos.x - p.m.pos.x, 0.0, e.pos.z - p.m.pos.z).normalize_or_zero();
                let side = Vector::new(look.z, 0.0, -look.x);
                let hand = if from.dot(side) >= 0.0 { 1.0 } else { -1.0 };
                let to = if from.dot(look) > -0.5 { p.m.pos + side * (hand * 13.0) - look * 5.0 } else { p.m.pos - look * (BEHIND * 0.3) };
                *want = Some((to, e.def.stalk_speed.max(e.def.speed * 0.75)));
            }
            Role::Decoy if d < DECOY_AT + 6.0 => {
                *want = (d < DECOY_AT - 2.0).then(|| (e.pos + (e.pos - p.m.pos), e.def.stalk_speed));
                if w.bang_t <= 0.0 {
                    w.bang_t = BANG;
                    let (id, at) = (e.id, e.pos);
                    sim.events.push(GameEvent::Decoy { id, p: at.into() });
                }
            }
            _ => {
                let shy = matches!(e.kind, EnemyKind::Crawler | EnemyKind::Shrieker) && d > COMMIT;
                if shy && w.dart_cd <= 0.0 && torch::lights(p, e.pos + Vector::Y * (e.def.height * 0.6)) {
                    w.dart_t = DART;
                    w.dart_cd = sim.rng.range(DART_CD[0], DART_CD[1]);
                    w.side = if sim.rng.f() < 0.5 { -1.0 } else { 1.0 };
                }
                if w.dart_t > 0.0 && d > COMMIT * 0.8 {
                    let to = Vector::new(p.m.pos.x - e.pos.x, 0.0, p.m.pos.z - e.pos.z).normalize_or_zero();
                    *want = Some((e.pos + Vector::new(to.z, 0.0, -to.x) * (w.side * 5.0) + to * 1.5, e.def.speed * 1.2));
                }
            }
        }
    }

    /// A closed door in its way. True = it only tried the handle.
    pub(super) fn try_handle(&self, sim: &mut Sim, e: &mut Enemy, door: u32) -> bool {
        // The big one and the small ones know no handles.
        if matches!(e.kind, EnemyKind::Brute | EnemyKind::Crawler) || e.wit.rattles >= RATTLES {
            return false;
        }
        e.wit.rattles += 1;
        e.wit.rattle_t = RATTLE_GAP * 4.0;
        e.attack_cd = RATTLE_GAP;
        sim.events.push(GameEvent::Rattle { id: e.id, door, beat: e.wit.rattles });
        true
    }

    /// A burning flare: no Lurker comes into its light, every Shrieker wants to know what it is.
    pub(super) fn flares(&mut self, sim: &mut Sim) {
        if !sim.tick.is_multiple_of(5) {
            return;
        }
        let learnt = sim.memory.flares >= memory::FLARES;
        for t in sim.thrown.iter_mut().filter(|t| t.kind == ThrowKind::Flare) {
            for e in self.list.iter_mut().filter(|e| e.state != S::Dead && e.grip.is_none() && !e.disguised && !e.perched()) {
                let d = dist2(e.pos, t.pos);
                if learnt && e.kind != EnemyKind::Lurker && !e.is_boss() && t.fuse > DYING && (t.pos.y - e.pos.y).abs() < 1.0 {
                    // They have seen enough of those. A foot on it, and it is dark again.
                    if d < e.def.radius.max(0.5) + 0.65 {
                        t.fuse = DYING;
                    } else if d < TREAD && e.state == S::Idle {
                        (e.lead, e.wander_t) = (t.pos, 3.0);
                    }
                }
                if e.kind == EnemyKind::Lurker && d < FLARE[0] && e.state != S::Flee {
                    e.flee_from = t.pos;
                    e.set(S::Flee);
                } else if e.kind == EnemyKind::Shrieker && d < FLARE[1] && e.state == S::Idle {
                    e.hunt(t.owner, t.pos, 0.0);
                    e.set(S::Chase);
                }
            }
        }
    }

    /// Three on the same person, and one of them can be quiet: they share the work.
    pub(super) fn packs(&mut self, sim: &Sim, dt: f32) {
        self.plans.retain(|pid, t| {
            *t -= dt;
            *t > 0.0 && sim.players.iter().any(|p| p.pid == *pid)
        });
        if !sim.tick.is_multiple_of(LOOK) {
            return;
        }
        for p in sim.players.iter().filter(|p| huntable(p) && !p.held()) {
            if self.plans.contains_key(&p.pid) {
                continue;
            }
            let on = |e: &Enemy| e.target == p.pid && !e.disguised && !e.perched() && matches!(e.state, S::Chase | S::Stalk) && dist2(e.pos, p.m.pos) < PACK;
            if self.list.iter().filter(|e| on(e)).count() < 3 {
                continue;
            }
            let look = combat::aim_dir(p.m.yaw, 0.0);
            let front = |e: &Enemy| Vector::new(e.pos.x - p.m.pos.x, 0.0, e.pos.z - p.m.pos.z).normalize_or_zero().dot(look);
            let far = |e: &Enemy| dist2(e.pos, p.m.pos) > COMMIT + 3.0;
            let quiet = self.list.iter().filter(|e| on(e) && far(e) && matches!(e.kind, EnemyKind::Lurker | EnemyKind::Crawler)).min_by(|a, b| (a.kind == EnemyKind::Crawler, front(a)).partial_cmp(&(b.kind == EnemyKind::Crawler, front(b))).unwrap()).map(|e| e.id);
            let loud = self.list.iter().filter(|e| on(e) && far(e) && Some(e.id) != quiet && matches!(e.kind, EnemyKind::Crawler | EnemyKind::Shrieker)).max_by(|a, b| front(a).total_cmp(&front(b))).map(|e| e.id);
            let (Some(quiet), Some(loud)) = (quiet, loud) else { continue };
            for e in &mut self.list {
                let role = if e.id == quiet { Role::Flank } else if e.id == loud { Role::Decoy } else { continue };
                (e.wit.role, e.wit.role_t, e.cover) = (role, PLAN, None);
            }
            self.plans.insert(p.pid, PLAN + PLAN_CD);
        }
    }

    /// A torch left burning in the leaves, and something behind the nearest trunk. False = no good place.
    pub fn bait(&mut self, sim: &mut Sim, prey: Vector) -> bool {
        if self.list.iter().any(|e| e.waits()) {
            return false;
        }
        for _ in 0..8 {
            let Some(at) = self.hidden_spot(sim, prey) else { continue };
            let trunk = sim.data.trees.iter().filter(|t| t.r > 0.2).map(|t| Vector::from(t.p)).filter(|t| (2.5..7.0).contains(&dist2(*t, at))).min_by(|a, b| dist2(*a, at).total_cmp(&dist2(*b, at)));
            let Some(trunk) = trunk else { continue };
            let away = Vector::new(trunk.x - at.x, 0.0, trunk.z - at.z).normalize_or_zero();
            let from = trunk + away * 0.9;
            // The trunk may be nearer to somebody than the light is.
            if sim.players.iter().any(|p| huntable(p) && dist2(p.m.pos, from) < DESIGN.director.min_spawn_dist + 2.0) {
                continue;
            }
            let Some(id) = self.spawn(sim, EnemyKind::Lurker, from) else { return false };
            crate::director::leave(sim, Vector::new(at.x, sim.data.height_at(at.x, at.z), at.z), Loot::Torch);
            let drop = sim.next_drop;
            let e = self.list.iter_mut().find(|e| e.id == id).unwrap();
            e.wit.bait = drop;
            e.yaw = heading(e.pos, at);
            return true;
        }
        false
    }

    /// It does not move, look or listen until somebody bends down for the light.
    pub(super) fn step_bait(&self, sim: &Sim, e: &mut Enemy) {
        let torch = sim.drops.iter().find(|d| d.id == e.wit.bait).map(|d| d.pos);
        let near = |at: Vector| sim.players.iter().filter(|p| huntable(p) && dist2(p.m.pos, at) < BAIT_REACH).min_by(|a, b| dist2(a.m.pos, at).total_cmp(&dist2(b.m.pos, at))).map(|p| (p.pid, p.m.pos));
        // Taken, or about to be.
        let who = near(torch.unwrap_or(e.pos)).or_else(|| near(e.pos));
        if let Some((pid, at)) = who {
            e.wit.bait = 0;
            e.hunt(pid, at, SCENT);
            e.set(S::Chase);
        } else if torch.is_none() || e.state_t > BAIT_SEC {
            e.wit.bait = 0;
        }
    }
}
