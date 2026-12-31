//! CS19: two quick presses of the torch say "here". Companions answer. After a while, so does something else.
//! The signs of a signal are only what the squad already knows: who is a person, who is a companion, where an eye is.
use rapier3d::prelude::Vector;

use crate::constants::MAX_PLAYERS;
use crate::design::DESIGN;
use crate::enemies::{EnemySystem, dist2, huntable, sees};
use crate::nav::Nav;
use crate::noise::{NoiseEvent, NoiseKind};
use crate::protocol::{EnemyKind, EnemyState as S, GameEvent, TorchFault};
use crate::sim::Sim;
use crate::tune::{self, T};
use crate::zones;

/// Two flips of the torch within this many seconds are a signal.
const SIGNAL_WINDOW: f32 = 0.6;
/// A signal cannot be made again this soon after the last one.
const SIGNAL_GAP: f32 = 1.5;
/// Companions nearer than this always see the signaller; out to the far one they need a clear line.
const COMPANION_NEAR: f32 = 12.0;
const COMPANION_FAR: f32 = 40.0;
/// A companion's answer: off and on twice, each phase this long.
const COMPANION_OFF: f32 = 0.12;
const COMPANION_ON: f32 = 0.12;
/// The chance that a signal the forest has learnt is answered by nobody.
const FALSE_CHANCE: f32 = 0.6;
const FALSE_DELAY: [f32; 2] = [1.8, 3.5];
/// A false light: this far from the signaller, this high above the ground, this clear of everybody.
const FALSE_RANGE: [f32; 2] = [22.0, 42.0];
const FALSE_HEIGHT: f32 = 1.4;
const FALSE_CLEAR: f32 = 15.0;
/// A host within this distance of the false light may be drawn to it.
const HOST_REACH: f32 = 60.0;

#[derive(Debug, Clone, Copy)]
struct Track {
    pid: u32,
    /// What the player's own input wanted last tick.
    prev: bool,
    /// Time of the first flip of a possible pair, negative infinity when none.
    first: f32,
    last_signal: f32,
    /// Seconds until a companion answers a signal, or negative when none is waiting.
    answer_in: f32,
    /// 0 none, 1 off, 2 on, 3 off, 4 on.
    blink_phase: u8,
    blink_left: f32,
}

impl Track {
    fn new(pid: u32, light: bool) -> Self {
        Track { pid, prev: light, first: f32::NEG_INFINITY, last_signal: f32::NEG_INFINITY, answer_in: -1.0, blink_phase: 0, blink_left: 0.0 }
    }
}

/// One per match, in `Room`. Everything it needs to remember is in here.
#[derive(Debug)]
pub struct Signals {
    tracks: Vec<Track>,
    clock: f32,
    /// People's signals so far in this match.
    learned: u32,
    last_false: f32,
    /// Seconds until the next false answer is due, negative when none is waiting.
    false_in: f32,
    false_by: u32,
}

impl Default for Signals {
    fn default() -> Self {
        Signals { tracks: Vec::with_capacity(MAX_PLAYERS), clock: 0.0, learned: 0, last_false: f32::NEG_INFINITY, false_in: -1.0, false_by: 0 }
    }
}

