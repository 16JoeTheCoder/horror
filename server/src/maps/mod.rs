//! Maps are data plus a builder. Everything the server collides with and everything a client draws comes
//! from one `WorldData`; size, grid and zones come from `game_design.json`.
use crate::constants::*;
use crate::design::{DESIGN, MapDef};
use crate::director::Loot;
use crate::protocol::*;
use crate::world::{Rng, WorldData, edge, q, smoothstep};

pub mod dig;
pub mod endless;
pub mod flat;
pub mod pinefall;
pub mod site09;
pub mod st_jude;

pub fn build(map: MapId, seed: u32) -> WorldData {
    let mut w = match map {
        MapId::Camp => WorldData::generate(seed),
        MapId::Site09 => site09::build(seed),
        MapId::Pinefall => pinefall::build(seed),
        MapId::Endless => endless::build(seed),
        MapId::Flat => flat::build(seed),
        MapId::StJude => st_jude::build(seed),
    };
    // Site-09 has pipes instead (CS08).
    if matches!(map, MapId::Camp | MapId::Endless | MapId::Pinefall) {
        w.perches.extend(perches(&w));
    }
    w
}

/// A gun or a part for one on the floor of a house.
fn arm(w: &mut WorldData, h: &House, what: Loot, x: f32, z: f32) {
    let p = h.inside(w, x, 0.0, z);
    w.arms.push((p, what));
}

/// Up to this many, and this far from each other.
const PERCHES: usize = 22;
const APART: f32 = 8.0;
/// Out of a torch held level, still a fall somebody survives watching.
const PERCH_Y: f32 = 4.6;

/// Branches of tall pines near the open places, on the side people come from.
fn perches(w: &WorldData) -> Vec<[f32; 3]> {
    let zones = &def(w.map).zones;
    let near = |t: &TreeInit| zones.values().map(|c| ((t.p[0] - c[0]).hypot(t.p[2] - c[1]) - c[2], *c)).min_by(|a, b| a.0.total_cmp(&b.0)).unwrap();
    let mut tall: Vec<(f32, [f32; 3], &TreeInit)> = w.trees.iter().filter(|t| t.h > 9.0 && w.edge(t.p[0], t.p[2]) < w.limit - 3.0).map(|t| (near(t).0, near(t).1, t)).collect();
    tall.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut out: Vec<[f32; 3]> = vec![];
    for (_, zone, t) in tall {
        let (dx, dz) = (zone[0] - t.p[0], zone[1] - t.p[2]);
        let (k, r) = (1.0 / dx.hypot(dz).max(0.01), t.r + 0.45);
        let (x, z) = (t.p[0] + dx * k * r, t.p[2] + dz * k * r);
        if out.len() < PERCHES && out.iter().all(|o| (o[0] - x).hypot(o[2] - z) > APART) && !w.indoors_at(x, z) {
            out.push([q(x), q(t.p[1] + PERCH_Y), q(z)]);
        }
    }
    out
}

pub fn def(map: MapId) -> &'static MapDef {
    let key = match map {
        MapId::Camp => "camp",
        MapId::Pinefall => "pinefall",
        MapId::Site09 => "site09",
        MapId::Endless => "endless",
        MapId::Flat => "flat",
        MapId::StJude => "st_jude",
    };
    &DESIGN.maps[key]
}

