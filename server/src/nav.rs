//! Monster navigation: a 1 m walkable grid built once per map from the static solids, flow fields
//! towards any goal cell, and exact circle-against-solid push-out. No physics engine involved.
use crate::build::Structure;
use crate::constants::*;
use crate::protocol::{BreakableKind, MapId};
use crate::world::{WorldData, edge};

const CELL: f32 = 1.0;
/// Room kept around a cell centre, for normal hosts and for the brute.
const CLEARANCE: [f32; 2] = [0.45, 0.78];
const FAR: u16 = u16::MAX;
/// Fields are cached per goal cell. 24 fields of a 280 m map are 3.8 MB per room.
const MAX_FIELDS: usize = 24;
/// Goals snap to a grid, so a sprinting player needs a new field three times a second, not six. The last metres are
/// walked straight at the player anyway. Monsters nearby follow a field that ends after `limit`; on a big map a full
/// one would be seconds old before it was done. The far ones only need the rough direction, and share it.
const NEAR: Reach = Reach { grid: 2.0, limit: 500, cells: 5000 };
const WIDE: Reach = Reach { grid: 16.0, limit: FAR, cells: 2500 };
/// Straight distance up to which a monster asks for a near field.
const NEAR_GAP: f32 = 40.0;
const DIRS: [(i32, i32, u16); 8] = [(1, 0, 10), (-1, 0, 10), (0, 1, 10), (0, -1, 10), (1, 1, 14), (1, -1, 14), (-1, 1, 14), (-1, -1, 14)];

/// Highest price of a cell under a structure: as far as walking 12 m round it.
const TOLL_MAX: u8 = 120;
/// More than the dearest single step.
const BUCKETS: usize = 14 + TOLL_MAX as usize + 1;

pub type P2 = [f32; 2];

/// Footprint of a static solid.
#[derive(Debug, Clone, Copy)]
enum Solid {
    Circle { x: f32, z: f32, r: f32 },
    Rect { x: f32, z: f32, hx: f32, hz: f32, sin: f32, cos: f32 },
}

impl Solid {
    /// Middle and the radius of a circle around all of it.
    fn bounds(&self) -> (f32, f32, f32) {
        match *self {
            Solid::Circle { x, z, r } => (x, z, r),
            Solid::Rect { x, z, hx, hz, .. } => (x, z, hx.hypot(hz)),
        }
    }

    /// Signed distance from `p` to the footprint and the outward direction.
    fn distance(&self, p: P2) -> (f32, P2) {
        match *self {
            Solid::Circle { x, z, r } => {
                let (dx, dz) = (p[0] - x, p[1] - z);
                let d = dx.hypot(dz);
                if d < 1e-4 { (-r, [1.0, 0.0]) } else { (d - r, [dx / d, dz / d]) }
            }
            Solid::Rect { x, z, hx, hz, sin, cos } => {
                let (dx, dz) = (p[0] - x, p[1] - z);
                let (lx, lz) = (dx * cos - dz * sin, dx * sin + dz * cos);
                let (qx, qz) = (lx.abs() - hx, lz.abs() - hz);
                let (ox, oz) = (qx.max(0.0), qz.max(0.0));
                let out = ox.hypot(oz);
                let (d, nx, nz) = if out > 1e-5 {
                    (out, ox / out * lx.signum(), oz / out * lz.signum())
                } else if qx > qz {
                    (qx, lx.signum(), 0.0)
                } else {
                    (qz, 0.0, lz.signum())
                };
                (d, [nx * cos + nz * sin, -nx * sin + nz * cos])
            }
        }
    }
}

struct Reach {
    grid: f32,
    /// Longest way in the field, ten units to the metre.
    limit: u16,
    /// Cells flooded per tick.
    cells: usize,
}

/// A flood under way.
struct Work {
    limit: u16,
    buckets: Vec<Vec<u32>>,
    goal: usize,
    size: usize,
    dist: Vec<u16>,
    layout: u32,
    d: u16,
    empty: usize,
}

