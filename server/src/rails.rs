//! The mine trolley: one number along a line and its speed. Hands push it, slopes pull it, and it stops for nobody. It
//! carries a fuse core, so that whoever pushes has a gun hand again. It has no body of its own: slow, you walk beside it;
//! fast, it throws you aside.
use rapier3d::prelude::Vector;

use crate::combat;
use crate::enemies::{EnemySystem, Hit, dist2, huntable};
use crate::noise::NoiseKind;
use crate::protocol::{GameEvent, TrolleySnap};
use crate::sim::Sim;

pub const REACH: f32 = 1.5;
const PUSH: f32 = 3.2;
/// As fast as hands get it: the pace of somebody who walks along.
const HANDS: f32 = 3.9;
const DRAG: f32 = 0.35;
const TOP: f32 = 11.0;
/// From here on it knocks people down.
pub const HARD: f32 = 4.0;
const HALF: f32 = 1.0;

#[derive(Debug, Clone)]
pub struct Trolley {
    pub id: u32,
    /// Metres along the line, and metres per second.
    pub s: f32,
    pub v: f32,
    pub core: u32,
    pub line: usize,
    rumble: f32,
    /// Who was hit, and until when they are not hit again.
    hit: Vec<(u32, f32)>,
}

pub fn length(line: &[[f32; 3]]) -> f32 {
    line.windows(2).map(|a| (Vector::from(a[1]) - Vector::from(a[0])).length()).sum()
}

/// Place, direction, and rise per metre at a distance along the line.
pub fn at(line: &[[f32; 3]], s: f32) -> (Vector, Vector) {
    let mut left = s.max(0.0);
    for (k, a) in line.windows(2).enumerate() {
        let (p, q) = (Vector::from(a[0]), Vector::from(a[1]));
        let len = (q - p).length();
        if left <= len || k + 2 == line.len() {
            return (p + (q - p) * (left / len).min(1.0), (q - p) / len);
        }
        left -= len;
    }
    (line[0].into(), Vector::Z)
}

pub fn place(sim: &mut Sim) {
    sim.trolleys = (0..sim.data.rails.len()).map(|line| Trolley { id: line as u32 + 1, s: HALF, v: 0.0, core: 0, line, rumble: 0.0, hit: vec![] }).collect();
}

pub fn snaps(sim: &Sim) -> Vec<TrolleySnap> {
    sim.trolleys
        .iter()
        .map(|t| {
            let (p, d) = at(&sim.data.rails[t.line], t.s);
            TrolleySnap { id: t.id, p: p.into(), yaw: d.x.atan2(d.z), pitch: d.y.asin(), v: t.v, core: t.core != 0 }
        })
        .collect()
}

pub fn step(sim: &mut Sim, enemies: &EnemySystem, dt: f32) {
    for k in 0..sim.trolleys.len() {
        let mut t = sim.trolleys[k].clone();
        let data = sim.data.clone();
        let line = &data.rails[t.line];
        let (p, d) = at(line, t.s);
        let mut a = -9.8 * d.y;
        // Hands: behind it or beside it, walking the way it should go. Not from in front.
        for q in sim.players.iter().filter(|q| huntable(q) && !q.held() && (q.m.pos - p).length() < REACH + HALF * 0.5) {
            let along = (p - q.m.pos).dot(d);
            // What they want counts, not whether something is in their way.
            let (sin, cos) = q.m.yaw.sin_cos();
            let (mx, mz) = (q.input.move_x, q.input.move_z);
            let walk = ((-cos * mx + sin * mz) * d.x + (sin * mx + cos * mz) * d.z) * 4.0;
            if along * walk.signum() > -1.1 && walk.abs() > 0.8 && t.v * walk.signum() < HANDS {
                a += PUSH * walk.signum();
            }
        }
        let drag = DRAG + 0.06 * t.v.abs();
        t.v += a * dt;
        t.v = if t.v.abs() < drag * dt && a.abs() < DRAG { 0.0 } else { (t.v - t.v.signum() * drag * dt).clamp(-TOP, TOP) };
        t.s += t.v * dt;
        let end = length(line) - HALF;
        if t.s < HALF || t.s > end {
            t.s = t.s.clamp(HALF, end);
            if t.v.abs() > 1.0 {
                combat::make_noise(sim, NoiseKind::Trap, 0, p, 18.0);
                sim.events.push(GameEvent::TrolleyHit { id: t.id, target: 0, p: p.into(), v: t.v.abs() });
            }
            t.v = 0.0;
        }
        t.hit.iter_mut().for_each(|h| h.1 -= dt);
        t.hit.retain(|h| h.1 > 0.0);
        let (p, _) = at(line, t.s);
        if t.v.abs() > HARD {
            let force = t.v.abs() / HARD;
            for i in 0..sim.players.len() {
                let q = &sim.players[i];
                if !q.connected || q.dead || q.held() || dist2(q.m.pos, p) > 1.05 || (q.m.pos.y - p.y).abs() > 1.2 || t.hit.iter().any(|h| h.0 == q.pid) {
                    continue;
                }
                let pid = q.pid;
                t.hit.push((pid, 1.5));
                let dir = (d * t.v.signum() + Vector::new(q.m.pos.x - p.x, 0.0, q.m.pos.z - p.z).normalize_or_zero()).normalize_or_zero();
                let at = q.center();
                combat::damage(sim, i, 0, 0, 35.0 * force, at, dir, 5.0, 3.0);
                sim.events.push(GameEvent::TrolleyHit { id: t.id, target: pid, p: at.into(), v: t.v.abs() });
            }
            for e in enemies.list.iter().filter(|e| e.hp > 0.0 && dist2(e.pos, p) < 0.9 + e.radius() && (e.pos.y - p.y).abs() < 1.2) {
                if t.hit.iter().any(|h| h.0 == e.id) {
                    continue;
                }
                t.hit.push((e.id, 1.0));
                sim.enemy_hits.push(Hit { id: e.id, by: 0, weapon: 0, dmg: 60.0 * force, at: e.pos + Vector::Y * 0.6, dir: d * t.v.signum(), knock: 7.0 });
            }
        }
        t.rumble -= t.v.abs() * dt;
        if t.rumble <= 0.0 && t.v.abs() > 0.5 {
            t.rumble = 2.0;
            let by = sim.players.iter().find(|q| huntable(q) && (q.m.pos - p).length() < 4.0).map_or(0, |q| q.pid);
            combat::make_noise(sim, NoiseKind::Engine, by, p, 6.0 + 2.5 * t.v.abs());
        }
        sim.trolleys[k] = t;
    }
}
