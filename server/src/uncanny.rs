//! CS16: small things that are wrong. One step too many, shots in an empty room, a door that is held, breath on the lens, and a radio
//! that keeps everything away until its tape has run out.
use std::collections::HashMap;

use rapier3d::prelude::Vector;

use crate::breakables;
use crate::combat;
use crate::constants::*;
use crate::enemies::{EnemySystem, dist2, huntable};
use crate::noise::NoiseKind;
use crate::protocol::{BreakableKind, GameEvent, InteractKind, RadioSnap, ThrowKind};
use crate::sim::Sim;
use crate::tune::{self, T};

/// The third time through the same door within this long, something has learnt the way, and how far behind it that waits.
const ROUTE: f32 = 240.0;
const PASSES: usize = 3;
const BEHIND: f32 = 2.5;
/// Silent for this long, and you are who it wants to look like.
const MUTE: f32 = 180.0;
/// Steps and shots: one of them in this time at most.
const ODD: f32 = 90.0;
/// Nothing near for that.
const CALM: f32 = 18.0;
const HOLDS: u8 = 2;
const HOLD_FIRST: [f32; 2] = [120.0, 260.0];
/// Nobody tries for this long, and it lets go.
const HOLD_SEC: f32 = 60.0;
const PUSH: f32 = 2.0;
const FLARE: f32 = 2.5;
const LENS: f32 = 6.0;
const LENS_GAP: [f32; 2] = [60.0, 130.0];
/// Frost goes by itself after this.
const THAW: f32 = 25.0;
const FACE: f32 = 0.3;
const RADIO_GAP: [f32; 2] = [120.0, 240.0];
/// Nothing at all is heard after the tape, and then they come.
const HUSH: f32 = 3.0;
const SURGE: f32 = 30.0;
const CARRY_SEC: f32 = 3.2;

/// The door that something holds from the other side.
#[derive(Debug, Default)]
pub struct Hold {
    /// The next shut door somebody tries is the one.
    pub due: bool,
    /// Index in `Sim::breakables`, and seconds until it lets go.
    pub door: Option<(usize, f32)>,
    /// What the door had when it was taken: a shot is felt.
    hp: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct Wireless {
    pub p: Vector,
    /// Seconds it has played, of how many. None = off.
    pub plays: Option<(f32, f32)>,
}
impl Wireless {
    pub fn on(&self) -> bool {
        self.plays.is_some()
    }
    pub fn snap(&self) -> RadioSnap {
        let k = self.plays.map_or(0.0, |(t, of)| (t / of).clamp(0.0, 1.0));
        RadioSnap { p: self.p.into(), on: self.on(), pitch: 1.0 - 0.55 * k }
    }
}

/// Somebody has pressed F at a shut door. True = it stays shut.
pub fn held(sim: &mut Sim, k: usize, by: u32, at: Vector) -> bool {
    if sim.breakables[k].collider.is_none() {
        return false;
    }
    if sim.hold.door.is_none() && std::mem::take(&mut sim.hold.due) {
        sim.hold.door = Some((k, HOLD_SEC));
        sim.hold.hp = sim.breakables[k].hp;
    }
    if sim.hold.door.is_none_or(|d| d.0 != k) {
        return false;
    }
    let need = if sim.scaling.players == 1 { 1 } else { 2 };
    combat::make_noise(sim, NoiseKind::Door, by, at, 9.0);
    sim.events.push(GameEvent::DoorHold { door: sim.breakables[k].id, need, cracked: true });
    true
}

#[derive(Debug, Default)]
struct Mind {
    mute: f32,
    /// How long this one has been on the move.
    walked: f32,
    /// Seconds until the step that is not theirs.
    step: Option<f32>,
    lens_t: f32,
    /// Doors walked through: which, and when.
    ways: Vec<(u32, f32)>,
    inside: Option<u32>,
}

#[derive(Debug, Default)]
pub struct Uncanny {
    t: f32,
    who: HashMap<u32, Mind>,
    odd_t: f32,
    holds: u8,
    hold_t: f32,
    radio_t: f32,
    surge_t: f32,
}

impl Uncanny {
    pub fn start(sim: &mut Sim) -> Self {
        // One radio, in a room if there is one, and not under a duck.
        let clear: Vec<[f32; 3]> = sim.data.nooks.iter().copied().filter(|p| !sim.data.interacts.iter().any(|t| (t.p[0] - p[0]).hypot(t.p[2] - p[2]) < 0.8)).collect();
        let inside: Vec<[f32; 3]> = clear.iter().copied().filter(|p| sim.data.indoors_at(p[0], p[2])).collect();
        let spots = if inside.is_empty() { &clear } else { &inside };
        if !spots.is_empty() {
            let p = spots[(sim.rng.next_u64() % spots.len() as u64) as usize];
            sim.radio = Some(Wireless { p: Vector::from(p), plays: None });
        }
        Uncanny { odd_t: ODD * 0.7, hold_t: sim.rng.range(HOLD_FIRST[0], HOLD_FIRST[1]), radio_t: sim.rng.range(60.0, 150.0), ..Default::default() }
    }

