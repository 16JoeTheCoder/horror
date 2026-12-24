//! The two that end a chapter. The Matriarch: break both arms, and the throat opens. The Abomination: three arms, and a
//! core that is only bare while it vents. Every blow of theirs is announced where it will land, and there is no spot in
//! an arena that none of them reaches.
use super::*;
use crate::director;
use crate::protocol::TorchFault;

/// Until its arms are gone it cannot be brought below this share of its life.
const FLOOR: f32 = 0.34;
/// What a shot does to it where it is not weak, and where it is.
const HIDE: f32 = 0.25;
const WEAK: f32 = 0.4;
/// Seconds between two moves, by phase.
const REST: [f32; 3] = [4.0, 3.2, 2.4];
/// From this far away it throws.
const FAR: f32 = 8.5;
const SLAM_R: f32 = 3.2;
const THROW_R: f32 = 2.4;
const FLIGHT: f32 = 1.5;
/// The ring runs along the ground this fast, this far. Whoever is in the air lets it pass.
const RING: [f32; 2] = [10.0, 17.0];
const RING_DMG: f32 = 24.0;
const CHARGE: f32 = 12.0;
const CHARGE_SEC: f32 = 1.4;
const DAZED: f32 = 2.2;
const VENT_SEC: f32 = 4.5;
const VENT_EVERY: [f32; 3] = [15.0, 12.0, 9.0];
const ROAR: f32 = 60.0;
/// Company it calls, and how many of the others it wants round it at most.
const CALLS: [usize; 3] = [2, 3, 4];
const COMPANY: usize = 10;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum Move {
    #[default]
    None,
    Slam,
    Throw,
    Call,
    Ring,
    Charge,
    Vent,
    /// Climbing out of wherever it was.
    Rise,
}

#[derive(Debug, Default, Clone, Copy)]
pub struct Boss {
    pub phase: u8,
    pub mv: Move,
    pub t: f32,
    rest: f32,
    vent: f32,
    call: f32,
    /// Where the blows land.
    at: [Vector; 3],
    blows: usize,
    dir: Vector,
    /// Players this move has already hit, by index.
    hit: u8,
    /// Middle and radius of the ground it never leaves; radius 0 = it goes where it likes.
    home: [f32; 3],
}

impl Enemy {
    pub fn is_boss(&self) -> bool {
        matches!(self.kind, EnemyKind::Matriarch | EnemyKind::Abomination)
    }
    fn arms(&self) -> usize {
        self.def.limbs.iter().filter(|l| l.starts_with("arm")).count() - self.lost("arm")
    }
    /// Throat or core, bare right now.
    pub fn bare(&self) -> bool {
        self.arms() == 0 && (self.kind == EnemyKind::Matriarch || self.boss.mv == Move::Vent)
    }
    /// 16 + 16 for each phase + the number of the move.
    pub(super) fn boss_phase(&self) -> u8 {
        16 + self.boss.phase * 16 + self.boss.mv as u8
    }
    /// What a hit on this limb takes from its life.
    pub(super) fn boss_dmg(&self, limb: Option<&str>, dmg: f32) -> f32 {
        let k = match limb {
            Some("throat" | "core") if self.bare() => WEAK,
            Some("throat" | "core") => 0.0,
            Some(l) if l.starts_with("arm") => 0.6,
            _ => HIDE,
        };
        let room = if self.arms() > 0 { (self.hp - self.max_hp * FLOOR).max(0.0) } else { self.hp };
        (dmg * k).min(room)
    }
}

pub(super) fn limb_of(e: &Enemy, up: f32, side: f32, front: f32) -> Option<&'static str> {
    let r = e.def.radius;
    let weak = if e.kind == EnemyKind::Matriarch { ("throat", 0.66, 0.86) } else { ("core", 0.4, 0.72) };
    if side.abs() < r * 0.5 && front > -r * 0.2 && up > weak.1 && up < weak.2 {
        return Some(weak.0);
    }
    if e.kind == EnemyKind::Abomination && front < 0.0 && up > 0.4 && e.has("arm_b") {
        return Some("arm_b");
    }
    if up > 0.86 {
        return Some("head");
    }
    let arm = if side >= 0.0 { "arm_l" } else { "arm_r" };
    (side.abs() >= r * 0.5 && up > 0.25 && e.has(arm)).then_some(arm)
}

