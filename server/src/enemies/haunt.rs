//! CS15: the six haunters. Two or three of them belong to a match. They do not die: shot often enough they scream, go up in black
//! smoke and come back from somewhere else half a minute later. Whoever is alone is whom they want.
use super::*;
use crate::design::ArchetypeDef;
use crate::protocol::{ArchetypeId as A, InteractKind, MapId};

/// The first of them is with the squad up to this many seconds later than set, the others follow.
const FIRST: f32 = 20.0;
const NEXT: f32 = 14.0;
/// CS19. The Widowmaker comes this long after the first of the six, when the map has woods.
const WIDOW_AFTER: f32 = 8.0;
/// Further than this from every friend, a player is this much likelier to be the one.
const RETHINK: f32 = 1.0;
/// A hunt that catches nobody ends in smoke as well: dread needs its quiet.
const QUIET: [f32; 2] = [16.0, 26.0];
/// Units of stagger, body and head, by weapon slot. A blast is worth a whole one.
const BITE: [[f32; 2]; 4] = [[1.0, 1.8], [0.25, 0.55], [0.4, 0.7], [0.2, 0.32]];
const BLAST: f32 = 40.0;
/// A pistol shot to the head stops it for a breath, now and then, and never twice in a row.
const FLINCH: f32 = 0.30;
const FLINCH_SEC: f32 = 0.65;
const FLINCH_CD: f32 = 4.0;
/// Spindle: half the cone of a torch, how far that counts, how long after the light has gone it runs, and how much faster.
const CONE: f32 = 0.90;
const LIT: f32 = 24.0;
const DARK: f32 = 0.35;
const BURST: [f32; 2] = [2.6, 1.45];
/// Hollow: where it walks behind you, and how long you may look at it.
const BEHIND: f32 = 15.0;
const GAZE: f32 = 1.5;
const GAZE_DIST: f32 = 15.0;
/// Seamstress: forgets a sound after this long, and hears nobody who neither moves nor speaks.
const ECHO: f32 = 1.6;
const FAR: f32 = 1e6;

#[derive(Debug, Clone, Default)]
pub struct Haunt {
    pub id: Option<A>,
    pub meter: f32,
    flinch_cd: f32,
    flinch_t: f32,
    /// Hollow: still looks like one of you.
    pub masked: bool,
    gaze_t: f32,
    /// Spindle: held by a light, and for how long it has been free.
    lit: bool,
    free_t: f32,
    /// Seamstress: seconds since its last sound.
    echo_t: f32,
    hunt_t: f32,
    /// Seconds until it is back, while it is `away`.
    away_t: f32,
}

pub fn archetype(k: EnemyKind) -> Option<A> {
    Some(match k {
        EnemyKind::Confessor => A::Confessor,
        EnemyKind::Spindle => A::Spindle,
        EnemyKind::Seamstress => A::Seamstress,
        EnemyKind::FrameSkip => A::FrameSkip,
        EnemyKind::Hollow => A::Hollow,
        EnemyKind::Warden => A::Warden,
        EnemyKind::Widowmaker => A::Widowmaker,
        _ => return None,
    })
}
pub fn body_of(a: A) -> EnemyKind {
    match a {
        A::Confessor => EnemyKind::Confessor,
        A::Spindle => EnemyKind::Spindle,
        A::Seamstress => EnemyKind::Seamstress,
        A::FrameSkip => EnemyKind::FrameSkip,
        A::Hollow => EnemyKind::Hollow,
        A::Warden => EnemyKind::Warden,
        A::Widowmaker => EnemyKind::Widowmaker,
    }
}

impl Haunt {
    pub fn of(kind: EnemyKind) -> Haunt {
        let id = archetype(kind);
        Haunt { id, masked: id == Some(A::Hollow), free_t: 9.0, echo_t: 9.0, ..Default::default() }
    }
    fn def(&self) -> Option<&'static ArchetypeDef> {
        self.id.map(|a| &DESIGN.archetypes[&a])
    }
}

