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
pub mod redline;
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
        MapId::RedlineSector9 => redline::build(seed),
    };
    // Site-09 has pipes instead (CS08).
    if matches!(map, MapId::Camp | MapId::Endless | MapId::Pinefall) {
        w.perches.extend(perches(&w));
    }
    if !matches!(map, MapId::Camp | MapId::Flat) {
        w.nooks = nooks(&w);
        toys(&mut w);
    }
    w
}

/// Where scrap can lie, and in every room two places beside its middle with nothing on them.
fn nooks(w: &WorldData) -> Vec<[f32; 3]> {
    let mut out: Vec<[f32; 3]> = w.spots.iter().map(|p| [p[0], p[1] - 0.1, p[2]]).collect();
    for r in &w.indoors {
        let (s, c) = r.yaw.sin_cos();
        for (a, b) in [(0.45f32, 0.5f32), (-0.5, -0.4)] {
            let (lx, lz) = (r.half[0] * a, r.half[2] * b);
            let (x, z) = (r.p[0] + lx * c + lz * s, r.p[2] - lx * s + lz * c);
            let y = w.height_at(x, z);
            let taken = |p: [f32; 3], half: [f32; 3]| (p[0] - x).hypot(p[2] - z) < half[0].hypot(half[2]) + 0.45;
            let solid = w.solids.iter().any(|s| s.p[1] - s.half[1] < y + 1.4 && s.p[1] + s.half[1] > y + 0.05 && if s.half[0].max(s.half[2]) > 2.0 { near_box(s, x, z, 0.45) } else { taken(s.p, s.half) });
            if !solid && (y - w.height_at(r.p[0], r.p[2])).abs() < 0.3 && !w.interacts.iter().any(|t| (t.p[0] - x).hypot(t.p[2] - z) < 0.7) && !w.breakables.iter().any(|b| taken(b.p, b.half)) {
                out.push([q(x), q(y), q(z)]);
            }
        }
    }
    out
}
fn near_box(s: &SolidInit, x: f32, z: f32, by: f32) -> bool {
    let (sn, cs) = (2.0 * s.q[1].atan2(s.q[3])).sin_cos();
    let (dx, dz) = (x - s.p[0], z - s.p[2]);
    (dx * cs - dz * sn).abs() < s.half[0] + by && (dx * sn + dz * cs).abs() < s.half[2] + by
}

/// Four to six things the company calls morale: ducks and cushions where people walk, a fish on a wall, and one red button.
fn toys(w: &mut WorldData) {
    let mut rng = Rng::new(w.seed ^ 0x7075);
    let mut spots = w.nooks.clone();
    let mut n = 0;
    for kind in [InteractKind::Duck, InteractKind::Cushion, InteractKind::Duck, InteractKind::Cushion].into_iter().take(3 + (rng.f() < 0.5) as usize) {
        if spots.is_empty() {
            break;
        }
        let p = spots.swap_remove((rng.f() * spots.len() as f32) as usize % spots.len());
        n += 1;
        w.interact(kind, &format!("toy_{n}"), p, rng.range(0.0, std::f32::consts::TAU));
    }
    let mut walls: Vec<([f32; 3], f32)> = vec![];
    for r in w.indoors.iter().filter(|r| r.half[0].max(r.half[2]) < 15.0) {
        for k in 0..4 {
            let yaw = r.yaw + k as f32 * std::f32::consts::FRAC_PI_2;
            let reach = if k % 2 == 0 { r.half[2] } else { r.half[0] };
            let floor = w.height_at(r.p[0], r.p[2]);
            // Off the middle, where the doors are.
            for off in [0.32f32, -0.41] {
                let side = off * if k % 2 == 0 { r.half[0] } else { r.half[2] };
                let from = [r.p[0] + yaw.cos() * side, floor + 1.5, r.p[2] - yaw.sin() * side];
                if let Some(d) = face(w, from, yaw).filter(|d| *d > 0.8 && (*d - reach).abs() < 0.4) {
                    let p = [from[0] + yaw.sin() * d, floor + 1.5, from[2] + yaw.cos() * d];
                    if w.interacts.iter().all(|t| (t.p[0] - p[0]).hypot(t.p[2] - p[2]) > 1.4) && w.breakables.iter().all(|t| (t.p[0] - p[0]).hypot(t.p[2] - p[2]) > 1.3) {
                        walls.push((p, yaw + std::f32::consts::PI));
                    }
                }
            }
        }
    }
    for (kind, key) in [(InteractKind::RedButton, "red_button".to_string()), (InteractKind::Fish, format!("toy_{}", n + 1))] {
        if walls.is_empty() {
            break;
        }
        let (p, yaw) = walls.swap_remove((rng.f() * walls.len() as f32) as usize % walls.len());
        walls.retain(|o| (o.0[0] - p[0]).hypot(o.0[2] - p[2]) > 4.0);
        w.interact(kind, &key, p, yaw);
    }
}

