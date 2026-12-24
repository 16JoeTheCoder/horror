//! A monster that has somebody in its hands. Two ways it ends up there: a blow that would have downed them (the live
//! grab, 0.9 s to be shot free), or a Lurker or Brute that found them alone (the Yoink, up to six seconds through the
//! woods). Both end as exactly one of saved, dropped or downed, whatever happens to either side in between.
use rapier3d::prelude::*;

use crate::carry;
use crate::combat;
use crate::constants::*;
use crate::enemies::{Enemy, dist2, huntable};
use crate::protocol::{EnemyKind, GameEvent};
use crate::sim::{PlayerState, Sim};

pub const LIFT_SEC: f32 = 0.9;
pub const DRAG_SEC: f32 = 6.0;
pub const DRAG_SPEED: f32 = 12.0;
/// Damage from anybody, the victim included, that makes it let go.
pub const BREAK: f32 = 60.0;
/// Nobody within this distance: easy prey.
pub const ALONE: f32 = 22.0;
/// Seconds before the same player can be lifted or dragged again.
const REST: [f32; 2] = [60.0, 120.0];
const SAVED_HP: f32 = 15.0;
/// What the ride through the woods costs. It never kills by itself.
const DRAG_DMG: f32 = 35.0;

#[derive(Debug, Clone, Copy)]
pub struct Grip {
    pub pid: u32,
    pub drag: bool,
    pub t: f32,
    pub hurt: f32,
    /// Where it drags them.
    pub to: Vector,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    Saved,
    Dropped,
    Downed,
}

/// Would this blow become a grab? `lethal`: it would down them.
pub fn wants(sim: &Sim, e: &Enemy, i: usize, lethal: bool) -> Option<bool> {
    let p = &sim.players[i];
    if e.kind == EnemyKind::Crawler || p.held() || p.grabbed_by != 0 || e.arms_lost() {
        return None;
    }
    if lethal {
        return (p.grab_cd[0] <= 0.0).then_some(false);
    }
    let friends = || sim.players.iter().filter(|q| q.pid != p.pid && huntable(q));
    // Somebody has to be able to come after them.
    let alone = friends().next().is_some() && friends().all(|q| dist2(q.m.pos, p.m.pos) > ALONE);
    (matches!(e.kind, EnemyKind::Lurker | EnemyKind::Brute) && alone && p.grab_cd[1] <= 0.0).then_some(true)
}

pub fn start(sim: &mut Sim, e: &Enemy, i: usize, drag: bool, to: Vector) -> Grip {
    if sim.players[i].carrying != 0 {
        carry::drop_from(sim, i);
    }
    let p = &mut sim.players[i];
    p.grabbed_by = e.id;
    p.grab_cd[drag as usize] = REST[drag as usize];
    p.reviving = false;
    p.reload_t = 0.0;
    p.fear = 1.0;
    (p.m.roll_t, p.m.vel) = (0.0, Vector::ZERO);
    let target = p.pid;
    sim.events.push(GameEvent::Grab { target, by: e.id, drag, seconds: if drag { DRAG_SEC } else { LIFT_SEC } });
    Grip { pid: target, drag, t: 0.0, hurt: 0.0, to }
}

/// Where the body hangs: in front of the jaws, or over the shoulder.
pub fn socket(e: &Enemy, drag: bool) -> Vector {
    let f = combat::aim_dir(e.yaw, 0.0);
    let (ahead, up) = if drag { (-0.35, (e.height() - 1.0).max(0.4)) } else { (e.radius() + 0.42, (e.height() - EYE_CROUCH - 0.1).clamp(0.2, 0.9)) };
    e.pos + f * ahead + Vector::Y * up
}

