//! CS16: what happens between midnight and six. Somebody has to be relieved at the desk, somebody walks from camera to camera, beds
//! call, two labels change places, a lift comes up that nobody called, a friend knocks at the gate who sits beside you, and
//! twice all doors stand open. Then the company asks who would like to stay.
use super::*;
use crate::pacing::{DESK_LOCK_SEC, DRILL_OPEN, DRILL_WARN, HANDOVER_WARN, OVERTIME_SEC};
use crate::protocol::{ArchetypeId, LiftLoad, ScareWindow, ShiftSnap};
use crate::scare;

/// Hours of the clock at which things happen, 6 = morning.
const SWAP: f32 = 3.0;
const LIFTS: [f32; 3] = [1.5, 3.5, 5.0];
const VISIT: f32 = 2.5;
const DRILLS: [f32; 2] = [2.0, 4.5];
/// These two cameras change their labels.
pub const SWAPPED: [u8; 2] = [3, 9];
const BUZZER: f32 = 34.0;

/// The guard: how long he stands at one camera, how long he may be looked at, how long he waits to be found, and his way to you.
const ROUND: [f32; 2] = [11.0, 17.0];
const STARED: f32 = 1.2;
const MISSED: f32 = 8.0;
const COMING: f32 = 7.0;
/// Cameras in the wings. The two of the basement are not on his round.
const ROUNDS: u8 = 14;

/// A bed calls for this long, every so often. Two of three are nothing good.
const BED_SEC: f32 = 45.0;
const BED_EVERY: [f32; 2] = [120.0, 160.0];
pub const BEDS: u8 = 12;
const CELL: f32 = 12.0;

/// The lift: on its way, doors, how long somebody has to send it back, and how long it stays.
const RIDE: f32 = 6.0;
const SLIDE: f32 = 2.5;
pub const REFUSE: f32 = 8.0;
const STAYS: f32 = 22.0;

const KNOCKS: f32 = 30.0;
const KNOCK_EVERY: f32 = 3.5;
/// Where the double stands: inside the gate, under camera 7.
const PORCH: [f32; 2] = [66.3, 0.5];
pub const VOTE: f32 = 15.0;

#[derive(Debug, Clone, Default)]
struct Guard {
    cam: u8,
    next: f32,
    /// Until he looks up, and while he does: how long he has been seen, and how long not.
    look_t: f32,
    looks: bool,
    seen: f32,
    missed: f32,
    comes: f32,
    from: Vector,
}

#[derive(Debug, Clone, Default)]
struct Lift {
    n: u8,
    way: f32,
    door: f32,
    /// Seconds since it stood still here.
    here: f32,
    leaving: bool,
    load: LiftLoad,
}

#[derive(Debug, Clone, Default)]
pub struct Shift {
    /// Who sits at the desk, for how much longer, and how long it stays dark.
    pub seat: u32,
    pub handover: f32,
    warned: bool,
    pub locked: f32,
    guard: Guard,
    pub bed: u8,
    pub bed_t: f32,
    pub bed_next: f32,
    pub swapped: bool,
    lift: Lift,
    lifts: usize,
    pub visitor: u32,
    visit_t: f32,
    visited: bool,
    drills: usize,
    pub drill: f32,
    pub drill_open: f32,
    pub vote: f32,
    votes: Vec<(u32, bool)>,
    pub overtime: bool,
    pager: f32,
}

impl Shift {
    pub fn new(sim: &mut Sim) -> Self {
        Shift {
            handover: sim.scaling.handover_every * tune::get(T::Handover),
            guard: Guard { cam: 1 + (sim.rng.next_u64() % ROUNDS as u64) as u8, next: ROUND[0], look_t: tune::get(T::GuardGap), ..Default::default() },
            bed_next: sim.rng.range(70.0, 100.0) * tune::get(T::BedGap),
            ..Default::default()
        }
    }
    /// The booth can do nothing right now.
    pub fn dark(&self) -> bool {
        self.locked > 0.0
    }
    pub fn stay(&mut self, pid: u32, stay: bool) {
        if self.vote > 0.0 {
            self.votes.retain(|v| v.0 != pid);
            self.votes.push((pid, stay));
        }
    }
}

fn tell(sim: &mut Sim, what: &'static str, n: u32, at: Vector) {
    sim.events.push(GameEvent::Shift { what, n, p: at.into() });
}
fn pressed(sim: &Sim, kind: InteractKind) -> Vec<(u32, String)> {
    sim.events.iter().filter_map(|e| if let GameEvent::Interact { by, what, key, .. } = e { (*what == kind).then(|| (*by, key.clone())) } else { None }).collect()
}