struct Field {
    goal: usize,
    size: usize,
    limit: u16,
    dist: Vec<u16>,
    used: u64,
    made: u64,
    layout: u32,
}

pub struct Nav {
    n: usize,
    half: f32,
    /// Walkable cells per clearance class.
    walk: [Vec<bool>; 2],
    /// Cells in a pool: which, how high the ground is, and whether each class could walk there without the water.
    wet: Vec<(usize, f32, [bool; 2])>,
    water: f32,
    /// Shutters and rockfalls: the cells each one closes, whether they were walkable, and whether it is shut now.
    gates: Vec<(u32, Vec<(usize, [bool; 2])>, bool)>,
    solids: Vec<Solid>,
    /// Breakable id and its solid. Paths lead through closed doors; bodies stop at them.
    doors: Vec<(u32, u16, Solid)>,
    map: MapId,
    /// What players built: id and solid. Cells they cover can be crossed at a toll.
    built: Vec<(u32, Solid)>,
    toll: [Vec<u8>; 2],
    layout: u32,
    limit: f32,
    /// Solids that can touch a circle standing in each cell.
    near: Vec<Vec<u16>>,
    fields: Vec<Field>,
    /// One flood of each reach at a time: a wide one must not hold up the near ones.
    work: [Option<Work>; 2],
    /// The most urgent request of this tick for each: when that field was made, its goal and size.
    want: [Option<(u64, usize, usize)>; 2],
    /// Buffers and buckets of finished floods, kept so that a flood allocates nothing.
    spare: Vec<(Vec<u16>, Vec<Vec<u32>>)>,
    rushed: u64,
    now: u64,
}

