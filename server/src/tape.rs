//! CS19: "The forest keeps a tape." The server keeps what happened, the clients keep what it sounded like. Only numbers here.
//! An echo that drives nothing is not played: each one is also a noise with nobody behind it (`source` 0).
use std::collections::VecDeque;

use rapier3d::prelude::*;

use crate::combat::WEAPONS;
use crate::constants::*;
use crate::enemies::{EnemySystem, out_of_sight};
use crate::enemies::npc::Twist;
use crate::noise::{NoiseEvent, NoiseKind};
use crate::protocol::{EnemyKind, EnemyState as S, GameEvent, TakeKind};
use crate::sim::Sim;
use crate::tune::{self, T};

pub const LENGTH: usize = 32;
/// Nobody hears their own voice from the woods this soon after saying it.
const SELF_QUIET: f32 = 20.0;
/// Quieter than this is a whisper, not worth keeping.
const VOICE_MIN: f32 = 10.0;

/// Something worth keeping.
#[derive(Debug, Clone, Copy)]
pub struct Take {
    pub kind: TakeKind,
    pub by: u32,
    pub char_id: u8,
    /// Wire slot, 0 = no gun.
    pub weapon: u8,
    pub at: Vector,
    pub tick: u64,
    /// How often it has been played back.
    pub plays: u8,
}

#[derive(Debug, Default)]
pub struct Tape {
    pub takes: VecDeque<Take>,
    /// Seconds until the next echo may be played.
    pub quiet: f32,
    /// Play the next echo as soon as there is something to play, whatever the clocks say (dev action).
    force: bool,
    /// Highest noise tick already turned into a take.
    last: Option<u64>,
}

impl Tape {
    /// The next possible echo plays at once, whatever `quiet` and `tape.first` say. If nothing has been taken yet it waits
    /// for the first take.
    pub fn due(&mut self) {
        self.force = true;
    }

    fn keep(&mut self, take: Take) {
        while self.takes.len() >= LENGTH {
            self.takes.pop_front();
        }
        self.takes.push_back(take);
    }
}

/// A body in the jaws of something screams, microphone or not.
pub fn scream(sim: &mut Sim, i: usize) {
    let (pid, char_id, at, tick) = {
        let p = &sim.players[i];
        (p.pid, p.char_id, p.m.pos + Vector::Y * 0.4, sim.tick)
    };
    let seed = sim.rng.next_u64() as u32;
    sim.events.push(GameEvent::Scream { by: pid, seed });
    sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Voice, source: pid, pos: at.into(), radius: tune::get(T::TapeScream) });
    sim.tape.keep(Take { kind: TakeKind::Scream, by: pid, char_id, weapon: 0, at, tick, plays: 0 });
}

/// Is this repeated as a voice only while its owner is out of everybody's sight?
fn sight_ok(sim: &Sim, t: &Take) -> bool {
    sim.tape.force || out_of_sight(sim, t.by)
}

fn aged(sim: &Sim, t: &Take) -> bool {
    sim.tape.force || sim.tick.saturating_sub(t.tick) >= (SELF_QUIET * TICK_HZ as f32) as u64
}

fn can_play(sim: &Sim) -> bool {
    sim.tape.force
        || sim.tape.quiet <= 0.0 && sim.tick >= (tune::get(T::TapeFirst) * TICK_HZ as f32) as u64
}

/// Records what the noise bus heard this tick: a shot, a loud voice, a scream.
fn record(sim: &mut Sim) {
    let fresh: Vec<NoiseEvent> = sim
        .noise
        .recent()
        .filter(|n| n.source != 0 && sim.tape.last.is_none_or(|t| n.tick > t))
        .copied()
        .collect();
    sim.tape.last = Some(sim.tick);
    for n in fresh {
        let Some((char_id, weapon)) = sim.players.iter().find(|p| p.pid == n.source).map(|p| (p.char_id, p.weapon)) else { continue };
        let at = Vector::from(n.pos);
        let (kind, weapon) = match n.kind {
            NoiseKind::Gunshot => (TakeKind::Shot, if matches!(weapon, 0 | 1 | 3) { weapon as u8 + 1 } else { 0 }),
            NoiseKind::Voice => {
                if n.radius < VOICE_MIN {
                    continue;
                }
                if sim.tape.takes.back().is_some_and(|t| t.by == n.source && t.tick == n.tick && matches!(t.kind, TakeKind::Voice | TakeKind::Scream)) {
                    continue;
                }
                (TakeKind::Voice, 0)
            }
            _ => continue,
        };
        sim.tape.keep(Take { kind, by: n.source, char_id, weapon, at, tick: n.tick, plays: 0 });
    }
}

