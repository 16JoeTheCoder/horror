//! The Horror Director: calm, build, peak, relax. The only thing that spawns monsters outside survival
//! waves. It buys them with a budget, sends them after whoever strayed, and eases off a beaten squad.
use rapier3d::prelude::Vector;

use crate::tune::{self, T};
use crate::arms;
use crate::combat::WEAPONS;
use crate::design::DESIGN;
use crate::dread::Dread;
use crate::enemies::{EnemySystem, dist2, huntable};
use crate::protocol::{EnemyKind, GameEvent, PickupKind};
use crate::sim::Sim;
use crate::torch;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Beat {
    Calm,
    Build,
    Peak,
    Relax,
}

/// Nobody meets a monster in the first seconds of a stage.
const GRACE: f32 = 40.0;
/// How much likelier a player beyond `isolation_dist` from every friend is to be picked.
const STRAY: f32 = 4.0;
/// Seconds between purchases, per beat.
const PACE: [[f32; 2]; 4] = [[10.0, 20.0], [5.0, 10.0], [1.2, 3.0], [99.0, 99.0]];

pub struct Director {
    /// Off for tests and the dev action `calm`: no spawns, no blackouts.
    pub on: bool,
    pub beat: Beat,
    /// 0..1, what the clients score music and shake with.
    pub tension: f32,
    left: f32,
    age: f32,
    buy_t: f32,
    pub blackout_t: f32,
    blackout_cd: f32,
    jammed: Vec<u32>,
    pub dread: Dread,
    pub faults: torch::Faults,
    bait_t: f32,
}

impl Default for Director {
    fn default() -> Self {
        Director { on: true, beat: Beat::Calm, tension: 0.0, left: GRACE + DESIGN.director.calm_sec[0], age: 0.0, buy_t: GRACE, blackout_t: 0.0, blackout_cd: 0.0, jammed: vec![], dread: Dread::default(), faults: torch::Faults::default(), bait_t: BAIT[0] }
    }
}

/// Seconds between two torches left lying as bait.
const BAIT: [f32; 2] = [100.0, 190.0];

/// Share of a full starter load the living squad still has, rifle and pistol together.
pub fn ammo_share(sim: &Sim) -> f32 {
    let full: f32 = (0..2).map(|i| (WEAPONS[i].mag + tune::reserve(i)) as f32).sum();
    let (mut have, mut n) = (0.0, 0.0);
    for p in sim.players.iter().filter(|p| huntable(p)) {
        have += (0..2).map(|i| (p.mag[i] + p.reserve[i]) as f32).sum::<f32>();
        n += full;
    }
    if n > 0.0 { have / n } else { 1.0 }
}

impl Director {
    /// A new stage: everything from the start, except the switch.
    pub fn reset(&mut self) {
        let mut dread = std::mem::take(&mut self.dread);
        dread.reset();
        *self = Director { on: self.on, dread, ..Default::default() };
    }

    /// `intensity` scales the budget: 1 = normal, set by stage, wave and modifiers.
    pub fn tick(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, intensity: f32, dt: f32) {
        if !self.on {
            self.tension = (self.tension - dt * 0.2).max(0.0);
            self.dread.tick(sim, enemies, false, dt);
            self.light(sim, dt);
            return;
        }
        self.age += dt;
        self.left -= dt;
        let hurt = sim.players.iter().any(|p| p.connected && !p.alive());
        let poor = ammo_share(sim) < DESIGN.director.ammo_mercy;
        // A squad on its last rounds or with someone on the floor gets its breather early.
        if self.left <= 0.0 || self.beat == Beat::Peak && (hurt || poor) && self.left < 12.0 {
            self.advance(sim);
        }
        let worst = sim.players.iter().filter(|p| huntable(p)).map(|p| p.fear).fold(0.0, f32::max);
        let base = [0.1, 0.45, 0.9, 0.25][self.beat as usize];
        let want = base * 0.7 + worst * 0.3;
        self.tension += (want - self.tension).clamp(-0.08 * dt, 0.15 * dt);
        self.buy(sim, enemies, intensity * if poor { 0.5 } else { 1.0 }, dt);
        self.hush(sim, enemies, true, dt);
        self.jams(sim);
        self.light(sim, dt);
        self.faults.tick(sim, self.beat == Beat::Peak || self.tension > 0.6, dt);
        self.bait_t -= dt;
        if self.bait_t <= 0.0 && self.beat != Beat::Peak {
            self.bait_t = sim.rng.range(BAIT[0], BAIT[1]);
            if let Some(i) = self.pick(sim) {
                let at = sim.players[i].m.pos;
                enemies.bait(sim, at);
            }
        }
    }

    /// Survival buys its own monsters; mood, jams and the lights still work the same.
    pub fn score(&mut self, sim: &mut Sim, enemies: &EnemySystem, base: f32, dark: bool, dt: f32) {
        let worst = sim.players.iter().filter(|p| huntable(p)).map(|p| p.fear).fold(0.0, f32::max);
        self.tension += (base * 0.7 + worst * 0.3 - self.tension).clamp(-0.08 * dt, 0.15 * dt);
        if self.on {
            self.jams(sim);
        }
        self.hush(sim, enemies, dark && self.on, dt);
        self.light(sim, dt);
    }