impl Nav {
    pub fn new(w: &WorldData) -> Self {
        let n = (w.size / CELL) as usize;
        let half = w.size * 0.5;
        let mut solids = vec![];
        solids.extend(w.trees.iter().map(|t| Solid::Circle { x: t.p[0], z: t.p[2], r: t.r }));
        solids.extend(w.rocks.iter().map(|r| {
            if r.kind == "ball" {
                return Solid::Circle { x: r.p[0], z: r.p[2], r: r.half[0] };
            }
            let (sin, cos) = r.yaw.sin_cos();
            Solid::Rect { x: r.p[0], z: r.p[2], hx: r.half[0], hz: r.half[2], sin, cos }
        }));
        // Lintels and roofs are over a monster's head.
        let low = |p: [f32; 3], hy: f32| p[1] - hy < w.height_at(p[0], p[2]) + 1.9;
        solids.extend(w.solids.iter().enumerate().filter(|(k, s)| !w.shelves.contains(k) && (low(s.p, s.half[1]) || w.avoid.contains(k))).map(|(_, s)| {
            if s.shape == "cylinder" {
                return Solid::Circle { x: s.p[0], z: s.p[2], r: s.half[0] };
            }
            let (sin, cos) = (2.0 * s.q[1].atan2(s.q[3])).sin_cos();
            Solid::Rect { x: s.p[0], z: s.p[2], hx: s.half[0], hz: s.half[2], sin, cos }
        }));
        let mut doors = vec![];
        for b in w.breakables.iter().filter(|b| matches!(b.kind, BreakableKind::Door | BreakableKind::Floodlight | BreakableKind::Shutter | BreakableKind::Rockfall | BreakableKind::Support | BreakableKind::Drum)) {
            let (sin, cos) = b.yaw.sin_cos();
            let solid = Solid::Rect { x: b.p[0], z: b.p[2], hx: b.half[0], hz: b.half[2], sin, cos };
            doors.push((b.id, solids.len() as u16, solid));
            solids.push(solid);
        }
        let mut nav = Nav { n, half, walk: [vec![], vec![]], wet: vec![], water: f32::MAX, gates: vec![], solids, doors, map: w.map, built: vec![], toll: [vec![0; n * n], vec![0; n * n]], layout: 0, limit: w.limit, near: vec![vec![]; n * n], fields: vec![], work: [None, None], want: [None, None], spare: vec![], rushed: 0, now: 0 };
        for (k, s) in nav.solids.iter().enumerate() {
            let (x, z, r) = s.bounds();
            // Half a cell diagonal, the largest monster, and a little slack.
            let reach = 0.71 + 0.8 + 0.3;
            let span = |v: f32| ((v - r - reach + half) / CELL).max(0.0) as usize..=(((v + r + reach + half) / CELL).max(0.0) as usize).min(n - 1);
            for iz in span(z) {
                for ix in span(x) {
                    let c = [ix as f32 * CELL + CELL * 0.5 - half, iz as f32 * CELL + CELL * 0.5 - half];
                    if s.distance(c).0 < reach {
                        nav.near[iz * n + ix].push(k as u16);
                    }
                }
            }
        }
        let max_rise = MAX_SLOPE_DEG.to_radians().tan();
        for (class, clear) in CLEARANCE.into_iter().enumerate() {
            nav.walk[class] = (0..n * n)
                .map(|i| {
                    let [x, z] = nav.centre(i);
                    let rise = |dx: f32, dz: f32| (w.height_at(x + dx, z + dz) - w.height_at(x - dx, z - dz)).abs();
                    w.edge(x, z) < w.limit - 0.5
                        && rise(0.5, 0.0).hypot(rise(0.0, 0.5)) < max_rise
                        && nav.near[i].iter().filter(|s| !nav.doors.iter().any(|d| d.1 == **s)).all(|&s| nav.solids[s as usize].distance([x, z]).0 >= clear)
                })
                .collect();
        }
        for s in w.shelves.iter().map(|&k| &w.solids[k]) {
            let (sin, cos) = (2.0 * s.q[1].atan2(s.q[3])).sin_cos();
            let flat = Solid::Rect { x: s.p[0], z: s.p[2], hx: s.half[0], hz: s.half[2], sin, cos };
            for i in 0..n * n {
                let c = nav.centre(i);
                let y = w.height_at(c[0], c[1]);
                if y < -0.15 && y > -2.0 && flat.distance(c).0 < CLEARANCE[0] {
                    (nav.walk[0][i], nav.walk[1][i]) = (false, false);
                }
            }
        }
        nav.wet = (0..n * n)
            .filter_map(|i| {
                let [x, z] = nav.centre(i);
                let pool = w.pools.iter().any(|c| (x - c[0]).hypot(z - c[1]) < c[2]);
                pool.then(|| (i, w.height_at(x, z), [nav.walk[0][i], nav.walk[1][i]]))
            })
            .collect();
        nav.tide(WATER_HIGH);
        for b in w.breakables.iter().filter(|b| matches!(b.kind, BreakableKind::Shutter | BreakableKind::Rockfall)) {
            let (sin, cos) = b.yaw.sin_cos();
            let solid = Solid::Rect { x: b.p[0], z: b.p[2], hx: b.half[0], hz: b.half[2], sin, cos };
            let cells = (0..n * n).filter(|&i| solid.distance(nav.centre(i)).0 < CLEARANCE[0]).map(|i| (i, [nav.walk[0][i], nav.walk[1][i]])).collect();
            nav.gates.push((b.id, cells, false));
        }
        // Timbers and drums stand at the side. Paths keep clear of them, broken or not.
        for b in w.breakables.iter().filter(|b| matches!(b.kind, BreakableKind::Support | BreakableKind::Drum)) {
            for i in 0..n * n {
                let c = nav.centre(i);
                let d = (c[0] - b.p[0]).hypot(c[1] - b.p[2]) - b.half[0].max(b.half[2]);
                for (class, clear) in CLEARANCE.into_iter().enumerate() {
                    nav.walk[class][i] &= d >= clear;
                }
            }
        }
        nav
    }

