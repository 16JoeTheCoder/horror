//! Everything audible to v0.2 monsters goes through here: gunshots, melee and loud voices.

use crate::protocol::ZoneInit;
use crate::zones;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoiseKind {
    Gunshot,
    Melee,
    Voice,
    Door,
    Engine,
    Horn,
    /// A body hitting the ground.
    Fall,
    /// Jaws closing.
    Trap,
    /// A fist on a jammed slide.
    Jam,
    /// Crank or fist on a torch.
    Torch,
    /// Shoes, and somebody out of breath (`steps.rs`). Nothing runs away from those.
    Step,
    /// Toys, cans, a tape: loud, and nobody in particular.
    Clatter,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NoiseEvent {
    pub tick: u64,
    pub kind: NoiseKind,
    /// Public player id (`pid`) of the source.
    pub source: u32,
    pub pos: [f32; 3],
    /// Audible radius in metres.
    pub radius: f32,
}

/// Bounded per-room queue. Producers `push` during a tick, `EnemySystem::tick` reads
/// `recent()`; events expire after `TTL_TICKS`.
#[derive(Debug, Default)]
pub struct NoiseEventBus {
    events: std::collections::VecDeque<NoiseEvent>,
    /// Share of every new noise's radius that thunder swallows right now, 0..1.
    pub mask: f32,
    /// Places that keep part of every noise to themselves. Set once per map.
    pub zones: Vec<ZoneInit>,
}

impl NoiseEventBus {
    pub const TTL_TICKS: u64 = 30;
    pub const CAPACITY: usize = 256;

    pub fn push(&mut self, mut e: NoiseEvent) {
        let kept = zones::at(&self.zones, e.pos.into()).map_or(0.0, |z| z.mask);
        e.radius *= (1.0 - self.mask) * (1.0 - kept);
        if self.events.len() == Self::CAPACITY {
            self.events.pop_front();
        }
        self.events.push_back(e);
    }

    pub fn expire(&mut self, now: u64) {
        while self.events.front().is_some_and(|e| e.tick + Self::TTL_TICKS < now) {
            self.events.pop_front();
        }
    }

    pub fn recent(&self) -> impl Iterator<Item = &NoiseEvent> {
        self.events.iter()
    }

    /// Loudest event audible at `pos`, scored by how deep inside its radius the listener is.
    pub fn loudest_at(&self, pos: [f32; 3]) -> Option<&NoiseEvent> {
        let depth = |e: &NoiseEvent| {
            let d: f32 = (0..3).map(|i| (e.pos[i] - pos[i]).powi(2)).sum::<f32>().sqrt();
            1.0 - d / e.radius.max(0.01)
        };
        self.events.iter().filter(|e| depth(e) > 0.0).max_by(|a, b| depth(a).total_cmp(&depth(b)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expires_and_ranks_by_audibility() {
        let mut bus = NoiseEventBus::default();
        let e = |tick, radius, x| NoiseEvent { tick, kind: NoiseKind::Gunshot, source: 1, pos: [x, 0.0, 0.0], radius };
        bus.push(e(0, 8.0, 0.0));
        bus.push(e(5, 45.0, 10.0));
        assert_eq!(bus.loudest_at([9.0, 0.0, 0.0]).unwrap().radius, 45.0);
        assert!(bus.loudest_at([90.0, 0.0, 0.0]).is_none());
        bus.expire(NoiseEventBus::TTL_TICKS + 1);
        assert_eq!(bus.recent().count(), 1);
    }
}
