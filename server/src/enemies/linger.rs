//! CS14: they know you come back for your dead. Whatever stood near when somebody died keeps to the shadows round the body for
//! a while. A louder thing somewhere else still takes them away, and once they are away they have forgotten it.
use super::*;

pub const GUARD_SEC: [f32; 2] = [25.0, 45.0];
/// Who hears it happen.
const CALLED: f32 = 32.0;
/// Lured this far, it does not come back.
const LURED: f32 = 18.0;
const GUARDS: usize = 2;

#[derive(Debug, Clone, Copy, Default)]
pub struct Guard {
    pub pid: u32,
    pub left: f32,
    next: f32,
}

impl EnemySystem {
    /// Somebody died here.
    pub fn guard(&mut self, sim: &mut Sim, pid: u32, at: Vector) {
        let mut near: Vec<usize> = (0..self.list.len()).filter(|&k| { let e = &self.list[k]; e.state != S::Dead && !e.is_boss() && !e.disguised && !e.perched() && e.state != S::Recoil && !e.haunt.masked && dist2(e.pos, at) < if e.kind == EnemyKind::Warden { 90.0 } else { CALLED } }).collect();
        // The Warden always comes, and first.
        near.sort_by(|a, b| { let far = |k: usize| if self.list[k].kind == EnemyKind::Warden { -1.0 } else { dist2(self.list[k].pos, at) }; far(*a).total_cmp(&far(*b)) });
        for k in near.into_iter().take(GUARDS) {
            let left = sim.rng.range(GUARD_SEC[0], GUARD_SEC[1]);
            let e = &mut self.list[k];
            e.guard = Guard { pid, left, next: 0.0 };
            if e.grip.is_none() {
                e.target = 0;
                e.set(S::Idle);
            }
        }
    }

    pub fn guards(&self) -> impl Iterator<Item = (u32, u32)> + '_ {
        self.list.iter().filter(|e| e.guard.pid != 0 && e.state != S::Dead).map(|e| (e.guard.pid, e.id))
    }

    pub fn linger(&mut self, sim: &mut Sim, dt: f32) {
        // Fewer people get more room to come back for each other.
        let ring = sim.scaling.linger;
        for k in 0..self.list.len() {
            let g = self.list[k].guard;
            if g.pid == 0 {
                continue;
            }
            let body = sim.players.iter().find(|p| p.pid == g.pid && p.dead).map(|p| p.m.pos);
            let (at, idle) = (self.list[k].pos, self.list[k].state == S::Idle);
            let Some(body) = body.filter(|b| g.left > dt && (idle && g.next == 0.0 || dist2(*b, at) < LURED.max(ring[1] + 1.0))) else {
                self.list[k].guard = Guard::default();
                continue;
            };
            let e = &mut self.list[k];
            (e.guard.left, e.guard.next) = (g.left - dt, (g.next - dt).max(0.001));
            if !idle || e.guard.next > 0.001 {
                continue;
            }
            // The next place on the ring, round to one side, never through the middle.
            let out = (at.x - body.x).atan2(at.z - body.z);
            for _ in 0..6 {
                let (a, r) = (out + sim.rng.range(0.3, 1.5), sim.rng.range(ring[0], ring[1]));
                let to = [body.x + a.sin() * r, body.z + a.cos() * r];
                if self.nav.walkable(to, Nav::size_of(self.list[k].def.radius)) {
                    let e = &mut self.list[k];
                    e.lead = Vector::new(to[0], sim.data.height_at(to[0], to[1]), to[1]);
                    e.guard.next = sim.rng.range(2.5, 4.5);
                    e.wander_t = e.guard.next + 0.5;
                    break;
                }
            }
            // On its way past it tries a door.
            let rattle = sim.data.interacts.iter().filter(|t| t.kind == crate::protocol::InteractKind::Locker).find(|t| dist2(Vector::from(t.p), at) < 3.0).map(|t| t.id);
            if let Some(id) = rattle {
                sim.events.push(GameEvent::Interact { id, by: 0, what: crate::protocol::InteractKind::Locker, key: "knock".into() });
            }
        }
    }

    /// Light in the eyes: everything ordinary in this box stops, and forgets whose body it was watching.
    pub fn dazzle(&mut self, middle: [f32; 2], half: [f32; 2], seconds: f32) {
        for e in self.list.iter_mut().filter(|e| e.state != S::Dead && !e.is_boss() && !e.disguised && !e.perched() && e.grip.is_none()) {
            if (e.pos.x - middle[0]).abs() < half[0] && (e.pos.z - middle[1]).abs() < half[1] {
                e.vel = Vector::ZERO;
                e.guard = Guard::default();
                e.set(S::Stagger);
                e.state_t = 0.4 - seconds;
            }
        }
    }

    /// Can anybody standing see something here?
    pub fn seen(&self, sim: &Sim, at: Vector) -> bool {
        self.in_view(sim, at)
    }
    pub fn sight(&self, from: Vector, to: Vector, sim: &Sim) -> bool {
        sees(sim, from, to)
    }
    /// The nearest place it can stand, on the ground.
    pub fn floor(&self, sim: &Sim, [x, z]: [f32; 2]) -> Option<Vector> {
        self.nav.nearest([x, z], 0).map(|p| Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]))
    }

    /// One that nobody sees goes into the wall here. None = nobody is near enough, or it would be missed.
    pub fn slip(&mut self, sim: &Sim, near: Vector, reach: f32) -> Option<EnemyKind> {
        let fits = |e: &Enemy| matches!(e.kind, EnemyKind::Crawler | EnemyKind::Lurker) && e.state != S::Dead && !e.disguised && !e.perched() && e.grip.is_none() && dist2(e.pos, near) < reach;
        let k = self.list.iter().position(|e| fits(e) && !self.in_view(sim, e.pos))?;
        Some(self.list.remove(k).kind)
    }

    /// Stands up here, still getting its bearings.
    pub fn rise(&mut self, sim: &Sim, kind: EnemyKind, at: Vector, pid: u32, beat: f32) -> Option<u32> {
        let id = self.spawn(sim, kind, at)?;
        self.scent(sim, id, pid);
        let e = self.list.last_mut()?;
        e.set(S::Stagger);
        e.state_t = 0.4 - beat;
        Some(id)
    }
}
