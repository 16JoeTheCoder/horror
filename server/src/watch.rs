//! CS14, Night Watch and Lockdown Escape: one glass room, four wings, one battery. The room pays for every door it shuts and
//! every light it turns on, and every minute something breaks that only two people out there can mend. Nothing here can end a
//! match on its own: each door has a crank, each gate a second handle, and the dark a generator.
use rapier3d::prelude::Vector;

use crate::tune::{self, T};
use crate::blame::{self, Stamp};
use crate::breakables;
use crate::combat;
use crate::constants::*;
use crate::cue;
use crate::design::DESIGN;
use crate::director::{Loot, leave};
use crate::enemies::{EnemySystem, dist2, huntable};
use crate::maps::st_jude::{CORE, DEEP, DESK, DOORS, GATE, GLASS, HOLES, OUT, PAIRS, SHAFTS, VAULT, WALK};
use crate::noise::NoiseKind;
use crate::protocol::{BreakableKind, EnemyKind, GameEvent, HoldSnap, InteractKind, MatchSnap, TaskKind, TaskSnap, WatchSnap};
use crate::sim::{PlayerState, Sim};

mod shift;
pub use shift::{BEDS, REFUSE, SWAPPED, Shift, VOTE};

pub const SHIFT: f32 = crate::pacing::SHIFT_STANDARD;
/// Nobody sits out a lockdown: its clock is only for how bad it gets.
const LOCKDOWN: f32 = 360.0;
/// Per cent a second, in a shift of twenty minutes. A shorter one takes more.
pub const DRAIN: f32 = 0.08;
pub const DRAIN_CCTV: f32 = 0.05;
pub const DRAIN_DOOR: f32 = 0.65;
pub const DRAIN_LIGHT: f32 = 0.35;
pub const RESTORED: f32 = 65.0;
pub const CRANK_SEC: f32 = 8.0;
const COOL: f32 = 20.0;
pub const PRY_SEC: f32 = 6.0;
const PRIED: f32 = 4.0;
/// The lever has the bulkhead up after this, and the handle inside takes longer.
pub const LEVER_SEC: f32 = 1.0;
const RELEASE_SEC: f32 = 4.0;
const LATCHED: f32 = 25.0;
pub const BOTH: f32 = 3.0;
/// What one alone needs for the work of two, and how far it is heard.
pub const ALONE: f32 = 2.5;
const RACKET: f32 = 45.0;
const TASK_EVERY: [f32; 2] = [110.0, 145.0];
const TASK_ESCAPE: [f32; 2] = [65.0, 85.0];
/// Alone: the lever is up after this, and ticks down for everybody to hear.
const RATCHET: f32 = 1.5;
const TICKING: f32 = 30.0;
/// A job nobody does costs this much power, again and again.
const OVERDUE: f32 = 75.0;
const SURGE: f32 = 10.0;
pub const TELEGRAPH: f32 = 3.5;
const BREACH_EVERY: [f32; 2] = [50.0, 85.0];
pub const DEFIB: f32 = 4.0;
/// A corpse feels you from here, a light for this long, a shot from there.
const NEAR: f32 = 4.5;
const LIT: f32 = 2.0;
const SHOT: f32 = 12.0;
const SCALD: f32 = 10.0;
const RISERS: usize = 2;
const MORNING: f32 = 75.0;
const PRESS: f32 = 9.0;
/// Ticks between two looks at what can wait.
const LOOK: u64 = 6;
/// What is carried in both hands: ids no core of the dam has.
pub const FUSE: u32 = 91;
const SOCKET: f32 = 1.7;
/// First and last camera of each wing, and what it hangs over: middle and half size.
const WINGS: [([u8; 2], [f32; 2], [f32; 2]); 4] = [([1, 4], [0.0, 38.0], [9.0, 21.0]), ([5, 8], [43.0, 0.0], [25.5, 9.5]), ([9, 11], [0.0, -41.0], [15.0, 24.0]), ([12, 14], [-37.0, 0.0], [20.0, 8.5])];
/// The telephone on the desk: how long it rings, how far that carries, and the pause after it.
pub const RING_SEC: f32 = 16.0;
const RING_FAR: f32 = 24.0;
const RING_EVERY: [f32; 2] = [50.0, 75.0];
/// Somebody turns the crank of a shut door, and nobody of yours is out there.
const BORROW_EVERY: [f32; 2] = [70.0, 120.0];
/// Three o'clock: this long nothing moves and nothing sounds, then every hall dies towards the booth.
pub const HUSH: f32 = 9.0;
const HALL: f32 = 4.4;
/// Keys of a pair: whose cameras it brings back.
const PAIR_WING: [usize; PAIRS] = [2, 0, 1];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Turn {
    Won,
}