/// Rolling ground with a cliff all round, flat inside every zone of the design.
pub fn terrain(map: MapId, rng: &mut Rng) -> WorldData {
    let d = def(map);
    let (n, size, limit) = (d.grid, d.size, d.size * 0.5 - 4.0);
    let waves: Vec<[f32; 4]> = (0..6)
        .map(|_| {
            let (a, len) = (rng.range(0.0, std::f32::consts::TAU), rng.range(16.0, 36.0));
            let k = std::f32::consts::TAU / len;
            [a.cos() * k, a.sin() * k, rng.range(0.0, std::f32::consts::TAU), len * 0.013]
        })
        .collect();
    let mut heights = Vec::with_capacity(n * n);
    for iz in 0..n {
        for ix in 0..n {
            let at = |i: usize| (i as f32 / (n - 1) as f32 - 0.5) * size;
            let (x, z) = (at(ix), at(iz));
            // One grid cell more than the zone, so every cell that touches it is perfectly flat.
            let open = d.zones.values().map(|c| smoothstep(c[2] + 2.0, c[2] + 10.0, (x - c[0]).hypot(z - c[1]))).fold(1.0, f32::min);
            let hills: f32 = waves.iter().map(|w| (x * w[0] + z * w[1] + w[2]).sin() * w[3]).sum();
            heights.push(q((hills + 0.5) * open + 15.0 * smoothstep(limit, limit + 4.0, edge(map, x, z))));
        }
    }
    WorldData { map, size, grid: n, limit, heights, ..WorldData::empty() }
}

/// Fills the woods between the zones with rocks and trees.
pub fn forest(w: &mut WorldData, rng: &mut Rng, rocks: usize, trees: usize) {
    let zones: Vec<[f32; 3]> = w.def().zones.values().copied().collect();
    let open = std::mem::take(&mut w.open);
    let clear = |x: f32, z: f32, room: f32| {
        zones.iter().all(|c| (x - c[0]).hypot(z - c[1]) > c[2] + room) && open.iter().all(|o| dig::along(&[[o[0], 0.0, o[1]], [o[2], 0.0, o[3]]], x, z).0 > o[4] + room)
    };
    let map = w.map;
    let spot = move |rng: &mut Rng, r: f32| loop {
        let (x, z) = (rng.range(-r, r), rng.range(-r, r));
        if edge(map, x, z) < r {
            break (x, z);
        }
    };
    let fixed = w.rocks.len();
    for _ in 0..rocks * 40 {
        if w.rocks.len() >= fixed + rocks {
            break;
        }
        let (x, z) = spot(rng, w.limit - 1.0);
        let s = rng.range(0.45, 1.5);
        if !clear(x, z, 2.0) || w.rocks.iter().any(|o| (o.p[0] - x).hypot(o.p[2] - z) < 4.5) {
            continue;
        }
        let ball = rng.f() < 0.5;
        let half = if ball { [q(s); 3] } else { [q(s), q(s * rng.range(0.5, 0.9)), q(s * rng.range(0.7, 1.1))] };
        let y = w.height_at(x, z) + half[1] * 0.35;
        w.rocks.push(RockInit { kind: if ball { "ball" } else { "box" }, p: [q(x), q(y), q(z)], half, yaw: q(rng.range(0.0, std::f32::consts::TAU)) });
    }
    for _ in 0..trees * 40 {
        if w.trees.len() >= trees {
            break;
        }
        let (x, z) = spot(rng, w.limit + 0.5);
        if !clear(x, z, 1.2) || w.trees.iter().any(|t| (t.p[0] - x).hypot(t.p[2] - z) < 2.8) || w.rocks.iter().any(|t| (t.p[0] - x).hypot(t.p[2] - z) < t.half[0] + 1.1) {
            continue;
        }
        let y = w.height_at(x, z);
        w.trees.push(TreeInit { p: [q(x), q(y), q(z)], r: q(rng.range(0.17, 0.34)), h: q(rng.range(6.2, 14.0)) });
    }
}

/// A walled room on flat ground. Openings are gaps in a wall that a door or window then fills.
/// Monsters path on a 1 m grid, so a house stands square to it and every doorway on a cell centre.
pub struct House {
    pub x: f32,
    pub z: f32,
    /// Quarter turns.
    pub turn: u8,
    /// Inner half width, wall height, inner half depth.
    pub half: [f32; 3],
}

/// Which wall, how far along it from its middle, half width, sill height and top.
pub struct Opening {
    pub side: u8,
    pub at: f32,
    pub half: f32,
    pub sill: f32,
    pub top: f32,
    pub fill: Option<BreakableKind>,
}

