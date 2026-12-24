//! Gallows Hill: a wide flat camp to fortify on top, a graveyard, two farmhouses and three places worth the walk for scrap
//! round it, and at the foot of the hill the trenches and two crypts, with the best of it. The crypts shut at dusk.
use super::dig::{Cut, Passage, dig};
use super::*;
use crate::protocol::{CameraInit, SolidInit};
use std::f32::consts::FRAC_PI_2;
use BreakableKind::*;

/// What stands about in the scrapyard, quarry and cabins: half size, then x, z, yaw and metres above the ground.
/// `world/Endless.ts` knows each by its exact half size and draws a wreck, tyres, a digger, cut stone or a woodpile there.
type Heap = ([f32; 3], &'static [[f32; 4]]);
const SCRAP: [Heap; 5] = [
    ([0.86, 0.66, 2.05], &[[38.7, 20.47, 2.199, 0.0], [41.61, 11.53, 3.316, 0.0], [34.0, 6.0, 4.835, 0.0]]),
    ([0.36, 0.42, 0.35], &[[26.77, 11.65, 5.969, 0.0], [29.65, 19.99, 0.942, 0.0], [29.95, 21.01, 1.047, 0.0]]),
    ([1.3, 1.45, 1.95], &[[8.0, -36.5, 1.05, 0.0]]),
    ([0.9, 0.5, 0.6], &[[15.99, -34.16, 1.484, 0.0], [14.41, -41.12, 2.07, 0.0], [8.0, -44.3, 3.211, 0.0], [8.0, -44.25, 3.508, 1.0], [1.59, -41.12, 4.283, 0.0], [4.4, -28.52, 0.075, 0.0]]),
    ([1.1, 0.56, 0.41], &[[-36.0, 18.2, 0.0, 0.0], [-28.2, 15.0, 0.0, 0.0]]),
];

/// Room to stand and pick something up.
fn open(w: &WorldData, x: f32, z: f32) -> bool {
    w.solids.iter().all(|b| {
        let ((s, c), dx, dz) = ((2.0 * b.q[1].atan2(b.q[3])).sin_cos(), x - b.p[0], z - b.p[2]);
        let (lx, lz) = ((dx * c - dz * s).abs() - b.half[0], (dx * s + dz * c).abs() - b.half[2]);
        lx.max(0.0).hypot(lz.max(0.0)) > 0.8
    })
}

/// Where the top ends, where the foot begins, and how deep the land lies there.
const SLOPE: [f32; 2] = [50.0, 60.0];
pub const FOOT: f32 = -5.0;
/// Radius, floor and half width of the trench. It is open in the east and in the west.
const TRENCH: [f32; 3] = [65.0, FOOT - 1.5, 1.5];
/// How much of a turn each opening takes, half.
const BRIDGE: f32 = 0.11;
/// Water in it from night three on.
pub const FLOOD: f32 = TRENCH[1] + 0.75;
/// Gate, and the far end inside: x, z.
pub const CRYPTS: [([f32; 2], [f32; 2]); 2] = [([76.5, 1.5], [76.5, 14.0]), ([-76.5, -1.5], [-76.5, -14.0])];

pub const TOUR: [[f32; 3]; 8] = [
    [0.0, 8.0, 3.14],     // the fire
    [-24.0, -12.0, 3.9],  // the graves
    [2.0, 31.0, 0.0],     // a farmhouse
    [26.0, -22.0, 1.7],   // the other one
    [46.0, 10.0, 1.57],   // down the hill
    [54.0, 40.0, 0.9],    // the trench
    [76.5, -10.0, 0.0],   // a crypt
    [76.5, 9.0, 0.0],     // inside it
];

fn hill(w: &mut WorldData) {
    let (n, size) = (w.grid, w.size);
    let at = |i: usize| (i as f32 / (n - 1) as f32 - 0.5) * size;
    for i in 0..n * n {
        let r = at(i % n).hypot(at(i / n));
        w.heights[i] = q(w.heights[i] + FOOT * smoothstep(SLOPE[0], SLOPE[1], r));
    }
    let way = |s: f32| Passage {
        key: if s > 0.0 { "crypt_e" } else { "crypt_w" },
        kind: ZoneKind::Crypt,
        pts: vec![[76.5 * s, FOOT, -8.5 * s], [76.5 * s, FOOT - 3.0, 0.0], [76.5 * s, FOOT - 3.0, 15.0 * s]],
        half: 1.7,
        land: FOOT,
        roof: Some(2.6),
        mask: 0.3,
    };
    dig(w, &[way(1.0), way(-1.0)]);
    let [r, y, half] = TRENCH;
    for s in [0.0, std::f32::consts::PI] {
        let turn = std::f32::consts::PI - 2.0 * BRIDGE;
        // From one opening round to the other. Angle 0 is +Z; the openings lie at +X and -X.
        let pts: Vec<[f32; 3]> = (0..=28).map(|k| s - std::f32::consts::FRAC_PI_2 + BRIDGE + turn * k as f32 / 28.0).map(|a| [a.sin() * r, y, a.cos() * r]).collect();
        Cut { pts: &pts, r: half, blend: 2.6 }.apply(w);
    }
    (w.pools, w.sea) = (vec![[0.0, 0.0, 75.0]], -30.0);
}

/// A floor two metres up at one end, wide steps to it and windows to shoot from. What hunts you can still reach the edge.
fn farm(w: &mut WorldData, x: f32, z: f32, turn: u8) -> House {
    let h = House { x, z, turn, half: [3.6, 2.1, 4.2] };
    let low = |side, at| Opening { side, at, half: 0.6, sill: 1.0, top: 1.9, fill: Some(Window) };
    let high = |side, at| Opening { side, at, half: 0.7, sill: 2.3, top: 3.3, fill: Some(Window) };
    let door = |side, at| Opening { side, at, half: 0.6, sill: 0.0, top: 2.1, fill: Some(Door) };
    h.raise(w, &[door(0, 0.4), door(1, 1.6), low(3, 1.6), high(2, -1.4), high(2, 1.4), high(3, -2.6)]);
    let p = h.inside(w, 0.0, 0.68, -2.7);
    w.solid_box(p, [3.45, 0.68, 1.4], h.yaw());
    for k in 0..3 {
        let top = 1.02 - k as f32 * 0.34;
        let p = h.inside(w, 2.6, top * 0.5, -1.05 + k as f32 * 0.5);
        w.solid_box(p, [0.8, top * 0.5, 0.25], h.yaw());
    }
    h
}

/// Four rows of stones, a few of them leaning towards somebody.
fn graves(w: &mut WorldData, rng: &mut Rng, [cx, cz, r]: [f32; 3]) {
    for row in -2i32..=2 {
        for k in -3i32..=3 {
            let (x, z) = (cx + k as f32 * 2.6 + row as f32 * 0.4, cz + row as f32 * 3.6);
            if (x - cx).hypot(z - cz) > r - 1.0 || rng.f() < 0.16 {
                continue;
            }
            let y = w.height_at(x, z);
            w.solid_box([q(x), q(y + 0.5), q(z)], [0.34, 0.5, 0.1], rng.range(-0.14, 0.14));
        }
    }
}

fn hide(w: &mut WorldData, h: &House, x: f32, z: f32, turn: f32) {
    let (p, yaw) = (h.inside(w, x, 1.0, z), h.yaw() + turn);
    w.interact(InteractKind::Locker, "locker", p, yaw);
    w.solid_box(p, [0.38, 1.0, 0.34], yaw);
}

/// Label, foot of the pole, and what the lens looks at. North is +X, east is +Z.
const POLES: [(&str, [f32; 2], [f32; 2]); 6] = [
    ("NORTH BRIDGE", [60.0, 5.0], [70.0, 0.0]),
    ("SOUTH BRIDGE", [-60.0, -5.0], [-70.0, 0.0]),
    ("WEST GRAVEYARD", [-20.0, -10.0], [-31.0, -21.0]),
    ("EAST FARMHOUSE", [-5.0, 34.0], [2.0, 42.0]),
    ("NORTH CRYPT", [71.5, -12.0], [76.5, -4.0]),
    ("SOUTH CRYPT", [-71.5, 12.0], [-76.5, 4.0]),
];
const LENS: f32 = 4.2;

fn poles(w: &mut WorldData) {
    for (k, (label, [x, z], [tx, tz])) in POLES.into_iter().enumerate() {
        let y = w.height_at(x, z);
        w.solids.push(SolidInit { shape: "cylinder", p: [x, q(y + LENS * 0.5), z], half: [0.12, q(LENS * 0.5), 0.12], q: [0.0, 0.0, 0.0, 1.0] });
        w.interact(InteractKind::Pole, &format!("pole_{}", k + 1), [x, y + 1.2, z], 0.0);
        // Nothing grows between the lens and what it is for.
        w.open.push([x, z, tx, tz, 1.5]);
        let flat = (tx - x).hypot(tz - z);
        w.cameras.push(CameraInit { id: k as u8 + 1, label, p: [x, q(y + LENS), z], yaw: q((tx - x).atan2(tz - z)), pitch: q(-(LENS - 1.0).atan2(flat)) });
    }
}

pub fn build(seed: u32) -> WorldData {
    let mut rng = Rng::new(seed ^ 0xE4D1_E550);
    let mut w = terrain(MapId::Endless, &mut rng);
    w.seed = seed;
    hill(&mut w);
    w.fire([0.0, w.height_at(0.0, 0.0), 0.0]);
    w.spawns = ring(&w, 0.0, 0.0, 4.5);
    w.interact(InteractKind::Campfire, "camp", [0.0, 0.5, 0.0], 0.0);

    let zones = &def(MapId::Endless).zones;
    let door = |side, at| Opening { side, at, half: 0.55, sill: 0.0, top: 2.1, fill: Some(Door) };
    let gap = |side, at, half| Opening { side, at, half, sill: 0.0, top: 2.1, fill: None };
    let window = |side, at| Opening { side, at, half: 0.6, sill: 1.0, top: 1.9, fill: Some(Window) };
    let [x, z, _] = zones["cabins"];
    let cabins = [House { x: x - 4.0, z: z + 1.0, turn: 0, half: [2.4, 1.3, 2.0] }, House { x: x + 4.0, z: z - 2.0, turn: 1, half: [2.2, 1.3, 2.6] }];
    cabins[0].raise(&mut w, &[door(0, 0.5), window(1, 0.2), window(3, 0.0)]);
    cabins[1].raise(&mut w, &[door(0, 0.5), window(2, -0.4)]);
    let [sx, sz, _] = zones["scrapyard"];
    // An open shed: two wide gaps, nothing to break.
    let shed = House { x: sx, z: sz, turn: 0, half: [3.4, 1.4, 2.2] };
    shed.raise(&mut w, &[gap(0, 0.5, 1.6), gap(2, -1.5, 1.1)]);

    for (half, list) in SCRAP {
        for [x, z, yaw, up] in list.iter().copied() {
            let y = w.height_at(x, z) + half[1] + up;
            w.solid_box([x, y, z], half, yaw);
        }
    }

    // The chapel by the fire: a desk in it that sees the whole foot of the hill.
    let chapel = House { x: 13.0, z: -9.0, turn: 0, half: [3.0, 1.6, 3.4] };
    chapel.raise(&mut w, &[door(3, 0.5), window(0, 0.0), window(2, 0.0)]);
    let desk = chapel.inside(&w, 2.3, 0.45, -0.6);
    w.solid_box(desk, [0.4, 0.45, 0.9], 0.0);
    w.interact(InteractKind::Console, "console", [desk[0] - 0.3, desk[1] + 0.55, desk[2]], -FRAC_PI_2);

    graves(&mut w, &mut rng, zones["graveyard"]);
    let farms = [farm(&mut w, 2.0, 41.0, 2), farm(&mut w, 35.0, -24.0, 1)];
    // The bell that says when the crypts shut.
    let (bx, bz) = (-13.5, -13.5);
    w.solid_box([bx, 3.2, bz], [1.1, 3.2, 1.1], 0.0);
    w.landmarks.push(LandmarkInit { key: "belltower".into(), p: [bx, 0.0, bz], yaw: 0.0 });
    for (s, (gate, _)) in [1.0f32, -1.0].into_iter().zip(CRYPTS) {
        w.breakable(Shutter, [gate[0], FOOT - 3.0, gate[1]], [1.7, 1.3, 0.12], 0.0);
        w.landmarks.push(LandmarkInit { key: "crypt".into(), p: [gate[0], FOOT - 3.0, gate[1]], yaw: if s > 0.0 { std::f32::consts::PI } else { 0.0 } });
    }

    arm(&mut w, &farms[0], Loot::Part(1), 2.4, 2.4);
    arm(&mut w, &farms[1], Loot::Part(3), 2.4, 2.4);
    for (k, what) in [(0, Loot::Shotgun), (1, Loot::Part(0)), (1, Loot::Part(2))] {
        let [x, z] = CRYPTS[k].1;
        let side = if what == Loot::Part(2) { 0.9 } else { -0.9 };
        w.arms.push(([x + side, FOOT - 3.0, z - 1.6 * (z - CRYPTS[k].0[1]).signum()], what));
    }
    let mut spots = vec![];
    for h in &farms {
        spots.extend([(-2.4, 2.6), (2.0, 3.0)].map(|(px, pz)| h.inside(&w, px, 0.0, pz)));
    }
    for (cx, cz) in [(-36.0, -27.0), (-26.0, -16.0)] {
        if open(&w, cx, cz) {
            spots.push([cx, q(w.height_at(cx, cz)), cz]);
        }
    }
    w.treasure = CRYPTS.iter().flat_map(|(gate, end)| [0.35f32, 0.7, 0.98].map(|k| [gate[0] + 0.6 * if k == 0.7 { 1.0 } else { -1.0 }, FOOT - 3.0, gate[1] + (end[1] - gate[1]) * k])).collect();
    for (h, list) in [(&cabins[0], [(-1.6, -1.2), (1.6, 0.9)]), (&cabins[1], [(-1.4, 1.6), (1.3, -1.8)]), (&shed, [(-2.4, 0.6), (2.4, -1.0)])] {
        spots.extend(list.map(|(px, pz)| h.inside(&w, px, 0.0, pz)));
    }
    let [qx, qz, qr] = zones["quarry"];
    for (cx, cz, r, n) in [(sx, sz, 6.5, 5), (qx, qz, qr - 1.5, 7), (x, z, 7.5, 2)] {
        for k in 0..n {
            let a = (k as f32 + rng.range(-0.25, 0.25)) / n as f32 * std::f32::consts::TAU;
            // Round the ring until it lies in the open.
            let Some((px, pz)) = (0..12).map(|t| a + t as f32 * 0.21).map(|a| (cx + a.sin() * r, cz + a.cos() * r)).find(|&(x, z)| open(&w, x, z)) else { continue };
            spots.push([q(px), q(w.height_at(px, pz)), q(pz)]);
        }
    }
    w.spots = spots;
    // Rooms to hide in: a locker in every house, and two sheds with nothing else in them.
    for (h, lx, lz, turn) in [(&cabins[0], 0.9, -1.6, 0.0), (&cabins[1], -1.8, -0.6, FRAC_PI_2), (&farms[0], -3.2, 0.2, FRAC_PI_2), (&farms[1], -3.2, 0.2, FRAC_PI_2), (&chapel, 2.6, 2.2, -FRAC_PI_2)] {
        hide(&mut w, h, lx, lz, turn);
    }
    for (x, z) in [(8.0, 45.0), (-32.0, 28.0)] {
        let shed = House { x, z, turn: 2, half: [1.4, 1.2, 1.4] };
        shed.raise(&mut w, &[door(0, 0.5)]);
        hide(&mut w, &shed, -0.9, -1.0, 0.0);
    }
    poles(&mut w);
    // Crates at the edge of the camp, out of the way of the first walls.
    w.props = WorldData::generate(seed).props.into_iter().map(|mut p| {
        let r = p.p[0].hypot(p.p[2]);
        let k = 15.5 / r;
        (p.p[0], p.p[2]) = (q(p.p[0] * k), q(p.p[2] * k));
        p
    }).filter(|p| open(&w, p.p[0], p.p[2])).collect();
    forest(&mut w, &mut rng, 90, 620);
    w
}