    /// Monsters wade, they do not swim. True when this height changes where they can walk, so paths must be made again.
    pub fn tide(&mut self, water: f32) -> bool {
        // While it falls, twice a metre is often enough.
        let done = water == WATER_HIGH || water == WATER_LOW;
        if self.water == water || (!done && (self.water - water).abs() < 0.5) {
            return false;
        }
        self.water = water;
        for &(i, y, dry) in &self.wet {
            let ok = water - y < WADE_DEEP;
            (self.walk[0][i], self.walk[1][i]) = (dry[0] && ok, dry[1] && ok);
        }
        !self.wet.is_empty()
    }

    /// The closed door a body of this radius is pressed against.
    pub fn door(&self, p: P2, radius: f32) -> Option<u32> {
        let at = |s: u16| self.solids[s as usize].distance(p).0 < radius + 0.12;
        self.doors.iter().find(|d| at(d.1)).map(|d| d.0)
    }

    /// A broken door is no longer there; a new match hangs it again.
    /// True when a gate opened or shut, so paths must be made again.
    pub fn sync(&mut self, broken: impl Fn(u32) -> bool) -> bool {
        let mut moved = false;
        for (id, cells, shut) in &mut self.gates {
            let now = !broken(*id);
            if now == *shut {
                continue;
            }
            (*shut, moved) = (now, true);
            for (i, was) in cells {
                (self.walk[0][*i], self.walk[1][*i]) = (was[0] && !now, was[1] && !now);
            }
        }
        for (id, s, whole) in &self.doors {
            self.solids[*s as usize] = if broken(*id) { Solid::Circle { x: 0.0, z: 0.0, r: -1e6 } } else { *whole };
        }
        moved
    }

    /// Structures changed: new tolls, and every cached field is stale from now on.
    pub fn rebuild(&mut self, layout: u32, list: &[Structure]) {
        if self.layout == layout {
            return;
        }
        self.layout = layout;
        self.built = list
            .iter()
            .filter(|s| s.collider.is_some())
            .map(|s| {
                let (sin, cos) = s.yaw.sin_cos();
                (s.id, Solid::Rect { x: s.p.x, z: s.p.z, hx: s.def().half[0], hz: s.def().half[2], sin, cos })
            })
            .collect();
        for (class, clear) in CLEARANCE.into_iter().enumerate() {
            self.toll[class].fill(0);
            for (k, (_, solid)) in self.built.iter().enumerate() {
                let (x, z, r) = solid.bounds();
                // Tougher things are worth a longer way round.
                let price = (40.0 + list.iter().find(|s| s.id == self.built[k].0).map_or(0.0, |s| s.def().hp) * 0.2).min(TOLL_MAX as f32) as u8;
                let span = |v: f32| (((v - r - clear + self.half) / CELL).max(0.0) as usize, ((((v + r + clear + self.half) / CELL).max(0.0)) as usize).min(self.n - 1));
                let ((x0, x1), (z0, z1)) = (span(x), span(z));
                for iz in z0..=z1 {
                    for ix in x0..=x1 {
                        let i = iz * self.n + ix;
                        if solid.distance(self.centre(i)).0 < clear {
                            self.toll[class][i] = self.toll[class][i].max(price);
                        }
                    }
                }
            }
        }
    }

    /// The structure a body of this radius is pressed against.
    pub fn wall(&self, p: P2, radius: f32) -> Option<u32> {
        self.built.iter().map(|(id, s)| (*id, s.distance(p).0)).filter(|b| b.1 < radius + 0.12).min_by(|a, b| a.1.total_cmp(&b.1)).map(|b| b.0)
    }

    pub fn begin_tick(&mut self) {
        self.now += 1;
        for (r, reach) in [NEAR, WIDE].into_iter().enumerate() {
            if self.work[r].is_none() && let Some((_, cell, size)) = self.want[r].take() {
                self.begin(r, cell, size);
            }
            self.want[r] = None;
            self.flood(r, reach.cells);
        }
    }

