//! Flares and grenades: a small ball that flies, bounces and ends. Explosions, from grenades and from drums.
use rapier3d::prelude::*;

use crate::breakables;
use crate::combat;
use crate::constants::*;
use crate::design::DESIGN;
use crate::enemies::Hit;
use crate::noise::NoiseKind;
use crate::protocol::{BreakableKind, GameEvent, ThrowKind, ThrownSnap};
use crate::sim::Sim;
use crate::world::{G_PLAYER, G_PROP, G_STATIC, groups};

const GRAVITY: f32 = 12.0;
const BOUNCE: f32 = 0.42;
/// Speed it keeps at each touch: it lies about where it was thrown.
const GRIP: f32 = 0.62;
const RADIUS: f32 = 0.06;
const AGAIN: f32 = 0.7;
/// More than this in the air at once, and the oldest goes.
const MOST: usize = 12;
/// So near, something takes the air from a flare.
const CHOKE: f32 = 12.0;
/// What a flare does to a drum per second.
const BURN: f32 = 9.0;
/// A drum, in metres and points.
pub const DRUM: [f32; 3] = [5.0, 140.0, 13.0];

#[derive(Debug, Clone, Copy)]
pub struct Thrown {
    pub id: u32,
    pub kind: ThrowKind,
    pub owner: u32,
    pub pos: Vector,
    vel: Vector,
    pub fuse: f32,
    /// Has only just left the hand.
    pub fresh: bool,
}

impl Thrown {
    pub fn snap(&self) -> ThrownSnap {
        ThrownSnap { id: self.id, kind: self.kind, p: self.pos.into(), fuse: self.fuse }
    }
}

fn walls() -> QueryFilter<'static> {
    QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP))
}

/// Out of the hand, if there is one to throw and a hand to throw it.
pub fn throw(sim: &mut Sim, i: usize) {
    let p = &mut sim.players[i];
    let which = std::mem::take(&mut p.throw_press);
    let (kind, slot) = match which {
        1 => (ThrowKind::Flare, 0),
        2 => (ThrowKind::Frag, 1),
        _ => return,
    };
    if p.nades[slot] == 0 || p.throw_cd > 0.0 || !p.alive() || p.held() || p.core != 0 || p.carrying != 0 || p.trip_t > 0.0 || p.reviving {
        return;
    }
    p.nades[slot] -= 1;
    p.throw_cd = AGAIN;
    let def = &DESIGN.throwables[if slot == 0 { "flare" } else { "frag" }];
    let (eye, dir, owner, run) = (p.eye(), combat::aim_dir(p.m.yaw, p.m.pitch + 0.12), p.pid, p.m.vel);
    // Starts at the eye and never beyond a wall the hand is pressed against.
    let free = sim.phys.query_pipeline_with_filter(walls()).cast_ray(&Ray::new(eye, dir), 0.45, true).map_or(0.45, |h| (h.1 - 0.1).max(0.0));
    sim.next_thrown += 1;
    sim.thrown.push(Thrown { id: sim.next_thrown, kind, owner, pos: eye + dir * free, vel: dir * def.speed + run * 0.5, fuse: def.fuse, fresh: true });
    if kind == ThrowKind::Flare {
        sim.memory.flares += 1;
    }
    if sim.thrown.len() > MOST {
        sim.thrown.remove(0);
    }
}

/// One tick of a small thing in the air.
pub fn fly(sim: &Sim, pos: &mut Vector, vel: &mut Vector, dt: f32) {
    vel.y -= GRAVITY * dt;
    let mut left = dt;
    // A corner is two bounces in one tick.
    for _ in 0..3 {
        let step = *vel * left;
        let len = step.length();
        if len < 1e-4 {
            break;
        }
        let dir = step / len;
        let hit = sim.phys.query_pipeline_with_filter(walls()).cast_ray_and_get_normal(&Ray::new(*pos, dir), len + RADIUS, true);
        let Some((_, h)) = hit else {
            *pos += step;
            break;
        };
        let go = (h.time_of_impact - RADIUS).max(0.0);
        *pos += dir * go;
        let n = h.normal;
        *vel = (*vel - n * (vel.dot(n) * (1.0 + BOUNCE))) * GRIP;
        if n.y > 0.7 && vel.length() < 1.2 {
            *vel = Vector::ZERO;
        }
        left *= 1.0 - (go / len).min(1.0);
    }
    // Never below the ground, whatever the ray thought.
    let floor = sim.data.height_at(pos.x, pos.z);
    if pos.y < floor - 0.3 {
        pos.y = floor + RADIUS;
        *vel = Vector::ZERO;
    }
}