    fn hush(&mut self, sim: &mut Sim, enemies: &EnemySystem, dark: bool, dt: f32) {
        if self.dread.tick(sim, enemies, dark, dt) && self.blackout_cd <= 0.0 {
            self.blackout(sim);
        }
    }

    fn advance(&mut self, sim: &mut Sim) {
        let d = &DESIGN.director;
        let (next, span, k) = match self.beat {
            Beat::Calm => (Beat::Build, d.build_sec, T::PaceBuild),
            Beat::Build => (Beat::Peak, d.peak_sec, T::PacePeak),
            Beat::Peak => (Beat::Relax, d.relax_sec, T::PaceRelax),
            Beat::Relax => (Beat::Calm, d.calm_sec, T::PaceCalm),
        };
        self.beat = next;
        self.left = sim.rng.range(span[0], span[1]) * tune::get(k);
        self.buy_t = self.buy_t.min(PACE[next as usize][1]);
    }

    fn buy(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, intensity: f32, dt: f32) {
        self.buy_t -= dt;
        if self.buy_t > 0.0 || self.beat == Beat::Relax {
            return;
        }
        let pace = PACE[self.beat as usize];
        self.buy_t = sim.rng.range(pace[0], pace[1]);
        let Some(prey) = self.pick(sim) else { return };
        let squad = sim.players.iter().filter(|p| huntable(p)).count();
        let d = &DESIGN.director;
        if self.beat != Beat::Peak && self.age > 90.0 && sim.rng.f() < 0.12 && enemies.sneak_extra(sim) {
            return;
        }
        let budget = [d.budget_calm, d.budget_build, d.budget_peak, 0.0][self.beat as usize] * DESIGN.scaling.count[squad.clamp(1, crate::constants::MAX_PLAYERS) - 1] * intensity * tune::get(T::PaceBudget);
        use EnemyKind::*;
        // Each beat has its own cast: scouts first, stalkers while it builds, everything at the peak.
        let cast: &[EnemyKind] = match self.beat {
            Beat::Calm => &[Crawler, Crawler, Lurker],
            Beat::Build => &[Lurker, Lurker, Mimic, Shrieker, Crawler],
            _ => &[Crawler, Crawler, Crawler, Shrieker, Shrieker, Lurker, Mimic, Brute],
        };
        if budget <= 0.0 {
            return;
        }
        let kind = cast[(sim.rng.next_u64() % cast.len() as u64) as usize];
        // The small ones are weather, not enemies: one in four of them still comes.
        if kind == Crawler && sim.rng.f() >= tune::get(T::Crawlers) {
            return;
        }
        let spent = enemies.spent();
        // One is always allowed, so a small squad's budget still buys the expensive ones. Never a Brute.
        if spent + DESIGN.enemies[&kind].cost > budget && (spent > 0.0 || kind == Brute) {
            return;
        }
        let (at, pid) = (sim.players[prey].m.pos, sim.players[prey].pid);
        // Some wait above a path instead of coming.
        if self.beat != Beat::Peak && matches!(kind, Crawler | Lurker) && sim.rng.f() < 0.3 && enemies.perch(sim, kind, at).is_some() {
            return;
        }
        let Some(spot) = enemies.hidden_spot(sim, at) else { return };
        if let Some(id) = enemies.spawn(sim, kind, spot) {
            match self.beat {
                Beat::Peak => enemies.hunt(sim, id, pid, 12.0),
                Beat::Build => enemies.scent(sim, id, pid),
                _ => {}
            }
        }
    }

    /// Whose turn it is. Straying from the squad makes it far more likely to be yours.
    pub fn pick(&self, sim: &mut Sim) -> Option<usize> {
        let near = |i: usize| sim.players.iter().enumerate().any(|(j, q)| j != i && huntable(q) && dist2(q.m.pos, sim.players[i].m.pos) < DESIGN.director.isolation_dist);
        let w: Vec<f32> = (0..sim.players.len()).map(|i| if !huntable(&sim.players[i]) { 0.0 } else if near(i) { 1.0 } else { STRAY } * sim.memory.weight(sim.players[i].pid)).collect();
        let mut at = sim.rng.f() * w.iter().sum::<f32>();
        w.iter().position(|w| {
            at -= w;
            *w > 0.0 && at <= 0.0
        })
    }

    /// A jam at the wrong moment sometimes takes the lights with it.
    fn jams(&mut self, sim: &mut Sim) {
        let d = &DESIGN.director;
        let now: Vec<u32> = sim.players.iter().filter(|p| p.jammed).map(|p| p.pid).collect();
        if now.iter().any(|p| !self.jammed.contains(p)) && self.blackout_cd <= 0.0 && sim.rng.f() < d.blackout_on_jam_chance {
            self.blackout(sim);
        }
        self.jammed = now;
    }