impl EnemySystem {
    /// Wakes it in its arena. It climbs out for two seconds, and knows about everybody from then on.
    pub fn wake(&mut self, sim: &mut Sim, kind: EnemyKind, at: Vector, home: [f32; 3]) -> Option<u32> {
        // It never fails to come for want of a place.
        while self.list.len() >= tune::get(T::MobCap) as usize {
            self.list.remove(0);
        }
        let id = self.spawn(sim, kind, at)?;
        let squad = sim.players.iter().filter(|p| p.connected).count().clamp(1, MAX_PLAYERS);
        let e = self.list.last_mut().unwrap();
        e.limb_hp.iter_mut().for_each(|h| *h *= DESIGN.scaling.hp[squad - 1]);
        e.boss = Boss { mv: Move::Rise, home, vent: 9.0, call: 12.0, rest: 1.5, ..Default::default() };
        let at = e.pos;
        self.tell(sim, id, "rise", at, 0.0, 2.0);
        combat::make_noise(sim, NoiseKind::Horn, 0, at, ROAR);
        Some(id)
    }

    /// Life of whichever boss there is, -1 = none.
    pub fn boss_hp(&self) -> f32 {
        self.list.iter().find(|e| e.is_boss() && e.state != S::Dead).map_or(-1.0, |e| e.hp / e.max_hp)
    }

    fn tell(&self, sim: &mut Sim, id: u32, what: &'static str, p: Vector, r: f32, t: f32) {
        sim.events.push(GameEvent::Boss { id, what, p: p.into(), r, t });
    }

    /// Where somebody will be, on the ground.
    fn ahead(sim: &Sim, i: usize, sec: f32) -> Vector {
        let m = &sim.players[i].m;
        let (x, z) = (m.pos.x + m.vel.x * sec, m.pos.z + m.vel.z * sec);
        Vector::new(x, m.pos.y.min(sim.data.height_at(x, z).max(m.pos.y - 1.5)), z)
    }

    pub(super) fn step_boss(&mut self, sim: &mut Sim, e: &mut Enemy, dt: f32) {
        let b = &mut e.boss;
        (b.t, b.rest, b.vent, b.call) = (b.t + dt, b.rest - dt, b.vent - dt, b.call - dt);
        let life = e.hp / e.max_hp;
        let phase = DESIGN.boss_phases.iter().filter(|p| life <= **p).count().max(e.lost("arm").min(2)) as u8;
        if phase > e.boss.phase {
            e.boss.phase = phase;
            (e.boss.call, e.boss.rest) = (0.0, 1.0);
            self.tell(sim, e.id, "phase", e.pos, phase as f32, 0.0);
            // What it was built from falls off it, and some of that is yours.
            for k in 0..=sim.players.iter().filter(|p| p.connected).count() {
                let a = k as f32 * 2.4;
                let [x, z] = self.nav.nearest([e.pos.x + a.sin() * 3.0, e.pos.z + a.cos() * 3.0], 0).unwrap_or(flat(e.pos));
                director::leave(sim, Vector::new(x, sim.data.height_at(x, z), z), director::Loot::Ammo);
            }
        }
        // Hands full, or dazed: that runs by itself, whoever else is left.
        if e.state == S::Grab || e.state == S::Stagger {
            return self.step(sim, e, dt);
        }
        // It never loses anybody: the nearest one in reach of its ground, and now and then another.
        let [hx, hz, hr] = e.boss.home;
        let far = |p: Vector| if hr > 0.0 { ((p.x - hx).hypot(p.z - hz) - hr).max(0.0) } else { 0.0 };
        let prey = sim.players.iter().enumerate().filter(|(_, p)| huntable(p) && p.grabbed_by == 0).min_by(|a, b| {
            let d = |p: &PlayerState| dist2(p.m.pos, e.pos) + far(p.m.pos) * 4.0 - if p.pid == e.target { 3.0 } else { 0.0 };
            d(a.1).total_cmp(&d(b.1))
        });
        let Some((i, _)) = prey else {
            if e.boss.mv == Move::None {
                (e.target, e.vel) = (0, Vector::ZERO);
                e.set(S::Idle);
            }
            return self.go(sim, e, None, dt);
        };
        let (pid, pos) = (sim.players[i].pid, sim.players[i].m.pos);
        e.hunt(pid, pos, SCENT);
        e.sees = pid;
        if e.boss.mv != Move::None {
            return self.play(sim, e, i, dt);
        }
        if e.boss.rest <= 0.0 && matches!(e.state, S::Chase | S::Idle | S::Stalk) && let Some(mv) = self.choose(sim, e, i) {
            return self.begin(sim, e, i, mv);
        }
        if matches!(e.state, S::Idle | S::Stalk) {
            e.set(S::Chase);
        }
        // Not one step beyond its ground: from the edge it throws.
        if far(pos) > 0.5 && dist2(e.pos, pos) > e.def.reach {
            let k = (hr - 0.5) / (pos.x - hx).hypot(pos.z - hz);
            let to = Vector::new(hx + (pos.x - hx) * k, 0.0, hz + (pos.z - hz) * k);
            e.boss.rest = e.boss.rest.min(1.0);
            let on = dist2(e.pos, to) > 1.0;
            return self.go(sim, e, on.then_some((to, e.def.speed)), dt);
        }
        self.step(sim, e, dt);
    }