impl Enemy {
    /// What one of its blows takes, before the size of the squad and the hour.
    pub(super) fn bite(&self) -> f32 {
        let by = if self.is_boss() { T::HurtBosses } else if self.is_haunter() { T::HurtHaunters } else { T::HurtMonsters };
        tune::mob(self.kind, M::Damage) * tune::get(by)
    }
    pub fn is_haunter(&self) -> bool {
        self.haunt.id.is_some()
    }
    pub fn girth(&self) -> f32 {
        self.def.radius
    }
    /// Something a camera would take for a body on its feet.
    pub fn solid_here(&self) -> bool {
        !matches!(self.state, S::Dead | S::Recoil) && !self.disguised && !self.perched()
    }
    pub fn hunting(&self) -> bool {
        matches!(self.state, S::Chase | S::Windup | S::Attack)
    }
}

/// The ones that walk through walls and wards. The Widowmaker stays with its trees (`widow.rs`).
const ALL: [A; 6] = [A::Confessor, A::Spindle, A::Seamstress, A::FrameSkip, A::Hollow, A::Warden];

/// Which of them this match has, and when they come.
#[derive(Debug, Default)]
pub struct Haunts {
    pub pool: Vec<A>,
    /// Seconds of play. A stage that starts again does not start this again.
    pub age: f32,
    next: f32,
    sent: usize,
    think: f32,
    was_dark: bool,
    /// CS19. This match has a Widowmaker in it, and seconds of play until it comes; it is not one of the six.
    pub widow: bool,
    widow_next: f32,
}

impl Haunts {
    /// `custom`: how keen the host wants each of them. Then nothing is left to chance: all that are not 0, the keenest first.
    pub fn choose(sim: &mut Sim, custom: bool) -> Haunts {
        if custom {
            let mut all: Vec<A> = ALL.into_iter().filter(|a| sim.levels[*a as usize] > 0).collect();
            all.sort_by_key(|a| std::cmp::Reverse(sim.levels[*a as usize]));
            let next = tune::get(T::HaunterFirst) + sim.rng.range(0.0, FIRST);
            let widow = crate::enemies::widow::woods(sim);
            return Haunts { pool: all, next, widow, widow_next: next + WIDOW_AFTER, ..Default::default() };
        }
        let mut all = vec![A::Confessor, A::Spindle, A::Seamstress, A::Hollow, A::Warden];
        for i in (1..all.len()).rev() {
            all.swap(i, (sim.rng.next_u64() % (i as u64 + 1)) as usize);
        }
        let (few, many) = (tune::get(T::HaunterFew) as usize, tune::get(T::HaunterMany) as usize);
        let (few, many) = (few.min(many), few.max(many));
        let n = few + (sim.rng.next_u64() % (many - few + 1) as u64) as usize;
        all.truncate(n);
        // Rare, and never two of it: one that stutters is a nightmare, two are a bad connection.
        if n > all.len() {
            all.push(A::FrameSkip);
        } else if sim.rng.f() < 0.3
            && let Some(last) = all.last_mut()
        {
            *last = A::FrameSkip;
        }
        // The Widowmaker is one more, and only where there are trees: the six keep their own numbers.
        let next = tune::get(T::HaunterFirst) + sim.rng.range(0.0, FIRST);
        let widow = crate::enemies::widow::woods(sim);
        Haunts { pool: all, next, widow, widow_next: next + WIDOW_AFTER, ..Default::default() }
    }

    /// After six there are no favourites.
    pub fn everybody(&mut self) {
        self.pool.extend(ALL.into_iter().filter(|a| !self.pool.contains(a)).collect::<Vec<_>>());
        self.next = self.next.min(self.age + 3.0);
    }

    /// What their blows are worth so early.
    pub fn mercy(&self) -> f32 {
        let low = tune::get(T::MercyDamage);
        low + (1.0 - low) * ((self.age - tune::get(T::MercyUntil)) / tune::get(T::MercyRamp)).clamp(0.0, 1.0)
    }

