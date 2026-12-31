//! CS19: what a person standing there would know. The only place where companions meet the world: `companion.rs` never sees a
//! list of monsters, it is handed percepts.
use rapier3d::prelude::*;

use crate::combat;
use crate::enemies::{EnemySystem, huntable};
use crate::noise::NoiseKind;
use crate::protocol::{EnemyKind, EnemyState, TorchFault};
use crate::sim::Sim;
use crate::tune::{self, T};
use crate::world::{G_PLAYER, G_STATIC, groups};

/// At most this many sight rays for one look around. A companion costs no more than six rays a tick.
pub const MAX_RAYS: usize = 6;
/// 100 degrees of view: the cosine of half of it.
const VIEW_COS: f32 = 0.642_787_6;
/// Inside this many metres a face that is not a teammate's comes apart.
pub const CLOSE: f32 = 5.0;
/// How long a thing once seen is kept in mind.
pub const BELIEF_SEC: f32 = 12.0;
/// Somebody at arm's length beside or behind you is noticed without looking straight at them.
const NOTICE: f32 = 2.2;

/// What somebody takes a thing for, which is not always what it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Seems {
    /// This player, as far as anybody can tell. A Mimic and the Hollow are taken for one too.
    Friend(u32),
    /// Nothing human.
    Wrong,
    Stranger,
    Shot,
    Scream,
    Voice,
    Noise,
}

#[derive(Debug, Clone, Copy)]
pub struct Percept {
    pub what: Seems,
    /// Where they think it is. For a sound: a rough place, rougher the farther it was.
    pub at: Vector,
    /// 0..1
    pub sure: f32,
    /// What the eyes make of a figure: the real teammate for a player, or what the mask shows for one wearing a face.
    /// None for a monster seen for what it is and for a sound.
    pub seen: Option<Seen>,
}

/// Last known things, decaying over `BELIEF_SEC`.
#[derive(Debug, Clone, Copy)]
pub struct Belief {
    pub what: Seems,
    pub at: Vector,
    pub sure: f32,
    pub tick: u64,
}

/// What a companion can tell of a teammate by looking at them.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Seen {
    pub down: bool,
    pub dead: bool,
    pub crouch: bool,
    pub light: bool,
    pub grabbed: bool,
    pub carried: bool,
    pub locker: bool,
    pub core: bool,
    /// Somebody at a keyboard, not another companion.
    pub person: bool,
}

/// How a player looks right now.
pub fn look(sim: &Sim, pid: u32) -> Option<Seen> {
    let p = sim.players.iter().find(|p| p.pid == pid)?;
    Some(seen_of(p))
}

fn seen_of(p: &crate::sim::PlayerState) -> Seen {
    Seen {
        down: p.downed,
        dead: p.dead,
        crouch: p.m.crouched(),
        light: p.torch.beam > 0.3 || (p.light && p.torch.fault == TorchFault::None),
        grabbed: p.grabbed_by != 0,
        carried: p.carried_by != 0,
        locker: p.locker != 0,
        core: p.core != 0,
        person: p.person(),
    }
}

/// What a mask shows: a teammate standing there, whatever the real one is doing.
fn mask_seen() -> Seen {
    Seen { person: true, ..Seen::default() }
}

/// The player whose body covers `target`, if any. Uses the whole capsule, so a point at eye, chest or feet finds them.
fn player_at(sim: &Sim, target: Vector) -> Option<usize> {
    sim.players
        .iter()
        .enumerate()
        .filter(|(_, p)| !p.dead)
        .filter(|(_, p)| {
            (p.m.pos.x - target.x).hypot(p.m.pos.z - target.z) < 0.55
                && target.y >= p.m.pos.y - 0.5
                && target.y <= p.m.pos.y + p.m.height + 0.5
        })
        .min_by(|a, b| (a.1.center() - target).length_squared().total_cmp(&(b.1.center() - target).length_squared()))
        .map(|(k, _)| k)
}

/// Is `target` in somebody's torch beam, theirs or the observer's own?
fn in_beam(sim: &Sim, target: Vector) -> bool {
    let reach = tune::get(T::SenseTorch);
    sim.players.iter().filter(|p| huntable(p) && (p.torch.beam > 0.3 || (p.light && p.torch.fault == TorchFault::None))).any(|p| {
        let to = target - p.eye();
        let d = to.length();
        d > 0.02 && d < reach && combat::aim_dir(p.m.yaw, p.m.pitch).dot(to) / d > crate::torch::CONE
    })
}