#[derive(Debug, Clone, Copy, Default)]
struct Shut {
    /// Index in `Sim::breakables`.
    b: usize,
    /// Who shut it, 0 = nobody.
    by: u32,
    pry: f32,
    /// The booth cannot shut it yet.
    held: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Lies {
    Still,
    /// Gets up.
    Riser,
    /// Only pretends to.
    Fake,
    Gone,
}

#[derive(Debug, Clone, Copy)]
struct Body {
    id: u8,
    p: Vector,
    what: Lies,
    lit: f32,
    next: f32,
    /// Somebody saw it move, and when.
    moved: Option<u64>,
    seen: bool,
}

#[derive(Debug, Clone)]
pub struct Task {
    pub kind: TaskKind,
    pub pair: usize,
    age: f32,
    due: f32,
    /// Seconds each of two keys stays turned, and who turned it.
    keys: [f32; 2],
    alone: f32,
    pub code: [u8; 3],
    pub step: usize,
}

#[derive(Debug, Clone, Default)]
pub struct Watch {
    pub escape: bool,
    pub left: f32,
    /// How long this shift is.
    pub length: f32,
    pub power: f32,
    pub out: bool,
    cool: f32,
    crank: f32,
    pub lights: u8,
    glare: [f32; 4],
    doors: [Shut; 6],
    lever: f32,
    release: f32,
    latch: f32,
    /// Tripped cameras, by number less one, and seconds until each comes back by itself.
    pub cams: u16,
    trips: [f32; 16],
    steam: bool,
    valves: u8,
    steam_t: f32,
    /// Seconds each player has stood in it, up on the catwalk.
    scald: std::collections::HashMap<u32, f32>,
    pub task: Option<Task>,
    task_t: f32,
    last: Option<TaskKind>,
    pub done: u32,
    bodies: Vec<Body>,
    risers: Vec<u32>,
    /// Seconds left of the rattling, which hole, and what is in it.
    breach: Option<(f32, usize, EnemyKind)>,
    breach_t: f32,
    slam_t: f32,
    cascade: [f32; 4],
    inside: [Vec<u32>; 4],
    credit: f32,
    press_t: f32,
    ammo_t: f32,
    pub open: bool,
    /// Brought back lately: who, where, when.
    back: Vec<(u32, Vector, u64)>,
    sent: (u8, u8),
    squad: usize,
    /// Tables without a name in the register, bit 0 = table 1. One of them is wrong.
    pub tags: u32,
    /// Seconds the telephone goes on ringing, seconds until it does, and how often somebody picked it up.
    pub ring: f32,
    pub ring_t: f32,
    pub calls: u32,
    /// Which door is being cranked by nobody, and for how long.
    pub borrow: Option<(usize, f32)>,
    pub borrow_t: f32,
    /// Seconds since three o'clock struck, while it matters.
    three: Option<f32>,
    /// Everything the clock brings, see `watch/shift.rs`.
    pub shift: Shift,
}

fn wing(p: Vector) -> Option<usize> {
    if p.y < -1.5 {
        return None;
    }
    WINGS.iter().position(|(_, c, h)| (p.x - c[0]).abs() < h[0] && (p.z - c[1]).abs() < h[1])
}
fn booth(p: &PlayerState) -> bool {
    p.m.pos.x.hypot(p.m.pos.z) < GLASS && p.m.pos.y > CORE - 0.4
}
fn in_vault(p: Vector) -> bool {
    p.x < VAULT[0] - 0.3 && p.x > -56.0 && p.z.abs() < 4.0 && p.y > -0.6
}
fn mark(sim: &Sim, key: &str) -> Vector {
    sim.data.landmarks.iter().find(|l| l.key == key).map_or(Vector::ZERO, |l| l.p.into())
}

/// Whoever holds F at the thing with this key.
fn hand(sim: &Sim, key: &str) -> Option<usize> {
    let t = sim.data.interacts.iter().find(|t| t.key == key)?;
    let free = |p: &PlayerState| p.connected && p.alive() && p.input.revive && !p.reviving && !p.held() && p.core == 0 && p.locker == 0 && p.carrying == 0;
    sim.players.iter().position(|p| free(p) && (Vector::from(t.p) - p.eye()).length() < INTERACT_RANGE + 0.3)
}
fn place(sim: &Sim, key: &str) -> Vector {
    sim.data.interacts.iter().find(|t| t.key == key).map_or(Vector::ZERO, |t| t.p.into())
}

impl Watch {
    pub fn start(&mut self, sim: &mut Sim, escape: bool, quick: bool) {
        let at = |x: f32, z: f32| sim.data.breakables.iter().position(|b| b.kind == BreakableKind::Shutter && (b.p[0] - x).hypot(b.p[2] - z) < 0.5).unwrap_or(0);
        let mut doors = [Shut::default(); 6];
        for (k, d) in DOORS.iter().enumerate() {
            doors[k].b = at(d[0], d[1]);
        }
        (doors[4].b, doors[5].b) = (at(VAULT[0], VAULT[1]), at(GATE[0], GATE[1]));
        let mut bodies: Vec<Body> = (1..=20u8).map(|id| Body { id, p: mark(sim, &format!("body_{id}")), what: Lies::Still, lit: 0.0, next: 4.0, moved: None, seen: false }).collect();
        // Which of them, nobody is told.
        let mut pool: Vec<usize> = (0..bodies.len()).collect();
        let (risers, fakes) = (4 + (sim.rng.f() < 0.5) as usize, 3 + (sim.rng.f() < 0.5) as usize);
        for n in 0..risers + fakes {
            let k = pool.swap_remove((sim.rng.next_u64() % pool.len() as u64) as usize);
            bodies[k].what = if n < risers { Lies::Riser } else { Lies::Fake };
        }
        // The register knows who gets up, but for one line.
        let mut tags = bodies.iter().filter(|b| b.what == Lies::Riser).fold(0u32, |m, b| m | 1 << (b.id - 1));
        let lie = pool[(sim.rng.next_u64() % pool.len() as u64) as usize];
        tags = (tags & (tags - 1)) | 1 << lie;
        let length = if escape { LOCKDOWN } else { tune::get(T::ShiftLength) * if quick { 0.5 } else { 1.0 } };
        *self = Watch {
            tags,
            shift: Shift::new(sim),
            ring_t: sim.rng.range(16.0, 24.0),
            borrow_t: sim.rng.range(BORROW_EVERY[0], BORROW_EVERY[1]),
            escape,
            left: length,
            length,
            power: 100.0,
            doors,
            steam: true,
            steam_t: 60.0,
            task_t: sim.rng.range(35.0, 45.0),
            breach_t: sim.rng.range(BREACH_EVERY[0], BREACH_EVERY[1]),
            slam_t: sim.rng.range(70.0, 240.0),
            press_t: PRESS,
            bodies,
            squad: sim.players.iter().filter(|p| p.connected).count().max(1),
            ..Default::default()
        };
        // The wings stand open. What leads out, and into the vault, does not.
        for (k, d) in self.doors.iter().enumerate() {
            breakables::set(sim, d.b, k < 4);
        }
        sim.raise_dead = true;
        self.supply(sim, 4);
    }

    fn supply(&mut self, sim: &mut Sim, n: usize) {
        for _ in 0..n {
            let k = (sim.rng.next_u64() % sim.data.spots.len().max(1) as u64) as usize;
            if let Some(at) = sim.data.spots.get(k) {
                leave(sim, (*at).into(), Loot::Ammo);
            }
        }
    }

    pub fn shut(&self, sim: &Sim, k: usize) -> bool {
        !sim.breakables[self.doors[k].b].on
    }

    /// `state` as in the cue: 0 open, 1 shut, 2 slammed, 3 cranked. False = somebody stands in it.
    fn door(&mut self, sim: &mut Sim, k: usize, state: u8, by: u32) -> bool {
        let (b, shut) = (self.doors[k].b, state == 1 || k == 4 && state == 2);
        if shut == self.shut(sim, k) {
            return true;
        }
        if shut {
            let d = &sim.data.breakables[b];
            let (s, c) = d.yaw.sin_cos();
            let under = |p: Vector| { let (x, z) = (p.x - d.p[0], p.z - d.p[2]); (x * c - z * s).abs() < d.half[0] + CAPSULE_RADIUS && (x * s + z * c).abs() < d.half[2] + CAPSULE_RADIUS + 0.05 };
            if sim.players.iter().any(|p| p.connected && !p.dead && under(p.m.pos)) {
                return false;
            }
        }
        breakables::set(sim, b, !shut);
        self.doors[k].by = if shut { by } else { 0 };
        let at = Vector::from(sim.data.breakables[b].p);
        combat::make_noise(sim, NoiseKind::Door, by, at, if state == 2 { 26.0 } else { 16.0 });
        cue::send(sim, cue::DOOR_EVENT, &[k as u8, state]);
        true
    }

    fn trip(&mut self, sim: &mut Sim, cam: usize, status: u8, seconds: f32) {
        let bit = 1u16 << cam;
        if status == 1 {
            self.trips[cam] = self.trips[cam].max(seconds);
        }
        if (self.cams & bit != 0) != (status == 1) || status == 2 {
            if status < 2 {
                self.cams ^= bit;
            }
            cue::send(sim, cue::CAM_TRIP, &[cam as u8 + 1, status]);
        }
    }

    /// Somebody is missing who should have been the other half.
    pub fn alone(&self, sim: &Sim) -> bool {
        let here = || sim.players.iter().filter(|p| p.connected);
        here().filter(|p| p.alive()).count() < 2 || here().any(|p| !p.alive()) || here().count() < self.squad
    }