    /// dark = the hour is theirs. On the first day of a siege they come anyway: nobody walks round an empty map.
    pub fn tick(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dark: bool, dt: f32) {
        self.age += dt;
        self.was_dark |= dark;
        sim.mercy = self.mercy();
        let asleep = !dark && self.was_dark || enemies.boss_hp() >= 0.0;
        if asleep {
            enemies.hush_haunters(sim);
            return;
        }
        if self.sent < self.pool.len() && self.age >= self.next {
            let kind = body_of(self.pool[self.sent]);
            if enemies.send_haunter(sim, kind) {
                self.sent += 1;
                self.next = self.age + NEXT;
            }
        }
        if self.widow && self.age >= self.widow_next && enemies.send_haunter(sim, EnemyKind::Widowmaker) {
            self.widow = false;
        }
        enemies.haunters_return(sim, dt);
        self.think -= dt;
        if self.think <= 0.0 {
            self.think = RETHINK;
            enemies.pick_off(sim);
        }
    }

    /// A stage begins again with an empty map.
    pub fn again(&mut self) {
        (self.sent, self.next) = (0, self.age + tune::get(T::HaunterFirst));
    }
}

/// How likely it is to be you. Nobody within 18 m, and it is.
fn stray(sim: &Sim, i: usize) -> f32 {
    let me = &sim.players[i];
    let friends = || sim.players.iter().filter(|q| q.pid != me.pid && q.connected && q.alive());
    if friends().next().is_some() && friends().all(|q| dist2(q.m.pos, me.m.pos) > sim.scaling.isolation_dist) { tune::get(T::HaunterStray).max(1.001) } else { 1.0 }
}

/// How keen this one is tonight: 10 as designed, 0 not at all, more than 20 only after six.
fn keen(sim: &Sim, kind: EnemyKind) -> f32 {
    archetype(kind).map_or(10.0, |a| sim.levels[a as usize] as f32)
}
/// How much faster one that is keen walks.
pub(super) fn haste(sim: &Sim, kind: EnemyKind) -> f32 {
    0.8 + 0.02 * keen(sim, kind)
}

/// Is a torch on it?
fn lit(sim: &Sim, at: Vector, up: f32) -> bool {
    let body = at + Vector::Y * up;
    if sim.glare.iter().any(|(from, way)| { let to = body - *from; to.length() < LIT && to.normalize_or_zero().dot(*way) > 0.75 && sees(sim, *from, body) }) {
        return true;
    }
    sim.players.iter().any(|p| p.connected && p.alive() && p.locker == 0 && p.torch.beam > 0.3 && (p.m.pos - at).length() < LIT && watched_by(p, body, CONE) && sees(sim, p.eye(), body))
}

/// Does this one give itself away right now? A slide being hammered, a magazine, a voice.
fn audible(p: &PlayerState) -> bool {
    p.jammed && p.jam_idle < 0.5 || p.reload_t > 0.0 || p.voice_level > VOICE_NOISE_MIN && !p.holding() || p.input.fire
}

impl EnemySystem {
    /// Somewhere nobody looks. St. Jude has holes in its walls for that.
    fn den(&self, sim: &mut Sim, prey: Vector) -> Option<Vector> {
        if sim.data.map == MapId::StJude {
            let holes: Vec<Vector> = crate::maps::st_jude::HOLES.iter().flat_map(|w| w.iter()).map(|&[x, z]| Vector::new(x, sim.data.height_at(x, z), z)).filter(|at| {
                sim.players.iter().filter(|p| huntable(p)).all(|p| (p.m.pos - *at).length() > 11.0) && !self.seen(sim, *at)
            }).collect();
            return (!holes.is_empty()).then(|| holes[(sim.rng.next_u64() % holes.len() as u64) as usize]);
        }
        self.hidden_spot(sim, prey)
    }

    fn heart(sim: &Sim) -> Option<Vector> {
        let who: Vec<Vector> = sim.players.iter().filter(|p| huntable(p)).map(|p| p.m.pos).collect();
        (!who.is_empty()).then(|| who.iter().fold(Vector::ZERO, |a, b| a + *b) / who.len() as f32)
    }

