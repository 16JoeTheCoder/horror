//! Doors, windows, fuse boxes and floodlights: static colliders with hit points. A broken one lets
//! players, bullets, sight and monsters through on the very same tick, on both sides of the wire.
use rapier3d::prelude::*;

use crate::constants::CAPSULE_RADIUS;
use crate::protocol::{BreakableInit, BreakableKind, BreakableSnap, GameEvent};
use crate::sim::Sim;
use crate::world::{G_PROP, G_STATIC, groups};

pub fn hit_points(kind: BreakableKind) -> f32 {
    match kind {
        // Five swings of the pipe, nine seconds of a Crawler, three blows of the Brute.
        BreakableKind::Door => 90.0,
        BreakableKind::Window => 20.0,
        BreakableKind::Fusebox => 60.0,
        BreakableKind::Floodlight => 45.0,
        BreakableKind::Support => 110.0,
        BreakableKind::Drum => 18.0,
        BreakableKind::Rockfall | BreakableKind::Shutter => 1e9,
    }
}

pub fn surface(kind: BreakableKind) -> &'static str {
    if matches!(kind, BreakableKind::Door | BreakableKind::Support) { "wood" } else if kind == BreakableKind::Rockfall { "world" } else { "metal" }
}

#[derive(Debug, Clone)]
pub struct Breakable {
    pub id: u32,
    pub kind: BreakableKind,
    pub hp: f32,
    /// Powered: floodlights and fuse boxes. For a door: open.
    pub on: bool,
    /// Somebody has turned the key. It has to be broken.
    pub locked: bool,
    /// Whoever hit it last, 0 = nobody.
    pub by: u32,
    /// None once it is broken, and while a door stands open.
    pub collider: Option<ColliderHandle>,
}

impl Breakable {
    /// `hp` goes out as a share of its full health.
    pub fn snap(&self) -> BreakableSnap {
        BreakableSnap { id: self.id, hp: (self.hp / hit_points(self.kind)).max(0.0), on: self.on && self.hp > 0.0 }
    }
}

pub fn index_of(sim: &Sim, c: ColliderHandle) -> Option<usize> {
    sim.breakables.iter().position(|b| b.collider == Some(c))
}

/// Opens or shuts a door. It does not shut on anybody, nor on a monster. Says whether it is open now.
pub fn swing(sim: &mut Sim, k: usize) -> Option<bool> {
    let (b, d) = (&sim.breakables[k], &sim.data.breakables[k]);
    if b.kind != BreakableKind::Door || b.hp <= 0.0 {
        return None;
    }
    if let Some(c) = b.collider {
        sim.phys.remove_collider(c);
        (sim.breakables[k].collider, sim.breakables[k].on) = (None, true);
    } else {
        let (s, c) = d.yaw.sin_cos();
        let near = |p: Vector, r: f32| {
            let (dx, dz) = (p.x - d.p[0], p.z - d.p[2]);
            (dx * c - dz * s).abs() < d.half[0] + r && (dx * s + dz * c).abs() < d.half[2] + r + 0.03
        };
        if sim.players.iter().any(|p| p.connected && !p.dead && near(p.m.pos, CAPSULE_RADIUS)) || sim.targets.iter().any(|t| near(t.pos, t.radius)) {
            return None;
        }
        let shut = sim.phys.insert_collider(collider(d), None);
        (sim.breakables[k].collider, sim.breakables[k].on) = (Some(shut), false);
    }
    sim.breakables_changed = true;
    Some(sim.breakables[k].on)
}

/// Opens or shuts something whatever stands there. The caller has seen to that.
pub fn set(sim: &mut Sim, k: usize, open: bool) {
    if sim.breakables[k].hp <= 0.0 || sim.breakables[k].on == open {
        return;
    }
    if let Some(c) = sim.breakables[k].collider.take() {
        sim.phys.remove_collider(c);
    }
    if !open {
        let b = collider(&sim.data.breakables[k]);
        sim.breakables[k].collider = Some(sim.phys.insert_collider(b, None));
    }
    sim.breakables[k].on = open;
    sim.breakables_changed = true;
}

/// Windows count as props: they stop bodies and bullets, but not eyes.
pub fn collider(b: &BreakableInit) -> ColliderBuilder {
    let g = groups(if b.kind == BreakableKind::Window { G_PROP } else { G_STATIC }, Group::ALL);
    let c = ColliderBuilder::cuboid(b.half[0], b.half[1], b.half[2]).translation(Vector::new(b.p[0], b.p[1] + b.half[1], b.p[2]));
    c.rotation(Vector::new(0.0, b.yaw, 0.0)).collision_groups(g).friction(0.9)
}

pub fn damage(sim: &mut Sim, k: usize, dmg: f32, at: Vector, impulse: Vector) {
    let b = &mut sim.breakables[k];
    let Some(c) = b.collider else { return };
    b.hp -= dmg;
    b.by = sim.hitter;
    let (id, broken) = (b.id, b.hp <= 0.0);
    if broken {
        b.hp = 0.0;
        b.collider = None;
        sim.phys.remove_collider(c);
    }
    sim.breakables_changed = true;
    sim.events.push(GameEvent::BreakableHit { id, p: at.into(), impulse: impulse.into(), broken });
}