/// One tick of a grip. Some = it is over.
pub fn hold(sim: &mut Sim, e: &Enemy, g: &mut Grip, dt: f32) -> Option<End> {
    let i = sim.players.iter().position(|p| p.pid == g.pid && p.grabbed_by == e.id)?;
    g.t += dt;
    let p = &mut sim.players[i];
    p.m.pos = socket(e, g.drag);
    (p.m.vel, p.m.grounded, p.fear) = (Vector::ZERO, false, 1.0);
    if g.hurt >= BREAK {
        return Some(End::Saved);
    }
    if g.t < if g.drag { DRAG_SEC } else { LIFT_SEC } {
        return None;
    }
    Some(if g.drag { End::Dropped } else { End::Downed })
}

/// Back on the ground, wherever there is room, and tumbling.
pub fn release(sim: &mut Sim, i: usize, from: Option<&Enemy>, drag: bool, end: End) {
    let p = &mut sim.players[i];
    let (target, by) = (p.pid, std::mem::take(&mut p.grabbed_by));
    let (at, yaw) = from.map_or((p.m.pos, p.m.yaw), |e| (e.pos, e.yaw));
    // The monster stands on ground a body fits on. In front of it if there is room, else where it stands.
    let at = Vector::new(at.x, sim.data.height_at(at.x, at.z) + 0.03, at.z);
    let ahead = at + combat::aim_dir(yaw, 0.0) * 0.9;
    let ahead = Vector::new(ahead.x, sim.data.height_at(ahead.x, ahead.z) + 0.03, ahead.z);
    let clear = sim.phys.query_pipeline_with_filter(carry::solid()).cast_ray(&Ray::new(at + Vector::Y, ahead - at), 1.0, true).is_none();
    let spot = if clear && sim.data.edge(ahead.x, ahead.z) < sim.data.limit && carry::fits(sim, ahead) {
        ahead
    } else {
        (0..8).find_map(|k| carry::free_spot(sim, at, k as f32 * 0.785)).unwrap_or(at)
    };
    // Never up the cliff: at its foot they are thrown back into the woods.
    let dir = combat::aim_dir(yaw, 0.0);
    let dir = if sim.data.edge(spot.x + dir.x * 1.5, spot.z + dir.z * 1.5) > sim.data.limit - 0.5 { Vector::new(-spot.x, 0.0, -spot.z).normalize_or_zero() } else { dir };
    let fling = dir * 2.5 + Vector::Y * 2.0;
    let p = &mut sim.players[i];
    (p.m.pos, p.m.vel, p.m.grounded) = (spot, Vector::ZERO, false);
    sim.events.push(GameEvent::GrabEnd { target, by, saved: end == End::Saved });
    if p.dead || p.downed || !p.connected {
        return;
    }
    let dmg = match end {
        End::Downed => {
            let p = &mut sim.players[i];
            p.m.vel = fling;
            return combat::damage(sim, i, 0, 0, 2.0 * MAX_HP, spot + Vector::Y, dir, 2.5, 2.0);
        }
        End::Saved if !drag => {
            p.hp = p.hp.min(SAVED_HP);
            0.0
        }
        End::Saved => 0.0,
        End::Dropped => (DRAG_DMG * crate::tune::get(crate::tune::T::HurtAll)).min(p.hp - 1.0).max(0.0),
    };
    p.hp -= dmg;
    (p.m.vel, p.m.stagger) = (fling, 0.6);
    sim.events.push(GameEvent::HitImpulse { target, by: 0, weapon: 0, dmg, p: spot.into(), impulse: fling.into(), ragdoll: true });
}

/// The other half of the promise: nobody keeps hanging from a monster that is dead, gone or busy with something else.
pub fn sweep(sim: &mut Sim, holds: impl Fn(u32, u32) -> bool, dt: f32) {
    for i in 0..sim.players.len() {
        let p: &mut PlayerState = &mut sim.players[i];
        p.grab_cd = p.grab_cd.map(|t| (t - dt).max(0.0));
        if p.grabbed_by != 0 && !holds(p.grabbed_by, p.pid) {
            release(sim, i, None, false, End::Saved);
        }
    }
}
