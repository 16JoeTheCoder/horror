//! Gallows Hill: short warm days to scavenge and build, long nights that buy monsters with a growing budget.
use crate::tune::{self, T};
use crate::breakables;
use crate::combat;
use crate::constants::*;
use crate::design::{DESIGN, SurvivalDef};
use crate::director::{Loot, ammo_share, leave};
use crate::enemies::{EnemySystem, huntable};
use crate::maps::endless::{CRYPTS, FLOOD, FOOT};
use crate::noise::NoiseKind;
use crate::protocol::{BreakableKind, EnemyKind, GameEvent, InteractKind, MapId, MatchSnap};
use crate::sim::{PlayerState, Sim};
use rapier3d::prelude::Vector;

/// Share of the night in which the wave arrives. The rest is for finishing it.
const ARRIVE: f32 = 0.88;
/// Seconds between reminders of where the camp is.
const PRESS_SEC: f32 = 2.0;
/// Reach of the campfire's warmth.
const WARMTH: f32 = 8.0;
/// Scrap piles in the morning, per connected player on top of the first, and what is in one.
const PILES: usize = 3;
const PILE: [f32; 2] = [2.0, 5.0];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Turn {
    Dusk,
    Dawn,
}

#[derive(Debug, Default)]
pub struct Survival {
    /// Counts from 1. By day it is the night that is coming.
    pub night: u32,
    pub dark: bool,
    pub left: f32,
    /// Still to be spent tonight, and what has been earned of it so far.
    purse: f32,
    credit: f32,
    rate: f32,
    next: Option<EnemyKind>,
    bosses: Vec<EnemyKind>,
    press_t: f32,
    /// The bell has rung tonight, and how far each crypt has been forced open, in seconds.
    rung: bool,
    heave: [f32; 2],
}

/// The bell rings this long before the crypts shut.
const BELL: f32 = 10.0;
/// Holding F at a shut gate, from outside; from inside only when nobody else is left to do it.
const HEAVE: f32 = 6.0;
const HEAVE_NOISE: f32 = 32.0;
/// From these nights on: water in the trenches, crypts that no longer shut and what comes out of them.
const FLOODED: u32 = 3;
const UNSEALED: u32 = 5;
const HAUL: [f32; 2] = [7.0, 12.0];
/// Metres the water rises per second.
const RISE: f32 = 0.05;

fn span(range: [f32; 2], night: u32) -> f32 {
    let k = (night.saturating_sub(1)) as f32 / (DESIGN.survival.max_nights - 1) as f32;
    range[0] + (range[1] - range[0]) * k.min(1.0)
}

/// What a night may spend on monsters.
pub fn budget(night: u32, squad: usize) -> f32 {
    let d: &SurvivalDef = &DESIGN.survival;
    (d.budget_base + night as f32 * d.budget_per_night) * tune::get(T::NightBudget) * DESIGN.scaling.count[squad.clamp(1, MAX_PLAYERS) - 1]
}

impl Survival {
    /// First morning.
    pub fn start(&mut self, sim: &mut Sim) {
        *self = Survival { night: 1, left: span(DESIGN.survival.day_sec, 1) * tune::get(T::DayLength), ..Default::default() };
        (0..CRYPTS.len()).for_each(|k| Self::crypt(sim, k, true));
        for p in &mut sim.players {
            p.scrap = tune::get(T::StartScrap) as u16;
        }
        self.scatter(sim);
    }

    fn squad(sim: &Sim) -> usize {
        sim.players.iter().filter(|p| p.connected).count().max(1)
    }

    fn crypt(sim: &mut Sim, k: usize, open: bool) {
        let [x, z] = CRYPTS[k].0;
        if let Some(b) = sim.data.breakables.iter().position(|b| b.kind == BreakableKind::Shutter && (b.p[0] - x).hypot(b.p[2] - z) < 1.0)
            && sim.breakables[b].on != open
        {
            breakables::set(sim, b, open);
            let id = sim.breakables[b].id;
            sim.events.push(GameEvent::Interact { id, by: 0, what: InteractKind::Gate, key: if open { "open" } else { "shut" }.into() });
        }
    }

