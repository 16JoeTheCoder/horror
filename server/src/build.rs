//! Building: the client proposes, this file decides. `client/src/build` runs the same rules for its ghost.
//! A structure is a solid with hit points: monsters path through it at a price, then have to break it.
use rapier3d::prelude::*;

use crate::constants::*;
use crate::design::{BuildDef, DESIGN};
use crate::enemies::{Hit, dist2, huntable};
use crate::protocol::{BreakableKind, BuildKind, GameEvent, StructureSnap};
use crate::sim::{CLIMBABLE, Sim};
use crate::world::{G_PLAYER, G_PROP, G_STATIC, WorldData, groups};

/// Ground under a footprint may rise this much from one corner to another.
const MAX_RISE: f32 = 0.7;
/// Neighbours may touch: footprints are compared this much smaller on every side.
const SLACK: f32 = 0.06;
const BENCH_REACH: f32 = 2.4;
const BENCH_AMMO_SEC: f32 = 12.0;
const BENCH_MEND_RADIUS: f32 = 8.0;
const BENCH_MEND: f32 = 3.0;
/// Lists with nothing but new scratches go out this rarely.
const WORN_TICKS: u64 = 8;
const SPIKE_TICK: f32 = 0.5;

#[derive(Debug, Clone)]
pub struct Structure {
    pub id: u32,
    pub kind: BuildKind,
    pub owner: u32,
    /// Bottom centre.
    pub p: Vector,
    pub yaw: f32,
    pub hp: f32,
    pub collider: Option<ColliderHandle>,
    clock: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    Hands,
    Limit,
    Scrap,
    Range,
    Slope,
    Opening,
    Blocked,
}

impl Structure {
    pub fn def(&self) -> &'static BuildDef {
        &DESIGN.buildables[&self.kind]
    }
    pub fn snap(&self) -> StructureSnap {
        StructureSnap { id: self.id, kind: self.kind, owner: self.owner, p: self.p.into(), yaw: self.yaw, hp: (self.hp / self.def().hp).clamp(0.0, 1.0), tier: 0 }
    }
}

/// Footprint corners on the ground plane.
fn corners(p: Vector, yaw: f32, hx: f32, hz: f32) -> [[f32; 2]; 4] {
    let (s, c) = yaw.sin_cos();
    [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(|[x, z]| [p.x + x * c + z * s, p.z - x * s + z * c])
}

/// Two turned rectangles overlap unless some edge direction separates them.
fn overlap(a: &[[f32; 2]; 4], b: &[[f32; 2]; 4]) -> bool {
    [a, b].iter().all(|r| {
        (0..2).all(|i| {
            let axis = [r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]];
            let span = |q: &[[f32; 2]; 4]| q.iter().map(|c| c[0] * axis[0] + c[1] * axis[1]).fold((f32::MAX, f32::MIN), |m, v| (m.0.min(v), m.1.max(v)));
            let (p, q) = (span(a), span(b));
            p.0 < q.1 && q.0 < p.1
        })
    })
}

/// Where a wish ends up: on the grid, on the ground, in steps of 15 degrees. Boards jump into the nearest doorway.
pub fn settle(data: &WorldData, kind: BuildKind, p: [f32; 3], yaw: f32) -> Option<(Vector, f32)> {
    if kind == BuildKind::Boards {
        let near = |b: &&crate::protocol::BreakableInit| (b.p[0] - p[0]).hypot(b.p[2] - p[2]);
        let door = data.breakables.iter().filter(|b| b.kind == BreakableKind::Door && near(b) < 1.2).min_by(|a, b| near(a).total_cmp(&near(b)))?;
        // On the outside, so the door behind it stays a second barrier.
        let (s, c) = door.yaw.sin_cos();
        return Some((Vector::new(door.p[0] + s * 0.16, door.p[1], door.p[2] + c * 0.16), door.yaw));
    }
    let grid = |v: f32| (v / BUILD_GRID).round() * BUILD_GRID;
    let (x, z, turn) = (grid(p[0]), grid(p[2]), std::f32::consts::PI / 12.0);
    Some((Vector::new(x, data.height_at(x, z), z), (yaw / turn).round() * turn))
}