    pub fn tick(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) -> Option<Turn> {
        self.squad = self.squad.max(sim.players.iter().filter(|p| p.connected).count());
        self.pressed(sim, enemies);
        self.current(sim, dt);
        self.cranks(sim, dt);
        self.bulkhead(sim, dt);
        if !self.open {
            self.work(sim, dt);
            self.breaches(sim, enemies, dt);
            self.telephone(sim, dt);
            self.borrowed(sim, dt);
            self.oclock(sim, dt);
        }
        self.dead(sim, enemies, dt);
        self.watching(sim, enemies, dt);
        self.scald(sim, dt);
        if !self.open {
            self.night(sim, enemies, dt);
        }
        self.causes(sim, enemies);
        self.wave(sim, enemies, dt);
        self.power_cue(sim);
        self.ending(sim, enemies, dt)
    }

    // ---------- the desk ----------

    fn pressed(&mut self, sim: &mut Sim, enemies: &mut EnemySystem) {
        let list: Vec<(u32, String)> = sim.events.iter().filter_map(|e| match e {
            GameEvent::Interact { by, what: InteractKind::Switch, key, .. } => Some((*by, key.clone())),
            _ => None,
        }).collect();
        for (by, key) in list {
            let (what, n) = key.rsplit_once('_').map_or((key.as_str(), 0), |(a, b)| (a, b.parse::<usize>().unwrap_or(0)));
            match what {
                "door" if n < 4 && !self.out && !self.shift.dark() && self.shift.drill_open <= 0.0 && self.doors[n].held <= 0.0 && !self.open => {
                    let state = !self.shut(sim, n) as u8;
                    self.door(sim, n, state, by);
                }
                "light" if n < 4 && !self.out && !self.shift.dark() => {
                    // Its breaker is one of the things that break.
                    if self.task.as_ref().is_some_and(|t| t.kind == TaskKind::Fuse) {
                        continue;
                    }
                    self.lights ^= 1 << n;
                    if self.lights & (1 << n) != 0 && self.glare[n] <= 0.0 {
                        self.glare[n] = 8.0;
                        let (_, c, h) = WINGS[n];
                        enemies.dazzle(c, h, 1.6);
                    }
                }
                "valve" => {
                    self.valves |= 1 << n;
                    if self.valves & 3 == 3 && self.steam {
                        self.haze(sim, false);
                    }
                }
                "code" => self.dial(sim, by, n as u8),
                "phone" if self.ring > 0.0 => self.answer(sim),
                _ => {}
            }
        }
    }

    fn haze(&mut self, sim: &mut Sim, on: bool) {
        (self.steam, self.valves, self.steam_t) = (on, 0, sim.rng.range(70.0, 110.0));
        let mask = if on { 0.8 } else { 0.15 };
        sim.noise.zones.iter_mut().filter(|z| z.key == "boilers").for_each(|z| z.mask = mask);
    }

    /// It gathers under the roof. Nobody sits out the night up there.
    fn scald(&mut self, sim: &mut Sim, dt: f32) {
        for i in 0..sim.players.len() {
            let p = &sim.players[i];
            let up = self.steam && p.connected && p.alive() && p.m.pos.y > WALK - 0.6 && wing(p.m.pos) == Some(3);
            let (pid, at) = (p.pid, p.m.pos);
            let t = self.scald.entry(pid).or_default();
            let was = *t;
            *t = if up { *t + dt } else { (*t - dt).max(0.0) };
            if up && *t > SCALD && was.floor() != t.floor() {
                combat::damage(sim, i, 0, 0, 5.0, at, Vector::ZERO, 0.0, 0.0);
            }
        }
    }

    // ---------- power ----------

    pub fn drain(&self, sim: &Sim) -> f32 {
        let desk = Vector::from(DESK);
        let console = sim.players.iter().any(|p| p.connected && p.alive() && booth(p) && dist2(p.m.pos, desk) < 2.2);
        let shut = (0..4).filter(|&k| self.shut(sim, k)).count() as f32;
        (DRAIN * (SHIFT / self.length).clamp(0.5, 2.0) + if console { DRAIN_CCTV } else { 0.0 } + DRAIN_DOOR * shut + DRAIN_LIGHT * self.lights.count_ones() as f32) * tune::get(T::PowerDrain) * sim.scaling.power_drain_mult
    }

    fn current(&mut self, sim: &mut Sim, dt: f32) {
        self.glare.iter_mut().for_each(|t| *t = (*t - dt).max(0.0));
        self.cool = (self.cool - dt).max(0.0);
        self.steam_t -= dt;
        if !self.steam && self.steam_t <= 0.0 {
            self.haze(sim, true);
        }
        if !self.out {
            self.power = (self.power - self.drain(sim) * dt).max(0.0);
            if self.power <= 0.0 {
                self.blackout(sim);
            }
            return;
        }
        let at = place(sim, "generator");
        match hand(sim, "generator").filter(|_| self.cool <= 0.0) {
            Some(i) => {
                let (was, by) = (self.crank, sim.players[i].pid);
                self.crank += dt;
                if was == 0.0 || was.floor() != self.crank.floor() {
                    combat::make_noise(sim, NoiseKind::Engine, by, at, 40.0);
                }
                if self.crank >= CRANK_SEC * sim.scaling.crank_time / PRY_SEC {
                    (self.out, self.power, self.crank, self.cool) = (false, RESTORED, 0.0, COOL);
                    sim.events.push(GameEvent::Blackout { on: false });
                }
            }
            None => self.crank = (self.crank - dt * 0.5).max(0.0),
        }
    }

    pub fn blackout(&mut self, sim: &mut Sim) {
        (self.out, self.power, self.lights, self.crank) = (true, 0.0, 0, 0.0);
        for k in 0..4 {
            self.door(sim, k, 2, 0);
        }
        sim.events.push(GameEvent::Blackout { on: true });
    }

    fn flags(&self, sim: &Sim) -> u8 {
        self.out as u8 | (self.steam as u8) << 1 | (self.open as u8) << 2 | (self.alone(sim) as u8) << 3 | (self.escape as u8) << 4
    }
    fn power_cue(&mut self, sim: &mut Sim) {
        let now = (self.power.ceil() as u8, self.flags(sim) & 1);
        if now != self.sent {
            self.sent = now;
            cue::send(sim, cue::POWER_STATE, &[now.0, now.1 * 3]);
        }
    }

    // ---------- doors ----------

    fn cranks(&mut self, sim: &mut Sim, dt: f32) {
        for k in 0..4 {
            self.doors[k].held = (self.doors[k].held - dt).max(0.0);
            let key = format!("crank_{k}");
            let Some(i) = hand(sim, &key).filter(|_| self.shut(sim, k)) else {
                self.doors[k].pry = (self.doors[k].pry - dt * 0.5).max(0.0);
                continue;
            };
            let (was, by, at) = (self.doors[k].pry, sim.players[i].pid, place(sim, &key));
            self.doors[k].pry += dt;
            if was == 0.0 || was.floor() != self.doors[k].pry.floor() {
                combat::make_noise(sim, NoiseKind::Door, by, at, 24.0);
                cue::send(sim, cue::DOOR_EVENT, &[k as u8, 3]);
            }
            if self.doors[k].pry >= sim.scaling.crank_time {
                (self.doors[k].pry, self.doors[k].held) = (0.0, PRIED);
                self.door(sim, k, 0, by);
            }
        }
    }

