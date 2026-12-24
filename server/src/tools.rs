//! CS16: what a squad has in its pockets. Chalk that stays on the wall, cans on a string across a doorway, and one recorder that says
//! again what somebody said. The recording itself never comes here: the server knows how long it is and where it lies.
use rapier3d::prelude::*;

use crate::combat;
use crate::constants::*;
use crate::director::{Loot, leave};
use crate::enemies::{EnemySystem, dist2, huntable};
use crate::noise::NoiseKind;
use crate::protocol::{ChalkGlyph, GameEvent, MarkSnap, TapeSnap, WireSnap};
use crate::sim::{PlayerState, Sim};
use crate::throw;
use crate::tune::{self, T};
use crate::world::{G_PLAYER, G_STATIC, groups};

pub const CHALK: u8 = 12;
pub const WIRES: u8 = 2;
/// More marks than this, and the oldest is rubbed off.
const MOST: usize = 80;
/// How far a wall may be from where the client says it is.
const OFF: f32 = 0.35;
/// A string hangs this high, and whoever comes this near walks into it.
const HANG: f32 = 0.35;
const TOUCH: f32 = 0.12;
/// The other hand writes this long after a match began, and then again.
const WRITES: [f32; 2] = [100.0, 260.0];
const TAPE_SPEED: f32 = 11.0;
/// Something is wrong with a tape thrown before anybody said anything.
const SHORTEST: u16 = 300;

#[derive(Debug, Clone, Copy)]
pub struct Mark {
    id: u32,
    pub by: u32,
    pub glyph: ChalkGlyph,
    pub p: Vector,
    n: Vector,
}
#[derive(Debug, Clone, Copy)]
pub struct Wire {
    pub id: u32,
    a: Vector,
    b: Vector,
    /// Nobody has stood in it since it was strung.
    taut: bool,
}
#[derive(Debug, Clone, Copy)]
pub struct Tape {
    pub id: u32,
    owner: u32,
    pub pos: Vector,
    vel: Vector,
    pub left: f32,
}

#[derive(Debug, Default)]
pub struct Kit {
    next: u32,
    pub marks: Vec<Mark>,
    pub marks_changed: bool,
    pub wires: Vec<Wire>,
    pub wires_changed: bool,
    pub tapes: Vec<Tape>,
    /// How often something else has yet to write, and seconds until it does.
    ghosts: u8,
    ghost_t: f32,
}

impl Mark {
    pub fn snap(&self) -> MarkSnap {
        MarkSnap { id: self.id, by: self.by, glyph: self.glyph, p: self.p.into(), n: self.n.into() }
    }
}
impl Wire {
    pub fn snap(&self) -> WireSnap {
        WireSnap { id: self.id, a: self.a.into(), b: self.b.into() }
    }
}
impl Tape {
    pub fn snap(&self) -> TapeSnap {
        TapeSnap { id: self.id, owner: self.owner, p: self.pos.into(), left: self.left }
    }
}

/// What everybody starts a match with.
pub fn pockets(p: &mut PlayerState) {
    (p.chalk, p.wires, p.tape) = (CHALK, WIRES, 0);
}

/// A match begins: full pockets, and one recorder somewhere.
pub fn start(sim: &mut Sim) {
    sim.players.iter_mut().for_each(pockets);
    (sim.kit.ghosts, sim.kit.ghost_t) = (2 + (sim.rng.f() < 0.5) as u8, sim.rng.range(WRITES[0], WRITES[1]));
    let spots = &sim.data.nooks;
    if !spots.is_empty() {
        let at = spots[(sim.rng.next_u64() % spots.len() as u64) as usize];
        leave(sim, at.into(), Loot::Recorder);
    }
}

fn id(sim: &mut Sim) -> u32 {
    sim.kit.next += 1;
    sim.kit.next
}
fn wall(sim: &Sim, from: Vector, way: Vector, reach: f32) -> Option<(Vector, Vector)> {
    let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
    let (_, h) = sim.phys.query_pipeline_with_filter(f).cast_ray_and_get_normal(&Ray::new(from, way), reach, true)?;
    Some((from + way * h.time_of_impact, h.normal))
}
fn free(p: &PlayerState) -> bool {
    p.connected && p.alive() && !p.held() && p.trip_t <= 0.0 && !p.reviving
}