    pub fn send_haunter(&mut self, sim: &mut Sim, kind: EnemyKind) -> bool {
        // The Widowmaker has its own place and its own mind.
        if kind == EnemyKind::Widowmaker {
            return self.send_widow(sim);
        }
        // Never a second Frame-Skip, wherever it is.
        if kind == EnemyKind::FrameSkip && self.list.iter().chain(&self.away).any(|e| e.kind == kind) {
            return true;
        }
        let Some(i) = self.quarry_of(sim, kind) else { return false };
        let (pid, at) = (sim.players[i].pid, sim.players[i].m.pos);
        // The Spindle would rather wait above.
        if kind == EnemyKind::Spindle && sim.rng.f() < 0.4 && self.perch(sim, kind, at).is_some() {
            return true;
        }
        let Some(spot) = self.den(sim, at) else { return false };
        let Some(id) = self.spawn(sim, kind, spot) else { return false };
        let lead = Self::heart(sim).unwrap_or(at);
        let e = self.list.iter_mut().find(|e| e.id == id).unwrap();
        e.hunt(pid, lead, if kind == EnemyKind::Seamstress { 0.0 } else { SCENT });
        e.set(S::Stalk);
        true
    }

    fn quarry_of(&self, sim: &mut Sim, kind: EnemyKind) -> Option<usize> {
        // It has nobody's voice to go by but it has learnt who will not be missed.
        if kind == EnemyKind::Hollow
            && let Some(i) = sim.players.iter().position(|p| p.pid == sim.quietest && huntable(p))
        {
            return Some(i);
        }
        let w: Vec<f32> = (0..sim.players.len()).map(|i| {
            let s = stray(sim, i);
            if huntable(&sim.players[i]) { if kind == EnemyKind::FrameSkip { s * s } else { s } } else { 0.0 }
        }).collect();
        let mut at = sim.rng.f() * w.iter().sum::<f32>();
        w.iter().position(|w| { at -= w; *w > 0.0 && at <= 0.0 })
    }

    /// Once a second: whoever wandered off is what they turn to. What has found somebody keeps them.
    fn pick_off(&mut self, sim: &mut Sim) {
        for k in 0..self.list.len() {
            let e = &self.list[k];
            if !e.is_haunter() || e.kind == EnemyKind::Widowmaker || e.guard.pid != 0 || e.perched() || !matches!(e.state, S::Idle | S::Stalk) {
                continue;
            }
            // One that lies in wait is not called away.
            if e.state == S::Idle && e.wander_t > 9.0 {
                continue;
            }
            let (kind, target, at) = (e.kind, e.target, e.pos);
            let lone = sim.players.iter().position(|p| p.pid == target).is_some_and(|i| huntable(&sim.players[i]) && stray(sim, i) > 1.0);
            if lone {
                continue;
            }
            let straggler = (0..sim.players.len()).filter(|&i| huntable(&sim.players[i]) && stray(sim, i) > 1.0).min_by(|a, b| dist2(sim.players[*a].m.pos, at).total_cmp(&dist2(sim.players[*b].m.pos, at)));
            let i = match straggler {
                Some(i) => Some(i),
                None if target == 0 => self.quarry_of(sim, kind),
                None => None,
            };
            let Some(i) = i else { continue };
            let (pid, to) = (sim.players[i].pid, sim.players[i].m.pos);
            let near = Self::heart(sim).unwrap_or(to);
            let e = &mut self.list[k];
            if kind == EnemyKind::Seamstress {
                // It is not told where you are. It drifts to where people are, and listens.
                if e.haunt.echo_t > ECHO && e.wander_t <= 0.0 {
                    e.lead = near;
                    e.wander_t = 5.0;
                }
            } else {
                e.hunt(pid, to, SCENT);
                e.set(S::Stalk);
            }
        }
    }

    /// It stands still for a while, whatever happens, with somebody's face on.
    pub fn double(&mut self, sim: &Sim, at: Vector, pid: u32, stand: f32) -> Option<u32> {
        let id = self.spawn(sim, EnemyKind::Hollow, at)?;
        let p = sim.players.iter().find(|p| p.pid == pid)?;
        let e = self.list.last_mut()?;
        (e.target, e.lead, e.haunt.flinch_t) = (pid, p.m.pos, stand);
        e.hunt(pid, p.m.pos, SCENT);
        e.set(S::Stalk);
        e.yaw = heading(at, p.m.pos);
        Some(id)
    }