    fn bulkhead(&mut self, sim: &mut Sim, dt: f32) {
        self.latch = (self.latch - dt).max(0.0);
        let out = hand(sim, "lever");
        let inner = hand(sim, "release");
        let solo = self.alone(sim);
        let need = self.lever_sec(sim);
        let ratchet = sim.scaling.bulkhead_latch;
        if ratchet > 0.0 && self.latch > 0.0 && self.latch.floor() != (self.latch + dt).floor() {
            // It counts down, tooth by tooth.
            combat::make_noise(sim, NoiseKind::Engine, 0, place(sim, "lever"), TICKING);
            cue::send(sim, cue::DOOR_EVENT, &[4, 3]);
        }
        for (who, key) in [(out, "lever"), (inner, "release")] {
            let t = if key == "lever" { &mut self.lever } else { &mut self.release };
            let was = *t;
            *t = if who.is_some() { *t + dt } else { 0.0 };
            if let Some(i) = who
                && (was == 0.0 || was.floor() != (was + dt).floor())
            {
                let (by, at) = (sim.players[i].pid, place(sim, key));
                combat::make_noise(sim, NoiseKind::Engine, by, at, if solo { RACKET } else { 28.0 });
                cue::send(sim, cue::DOOR_EVENT, &[4, 3]);
            }
        }
        if self.release >= RELEASE_SEC || solo && self.lever >= need {
            self.latch = if ratchet > 0.0 { ratchet } else { LATCHED };
        }
        let up = self.lever >= need || self.latch > 0.0;
        if up {
            let by = out.map_or(0, |i| sim.players[i].pid);
            self.door(sim, 4, 0, by);
            if by != 0 {
                self.doors[4].by = by;
            }
        } else if !self.shut(sim, 4) {
            // It comes down on whoever let go of it.
            let by = self.doors[4].by;
            self.door(sim, 4, 2, by);
        }
    }

    fn lever_sec(&self, sim: &Sim) -> f32 {
        if sim.scaling.bulkhead_latch > 0.0 { RATCHET } else if self.alone(sim) { LEVER_SEC * ALONE } else { LEVER_SEC }
    }

    // ---------- the work ----------

    fn work(&mut self, sim: &mut Sim, dt: f32) {
        self.task_t -= dt;
        let solo = self.alone(sim);
        let Some(mut t) = self.task.take() else {
            if self.task_t <= 0.0 {
                let kinds = [TaskKind::Keys, TaskKind::Fuse, TaskKind::Drum, TaskKind::Code];
                let kinds: Vec<TaskKind> = kinds.into_iter().filter(|k| Some(*k) != self.last).collect();
                let kind = kinds[(sim.rng.next_u64() % 3) as usize];
                self.sabotage(sim, kind);
            }
            return;
        };
        t.age += dt;
        t.due -= dt;
        if t.due <= 0.0 && !self.out {
            t.due = OVERDUE;
            self.power = (self.power - SURGE).max(1.0);
        }
        let done = match t.kind {
            TaskKind::Keys => self.keys(sim, &mut t, solo, dt),
            TaskKind::Code => t.step >= 3,
            TaskKind::Fuse | TaskKind::Drum => {
                let (id, to) = if t.kind == TaskKind::Fuse { (FUSE, "fuse_socket") } else { (DRUM_ID, "drum_socket") };
                let to = mark(sim, to);
                let i = sim.players.iter().position(|p| p.core == id && dist2(p.m.pos, to) < SOCKET);
                if let Some(i) = i {
                    let by = std::mem::take(&mut sim.players[i].core);
                    debug_assert_eq!(by, id);
                    let by = sim.players[i].pid;
                    sim.core_homes.retain(|h| h.0 != id);
                    sim.events.push(GameEvent::Core { id, what: "seat", by, p: to.into() });
                }
                i.is_some()
            }
        };
        if done { self.mended(sim, &t) } else { self.task = Some(t) }
    }

    pub fn sabotage(&mut self, sim: &mut Sim, kind: TaskKind) {
        let pair = (sim.rng.next_u64() % PAIRS as u64) as usize;
        let mut code = [0u8, 1, 2];
        for k in (1..3).rev() {
            code.swap(k, (sim.rng.next_u64() % (k as u64 + 1)) as usize);
        }
        self.clean(sim);
        self.task = Some(Task { kind, pair, age: 0.0, due: OVERDUE, keys: [0.0; 2], alone: 0.0, code, step: 0 });
        match kind {
            TaskKind::Keys => self.wing_cams(sim, PAIR_WING[pair], true),
            TaskKind::Code => self.wing_cams(sim, 1, true),
            TaskKind::Fuse => self.lights = 0,
            TaskKind::Drum => {
                if !self.steam {
                    self.haze(sim, true);
                }
            }
        }
        let load = match kind { TaskKind::Fuse => Some((FUSE, "fuse")), TaskKind::Drum => Some((DRUM_ID, "drum")), _ => None };
        if let Some((id, key)) = load {
            let at = mark(sim, key);
            sim.core_homes.push((id, [at.x, at.z]));
            sim.lay_core(id, [at.x, at.z]);
        }
        sim.events.push(GameEvent::Stage { what: "task" });
    }

    fn wing_cams(&mut self, sim: &mut Sim, w: usize, off: bool) {
        for cam in WINGS[w].0[0]..=WINGS[w].0[1] {
            self.trip(sim, cam as usize - 1, off as u8, 0.0);
            // Until somebody mends it.
            self.trips[cam as usize - 1] = if off { f32::INFINITY } else { 0.0 };
        }
    }

    /// Nothing of the last job stays in anybody's hands.
    fn clean(&mut self, sim: &mut Sim) {
        for id in [FUSE, DRUM_ID] {
            sim.core_homes.retain(|h| h.0 != id);
            sim.players.iter_mut().filter(|p| p.core == id).for_each(|p| p.core = 0);
            let n = sim.drops.len();
            sim.drops.retain(|d| d.what != Loot::Core || d.id != id);
            sim.drops_changed |= n != sim.drops.len();
        }
    }

    fn mended(&mut self, sim: &mut Sim, t: &Task) {
        self.clean(sim);
        self.done += 1;
        self.last = Some(t.kind);
        let every = if self.escape { TASK_ESCAPE } else { TASK_EVERY.map(|t| t * (self.length / SHIFT).clamp(0.5, 1.0)) };
        self.task_t = (sim.rng.range(every[0], every[1]) * tune::get(T::TaskGap) - t.age).max(if self.escape { 8.0 } else { 20.0 });
        // Every one of them hangs on the same wires.
        (0..4).for_each(|w| self.wing_cams(sim, w, false));
        self.power = if self.out { 0.0 } else { (self.power + 8.0).min(100.0) };
        self.supply(sim, 1);
        sim.events.push(GameEvent::Stage { what: "mended" });
    }