/// How sure `observer` (at `eye`, looking `yaw`/`pitch`) is that something stands at `target`, 0..1.
/// Distance against the fog: clear to the dark range, farther in a beam and for somebody carrying a light.
pub fn sight(sim: &Sim, eye: Vector, yaw: f32, pitch: f32, target: Vector) -> f32 {
    let to = target - eye;
    let d = to.length();
    if d < 0.02 {
        return 1.0;
    }
    if combat::aim_dir(yaw, pitch).dot(to) / d < VIEW_COS {
        return 0.0;
    }
    let mut range = tune::get(T::SenseDark);
    if in_beam(sim, target) {
        range = range.max(tune::get(T::SenseTorch));
    }
    let near = player_at(sim, target);
    if near.is_some_and(|k| {
        let p = &sim.players[k];
        p.torch.beam > 0.3 || (p.light && p.torch.fault == TorchFault::None)
    }) {
        range = range.max(tune::get(T::SenseLit));
    }
    // Crouching and standing still halve it.
    if let Some(k) = near {
        let p = &sim.players[k];
        if p.m.crouched() {
            range *= 0.5;
        }
        if p.m.vel.x.hypot(p.m.vel.z) < 0.2 {
            range *= 0.5;
        }
    }
    // Lightning lifts all of it for its half second.
    if sim.flash_t > 0.0 {
        range *= 2.0;
    }
    if d > range {
        return 0.0;
    }
    // One ray. A body between blocks the look; the target's own capsule does not.
    let mut f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
    if let Some(k) = near {
        f = f.exclude_collider(sim.players[k].collider);
    }
    let reach = (d - 0.12).max(0.0);
    if reach > 0.01 && sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(eye, to / d), reach, true).is_some() {
        return 0.0;
    }
    (1.0 - 0.6 * (d / range)).clamp(0.0, 1.0)
}

/// What a listener at `at` hears from noises newer than `since`: a kind and a rough place, never an id.
pub fn hear(sim: &Sim, at: Vector, since: u64) -> Vec<Percept> {
    hear_from(sim, at, since, None)
}

fn hear_from(sim: &Sim, at: Vector, since: u64, skip: Option<u32>) -> Vec<Percept> {
    let mut out = Vec::new();
    for n in sim.noise.recent() {
        if n.tick <= since {
            continue;
        }
        if skip.is_some_and(|s| s == n.source) {
            continue;
        }
        let p = Vector::from(n.pos);
        let d = (p - at).length();
        if n.radius <= 0.0 || d > n.radius {
            continue;
        }
        let what = match n.kind {
            NoiseKind::Gunshot => Seems::Shot,
            NoiseKind::Voice if n.radius >= 22.0 => Seems::Scream,
            NoiseKind::Voice => Seems::Voice,
            _ => Seems::Noise,
        };
        // The farther it was, the rougher the place: up to about three metres at the edge of hearing.
        let rough = (d / n.radius).clamp(0.0, 1.0);
        let spread = (0.35 + rough * 2.65) * rough.sqrt();
        let (a, r) = jitter(n.tick, n.pos, at);
        let place = p + Vector::new(a.sin() * r * spread, 0.0, a.cos() * r * spread);
        out.push(Percept { what, at: place, sure: (1.0 - 0.55 * rough).clamp(0.45, 1.0), seen: None });
    }
    out
}

/// A stable angle and radius for a noise and a listener, so the same sound stays in roughly the same place.
fn jitter(tick: u64, pos: [f32; 3], at: Vector) -> (f32, f32) {
    let bits = |v: f32| v.to_bits() as u64;
    let qx = at.x.round() as i32 as u64;
    let qz = at.z.round() as i32 as u64;
    let mut h = tick.wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ bits(pos[0]).rotate_left(13)
        ^ bits(pos[2]).rotate_left(29)
        ^ qx.rotate_left(41)
        ^ qz.rotate_left(7);
    h ^= h >> 33;
    h = h.wrapping_mul(0xff51_afd7_ed55_8ccd);
    h ^= h >> 33;
    let a = (h & 0xffff) as f32 / 65535.0 * std::f32::consts::TAU;
    let r = ((h >> 16) & 0xffff) as f32 / 65535.0;
    (a, r)
}