const WALL: f32 = 0.12;

impl House {
    pub fn yaw(&self) -> f32 {
        self.turn as f32 * std::f32::consts::FRAC_PI_2
    }
    fn place(&self, x: f32, z: f32) -> (f32, f32) {
        let (s, c) = self.yaw().sin_cos();
        (self.x + x * c + z * s, self.z - x * s + z * c)
    }

    /// Adds walls, roof and the breakables in its openings.
    pub fn raise(&self, w: &mut WorldData, openings: &[Opening]) {
        let [hx, hy, hz] = self.half;
        let ground = w.height_at(self.x, self.z);
        for side in 0..4u8 {
            // 0 = +Z, 1 = +X, 2 = -Z, 3 = -X. `along` runs along the wall, `out` away from the room.
            let (len, out) = if side % 2 == 0 { (hx + 2.0 * WALL, hz + WALL) } else { (hz, hx + WALL) };
            let panel = |w: &mut WorldData, a: f32, b: f32, lo: f32, hi: f32| {
                if b - a < 0.02 || hi - lo < 0.02 {
                    return;
                }
                let (mid, sign) = ((a + b) * 0.5, if side < 2 { 1.0 } else { -1.0 });
                let (lx, lz) = if side % 2 == 0 { (mid, out * sign) } else { (out * sign, mid) };
                let (x, z) = self.place(lx, lz);
                let (ex, ez) = if side % 2 == 0 { ((b - a) * 0.5, WALL) } else { (WALL, (b - a) * 0.5) };
                w.solid_box([x, ground + (lo + hi) * 0.5, z], [ex, (hi - lo) * 0.5, ez], self.yaw());
            };
            let mut here: Vec<&Opening> = openings.iter().filter(|o| o.side == side).collect();
            here.sort_by(|a, b| a.at.total_cmp(&b.at));
            let mut from = -len;
            for o in here {
                panel(w, from, o.at - o.half, 0.0, 2.0 * hy);
                panel(w, o.at - o.half, o.at + o.half, 0.0, o.sill);
                panel(w, o.at - o.half, o.at + o.half, o.top, 2.0 * hy);
                from = o.at + o.half;
                if let Some(kind) = o.fill {
                    let sign = if side < 2 { 1.0 } else { -1.0 };
                    let (lx, lz) = if side % 2 == 0 { (o.at, out * sign) } else { (out * sign, o.at) };
                    let (x, z) = self.place(lx, lz);
                    let yaw = self.yaw() + if side % 2 == 0 { 0.0 } else { std::f32::consts::FRAC_PI_2 };
                    w.breakable(kind, [x, ground + o.sill, z], [o.half, (o.top - o.sill) * 0.5, 0.05], yaw);
                }
            }
            panel(w, from, len, 0.0, 2.0 * hy);
        }
        w.solid_box([self.x, ground + 2.0 * hy + 0.1, self.z], [hx + 0.4, 0.1, hz + 0.4], self.yaw());
        w.indoors.push(IndoorInit { p: [q(self.x), q(ground + hy), q(self.z)], half: self.half, yaw: q(self.yaw()) });
    }

    /// World position of a point inside, `y` above its floor.
    pub fn inside(&self, w: &WorldData, x: f32, y: f32, z: f32) -> [f32; 3] {
        let (px, pz) = self.place(x, z);
        [q(px), q(w.height_at(self.x, self.z) + y), q(pz)]
    }
}

/// Spawn ring of five around a point, facing outward.
pub fn ring(w: &WorldData, x: f32, z: f32, r: f32) -> Vec<([f32; 3], f32)> {
    (0..MAX_PLAYERS)
        .map(|i| {
            let a = i as f32 / MAX_PLAYERS as f32 * std::f32::consts::TAU;
            let (px, pz) = (x + a.sin() * r, z + a.cos() * r);
            ([px, w.height_at(px, pz), pz], a)
        })
        .collect()
}