    fn keys(&mut self, sim: &mut Sim, t: &mut Task, solo: bool, dt: f32) -> bool {
        let mut held = false;
        for n in 0..2 {
            t.keys[n] = (t.keys[n] - dt).max(0.0);
            let key = format!("key_{}_{n}", t.pair);
            let turned = sim.events.iter().any(|e| matches!(e, GameEvent::Interact { what: InteractKind::Switch, key: k, .. } if *k == key));
            if turned {
                t.keys[n] = sim.scaling.dual_key_window;
                combat::make_noise(sim, NoiseKind::Door, 0, place(sim, &key), 12.0);
            }
            if let Some(i) = hand(sim, &key).filter(|_| solo) {
                held = true;
                let was = t.alone;
                t.alone += dt;
                if was == 0.0 || was.floor() != t.alone.floor() {
                    let (by, at) = (sim.players[i].pid, place(sim, &key));
                    combat::make_noise(sim, NoiseKind::Torch, by, at, RACKET);
                }
            }
        }
        if !held {
            t.alone = 0.0;
        }
        t.keys.iter().all(|k| *k > 0.0) || t.alone >= BOTH * ALONE
    }

    fn dial(&mut self, sim: &mut Sim, by: u32, n: u8) {
        let Some(t) = self.task.as_mut().filter(|t| t.kind == TaskKind::Code && t.step < 3) else { return };
        if t.code[t.step] == n {
            t.step += 1;
        } else if t.step == 0 || t.code[t.step - 1] != n {
            t.step = 0;
            let at = place(sim, "code_1");
            combat::make_noise(sim, NoiseKind::Door, by, at, 30.0);
            cue::send(sim, cue::HALL_CASCADE, &[1, 9, 255]);
        }
    }

    // ---------- the dead ----------

    fn dead(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        enemies.linger(sim, dt);
        let died: Vec<u32> = sim.events.iter().filter_map(|e| if let GameEvent::PlayerDied { target } = e { Some(*target) } else { None }).collect();
        for pid in died {
            if let Some(at) = sim.players.iter().find(|p| p.pid == pid).map(|p| p.m.pos) {
                enemies.guard(sim, pid, at);
            }
        }
        if !sim.tick.is_multiple_of(LOOK) {
            return;
        }
        let dt = LOOK as f32 * dt;
        self.risers.retain(|id| enemies.get(*id).is_some_and(|e| e.hp > 0.0));
        let shots: Vec<Vector> = sim.noise.recent().filter(|n| n.kind == NoiseKind::Gunshot && n.tick + LOOK >= sim.tick).map(|n| n.pos.into()).collect();
        for k in 0..self.bodies.len() {
            let b = self.bodies[k];
            if matches!(b.what, Lies::Still | Lies::Gone) {
                continue;
            }
            let top = b.p + Vector::Y * 0.35;
            let near = sim.players.iter().filter(|p| huntable(p) && (p.m.pos.y - b.p.y).abs() < 3.0).map(|p| (dist2(p.m.pos, b.p), p));
            let Some((d, p)) = near.min_by(|a, b| a.0.total_cmp(&b.0)) else { continue };
            let faced = |p: &PlayerState, cos: f32| { let to = top - p.eye(); combat::aim_dir(p.m.yaw, p.m.pitch).dot(to) / to.length().max(0.1) > cos };
            let (pid, sight) = (p.pid, d < 22.0 && enemies.sight(p.eye(), top, sim));
            let (looks, lit) = (sight && faced(p, 0.6), sight && d < 14.0 && p.torch.beam > 0.0 && faced(p, 0.965));
            let from = p.m.pos;
            let shot = shots.iter().any(|s| dist2(*s, b.p) < SHOT);
            let b = &mut self.bodies[k];
            b.lit = if lit { b.lit + dt } else { 0.0 };
            b.next -= dt;
            b.seen |= looks;
            if b.what == Lies::Riser && (sight && d < NEAR || b.lit > LIT || shot) {
                if self.risers.len() < RISERS {
                    self.burst(sim, enemies, k, pid, from);
                }
                continue;
            }
            if b.next > 0.0 || !sight || d > 12.0 {
                // Between two visits it is simply not there any more.
                let cams = b.id <= 20 && !self.cams & 0b111 != 0 && self.eyes(sim, 0);
                let b = &mut self.bodies[k];
                if b.what == Lies::Fake && b.seen && !sight && !cams && d > 9.0 && b.next <= 0.0 {
                    b.next = 10.0;
                    if sim.rng.f() < 0.35 {
                        b.what = Lies::Gone;
                        cue::send(sim, cue::BODY_TWITCH, &[b.id, 2]);
                    }
                }
                continue;
            }
            b.next = sim.rng.range(6.0, 14.0);
            let id = b.id;
            if looks {
                b.moved = Some(sim.tick);
                cue::send(sim, cue::BODY_TWITCH, &[id, 0]);
            } else if d < 7.0 {
                // A zip, slowly, behind you.
                cue::send(sim, cue::BODY_TWITCH, &[id, 1]);
            }
        }
    }

    fn burst(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, k: usize, pid: u32, from: Vector) {
        let b = self.bodies[k];
        let away = Vector::new(b.p.x - from.x, 0.0, b.p.z - from.z).normalize_or(Vector::Z);
        let turn = |a: f32| Vector::new(away.x * a.cos() + away.z * a.sin(), 0.0, away.z * a.cos() - away.x * a.sin());
        let spot = [0.0f32, 0.8, -0.8, 1.6, -1.6].into_iter().filter_map(|a| enemies.floor(sim, { let p = b.p + turn(a) * 1.2; [p.x, p.z] })).find(|p| sim.players.iter().all(|q| !q.connected || dist2(q.m.pos, *p) >= 2.0));
        let Some(at) = spot else { return };
        let kind = if b.id.is_multiple_of(8) { EnemyKind::Crawler } else { EnemyKind::Lurker };
        let Some(id) = enemies.rise(sim, kind, at, pid, 1.3) else { return };
        self.risers.push(id);
        self.bodies[k].what = Lies::Gone;
        if b.moved.is_some_and(|t| t + 90 * TICK_HZ as u64 > sim.tick) {
            blame::note(sim, Stamp::IgnoredBag, pid, pid, at, 0.0);
        }
        combat::make_noise(sim, NoiseKind::Fall, pid, b.p, 10.0);
        cue::send(sim, cue::RISER_BURST, &[b.id, kind as u8]);
    }

    // ---------- the booth ----------

    /// Is one of these on a screen that somebody stands at?
    fn eyes(&self, sim: &Sim, w: usize) -> bool {
        let r = WINGS[w].0;
        !self.shift.dark() && sim.players.iter().any(|p| p.connected && p.alive() && booth(p) && p.cctv.iter().any(|c| (r[0]..=r[1]).contains(c)))
    }
    fn screen(&self, sim: &Sim, cam: u8) -> bool {
        !self.out && !self.shift.dark() && sim.players.iter().any(|p| p.connected && p.alive() && booth(p) && p.cctv.contains(&cam))
    }