    /// One that has nobody yet stands here now, facing `to`, until it notices somebody. Only where nobody sees it come.
    pub fn lie_in_wait(&mut self, sim: &mut Sim, at: Vector, to: Vector) -> bool {
        let Some(at) = self.floor(sim, [at.x, at.z]).filter(|p| dist2(*p, at) < 1.0) else { return false };
        if self.in_view(sim, at + Vector::Y) || sim.players.iter().any(|p| huntable(p) && dist2(p.m.pos, at) < 2.0) {
            return false;
        }
        let k = match (0..self.list.len()).find(|&k| { let e = &self.list[k]; e.is_haunter() && e.kind != EnemyKind::Widowmaker && !e.haunt.masked && e.guard.pid == 0 && !e.perched() && matches!(e.state, S::Idle | S::Stalk) && !self.in_view(sim, e.pos) }) {
            Some(k) => k,
            None => {
                let Some(k) = self.away.iter().position(|e| !matches!(e.kind, EnemyKind::Hollow | EnemyKind::Widowmaker)) else { return false };
                let mut e = self.away.remove(k);
                e.haunt = Haunt::of(e.kind);
                (e.vel, e.limbs, e.sees, e.attack_cd, e.perch, e.guard) = (Vector::ZERO, 0, 0, 1.0, Perch::No, Default::default());
                self.list.push(e);
                self.list.len() - 1
            }
        };
        let e = &mut self.list[k];
        (e.pos, e.was, e.vel, e.lead, e.target, e.heard, e.wander_t) = (at, flat(at), Vector::ZERO, at, 0, sim.tick, 25.0);
        e.yaw = heading(at, to);
        e.set(S::Idle);
        true
    }

    /// Black smoke, and gone.
    fn banish(&mut self, sim: &mut Sim, k: usize, sec: f32) {
        let mut e = self.list.remove(k);
        sim.events.push(GameEvent::Haunt { id: e.id, archetype: e.haunt.id.unwrap(), what: "vanish", p: e.pos.into() });
        if let Some(g) = e.grip.take()
            && let Some(i) = sim.players.iter().position(|p| p.pid == g.pid && p.grabbed_by == e.id)
        {
            grab::release(sim, i, None, g.drag, End::Saved);
        }
        e.haunt.away_t = sec;
        self.away.push(e);
    }

    /// Those who have screamed enough, and those who found nobody.
    pub(super) fn banishing(&mut self, sim: &mut Sim) {
        for k in (0..self.list.len()).rev() {
            let e = &self.list[k];
            if e.kind == EnemyKind::Widowmaker {
                continue;
            }
            let Some(def) = e.haunt.def() else { continue };
            if e.state == S::Recoil && e.state_t >= def.recoil_sec {
                let sec = sim.rng.range(def.banish_sec[0], def.banish_sec[1]) * tune::get(T::HaunterAway) * (1.6 - 0.06 * keen(sim, self.list[k].kind)).max(0.2);
                self.banish(sim, k, sec);
            } else if e.haunt.hunt_t > tune::get(T::HaunterHunt) && matches!(e.state, S::Chase | S::Stalk) {
                let sec = sim.rng.range(QUIET[0], QUIET[1]);
                self.banish(sim, k, sec);
            }
        }
    }