pub fn check(sim: &Sim, i: usize, kind: BuildKind, p: [f32; 3], yaw: f32) -> Result<(Vector, f32), Refusal> {
    let me = &sim.players[i];
    let def = &DESIGN.buildables[&kind];
    if !huntable(me) || me.carrying != 0 || me.carried_by != 0 || !p.iter().all(|v| v.is_finite()) || !yaw.is_finite() {
        return Err(Refusal::Hands);
    }
    if sim.structures.len() >= MAX_STRUCTURES {
        return Err(Refusal::Limit);
    }
    if me.scrap < def.cost {
        return Err(Refusal::Scrap);
    }
    let (at, yaw) = settle(&sim.data, kind, p, yaw).ok_or(Refusal::Opening)?;
    if dist2(at, me.m.pos) > BUILD_RANGE || (at.y - me.m.pos.y).abs() > 2.5 {
        return Err(Refusal::Range);
    }
    let [hx, hy, hz] = def.half;
    let ground = corners(at, yaw, hx, hz).map(|c| sim.data.height_at(c[0], c[1]));
    let (lo, hi) = ground.iter().fold((at.y, at.y), |m, h| (m.0.min(*h), m.1.max(*h)));
    if hi - lo > MAX_RISE || sim.data.edge(at.x, at.z) > sim.data.limit - 1.0 {
        return Err(Refusal::Slope);
    }
    let mine = corners(at, yaw, hx - SLACK, hz - SLACK);
    // Asked of the list, not the physics world: what was built this very tick is not in there yet.
    if sim.structures.iter().any(|s| overlap(&mine, &corners(s.p, s.yaw, s.def().half[0] - SLACK, s.def().half[2] - SLACK))) {
        return Err(Refusal::Blocked);
    }
    if sim.targets.iter().any(|t| dist2(t.pos, at) < t.radius + hx.min(hz) + 0.2) {
        return Err(Refusal::Blocked);
    }
    // Clear of trees, rocks, houses, crates and people. The lowest part may dip into a slope.
    let foot = (hi - at.y + 0.12).min(2.0 * hy - 0.1);
    let half = Vector::new(hx - SLACK, (2.0 * hy - foot) * 0.5, hz - SLACK);
    let pose = Pose::from_parts(at + Vector::Y * (foot + half.y), Rotation::from_rotation_y(yaw));
    let frame = |h: ColliderHandle, _: &Collider| kind != BuildKind::Boards || sim.phys.colliders[h].collision_groups().memberships.contains(G_PLAYER);
    let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP | G_PLAYER)).predicate(&frame);
    if sim.phys.query_pipeline_with_filter(f).intersect_shape(pose, &Cuboid::new(half)).next().is_some() {
        return Err(Refusal::Blocked);
    }
    Ok((at, yaw))
}

pub fn place(sim: &mut Sim, i: usize, kind: BuildKind, p: [f32; 3], yaw: f32) -> Result<u32, Refusal> {
    let (at, yaw) = check(sim, i, kind, p, yaw)?;
    let def = &DESIGN.buildables[&kind];
    let collider = def.solid.then(|| {
        let c = ColliderBuilder::cuboid(def.half[0], def.half[1], def.half[2]).translation(at + Vector::Y * def.half[1]).rotation(Vector::new(0.0, yaw, 0.0));
        let mark = if kind == BuildKind::Platform { CLIMBABLE } else { 0 };
        sim.phys.insert_collider(c.collision_groups(groups(G_STATIC, Group::ALL)).friction(0.9).user_data(mark), None)
    });
    sim.next_structure += 1;
    let (id, by) = (sim.next_structure, sim.players[i].pid);
    sim.players[i].scrap -= def.cost;
    sim.structures.push(Structure { id, kind, owner: by, p: at, yaw, hp: def.hp, collider, clock: 0.0 });
    sim.built();
    sim.events.push(GameEvent::StructureBuilt { id, by, p: at.into() });
    Ok(id)
}