    fn breaches(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        if let Some((t, hole, kind)) = self.breach {
            if t > dt {
                self.breach = Some((t - dt, hole, kind));
                return;
            }
            let [x, z] = SHAFTS[hole][0];
            // It waits for room rather than climbing out of somebody.
            let Some(at) = enemies.floor(sim, [x, z]).filter(|p| sim.players.iter().all(|q| !q.connected || (q.m.pos - *p).length() > 1.3)) else { return };
            self.breach = None;
            let prey = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| dist2(a.m.pos, at).total_cmp(&dist2(b.m.pos, at))).map(|p| p.pid);
            if let Some(pid) = prey {
                enemies.rise(sim, kind, at, pid, 1.0);
            }
            return;
        }
        if !sim.players.iter().any(|p| huntable(p) && booth(p)) {
            return;
        }
        self.slam_t -= dt;
        if self.slam_t <= 0.0 {
            // Once a shift.
            self.slam_t = f32::INFINITY;
            // Never one of the two sides without glass.
            let pane = [0u8, 2, 3, 4, 6, 7][(sim.rng.next_u64() % 6) as usize];
            cue::send(sim, cue::BOOTH_GLASS_SLAM, &[pane]);
        }
        self.breach_t -= dt;
        if self.breach_t > 0.0 {
            return;
        }
        // Whatever is being watched stays where it is.
        let holes: Vec<usize> = [(0usize, 16u8), (1, 14)].into_iter().filter(|(_, cam)| !self.screen(sim, *cam)).map(|h| h.0).collect();
        if holes.is_empty() {
            self.breach_t = 6.0;
            return;
        }
        let hole = holes[(sim.rng.next_u64() % holes.len() as u64) as usize];
        self.break_in(sim, enemies, hole);
    }

    pub fn break_in(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, hole: usize) {
        self.breach_t = sim.rng.range(BREACH_EVERY[0], BREACH_EVERY[1]);
        let [x, z] = SHAFTS[hole][1];
        let from = Vector::new(x, sim.data.height_at(x, z), z);
        let kind = enemies.slip(sim, from, 30.0).unwrap_or(EnemyKind::Lurker);
        self.breach = Some((TELEGRAPH, hole, kind));
        cue::send(sim, cue::BOOTH_BREACH_TELEGRAPH, &[hole as u8]);
    }

    // ---------- who else is on this shift ----------

    /// It needs no power. It is heard outside until somebody picks it up.
    fn telephone(&mut self, sim: &mut Sim, dt: f32) {
        if self.ring <= 0.0 {
            self.ring_t -= dt;
            if self.ring_t <= 0.0 && self.three.is_none() {
                (self.ring, self.ring_t) = (RING_SEC, sim.rng.range(RING_EVERY[0], RING_EVERY[1]));
                combat::make_noise(sim, NoiseKind::Horn, 0, place(sim, "phone"), RING_FAR);
            }
            return;
        }
        let was = self.ring;
        self.ring = (self.ring - dt).max(0.0);
        if (was * 0.25).floor() != (self.ring * 0.25).floor() && self.ring > 0.0 {
            combat::make_noise(sim, NoiseKind::Horn, 0, place(sim, "phone"), RING_FAR);
        }
    }

    /// The day shift tells the truth. Whoever says they are the night shift does not: that is you.
    fn answer(&mut self, sim: &mut Sim) {
        self.ring = 0.0;
        let n = self.calls;
        self.calls += 1;
        let of = |what: Lies, pick: u64| {
            let l: Vec<u8> = self.bodies.iter().filter(|b| b.what == what).map(|b| b.id).collect();
            (!l.is_empty()).then(|| l[(pick % l.len() as u64) as usize])
        };
        let (riser, still) = (of(Lies::Riser, sim.rng.next_u64()), of(Lies::Still, sim.rng.next_u64()));
        let day = "Day shift".to_string();
        let night = "Night shift".to_string();
        let (speaker, text) = match (n, riser, still) {
            (0, ..) => (day, "You're the new ones? Twenty came in today. The register by the tables has a name for each of them that is really dead. One line in it is wrong. I never found out which.".into()),
            (n, Some(up), _) if n % 3 == 1 => (day, format!("Number {up} was warm when I zipped it. Keep your light off it.")),
            (n, up, Some(dead)) if n % 3 == 0 => (night, up.map_or_else(|| format!("Number {dead} is moving. Somebody has to go and look."), |up| format!("Number {dead} is the one that gets up. You'll be safe next to number {up}."))),
            _ => {
                // Somebody of the squad who is not in the booth, on a line that only goes to the booth.
                let far: Vec<(&str, Option<usize>)> = sim.players.iter().filter(|p| p.connected && !booth(p)).map(|p| (p.name.as_str(), wing(p.m.pos))).collect();
                let k = (sim.rng.next_u64() % 4) as usize;
                if far.is_empty() {
                    if !self.out {
                        self.lights |= 1 << k;
                    }
                    (night, format!("You're all in there? Then who just switched on the light in wing {}?", ["A", "B", "C", "D"][k]))
                } else {
                    let (name, at) = far[(sim.rng.next_u64() % far.len() as u64) as usize];
                    // Never the wing they are really in.
                    let k = if at == Some(k) { (k + 1) % 4 } else { k };
                    (name.to_string(), format!("It's me. I'm at the door of wing {}. Let me in.", ["A", "B", "C", "D"][k]))
                }
            }
        };
        sim.events.push(GameEvent::Radio { speaker, text });
    }

    /// The sound of a friend at the crank. A look at that wing's cameras, or a word on the radio, tells whether it is one.
    fn borrowed(&mut self, sim: &mut Sim, dt: f32) {
        let empty = |k: usize| sim.players.iter().all(|p| !p.connected || p.dead || wing(p.m.pos) != Some(k) && dist2(p.m.pos, Vector::new(DOORS[k][0], 0.0, DOORS[k][1])) > 9.0);
        if let Some((k, t)) = self.borrow {
            if !self.shut(sim, k) || self.eyes(sim, k) && !self.out || !empty(k) {
                self.borrow = None;
                return;
            }
            let now = t + dt;
            if t == 0.0 || t.floor() != now.floor() {
                cue::send(sim, cue::DOOR_EVENT, &[k as u8, 3]);
            }
            self.borrow = Some((k, now));
            if now >= PRY_SEC {
                (self.borrow, self.doors[k].held) = (None, PRIED);
                self.door(sim, k, 0, 0);
            }
            return;
        }
        self.borrow_t -= dt;
        if self.borrow_t > 0.0 || self.three.is_some() {
            return;
        }
        // It waits until there is a door to turn.
        let k = (sim.rng.next_u64() % 4) as usize;
        if self.shut(sim, k) && empty(k) && !self.eyes(sim, k) {
            (self.borrow, self.borrow_t) = (Some((k, 0.0)), sim.rng.range(BORROW_EVERY[0], BORROW_EVERY[1]));
        }
    }

