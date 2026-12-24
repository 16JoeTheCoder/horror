//! CS16: the company, its toys, its one red button and its bill. All of it is heard by whatever hunts, or paid for.
use std::collections::HashMap;

use rapier3d::prelude::Vector;

use crate::combat;
use crate::enemies::dist2;
use crate::noise::NoiseKind;
use crate::pacing::{EXCUSE_SEC, EXCUSES, PA_LINES};
use crate::protocol::{BillItem, BreakableKind, ComicKind, GameEvent, InteractKind, VoiceBadge};
use crate::sim::Sim;
use crate::tune::{self, T};

/// In dollars. The labels are in `shared/pacing.ts`.
pub const PRICES: [(&str, u32); 6] = [("bullets", 12), ("doors", 450), ("dropped", 1200), ("friendly_fire", 350), ("props", 15), ("ambulance", 8500)];
/// So afraid that the company has something to say.
const AFRAID: f32 = 0.75;
const BUTTON_NOISE: f32 = 15.0;
/// Which press of the button is the real one, at the latest.
const LUCKY: u64 = 5;
pub const POWER: f32 = 25.0;
/// Under a shoe, and how long a toy keeps quiet after it was heard.
const UNDERFOOT: f32 = 0.45;
const AGAIN: f32 = 1.5;

#[derive(Debug, Default)]
struct Excuse {
    killer: u32,
    victim: u32,
    choices: [u8; 3],
    left: f32,
}

#[derive(Debug, Default)]
pub struct Comedy {
    /// In the order of PRICES.
    counts: [u32; 6],
    deaths: HashMap<u32, u32>,
    pa_t: f32,
    line: u8,
    presses: u64,
    lucky: u64,
    excuses: Vec<Excuse>,
    /// Seconds until each toy can be heard again, and who still stands on it.
    toys: HashMap<u32, f32>,
}

impl Comedy {
    pub fn start(sim: &mut Sim) -> Self {
        Comedy { lucky: 1 + sim.rng.next_u64() % LUCKY, pa_t: 20.0, line: (sim.rng.next_u64() % PA_LINES as u64) as u8, ..Default::default() }
    }

    /// Reads what happened this tick, before the events go out. True = the button did something for once.
    pub fn tick(&mut self, sim: &mut Sim, dt: f32) -> bool {
        let known = |pid: u32| sim.players.iter().any(|p| p.pid == pid);
        let (mut poked, mut pressed, mut asks) = (vec![], vec![], vec![]);
        for e in &sim.events {
            match e {
                GameEvent::ShotFx { weapon, .. } if *weapon != 3 => self.counts[0] += 1,
                GameEvent::BreakableHit { id, broken: true, .. } if sim.breakables.iter().any(|b| b.id == *id && b.kind == BreakableKind::Door) => self.counts[1] += 1,
                GameEvent::Carry { on: false, .. } => self.counts[2] += 1,
                GameEvent::HitImpulse { target, by, dmg, .. } if *dmg > 0.0 && by != target && known(*by) => self.counts[3] += 1,
                GameEvent::PlayerDied { target } => {
                    self.counts[5] += 1;
                    *self.deaths.entry(*target).or_default() += 1;
                }
                GameEvent::PlayerDowned { target, by, .. } if by != target && known(*by) => asks.push((*by, *target)),
                GameEvent::Interact { id, by, what: InteractKind::Duck | InteractKind::Cushion | InteractKind::Fish, .. } => poked.push((*id, *by)),
                GameEvent::Interact { id, by, what: InteractKind::RedButton, .. } => pressed.push((*id, *by)),
                _ => {}
            }
        }
        for (killer, victim) in asks {
            let first = (sim.rng.next_u64() % EXCUSES as u64) as u8;
            let choices = [first, (first + 3) % EXCUSES, (first + 5) % EXCUSES];
            self.settle(sim, killer, 0);
            self.excuses.push(Excuse { killer, victim, choices, left: EXCUSE_SEC });
            sim.events.push(GameEvent::ExcusePrompt { killer, victim, choices });
        }
        for k in (0..self.excuses.len()).rev() {
            self.excuses[k].left -= dt;
            if self.excuses[k].left <= 0.0 {
                // Whoever says nothing has something said for them.
                let (killer, pick) = (self.excuses[k].killer, (sim.rng.next_u64() % 3) as u8);
                self.settle(sim, killer, pick);
            }
        }
        self.underfoot(sim, &mut poked, dt);
        for (id, by) in poked {
            self.squeak(sim, id, by);
        }
        self.company(sim, dt);
        let mut real = false;
        for (id, by) in pressed {
            self.presses += 1;
            let lucky = self.presses == self.lucky;
            real |= lucky;
            let p = place(sim, id);
            combat::make_noise(sim, NoiseKind::Clatter, by, p, BUTTON_NOISE);
            sim.events.push(GameEvent::RedButton { id, by, real: lucky, p: p.into() });
        }
        if real {
            for b in sim.breakables.iter_mut().filter(|b| b.kind == BreakableKind::Floodlight && b.hp > 0.0) {
                b.on = true;
            }
            sim.breakables_changed = true;
            sim.players.iter_mut().for_each(|p| p.torch.charge = (p.torch.charge + POWER / 100.0).min(1.0));
        }
        real
    }

