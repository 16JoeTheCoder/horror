//! Shaping the ground after the hills: level pads, basins, and passages cut into it with walls and roofs. Monsters walk on
//! the height of the terrain, so a crypt is a covered cut, never a second floor. What covers it is a mound nobody climbs.
use crate::protocol::{IndoorInit, ZoneInit, ZoneKind};
use crate::world::{WorldData, q, smoothstep};

/// Points [x, floor, z] in a row, everything within `r` of them brought to that height, blending back over `blend`.
pub struct Cut<'a> {
    pub pts: &'a [[f32; 3]],
    pub r: f32,
    pub blend: f32,
}

/// Distance from the line in plan, and the height of the line there.
pub fn along(pts: &[[f32; 3]], x: f32, z: f32) -> (f32, f32) {
    let one = |a: [f32; 3], b: [f32; 3]| {
        let (dx, dz) = (b[0] - a[0], b[2] - a[2]);
        let t = (((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz).max(1e-6)).clamp(0.0, 1.0);
        ((x - a[0] - dx * t).hypot(z - a[2] - dz * t), a[1] + (b[1] - a[1]) * t)
    };
    if let [p] = pts {
        return one(*p, *p);
    }
    pts.windows(2).map(|s| one(s[0], s[1])).min_by(|a, b| a.0.total_cmp(&b.0)).unwrap()
}

fn each(w: &mut WorldData, f: impl Fn(f32, f32, f32) -> f32) {
    let (n, size) = (w.grid, w.size);
    let at = |i: usize| (i as f32 / (n - 1) as f32 - 0.5) * size;
    for i in 0..n * n {
        w.heights[i] = q(f(at(i % n), at(i / n), w.heights[i]));
    }
}

impl Cut<'_> {
    pub fn apply(&self, w: &mut WorldData) {
        each(w, |x, z, h| {
            let (d, y) = along(self.pts, x, z);
            y + (h - y) * smoothstep(self.r, self.r + self.blend, d)
        });
        self.keep_clear(w);
    }
    fn keep_clear(&self, w: &mut WorldData) {
        for s in self.pts.windows(2) {
            w.open.push([s[0][0], s[0][2], s[1][0], s[1][2], self.r]);
        }
        if let [p] = self.pts {
            w.open.push([p[0], p[2], p[0], p[2], self.r]);
        }
    }
}

/// A way below ground. Level stretches with `roof` are covered; ramps stay open to the sky.
pub struct Passage {
    pub key: &'static str,
    pub kind: ZoneKind,
    pub pts: Vec<[f32; 3]>,
    pub half: f32,
    /// The level of the land it is dug into.
    pub land: f32,
    /// Headroom under the cover.
    pub roof: Option<f32>,
    pub mask: f32,
}

/// Thickness of a passage wall, half.
const WALL: f32 = 0.15;
/// Walls stand this far out of the ground, and covers this far: more than a jump.
const PARAPET: f32 = 0.25;
const MOUND: f32 = 1.75;
/// A shelf over the ditch the grid leaves behind a wall: from the wall outward, half that width, half its thickness.
const SHELF: [f32; 2] = [1.15, 0.06];
/// Length of the pieces a wall is tried in.
const BIT: f32 = 0.5;