impl Watch {
    /// 0 at midnight, 6 in the morning.
    pub fn hour(&self) -> f32 {
        if self.shift.overtime { 6.0 } else { ((1.0 - self.left / self.length) * 6.0).clamp(0.0, 6.0) }
    }

    pub(super) fn night(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        self.pager(sim, dt);
        self.seat(sim, dt);
        self.beds(sim, dt);
        if self.escape || self.shift.vote > 0.0 {
            return;
        }
        // Nothing of it in the silence of three o'clock.
        if self.three.is_none() {
            self.rounds(sim, enemies, dt);
        }
        self.lifts(sim, enemies, dt);
        self.visit(sim, enemies, dt);
        self.drill(sim, dt);
        if !self.shift.swapped && self.hour() >= SWAP {
            self.shift.swapped = true;
        }
    }

    /// Alone nobody reads the order out: whoever has looked at the right screen carries it on their belt for a while.
    fn pager(&mut self, sim: &Sim, dt: f32) {
        let looks = sim.scaling.players == 1 && !self.out && !self.shift.dark() && self.task.as_ref().is_some_and(|t| t.kind == TaskKind::Code) && sim.players.iter().any(|p| p.connected && p.alive() && booth(p) && p.cctv[1] != 0);
        self.shift.pager = if looks { 10.0 } else { (self.shift.pager - dt).max(0.0) };
    }

    /// The company does not want anybody to sit there all night.
    fn seat(&mut self, sim: &mut Sim, dt: f32) {
        let every = sim.scaling.handover_every * tune::get(T::Handover);
        let desk = Vector::from(DESK);
        let s = &mut self.shift;
        if s.locked > 0.0 {
            s.locked = (s.locked - dt).max(0.0);
            (s.seat, s.handover, s.warned) = (0, every, false);
            return;
        }
        if every <= 0.0 {
            (s.seat, s.warned) = (0, false);
            return;
        }
        let here: Vec<u32> = sim.players.iter().filter(|p| p.connected && p.alive() && booth(p) && p.cctv != [0; 2]).map(|p| p.pid).collect();
        // Whoever else sits down there takes over.
        let other = here.iter().copied().find(|pid| *pid != s.seat).filter(|_| s.warned || !here.contains(&s.seat));
        if let Some(pid) = other {
            if s.warned {
                tell(sim, "relieved", pid, desk);
            }
            (s.seat, s.handover, s.warned) = (pid, every, false);
            return;
        }
        // Nobody can relieve anybody if there is nobody.
        if s.seat == 0 || sim.players.iter().filter(|p| p.connected && p.alive()).count() < 2 {
            return;
        }
        s.handover -= dt;
        if !s.warned && s.handover <= HANDOVER_WARN {
            s.warned = true;
            tell(sim, "warn", s.seat, desk);
        }
        if s.handover <= 0.0 {
            s.locked = DESK_LOCK_SEC;
            tell(sim, "buzzer", s.seat, desk);
            combat::make_noise(sim, NoiseKind::Horn, 0, desk, BUZZER);
        }
    }

    fn cam_pose(&self, sim: &Sim, enemies: &EnemySystem, cam: u8, off: f32) -> Option<Vector> {
        let l = sim.data.landmarks.iter().find(|l| l.key == format!("cam_{cam:02}"))?;
        enemies.floor(sim, [l.p[0] + l.yaw.sin() * off, l.p[2] + l.yaw.cos() * off])
    }