    /// Clearance class for a body radius.
    pub fn size_of(radius: f32) -> usize {
        usize::from(radius > 0.45)
    }

    fn cell(&self, p: P2) -> usize {
        let c = |v: f32| (((v + self.half) / CELL) as i32).clamp(0, self.n as i32 - 1) as usize;
        c(p[1]) * self.n + c(p[0])
    }

    fn centre(&self, i: usize) -> P2 {
        [(i % self.n) as f32 * CELL + CELL * 0.5 - self.half, (i / self.n) as f32 * CELL + CELL * 0.5 - self.half]
    }

    fn step(&self, i: usize, dx: i32, dz: i32) -> Option<usize> {
        let (x, z) = ((i % self.n) as i32 + dx, (i / self.n) as i32 + dz);
        let n = self.n as i32;
        (x >= 0 && z >= 0 && x < n && z < n).then(|| (z * n + x) as usize)
    }

    pub fn walkable(&self, p: P2, size: usize) -> bool {
        self.walk[size][self.cell(p)]
    }

    /// Centre of the nearest walkable cell, itself included.
    pub fn nearest(&self, p: P2, size: usize) -> Option<P2> {
        self.nearest_cell(self.cell(p), size).map(|i| self.centre(i))
    }

    /// The open cell a body at `p` belongs to. Pressed against a wall it stands in a blocked cell, and the nearest open
    /// one may be on the other side: only a cell it could walk to in a straight line counts.
    fn own_cell(&self, p: P2, size: usize) -> Option<usize> {
        let i = self.cell(p);
        if self.walk[size][i] {
            return Some(i);
        }
        let gap = |c: usize| (self.centre(c)[0] - p[0]).hypot(self.centre(c)[1] - p[1]);
        let near = (-2..=2).flat_map(|dz| (-2..=2).map(move |dx| (dx, dz))).filter_map(|(dx, dz)| self.step(i, dx, dz));
        near.filter(|&c| self.walk[size][c] && self.unwalled(p, self.centre(c))).min_by(|&a, &b| gap(a).total_cmp(&gap(b))).or_else(|| self.nearest_cell(i, size))
    }

    /// No wall between two points close together. Doors and what players built do not count: paths lead through both.
    fn unwalled(&self, a: P2, b: P2) -> bool {
        let steps = ((b[0] - a[0]).hypot(b[1] - a[1]) / 0.12).ceil().max(1.0);
        (1..=steps as i32).all(|k| {
            let k = k as f32 / steps;
            let p = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
            self.near[self.cell(p)].iter().all(|&s| self.solids[s as usize].distance(p).0 > 0.0 || self.doors.iter().any(|d| d.1 == s))
        })
    }

    fn nearest_cell(&self, i: usize, size: usize) -> Option<usize> {
        if self.walk[size][i] {
            return Some(i);
        }
        (1..=6i32).find_map(|r| {
            let ring = (-r..=r).flat_map(|a| [(a, -r), (a, r), (-r, a), (r, a)]);
            ring.filter_map(|(dx, dz)| self.step(i, dx, dz).filter(|&c| self.walk[size][c]).map(|c| (dx * dx + dz * dz, c))).min().map(|(_, c)| c)
        })
    }