    fn haunters_return(&mut self, sim: &mut Sim, dt: f32) {
        for k in (0..self.away.len()).rev() {
            if self.away[k].kind == EnemyKind::Widowmaker {
                self.away.remove(k);
                continue;
            }
            self.away[k].haunt.away_t -= dt;
            if self.away[k].haunt.away_t > 0.0 || self.list.len() >= tune::get(T::MobCap) as usize {
                continue;
            }
            let kind = self.away[k].kind;
            let Some(i) = self.quarry_of(sim, kind) else { continue };
            let (pid, at) = (sim.players[i].pid, sim.players[i].m.pos);
            let Some(spot) = self.den(sim, at) else { continue };
            let Some([x, z]) = self.nav.nearest(flat(spot), Nav::size_of(DESIGN.enemies[&kind].radius)) else { continue };
            let mut e = self.away.remove(k);
            e.haunt = Haunt::of(kind);
            e.pos = Vector::new(x, sim.data.height_at(x, z), z);
            (e.was, e.vel, e.limbs, e.sees, e.attack_cd, e.perch, e.heard, e.guard) = ([x, z], Vector::ZERO, 0, 0, 1.0, Perch::No, sim.tick, Default::default());
            e.hunt(pid, at, if kind == EnemyKind::Seamstress { 0.0 } else { SCENT });
            (e.state, e.state_t) = (S::Stalk, 0.0);
            sim.events.push(GameEvent::Haunt { id: e.id, archetype: e.haunt.id.unwrap(), what: "back", p: e.pos.into() });
            self.list.push(e);
        }
    }

    /// Daylight, or something bigger has the floor.
    pub fn hush_haunters(&mut self, sim: &mut Sim) {
        for k in (0..self.list.len()).rev() {
            if self.list[k].is_haunter() && self.list[k].kind != EnemyKind::Widowmaker {
                let sec = sim.rng.range(12.0, 24.0);
                self.banish(sim, k, sec);
            }
        }
    }

    /// Hit. True = it was one of them, and there is nothing else to do.
    pub(super) fn wound(sim: &mut Sim, e: &mut Enemy, h: &Hit, weak: bool) -> bool {
        let Some(def) = e.haunt.def() else { return false };
        if e.state == S::Recoil {
            return true;
        }
        let blast = !(1..=4).contains(&h.weapon);
        let limit = tune::mob(e.kind, M::Health) * tune::get(T::HaunterHits) * sim.scaling.stagger_mult * { let k = keen(sim, e.kind); if k < 10.0 { 0.7 + 0.03 * k } else { 0.6 + 0.04 * k } };
        let units = if blast { if h.dmg >= BLAST { limit } else { h.dmg / BLAST } } else { BITE[h.weapon as usize - 1][weak as usize] * if weak { def.head_dmg_mult } else { def.body_dmg_mult } * tune::gun(h.weapon as usize - 1, G::Drive) };
        e.haunt.meter += units;
        if e.haunt.masked {
            Self::drop_mask(sim, e, h.by);
        }
        if e.haunt.meter >= limit - 1e-4 {
            e.set(S::Recoil);
            (e.state_t, e.vel) = (0.0, Vector::ZERO);
            if let Perch::Sit | Perch::Tell(_) | Perch::Fall(..) = e.perch {
                (e.perch, e.pos.y) = (Perch::No, sim.data.height_at(e.pos.x, e.pos.z));
            }
            if let Some(g) = e.grip.take()
                && let Some(i) = sim.players.iter().position(|p| p.pid == g.pid && p.grabbed_by == e.id)
            {
                grab::release(sim, i, Some(e), g.drag, End::Saved);
            }
            if e.kind == EnemyKind::Widowmaker {
                e.widow.owed = 0;
            }
            sim.events.push(GameEvent::Haunt { id: e.id, archetype: e.haunt.id.unwrap(), what: "stagger", p: e.pos.into() });
            return true;
        }
        if h.weapon == 2 && weak && e.haunt.flinch_cd <= 0.0 && sim.rng.f() < FLINCH {
            (e.haunt.flinch_t, e.haunt.flinch_cd) = (FLINCH_SEC, FLINCH_CD);
        }
        if e.kind != EnemyKind::Warden {
            e.vel += Vector::new(h.dir.x, 0.0, h.dir.z).normalize_or_zero() * (h.knock * 70.0 / e.def.mass).min(5.0);
        }
        // Now it knows who. The Widowmaker has no quarry: it only answers loud things, and is a tree again.
        if e.kind != EnemyKind::Widowmaker
            && e.grip.is_none()
            && !e.perched()
            && let Some(p) = sim.players.iter().find(|p| p.pid == h.by && huntable(p))
        {
            e.haunt.echo_t = 0.0;
            e.guard = Default::default();
            e.hunt(p.pid, p.m.pos, if e.kind == EnemyKind::Seamstress { 0.0 } else { SCENT });
            if matches!(e.state, S::Idle | S::Stalk) {
                e.set(S::Chase);
            }
        }
        true
    }