    /// Bell, gates, and whoever is on the wrong side of one.
    fn crypts(&mut self, sim: &mut Sim, dt: f32) {
        if sim.data.map != MapId::Endless {
            return;
        }
        let to = if self.night >= FLOODED { FLOOD } else { sim.data.sea };
        if sim.water < to {
            sim.water = (sim.water.max(FLOOD - 1.0) + RISE * dt).min(to);
        }
        if !self.dark && self.left < BELL && !self.rung && self.night < UNSEALED {
            self.rung = true;
            let at = sim.data.landmarks.iter().find(|l| l.key == "belltower").map_or([0.0; 3], |l| l.p);
            sim.events.push(GameEvent::Bell { by: 0, p: at });
        }
        for (k, (gate, end)) in CRYPTS.iter().enumerate() {
            let b = sim.data.breakables.iter().position(|b| b.kind == BreakableKind::Shutter && (b.p[0] - gate[0]).hypot(b.p[2] - gate[1]) < 1.0);
            if b.is_none_or(|b| sim.breakables[b].on) {
                self.heave[k] = 0.0;
                continue;
            }
            let into = (end[1] - gate[1]).signum();
            let inside = |p: &PlayerState| (p.m.pos.z - gate[1]) * into > 0.0 && (p.m.pos.x - gate[0]).abs() < 2.2 && p.m.pos.y < FOOT - 1.5;
            let at = |p: &PlayerState| (p.m.pos.x - gate[0]).hypot(p.m.pos.z - gate[1]) < 2.4 && p.m.pos.y < FOOT - 1.0;
            let helper = sim.players.iter().any(|p| huntable(p) && !inside(p));
            let by = sim.players.iter().find(|p| huntable(p) && p.input.revive && at(p) && (!inside(p) || !helper)).map(|p| p.pid);
            let Some(by) = by else {
                self.heave[k] = 0.0;
                continue;
            };
            let before = self.heave[k];
            self.heave[k] += dt;
            if before.floor() != self.heave[k].floor() || before == 0.0 {
                let id = sim.data.breakables[b.unwrap()].id;
                combat::make_noise(sim, NoiseKind::Door, by, [gate[0], FOOT - 2.0, gate[1]].into(), HEAVE_NOISE);
                sim.events.push(GameEvent::Interact { id, by, what: InteractKind::Gate, key: "heave".into() });
            }
            if self.heave[k] >= HEAVE {
                Self::crypt(sim, k, true);
            }
        }
    }

    fn scatter(&self, sim: &mut Sim) {
        sim.drops.retain(|d| !matches!(d.what, Loot::Scrap(_)));
        for at in sim.data.treasure.clone() {
            let n = sim.rng.range(HAUL[0], HAUL[1] + 1.0) as u16;
            leave(sim, at.into(), Loot::Scrap(n));
        }
        let mut spots = sim.data.spots.clone();
        for _ in 0..PILES * (Self::squad(sim) + 1) {
            if spots.is_empty() {
                break;
            }
            let at = spots.swap_remove((sim.rng.next_u64() % spots.len() as u64) as usize);
            let n = sim.rng.range(PILE[0], PILE[1] + 1.0) as u16;
            leave(sim, at.into(), Loot::Scrap(n));
        }
    }

    pub fn tick(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) -> Option<Turn> {
        self.left -= dt;
        self.crypts(sim, dt);
        let heal = DESIGN.survival.campfire_heal[sim.fire_tier];
        for p in sim.players.iter_mut().filter(|p| huntable(p) && p.m.pos.x.hypot(p.m.pos.z) < WARMTH) {
            p.hp = (p.hp + heal * tune::get(T::FireHeal) * dt).min(MAX_HP);
        }
        // Whoever kills something finds a piece of the rig it wore.
        for k in 0..sim.events.len() {
            if let GameEvent::EnemyDied { by, enemy, .. } = sim.events[k]
                && let Some(p) = sim.players.iter_mut().find(|p| p.pid == by)
            {
                p.scrap = p.scrap.saturating_add(if DESIGN.enemies[&enemy].cost > 3.0 { 2 } else { 1 });
            }
        }
        if !self.dark {
            return (self.left <= 0.0).then(|| self.dusk(sim));
        }
        self.wave(sim, enemies, dt);
        self.press_t -= dt;
        if self.press_t <= 0.0 {
            self.press_t = PRESS_SEC;
            enemies.press(sim);
        }
        if self.left <= 0.0 || (self.purse <= 0.0 && self.bosses.is_empty() && enemies.alive() == 0) {
            return Some(self.dawn(sim, enemies));
        }
        None
    }

    fn dusk(&mut self, sim: &mut Sim) -> Turn {
        let d = &DESIGN.survival;
        self.dark = true;
        self.left = span(d.night_sec, self.night) * tune::get(T::NightLength);
        self.purse = budget(self.night, Self::squad(sim));
        self.rate = self.purse / (self.left * ARRIVE);
        // The first of them is already on its way.
        self.credit = 3.0;
        self.next = None;
        // Every third night one of them comes, each time a worse one, and at the very end all that are left.
        let n = (self.night / d.boss_every) as usize;
        self.bosses = if !self.night.is_multiple_of(d.boss_every) { vec![] } else if n > d.bosses.len() { d.bosses[1..].to_vec() } else { vec![d.bosses[n - 1]] };
        if self.night < UNSEALED {
            (0..CRYPTS.len()).for_each(|k| Self::crypt(sim, k, false));
        }
        self.press_t = 0.0;
        sim.events.push(GameEvent::Wave { night: self.night, day: false });
        Turn::Dusk
    }

