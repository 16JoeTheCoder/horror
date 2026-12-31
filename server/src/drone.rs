//! CS19: the drone over the squad is the map. The server owns where it hangs, how badly its picture tears and whether it flies at
//! all; it never says what is wrong, or where. Clients draw it (`client/src/drone/Drone.ts`).
use rapier3d::prelude::*;

use crate::enemies::EnemySystem;
use crate::protocol::{DroneSnap, MapId};
use crate::sim::Sim;

/// Metres over the middle of the living squad.
pub const HEIGHT: f32 = 62.0;

#[derive(Debug, Default)]
pub struct Drone {
    at: Vector,
    /// Who is looking through it.
    watching: std::collections::BTreeSet<u32>,
    jam: f32,
    down: f32,
    battery: f32,
}

impl Drone {
    pub fn start() -> Drone {
        Drone { battery: 1.0, ..Default::default() }
    }

    /// Nothing flies under a roof or in a trench.
    pub fn flies(map: MapId) -> bool {
        !matches!(map, MapId::StJude | MapId::RedlineSector9)
    }

    pub fn watch(&mut self, pid: u32, open: bool) {
        if open {
            self.watching.insert(pid);
        } else {
            self.watching.remove(&pid);
        }
    }

    pub fn tick(&mut self, sim: &mut Sim, _enemies: &EnemySystem, _dt: f32) {
        let up: Vec<Vector> = sim.players.iter().filter(|p| p.connected && !p.dead).map(|p| p.m.pos).collect();
        if !up.is_empty() {
            let mid = up.iter().fold(Vector::ZERO, |a, b| a + *b) / up.len() as f32;
            self.at = Vector::new(mid.x, mid.y + HEIGHT, mid.z);
        }
    }

    pub fn snap(&self) -> DroneSnap {
        DroneSnap { p: self.at.into(), jam: self.jam, down: self.down, battery: self.battery }
    }
}