    fn drop_mask(sim: &mut Sim, e: &mut Enemy, pid: u32) {
        e.haunt.masked = false;
        if let Some(p) = sim.players.iter().find(|p| p.pid == pid && huntable(p)) {
            e.hunt(pid, p.m.pos, SCENT);
        }
        e.set(S::Chase);
        speak(sim, e);
    }

    /// What each of them does differently. After the shared states, before it walks.
    pub(super) fn haunting(&mut self, sim: &mut Sim, e: &mut Enemy, prey: Option<usize>, want: &mut Option<(Vector, f32)>, face: &mut Option<f32>, dt: f32) {
        let h = &mut e.haunt;
        for t in [&mut h.flinch_cd, &mut h.flinch_t] {
            *t = (*t - dt).max(0.0);
        }
        h.echo_t += dt;
        h.hunt_t = if matches!(e.state, S::Chase | S::Windup | S::Attack) { h.hunt_t + dt } else { (h.hunt_t - dt).max(0.0) };
        if e.state == S::Recoil || h.flinch_t > 0.0 {
            *want = None;
            return;
        }
        match e.kind {
            EnemyKind::Spindle => {
                let on = lit(sim, e.pos, e.def.height * 0.6);
                e.haunt.free_t = if on { 0.0 } else { e.haunt.free_t + dt };
                e.haunt.lit = on || e.haunt.lit && e.haunt.free_t < DARK;
                if e.haunt.lit {
                    // Dead still, in the middle of whatever it was doing.
                    (*want, *face, e.vel) = (None, None, Vector::ZERO);
                    if matches!(e.state, S::Windup) {
                        e.set(S::Chase);
                        e.attack_cd = e.attack_cd.max(0.4);
                    }
                } else if let Some((_, speed)) = want.as_mut().filter(|_| e.haunt.free_t < DARK + BURST[0] && e.state != S::Idle) {
                    *speed = e.def.speed * BURST[1];
                }
                // Whoever has shut themselves in is only wrapped up.
                if prey.is_none() && !e.haunt.lit {
                    Self::to_locker(sim, e, want, face);
                }
            }
            EnemyKind::Seamstress => {
                let heard = prey.is_some_and(|i| { let (p, r) = (&sim.players[i], crate::steps::loudness(&sim.players[i])); dist2(p.m.pos, e.pos) < if audible(p) { 14.0 } else { r.min(14.0) } });
                if heard {
                    (e.haunt.echo_t, e.lead, e.lost_t) = (0.0, sim.players[prey.unwrap()].m.pos, 0.0);
                }
                // It stands where the last sound was, and turns its head.
                if e.haunt.echo_t > ECHO && matches!(e.state, S::Chase | S::Windup | S::Stalk) && dist2(e.lead, e.pos) < e.def.reach {
                    (*want, *face, e.target) = (None, None, 0);
                    e.set(S::Idle);
                    e.wander_t = 3.5;
                } else if e.state == S::Stalk && e.haunt.echo_t < 0.5 {
                    e.set(S::Chase);
                }
            }
            EnemyKind::Hollow if e.haunt.masked => {
                (*want, *face) = (None, None);
                let Some(i) = prey else { return };
                let p = &sim.players[i];
                let (pid, d) = (p.pid, dist2(e.pos, p.m.pos));
                let to = p.m.pos - combat::aim_dir(p.m.yaw, 0.0) * BEHIND;
                // At your pace, and it stops when you stop.
                let pace = p.m.vel.x.hypot(p.m.vel.z);
                if dist2(to, e.pos) > 2.0 && (pace > 0.5 || d > BEHIND + 5.0) {
                    *want = Some((to, pace.clamp(1.6, SPRINT_SPEED)));
                }
                *face = Some(heading(e.pos, p.m.pos));
                let eye = e.eye();
                let gazer = sim.players.iter().find(|q| huntable(q) && (q.m.pos - e.pos).length() < GAZE_DIST && watched_by(q, eye, 0.965) && sees(sim, q.eye(), eye)).map(|q| q.pid);
                e.haunt.gaze_t = if gazer.is_some() { e.haunt.gaze_t + dt } else { (e.haunt.gaze_t - dt * 0.5).max(0.0) };
                if e.voice_cd <= 0.0 && d < MIMIC_VOICE_RANGE {
                    speak(sim, e);
                }
                if let Some(pid) = gazer.filter(|_| e.haunt.gaze_t > GAZE) {
                    Self::drop_mask(sim, e, pid);
                } else if d < 4.0 || stray(sim, i) > 1.0 && e.state_t > 12.0 && d < 9.0 {
                    Self::drop_mask(sim, e, pid);
                }
            }
            EnemyKind::Warden => {
                // Weight: it never hurries, and nothing hurries it.
                if let Some((_, speed)) = want.as_mut().filter(|_| e.state == S::Chase) {
                    *speed = SPRINT_SPEED * 0.85;
                }
                if prey.is_none() {
                    Self::to_locker(sim, e, want, face);
                }
            }
            _ => {}
        }
    }