    fn go(&mut self, sim: &mut Sim, e: &mut Enemy, want: Option<(Vector, f32)>, dt: f32) {
        e.attack_cd = (e.attack_cd - dt).max(0.0);
        let face = sim.players.iter().find(|p| p.pid == e.target).map(|p| heading(e.pos, p.m.pos));
        self.walk(sim, e, want, face, dt);
    }

    fn choose(&self, sim: &mut Sim, e: &Enemy, i: usize) -> Option<Move> {
        let (b, d) = (&e.boss, dist2(e.pos, sim.players[i].m.pos));
        let company = self.list.iter().filter(|o| !o.is_boss() && o.state != S::Dead).count();
        if e.kind == EnemyKind::Abomination && b.vent <= 0.0 {
            return Some(Move::Vent);
        }
        if b.call <= 0.0 && company < COMPANY {
            return Some(Move::Call);
        }
        let lot = sim.rng.f();
        // Up on something, or behind something: no walking there, so it comes from above.
        let away = d > FAR || !sees(sim, e.eye(), sim.players[i].center()) || sim.players[i].m.pos.y > e.pos.y + 1.4;
        match e.kind {
            EnemyKind::Matriarch if e.arms() == 0 => Some(if away && lot < 0.5 { Move::Ring } else { Move::Charge }),
            EnemyKind::Matriarch if away => Some(Move::Throw),
            EnemyKind::Matriarch => Some(Move::Slam),
            _ if away && (lot < 0.45 || sim.players[i].m.pos.y > e.pos.y + 1.4) => Some(Move::Throw),
            _ if away || lot < 0.4 => Some(Move::Charge),
            _ => Some(Move::Ring),
        }
    }

    fn begin(&mut self, sim: &mut Sim, e: &mut Enemy, i: usize, mv: Move) {
        let hurry = 1.0 - 0.12 * e.boss.phase as f32;
        (e.boss.mv, e.boss.t, e.boss.hit, e.boss.blows) = (mv, 0.0, 0, 0);
        e.vel = Vector::ZERO;
        e.set(S::Windup);
        let pos = sim.players[i].m.pos;
        match mv {
            Move::Slam => {
                let to = Self::ahead(sim, i, 0.3) - e.pos;
                let to = e.pos + to * (e.def.reach / to.length().max(e.def.reach));
                (e.boss.at[0], e.boss.blows) = (to, 1);
                self.tell(sim, e.id, "slam", to, SLAM_R, 1.1 * hurry);
            }
            Move::Throw => {
                let who: Vec<usize> = (0..sim.players.len()).filter(|&k| huntable(&sim.players[k]) && k != i).collect();
                for k in std::iter::once(i).chain(who).take(1 + e.boss.phase as usize) {
                    let to = Self::ahead(sim, k, 0.7);
                    e.boss.at[e.boss.blows] = to;
                    e.boss.blows += 1;
                    self.tell(sim, e.id, "throw", to, THROW_R, FLIGHT);
                }
            }
            Move::Call => {
                self.tell(sim, e.id, "call", e.pos, 0.0, 1.2);
                combat::make_noise(sim, NoiseKind::Horn, 0, e.pos, ROAR);
            }
            Move::Ring => self.tell(sim, e.id, "ring", e.pos, RING[1], 0.9 * hurry),
            Move::Charge => {
                e.boss.dir = Vector::new(pos.x - e.pos.x, 0.0, pos.z - e.pos.z).normalize_or_zero();
                self.tell(sim, e.id, "charge", e.pos + e.boss.dir * (CHARGE * CHARGE_SEC), 0.0, 0.8 * hurry);
            }
            Move::Vent => {
                self.tell(sim, e.id, "vent", e.pos, 0.0, VENT_SEC);
                combat::make_noise(sim, NoiseKind::Horn, 0, e.pos, ROAR);
                // What it breathes out is noise, and no lamp likes it.
                for p in sim.players.iter_mut().filter(|p| huntable(p) && dist2(p.m.pos, e.pos) < 22.0) {
                    p.torch.break_for(TorchFault::Flicker, VENT_SEC);
                }
            }
            Move::None | Move::Rise => {}
        }
    }

