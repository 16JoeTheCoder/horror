//! Process health for the VPS budget gate: simulation tick percentiles and resident memory.
//! Lock-free, about 1 KB, and cheap enough to stay on in production.
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering::Relaxed};
use std::time::Duration;

const BUCKETS: usize = 256;
const US_PER_BUCKET: u64 = 125;

/// Histogram of room tick times, 0.125 ms per bucket up to 32 ms; the last bucket holds the rest.
pub struct TickStats {
    buckets: [AtomicU32; BUCKETS],
    count: AtomicU64,
    max_us: AtomicU64,
}

pub static TICKS: TickStats = TickStats::new();

impl TickStats {
    pub const fn new() -> Self {
        TickStats { buckets: [const { AtomicU32::new(0) }; BUCKETS], count: AtomicU64::new(0), max_us: AtomicU64::new(0) }
    }

    pub fn record(&self, d: Duration) {
        let us = d.as_micros() as u64;
        self.buckets[((us / US_PER_BUCKET) as usize).min(BUCKETS - 1)].fetch_add(1, Relaxed);
        self.count.fetch_add(1, Relaxed);
        self.max_us.fetch_max(us, Relaxed);
    }

    pub fn count(&self) -> u64 {
        self.count.load(Relaxed)
    }

    pub fn max_ms(&self) -> f64 {
        self.max_us.load(Relaxed) as f64 / 1000.0
    }

    /// Upper edge of the bucket holding quantile `q`, in ms. Past the last bucket it is the true maximum.
    pub fn quantile_ms(&self, q: f64) -> f64 {
        let counts: Vec<u64> = self.buckets.iter().map(|b| b.load(Relaxed) as u64).collect();
        let total: u64 = counts.iter().sum();
        if total == 0 {
            return 0.0;
        }
        let rank = ((total as f64 * q).ceil() as u64).max(1);
        let mut seen = 0;
        for (i, c) in counts.iter().enumerate() {
            seen += c;
            if seen >= rank && i < BUCKETS - 1 {
                return ((i as u64 + 1) * US_PER_BUCKET) as f64 / 1000.0;
            }
        }
        self.max_ms()
    }
}

impl Default for TickStats {
    fn default() -> Self {
        Self::new()
    }
}

/// Resident memory in MB, or 0 where /proc does not exist.
pub fn rss_mb() -> f64 {
    let kb = std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| s.lines().find_map(|l| l.strip_prefix("VmRSS:")?.trim().trim_end_matches(" kB").trim().parse::<f64>().ok()));
    (kb.unwrap_or(0.0) / 1024.0 * 10.0).round() / 10.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quantiles_come_from_the_right_bucket() {
        let t = TickStats::new();
        assert_eq!(t.quantile_ms(0.99), 0.0);
        for _ in 0..98 {
            t.record(Duration::from_micros(300));
        }
        t.record(Duration::from_micros(5_000));
        t.record(Duration::from_millis(90));
        assert_eq!(t.count(), 100);
        assert_eq!(t.quantile_ms(0.5), 0.375);
        assert_eq!(t.quantile_ms(0.99), 5.125);
        assert_eq!(t.quantile_ms(1.0), 90.0);
    }
}
