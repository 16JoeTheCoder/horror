//! Tunnels held up by three timbers. The last one brings the roof down for good: a second of dust and cracking, then rock.
//! The rock is a door that was open and shuts for ever. Every such tunnel has another way round.
use rapier3d::prelude::Vector;

use crate::blame::{self, Stamp};
use crate::breakables;
use crate::combat;
use crate::constants::CAPSULE_RADIUS;
use crate::enemies::{EnemySystem, Hit};
use crate::noise::NoiseKind;
use crate::protocol::{BreakableInit, GameEvent};
use crate::sim::Sim;

/// From the first crack to the rock.
pub const CRACK: f32 = 1.2;
const ROAR: f32 = 45.0;
const SHUT_IN: f32 = 40.0;

/// Ids of the three timbers and of the rock.
#[derive(Debug, Clone, Copy)]
pub struct Tunnel {
    pub supports: [u32; 3],
    pub rock: u32,
}

/// Across and along the tunnel, from the middle of the rock.
fn local(d: &BreakableInit, p: Vector) -> (f32, f32) {
    let (s, c) = d.yaw.sin_cos();
    let (dx, dz) = (p.x - d.p[0], p.z - d.p[2]);
    (dx * c - dz * s, dx * s + dz * c)
}

pub fn step(sim: &mut Sim, enemies: &EnemySystem, dt: f32) {
    let index = |sim: &Sim, id: u32| sim.breakables.iter().position(|b| b.id == id);
    for t in 0..sim.data.tunnels.len() {
        let Tunnel { supports, rock } = sim.data.tunnels[t];
        let Some(k) = index(sim, rock).filter(|&k| sim.breakables[k].on) else { continue };
        let at = Vector::from(sim.data.breakables[k].p);
        if sim.cracks[t] <= 0.0 {
            if supports.iter().all(|&id| index(sim, id).is_some_and(|k| sim.breakables[k].hp <= 0.0)) {
                sim.cracks[t] = CRACK;
                // Whoever broke the last timber has shut in whoever is near enough to be behind it.
                let by = supports.iter().filter_map(|&id| index(sim, id)).map(|k| sim.breakables[k].by).find(|b| *b != 0).unwrap_or(0);
                let near: Vec<u32> = sim.players.iter().filter(|p| p.pid != by && p.connected && (p.m.pos - at).length() < SHUT_IN).map(|p| p.pid).collect();
                for to in near.into_iter().filter(|_| by != 0) {
                    blame::note(sim, Stamp::SealedIn, by, to, at, 0.0);
                }
                sim.events.push(GameEvent::Collapse { id: rock, p: at.into(), done: false });
                combat::make_noise(sim, NoiseKind::Door, 0, at, ROAR);
            }
            continue;
        }
        sim.cracks[t] -= dt;
        if sim.cracks[t] > 0.0 {
            continue;
        }
        // Whoever is still under it is knocked out to the nearer side, hurt but free.
        let d = sim.data.breakables[k].clone();
        let (s, c) = d.yaw.sin_cos();
        for i in 0..sim.players.len() {
            let p = &sim.players[i];
            let (x, z) = local(&d, p.m.pos);
            if p.dead || x.abs() > d.half[0] + CAPSULE_RADIUS || z.abs() > d.half[2] + CAPSULE_RADIUS + 0.1 || (p.m.pos.y - d.p[1]).abs() > 2.5 {
                continue;
            }
            let (out, across) = ((d.half[2] + CAPSULE_RADIUS + 0.35) * if z >= 0.0 { 1.0 } else { -1.0 }, x.clamp(-d.half[0] + 0.8, d.half[0] - 0.8));
            let (wx, wz) = (d.p[0] + across * c + out * s, d.p[2] - across * s + out * c);
            let (to, yaw) = ([wx, sim.data.height_at(wx, wz) + 0.03, wz], p.m.yaw);
            sim.teleport(i, (to, yaw));
            combat::damage(sim, i, 0, 0, 70.0, to.into(), Vector::new(s, 0.0, c) * out.signum(), 3.0, 1.0);
        }
        for e in &enemies.list {
            let (x, z) = local(&d, e.pos);
            if x.abs() < d.half[0] + e.radius() && z.abs() < d.half[2] + e.radius() && (e.pos.y - d.p[1]).abs() < 2.5 {
                sim.enemy_hits.push(Hit { id: e.id, by: 0, weapon: 0, dmg: 9999.0, at: e.pos, dir: Vector::Y, knock: 0.0 });
            }
        }
        breakables::set(sim, k, false);
        sim.events.push(GameEvent::Collapse { id: rock, p: at.into(), done: true });
    }
}