    /// He is only ever where nobody looks. When he looks himself, somebody had better find him, and not for long.
    fn rounds(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        let blind = self.out || self.shift.dark() || !sim.players.iter().any(|p| p.connected && p.alive() && booth(p) && p.cctv != [0; 2]);
        let watched = self.screen(sim, self.shift.guard.cam);
        let hatch = Vector::new(SHAFTS[0][0][0], CORE, SHAFTS[0][0][1]);
        let mut g = std::mem::take(&mut self.shift.guard);
        if g.comes > 0.0 {
            g.comes -= dt;
            if g.comes <= 0.0 {
                // Whoever watches the way he takes has turned him back.
                if !self.screen(sim, 16) && self.breach.is_none() && sim.players.iter().any(|p| huntable(p) && booth(p)) {
                    self.break_in(sim, enemies, 0);
                }
                combat::make_noise(sim, NoiseKind::Door, 0, hatch, 12.0);
                g = Guard { cam: 0, next: 0.0, look_t: tune::get(T::GuardGap), ..Default::default() };
            }
            self.shift.guard = g;
            return;
        }
        if g.looks {
            if blind {
                // Nobody there to be looked at.
                (g.looks, g.look_t) = (false, 20.0);
            } else if watched {
                g.seen += dt;
            } else if g.seen > 0.0 {
                // Found, and let go of in time. He nods.
                (g.looks, g.next, g.look_t) = (false, 0.0, tune::get(T::GuardGap));
            } else {
                g.missed += dt;
            }
            if g.looks && (g.seen > STARED || g.missed > MISSED) {
                (g.looks, g.comes) = (false, COMING);
                g.from = self.cam_pose(sim, enemies, g.cam, 1.7).unwrap_or(hatch);
            }
            self.shift.guard = g;
            return;
        }
        g.next -= dt;
        if !blind {
            g.look_t -= dt;
        }
        // Somebody has switched to his camera: gone after a breath.
        if watched && g.next > 0.8 {
            g.next = 0.8;
        }
        if g.next <= 0.0 {
            let free: Vec<u8> = (1..=ROUNDS).filter(|c| *c != g.cam && !self.screen(sim, *c) && self.cams & (1 << (c - 1)) == 0).collect();
            if !free.is_empty() {
                g.cam = free[(sim.rng.next_u64() % free.len() as u64) as usize];
                g.next = sim.rng.range(ROUND[0], ROUND[1]);
                if g.look_t <= 0.0 && !blind {
                    (g.looks, g.seen, g.missed) = (true, 0.0, 0.0);
                }
            } else {
                g.next = 2.0;
            }
        }
        self.shift.guard = g;
    }

    /// A number lights up on the board. It could be a friend's ammunition. It could be.
    fn beds(&mut self, sim: &mut Sim, dt: f32) {
        let answers = pressed(sim, InteractKind::Bed);
        let place = |sim: &Sim, n: u8| Vector::from(sim.data.interacts.iter().find(|t| t.kind == InteractKind::Bed && t.key == format!("bed_{n}")).map_or([0.0; 3], |t| t.p));
        if self.shift.bed == 0 {
            self.shift.bed_next -= dt;
            if self.shift.bed_next <= 0.0 && !self.out && self.three.is_none() {
                (self.shift.bed, self.shift.bed_t) = (1 + (sim.rng.next_u64() % BEDS as u64) as u8, BED_SEC);
                let n = self.shift.bed;
                let at = place(sim, n);
                tell(sim, "call", n as u32, at);
            }
            return;
        }
        let n = self.shift.bed;
        self.shift.bed_t -= dt;
        let by = answers.iter().find(|(_, key)| *key == format!("bed_{n}")).map(|a| a.0);
        if by.is_none() && self.shift.bed_t > 0.0 {
            return;
        }
        (self.shift.bed, self.shift.bed_t) = (0, 0.0);
        self.shift.bed_next = sim.rng.range(BED_EVERY[0], BED_EVERY[1]) * tune::get(T::BedGap);
        let Some(by) = by else { return };
        let at = place(sim, n);
        tell(sim, "answered", n as u32, at);
        if sim.rng.f() * 100.0 < tune::get(T::BedReal) {
            let to = sim.players.iter().find(|p| p.pid == by).map_or(at, |p| p.m.pos);
            (0..2).for_each(|_| leave(sim, to, Loot::Ammo));
            if !self.out {
                self.power = (self.power + CELL).min(100.0);
            }
            return;
        }
        let who = if sim.rng.f() < 0.5 { ArchetypeId::Confessor } else { ArchetypeId::Spindle };
        // Either a face, or the door behind you.
        let shut = sim.rng.f() < 0.4 && wing(at).is_some_and(|k| !self.shut(sim, k) && !self.out && self.shift.drill_open <= 0.0 && self.door(sim, k, 1, 0));
        if !shut {
            scare::send(sim, by, who, ScareWindow::QuietDrift);
        }
    }

