//! Torches you crank by hand, and which fail when it matters. In a dread spike the director lets one or two of the squad
//! have a bad one for a while. Cranking or hitting it brings the light back and is heard; a friend's beam steadies it.
//! It never goes quite out by itself: too dark to fight by, bright enough to find somebody.
use rapier3d::prelude::Vector;

use crate::combat;
use crate::enemies::huntable;
use crate::noise::NoiseKind;
use crate::protocol::{GameEvent, TorchFault};
use crate::sim::{PlayerState, Sim};

/// Full to empty, and empty to full with the crank, in seconds.
const LASTS: f32 = 200.0;
const CRANK: f32 = 4.0;
/// Below this charge it dims, down to `EMBER` of its light.
const LOW: f32 = 0.2;
const EMBER: f32 = 0.22;
/// Seconds between fault spells, how long one lasts, and how much cranking ends it.
const REST: [f32; 2] = [60.0, 110.0];
const SPELL: [f32; 2] = [10.0, 25.0];
const COAX: f32 = 2.2;
/// Hitting it: how often that helps, how soon again, and how far it is heard.
const SMACK: f32 = 0.35;
const SMACK_CD: f32 = 0.45;
const SMACK_NOISE: f32 = 13.0;
/// The crank clicks this often, heard this far.
const CLICK: f32 = 0.55;
const CLICK_NOISE: f32 = 9.0;
/// A beam reaches this far, inside this cosine.
pub const REACH: f32 = 16.0;
pub const CONE: f32 = 0.94;

#[derive(Debug, Clone, Copy, Default)]
pub struct Torch {
    pub charge: f32,
    pub fault: TorchFault,
    fault_t: f32,
    /// Cranked into this fault so far.
    coax: f32,
    click_t: f32,
    smack_cd: f32,
    /// Light that comes out, 0..1.
    pub beam: f32,
    pub cranking: bool,
}

impl Torch {
    pub fn new() -> Self {
        Torch { charge: 1.0, ..Default::default() }
    }
    pub fn break_for(&mut self, fault: TorchFault, seconds: f32) {
        (self.fault, self.fault_t, self.coax) = (fault, seconds, 0.0);
    }
    fn mend(&mut self) {
        (self.fault, self.fault_t) = (TorchFault::None, 0.0);
    }
    fn output(&self) -> f32 {
        let charge = if self.charge >= LOW { 1.0 } else { EMBER + (1.0 - EMBER) * self.charge / LOW };
        charge
            * match self.fault {
                TorchFault::None => 1.0,
                TorchFault::Dim => 0.35,
                TorchFault::Flicker => 0.6,
                TorchFault::Dead => 0.0,
            }
    }
}

/// Does this player's beam fall on a point?
pub fn lights(p: &PlayerState, at: Vector) -> bool {
    let to = at - p.eye();
    let d = to.length();
    p.torch.beam > 0.3 && huntable(p) && d < REACH && d > 0.01 && combat::aim_dir(p.m.yaw, p.m.pitch).dot(to) / d > CONE
}

pub fn step(sim: &mut Sim, dt: f32) {
    for i in 0..sim.players.len() {
        let p = &sim.players[i];
        let friend = sim.players.iter().any(|q| q.pid != p.pid && lights(q, p.center()));
        let (pid, at, free) = (p.pid, p.m.pos, p.alive() && !p.held() && !p.reviving && p.core == 0 && p.carrying == 0 && p.m.roll_t <= 0.0 && p.trip_t <= 0.0);
        let (on, crank) = (p.light && huntable(p), p.input.crank && free);
        let lucky = sim.rng.f() < SMACK;
        let t = &mut sim.players[i].torch;
        let pressed = crank && !t.cranking;
        t.cranking = crank;
        t.smack_cd = (t.smack_cd - dt).max(0.0);
        if on {
            t.charge = (t.charge - dt / LASTS).max(if friend { LOW } else { 0.0 });
        }
        if t.fault != TorchFault::None {
            t.fault_t -= dt * if friend { 3.0 } else { 1.0 };
            t.coax += if crank { dt } else { 0.0 };
            if t.fault_t <= 0.0 || t.coax > COAX {
                t.mend();
            }
        }
        let mut heard = None;
        if pressed && t.fault != TorchFault::None && t.smack_cd <= 0.0 {
            t.smack_cd = SMACK_CD;
            if lucky {
                t.mend();
            }
            heard = Some(("smack", SMACK_NOISE));
        } else if crank {
            t.charge = (t.charge + dt / CRANK).min(1.0);
            t.click_t -= dt;
            if t.click_t <= 0.0 {
                t.click_t = CLICK;
                heard = Some(("crank", CLICK_NOISE));
            }
        }
        t.beam = if on { t.output() } else { 0.0 };
        if let Some((what, radius)) = heard {
            combat::make_noise(sim, NoiseKind::Torch, pid, at, radius);
            sim.events.push(GameEvent::Torch { target: pid, what });
        }
    }
}

/// When the next spell comes. `spike` = the director is at its worst.
#[derive(Debug)]
pub struct Faults {
    rest: f32,
}

impl Default for Faults {
    fn default() -> Self {
        Faults { rest: REST[0] * 0.5 }
    }
}

impl Faults {
    pub fn tick(&mut self, sim: &mut Sim, spike: bool, dt: f32) {
        self.rest -= dt;
        if self.rest > 0.0 || !spike {
            return;
        }
        let mut who: Vec<usize> = (0..sim.players.len()).filter(|&i| huntable(&sim.players[i]) && sim.players[i].torch.beam > 0.3).collect();
        if who.is_empty() {
            return;
        }
        self.rest = sim.rng.range(REST[0], REST[1]);
        // Never everybody: somebody has to be able to look at you.
        let most = (sim.players.iter().filter(|p| huntable(p)).count().saturating_sub(1)).clamp(1, 2);
        for _ in 0..1 + (sim.rng.f() * most as f32) as usize {
            if who.is_empty() {
                break;
            }
            let i = who.swap_remove((sim.rng.f() * who.len() as f32) as usize % who.len());
            let fault = [TorchFault::Dim, TorchFault::Flicker, TorchFault::Flicker, TorchFault::Dead][(sim.rng.f() * 3.99) as usize];
            let seconds = sim.rng.range(SPELL[0], SPELL[1]);
            sim.players[i].torch.break_for(fault, seconds);
            sim.events.push(GameEvent::Torch { target: sim.players[i].pid, what: "fail" });
        }
    }
}