    /// Dijkstra with circular buckets: a step costs 14 at most, plus the toll of the cell it enters.
    /// Goes on with the flood under way, for at most this many cells. Dial's algorithm: buckets by distance, no heap.
    fn flood(&mut self, r: usize, mut room: usize) {
        let Some(mut w) = self.work[r].take() else { return };
        let (walk, toll) = (&self.walk[w.size], &self.toll[w.size]);
        // The cliff keeps every walkable cell off the rim, so a neighbour's index never leaves the grid.
        let n = self.n as i32;
        while w.empty < BUCKETS && w.d <= w.limit && room > 0 {
            // Nothing is ever pushed into the bucket being read: every step costs more than 0 and less than BUCKETS.
            let mut list = std::mem::take(&mut w.buckets[w.d as usize % BUCKETS]);
            w.empty = if list.is_empty() { w.empty + 1 } else { 0 };
            room = room.saturating_sub(list.len());
            for i in list.drain(..) {
                let i = i as usize;
                if w.dist[i] != w.d {
                    continue;
                }
                // Walked from the goal outwards, so the toll is paid on leaving a covered cell.
                let leave = w.d + toll[i] as u16;
                for (dx, dz, cost) in DIRS {
                    let to = |dx: i32, dz: i32| (i as i32 + dz * n + dx) as usize;
                    let (j, nd) = (to(dx, dz), leave + cost);
                    // Never cut a corner diagonally.
                    if nd < w.dist[j] && walk[j] && (cost == 10 || walk[to(dx, 0)] && walk[to(0, dz)]) {
                        w.dist[j] = nd;
                        w.buckets[nd as usize % BUCKETS].push(j as u32);
                    }
                }
            }
            w.buckets[w.d as usize % BUCKETS] = list;
            w.d += 1;
        }
        if w.empty < BUCKETS && w.d <= w.limit {
            self.work[r] = Some(w);
            return;
        }
        let same = |f: &Field| f.goal == w.goal && f.size == w.size && f.limit == w.limit;
        let field = Field { goal: w.goal, size: w.size, limit: w.limit, dist: w.dist, used: self.now, made: self.now, layout: w.layout };
        let old = if let Some(k) = self.fields.iter().position(same) {
            std::mem::replace(&mut self.fields[k], field).dist
        } else if self.fields.len() < MAX_FIELDS {
            self.fields.push(field);
            vec![]
        } else {
            let k = (0..MAX_FIELDS).min_by_key(|&k| self.fields[k].used).unwrap();
            std::mem::replace(&mut self.fields[k], field).dist
        };
        self.spare.push((old, w.buckets));
    }

    fn begin(&mut self, r: usize, goal: usize, size: usize) {
        let (mut dist, mut buckets) = self.spare.pop().unwrap_or_default();
        dist.clear();
        dist.resize(self.n * self.n, FAR);
        dist[goal] = 0;
        // A flood that stopped at its limit leaves cells behind.
        buckets.iter_mut().for_each(Vec::clear);
        buckets.resize(BUCKETS, vec![]);
        buckets[0].push(goal as u32);
        self.work[r] = Some(Work { limit: [NEAR, WIDE][r].limit, buckets, goal, size, dist, layout: self.layout, d: 0, empty: 0 });
    }

    /// The field of this reach that leads to `goal`, asked for if it is missing or stale.
    fn field(&mut self, goal: P2, size: usize, r: usize) -> Option<usize> {
        let Reach { grid, limit, .. } = [NEAR, WIDE][r];
        let snap = |v: f32| (v / grid).floor() * grid + grid * 0.5;
        // Goals share a coarse grid, so a walking player does not cost a flood per step. Never across a wall, though.
        let cell = self.nearest_cell(self.cell([snap(goal[0]), snap(goal[1])]), size).filter(|&c| r == 1 || self.unwalled(goal, self.centre(c))).or_else(|| self.own_cell(goal, size))?;
        let old = self.fields.iter().position(|f| f.goal == cell && f.size == size && f.limit == limit);
        if old.is_none_or(|k| self.fields[k].layout != self.layout) {
            // Ways nobody knows yet come first, then the one that has been stale the longest.
            let turn = old.map_or(0, |k| self.fields[k].made);
            if self.want[r].is_none_or(|w| turn < w.0) {
                self.want[r] = Some((turn, cell, size));
            }
        }
        // A stale field still beats none while the new one is under way.
        if let Some(k) = old {
            self.fields[k].used = self.now;
        }
        old
    }

