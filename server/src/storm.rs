//! The storm: one slow cycle of calm, gathering, peak and passing. The server owns every flash, so all
//! players see the same one; clients draw `EnvSnap` and never invent weather.
use rapier3d::prelude::*;

use crate::combat;
use crate::constants::*;
use crate::design::DESIGN;
use crate::enemies::EnemySystem;
use crate::protocol::{EnvSnap, GameEvent};
use crate::sim::Sim;
use crate::world::{G_PLAYER, G_STATIC, groups};

/// Weather between storms.
const BASE: f32 = 0.12;
/// Lightning only from here on.
const FLASHES: f32 = 0.55;
/// Natural strikes look for the pipe this often, and spare a player this long after one hit them.
const ROD_CHANCE: f32 = 0.3;
const ROD_COOLDOWN: f32 = 150.0;
const HUM_SEC: f32 = 1.0;
const STUN_RADIUS: f32 = 5.0;

pub struct Storm {
    pub level: f32,
    /// Off for tests and the dev action `calm`: weather stays, lightning only when asked for.
    pub on: bool,
    rain: f32,
    heading: f32,
    /// Seconds into the cycle, and the length of its calm and of its peak.
    t: f32,
    calm: f32,
    peak: f32,
    flash_t: f32,
    /// Seconds until the thunder of each past flash arrives at the camp.
    rolling: Vec<f32>,
    /// Player being hummed at and seconds until the strike.
    rod: Option<(u32, f32)>,
    spared: f32,
}

impl Default for Storm {
    fn default() -> Self {
        // The first storm gathers after two minutes, whatever the seed.
        Storm { level: BASE, on: true, rain: 0.0, heading: 0.0, t: 0.0, calm: 120.0, peak: DESIGN.storm.peak_sec[0], flash_t: 5.0, rolling: vec![], rod: None, spared: 0.0 }
    }
}

/// Nothing solid overhead.
pub fn outdoors(sim: &Sim, i: usize) -> bool {
    let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
    let ray = Ray::new(sim.players[i].eye(), Vector::Y);
    sim.phys.query_pipeline_with_filter(f).cast_ray(&ray, 40.0, true).is_none()
}

fn is_rod(sim: &Sim, i: usize) -> bool {
    let p = &sim.players[i];
    p.connected && p.alive() && p.weapon == 2 && outdoors(sim, i)
}

impl Storm {
    pub fn reset(&mut self) {
        *self = Storm { on: self.on, ..Default::default() };
    }

    pub fn tick(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        let d = &DESIGN.storm;
        self.t += dt;
        let (a, b) = (self.calm + d.ramp_sec, self.calm + d.ramp_sec + self.peak);
        let k = if self.t < self.calm { 0.0 } else if self.t < a { (self.t - self.calm) / d.ramp_sec } else if self.t < b { 1.0 } else { 1.0 - (self.t - b) / d.ramp_sec };
        let k = if sim.mods & MOD_STORM != 0 { 1.0 } else { k.clamp(0.0, 1.0) };
        self.level = BASE + (1.0 - BASE) * k * k * (3.0 - 2.0 * k);
        sim.storm = ((self.level - BASE) / (1.0 - BASE)).clamp(0.0, 1.0);
        // Rain follows the wind in and outlasts it a little.
        let wet = ((self.level - 0.3) / 0.5).clamp(0.0, 1.0);
        self.rain += (wet - self.rain) * (dt / 9.0).min(1.0);
        self.heading += dt * 0.012;
        if self.t > b + d.ramp_sec {
            self.t = 0.0;
            self.peak = sim.rng.range(d.peak_sec[0], d.peak_sec[1]);
            self.calm = (sim.rng.range(d.cycle_sec[0], d.cycle_sec[1]) - self.peak - 2.0 * d.ramp_sec).max(20.0);
        }
        self.spared -= dt;
        sim.flash_t = (sim.flash_t - dt).max(0.0);
        for t in &mut self.rolling {
            *t -= dt;
            if *t <= 0.0 {
                sim.mask_t = THUNDER_MASK_SEC;
            }
        }
        self.rolling.retain(|t| *t > 0.0);
        self.hum(sim, enemies, dt);
        if self.on && self.level > FLASHES && self.rod.is_none() {
            self.flash_t -= dt;
            if self.flash_t <= 0.0 {
                self.flash_t = sim.rng.range(d.flash_gap_sec[0], d.flash_gap_sec[1]) * crate::tune::get(crate::tune::T::StormGap);
                let aimed = self.spared <= 0.0 && sim.rng.f() < ROD_CHANCE;
                if !(aimed && self.seek_rod(sim)) {
                    self.flash(sim, None);
                }
            }
        }
    }

    /// Starts humming at somebody who holds the pipe under open sky. False when nobody does.
    pub fn seek_rod(&mut self, sim: &mut Sim) -> bool {
        let rods: Vec<usize> = (0..sim.players.len()).filter(|&i| is_rod(sim, i)).collect();
        if rods.is_empty() || self.rod.is_some() {
            return false;
        }
        let target = sim.players[rods[(sim.rng.next_u64() % rods.len() as u64) as usize]].pid;
        self.rod = Some((target, HUM_SEC));
        sim.events.push(GameEvent::RodHum { target, seconds: HUM_SEC });
        true
    }

    fn hum(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        let Some((pid, t)) = self.rod else { return };
        if t > dt {
            self.rod = Some((pid, t - dt));
            return;
        }
        self.rod = None;
        // Letting go in time sends it into the woods.
        let Some(i) = (0..sim.players.len()).find(|&i| sim.players[i].pid == pid && is_rod(sim, i)) else { return self.flash(sim, None) };
        self.spared = ROD_COOLDOWN;
        let at = sim.players[i].m.pos;
        self.flash(sim, Some(at));
        combat::down(sim, i, 0, Vector::Y * 4.0);
        enemies.stun(at, STUN_RADIUS);
    }

    fn flash(&mut self, sim: &mut Sim, at: Option<Vector>) {
        let p = at.unwrap_or_else(|| {
            // Beyond the cliff or deep in the woods, never on somebody by accident.
            let (a, r) = (sim.rng.range(0.0, std::f32::consts::TAU), sim.rng.range(sim.data.limit * 0.7, 150.0));
            Vector::new(a.sin() * r, 0.0, a.cos() * r)
        });
        let delay = if at.is_some() { 0.0 } else { p.length() / THUNDER_SPEED };
        let power = if at.is_some() { 1.0 } else { sim.rng.range(0.55, 1.0) };
        sim.flash_t = 1.2;
        self.rolling.push(delay.max(1e-3));
        sim.events.push(GameEvent::Lightning { p: p.into(), power, delay });
    }

    /// Dev action: straight to the height of the storm.
    pub fn peak(&mut self) {
        self.t = self.calm + DESIGN.storm.ramp_sec;
        self.rain = 1.0;
    }

    /// Dev action and tests: strike now.
    pub fn strike(&mut self, sim: &mut Sim) {
        if !self.seek_rod(sim) {
            self.flash(sim, None);
        }
    }

    pub fn snap(&self, sim: &Sim, tension: f32, blackout: bool) -> EnvSnap {
        let speed = 1.5 + 11.0 * self.level;
        EnvSnap { storm: self.level, rain: self.rain, wind: [self.heading.sin() * speed, self.heading.cos() * speed], daylight: 0.0, blackout, tension, masked: sim.mask_t > 0.0, water: sim.water, turbines: sim.turbines, lift: sim.lift }
    }
}
