//! Named places with a sound of their own. The client blends fog, grade and echo between them; here a zone swallows a share
//! of every noise made inside it, the way thunder does for the whole map.
use rapier3d::prelude::Vector;

use crate::protocol::ZoneInit;

impl ZoneInit {
    pub fn contains(&self, at: Vector) -> bool {
        let (x, z) = (at.x - self.p[0], at.z - self.p[2]);
        let (sin, cos) = self.yaw.sin_cos();
        (x * cos - z * sin).abs() <= self.half[0] && (x * sin + z * cos).abs() <= self.half[2] && (at.y - self.p[1]).abs() <= self.half[1]
    }
}

/// The smallest zone around a point: a cave inside a hill inside a forest is a cave.
pub fn at(zones: &[ZoneInit], p: Vector) -> Option<&ZoneInit> {
    let size = |z: &ZoneInit| z.half[0] * z.half[1] * z.half[2];
    zones.iter().filter(|z| z.contains(p)).min_by(|a, b| size(a).total_cmp(&size(b)))
}