    fn lifts(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        let sent = !pressed(sim, InteractKind::LiftButton).is_empty();
        let at = mark(sim, "hub_lift");
        if self.shift.lift.n == 0 {
            if self.shift.lifts < LIFTS.len() && self.hour() >= LIFTS[self.shift.lifts] {
                self.shift.lifts += 1;
                let n = self.shift.lifts as u8;
                let load = match n { 1 => LiftLoad::Empty, 2 => if sim.rng.f() < 0.6 { LiftLoad::Crate } else { LiftLoad::Bag }, _ => LiftLoad::Guest };
                self.shift.lift = Lift { n, load, ..Default::default() };
            }
            return;
        }
        let mut l = std::mem::take(&mut self.shift.lift);
        if l.leaving {
            l.door = (l.door - dt / SLIDE).max(0.0);
            if l.door <= 0.0 {
                l.way -= dt / RIDE;
            }
            if l.way > 0.0 {
                self.shift.lift = l;
            }
            return;
        }
        if l.way < 1.0 {
            l.way = (l.way + dt / RIDE).min(1.0);
            if l.way >= 1.0 {
                tell(sim, "ding", l.n as u32, at);
                combat::make_noise(sim, NoiseKind::Horn, 0, at, 18.0);
            }
            self.shift.lift = l;
            return;
        }
        let was = l.here;
        l.here += dt;
        // A guest is polite, and waits behind the door.
        let waits = if l.load == LiftLoad::Guest { REFUSE } else { 1.0 };
        if sent && l.here < STAYS {
            if l.here < waits {
                l.load = if l.load == LiftLoad::Guest { l.load } else { LiftLoad::Empty };
            }
            l.leaving = true;
            tell(sim, "sent", l.n as u32, at);
        } else if l.here > waits {
            l.door = (l.door + dt / SLIDE).min(1.0);
            if was <= waits {
                self.unload(sim, enemies, &mut l, at);
            }
        }
        l.leaving |= l.here > STAYS;
        self.shift.lift = l;
    }