    pub fn blackout(&mut self, sim: &mut Sim) {
        if self.blackout_t > 0.0 {
            return;
        }
        let d = &DESIGN.director;
        self.blackout_t = sim.rng.range(d.blackout_sec[0], d.blackout_sec[1]);
        self.blackout_cd = d.blackout_cooldown;
        sim.events.push(GameEvent::Blackout { on: true });
    }

    fn light(&mut self, sim: &mut Sim, dt: f32) {
        self.blackout_cd -= dt;
        if self.blackout_t > 0.0 {
            self.blackout_t -= dt;
            if self.blackout_t <= 0.0 {
                sim.events.push(GameEvent::Blackout { on: false });
            }
        }
    }
}

/// Something to walk over: rounds left by a dead host while the squad is nearly dry, a pile of scrap, or the magazine
/// somebody threw away at a run.
#[derive(Debug, Clone, Copy)]
pub struct Drop {
    pub id: u32,
    pub pos: Vector,
    pub what: Loot,
    pub age: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Loot {
    /// One magazine per gun, for everybody. Rots away.
    Ammo,
    /// Waits for ever.
    Scrap(u16),
    /// What was left in it, for that gun only.
    Mag { weapon: u8, rounds: u16 },
    /// A burning torch: charge for your own, and perhaps for somebody else a chance.
    Torch,
    /// A fuse core. Taken with F, both hands.
    Core,
    Shotgun,
    /// A part for a gun, by its place in `arms::PARTS`.
    Part(u8),
    /// The squad's one tape recorder.
    Recorder,
}

impl Drop {
    pub fn kind(&self) -> PickupKind {
        match self.what {
            Loot::Ammo => PickupKind::Ammo,
            Loot::Scrap(_) => PickupKind::Scrap,
            Loot::Mag { .. } => PickupKind::Mag,
            Loot::Core => PickupKind::Core,
            Loot::Torch => PickupKind::Torch,
            Loot::Shotgun => PickupKind::Shotgun,
            Loot::Part(k) => arms::PARTS[k as usize].1,
            Loot::Recorder => PickupKind::Recorder,
        }
    }
    fn life(&self) -> f32 {
        match self.what {
            Loot::Ammo => 60.0,
            Loot::Torch => 90.0,
            Loot::Scrap(_) | Loot::Core | Loot::Shotgun | Loot::Part(_) | Loot::Recorder => f32::INFINITY,
            Loot::Mag { .. } => 30.0,
        }
    }
}

const DROP_MAX: usize = 4;
const DROP_REACH: f32 = 1.3;
/// A magazine that just left the hand is not picked up by the same step.
const MAG_REST: f32 = 1.2;

/// Leaves a drop on the ground.
pub fn leave(sim: &mut Sim, pos: Vector, what: Loot) {
    sim.next_drop += 1;
    sim.drops.push(Drop { id: sim.next_drop, pos, what, age: 0.0 });
    sim.drops_changed = true;
}

/// Somebody you got out has left something by the start of the next chapter.
pub fn thanks(sim: &mut Sim) {
    let Some(at) = sim.players.first().map(|p| p.m.pos) else { return };
    let (a, r) = (sim.rng.range(0.0, std::f32::consts::TAU), 2.4);
    let (x, z) = (at.x + a.sin() * r, at.z + a.cos() * r);
    let y = sim.data.height_at(x, z);
    leave(sim, Vector::new(x, y, z), Loot::Scrap(40));
    leave(sim, Vector::new(x + 0.5, y, z), Loot::Torch);
}

/// Mercy ammo, scrap and lost magazines: walk over them.
pub fn drops(sim: &mut Sim, dt: f32) {
    let mercy = ammo_share(sim) < DESIGN.director.ammo_mercy;
    for i in 0..sim.events.len() {
        if let GameEvent::EnemyDied { p, .. } = sim.events[i]
            && mercy
            && sim.drops.iter().filter(|d| d.what == Loot::Ammo).count() < DROP_MAX
        {
            leave(sim, p.into(), Loot::Ammo);
        }
    }
    for k in (0..sim.drops.len()).rev() {
        sim.drops[k].age += dt;
        let d = sim.drops[k];
        if d.what == Loot::Core {
            continue;
        }
        let ready = !matches!(d.what, Loot::Mag { .. }) || d.age > MAG_REST;
        let by = sim.players.iter_mut().find(|p| ready && huntable(p) && p.wants(d.what) && (p.m.pos - d.pos).length() < DROP_REACH);
        let taken = by.map(|p| {
            match d.what {
                Loot::Scrap(n) => p.scrap = p.scrap.saturating_add(n),
                Loot::Ammo => p.restock(),
                Loot::Mag { weapon, rounds } => p.reserve[weapon as usize] += rounds,
                Loot::Torch => p.torch = torch::Torch::new(),
                Loot::Shotgun => p.take_gun(),
                Loot::Part(k) => p.fit(k),
                Loot::Recorder => p.tape = 1,
                Loot::Core => {}
            }
            p.pid
        });
        if let Some(by) = taken {
            sim.events.push(GameEvent::Pickup { id: d.id, by, item: d.kind() });
        }
        if taken.is_some() || d.age > d.life() {
            sim.drops.remove(k);
            sim.drops_changed = true;
        }
    }
}
