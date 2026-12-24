//! Non-lethal scares: when a player's guard is down, and never twice within half a minute. The server only says who, what and when;
//! what is seen and heard is the client's (`horror/scares`).
use std::collections::{HashMap, VecDeque};

use crate::tune::{self, T};
use crate::enemies::{EnemySystem, dist2};
use crate::protocol::{ArchetypeId as A, GameEvent, InteractKind, ScareWindow as W};
use crate::sim::Sim;

/// After enough quiet, on average this much later.
const DRIFT: f32 = 14.0;
/// After a chase, a wound or a shot nobody is startled by a drawing for this long.
const BUSY: f32 = 3.0;
const NEAR: f32 = 10.0;
/// Yaw samples in half a second, and the turn that counts.
const TURN: (usize, f32) = (15, 135.0 * std::f32::consts::PI / 180.0);
const DARK: f32 = 0.25;

#[derive(Debug, Default)]
struct Guard {
    cd: f32,
    /// Seconds since a shot, a wound or a chase.
    quiet: f32,
    hp: f32,
    screen: bool,
    busy: bool,
    peek: bool,
    yaw: VecDeque<f32>,
    turn_cd: f32,
    map: bool,
    /// Rolled and won: which window, and seconds until it lands.
    due: Option<(W, f32)>,
}

#[derive(Debug, Default)]
pub struct Scares {
    who: HashMap<u32, Guard>,
}

/// Which of tonight's fits the moment. With none that does, any of them.
fn fitting(sim: &mut Sim, pool: &[A], window: W) -> A {
    let like: &[A] = match window {
        W::CctvExit => &[A::FrameSkip, A::Hollow],
        W::MapClose => &[A::Hollow, A::FrameSkip],
        W::QuietDoorOpen => &[A::Confessor, A::Warden],
        W::CabinetPeek => &[A::Spindle, A::Warden],
        W::MidReloadOrJam => &[A::Seamstress, A::Confessor],
        W::DarkTurnaround => &[A::Spindle, A::Hollow],
        W::QuietDrift | W::ColdOpenSting => &[],
    };
    like.iter().copied().find(|a| pool.contains(a)).unwrap_or_else(|| pool[(sim.rng.next_u64() % pool.len() as u64) as usize])
}

pub fn send(sim: &mut Sim, target: u32, archetype: A, window: W) {
    let seed = sim.rng.next_u64() as u32;
    sim.events.push(GameEvent::ScareCue { target, archetype, non_lethal: true, window, seed });
}

impl Scares {
    pub fn map_closed(&mut self, pid: u32) {
        if let Some(g) = self.who.get_mut(&pid) {
            g.map = true;
        }
    }

    /// Before the events of this tick go out: it reads the doors in them.
    pub fn tick(&mut self, sim: &mut Sim, enemies: &EnemySystem, pool: &[A], keen: f32, dt: f32) {
        if pool.is_empty() {
            return;
        }
        let doors: Vec<u32> = sim.events.iter().filter_map(|e| match e {
            GameEvent::Interact { what: InteractKind::Door, key, by, .. } if key == "open" => Some(*by),
            _ => None,
        }).collect();
        for i in 0..sim.players.len() {
            let p = &sim.players[i];
            let pid = p.pid;
            let g = match self.who.entry(pid) {
                std::collections::hash_map::Entry::Occupied(g) => g.into_mut(),
                std::collections::hash_map::Entry::Vacant(v) => {
                    let cd = tune::between(&mut sim.rng, T::ScareMin, T::ScareMax);
                    v.insert(Guard { cd, hp: p.hp, ..Default::default() })
                }
            };
            g.cd -= dt;
            g.turn_cd -= dt;
            let chased = enemies.list.iter().any(|e| e.target == pid && e.hunting() && dist2(e.pos, p.m.pos) < NEAR);
            g.quiet = if chased || p.hp < g.hp || p.last_shot < dt * 2.0 { 0.0 } else { g.quiet + dt };
            g.hp = p.hp;
            g.yaw.push_back(p.m.yaw);
            if g.yaw.len() > TURN.0 {
                g.yaw.pop_front();
            }
            let turned = (p.m.yaw - g.yaw[0] + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI;
            let (screen, busy, peek) = (p.cctv != [0; 2], p.jammed || p.reload_t > 0.0, p.locker != 0 && p.input.ads);
            let left = std::mem::replace(&mut g.screen, screen) && !screen;
            let began = !std::mem::replace(&mut g.busy, busy) && busy;
            let peeked = !std::mem::replace(&mut g.peek, peek) && peek;
            let map = std::mem::take(&mut g.map);
            if !p.connected || !p.alive() || p.grabbed_by != 0 {
                g.due = None;
                continue;
            }
            if let Some((window, t)) = &mut g.due {
                *t -= dt;
                if *t <= 0.0 {
                    let window = *window;
                    g.due = None;
                    g.cd = tune::between(&mut sim.rng, T::ScareMin, T::ScareMax);
                    let archetype = fitting(sim, pool, window);
                    send(sim, pid, archetype, window);
                }
                continue;
            }
            if g.cd > 0.0 || chased {
                continue;
            }
            let calm = g.quiet > BUSY;
            // What happened, how often it is answered, and the latest it may land.
            let (window, chance, within) = if left && calm {
                (W::CctvExit, 0.25, 0.8)
            } else if map && calm {
                (W::MapClose, 0.20, 0.6)
            } else if peeked {
                (W::CabinetPeek, 0.30, 0.5)
            } else if doors.contains(&pid) && calm {
                (W::QuietDoorOpen, 0.30, 0.5)
            } else if began {
                (W::MidReloadOrJam, 0.35, 1.0)
            } else if turned.abs() > TURN.1 && g.turn_cd <= 0.0 && calm && p.torch.beam < DARK {
                g.turn_cd = 3.0;
                (W::DarkTurnaround, 0.25, 0.1)
            } else if g.quiet > tune::get(T::ScareQuiet) {
                (W::QuietDrift, dt / DRIFT, 0.1)
            } else {
                continue;
            };
            if sim.rng.f() < chance * keen * tune::get(T::ScareChance) {
                g.due = Some((window, sim.rng.range(0.05, within)));
            }
        }
    }
}