impl Signals {
    /// Every tick of a match, after the players and the monsters. `haunted`: the woods may answer.
    pub fn tick(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, haunted: bool, dt: f32) {
        self.clock += dt;
        // One line per player. A joiner gets one; a leaver's goes. No allocation once the rows exist.
        self.tracks.retain(|t| sim.players.iter().any(|p| p.pid == t.pid));
        for p in &sim.players {
            if !self.tracks.iter().any(|t| t.pid == p.pid) {
                self.tracks.push(Track::new(p.pid, p.light));
            }
        }

        // Companions answer on their own clocks, and their torch is put back exactly where their own mind wanted it.
        for i in 0..sim.players.len() {
            if !sim.players[i].bot {
                continue;
            }
            let pid = sim.players[i].pid;
            let Some(k) = self.tracks.iter().position(|t| t.pid == pid) else { continue };
            let t = &mut self.tracks[k];
            let p = &mut sim.players[i];
            let free = p.connected && p.alive() && !p.held();
            if t.answer_in >= 0.0 {
                t.answer_in -= dt;
                if t.answer_in <= 0.0 {
                    t.answer_in = -1.0;
                    if free {
                        let eye: [f32; 3] = p.eye().into();
                        sim.events.push(GameEvent::Blink { by: pid, n: 2, p: eye });
                        t.blink_phase = 1;
                        t.blink_left = COMPANION_OFF;
                    } else {
                        p.light = p.input.flashlight;
                    }
                }
            }
            if t.blink_phase != 0 {
                if !free {
                    t.blink_phase = 0;
                    t.blink_left = 0.0;
                    p.light = p.input.flashlight;
                } else {
                    p.light = t.blink_phase % 2 == 0;
                    t.blink_left -= dt;
                    while t.blink_left <= 0.0 && t.blink_phase != 0 {
                        if t.blink_phase >= 4 {
                            t.blink_phase = 0;
                            t.blink_left = 0.0;
                            p.light = p.input.flashlight;
                        } else {
                            t.blink_phase += 1;
                            t.blink_left += if t.blink_phase % 2 == 1 { COMPANION_OFF } else { COMPANION_ON };
                            p.light = t.blink_phase % 2 == 0;
                        }
                    }
                }
            }
        }

        // Something out in the wood answers a signal nobody there made. It waits, then chooses a place if it still can.
        if self.false_in >= 0.0 {
            self.false_in -= dt;
            if self.false_in <= 0.0 {
                self.false_in = -1.0;
                let pid = self.false_by;
                self.false_by = 0;
                if haunted && let Some(si) = sim.players.iter().position(|p| p.pid == pid && p.person() && huntable(p)) {
                    if let Some(at) = false_place(sim, enemies, si) {
                        let p: [f32; 3] = at.into();
                        sim.events.push(GameEvent::Blink { by: 0, n: 3, p });
                        self.last_false = self.clock;
                        lure_host(sim, enemies, at);
                    }
                }
            }
        }

        // Two flips of a person's torch within the window are a signal, unless the torch has nothing to give.
        let mut found = [(0u32, Vector::ZERO); MAX_PLAYERS];
        let mut nf = 0usize;
        for i in 0..sim.players.len() {
            let p = &sim.players[i];
            let pid = p.pid;
            let light = p.light;
            let Some(k) = self.tracks.iter().position(|t| t.pid == pid) else { continue };
            let t = &mut self.tracks[k];
            if !p.person() || !huntable(p) {
                t.prev = light;
                t.first = f32::NEG_INFINITY;
                continue;
            }
            if t.prev == light {
                continue;
            }
            t.prev = light;
            if p.torch.fault != TorchFault::None || p.torch.charge <= 0.0 {
                t.first = f32::NEG_INFINITY;
                continue;
            }
            if t.first != f32::NEG_INFINITY && self.clock - t.first <= SIGNAL_WINDOW {
                t.first = f32::NEG_INFINITY;
                if self.clock - t.last_signal >= SIGNAL_GAP {
                    t.last_signal = self.clock;
                    if nf < MAX_PLAYERS {
                        found[nf] = (pid, p.eye());
                        nf += 1;
                    }
                }
            } else {
                t.first = self.clock;
            }
        }
        for &(pid, eye) in &found[..nf] {
            self.signal(sim, pid, eye, haunted);
        }
    }

    /// One person's signal has just completed: it is heard, companions may answer, and the wood may remember it.
    fn signal(&mut self, sim: &mut Sim, pid: u32, eye: Vector, haunted: bool) {
        let p: [f32; 3] = eye.into();
        sim.events.push(GameEvent::Blink { by: pid, n: 2, p });
        self.learned = self.learned.saturating_add(1);
        let Some(si) = sim.players.iter().position(|p| p.pid == pid) else { return };
        let signal_pos = sim.players[si].m.pos;
        let signal_eye = sim.players[si].eye();
        let mut who = [0usize; MAX_PLAYERS];
        let mut n = 0usize;
        for (j, q) in sim.players.iter().enumerate() {
            if j == si || !q.bot || !q.connected || !q.alive() || q.held() {
                continue;
            }
            let d = dist2(signal_pos, q.m.pos);
            if (d <= COMPANION_NEAR || (d <= COMPANION_FAR && sees(sim, q.eye(), signal_eye))) && n < MAX_PLAYERS {
                who[n] = j;
                n += 1;
            }
        }
        for &j in &who[..n] {
            let bpid = sim.players[j].pid;
            let Some(k) = self.tracks.iter().position(|t| t.pid == bpid) else { continue };
            let t = &mut self.tracks[k];
            if t.answer_in < 0.0 && t.blink_phase == 0 {
                t.answer_in = sim.rng.range(0.6, 1.6);
            }
        }
        if haunted && self.false_in < 0.0 {
            let learnt = self.learned as f32 >= tune::get(T::BlinkLearn);
            let gap = tune::get(T::BlinkGap);
            let ready = self.last_false == f32::NEG_INFINITY || self.clock - self.last_false >= gap;
            if learnt && ready && sim.rng.f() < FALSE_CHANCE {
                self.false_in = sim.rng.range(FALSE_DELAY[0], FALSE_DELAY[1]);
                self.false_by = pid;
            }
        }
    }
}

