//! What a voice gives away: at the mouth, at the PA, and out of every walkie somebody else carries. And holding your breath.
use crate::blame::{self, Stamp};
use crate::constants::*;
use crate::enemies::dist2;
use crate::noise::{NoiseEvent, NoiseKind};
use crate::protocol::{BreakableKind, GameEvent};
use crate::sim::{PlayerState, Sim};
use rapier3d::prelude::Vector;
use crate::toys;

/// Nearer than this one hears the voice itself, further away the walkie. Mirrors the client's blend.
pub const RADIO_FROM: f32 = 18.0;
/// Share of the speaker's own radius that comes out of a walkie, and seconds between two of those per listener.
const LEAK: f32 = 0.4;
const LEAK_EVERY: f32 = 0.5;
const LOUDEST: f32 = 30.0;
/// From here on it was a scream.
const SCREAM: u8 = 190;
/// Ticks between two reports of the same voice.
const REPEAT: u64 = 10;
/// Seconds of air, and how many times faster it comes back.
const AIR: f32 = 9.0;
const RECOVER: f32 = 1.6;
/// Holding on to the last gives you away for this long, this far.
const GASP: f32 = 1.4;
const GASP_NOISE: f32 = 9.0;

impl PlayerState {
    /// Not a sound out of this one.
    pub fn holding(&self) -> bool {
        self.input.hold && self.alive() && self.gasp_t <= 0.0
    }
}

pub fn step(sim: &mut Sim, dt: f32) {
    for i in 0..sim.players.len() {
        let p = &mut sim.players[i];
        p.leak_cd = (p.leak_cd - dt).max(0.0);
        p.gasp_t = (p.gasp_t - dt).max(0.0);
        p.breath = if p.holding() { p.breath + dt / crate::tune::get(crate::tune::T::Breath) } else { (p.breath - dt * RECOVER / AIR).max(0.0) };
        if p.breath >= 1.0 {
            (p.breath, p.gasp_t) = (1.0, GASP);
            let e = NoiseEvent { tick: sim.tick, kind: NoiseKind::Voice, source: p.pid, pos: p.eye().into(), radius: GASP_NOISE };
            sim.noise.push(e);
        }
        // Clients report loudness only when it changes, so a steady scream has to be repeated here.
        if sim.tick.is_multiple_of(REPEAT) {
            speak(sim, i);
            toys::broadcast(sim, i);
        }
    }
}

pub fn speak(sim: &mut Sim, i: usize) {
    let p = &sim.players[i];
    if !p.connected || p.dead || p.voice_level <= VOICE_NOISE_MIN || p.holding() {
        return;
    }
    let (tick, kind, from) = (sim.tick, NoiseKind::Voice, p.m.pos);
    let (radius, on) = (p.voice_level as f32 / 255.0 * LOUDEST, !p.radio_off);
    let (pid, level) = (p.pid, p.voice_level);
    sim.noise.push(NoiseEvent { tick, kind, source: pid, pos: p.eye().into(), radius });
    if level >= SCREAM {
        blame::note(sim, Stamp::Screamed, pid, 0, from, level as f32 / 255.0);
    }
    if !on {
        return;
    }
    // Open channel: a voice in your pocket is as good as your own.
    for k in 0..sim.players.len() {
        let q = &mut sim.players[k];
        if k != i && q.connected && q.alive() && !q.radio_off && q.leak_cd <= 0.0 && (q.m.pos - from).length() > RADIO_FROM {
            q.leak_cd = LEAK_EVERY;
            let e = NoiseEvent { tick, kind, source: q.pid, pos: q.eye().into(), radius: radius * LEAK };
            sim.noise.push(e);
        }
    }
}

/// The dead have one thing left: the lamp nearest to somebody who still lives. It makes no sound, and nothing that hunts looks up.
pub fn lamp_ping(sim: &mut Sim, i: usize, target: u32) -> bool {
    let p = &sim.players[i];
    if !p.dead || !p.connected || p.ping_cd > 0.0 {
        return false;
    }
    let Some(at) = sim.players.iter().find(|q| q.pid == target && q.connected && q.alive()).map(|q| q.m.pos) else { return false };
    // The lamps in the ceilings are the client's: it takes the one nearest to this. Poles and floodlights are ours.
    let ours = sim.data.cameras.iter().map(|c| Vector::from(c.p)).chain(sim.breakables.iter().zip(&sim.data.breakables).filter(|(b, _)| b.kind == BreakableKind::Floodlight && b.on && b.hp > 0.0).map(|(_, d)| Vector::from(d.p) + Vector::Y * 3.0));
    let lamp = ours.filter(|l| dist2(*l, at) < LAMP_REACH).min_by(|a, b| dist2(*a, at).total_cmp(&dist2(*b, at))).unwrap_or(at + Vector::Y * 2.2);
    let source = p.pid;
    sim.players[i].ping_cd = crate::tune::get(crate::tune::T::PingCooldown);
    sim.events.push(GameEvent::LampFlicker { source, target, p: lamp.into(), seconds: LAMP_PING_SEC });
    true
}
/// A lamp further than this from them would mean nothing.
const LAMP_REACH: f32 = 10.0;