    /// Half the shift is over.
    fn oclock(&mut self, sim: &mut Sim, dt: f32) {
        let all = |sim: &mut Sim, seconds: f32| {
            let who: Vec<u32> = sim.players.iter().filter(|p| p.connected && p.alive()).map(|p| p.pid).collect();
            who.into_iter().for_each(|target| sim.events.push(GameEvent::Silence { target, seconds }));
        };
        let Some(t) = self.three else {
            if !self.escape && self.left > self.length * 0.5 && self.left - dt <= self.length * 0.5 {
                (self.three, self.ring, self.borrow) = (Some(0.0), 0.0, None);
                all(sim, HUSH);
            }
            return;
        };
        let now = t + dt;
        self.three = Some(now);
        if t < HUSH && now >= HUSH {
            all(sim, 0.0);
            for w in 0..4u8 {
                self.cascade[w as usize] = 14.0;
                cue::send(sim, cue::HALL_CASCADE, &[w, 9, 255]);
            }
        }
        if now >= HUSH + HALL {
            // The one blow of this shift, if it has not fallen yet, and only where somebody hears it.
            if self.slam_t.is_finite() && sim.players.iter().any(|p| huntable(p) && booth(p)) {
                self.slam_t = f32::INFINITY;
                let pane = [0u8, 2, 4, 6][(sim.rng.next_u64() % 4) as usize];
                cue::send(sim, cue::BOOTH_GLASS_SLAM, &[pane]);
            }
            // And then somebody calls.
            (self.three, self.ring_t) = (None, 7.0);
        }
    }

    /// Lights go out over whatever walks in, and cameras die beside it.
    fn watching(&mut self, sim: &mut Sim, enemies: &EnemySystem, dt: f32) {
        self.cascade.iter_mut().for_each(|t| *t = (*t - dt).max(0.0));
        for cam in 0..16 {
            if self.trips[cam].is_finite() && self.trips[cam] > 0.0 {
                self.trips[cam] = (self.trips[cam] - dt).max(0.0);
                if self.trips[cam] == 0.0 {
                    self.trip(sim, cam, 0, 0.0);
                }
            }
        }
        if !sim.tick.is_multiple_of(LOOK) {
            return;
        }
        let there: Vec<(u32, Vector)> = enemies.list.iter().filter(|e| e.hp > 0.0 && !e.disguised).map(|e| (e.id, e.pos)).collect();
        for w in 0..4 {
            let now: Vec<(u32, Vector)> = there.iter().copied().filter(|e| wing(e.1) == Some(w)).collect();
            let new = now.iter().find(|e| !self.inside[w].contains(&e.0)).copied();
            self.inside[w] = now.iter().map(|e| e.0).collect();
            if let Some((_, p)) = new
                && self.cascade[w] <= 0.0
            {
                self.cascade[w] = 14.0;
                // Ten tubes, counted from the hub outward.
                let far = p.x.abs().max(p.z.abs()) - 17.0;
                let idx = (far / 4.5).clamp(0.0, 9.0) as u8;
                cue::send(sim, cue::HALL_CASCADE, &[w as u8, idx, if idx > 4 { 255 } else { 1 }]);
            }
        }
        for n in 0..16u8 {
            let at = mark(sim, &format!("cam_{:02}", n + 1));
            let near = there.iter().any(|e| dist2(e.1, at) < if n >= 14 { 7.0 } else { 2.2 } && (e.1.y - at.y).abs() < 4.5);
            if !near {
                continue;
            }
            if n >= 14 {
                // Static, except for the half second in which something crosses it.
                if sim.rng.f() < 0.06 {
                    self.trip(sim, n as usize, 2, 0.0);
                }
            } else if self.cams & (1 << n) == 0 && sim.rng.f() < 0.12 {
                self.trip(sim, n as usize, 1, 20.0);
            }
        }
    }

    // ---------- whose fault ----------

    fn causes(&mut self, sim: &mut Sim, enemies: &EnemySystem) {
        let now = sim.tick;
        self.back.retain(|b| b.2 + 20 * TICK_HZ as u64 > now);
        let mut fell = vec![];
        for e in &sim.events {
            match e {
                GameEvent::PlayerRevived { target, .. } => {
                    if let Some(p) = sim.players.iter().find(|p| p.pid == *target) {
                        self.back.push((*target, p.m.pos, now));
                    }
                }
                GameEvent::PlayerDied { target } => fell.push(*target),
                _ => {}
            }
        }
        if now.is_multiple_of(15) {
            for i in 0..sim.players.len() {
                let p = &sim.players[i];
                if !p.connected || !p.alive() {
                    continue;
                }
                let (pid, at) = (p.pid, p.m.pos);
                for k in 0..4 {
                    let d = DOORS[k];
                    let (s, c) = d[2].sin_cos();
                    let (dx, dz) = (at.x - d[0], at.z - d[1]);
                    let (over, out) = (dx * c - dz * s, dx * s + dz * c);
                    let by = self.doors[k].by;
                    if by != 0 && by != pid && self.shut(sim, k) && over.abs() < 5.0 && (0.0..9.0).contains(&out) {
                        blame::note(sim, Stamp::LockedOut, by, pid, at, 0.0);
                    }
                }
                let by = self.doors[4].by;
                if by != 0 && by != pid && self.shut(sim, 4) && in_vault(at) {
                    blame::note(sim, Stamp::DroppedBulkhead, by, pid, at, 0.0);
                }
                if at.y < DEEP * 0.5 && enemies.list.iter().any(|e| e.hp > 0.0 && dist2(e.pos, at) < 9.0 && e.pos.y < DEEP * 0.5) {
                    blame::note(sim, Stamp::SecretBasement, 0, pid, at, 0.0);
                }
                if self.back.iter().any(|b| b.0 == pid && dist2(b.1, at) < 14.0) && enemies.list.iter().any(|e| e.hp > 0.0 && dist2(e.pos, at) < 6.0) {
                    blame::note(sim, Stamp::CampedCorpse, pid, pid, at, 0.0);
                }
            }
        }
        for pid in fell {
            let c = blame::verdict(sim, pid);
            if let Some(code) = c.stamp.code() {
                cue::send(sim, cue::BLAME_STAMP, &[pid as u8, code]);
            }
        }
    }

    // ---------- them ----------