/// Anyone in reach may take a structure down. Half its price comes back, less what the monsters took.
pub fn demolish(sim: &mut Sim, i: usize, id: u32) -> bool {
    let me = &sim.players[i];
    let Some(k) = sim.structures.iter().position(|s| s.id == id) else { return false };
    let s = &sim.structures[k];
    if !huntable(me) || me.carried_by != 0 || dist2(s.p, me.m.pos) > BUILD_RANGE {
        return false;
    }
    let back = (s.def().cost as f32 * 0.5 * s.hp / s.def().hp).floor() as u16;
    sim.players[i].scrap = sim.players[i].scrap.saturating_add(back);
    damage(sim, id, f32::MAX, Vector::ZERO);
    true
}

pub fn damage(sim: &mut Sim, id: u32, dmg: f32, impulse: Vector) {
    let Some(k) = sim.structures.iter().position(|s| s.id == id) else { return };
    let s = &mut sim.structures[k];
    s.hp -= dmg;
    let (destroyed, build, at) = (s.hp <= 0.0, s.kind, s.p + Vector::Y * s.def().half[1]);
    if destroyed {
        let s = sim.structures.remove(k);
        if let Some(c) = s.collider {
            sim.phys.remove_collider(c);
        }
        sim.built();
    } else {
        sim.structures_worn = true;
    }
    sim.events.push(GameEvent::StructureHit { id, p: at.into(), impulse: impulse.into(), destroyed, build });
}

/// Spikes bite, benches mend and hand out magazines.
pub fn step(sim: &mut Sim, dt: f32) {
    // Thirty-five monsters scratch at a fort all the time. The event tells at once, the list follows.
    if sim.structures_worn && sim.tick.is_multiple_of(WORN_TICKS) {
        sim.structures_changed = true;
        sim.structures_worn = false;
    }
    // Backwards: a trap that wears out is removed on the way.
    for k in (0..sim.structures.len()).rev() {
        let s = &mut sim.structures[k];
        s.clock += dt;
        let (at, def, id, owner) = (s.p, s.def(), s.id, s.owner);
        match s.kind {
            BuildKind::Spikes if s.clock >= SPIKE_TICK => {
                s.clock = 0.0;
                let on = corners(s.p, s.yaw, def.half[0], def.half[2]);
                let mut bitten = 0;
                for t in &sim.targets {
                    let r = t.radius * 0.7;
                    let body = [[-r, -r], [r, -r], [r, r], [-r, r]].map(|c| [t.pos.x + c[0], t.pos.z + c[1]]);
                    if overlap(&on, &body) && (t.pos.y - at.y).abs() < 1.0 {
                        bitten += 1;
                        let hit = Hit { id: t.id, by: owner, weapon: 0, dmg: def.dps * SPIKE_TICK, at: t.pos + Vector::Y * 0.2, dir: Vector::Y, knock: 0.0 };
                        sim.enemy_hits.push(hit);
                    }
                }
                if bitten > 0 {
                    // Every bite blunts them.
                    damage(sim, id, bitten as f32 * 5.0, Vector::ZERO);
                }
            }
            BuildKind::Bench => {
                let due = s.clock >= BENCH_AMMO_SEC;
                for o in sim.structures.iter_mut().filter(|o| dist2(o.p, at) < BENCH_MEND_RADIUS && o.hp < o.def().hp) {
                    o.hp = (o.hp + BENCH_MEND * dt).min(o.def().hp);
                }
                if due && let Some(p) = sim.players.iter_mut().find(|p| huntable(p) && dist2(p.m.pos, at) < BENCH_REACH && p.wants_ammo()) {
                    p.restock();
                    let by = p.pid;
                    sim.structures[k].clock = 0.0;
                    sim.events.push(GameEvent::Pickup { id: 0, by, item: crate::protocol::PickupKind::Ammo });
                }
            }
            _ => {}
        }
    }
}