    /// A field that leads from cell `at` to `goal`, or for the few ticks until there is one, to somewhere near it.
    fn route(&mut self, at: usize, goal: P2, size: usize, gap: f32) -> Option<usize> {
        let mut missing = false;
        for r in usize::from(gap > NEAR_GAP)..2 {
            match self.field(goal, size, r) {
                Some(k) if self.fields[k].dist[at] != FAR => return Some(k),
                // It knows, and the answer is: too far round for a near one, no way at all for a wide one.
                Some(k) if r == 1 && self.fields[k].layout == self.layout => return None,
                Some(_) => {}
                None => missing = true,
            }
            // Waiting for a near field beats the detour of asking for a wide one as well.
            if missing {
                break;
            }
        }
        let far = |f: &Field| {
            let c = self.centre(f.goal);
            (c[0] - goal[0]).hypot(c[1] - goal[1])
        };
        let near = (0..self.fields.len()).filter(|&k| self.fields[k].size == size && self.fields[k].dist[at] != FAR).min_by(|&a, &b| far(&self.fields[a]).total_cmp(&far(&self.fields[b])));
        if near.is_some() || gap > NEAR_GAP || self.rushed == self.now {
            return near;
        }
        // Nobody here knows any way yet: this one is finished at once, but only one a tick.
        self.rushed = self.now;
        if let Some((_, cell, size)) = self.want[0].take() {
            self.flood(0, usize::MAX);
            self.begin(0, cell, size);
            self.flood(0, usize::MAX);
        }
        self.field(goal, size, 0).filter(|&k| self.fields[k].dist[at] != FAR)
    }