    fn play(&mut self, sim: &mut Sim, e: &mut Enemy, i: usize, dt: f32) {
        let (t, hurry) = (e.boss.t, 1.0 - 0.12 * e.boss.phase as f32);
        let mut over = false;
        let mut want = None;
        match e.boss.mv {
            Move::Rise => over = t >= 2.0,
            Move::Slam | Move::Throw => {
                let at = if e.boss.mv == Move::Slam { 1.1 * hurry } else { FLIGHT };
                if t >= at && e.boss.blows > 0 {
                    let (n, r) = (std::mem::take(&mut e.boss.blows), if e.boss.mv == Move::Slam { SLAM_R } else { THROW_R });
                    for k in 0..n {
                        let p = e.boss.at[k];
                        self.land(sim, e, p, r);
                    }
                    e.set(S::Attack);
                }
                over = t >= at + 0.6;
            }
            Move::Call => {
                if t >= 1.2 && e.boss.blows == 0 {
                    e.boss.blows = 1;
                    for k in 0..CALLS[e.boss.phase as usize] {
                        let a = k as f32 * 2.4 + t + e.id as f32;
                        let kind = if k == 2 { EnemyKind::Shrieker } else { EnemyKind::Crawler };
                        let at = e.pos + Vector::new(a.sin(), 0.0, a.cos()) * 9.0;
                        if let Some(id) = self.spawn(sim, kind, at) {
                            self.hunt(sim, id, sim.players[i].pid, 20.0);
                        }
                    }
                }
                over = t >= 1.8;
                e.boss.call = 22.0 - 4.0 * e.boss.phase as f32;
            }
            Move::Ring => {
                let run = (t - 0.9 * hurry) * RING[0];
                if run > 0.0 {
                    e.set(S::Attack);
                    for k in 0..sim.players.len() {
                        let p = &sim.players[k];
                        let d = dist2(p.m.pos, e.pos);
                        // On something as high as a table it passes below as well, and then the next thing comes from above.
                        let low = p.m.pos.y - sim.data.height_at(p.m.pos.x, p.m.pos.z) < 0.35;
                        if e.boss.hit & (1 << k) != 0 || !p.connected || p.dead || p.held() || (d - run).abs() > 0.5 || !low {
                            continue;
                        }
                        e.boss.hit |= 1 << k;
                        let dir = Vector::new(p.m.pos.x - e.pos.x, 0.0, p.m.pos.z - e.pos.z).normalize_or_zero();
                        let to = p.m.pos;
                        combat::damage(sim, k, 0, 0, RING_DMG * tune::mob_share(e.kind, M::Damage) * tune::get(T::HurtBosses) * Self::might(sim), to, dir, 6.0, 5.0);
                    }
                }
                over = run > RING[1];
            }
            Move::Charge => {
                let run = t - 0.8 * hurry;
                if run > 0.0 {
                    e.set(S::Attack);
                    let before = e.pos;
                    let mut p = flat(e.pos + e.boss.dir * (CHARGE * dt));
                    self.nav.resolve(&mut p, e.def.radius);
                    let [hx, hz, hr] = e.boss.home;
                    let out = hr > 0.0 && (p[0] - hx).hypot(p[1] - hz) > hr;
                    let y = sim.data.height_at(p[0], p[1]);
                    let steep = (y - e.pos.y).abs() > CHARGE * dt * 1.2;
                    if !out && !steep && self.nav.walkable(p, Nav::size_of(e.def.radius)) {
                        e.pos = Vector::new(p[0], y, p[1]);
                    }
                    e.vel = e.boss.dir * CHARGE;
                    for k in 0..sim.players.len() {
                        let q = &sim.players[k];
                        if e.boss.hit & (1 << k) != 0 || !q.connected || q.dead || q.held() || dist2(q.m.pos, e.pos) > e.def.radius + 0.9 || (q.m.pos.y - e.pos.y).abs() > 2.0 {
                            continue;
                        }
                        e.boss.hit |= 1 << k;
                        let side = Vector::new(q.m.pos.x - e.pos.x, 0.0, q.m.pos.z - e.pos.z).normalize_or_zero();
                        let (to, dir) = (q.center(), (e.boss.dir + side).normalize_or_zero());
                        combat::damage(sim, k, 0, 0, e.bite() * Self::might(sim), to, dir, e.def.knock, e.def.lift);
                    }
                    if dist2(before, e.pos) < CHARGE * dt * 0.3 {
                        // Into a wall: that is the moment.
                        self.tell(sim, e.id, "crash", e.pos, 0.0, DAZED);
                        self.end(e);
                        e.vel = Vector::ZERO;
                        e.set(S::Stagger);
                        e.state_t = 0.4 - DAZED;
                        return;
                    }
                }
                if run > CHARGE_SEC {
                    e.vel = Vector::ZERO;
                    over = true;
                }
                e.yaw = turn(e.yaw, e.boss.dir.x.atan2(e.boss.dir.z), 1.0 - (-9.0 * dt).exp());
                if run > 0.0 && !over {
                    return;
                }
            }
            Move::Vent => {
                over = t >= VENT_SEC;
                e.boss.vent = VENT_EVERY[e.boss.phase as usize];
            }
            Move::None => {}
        }
        if over {
            self.end(e);
            e.set(S::Chase);
            want = Some((sim.players[i].m.pos, e.def.stalk_speed));
        }
        self.go(sim, e, want, dt);
    }