    /// `on`: the director is awake. A door that is held stays held either way.
    pub fn tick(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, on: bool, dt: f32) {
        self.door(sim, dt);
        self.wireless(sim, on, dt);
        for p in &mut sim.players {
            p.frost = (p.frost - dt / THAW).max(0.0);
        }
        if !on {
            return;
        }
        self.t += dt;
        self.odd_t -= dt / tune::get(T::OddGap);
        self.hold_t -= dt / tune::get(T::OddGap);
        if self.hold_t <= 0.0 && self.holds < HOLDS && sim.hold.door.is_none() {
            (sim.hold.due, self.holds, self.hold_t) = (true, self.holds + 1, sim.rng.range(HOLD_FIRST[0], HOLD_FIRST[1]) * 1.5);
        }
        self.carried(sim, enemies);
        let mut quiet = (0u32, MUTE);
        for i in 0..sim.players.len() {
            let p = &sim.players[i];
            let (pid, at, yaw) = (p.pid, p.m.pos, p.m.yaw);
            let m = self.who.entry(pid).or_default();
            m.mute = if p.voice_level > VOICE_NOISE_MIN { 0.0 } else { m.mute + dt };
            if !huntable(p) || p.held() {
                (m.walked, m.step, m.inside) = (0.0, None, None);
                continue;
            }
            if m.mute > quiet.1 {
                quiet = (pid, m.mute);
            }
            // The lens.
            m.lens_t -= dt / tune::get(T::OddGap);
            if m.lens_t <= 0.0 && self.t > 40.0 && p.frost <= 0.0 && enemies.list.iter().any(|e| e.is_haunter() && e.solid_here() && !e.hunting() && dist2(e.pos, at) < LENS) {
                m.lens_t = sim.rng.range(LENS_GAP[0], LENS_GAP[1]);
                sim.players[i].frost = 1.0;
                sim.events.push(GameEvent::LensBreath { target: pid, wiped: false, face: false });
            }
            self.route(sim, enemies, i);
            // Alone, and nothing near: one step too many.
            let p = &sim.players[i];
            let lone = sim.players.iter().all(|q| q.pid == pid || !q.connected || !q.alive() || dist2(q.m.pos, at) > 7.0);
            let calm = lone && enemies.list.iter().all(|e| !e.solid_here() || dist2(e.pos, at) > CALM);
            let m = self.who.get_mut(&pid).unwrap();
            let v = p.m.vel.x.hypot(p.m.vel.z);
            if let Some(t) = &mut m.step {
                *t -= dt;
                if *t <= 0.0 {
                    m.step = None;
                    let back = at - combat::aim_dir(yaw, 0.0) * 1.6;
                    sim.events.push(GameEvent::ExtraFootstep { target: pid, p: back.into() });
                }
            } else if v < 0.3 && m.walked > 2.0 && calm && self.odd_t <= 0.0 {
                (m.step, self.odd_t) = (Some(0.5), ODD);
            }
            let m = self.who.get_mut(&pid).unwrap();
            m.walked = if v > 1.5 { m.walked + dt } else if v < 0.3 { 0.0 } else { m.walked };
            // Or a friend who is shooting where there is nobody.
            if self.odd_t < -25.0 && calm && sim.scaling.players > 1 && self.shots(sim, i) {
                self.odd_t = ODD;
            }
        }
        sim.quietest = quiet.0;
    }

    /// As many rounds as are left in this one's own gun.
    fn shots(&self, sim: &mut Sim, i: usize) -> bool {
        let p = &sim.players[i];
        let w = if p.weapon == 2 { 1 } else { p.weapon };
        let (count, target, at) = (p.mag[w].min(30) as u8, p.pid, p.m.pos);
        let empty: Vec<Vector> = sim.data.nooks.iter().map(|s| Vector::from(*s)).filter(|s| (12.0..38.0).contains(&dist2(*s, at)) && sim.players.iter().all(|q| !q.connected || dist2(q.m.pos, *s) > 8.0)).collect();
        if count == 0 || empty.is_empty() {
            return false;
        }
        let from = empty[(sim.rng.next_u64() % empty.len() as u64) as usize] + Vector::Y * 1.3;
        sim.events.push(GameEvent::PhantomGunshots { target, weapon: w as u8 + 1, count, p: from.into() });
        true
    }

    /// They learn where you walk.
    fn route(&mut self, sim: &mut Sim, enemies: &mut EnemySystem, i: usize) {
        let at = sim.players[i].m.pos;
        let near = sim.breakables.iter().zip(&sim.data.breakables).find(|(b, d)| b.kind == BreakableKind::Door && b.collider.is_none() && dist2(d.p.into(), at) < 0.7).map(|(b, d)| (b.id, Vector::from(d.p), d.yaw));
        let m = self.who.get_mut(&sim.players[i].pid).unwrap();
        let was = m.inside;
        m.inside = near.map(|n| n.0);
        let Some((id, door, yaw)) = near.filter(|n| was != Some(n.0)) else { return };
        let now = self.t;
        m.ways.retain(|w| now - w.1 < ROUTE);
        m.ways.push((id, now));
        if m.ways.iter().filter(|w| w.0 == id).count() < PASSES {
            return;
        }
        // It stands where they have just come from. Nobody turns round on a way they know.
        let out = Vector::new(yaw.sin(), 0.0, yaw.cos());
        let v = sim.players[i].m.vel;
        let side = if (v.x * out.x + v.z * out.z) > 0.0 { -1.0 } else { 1.0 };
        if enemies.lie_in_wait(sim, door + out * (BEHIND * side), door) {
            self.who.get_mut(&sim.players[i].pid).unwrap().ways.retain(|w| w.0 != id);
        }
    }