pub fn step(sim: &mut Sim, dt: f32) {
    for i in 0..sim.players.len() {
        sim.players[i].throw_cd = (sim.players[i].throw_cd - dt).max(0.0);
        throw(sim, i);
    }
    let mut list = std::mem::take(&mut sim.thrown);
    let mut bang = vec![];
    list.retain_mut(|t| {
        t.fuse -= dt;
        fly(sim, &mut t.pos, &mut t.vel, dt);
        if t.fuse <= 0.0 && t.kind == ThrowKind::Frag {
            bang.push((t.pos, t.owner));
        }
        t.fuse > 0.0
    });
    sim.thrown = list;
    // A flare lying against a drum burns through it, in bites of half a second.
    let burns = sim.tick.is_multiple_of(TICK_HZ as u64 / 2);
    for f in sim.thrown.clone().iter().filter(|t| burns && t.kind == ThrowKind::Flare) {
        for k in 0..sim.breakables.len() {
            let p = sim.data.breakables[k].p;
            if sim.breakables[k].kind == BreakableKind::Drum && sim.breakables[k].hp > 0.0 && (p[0] - f.pos.x).hypot(p[2] - f.pos.z) < 0.75 && (f.pos.y - p[1]).abs() < 1.2 {
                breakables::damage(sim, k, BURN * 0.5, p.into(), Vector::ZERO);
            }
        }
    }
    // Drums that broke last tick go off now, so a row of them goes off as a row.
    for k in 0..sim.breakables.len() {
        let b = &mut sim.breakables[k];
        if b.kind == BreakableKind::Drum && b.hp <= 0.0 && b.on {
            b.on = false;
            sim.breakables_changed = true;
            let at = Vector::from(sim.data.breakables[k].p) + Vector::Y * 0.5;
            explode(sim, at, DRUM[0], DRUM[1], DRUM[2], 0, 60.0);
        }
    }
    let d = &DESIGN.throwables["frag"];
    for (at, by) in bang {
        explode(sim, at + Vector::Y * 0.1, crate::tune::get(crate::tune::T::FragRadius), crate::tune::get(crate::tune::T::FragDamage), d.knock, by, d.noise);
    }
}

/// Near anything that hunts, a flare burns twice as fast: its light tells how close it is before anybody sees it.
pub fn choke(sim: &mut Sim, enemies: &crate::enemies::EnemySystem, dt: f32) {
    for t in sim.thrown.iter_mut().filter(|t| t.kind == ThrowKind::Flare) {
        if enemies.list.iter().any(|e| e.hp > 0.0 && !e.disguised && (e.pos - t.pos).length() < CHOKE) {
            t.fuse -= dt;
        }
    }
}

/// Hurts what it can see. Friends too, by the share of friendly fire. Sets off the drums it reaches, one tick later each.
pub fn explode(sim: &mut Sim, at: Vector, radius: f32, dmg: f32, knock: f32, by: u32, noise: f32) {
    sim.events.push(GameEvent::Explosion { p: at.into(), radius });
    combat::make_noise(sim, NoiseKind::Gunshot, by, at, noise);
    let open = |sim: &Sim, to: Vector| {
        let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
        sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(at, (to - at) * 0.95), 1.0, true).is_none()
    };
    let share = |d: f32| (1.0 - d / radius).max(0.0).sqrt();
    for t in sim.targets.clone() {
        let to = t.pos + Vector::Y * (t.height * 0.5);
        let k = share((to - at).length() - t.radius);
        if k > 0.0 && open(sim, to) {
            sim.enemy_hits.push(Hit { id: t.id, by, weapon: 0, dmg: dmg * k, at: to, dir: (to - at).normalize_or_zero(), knock: knock * k });
        }
    }
    for i in 0..sim.players.len() {
        let to = sim.players[i].center();
        let k = share((to - at).length() - CAPSULE_RADIUS);
        if k > 0.0 && sim.players[i].connected && !sim.players[i].held() && open(sim, to) {
            combat::damage(sim, i, by, 0, dmg * k, to, (to - at).normalize_or_zero(), knock * k, 3.0 * k);
        }
    }
    for k in 0..sim.breakables.len() {
        let b = &sim.data.breakables[k];
        let to = Vector::new(b.p[0], b.p[1] + b.half[1], b.p[2]);
        let s = share((to - at).length() - b.half[0].min(1.0));
        if s > 0.0 && sim.breakables[k].collider.is_some() && !matches!(sim.breakables[k].kind, BreakableKind::Shutter | BreakableKind::Rockfall) {
            sim.hitter = by;
            breakables::damage(sim, k, dmg * s, to, (to - at).normalize_or_zero() * knock * s);
        }
    }
}
