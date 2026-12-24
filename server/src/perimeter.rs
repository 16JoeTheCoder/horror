//! Six cameras on poles round Gallows Hill. From the desk in the chapel they show what is coming and give six seconds of light.
//! What walks past one may break it; whoever goes down there and holds F for three seconds has it back.
use rapier3d::prelude::Vector;

use crate::tune::{self, T};
use crate::combat::{aim_dir, make_noise};
use crate::constants::INTERACT_RANGE;
use crate::enemies::{EnemySystem, dist2};
use crate::noise::NoiseKind;
use crate::protocol::{EnemyKind, GameEvent, PoleSnap};
use crate::sim::Sim;

const LOOK: f32 = 0.25;
const SEES: f32 = 14.0;
/// Cosine of half the cone.
const CONE: f32 = 0.5;
const ALERT: f32 = 4.0;
/// Near enough to swing at it, for this long.
const SWING: f32 = 3.2;
const RATTLE: f32 = 2.0;

#[derive(Debug, Clone, Copy, Default)]
struct Pole {
    sabotaged: bool,
    flood: f32,
    flood_cd: f32,
    alert: f32,
    fix: f32,
    beaten: f32,
}

#[derive(Debug, Default)]
pub struct Perimeter {
    poles: Vec<Pole>,
    look_t: f32,
}

/// Where somebody stands to mend it: its foot.
fn foot(sim: &Sim, k: usize) -> Vector {
    let c = &sim.data.cameras[k];
    Vector::new(c.p[0], sim.data.height_at(c.p[0], c.p[2]), c.p[2])
}

impl Perimeter {
    pub fn start(sim: &Sim) -> Perimeter {
        Perimeter { poles: vec![Pole::default(); sim.data.cameras.len()], look_t: 0.0 }
    }

    pub fn flood(&mut self, sim: &mut Sim, cam: u8) -> bool {
        let k = cam.wrapping_sub(1) as usize;
        let Some(p) = self.poles.get_mut(k).filter(|p| !p.sabotaged && p.flood_cd <= 0.0) else { return false };
        (p.flood, p.flood_cd) = (tune::get(T::PoleFlood), tune::get(T::PoleRest));
        let at = sim.data.cameras[k].p;
        sim.events.push(GameEvent::Pole { id: cam, what: "flood", p: at });
        true
    }

    pub fn smash(&mut self, sim: &mut Sim, k: usize) {
        let Some(p) = self.poles.get_mut(k).filter(|p| !p.sabotaged) else { return };
        *p = Pole { sabotaged: true, flood_cd: p.flood_cd, ..Default::default() };
        let c = &sim.data.cameras[k];
        sim.events.push(GameEvent::Pole { id: c.id, what: "smash", p: c.p });
    }

    pub fn broken(&self) -> impl Iterator<Item = usize> {
        self.poles.iter().enumerate().filter(|p| p.1.sabotaged).map(|p| p.0)
    }

    /// `horde`: where the zombies of Sector-9 are.
    pub fn tick(&mut self, sim: &mut Sim, enemies: &EnemySystem, horde: &[crate::redline::Zombie], dt: f32) {
        if self.poles.is_empty() {
            return;
        }
        for (k, p) in self.poles.iter_mut().enumerate() {
            for t in [&mut p.flood, &mut p.flood_cd, &mut p.alert] {
                *t = (*t - dt).max(0.0);
            }
            if !p.sabotaged {
                continue;
            }
            let (at, id) = (foot(sim, k), sim.data.cameras[k].id);
            let by = sim.players.iter().find(|q| q.connected && q.alive() && q.input.revive && !q.reviving && !q.held() && q.carrying == 0 && (at + Vector::Y * 1.2 - q.eye()).length() < INTERACT_RANGE + 0.3).map(|q| q.pid);
            let Some(by) = by else {
                p.fix = 0.0;
                continue;
            };
            let before = p.fix;
            p.fix += dt;
            if before.floor() != p.fix.floor() || before == 0.0 {
                make_noise(sim, NoiseKind::Door, by, at, 9.0);
            }
            if p.fix >= tune::get(T::PoleFix) {
                *p = Pole { flood_cd: p.flood_cd, ..Default::default() };
                let c = sim.data.cameras[k].p;
                sim.events.push(GameEvent::Pole { id, what: "fixed", p: c });
            }
        }
        // Light on the ground in front of it: the Spindle stands still in it.
        sim.glare = self.poles.iter().enumerate().filter(|p| p.1.flood > 0.0).map(|(k, _)| {
            let c = &sim.data.cameras[k];
            (Vector::from(c.p), aim_dir(c.yaw, c.pitch))
        }).collect();
        self.look_t -= dt;
        if self.look_t > 0.0 {
            return;
        }
        self.look_t = LOOK;
        for k in 0..self.poles.len() {
            if self.poles[k].sabotaged {
                continue;
            }
            let (at, c) = (foot(sim, k), &sim.data.cameras[k]);
            let (id, lens, ahead) = (c.id, c.p, aim_dir(c.yaw, 0.0));
            let there = |e: &&crate::enemies::Enemy| e.solid_here();
            let seen = enemies.list.iter().filter(there).map(|e| e.pos).chain(horde.iter().map(|z| z.pos)).any(|pos| {
                let to = Vector::new(pos.x - at.x, 0.0, pos.z - at.z);
                let d = to.length();
                d < SEES && (pos.y - at.y).abs() < 4.0 && (d < 2.0 || to.dot(ahead) / d > CONE)
            });
            if seen {
                if self.poles[k].alert <= 0.0 {
                    sim.events.push(GameEvent::Pole { id, what: "motion", p: lens });
                }
                self.poles[k].alert = ALERT;
            }
            let brute = enemies.list.iter().filter(there).any(|e| matches!(e.kind, EnemyKind::Brute | EnemyKind::Lurker | EnemyKind::Warden) && dist2(e.pos, at) < SWING);
            self.poles[k].beaten = if brute { self.poles[k].beaten + LOOK } else { 0.0 };
            if self.poles[k].beaten >= RATTLE {
                self.smash(sim, k);
            }
        }
    }

    pub fn snap(&self, sim: &Sim) -> Vec<PoleSnap> {
        self.poles.iter().zip(&sim.data.cameras).map(|(p, c)| PoleSnap { id: c.id, sabotaged: p.sabotaged, flood: p.flood, flood_cd: p.flood_cd, alert: p.alert, fix: (p.fix / tune::get(T::PoleFix)).min(1.0) }).collect()
    }
}