/// Everything player `i` can make out right now.
pub fn scan(sim: &mut Sim, enemies: &EnemySystem, i: usize) -> Vec<Percept> {
    let now = sim.tick;
    let (pid, pos, eye, yaw, pitch, dead, hidden) = {
        let me = &sim.players[i];
        (me.pid, me.m.pos, me.eye(), me.m.yaw, me.m.pitch, me.dead, me.locker != 0)
    };
    if dead {
        return Vec::new();
    }
    let mut out = Vec::new();
    // Inside a locker the walls take the view; the ears still work.
    if hidden {
        out.extend(hear_from(sim, eye, now.saturating_sub(5), Some(pid)));
        return out;
    }
    let look = combat::aim_dir(yaw, pitch);
    let far = tune::get(T::SenseLit).max(tune::get(T::SenseTorch)).max(tune::get(T::SenseDark)) * 2.1 + 1.0;
    let in_view = |mid: Vector| {
        let to = mid - eye;
        let d = to.length();
        d <= far && (d < 0.02 || look.dot(to) / d >= VIEW_COS)
    };

    enum Pick {
        Mate { pid: u32, mid: Vector, seen: Seen, d2: f32 },
        Masked { worn: u32, feet: Vector, mid: Vector, d2: f32 },
        Thing { mid: Vector, d2: f32 },
    }
    let mut picks: Vec<Pick> = Vec::new();

    for (k, p) in sim.players.iter().enumerate() {
        if k == i || p.dead {
            continue;
        }
        let mid = p.center();
        // Somebody right beside you, or going down at your feet, is noticed whatever way you face.
        if flat(pos, p.m.pos) < NOTICE {
            let sure = if p.downed { 1.0 } else { 0.85 };
            out.push(Percept { what: Seems::Friend(p.pid), at: mid, sure, seen: Some(seen_of(p)) });
            continue;
        }
        if in_view(mid) {
            picks.push(Pick::Mate { pid: p.pid, mid, seen: seen_of(p), d2: (mid - eye).length_squared() });
        }
    }

    // A teammate's face worn by something else, or a Hollow still masked: anybody looking takes it for that teammate.
    let nearest_person = |at: Vector| {
        sim.players.iter().filter(|p| !p.dead).min_by(|a, b| (a.m.pos - at).length_squared().total_cmp(&(b.m.pos - at).length_squared())).map(|p| p.pid)
    };
    for e in enemies.list.iter() {
        if e.state == EnemyState::Dead || e.hp <= 0.0 || e.perched() {
            continue;
        }
        let mid = e.pos + Vector::Y * (e.height() * 0.5);
        if !in_view(mid) {
            continue;
        }
        let masked = if e.disguised {
            Some(e.target)
        } else if e.kind == EnemyKind::Hollow && e.haunt.masked {
            Some(if e.target != 0 && sim.players.iter().any(|p| p.pid == e.target) { e.target } else { nearest_person(e.pos).unwrap_or(0) })
        } else {
            None
        };
        let d2 = (mid - eye).length_squared();
        match masked {
            Some(worn) => picks.push(Pick::Masked { worn, feet: e.pos, mid, d2 }),
            None => picks.push(Pick::Thing { mid, d2 }),
        }
    }

    picks.sort_by(|a, b| {
        let d = |p: &Pick| match p {
            Pick::Mate { d2, .. } | Pick::Masked { d2, .. } | Pick::Thing { d2, .. } => *d2,
        };
        d(a).total_cmp(&d(b))
    });
    // At most six rays.
    for p in picks.into_iter().take(MAX_RAYS) {
        match p {
            Pick::Mate { pid: fpid, mid, seen, .. } => {
                let s = sight(sim, eye, yaw, pitch, mid);
                if s > 0.0 {
                    out.push(Percept { what: Seems::Friend(fpid), at: mid, sure: s, seen: Some(seen) });
                }
            }
            Pick::Masked { worn, feet, mid, .. } => {
                let s = sight(sim, eye, yaw, pitch, mid);
                if s > 0.0 {
                    if worn == pid {
                        // Your own face, walking about without you. Still handed over as a friend: the mind knows better at once.
                        out.push(Percept { what: Seems::Friend(worn), at: mid, sure: s, seen: Some(mask_seen()) });
                    } else if flat(pos, feet) < CLOSE {
                        // Close enough to see the face does not fit.
                        out.push(Percept { what: Seems::Wrong, at: mid, sure: s, seen: None });
                    } else {
                        // What the mask shows, not what the real teammate is doing somewhere else.
                        out.push(Percept { what: Seems::Friend(worn), at: mid, sure: s, seen: Some(mask_seen()) });
                    }
                }
            }
            Pick::Thing { mid, .. } => {
                let s = sight(sim, eye, yaw, pitch, mid);
                if s > 0.0 {
                    out.push(Percept { what: Seems::Wrong, at: mid, sure: s, seen: None });
                }
            }
        }
    }

    out.extend(hear_from(sim, eye, now.saturating_sub(5), Some(pid)));
    out
}


/// Where the tablet says the nearest living member of the squad is: public squad information, the same as the map.
/// Never a monster, never whether somebody is a Mimic, and the blip is off by up to three metres.
pub fn squad_blip(sim: &Sim, at: Vector, except: u32, bucket: u64) -> Option<Vector> {
    let all: Vec<&crate::sim::PlayerState> = sim.players.iter().filter(|p| p.pid != except && p.connected && !p.dead).collect();
    let people: Vec<&crate::sim::PlayerState> = all.iter().copied().filter(|p| p.person()).collect();
    let pool = if people.is_empty() { all } else { people };
    let (pid, pos) = pool.iter().min_by(|a, b| (a.m.pos - at).length_squared().total_cmp(&(b.m.pos - at).length_squared())).map(|p| (p.pid, p.m.pos))?;
    let bits = |v: f32| v.to_bits() as u64;
    let mut h = bucket.wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (pid as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9)
        ^ bits(at.x.round()).rotate_left(19)
        ^ bits(at.z.round()).rotate_left(43);
    h ^= h >> 33;
    h = h.wrapping_mul(0xff51_afd7_ed55_8ccd);
    h ^= h >> 33;
    let a = (h & 0xffff) as f32 / 65535.0 * std::f32::consts::TAU;
    let r = ((h >> 16) & 0xffff) as f32 / 65535.0 * 3.0;
    let (x, z) = (pos.x + a.sin() * r, pos.z + a.cos() * r);
    Some(Vector::new(x, sim.data.height_at(x, z), z))
}

fn flat(a: Vector, b: Vector) -> f32 {
    (a.x - b.x).hypot(a.z - b.z)
}