/// Upright faces only, and only one the hand can reach.
pub fn chalk(sim: &mut Sim, i: usize, at: Vector, glyph: ChalkGlyph) -> bool {
    let p = &sim.players[i];
    let to = at - p.eye();
    let d = to.length();
    if !free(p) || p.chalk == 0 || !matches!(glyph, ChalkGlyph::Arrow | ChalkGlyph::Cross | ChalkGlyph::Safe) || !d.is_finite() || !(0.05..=CHALK_RANGE + 0.4).contains(&d) {
        return false;
    }
    let by = p.pid;
    let Some((hit, n)) = wall(sim, p.eye(), to / d, d + OFF).filter(|(h, n)| (*h - at).length() < OFF && n.y.abs() < 0.5) else { return false };
    sim.players[i].chalk -= 1;
    write(sim, by, glyph, hit, n);
    true
}
fn write(sim: &mut Sim, by: u32, glyph: ChalkGlyph, p: Vector, n: Vector) {
    let id = id(sim);
    if sim.kit.marks.len() >= MOST {
        sim.kit.marks.remove(0);
    }
    sim.kit.marks.push(Mark { id, by, glyph, p, n });
    sim.kit.marks_changed = true;
}

/// Between two things that stand, across something that people walk through.
pub fn string(sim: &mut Sim, i: usize, a: Vector, b: Vector) -> bool {
    let p = &sim.players[i];
    let (span, near) = (b - a, |v: Vector| (v - p.m.pos).length() < CHALK_RANGE + 0.5);
    let len = span.length();
    if !free(p) || p.wires == 0 || !len.is_finite() || !(0.6..=WIRE_SPAN).contains(&len) || !near(a) || !near(b) || span.y.abs() > 0.5 {
        return false;
    }
    let by = p.pid;
    let floor = sim.data.height_at((a.x + b.x) * 0.5, (a.z + b.z) * 0.5).max(p.m.pos.y - 0.4);
    let mid = Vector::new((a.x + b.x) * 0.5, floor + HANG, (a.z + b.z) * 0.5);
    let way = Vector::new(span.x, 0.0, span.z).normalize_or_zero();
    let ends = [-1.0f32, 1.0].map(|s| wall(sim, mid, way * s, len * 0.5 + 0.45));
    let [Some((a, _)), Some((b, _))] = ends else { return false };
    sim.players[i].wires -= 1;
    let id = id(sim);
    sim.kit.wires.push(Wire { id, a, b, taut: false });
    sim.kit.wires_changed = true;
    sim.events.push(GameEvent::Wire { id, what: "set", by, p: mid.into() });
    true
}

pub fn record(sim: &mut Sim, i: usize, on: bool) {
    let p = &mut sim.players[i];
    if p.tape == 0 || !p.alive() || (p.tape == 2) == on {
        return;
    }
    p.tape = 1 + on as u8;
    let (by, at) = (p.pid, p.m.pos);
    if on {
        sim.events.push(GameEvent::Tape { id: 0, what: "record", by, p: at.into() });
    }
}

pub fn toss(sim: &mut Sim, i: usize, ms: u16) -> bool {
    let p = &sim.players[i];
    if p.tape == 0 || !free(p) || ms < SHORTEST {
        return false;
    }
    let (eye, dir, by, run) = (p.eye(), combat::aim_dir(p.m.yaw, p.m.pitch + 0.12), p.pid, p.m.vel);
    let start = wall(sim, eye, dir, 0.45).map_or(eye + dir * 0.45, |h| h.0 - dir * 0.1);
    sim.players[i].tape = 0;
    let id = id(sim);
    sim.kit.tapes.push(Tape { id, owner: by, pos: start, vel: dir * TAPE_SPEED + run * 0.5, left: TAPE_PLAY_SEC });
    sim.events.push(GameEvent::Tape { id, what: "throw", by, p: start.into() });
    true
}