/// How far it is to the nearest upright box, if one of its faces is met squarely.
fn face(w: &WorldData, from: [f32; 3], yaw: f32) -> Option<f32> {
    let (dx, dz) = (yaw.sin(), yaw.cos());
    let hits = w.solids.iter().filter(|s| s.shape == "box" && s.q[0] == 0.0 && s.q[2] == 0.0 && (s.p[1] - from[1]).abs() < s.half[1] - 0.25).filter_map(|s| {
        let a = 2.0 * s.q[1].atan2(s.q[3]);
        let (sn, cs) = a.sin_cos();
        let (ox, oz) = (from[0] - s.p[0], from[2] - s.p[2]);
        let (o, d) = ([ox * cs - oz * sn, ox * sn + oz * cs], [dx * cs - dz * sn, dx * sn + dz * cs]);
        let (mut near, mut far, mut square) = (f32::MIN, f32::MAX, 0.0f32);
        for k in 0..2 {
            let h = s.half[k * 2];
            if d[k].abs() < 1e-4 {
                if o[k].abs() > h { return None; }
                continue;
            }
            let (a, b) = ((-h - o[k]) / d[k], (h - o[k]) / d[k]);
            if a.min(b) > near { (near, square) = (a.min(b), d[k].abs()); }
            far = far.min(a.max(b));
        }
        (near <= far && far > 0.0).then_some((near, square))
    });
    hits.min_by(|a, b| a.0.total_cmp(&b.0)).filter(|h| h.1 > 0.98 && h.0 > 0.0).map(|h| h.0)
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
        MapId::RedlineSector9 => "redline_sector9",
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
    plant(w, rng, rocks, trees, false);
}

/// An old wood that closes over whoever walks in it: thickets and glades, giants along the paths, saplings between them. `r` and
/// `h` say what a tree is (giant from r 0.5, young under r 0.2); `client/src/world/Forest.ts` gives each its shape.
pub fn old_wood(w: &mut WorldData, rng: &mut Rng, rocks: usize, trees: usize) {
    plant(w, rng, rocks, trees, true);
}

/// Room left between two trunks, bark to bark: the widest host fits through.
const TRUNK_GAP: f32 = 1.75;
/// Between two giants, middle to middle.
const GIANT_GAP: f32 = 8.5;

fn plant(w: &mut WorldData, rng: &mut Rng, rocks: usize, trees: usize, old: bool) {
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
    if old {
        let turn: [f32; 3] = std::array::from_fn(|_| rng.range(0.0, std::f32::consts::TAU));
        // -1 in a glade, 1 in the thick of it.
        let thick = |x: f32, z: f32| ((x * 0.071 + turn[0]).sin() * (z * 0.063 + turn[1]).cos() + 0.5 * ((x + z) * 0.13 + turn[2]).sin()).clamp(-1.0, 1.0);
        let grow = |w: &mut WorldData, x: f32, z: f32, r: f32, h: f32, gap: f32| {
            let near = |p: &[f32; 3], room: f32| (p[0] - x).hypot(p[2] - z) < room;
            if edge(map, x, z) > w.limit + 0.5
                || !clear(x, z, r + 0.6)
                || w.trees.iter().any(|t| near(&t.p, if r > 0.5 && t.r > 0.5 { GIANT_GAP } else { r + t.r + gap }))
                || w.rocks.iter().any(|o| near(&o.p, o.half[0].max(o.half[2]) + r + 0.9))
            {
                return;
            }
            let y = w.height_at(x, z);
            w.trees.push(TreeInit { p: [q(x), q(y), q(z)], r: q(r), h: q(h) });
        };
        // Giants stand over every path first, then here and there in the wood.
        for o in &open {
            let (dx, dz) = (o[2] - o[0], o[3] - o[1]);
            let long = dx.hypot(dz).max(0.01);
            for k in 0..(long / 6.0).ceil() as usize {
                for side in [-1.0, 1.0] {
                    let (r, t) = (rng.range(0.55, 0.95), ((k as f32 + rng.f()) * 6.0 / long).min(1.0));
                    let off = side * (o[4] + r + rng.range(0.7, 2.6));
                    let h = 22.0 + r * 11.0 + rng.range(0.0, 3.5);
                    grow(w, o[0] + dx * t - dz / long * off, o[1] + dz * t + dx / long * off, r, h, 2.2);
                }
            }
        }
        for _ in 0..trees * 60 {
            if w.trees.len() >= trees {
                break;
            }
            let (x, z) = spot(rng, w.limit + 0.5);
            let (deep, kind) = (thick(x, z), rng.f());
            // A glade keeps one in five of what a thicket keeps.
            if rng.f() > 0.6 + 0.4 * deep {
                continue;
            }
            let (r, h) = if kind < 0.07 {
                let r = rng.range(0.55, 0.95);
                (r, 22.0 + r * 11.0 + rng.range(0.0, 3.5))
            } else if kind < 0.62 {
                let r = rng.range(0.24, 0.46);
                (r, 7.0 + r * 26.0 + rng.range(0.0, 4.0))
            } else {
                (rng.range(0.10, 0.19), rng.range(4.0, 9.0))
            };
            grow(w, x, z, r, h, TRUNK_GAP + (0.6 - 0.6 * deep).max(0.0));
        }
        return;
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