/// A place the forest can put a light: 22 to 42 m from the signaller, away from the rest of the squad, on ground a
/// monster can walk to, out of doors if the signaller is, in plain sight of the signaller's eye and clear of everybody.
fn false_place(sim: &mut Sim, enemies: &mut EnemySystem, si: usize) -> Option<Vector> {
    let (from, eye) = { let s = &sim.players[si]; (s.m.pos, s.eye()) };
    let outdoor = !sim.data.indoors_at(from.x, from.z);
    let mut centre = Vector::ZERO;
    let mut who = 0usize;
    for (i, q) in sim.players.iter().enumerate() {
        if i != si && q.connected && !q.dead {
            centre += q.m.pos;
            who += 1;
        }
    }
    let mut away = Vector::ZERO;
    if who > 0 {
        let c = centre / who as f32;
        let d = from - c;
        let l = d.x.hypot(d.z);
        if l > 0.01 {
            away = Vector::new(d.x / l, 0.0, d.z / l);
        }
    }
    let size = Nav::size_of(0.4);
    for _ in 0..40 {
        let yaw = if who > 0 && away.x.hypot(away.z) > 0.0 {
            away.x.atan2(away.z) + sim.rng.range(-0.6, 0.6)
        } else {
            sim.rng.range(0.0, std::f32::consts::TAU)
        };
        let r = sim.rng.range(FALSE_RANGE[0] + 0.2, FALSE_RANGE[1] - 0.2);
        let x = from.x + yaw.sin() * r;
        let z = from.z + yaw.cos() * r;
        let Some([nx, nz]) = enemies.nav.nearest([x, z], size) else { continue };
        if (nx - x).hypot(nz - z) > 2.0 {
            continue;
        }
        let dx = nx - from.x;
        let dz = nz - from.z;
        let flat = dx.hypot(dz);
        if !(FALSE_RANGE[0]..=FALSE_RANGE[1]).contains(&flat) {
            continue;
        }
        if who > 0 && away.x.hypot(away.z) > 0.0 && (dx * away.x + dz * away.z) / flat.max(0.001) < 0.35 {
            continue;
        }
        if outdoor && sim.data.indoors_at(nx, nz) {
            continue;
        }
        let at = Vector::new(nx, sim.data.height_at(nx, nz) + FALSE_HEIGHT, nz);
        let d3 = (at - eye).length();
        if !(FALSE_RANGE[0]..=FALSE_RANGE[1]).contains(&d3) {
            continue;
        }
        if sim.players.iter().any(|q| dist2(q.m.pos, at) < FALSE_CLEAR) {
            continue;
        }
        if !sees(sim, eye, at) {
            continue;
        }
        let from2 = [from.x, from.z];
        if enemies.nav.steer(from2, [nx, nz], size).is_none() || enemies.nav.steer([nx, nz], from2, size).is_none() {
            continue;
        }
        return Some(at);
    }
    None
}

/// A free host nearby goes to the false light and waits there. Only a host that is already here: nothing is spawned.
/// The call is a voice with nobody behind it, which is what the ordinary hosts investigate.
fn lure_host(sim: &mut Sim, enemies: &mut EnemySystem, at: Vector) {
    let mob_hear = tune::get(T::MobHearing);
    if mob_hear <= 0.0 {
        return;
    }
    let mut pick: Option<usize> = None;
    let mut best = f32::INFINITY;
    for (i, e) in enemies.list.iter().enumerate() {
        if !matches!(e.state, S::Idle | S::Stalk) || e.disguised || e.haunt.masked || e.kind == EnemyKind::Widowmaker || e.is_boss() || e.perched() {
            continue;
        }
        // A Lurker runs from any loud thing, and a Seamstress only hears people. Neither can be called by nobody.
        if matches!(e.kind, EnemyKind::Lurker | EnemyKind::Seamstress) {
            continue;
        }
        let d = dist2(e.pos, at);
        if d > HOST_REACH {
            continue;
        }
        let hearing = DESIGN.enemies[&e.kind].hearing * mob_hear;
        if hearing <= 0.0 {
            continue;
        }
        // A quieter call is better: it reaches the chosen host and as few others as possible.
        let ratio = d / hearing + if e.kind == EnemyKind::Shrieker { 1e6 } else { 0.0 };
        if ratio < best {
            best = ratio;
            pick = Some(i);
        }
    }
    let Some(i) = pick else { return };
    let e = &enemies.list[i];
    let hearing = DESIGN.enemies[&e.kind].hearing * mob_hear;
    let ratio = dist2(e.pos, at) / hearing;
    let keep = ((1.0 - sim.noise.mask) * (1.0 - zones::at(&sim.noise.zones, at).map_or(0.0, |z| z.mask))).max(0.05);
    let radius = (ratio * 1.02 + 0.05) / keep;
    let tick = sim.tick + 1;
    let pos: [f32; 3] = at.into();
    sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Voice, source: 0, pos, radius });
}