pub fn step(sim: &mut Sim, dt: f32) {
    let mut tapes = std::mem::take(&mut sim.kit.tapes);
    tapes.retain_mut(|t| {
        throw::fly(sim, &mut t.pos, &mut t.vel, dt);
        let was = t.left;
        t.left -= dt;
        if was.floor() != t.left.floor() && t.left > 0.0 {
            // Whoever threw it may be hiding by now: then it is whoever stands nearest.
            let by = sim.players.iter().find(|p| p.pid == t.owner && huntable(p)).map_or(0, |p| p.pid);
            combat::make_noise(sim, NoiseKind::Clatter, by, t.pos, tune::get(T::TapeNoise));
        }
        if t.left <= 0.0 {
            sim.events.push(GameEvent::Tape { id: t.id, what: "done", by: t.owner, p: t.pos.into() });
            leave(sim, t.pos, Loot::Recorder);
        }
        t.left > 0.0
    });
    sim.kit.tapes = tapes;
}

/// Cans, and the hand that also writes. After the monsters have moved.
pub fn watch(sim: &mut Sim, enemies: &EnemySystem, dt: f32) {
    let mut wires = std::mem::take(&mut sim.kit.wires);
    let n = wires.len();
    wires.retain_mut(|w| {
        let touches = |at: Vector, r: f32| {
            let (dx, dz) = (w.b.x - w.a.x, w.b.z - w.a.z);
            let k = (((at.x - w.a.x) * dx + (at.z - w.a.z) * dz) / (dx * dx + dz * dz).max(0.01)).clamp(0.0, 1.0);
            (w.a.x + dx * k - at.x).hypot(w.a.z + dz * k - at.z) < r + TOUCH && (at.y + HANG - w.a.y).abs() < 0.6
        };
        let who = sim.players.iter().find(|p| p.connected && p.alive() && !p.held() && touches(p.m.pos, CAPSULE_RADIUS)).map(|p| p.pid);
        let mob = || enemies.list.iter().any(|e| e.solid_here() && touches(e.pos, e.girth()));
        if who.is_none() && !mob() {
            w.taut = true;
            return true;
        }
        if !w.taut {
            return true;
        }
        let at = (w.a + w.b) * 0.5;
        combat::make_noise(sim, NoiseKind::Clatter, who.unwrap_or(0), at, tune::get(T::CanNoise));
        sim.events.push(GameEvent::Wire { id: w.id, what: "snap", by: who.unwrap_or(0), p: at.into() });
        false
    });
    sim.kit.wires_changed |= wires.len() != n;
    sim.kit.wires = wires;
    if sim.kit.ghosts == 0 {
        return;
    }
    sim.kit.ghost_t -= dt;
    if sim.kit.ghost_t > 0.0 {
        return;
    }
    sim.kit.ghost_t = 4.0;
    let who: Vec<usize> = (0..sim.players.len()).filter(|&i| huntable(&sim.players[i]) && !sim.players[i].held()).collect();
    if who.is_empty() {
        return;
    }
    // On a wall behind somebody, where nobody looks.
    let p = &sim.players[who[(sim.rng.next_u64() % who.len() as u64) as usize]];
    let (eye, yaw) = (p.eye(), p.m.yaw + std::f32::consts::PI);
    let way = combat::aim_dir(yaw + sim.rng.range(-0.8, 0.8), 0.0);
    let Some((at, n)) = wall(sim, eye, way, 7.0).filter(|(h, n)| n.y.abs() < 0.3 && dist2(*h, eye) > 1.2) else { return };
    if enemies.seen(sim, at + n * 0.2) {
        return;
    }
    let glyph = [ChalkGlyph::Behind, ChalkGlyph::Empty, ChalkGlyph::Back, ChalkGlyph::Arrow][(sim.rng.next_u64() % 4) as usize];
    write(sim, 0, glyph, at, n);
    (sim.kit.ghosts, sim.kit.ghost_t) = (sim.kit.ghosts - 1, sim.rng.range(WRITES[0], WRITES[1]));
}