    fn door(&mut self, sim: &mut Sim, dt: f32) {
        let Some((k, left)) = sim.hold.door else { return };
        let (b, d) = (&sim.breakables[k], &sim.data.breakables[k]);
        let (id, at) = (b.id, Vector::from(d.p));
        let near = |p: Vector| (p.x - at.x).hypot(p.z - at.z);
        let push = sim.players.iter().filter(|p| p.connected && p.alive() && p.input.revive && near(p.m.pos) < PUSH).count();
        let burnt = sim.thrown.iter().any(|t| t.kind == ThrowKind::Flare && near(t.pos) < FLARE);
        let gone = b.collider.is_none();
        let forced = push > 1 || sim.scaling.players == 1 && (b.hp < sim.hold.hp || burnt);
        if !gone && !forced && left > dt {
            sim.hold.door = Some((k, left - dt));
            return;
        }
        sim.hold.door = None;
        sim.events.push(GameEvent::DoorHold { door: id, need: 0, cracked: false });
        if forced && !gone {
            breakables::set(sim, k, true);
            sim.events.push(GameEvent::Interact { id, by: 0, what: InteractKind::Door, key: "open".into() });
        }
    }

    fn wireless(&mut self, sim: &mut Sim, on: bool, dt: f32) {
        if self.surge_t > 0.0 {
            self.surge_t -= dt;
            if self.surge_t <= 0.0
                && let Some(r) = sim.radio
            {
                // Everything that waited outside has heard it stop.
                combat::make_noise(sim, NoiseKind::Clatter, 0, r.p + Vector::Y, SURGE);
            }
        }
        let Some(mut r) = sim.radio else { return };
        match &mut r.plays {
            Some((t, of)) => {
                *t += dt;
                if *t >= *of {
                    r.plays = None;
                    (self.radio_t, self.surge_t) = (sim.rng.range(RADIO_GAP[0], RADIO_GAP[1]), HUSH);
                    let near: Vec<u32> = sim.players.iter().filter(|p| p.connected && p.alive() && dist2(p.m.pos, r.p) < SAFE_RADIUS * 1.5).map(|p| p.pid).collect();
                    near.into_iter().for_each(|target| sim.events.push(GameEvent::Silence { target, seconds: HUSH }));
                }
            }
            None if on => {
                self.radio_t -= dt;
                if self.radio_t <= 0.0 {
                    r.plays = Some((0.0, tune::get(T::RadioLong) * sim.rng.range(0.87, 1.15)));
                }
            }
            None => {}
        }
        sim.radio = Some(r);
    }

    /// A body has just been moved. Whoever stands at a window sees who moved it.
    fn carried(&self, sim: &mut Sim, enemies: &EnemySystem) {
        if !sim.events.iter().any(|e| matches!(e, GameEvent::Hoard { .. })) {
            return;
        }
        let mut seen = vec![];
        for p in sim.players.iter().filter(|p| huntable(p)) {
            let pane = sim.breakables.iter().zip(&sim.data.breakables).filter(|(b, _)| b.kind == BreakableKind::Window && b.hp > 0.0).map(|(_, d)| d).filter(|d| (2.0..14.0).contains(&dist2(d.p.into(), p.m.pos)) && enemies.sight(p.eye(), Vector::from(d.p) + Vector::Y * d.half[1], sim)).min_by(|a, b| dist2(a.p.into(), p.m.pos).total_cmp(&dist2(b.p.into(), p.m.pos)));
            let Some(d) = pane else { continue };
            let (at, out, along) = (Vector::from(d.p), Vector::new(d.yaw.sin(), 0.0, d.yaw.cos()), Vector::new(d.yaw.cos(), 0.0, -d.yaw.sin()));
            // On the other side of the glass.
            let side = if (p.m.pos - at).dot(out) > 0.0 { -0.9 } else { 0.9 };
            let foot = |k: f32| { let v = at + out * side + along * k; [v.x, sim.data.height_at(v.x, v.z), v.z] };
            seen.push(GameEvent::WindowCarry { target: p.pid, from: foot(-2.2), to: foot(2.2), seconds: CARRY_SEC });
        }
        sim.events.extend(seen);
    }
}

/// A hand over the glass. Sometimes there is a face behind it.
pub fn wipe(sim: &mut Sim, i: usize) {
    let p = &mut sim.players[i];
    if p.frost < 0.05 || !p.alive() {
        return;
    }
    p.frost = 0.0;
    let (target, face) = (p.pid, sim.rng.f() < FACE);
    sim.events.push(GameEvent::LensBreath { target, wiped: true, face });
}