fn emit(sim: &mut Sim, id: u32, t: &Take, at: Vector) {
    let seed = sim.rng.next_u64() as u32;
    let (kind, radius) = match t.kind {
        TakeKind::Shot => (NoiseKind::Gunshot, if (1..=4).contains(&t.weapon) { WEAPONS[t.weapon as usize - 1].noise } else { 55.0 }),
        _ => (NoiseKind::Voice, tune::get(T::TapeScream)),
    };
    // Never like clockwork.
    sim.tape.quiet = tune::get(T::TapeQuiet) * sim.rng.range(1.0, 2.4);
    if let Some(k) = sim.tape.takes.iter_mut().find(|k| (k.tick, k.by, k.kind) == (t.tick, t.by, t.kind)) {
        k.plays = k.plays.saturating_add(1);
    }
    sim.tape.force = false;
    sim.events.push(GameEvent::Echo { id, take: t.kind, by: t.by, char_id: t.char_id, weapon: t.weapon, p: at.into(), seed });
    sim.noise.push(NoiseEvent { tick: sim.tick, kind, source: 0, pos: at.into(), radius });
}

/// The newest of the takes played least that a particular player of echoes may perform, if any.
fn newest(sim: &Sim, takes: &[Take], kinds: &[TakeKind], voice_sight: bool) -> Option<Take> {
    takes.iter().rev().filter(|t| kinds.contains(&t.kind) && aged(sim, t) && (!voice_sight || matches!(t.kind, TakeKind::Shot) || sight_ok(sim, t))).min_by_key(|t| t.plays).copied()
}

/// A Mimic or Hollow answers a shot: the shot, or a voice, comes back out of the woods from where it waits.
pub fn play_answer(sim: &mut Sim, id: u32, at: Vector) -> bool {
    if !can_play(sim) {
        return false;
    }
    let takes: Vec<Take> = sim.tape.takes.iter().copied().collect();
    let pick = takes.iter().rev().find(|t| t.kind == TakeKind::Shot && aged(sim, t) && (sim.tape.force || sight_ok(sim, t))).copied()
        .or_else(|| newest(sim, &takes, &[TakeKind::Voice, TakeKind::Scream], true));
    let Some(t) = pick else { return false };
    emit(sim, id, &t, at);
    true
}

/// Once per tick, after the traps: keeps what was heard, and lets something play it back now and then.
pub fn step(sim: &mut Sim, enemies: &EnemySystem, dt: f32) {
    sim.tape.quiet = (sim.tape.quiet - dt).max(0.0);
    record(sim);
    if !can_play(sim) || sim.tape.takes.is_empty() {
        return;
    }
    let takes: Vec<Take> = sim.tape.takes.iter().copied().collect();
    // A dev action: whatever was heard, from whoever may play it, at once.
    if sim.tape.force {
        let t = takes[takes.len() - 1];
        let monster = enemies.list.iter().filter(|e| matches!(e.kind, EnemyKind::Mimic | EnemyKind::Hollow) && !matches!(e.state, S::Dead | S::Recoil) && !e.disguised).min_by_key(|e| e.id);
        let npc = enemies.npcs.iter().find(|n| n.there() && n.twist == Twist::Betrays);
        let radio = sim.radio.filter(|r| r.on());
        let widow = enemies.list.iter().find(|e| e.kind == EnemyKind::Widowmaker && e.state != S::Dead);
        let (id, at) = if let Some(e) = monster {
            (e.id, e.react.wait_at)
        } else if let Some(n) = npc {
            (0, n.pos)
        } else if let Some(r) = radio {
            (0, r.p)
        } else if let Some(e) = widow {
            (e.id, e.pos)
        } else {
            (0, t.at)
        };
        emit(sim, id, &t, at);
        return;
    }
    // A Mimic or the Hollow: a voice or a scream of somebody out of sight, from where it waits.
    if let Some(e) = enemies.list.iter().filter(|e| matches!(e.kind, EnemyKind::Mimic | EnemyKind::Hollow) && !matches!(e.state, S::Dead | S::Recoil) && !e.disguised).min_by_key(|e| e.id) {
        if let Some(t) = newest(sim, &takes, &[TakeKind::Voice, TakeKind::Scream], true) {
            emit(sim, e.id, &t, e.react.wait_at);
            return;
        }
    }
    // A survivor wearing somebody knows the words that were said.
    if let Some(n) = enemies.npcs.iter().find(|n| n.there() && n.twist == Twist::Betrays) {
        if let Some(t) = newest(sim, &takes, &[TakeKind::Voice], true) {
            emit(sim, 0, &t, n.pos);
            return;
        }
    }
    // The parish radio plays the tape it has always had.
    if let Some(r) = sim.radio.filter(|r| r.on()) {
        if let Some(t) = newest(sim, &takes, &[TakeKind::Shot, TakeKind::Scream, TakeKind::Voice], false) {
            emit(sim, 0, &t, r.p);
            return;
        }
    }
    // The Widowmaker keeps what it heard too, and gives it back from between the trunks.
    if let Some(e) = enemies.list.iter().find(|e| e.kind == EnemyKind::Widowmaker && e.state != S::Dead) {
        if let Some(t) = newest(sim, &takes, &[TakeKind::Shot, TakeKind::Scream, TakeKind::Voice], false) {
            emit(sim, e.id, &t, e.pos);
        }
    }
}
