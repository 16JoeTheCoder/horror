//! Lockers. Inside one nobody finds you, as long as you are dark and quiet, and nothing saw you get in.
use rapier3d::prelude::Vector;

use crate::combat;
use crate::constants::DT;
use crate::enemies::{EnemySystem, dist2};
use crate::memory;
use crate::noise::NoiseKind;
use crate::protocol::{GameEvent, InteractKind};
use crate::sim::Sim;

/// Louder than this and the door might as well be glass.
const WHISPER: u8 = 45;
/// Something this near that saw you climb in opens it.
const KNOWN: f32 = 16.0;
const DRAG_OUT: f32 = 2.0;
/// It hears you breathe from here.
const BREATH: f32 = 3.0;
/// Once they know about lockers: this long at the door without a held breath, and it opens.
pub const LISTEN: f32 = 2.5;
const DOOR: f32 = 1.7;
const OPENED: f32 = 14.0;
/// From the middle of the locker to the free floor in front of it.
pub const STEP_OUT: f32 = 0.95;
/// From its middle to its door, where a hand takes hold of it.
pub const FRONT: f32 = 0.36;

pub fn enter(sim: &mut Sim, i: usize, k: usize) {
    let t = &sim.data.interacts[k];
    if sim.players.iter().any(|p| p.locker == t.id) {
        return;
    }
    let (id, pose) = (t.id, ([t.p[0], sim.data.height_at(t.p[0], t.p[2]) + 0.03, t.p[2]], t.yaw));
    sim.teleport(i, pose);
    let p = &mut sim.players[i];
    (p.locker, p.found, p.shows) = (id, None, true);
    let (by, key) = (p.pid, "in".into());
    p.listened = 0.0;
    sim.memory.hides += 1;
    sim.events.push(GameEvent::Interact { id, by, what: InteractKind::Locker, key });
}

pub fn leave(sim: &mut Sim, i: usize) {
    let id = std::mem::take(&mut sim.players[i].locker);
    let Some(t) = sim.data.interacts.iter().find(|t| t.id == id) else { return };
    let (s, c) = t.yaw.sin_cos();
    let (x, z) = (t.p[0] + s * STEP_OUT, t.p[2] + c * STEP_OUT);
    let yaw = sim.players[i].m.yaw;
    let y = sim.data.height_at(x, z) + 0.03;
    sim.teleport(i, ([x, y, z], yaw));
    let by = sim.players[i].pid;
    sim.events.push(GameEvent::Interact { id, by, what: InteractKind::Locker, key: "out".into() });
}

pub fn step(sim: &mut Sim, enemies: &EnemySystem) {
    for i in 0..sim.players.len() {
        let p = &sim.players[i];
        if p.locker == 0 {
            continue;
        }
        let (pid, at, gone) = (p.pid, p.m.pos, !p.connected || !p.alive());
        let found = p.found.unwrap_or_else(|| seen(enemies, pid, at));
        let holding = p.holding();
        if sim.memory.hides >= memory::HIDES && !found {
            let there = enemies.list.iter().any(|e| e.hp > 0.0 && !e.is_boss() && dist2(e.pos, at) < DOOR);
            let t = &mut sim.players[i].listened;
            if there && *t == 0.0 {
                sim.events.push(GameEvent::Interact { id: sim.players[i].locker, by: pid, what: InteractKind::Locker, key: "knock".into() });
            }
            let t = &mut sim.players[i].listened;
            *t = if !there { 0.0 } else if holding { t.max(DT) } else { *t + DT };
            if *t > LISTEN {
                *t = 0.0;
                sim.events.push(GameEvent::Interact { id: sim.players[i].locker, by: pid, what: InteractKind::Locker, key: "found".into() });
                // The door comes open, and everything near knows.
                leave(sim, i);
                combat::damage(sim, i, 0, 0, 12.0, at, Vector::ZERO, 0.0, 1.0);
                combat::make_noise(sim, NoiseKind::Door, pid, at, OPENED);
                continue;
            }
        }
        let p = &sim.players[i];
        // Who has no microphone still breathes: hold it while one stands outside.
        let breath = p.no_mic && !p.holding() && enemies.list.iter().any(|e| e.hp > 0.0 && dist2(e.pos, at) < BREATH);
        let voice = p.voice_level > WHISPER && !p.holding() || p.gasp_t > 0.0 || breath;
        let shows = voice || p.torch.beam > 0.0 || p.torch.cranking || found;
        (sim.players[i].shows, sim.players[i].found) = (shows, Some(found));
        if gone {
            leave(sim, i);
        } else if shows && enemies.list.iter().any(|e| e.target == pid && e.hp > 0.0 && dist2(e.pos, at) < DRAG_OUT) {
            leave(sim, i);
            combat::damage(sim, i, 0, 0, 12.0, at, Vector::ZERO, 0.0, 1.0);
        }
    }
}

/// Did anything watch this one climb in?
fn seen(enemies: &EnemySystem, pid: u32, at: Vector) -> bool {
    enemies.list.iter().any(|e| e.hp > 0.0 && e.watches(pid) && dist2(e.pos, at) < KNOWN)
}