    fn dawn(&mut self, sim: &mut Sim, enemies: &mut EnemySystem) -> Turn {
        enemies.burn(sim);
        (self.dark, self.purse, self.rung) = (false, 0.0, false);
        self.bosses.clear();
        (0..CRYPTS.len()).for_each(|k| Self::crypt(sim, k, true));
        // Whoever has lived through the last one has won, and may stay for as long as they like.
        self.night += 1;
        self.left = span(DESIGN.survival.day_sec, self.night) * tune::get(T::DayLength);
        self.scatter(sim);
        sim.events.push(GameEvent::Wave { night: self.night, day: true });
        Turn::Dawn
    }

    fn wave(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        // A squad on its last rounds gets half the pressure, not half the night.
        let ease = if ammo_share(sim) < DESIGN.director.ammo_mercy { 0.5 } else { 1.0 };
        self.credit += self.rate * ease * dt;
        let half = span(DESIGN.survival.night_sec, self.night) * tune::get(T::NightLength) * 0.5;
        if let Some(&boss) = self.bosses.last()
            && self.left < half
        {
            let came = match boss {
                EnemyKind::Brute => self.send(sim, enemies, boss),
                // One at a time, and never where somebody looks.
                _ if enemies.boss_hp() >= 0.0 => false,
                _ => {
                    let at = sim.players.iter().find(|p| huntable(p)).map(|p| p.m.pos);
                    at.and_then(|at| enemies.hidden_spot(sim, at)).is_some_and(|at| enemies.wake(sim, boss, at, [0.0; 3]).is_some())
                }
            };
            if came {
                self.bosses.pop();
            }
            if enemies.boss_hp() < 0.0 {
                return;
            }
        }
        if self.purse <= 0.0 {
            return;
        }
        let kind = *self.next.get_or_insert_with(|| {
            let open: Vec<(EnemyKind, f32)> = DESIGN.survival.unlock_night.iter().filter(|u| *u.1 <= self.night).map(|u| (*u.0, if *u.0 == EnemyKind::Crawler { tune::get(T::Crawlers) } else { 1.0 } / DESIGN.enemies[u.0].cost)).collect();
            let mut at = sim.rng.f() * open.iter().map(|o| o.1).sum::<f32>();
            open.iter().find(|o| { at -= o.1; at <= 0.0 }).unwrap_or(&open[0]).0
        });
        let cost = DESIGN.enemies[&kind].cost;
        if self.credit >= cost.min(self.purse) && self.send(sim, enemies, kind) {
            self.credit -= cost;
            self.purse -= cost;
            self.next = None;
        }
    }

    fn send(&self, sim: &mut Sim, enemies: &mut EnemySystem, kind: EnemyKind) -> bool {
        let who: Vec<(u32, Vector)> = sim.players.iter().filter(|p| huntable(p)).map(|p| (p.pid, p.m.pos)).collect();
        if who.is_empty() || enemies.alive() >= tune::get(T::MobCap) as usize {
            return false;
        }
        // Whoever has been the loudest tonight is on their mind.
        let loud = sim.memory.loudest().filter(|_| sim.rng.f() < 0.5).and_then(|l| who.iter().find(|w| w.0 == l));
        let (pid, at) = loud.copied().unwrap_or(who[(sim.rng.next_u64() % who.len() as u64) as usize]);
        if matches!(kind, EnemyKind::Crawler | EnemyKind::Lurker) && sim.rng.f() < 0.1 && enemies.perch(sim, kind, at).is_some() {
            return true;
        }
        // The crypts no longer keep in what is in them.
        let hole = (self.night >= UNSEALED && sim.data.map == MapId::Endless && sim.rng.f() < 0.35).then(|| CRYPTS[(sim.rng.next_u64() % 2) as usize].1).map(|[x, z]| Vector::new(x, FOOT - 3.0, z));
        let hole = hole.filter(|h| sim.players.iter().all(|p| (p.m.pos - *h).length() > 14.0));
        let Some(spot) = hole.or_else(|| enemies.hidden_spot(sim, at)) else { return false };
        let Some(id) = enemies.spawn(sim, kind, spot) else { return false };
        enemies.hunt(sim, id, pid, 20.0);
        true
    }

    /// Has the squad lived through all the nights it came for?
    pub fn won(&self) -> bool {
        self.night > DESIGN.survival.max_nights
    }

    pub fn mood(&self) -> f32 {
        if self.dark { 0.6 + 0.4 * (1.0 - self.left / (span(DESIGN.survival.night_sec, self.night) * tune::get(T::NightLength))).clamp(0.0, 1.0) } else { 0.1 }
    }

    pub fn snap(&self, sim: &Sim, enemies: &EnemySystem) -> MatchSnap {
        MatchSnap {
            stage: if self.dark { "night" } else { "day" }.into(),
            progress: sim.fire_bank as u32,
            goal: DESIGN.survival.campfire_cost.get(sim.fire_tier).map_or(0, |c| *c as u32),
            timer: self.left.max(0.0),
            night: self.night,
            campfire: sim.fire_tier as u8,
            enemies_left: enemies.alive() as u32,
            ..Default::default()
        }
    }
}