    fn unload(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, l: &mut Lift, at: Vector) {
        let front = at + Vector::new(0.0, 0.0, -1.3);
        match l.load {
            LiftLoad::Crate => {
                (0..3).for_each(|_| leave(sim, front, Loot::Ammo));
                leave(sim, front, Loot::Torch);
            }
            LiftLoad::Guest => {
                // One of the two that are strong enough to ring for it.
                let kinds = [(EnemyKind::Warden, ArchetypeId::Warden), (EnemyKind::Confessor, ArchetypeId::Confessor)];
                let may: Vec<EnemyKind> = kinds.into_iter().filter(|k| sim.levels[k.1 as usize] > 0).map(|k| k.0).collect();
                let prey = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| dist2(a.m.pos, at).total_cmp(&dist2(b.m.pos, at))).map(|p| p.pid);
                if let (Some(pid), false) = (prey, may.is_empty()) {
                    let kind = may[(sim.rng.next_u64() % may.len() as u64) as usize];
                    enemies.rise(sim, kind, front, pid, 1.2);
                }
                l.load = LiftLoad::Empty;
            }
            _ => {}
        }
    }

    /// Half past two. Visiting hours.
    fn visit(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        let gate = Vector::new(GATE[0], 1.2, GATE[1]);
        if self.shift.visitor != 0 {
            let was = self.shift.visit_t;
            self.shift.visit_t -= dt;
            if (was / KNOCK_EVERY).floor() != (self.shift.visit_t / KNOCK_EVERY).floor() {
                tell(sim, "knock", self.shift.visitor, gate);
                combat::make_noise(sim, NoiseKind::Door, 0, gate, 20.0);
            }
            if self.shift.visit_t <= 0.0 {
                self.shift.visitor = 0;
            }
            return;
        }
        if self.shift.visited || self.hour() < VISIT {
            return;
        }
        let far = |p: &PlayerState| dist2(p.m.pos, Vector::new(PORCH[0], 0.0, PORCH[1])) > 18.0;
        // Best of all somebody who sits beside you.
        let who = sim.players.iter().filter(|p| huntable(p)).max_by_key(|p| (booth(p), p.pid)).filter(|p| far(p)).map(|p| p.pid);
        if sim.players.iter().any(|p| huntable(p) && !far(p)) {
            return;
        }
        let Some(pid) = who else { return };
        self.shift.visited = true;
        let at = Vector::new(PORCH[0], 0.0, PORCH[1]);
        if sim.levels[ArchetypeId::Hollow as usize] > 0 && enemies.double(sim, at, pid, KNOCKS).is_some() {
            (self.shift.visitor, self.shift.visit_t) = (pid, KNOCKS);
            tell(sim, "knock", pid, gate);
        }
    }

    /// Cheerful, punctual, and everything stands open.
    fn drill(&mut self, sim: &mut Sim, dt: f32) {
        if self.shift.drill > 0.0 {
            self.shift.drill -= dt;
            if self.shift.drill <= 0.0 {
                (self.shift.drill, self.shift.drill_open) = (0.0, DRILL_OPEN);
                (0..4).for_each(|k| { self.door(sim, k, 0, 0); });
                tell(sim, "doors", self.shift.drills as u32, Vector::from(DESK));
            }
        } else if self.shift.drill_open > 0.0 {
            self.shift.drill_open = (self.shift.drill_open - dt).max(0.0);
        } else if self.shift.drills < DRILLS.len() && self.hour() >= DRILLS[self.shift.drills] {
            self.shift.drills += 1;
            self.shift.drill = DRILL_WARN;
            tell(sim, "drill", self.shift.drills as u32, Vector::from(DESK));
        }
    }

    /// Six o'clock. True = the gate may open.
    pub(super) fn six(&mut self, sim: &mut Sim, dt: f32) -> bool {
        if self.escape || self.shift.overtime {
            sim.truce = false;
            return true;
        }
        let here: Vec<u32> = sim.players.iter().filter(|p| p.connected).map(|p| p.pid).collect();
        if self.shift.vote <= 0.0 {
            self.shift.vote = VOTE;
            sim.truce = true;
            (self.shift.visitor, self.shift.lift) = (0, Default::default());
            tell(sim, "vote", 0, Vector::from(DESK));
            return false;
        }
        self.shift.vote -= dt;
        self.shift.votes.retain(|v| here.contains(&v.0));
        if self.shift.vote > 0.0 && self.shift.votes.len() < here.len() {
            return false;
        }
        self.shift.vote = 0.0;
        sim.truce = false;
        let stay = self.shift.votes.iter().filter(|v| v.1).count();
        if stay * 2 <= here.len() {
            return true;
        }
        // Three minutes more, twice the pay, and all of them.
        (self.shift.overtime, self.left) = (true, OVERTIME_SEC);
        sim.levels.iter_mut().for_each(|l| *l = if *l == 0 { 4 } else { *l + 4 });
        tell(sim, "overtime", 0, Vector::from(DESK));
        false
    }

    pub(super) fn shift_snap(&self, sim: &Sim, enemies: &EnemySystem) -> ShiftSnap {
        let s = &self.shift;
        let g = &s.guard;
        let hatch = Vector::new(SHAFTS[0][0][0], CORE, SHAFTS[0][0][1]);
        // In front of the lens when he looks into it, else a few steps down the hall, seen from the side.
        let cam = sim.data.landmarks.iter().find(|l| g.cam != 0 && l.key == format!("cam_{:02}", g.cam));
        let (p, yaw) = if g.comes > 0.0 {
            (g.from.lerp(hatch, 1.0 - g.comes / COMING), heading(g.from, hatch))
        } else if let Some(l) = cam {
            let at = self.cam_pose(sim, enemies, g.cam, if g.looks { 1.7 } else { 6.0 }).unwrap_or(l.p.into());
            (at, if g.looks { heading(at, l.p.into()) } else { l.yaw + 1.7 })
        } else {
            (Vector::ZERO, 0.0)
        };
        let votes = |stay: bool| s.votes.iter().filter(|v| v.1 == stay).map(|v| v.0).collect();
        ShiftSnap {
            length: self.length,
            handover: if s.seat != 0 && sim.scaling.handover_every > 0.0 { s.handover.max(0.0) } else { -1.0 },
            locked: if s.locked > 0.0 { s.locked } else { -1.0 },
            guard_cam: if g.comes > 0.0 || self.escape { 0 } else { g.cam },
            guard_looks: g.looks,
            guard_comes: g.comes > 0.0,
            guard_p: p.into(),
            guard_yaw: yaw,
            bed: s.bed,
            bed_t: if s.bed != 0 { s.bed_t } else { -1.0 },
            swapped: if s.swapped { SWAPPED } else { [0; 2] },
            lift: s.lift.n,
            lift_way: s.lift.way.max(0.0),
            lift_door: s.lift.door,
            lift_load: s.lift.load,
            visitor: s.visitor,
            drill: if s.drill > 0.0 { s.drill } else { -1.0 },
            drill_open: if s.drill_open > 0.0 { s.drill_open } else { -1.0 },
            vote: if s.vote > 0.0 { s.vote } else { -1.0 },
            stay: votes(true),
            leave: votes(false),
            overtime: s.overtime,
            pager: (s.pager > 0.0).then(|| self.task.as_ref().filter(|t| t.kind == TaskKind::Code).map(|t| t.code)).flatten(),
        }
    }
}

fn heading(a: Vector, b: Vector) -> f32 {
    (b.x - a.x).atan2(b.z - a.z)
}
