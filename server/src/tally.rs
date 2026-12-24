//! Who did what in this match, read from its events. Ends up in the debrief and in the profiles.
use std::collections::{BTreeMap, BTreeSet};

use crate::constants::TICK_HZ;
use crate::design::DESIGN;
use crate::protocol::{Award, EnemyKind, GameEvent, Lifetime, PlayerTotals};
use crate::sim::Sim;
use crate::store::{self, Profile};

/// More saved clips than this in one match are not counted.
const CLIPS: u32 = 20;

#[derive(Debug, Default)]
pub struct Tally {
    of: BTreeMap<u32, (PlayerTotals, u32, u64)>,
    /// Monsters that have used somebody's voice.
    liars: BTreeSet<u32>,
    /// They stayed after six: this one counts twice.
    pub overtime: bool,
}

impl Tally {
    fn at(&mut self, pid: u32) -> &mut PlayerTotals {
        let t = &mut self.of.entry(pid).or_default().0;
        t.player_id = pid;
        t
    }
    fn badge(&mut self, pid: u32, bit: u32) {
        self.at(pid);
        self.of.get_mut(&pid).unwrap().1 |= bit;
    }

    /// Once per playing tick, before the events go out.
    pub fn tick(&mut self, sim: &Sim) {
        for p in sim.players.iter().filter(|p| p.connected) {
            let t = self.at(p.pid);
            t.loudest = t.loudest.max(p.voice_level);
            self.of.get_mut(&p.pid).unwrap().2 += 1;
        }
        let known = |pid: u32| sim.players.iter().any(|p| p.pid == pid);
        for e in &sim.events {
            match e {
                GameEvent::EnemyDied { by, enemy, .. } => {
                    if known(*by) {
                        self.at(*by).kills += 1;
                    }
                    let bit = match enemy {
                        EnemyKind::Matriarch => store::MATRIARCH,
                        EnemyKind::Abomination => store::ABOMINATION,
                        _ => continue,
                    };
                    for p in sim.players.iter().filter(|p| p.connected) {
                        self.badge(p.pid, bit);
                    }
                }
                GameEvent::EnemyHit { by, dmg, .. } if known(*by) => self.at(*by).dmg += dmg,
                GameEvent::HitImpulse { target, by, dmg, .. } if known(*by) && by != target => self.at(*by).ff_dmg += dmg,
                GameEvent::PlayerDowned { target, .. } => self.at(*target).downs += 1,
                GameEvent::PlayerDied { target } => self.at(*target).deaths += 1,
                GameEvent::PlayerRevived { by, .. } if known(*by) => self.at(*by).revives += 1,
                GameEvent::JamClick { by } => self.at(*by).jams += 1,
                GameEvent::LimbSever { target, .. } => self.at(*target).limbs_lost += 1,
                GameEvent::StructureBuilt { by, .. } if known(*by) => self.at(*by).built += 1,
                GameEvent::MimicBroadcast { monster_id, .. } => drop(self.liars.insert(*monster_id)),
                // It called, and somebody came close enough to be hit.
                GameEvent::EnemyAttack { id, target, .. } if self.liars.contains(id) && known(*target) => self.badge(*target, store::FOOLED),
                _ => {}
            }
        }
    }
    pub fn clip(&mut self, pid: u32) {
        let t = self.at(pid);
        t.clips = (t.clips + 1).min(CLIPS);
    }

    pub fn totals(&self) -> Vec<PlayerTotals> {
        self.of.values().map(|t| t.0.clone()).collect()
    }

    /// The best of each kind. Nobody gets one for nothing.
    pub fn awards(&self) -> Vec<Award> {
        let value = |t: &PlayerTotals, key: &str| match key {
            "jams" => t.jams as f32,
            "ff_dmg" => t.ff_dmg,
            "loudest" => t.loudest as f32 / 255.0,
            "revives" => t.revives as f32,
            "kills" => t.kills as f32,
            "limbs_lost" => t.limbs_lost as f32,
            _ => 0.0,
        };
        DESIGN
            .awards
            .iter()
            .filter_map(|a| {
                let best = self.of.values().max_by(|x, y| value(&x.0, &a.key).total_cmp(&value(&y.0, &a.key)))?;
                let v = value(&best.0, &a.key);
                (v > 0.0).then(|| Award { key: a.key.clone(), title: a.title.clone(), player_id: best.0.player_id, value: v })
            })
            .collect()
    }

    /// Takes one player's share out, ready for the store. `end`: won, and the badge for it.
    pub fn take(&mut self, pid: u32, night: u32, end: Option<(bool, u32)>) -> Option<Profile> {
        let (t, badges, ticks) = self.of.remove(&pid)?;
        let won = end.is_some_and(|e| e.0);
        let stats = Lifetime {
            matches: end.is_some() as u32,
            wins: won as u32 * if self.overtime { 2 } else { 1 },
            kills: t.kills,
            deaths: t.deaths,
            revives: t.revives,
            jams: t.jams,
            clips: t.clips,
            best_night: night,
            playtime: (ticks / TICK_HZ as u64) as u32,
        };
        Some(Profile { stats, badges: badges | end.filter(|e| e.0).map_or(0, |e| e.1) })
    }
}
