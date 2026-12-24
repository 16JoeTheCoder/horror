//! Lockers. Inside one nobody finds you, as long as you are dark and quiet, and nothing saw you get in.
use rapier3d::prelude::Vector;

use crate::combat;
use crate::constants::{BASH_SEC, DT};
use crate::enemies::{EnemySystem, dist2};
use crate::memory;
use crate::noise::NoiseKind;
use crate::protocol::{EnemyKind, GameEvent, HideSnap, InteractKind};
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
/// The Spindle rattles this long before the door gives, breath or no breath. The Warden needs longer, and has to hear you.
const PRY: f32 = 2.5;
const BASH: f32 = BASH_SEC;
/// How long a door stays open that was torn open, and how far a peek opens it.
const TORN: f32 = 1.2;
const CRACK: f32 = 0.15;
/// Who peeks at something this near is seen peeking.
const EYE_TO_EYE: f32 = 3.0;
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
        // Two of them know about lockers from the first night.
        let hand = enemies.list.iter().find(|e| EnemySystem::pries(e) && dist2(e.pos, at) < DOOR).map(|e| e.kind);
        let limit = match hand {
            Some(EnemyKind::Spindle) => PRY,
            Some(_) => BASH,
            None => LISTEN,
        };
        if (sim.memory.hides >= memory::HIDES || hand.is_some()) && !found {
            let there = hand.is_some() || enemies.list.iter().any(|e| e.hp > 0.0 && !e.is_boss() && !e.is_haunter() && dist2(e.pos, at) < DOOR);
            let t = &mut sim.players[i].listened;
            if there && *t == 0.0 {
                sim.events.push(GameEvent::Interact { id: sim.players[i].locker, by: pid, what: InteractKind::Locker, key: "knock".into() });
            }
            let t = &mut sim.players[i].listened;
            *t = if !there { 0.0 } else if holding && hand != Some(EnemyKind::Spindle) { t.max(DT) } else { *t + DT };
            if *t > limit {
                *t = 0.0;
                sim.events.push(GameEvent::Interact { id: sim.players[i].locker, by: pid, what: InteractKind::Locker, key: "found".into() });
                // The door comes open, and everything near knows.
                sim.forced.insert(sim.players[i].locker, TORN);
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
        let stare = p.input.ads && enemies.list.iter().any(|e| e.solid_here() && dist2(e.pos, at) < EYE_TO_EYE);
        let shows = voice || stare || p.torch.beam > 0.0 || p.torch.cranking || found;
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

/// Every locker that is not simply shut and empty.
pub fn snaps(sim: &Sim) -> Vec<HideSnap> {
    let mut list: Vec<HideSnap> = sim.players.iter().filter(|p| p.locker != 0).map(|p| HideSnap { id: p.locker, open: if p.input.ads { CRACK } else { 0.0 }, occupant: p.pid, forced: false }).collect();
    list.extend(sim.forced.iter().filter(|f| !sim.players.iter().any(|p| p.locker == *f.0)).map(|f| HideSnap { id: *f.0, open: 1.0, occupant: 0, forced: true }));
    list
}
