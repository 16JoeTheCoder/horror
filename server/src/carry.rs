//! G: hoist a teammate who is down or has lost a leg, and set them down again. The carrier is slower,
//! cannot roll or jump and has one hand for the pistol. The passenger sends input but does not move.
use std::f32::consts::{FRAC_PI_2, PI};

use rapier3d::prelude::*;

use crate::constants::*;
use crate::protocol::GameEvent;
use crate::sim::Sim;
use crate::vehicle;
use crate::world::{G_PLAYER, G_PROP, G_STATIC, groups};

/// Severed bits that take a leg away.
const LEGS: u16 = 0b1_1110_0000;

fn can_ride(sim: &Sim, t: usize) -> bool {
    let p = &sim.players[t];
    p.connected && !p.dead && !p.held() && p.carrying == 0 && (p.downed || p.limb_mask & LEGS != 0)
}
fn can_lift(sim: &Sim, i: usize) -> bool {
    let p = &sim.players[i];
    p.connected && p.alive() && !p.held() && p.core == 0 && p.limb_mask & LEGS == 0 && p.m.roll_t <= 0.0
}

pub fn step(sim: &mut Sim) {
    for i in 0..sim.players.len() {
        let pressed = std::mem::take(&mut sim.players[i].carry_press);
        if !pressed {
            continue;
        }
        if sim.players[i].core != 0 {
            crate::story::drop_core(sim, i);
        } else if sim.players[i].vehicle != 0 {
            slide_over(sim, i);
        } else if sim.players[i].carrying != 0 {
            drop_from(sim, i);
        } else if sim.players[i].carried_by != 0 {
            // Somebody with one leg may climb down by themselves.
            if sim.players[i].alive()
                && let Some(c) = sim.index(sim.players[i].carried_by)
            {
                drop_from(sim, c);
            }
        } else if can_lift(sim, i) {
            let at = sim.players[i].m.pos;
            let near = (0..sim.players.len())
                .filter(|&t| t != i && can_ride(sim, t))
                .map(|t| (t, (sim.players[t].m.pos - at).length()))
                .filter(|t| t.1 <= CARRY_RANGE)
                .min_by(|a, b| a.1.total_cmp(&b.1));
            if let Some((t, _)) = near {
                let (by, target) = (sim.players[i].pid, sim.players[t].pid);
                sim.players[i].carrying = target;
                sim.players[t].carried_by = by;
                sim.events.push(GameEvent::Carry { by, target, on: true });
            } else {
                crate::toys::lay(sim, i);
            }
        }
    }
    // Whatever ends one side of it ends both: a fall, a death, a lost connection, a revive.
    for i in 0..sim.players.len() {
        let target = sim.players[i].carrying;
        if target == 0 {
            continue;
        }
        let ok = sim.index(target).is_some_and(|t| {
            let p = &sim.players[t];
            p.connected && !p.dead && p.carried_by == sim.players[i].pid && (p.downed || p.limb_mask & LEGS != 0)
        });
        let c = &sim.players[i];
        if !ok || !c.alive() || !c.connected || c.limb_mask & LEGS != 0 {
            drop_from(sim, i);
        } else if let Some(t) = sim.index(target) {
            let pos = sim.players[i].m.pos + Vector::Y * CARRY_LIFT;
            let m = &mut sim.players[t].m;
            (m.pos, m.vel, m.grounded, m.roll_t) = (pos, Vector::ZERO, false, 0.0);
        }
    }
    // A passenger whose carrier left the room or was put back at the spawn.
    for t in 0..sim.players.len() {
        let (me, by) = (sim.players[t].pid, sim.players[t].carried_by);
        if by != 0 && !sim.players.iter().any(|p| p.pid == by && p.carrying == me) {
            sim.players[t].carried_by = 0;
        }
    }
}

/// From a passenger seat to the empty wheel.
fn slide_over(sim: &mut Sim, i: usize) {
    let (id, seat) = (sim.players[i].vehicle, sim.players[i].seat);
    if seat != 0
        && sim.players[i].alive()
        && vehicle::rider(sim, id, 0).is_none()
        && let Some(k) = sim.carts.iter().position(|c| c.id == id)
    {
        vehicle::board(sim, i, k, 0, "over");
    }
}

/// Everything a body cannot stand in.
pub fn solid<'a>() -> QueryFilter<'a> {
    QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP))
}

/// Room for a standing body here?
pub fn fits(sim: &Sim, feet: Vector) -> bool {
    let q = sim.phys.query_pipeline_with_filter(solid());
    let half = STAND_HEIGHT * 0.5;
    let body = Capsule::new_y(half - CAPSULE_RADIUS, CAPSULE_RADIUS - 0.04);
    q.intersect_shape(Pose::from_translation(feet + Vector::Y * (half + 0.05)), &body).next().is_none()
}

/// Sets the passenger down beside the carrier: in front, to the sides, behind, else where they stand.
pub fn drop_from(sim: &mut Sim, i: usize) {
    let (by, target) = (sim.players[i].pid, std::mem::take(&mut sim.players[i].carrying));
    let Some(t) = sim.index(target).filter(|&t| sim.players[t].carried_by == by) else { return };
    let (at, yaw) = (sim.players[i].m.pos, sim.players[i].m.yaw);
    let spot = [0.0, FRAC_PI_2, -FRAC_PI_2, PI].into_iter().find_map(|a| free_spot(sim, at, yaw + a)).unwrap_or(at);
    let p = &mut sim.players[t];
    p.carried_by = 0;
    (p.m.pos, p.m.vel) = (spot, Vector::ZERO);
    sim.events.push(GameEvent::Carry { by, target, on: false });
}

/// Ground a metre away that a crouched body fits on and can be reached without a wall in between.
pub fn free_spot(sim: &Sim, from: Vector, yaw: f32) -> Option<Vector> {
    let q = sim.phys.query_pipeline_with_filter(QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP)));
    let chest = from + Vector::Y * 0.7;
    let step = Vector::new(yaw.sin(), 0.0, yaw.cos()) * 0.9;
    if q.cast_ray(&Ray::new(chest, step * 1.4), 1.0, true).is_some() {
        return None;
    }
    let (_, fall) = q.cast_ray(&Ray::new(chest + step, -Vector::Y), 1.6, true)?;
    let feet = chest + step - Vector::Y * (fall - KCC_OFFSET);
    let half = CROUCH_HEIGHT * 0.5;
    let body = Capsule::new_y(half - CAPSULE_RADIUS, CAPSULE_RADIUS - 0.02);
    q.intersect_shape(Pose::from_translation(feet + Vector::Y * (half + 0.05)), &body).next().is_none().then_some(feet)
}