    fn end(&self, e: &mut Enemy) {
        (e.boss.mv, e.boss.t, e.boss.rest) = (Move::None, 0.0, REST[e.boss.phase as usize]);
    }

    /// Pain in the right place breaks off whatever it was doing.
    pub(super) fn maimed(e: &mut Enemy) {
        (e.boss.mv, e.boss.t, e.boss.rest, e.vel) = (Move::None, 0.0, 1.0, Vector::ZERO);
        e.set(S::Stagger);
        e.state_t = 0.4 - 1.4;
    }

    fn might(sim: &Sim) -> f32 {
        DESIGN.scaling.dmg[sim.players.iter().filter(|p| p.connected).count().clamp(1, MAX_PLAYERS) - 1]
    }

    /// A fist, or a signpost out of the sky. It breaks what stands there, and no roof helps.
    fn land(&mut self, sim: &mut Sim, e: &Enemy, at: Vector, r: f32) {
        self.tell(sim, e.id, "land", at, r, 0.0);
        combat::make_noise(sim, NoiseKind::Fall, 0, at, 30.0);
        for k in 0..sim.players.len() {
            let p = &sim.players[k];
            let d = dist2(p.m.pos, at);
            if !p.connected || p.dead || p.held() || d > r || (p.m.pos.y - at.y).abs() > 2.6 {
                continue;
            }
            let dir = if d > 0.1 { Vector::new(p.m.pos.x - at.x, 0.0, p.m.pos.z - at.z) / d } else { Vector::new(e.yaw.sin(), 0.0, e.yaw.cos()) };
            let to = p.center();
            combat::damage(sim, k, 0, 0, e.bite() * Self::might(sim) * (1.0 - 0.4 * d / r), to, dir, e.def.knock * 0.7, e.def.lift);
        }
        let near: Vec<u32> = sim.structures.iter().filter(|s| (s.p[0] - at.x).hypot(s.p[2] - at.z) < r + 0.6).map(|s| s.id).collect();
        for id in near {
            build::damage(sim, id, e.def.dmg * 3.0, Vector::Y * 3.0);
        }
        for k in 0..sim.breakables.len() {
            let p = sim.data.breakables[k].p;
            if sim.breakables[k].collider.is_some() && (p[0] - at.x).hypot(p[2] - at.z) < r {
                sim.hitter = 0;
                breakables::damage(sim, k, e.def.dmg * 2.0, p.into(), Vector::Y * 3.0);
            }
        }
    }
}