    /// It knows somebody is in one of these, and stands in front of the right one. What happens then: `locker.rs`.
    fn to_locker(sim: &Sim, e: &Enemy, want: &mut Option<(Vector, f32)>, face: &mut Option<f32>) {
        let near = sim.players.iter().filter(|p| p.alive() && p.locker != 0 && dist2(p.m.pos, e.pos) < 14.0).min_by(|a, b| dist2(a.m.pos, e.pos).total_cmp(&dist2(b.m.pos, e.pos)));
        let Some(d) = near.and_then(|t| sim.data.interacts.iter().find(|i| i.id == t.locker && i.kind == InteractKind::Locker)) else { return };
        let to = Vector::new(d.p[0] + d.yaw.sin() * 1.1, e.pos.y, d.p[2] + d.yaw.cos() * 1.1);
        *want = (dist2(to, e.pos) > 0.5).then_some((to, e.def.stalk_speed));
        *face = Some(d.yaw + std::f32::consts::PI);
    }
    /// Can it open a locker right now? The Spindle not in the light.
    pub(crate) fn pries(e: &Enemy) -> bool {
        e.state != S::Recoil && (e.kind == EnemyKind::Warden || e.kind == EnemyKind::Spindle && !e.haunt.lit)
    }

    /// Eyes and ears of those who have none, or need none. True = the common senses do not apply.
    pub(super) fn haunt_sense(sim: &Sim, e: &mut Enemy) -> bool {
        if e.haunt.masked || e.state == S::Recoil {
            return true;
        }
        if e.kind != EnemyKind::Seamstress {
            return false;
        }
        let ear = flat(e.pos);
        let loud = |n: &NoiseEvent| 1.0 - (n.pos[0] - ear[0]).hypot(n.pos[2] - ear[1]) / (n.radius * e.def.hearing * tune::get(T::MobHearing)).max(0.01);
        let n = sim.noise.recent().filter(|n| n.tick > e.heard && loud(n) > 0.0 && sim.players.iter().any(|p| p.pid == n.source && huntable(p))).max_by(|a, b| loud(a).total_cmp(&loud(b))).copied();
        e.heard = e.heard.max(sim.tick);
        e.sees = 0;
        if let Some(n) = n {
            // Straight at it, whoever it was, and it lets go of whoever it had.
            e.hunt(n.source, Vector::from(n.pos), 0.0);
            e.haunt.echo_t = 0.0;
            if matches!(e.state, S::Idle | S::Stalk) {
                e.guard = Default::default();
                e.set(S::Chase);
            }
        }
        true
    }

    /// Farther than any map, for `min_by`.
    pub fn nearest_haunter(&self, at: Vector) -> f32 {
        self.list.iter().filter(|e| e.is_haunter() && e.state != S::Recoil).map(|e| dist2(e.pos, at)).fold(FAR, f32::min)
    }
}