    fn wave(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) {
        // Nothing new comes while it is quiet.
        if self.three.is_some() || self.shift.vote > 0.0 {
            return;
        }
        self.press_t -= dt;
        if self.press_t <= 0.0 {
            self.press_t = PRESS;
            // Whoever guards a body is not called away.
            let kept: Vec<u32> = enemies.guards().map(|g| g.1).collect();
            enemies.press_but(sim, &kept);
        }
        self.ammo_t += dt;
        if self.ammo_t > 55.0 {
            self.ammo_t = 0.0;
            self.supply(sim, 1);
        }
        if self.open && !self.escape {
            return;
        }
        let squad = sim.players.iter().filter(|p| p.connected).count().clamp(1, MAX_PLAYERS);
        let k = self.pace();
        let rate = (0.07 + 0.11 * k) * tune::get(T::JudeCrowd) * DESIGN.scaling.count[squad - 1] * if self.out { 1.5 } else { 1.0 } * if self.open || self.shift.overtime { 2.2 } else { 1.0 };
        self.credit = (self.credit + rate * dt).min(8.0);
        let cap = (4 + 2 * squad + (6.0 * k) as usize).min(MAX_ENEMIES - 4).min(tune::get(T::MobCap) as usize);
        if enemies.alive() >= cap {
            return;
        }
        let kinds: &[EnemyKind] = if k < 0.25 { &[EnemyKind::Crawler, EnemyKind::Lurker] } else if k < 0.6 { &[EnemyKind::Crawler, EnemyKind::Lurker, EnemyKind::Shrieker, EnemyKind::Mimic] } else { &[EnemyKind::Crawler, EnemyKind::Crawler, EnemyKind::Lurker, EnemyKind::Shrieker, EnemyKind::Mimic, EnemyKind::Brute] };
        let mut kind = kinds[(sim.tick / 7 % kinds.len() as u64) as usize];
        if kind == EnemyKind::Brute && enemies.list.iter().any(|e| e.kind == kind && e.hp > 0.0) {
            kind = EnemyKind::Lurker;
        }
        if kind == EnemyKind::Crawler && !(sim.tick / 7 / kinds.len() as u64).is_multiple_of(4) {
            kind = EnemyKind::Lurker;
        }
        let cost = DESIGN.enemies[&kind].cost;
        if self.credit < cost {
            return;
        }
        let w = (sim.rng.next_u64() % HOLES.len() as u64) as usize;
        let [x, z] = HOLES[w][(sim.rng.next_u64() % HOLES[w].len() as u64) as usize];
        let at = Vector::new(x, sim.data.height_at(x, z), z);
        if sim.players.iter().any(|p| p.connected && p.alive() && (p.m.pos - at).length() < 11.0) || enemies.seen(sim, at) {
            return;
        }
        let who: Vec<u32> = sim.players.iter().filter(|p| huntable(p)).map(|p| p.pid).collect();
        if who.is_empty() {
            return;
        }
        if let Some(id) = enemies.spawn(sim, kind, at) {
            self.credit -= cost;
            let pid = who[(sim.rng.next_u64() % who.len() as u64) as usize];
            enemies.scent(sim, id, pid);
        }
    }

    /// 0 at the start of the shift, 1 at its end.
    fn pace(&self) -> f32 {
        if self.shift.overtime {
            return 1.0;
        }
        if self.escape { ((self.length - self.left) / (self.length * 2.0 / 3.0) * 0.5 + self.done as f32 * 0.25).min(1.0) } else { (1.0 - self.left / self.length).clamp(0.0, 1.0) }
    }
    pub fn mood(&self) -> f32 {
        if self.out { 1.0 } else { 0.45 + 0.45 * self.pace() }
    }

    // ---------- the end of it ----------

    fn ending(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, dt: f32) -> Option<Turn> {
        self.left -= dt;
        if !self.open {
            if if self.escape { self.done >= 3 } else { self.left <= 0.0 && self.six(sim, dt) } {
                self.open = true;
                self.task = None;
                self.clean(sim);
                (0..4).for_each(|k| { self.door(sim, k, 0, 0); });
                self.door(sim, 5, 0, 0);
                self.left = MORNING;
                if !self.escape {
                    enemies.burn(sim);
                }
                sim.events.push(GameEvent::Stage { what: "gate" });
            }
            return None;
        }
        let out = |p: &PlayerState| (p.m.pos.x - OUT[0]).hypot(p.m.pos.z - OUT[1]) < OUT[2];
        let mut up = sim.players.iter().filter(|p| p.connected && p.alive()).peekable();
        // Everybody who can still walk. In daylight nobody has to.
        let all = up.peek().is_some() && up.all(out);
        let late = self.left <= 0.0 && if self.escape { sim.players.iter().any(|p| p.connected && p.alive() && out(p)) } else { sim.players.iter().any(|p| p.connected && p.alive()) };
        (all || late).then_some(Turn::Won)
    }

    /// What needs hands right now, and where.
    pub fn goals(&self, sim: &Sim) -> crate::beacons::Goals {
        if self.open {
            return vec![(Vector::new(GATE[0], 0.0, GATE[1]), "REACH THE GATE")];
        }
        if self.out {
            return vec![(place(sim, "generator"), "START THE GENERATOR")];
        }
        let Some(t) = &self.task else { return vec![] };
        match t.kind {
            TaskKind::Keys => vec![(place(sim, &format!("key_{}_0", t.pair)), "TURN FIRST KEY"), (place(sim, &format!("key_{}_1", t.pair)), "TURN SECOND KEY")],
            TaskKind::Code => vec![(place(sim, "code_0"), "ENTER THE CODE")],
            TaskKind::Fuse | TaskKind::Drum => {
                let fuse = t.kind == TaskKind::Fuse;
                let id = if fuse { FUSE } else { DRUM_ID };
                if let Some(d) = sim.drops.iter().find(|d| d.id == id) {
                    vec![(d.pos, if fuse { "FETCH THE FUSE" } else { "FETCH THE DRUM" })]
                } else {
                    vec![(mark(sim, if fuse { "fuse_socket" } else { "drum_socket" }), if fuse { "FUSE SOCKET" } else { "FUEL INLET" })]
                }
            }
        }
    }

    pub fn snap(&self, sim: &Sim, enemies: &EnemySystem, whole: bool) -> MatchSnap {
        let stage = if self.open { "extraction" } else if self.out { "blackout" } else if self.task.is_some() { "task" } else { "watch" };
        // Ten times a second is enough for a dial.
        let now = whole || sim.tick.is_multiple_of(3);
        let watch = now.then(|| {
            let mut holds = vec![];
            let mut hold = |key: &str, k: f32| if k > 0.0 { holds.push(HoldSnap { id: sim.data.interacts.iter().find(|t| t.key == key).map_or(0, |t| t.id), k: k.min(1.0) }) };
            (0..4).for_each(|k| hold(&format!("crank_{k}"), self.doors[k].pry / sim.scaling.crank_time));
            hold("generator", self.crank / (CRANK_SEC * sim.scaling.crank_time / PRY_SEC));
            hold("release", self.release / RELEASE_SEC);
            hold("lever", self.lever / self.lever_sec(sim));
            if let Some(t) = self.task.as_ref().filter(|t| t.alone > 0.0) {
                (0..2).for_each(|n| hold(&format!("key_{}_{n}", t.pair), t.alone / (BOTH * ALONE)));
            }
            WatchSnap {
                power: self.power,
                flags: self.flags(sim),
                lights: self.lights,
                cams: self.cams,
                gone: self.bodies.iter().filter(|b| b.what == Lies::Gone).fold(0, |m, b| m | 1 << (b.id - 1)),
                cool: self.cool.ceil() as u8,
                valves: self.valves,
                breach: self.breach.map_or(0, |b| b.1 as u8 + 1),
                tags: self.tags,
                ring: self.ring > 0.0,
                guards: enemies.guards().map(|g| [g.0, g.1]).collect(),
                holds,
                task: self.task.as_ref().map(|t| TaskSnap { kind: t.kind, pair: t.pair as u8, due: t.due, keys: t.keys.map(|k| k > 0.0), code: t.code, step: t.step as u8 }),
            }
        });
        MatchSnap { stage: stage.into(), progress: self.done, goal: if self.escape { 3 } else { 0 }, timer: if self.escape && !self.open { -1.0 } else { self.left.max(0.0) }, enemies_left: enemies.alive() as u32, watch, shift: now.then(|| self.shift_snap(sim, enemies)), ..Default::default() }
    }
}