    /// Ducks and cushions lie where people walk.
    fn underfoot(&mut self, sim: &Sim, poked: &mut Vec<(u32, u32)>, dt: f32) {
        self.toys.retain(|_, t| { *t -= dt; *t > 0.0 });
        for t in sim.data.interacts.iter().filter(|t| matches!(t.kind, InteractKind::Duck | InteractKind::Cushion)) {
            let at = Vector::from(t.p);
            let Some(p) = sim.players.iter().find(|p| p.connected && p.alive() && !p.held() && dist2(p.m.pos, at) < UNDERFOOT && (p.m.pos.y - at.y).abs() < 0.6) else { continue };
            match self.toys.get_mut(&t.id) {
                // One squeak for each foot, not for each tick.
                Some(quiet) => *quiet = AGAIN,
                None => poked.push((t.id, p.pid)),
            }
        }
    }

    fn squeak(&mut self, sim: &mut Sim, id: u32, by: u32) {
        if self.toys.contains_key(&id) {
            return;
        }
        let Some(kind) = sim.data.interacts.iter().find(|t| t.id == id).map(|t| t.kind) else { return };
        let prop = match kind { InteractKind::Duck => ComicKind::Duck, InteractKind::Cushion => ComicKind::Cushion, _ => ComicKind::Fish };
        self.toys.insert(id, AGAIN);
        self.counts[4] += 1;
        let p = place(sim, id);
        combat::make_noise(sim, NoiseKind::Clatter, by, p, tune::get(T::ToyNoise));
        sim.events.push(GameEvent::ComicProp { id, prop, by, p: p.into() });
    }

    fn company(&mut self, sim: &mut Sim, dt: f32) {
        self.pa_t -= dt;
        if self.pa_t > 0.0 || !sim.players.iter().any(|p| p.connected && p.alive() && p.fear > AFRAID) {
            return;
        }
        self.pa_t = tune::get(T::PaGap) * sim.rng.range(1.0, 1.6);
        self.line = (self.line + 1) % PA_LINES;
        sim.events.push(GameEvent::CorporatePa { line: self.line });
    }

    /// What this one says about it. `pick` = which of the three.
    pub fn settle(&mut self, sim: &mut Sim, killer: u32, pick: u8) {
        let Some(k) = self.excuses.iter().position(|e| e.killer == killer) else { return };
        let e = self.excuses.remove(k);
        sim.events.push(GameEvent::Excuse { killer, victim: e.victim, excuse: e.choices[pick.min(2) as usize] });
    }

    pub fn bill(&self) -> Vec<BillItem> {
        PRICES.iter().zip(self.counts).filter(|(_, n)| *n > 0).map(|((key, each), count)| BillItem { key, count, each: *each }).collect()
    }

    /// Whoever died most speaks strangely next time. Nobody, if nobody did.
    pub fn badge(&self, sim: &mut Sim) -> (u32, VoiceBadge) {
        let most = self.deaths.iter().filter(|(pid, _)| sim.players.iter().any(|p| p.pid == **pid)).max_by_key(|(pid, n)| (**n, u32::MAX - **pid)).map(|(pid, _)| *pid);
        match most {
            Some(pid) => (pid, if sim.rng.f() < 0.5 { VoiceBadge::Helium } else { VoiceBadge::TapeSlow }),
            None => (0, VoiceBadge::None),
        }
    }
}

fn place(sim: &Sim, id: u32) -> Vector {
    sim.data.interacts.iter().find(|t| t.id == id).map_or(Vector::ZERO, |t| t.p.into())
}
