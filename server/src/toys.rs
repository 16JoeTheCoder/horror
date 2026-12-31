//! Loud toys. A bear trap holds whoever steps in it, monster or friend. A PA desk throws your live voice out of every
//! speaker on the map: a decoy, and food for the Mimic.
use rapier3d::prelude::*;

use crate::tune::{self, T};
use crate::blame::{self, Stamp};
use crate::combat;
use crate::constants::*;
use crate::enemies::{EnemySystem, dist2, huntable};
use crate::noise::{NoiseEvent, NoiseKind};
use crate::protocol::{GameEvent, InteractKind, TrapSnap};
use crate::sim::Sim;

/// Seconds in the jaws, for anybody.
pub const HOLD_SEC: f32 = 2.5;
/// How near the plate a foot has to come.
const PLATE: f32 = 0.42;
/// Jaws closing are heard this far.
const SNAP_NOISE: f32 = 16.0;
/// A shot this near the plate springs it.
const SHOT: f32 = 0.35;
/// Traps one person can carry.
pub const POCKET: u8 = 2;
/// Every speaker is heard at least this far, however softly somebody talks into the desk.
const SPEAKER: [f32; 2] = [14.0, 40.0];
const DESK: f32 = 1.8;

#[derive(Debug, Clone, Copy)]
pub struct Trap {
    pub id: u32,
    pub pos: Vector,
    pub yaw: f32,
    pub set: bool,
    /// Who laid or armed it, 0 = it was there before you.
    pub by: u32,
}

impl Trap {
    pub fn snap(&self) -> TrapSnap {
        TrapSnap { id: self.id, p: self.pos.into(), yaw: self.yaw, set: self.set }
    }
}

/// The traps a map starts with.
pub fn place(sim: &mut Sim) {
    for (p, yaw) in sim.data.traps.clone() {
        add(sim, p.into(), yaw);
    }
}

fn add(sim: &mut Sim, pos: Vector, yaw: f32) -> u32 {
    sim.next_trap += 1;
    sim.traps.push(Trap { id: sim.next_trap, pos, yaw, set: true, by: 0 });
    sim.traps_changed = true;
    sim.next_trap
}

fn tell(sim: &mut Sim, k: usize, what: &'static str, by: u32, target: u32) {
    let t = sim.traps[k];
    sim.traps_changed = true;
    sim.events.push(GameEvent::Trap { id: t.id, what, by, target, p: t.pos.into() });
}

fn spring(sim: &mut Sim, k: usize, by: u32, target: u32) {
    sim.traps[k].set = false;
    let (tick, at) = (sim.tick, sim.traps[k].pos);
    tell(sim, k, "snap", by, target);
    sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Trap, source: by, pos: at.into(), radius: SNAP_NOISE });
}

/// F on a trap: a sprung one is armed again, an armed one goes into the pocket.
pub fn take(sim: &mut Sim, i: usize, k: usize) {
    let by = sim.players[i].pid;
    if !sim.traps[k].set {
        (sim.traps[k].set, sim.traps[k].by) = (true, by);
        tell(sim, k, "arm", by, 0);
    } else if sim.players[i].traps < POCKET {
        sim.players[i].traps += 1;
        tell(sim, k, "take", by, 0);
        sim.traps.remove(k);
    }
}

/// G with nobody to lift: one out of the pocket, armed, an arm's length ahead.
pub fn lay(sim: &mut Sim, i: usize) {
    let p = &sim.players[i];
    if p.traps == 0 || !p.m.grounded {
        return;
    }
    let (by, yaw, from) = (p.pid, p.m.yaw, p.m.pos);
    let dir = combat::aim_dir(yaw, 0.0);
    let at = from + dir * 1.1;
    let ground = sim.data.height_at(at.x, at.z);
    let f = QueryFilter::new().groups(crate::world::groups(crate::world::G_PLAYER, crate::world::G_STATIC | crate::world::G_PROP));
    let walled = sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(from + Vector::Y * 0.6, dir * 1.3), 1.0, true).is_some();
    let crowded = sim.traps.iter().any(|t| dist2(t.pos, at) < 0.9);
    if walled || crowded || (ground - from.y).abs() > 0.6 {
        return;
    }
    sim.players[i].traps -= 1;
    add(sim, Vector::new(at.x, ground, at.z), yaw);
    let k = sim.traps.len() - 1;
    sim.traps[k].by = by;
    tell(sim, k, "lay", by, 0);
}

/// A bullet struck the world here.
pub fn shot(sim: &mut Sim, at: Vector, by: u32) {
    if let Some(k) = sim.traps.iter().position(|t| t.set && (t.pos + Vector::Y * 0.06 - at).length() < SHOT) {
        spring(sim, k, by, 0);
    }
}

/// Feet on plates. After everybody has moved, monsters included.
pub fn step(sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
    for p in &mut sim.players {
        p.snare_t = (p.snare_t - dt).max(0.0);
    }
    for k in 0..sim.traps.len() {
        let t = sim.traps[k];
        if !t.set {
            continue;
        }
        let on = |p: Vector| dist2(p, t.pos) < PLATE && (p.y - t.pos.y).abs() < 0.35;
        if let Some(i) = sim.players.iter().position(|p| huntable(p) && !p.held() && on(p.m.pos)) {
            let pid = sim.players[i].pid;
            spring(sim, k, 0, pid);
            if t.by == pid {
                blame::note(sim, Stamp::OwnTrap, pid, pid, t.pos, 0.0);
            }
            let p = &mut sim.players[i];
            (p.snare_t, p.m.vel, p.m.roll_t) = (HOLD_SEC, Vector::ZERO, 0.0);
            if p.carrying != 0 {
                crate::carry::drop_from(sim, i);
            }
            crate::tape::scream(sim, i);
            combat::damage(sim, i, 0, 0, tune::get(T::TrapDamage), t.pos + Vector::Y * 0.2, Vector::ZERO, 0.0, 0.0);
        } else if let Some(id) = enemies.list.iter().find(|e| !e.perched() && e.hp > 0.0 && on(e.pos)).map(|e| e.id) {
            spring(sim, k, 0, id);
            enemies.snare(sim, id, tune::get(T::TrapDamage), HOLD_SEC);
        }
    }
}

/// Whoever holds F at a desk speaks out of the speakers.
pub fn desks(sim: &mut Sim) {
    for i in 0..sim.players.len() {
        let p = &sim.players[i];
        let at = |t: &crate::protocol::InteractInit| (Vector::from(t.p) - p.eye()).length() < DESK;
        sim.players[i].on_air = p.input.revive && p.alive() && p.connected && !p.held() && sim.data.interacts.iter().any(|t| t.kind == InteractKind::Pa && at(t));
    }
}

/// A voice at the desk is a noise at every speaker.
pub fn broadcast(sim: &mut Sim, i: usize) {
    let p = &sim.players[i];
    if !p.on_air || p.voice_level <= VOICE_NOISE_MIN {
        return;
    }
    let (source, tick) = (p.pid, sim.tick);
    let radius = SPEAKER[0] + (SPEAKER[1] - SPEAKER[0]) * p.voice_level as f32 / 255.0;
    let speakers: Vec<[f32; 3]> = sim.data.landmarks.iter().filter(|l| l.key == "speaker").map(|l| l.p).collect();
    for pos in speakers {
        sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Voice, source, pos, radius });
    }
}