    /// Straight walk with room to spare on both sides?
    pub fn clear_line(&self, a: P2, b: P2, size: usize) -> bool {
        let d = (b[0] - a[0]).hypot(b[1] - a[1]);
        let steps = (d / 0.4).ceil().max(1.0) as i32;
        (1..=steps).all(|i| {
            let k = i as f32 / steps as f32;
            let c = self.cell([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
            self.walk[size][c] && self.toll[size][c] == 0
        })
    }

    /// Unit direction to walk from `from` to reach `goal`, or None when there is no way or nothing left to walk.
    pub fn steer(&mut self, from: P2, goal: P2, size: usize) -> Option<P2> {
        let unit = |to: P2| {
            let (dx, dz) = (to[0] - from[0], to[1] - from[1]);
            let d = dx.hypot(dz);
            (d > 1e-3).then(|| [dx / d, dz / d])
        };
        let gap = (goal[0] - from[0]).hypot(goal[1] - from[1]);
        if gap < 12.0 && self.clear_line(from, goal, size) {
            return unit(goal);
        }
        let mut at = self.own_cell(from, size)?;
        let k = self.route(at, goal, size, gap)?;
        let dist = &self.fields[k].dist;
        // Off the grid, pressed against something: back onto it first, or it would scrape along the corner for ever.
        if at != self.cell(from) && dist[at] > 0 {
            return unit(self.centre(at));
        }
        // Follow the field a few cells and head for the farthest one in a straight walk.
        let mut aim = at;
        for i in 0..5 {
            let best = DIRS
                .into_iter()
                .filter_map(|(dx, dz, cost)| {
                    let j = self.step(at, dx, dz)?;
                    let open = |dx, dz| self.step(at, dx, dz).is_some_and(|c| self.walk[size][c]);
                    // Not an exact match with this cell's own distance: the field may be a few ticks older than the walls.
                    (dist[j] < dist[at] && (cost == 10 || open(dx, 0) && open(0, dz))).then(|| (dist[j] + cost + self.toll[size][j] as u16, j))
                })
                .min()
                .map(|b| b.1);
            let Some(j) = best else { break };
            if i > 0 && !self.clear_line(from, self.centre(j), size) {
                break;
            }
            at = j;
            aim = j;
        }
        // The last cell: the goal itself may stand off the grid, on a rock.
        if dist[aim] == 0 && aim == self.cell(from) { unit(goal) } else { unit(self.centre(aim)) }
    }

    /// Moves a circle out of every solid and back inside the cliff. Two passes settle a corner.
    pub fn resolve(&self, p: &mut P2, radius: f32) {
        for _ in 0..3 {
            let mut moved = false;
            for &s in &self.near[self.cell(*p)] {
                let (d, n) = self.solids[s as usize].distance(*p);
                if d < radius {
                    p[0] += n[0] * (radius - d + 1e-3);
                    p[1] += n[1] * (radius - d + 1e-3);
                    moved = true;
                }
            }
            for (_, s) in &self.built {
                let (d, n) = s.distance(*p);
                if d < radius {
                    p[0] += n[0] * (radius - d + 1e-3);
                    p[1] += n[1] * (radius - d + 1e-3);
                    moved = true;
                }
            }
            let r = edge(self.map, p[0], p[1]);
            if r > self.limit {
                p[0] *= self.limit / r;
                p[1] *= self.limit / r;
            }
            if !moved {
                break;
            }
        }
    }

    /// Distance from a circle to the nearest solid; negative = overlapping. For tests and spawning.
    pub fn gap(&self, p: P2, radius: f32) -> f32 {
        self.near[self.cell(p)].iter().map(|&s| self.solids[s as usize].distance(p).0 - radius).fold(9.0, f32::min)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::{G_PLAYER, G_STATIC, Rng, groups};
    use rapier3d::prelude::*;

    /// The 2D footprints must agree with the colliders players bump into.
    #[test]
    fn footprints_match_the_physics_colliders() {
        let w = WorldData::generate(11);
        let (nav, mut phys) = (Nav::new(&w), PhysicsWorld::new());
        w.build_static(&mut phys);
        phys.step();
        let solid = |_: ColliderHandle, c: &Collider| c.shape().as_heightfield().is_none();
        let qp = phys.query_pipeline_with_filter(QueryFilter::new().groups(groups(G_PLAYER, G_STATIC)).predicate(&solid));
        let mut rng = Rng::new(3);
        let mut inside = 0;
        for r in &w.rocks {
            for _ in 0..60 {
                let (x, z) = (r.p[0] + rng.range(-2.2, 2.2), r.p[2] + rng.range(-2.2, 2.2));
                let gap = nav.gap([x, z], 0.0);
                if gap.abs() < 0.03 || r.kind == "tent" {
                    continue;
                }
                let y = if r.kind == "ball" { r.p[1] } else { w.height_at(x, z).max(r.p[1]) };
                let hit = qp.intersect_shape(Pose::from_translation(Vector::new(x, y, z)), &Ball::new(0.005)).next().is_some();
                inside += u32::from(hit);
                assert_eq!(hit, gap < 0.0, "{} at {x},{z}: gap {gap}", r.kind);
            }
        }
        assert!(inside > 100, "only {inside} samples hit a rock");
    }

    #[test]
    fn almost_every_cell_reaches_the_camp() {
        for seed in 0..12 {
            let mut nav = Nav::new(&WorldData::generate(seed));
            for size in 0..2 {
                let k = (0..60).find_map(|_| {
                    nav.begin_tick();
                    nav.field([0.0, 6.0], size, 1)
                });
                let k = k.unwrap();
                let open = nav.walk[size].iter().filter(|w| **w).count();
                let reached = nav.fields[k].dist.iter().filter(|d| **d != FAR).count();
                assert!(reached as f32 > open as f32 * 0.97, "seed {seed} size {size}: {reached} of {open}");
            }
        }
    }

    #[test]
    fn the_field_cache_is_bounded_and_reused() {
        let mut nav = Nav::new(&WorldData::generate(5));
        for i in 0..60 {
            nav.begin_tick();
            nav.steer([30.0, 0.0], [(i % 20) as f32 - 10.0, -30.0], 0);
        }
        assert!(nav.fields.len() <= MAX_FIELDS);
        for _ in 0..8 {
            nav.begin_tick();
            nav.field([1.0, -30.0], 0, 0);
        }
        assert!(nav.want[0].is_none() && nav.work[0].is_none(), "the same goal is flooded over and over");
    }
}
