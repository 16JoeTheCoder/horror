//! The Extra: ten times a second every living player's path is written down, and a disguised Mimic
//! walks it again `EXTRA_DELAY_SEC` later. It never sees or copies live movement.
use std::collections::{HashMap, VecDeque};

use rapier3d::prelude::Vector;

use crate::constants::*;
use crate::sim::Sim;

/// One point per this many ticks: 10 Hz.
const STEP: u64 = 3;
pub const DELAY: u64 = EXTRA_DELAY_SEC as u64 * TICK_HZ as u64;

#[derive(Debug, Clone, Copy)]
struct Point {
    tick: u64,
    pos: Vector,
    yaw: f32,
}

#[derive(Default)]
pub struct Trails(HashMap<u32, VecDeque<Point>>);

impl Trails {
    pub fn record(&mut self, sim: &Sim) {
        if !sim.tick.is_multiple_of(STEP) {
            return;
        }
        self.0.retain(|pid, _| sim.players.iter().any(|p| p.pid == *pid));
        for p in sim.players.iter().filter(|p| p.connected && p.alive()) {
            let t = self.0.entry(p.pid).or_default();
            t.push_back(Point { tick: sim.tick, pos: p.m.pos, yaw: p.m.yaw });
            while t.front().is_some_and(|f| f.tick + DELAY + 2 * STEP < sim.tick) {
                t.pop_front();
            }
        }
    }

    /// Where `pid` stood 60 s ago. None before that, and across a death, a disconnect or a teleport.
    pub fn replay(&self, pid: u32, now: u64) -> Option<(Vector, f32)> {
        let (t, at) = (self.0.get(&pid)?, now.checked_sub(DELAY)?);
        let i = t.iter().position(|p| p.tick > at)?;
        let (a, b) = (t.get(i.checked_sub(1)?)?, &t[i]);
        if b.tick - a.tick > STEP || (b.pos - a.pos).length() > 1.5 {
            return None;
        }
        let k = (at - a.tick) as f32 / (b.tick - a.tick) as f32;
        Some((a.pos + (b.pos - a.pos) * k, turn(a.yaw, b.yaw, k)))
    }
}

/// Shortest-way angle blend.
pub fn turn(a: f32, b: f32, k: f32) -> f32 {
    use std::f32::consts::{PI, TAU};
    a + ((b - a + PI).rem_euclid(TAU) - PI) * k
}
