//! The three moments worth watching again. A client keeps the last twelve seconds by itself; this says which to put aside.
use crate::blame;
use crate::constants::TICK_HZ;
use crate::protocol::{EnemyKind, GameEvent, InteractKind};
use crate::sim::Sim;

/// Seconds before and after the moment.
const BEFORE: f32 = 7.0;
const AFTER: f32 = 2.5;
pub const SLOTS: usize = 3;
/// Two moments of the same person this close are one.
const APART: f32 = 12.0;

#[derive(Debug, Clone, Copy)]
struct Moment {
    clock: u64,
    score: f32,
    subject: u32,
    reason: &'static str,
    stamp: &'static str,
    by: u32,
    level: f32,
}

#[derive(Debug, Default)]
pub struct Highlights {
    kept: Vec<Moment>,
    pending: Option<Moment>,
}

const fn ticks(s: f32) -> u64 {
    (s * TICK_HZ as f32) as u64
}

impl Highlights {
    pub fn reset(&mut self) {
        *self = Self::default();
    }

    /// `clock` is what snapshots are numbered with. Reads this tick's events and may add one of its own.
    pub fn tick(&mut self, sim: &mut Sim, clock: u64) {
        let mut best: Option<(f32, u32, &'static str)> = None;
        for e in &sim.events {
            let m = match e {
                GameEvent::PlayerDowned { target, .. } => (50.0, *target, "death"),
                GameEvent::LimbSever { target, .. } => (62.0, *target, "limb"),
                GameEvent::Grab { target, drag, .. } => (if *drag { 72.0 } else { 45.0 }, *target, "grab"),
                GameEvent::Eject { target, .. } => (58.0, *target, "crash"),
                GameEvent::Npc { what: "torn", by, .. } => (80.0, *by, "guest"),
                GameEvent::Npc { what: "turns", .. } => (78.0, 0, "guest"),
                GameEvent::EnemyDied { enemy: EnemyKind::Matriarch | EnemyKind::Abomination, by, .. } => (90.0, *by, "boss"),
                GameEvent::FeedCut { target, .. } => (30.0, *target, "fear"),
                GameEvent::Interact { what: InteractKind::Locker, key, by, .. } if key == "found" => (66.0, *by, "fear"),
                _ => continue,
            };
            if best.is_none_or(|b| m.0 > b.0) {
                best = Some(m);
            }
        }
        if let Some((score, subject, reason)) = best {
            // Whoever is watched has to be somebody.
            let known = sim.players.iter().any(|p| p.pid == subject);
            let subject = if known { subject } else { sim.players.iter().find(|p| p.connected).map_or(0, |p| p.pid) };
            let c = blame::verdict(sim, subject);
            // A moment with a culprit is worth more than one without.
            let score = score + if c.stamp == blame::Stamp::ActOfGod { 0.0 } else { 15.0 };
            if self.pending.is_none_or(|p| score > p.score) {
                self.pending = Some(Moment { clock, score, subject, reason, stamp: c.stamp.key(), by: c.by, level: c.level });
            }
        }
        let Some(m) = self.pending.filter(|m| clock >= m.clock + ticks(AFTER)) else { return };
        self.pending = None;
        let slot = if let Some(k) = self.kept.iter().position(|o| o.subject == m.subject && m.clock < o.clock + ticks(APART)) {
            k
        } else if self.kept.len() < SLOTS {
            self.kept.push(Moment { score: 0.0, ..m });
            self.kept.len() - 1
        } else {
            (0..SLOTS).min_by(|a, b| self.kept[*a].score.total_cmp(&self.kept[*b].score)).unwrap()
        };
        if m.score <= self.kept[slot].score {
            return;
        }
        self.kept[slot] = m;
        let from = m.clock.saturating_sub(ticks(BEFORE));
        sim.events.push(GameEvent::Highlight { slot: slot as u8, tick_from: from, tick_to: clock, subject: m.subject, reason: m.reason, stamp: m.stamp, by: m.by, level: m.level });
    }
}
