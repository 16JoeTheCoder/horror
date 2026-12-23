//! Quiet dread, one mind per player: silence builds fear, and fear in silence buys at most one small scare
//! every minute and a half. The server decides when and for whom; `audio/Dread.ts` decides how it sounds.
use std::collections::BTreeMap;

use crate::design::DESIGN;
use crate::enemies::{EnemySystem, dist2, huntable};
use crate::noise::NoiseKind;
use crate::protocol::GameEvent;
use crate::sim::Sim;

/// A hunting monster or a gunshot nearer than this ends the quiet.
const LOUD_DIST: f32 = 24.0;
/// Nobody is alone in the dark beside a fire.
const FIRE: f32 = 11.0;
/// Seconds of quiet before it begins to weigh on anybody, and until it weighs its most.
const WEIGH: [f32; 2] = [10.0, 60.0];
/// Fear cannot fall below this while the world holds its breath, or the pocket would end in nothing.
const HUSH: f32 = 0.52;
/// Share of the weight that company takes off.
const COMPANY: f32 = 0.35;
/// Chance per second that something happens once it may.
const PULL: f32 = 0.14;
/// Metres per second that count as walking and as standing, and the seconds of walking before a stop is a stop.
const WALK: [f32; 2] = [1.4, 0.3];
const STRIDE: f32 = 1.5;
/// How often a stop is answered. More, and people would learn to expect it.
const STEPS: f32 = 0.3;

#[derive(Debug, Clone, Copy, Default)]
struct Mind {
    quiet: f32,
    lock: f32,
    /// Seconds left of a silence pocket.
    pocket: Option<f32>,
    /// The pocket came from the dev action: daylight, fire and a sleeping director do not end it.
    forced: bool,
    walked: f32,
}

#[derive(Debug, Default)]
pub struct Dread(BTreeMap<u32, Mind>);

impl Dread {
    /// `dark` is false by day and whenever the director is off. True = the lights should go out with the scare.
    pub fn tick(&mut self, sim: &mut Sim, enemies: &EnemySystem, dark: bool, dt: f32) -> bool {
        let d = &DESIGN.dread;
        let mut lights = false;
        self.0.retain(|pid, _| sim.players.iter().any(|p| p.pid == *pid));
        for i in 0..sim.players.len() {
            let p = &sim.players[i];
            let (pid, at) = (p.pid, p.m.pos);
            let alone = !sim.players.iter().any(|q| q.pid != pid && huntable(q) && dist2(q.m.pos, at) < DESIGN.director.isolation_dist);
            let loud = p.hurt_t > 0.0
                || enemies.hunting(at, LOUD_DIST)
                || sim.noise.recent().any(|n| n.kind == NoiseKind::Gunshot && dist2(n.pos.into(), at) < LOUD_DIST);
            let warm = sim.memory.fire_low <= 0.0 && sim.data.landmarks.iter().any(|l| l.key == "campfire" && dist2(l.p.into(), at) < FIRE);
            let speed = p.m.vel.x.hypot(p.m.vel.z);
            let (fear, held) = (p.fear, p.held());
            let m = self.0.entry(pid).or_default();
            m.lock = (m.lock - dt).max(0.0);
            if !huntable(p) || loud || (!dark || warm) && !(m.forced && m.pocket.is_some()) {
                m.quiet = 0.0;
                m.walked = 0.0;
                // The real thing came first.
                if m.pocket.take().is_some() {
                    sim.events.push(GameEvent::Silence { target: pid, seconds: 0.0 });
                }
            } else {
                m.quiet += dt;
                let stopped = m.walked > STRIDE && speed < WALK[1];
                m.walked = if speed > WALK[0] { m.walked + dt } else if speed < WALK[1] { 0.0 } else { m.walked };
                let mut cue = None;
                if let Some(left) = &mut m.pocket {
                    *left -= dt;
                    if *left <= 0.0 {
                        (m.pocket, m.forced) = (None, false);
                        cue = Some(pick(sim, at));
                        lights |= sim.rng.f() < d.lights_chance;
                    }
                } else if m.quiet >= d.quiet_sec && m.lock <= 0.0 && fear > d.fear_min {
                    if alone && stopped && !held && sim.rng.f() < STEPS {
                        cue = Some("steps");
                    } else if sim.rng.f() < PULL * dt {
                        if sim.rng.f() < d.pocket_chance {
                            let seconds = sim.rng.range(d.pocket_sec[0], d.pocket_sec[1]);
                            (m.pocket, m.forced) = (Some(seconds), false);
                            sim.events.push(GameEvent::Silence { target: pid, seconds });
                        } else {
                            cue = Some(pick(sim, at));
                        }
                    }
                }
                if let Some(what) = cue {
                    let side = if sim.rng.f() < 0.5 { -1 } else { 1 };
                    sim.events.push(GameEvent::Scare { target: pid, what, side });
                    m.lock = sim.rng.range(d.lock_sec[0], d.lock_sec[1]);
                    m.quiet = 0.0;
                }
            }
            let weight = ((m.quiet - WEIGH[0]) / (WEIGH[1] - WEIGH[0])).clamp(0.0, 1.0) * if alone { 1.0 } else { 1.0 - COMPANY };
            let hush = if m.pocket.is_some() { HUSH } else { 0.0 };
            (sim.players[i].dread, sim.players[i].hush) = (weight * d.quiet_add, hush);
        }
        lights
    }

    /// Dev action: a short pocket right now, whatever the rules say.
    pub fn force(&mut self, sim: &mut Sim, pid: u32, seconds: f32) {
        let m = self.0.entry(pid).or_default();
        (m.pocket, m.forced) = (Some(seconds), true);
        sim.events.push(GameEvent::Silence { target: pid, seconds });
    }

    /// A new stage: nobody remembers the last one, but nobody is scared twice in a row across it either.
    pub fn reset(&mut self) {
        for m in self.0.values_mut() {
            *m = Mind { lock: m.lock, ..Default::default() };
        }
    }
}

/// Something knocks only where there is something to knock on.
fn pick(sim: &mut Sim, at: rapier3d::prelude::Vector) -> &'static str {
    let near = |p: [f32; 3]| dist2(p.into(), at) < 9.0;
    let hard = sim.data.breakables.iter().any(|b| near(b.p)) || sim.structures.iter().any(|s| dist2(s.p, at) < 9.0);
    let all: &[&'static str] = if hard { &["knock", "knock", "twig", "breath", "whisper"] } else { &["twig", "twig", "breath", "whisper", "whisper"] };
    all[(sim.rng.next_u64() % all.len() as u64) as usize]
}