/// Cuts them all, then builds the walls. Where two meet, neither has a wall.
pub fn dig(w: &mut WorldData, all: &[Passage]) {
    for p in all {
        let flat: Vec<[f32; 3]> = p.pts.iter().map(|a| [a[0], p.land, a[2]]).collect();
        Cut { pts: &flat, r: p.half + 3.5, blend: 7.0 }.apply(w);
    }
    each(w, |x, z, h| {
        all.iter().fold(h, |low, p| {
            let (d, y) = along(&p.pts, x, z);
            low.min(y + (h - y) * smoothstep(p.half + 0.35, p.half + 1.8, d))
        })
    });
    w.dug.extend(all.iter().map(|p| (p.pts.clone(), p.half)));
    for (k, p) in all.iter().enumerate() {
        let inside = |x: f32, z: f32| all.iter().enumerate().any(|(j, o)| j != k && along(&o.pts, x, z).0 < o.half - 0.05);
        let own = |x: f32, z: f32| along(&p.pts, x, z).0 < p.half - 0.02;
        // Over a covered way it vanishes in the mound. Over an open one it would be a bridge.
        let clear = |x: f32, z: f32| {
            all.iter().all(|o| {
                let covered = |s: &[[f32; 3]]| o.roof.is_some() && s[0][1] == s[1][1];
                along(&o.pts, x, z).0 > o.half + 0.25 || o.pts.windows(2).all(|s| covered(s) || along(s, x, z).0 > o.half + 0.25)
            })
        };
        for s in p.pts.windows(2) {
            let ([ax, ay, az], [bx, by, bz]) = (s[0], s[1]);
            let (dx, dz) = (bx - ax, bz - az);
            let len = dx.hypot(dz);
            let (ux, uz, yaw) = (dx / len, dz / len, dx.atan2(dz));
            let low = ay.min(by) - 0.3;
            // Under a cover the wall ends in it, and never beside it: one flat face outside, no gap inside.
            let (top, lip) = p.roof.filter(|_| ay == by).map_or((p.land + PARAPET, 0.0), |head| (ay + head + 0.1, 0.5 - 2.0 * WALL));
            for side in [-1.0f32, 1.0] {
                let out = (p.half + WALL) * side;
                // A little past both ends, to close the outside of a bend.
                let n = ((len + 2.0 * p.half) / BIT).ceil() as usize;
                let mut from: Option<f32> = None;
                for i in 0..=n {
                    let t = i as f32 * BIT - p.half;
                    let mid = t + BIT * 0.5;
                    let (x, z) = (ax + ux * mid + uz * out, az + uz * mid - ux * out);
                    // Ends that lead into the open are mouths, not bends.
                    let mouth = (mid < 0.0 && ay > p.land - 0.1) || (mid > len && by > p.land - 0.1);
                    let keep = i < n && !inside(x, z) && !own(x, z) && !mouth;
                    match (keep, from) {
                        (true, None) => from = Some(t),
                        (false, Some(a)) => {
                            let m = (a + t) * 0.5;
                            let at = [ax + ux * m + uz * out, (low + top) * 0.5, az + uz * m - ux * out];
                            w.solid_box(at, [WALL, (top - low) * 0.5, (t - a) * 0.5], yaw);
                            from = None;
                        }
                        _ => {}
                    }
                }
                // Without it whoever steps off a wall stands three metres down, where no monster comes and nobody gets out.
                let out = (p.half + 2.0 * WALL + lip + SHELF[0]) * side;
                // Far enough past both ends to meet round the outside of a bend.
                let past = p.half + 2.0 * SHELF[0] + 0.5;
                let n = ((len + 2.0 * past) / BIT).ceil() as usize;
                let mut from: Option<f32> = None;
                for i in 0..=n {
                    let t = i as f32 * BIT - past;
                    let mid = t + BIT * 0.5;
                    let edge = |o: f32| (ax + ux * mid + uz * (out + o), az + uz * mid - ux * (out + o));
                    let keep = i < n && [-1.0f32, 0.0, 1.0].iter().all(|k| { let (x, z) = edge(k * SHELF[0]); clear(x, z) }) && [-1.0f32, 0.0, 1.0].iter().any(|k| { let (x, z) = edge(k * SHELF[0]); w.height_at(x, z) < p.land - 0.3 });
                    match (keep, from) {
                        (true, None) => from = Some(t),
                        (false, Some(a)) => {
                            let m = (a + t) * 0.5;
                            w.shelves.push(w.solids.len());
                            w.solid_box([ax + ux * m + uz * out, p.land - SHELF[1], az + uz * m - ux * out], [SHELF[0], SHELF[1], (t - a) * 0.5], yaw);
                            from = None;
                        }
                        _ => {}
                    }
                }
            }
            for (end, y, sign) in [(s[0], ay, -1.0), (s[1], by, 1.0)] {
                let last = end == p.pts[0] || end == p.pts[p.pts.len() - 1];
                let (x, z) = (end[0] + ux * sign * (p.half + WALL), end[2] + uz * sign * (p.half + WALL));
                if last && y < p.land - 0.1 && !inside(end[0] + ux * sign * p.half * 0.9, end[2] + uz * sign * p.half * 0.9) {
                    w.solid_box([x, (low + top) * 0.5, z], [p.half + 2.0 * WALL, (top - low) * 0.5, WALL], yaw);
                }
            }
            if let Some(head) = p.roof
                && ay == by
            {
                let (x, z, under) = ((ax + bx) * 0.5, (az + bz) * 0.5, ay + head);
                let top = (p.land + MOUND).max(under + 0.4);
                w.solid_box([x, (under + top) * 0.5, z], [p.half + 0.5, (top - under) * 0.5, len * 0.5 + p.half + 0.3], yaw);
                w.indoors.push(IndoorInit { p: [q(x), q(ay + head * 0.5), q(z)], half: [q(p.half), q(head * 0.5), q(len * 0.5 + p.half)], yaw: q(yaw) });
            }
        }
        let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
        for a in &p.pts {
            for i in 0..3 {
                (lo[i], hi[i]) = (lo[i].min(a[i]), hi[i].max(a[i]));
            }
        }
        // From the floor to just under the feet of whoever walks above.
        let top = p.land - 0.35;
        w.zones.push(ZoneInit {
            key: p.key.into(),
            kind: p.kind,
            p: [q((lo[0] + hi[0]) * 0.5), q((lo[1] + top) * 0.5), q((lo[2] + hi[2]) * 0.5)],
            half: [q((hi[0] - lo[0]) * 0.5 + p.half), q((top - lo[1]) * 0.5 + 0.1), q((hi[2] - lo[2]) * 0.5 + p.half)],
            yaw: 0.0,
            mask: p.mask,
        });
    }
}
