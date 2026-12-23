//! Blackwater Dam and the Hollow Mine. West: the company town and its morgue. Then the canyon, and over it nothing but the
//! crest of the dam. East: the security room, the turbine hall, the mine under the hill, the lift, and the road out.
use super::dig::{Cut, Passage, dig};
use super::*;
use crate::collapse::Tunnel;
use BreakableKind::*;
use InteractKind as I;

/// Middle line of the canyon and how deep it is. Below `PIT` nobody is saved.
const CANYON_X: f32 = 14.0;
const CANYON_Y: f32 = -18.0;
const PIT: f32 = -9.0;
/// The top of the dam runs along +X at this z.
pub const CREST_Z: f32 = 60.0;
pub const CREST: [f32; 2] = [-14.0, 42.0];
/// Where the fuel core lies.
pub const CORE: [f32; 2] = [66.0, -42.0];
/// The cage of the lift: middle, and how far from it you still ride along.
pub const CAGE: [f32; 3] = [78.0, -84.5, 3.4];
/// The basin below the spillway, and where the array stands in it.
pub const ARENA: [f32; 3] = [104.0, -110.0, 17.0];
pub const NEST: [f32; 2] = [112.0, -112.0];
/// The room at the end of the road.
pub const EXIT: [f32; 2] = [122.0, 4.0];
const DEEP: f32 = -4.0;

pub const TOUR: [[f32; 3]; 12] = [
    [-84.0, 82.0, 0.3],    // the company town
    [-40.0, 81.0, 0.0],    // the morgue chapel
    [-16.0, 60.0, 1.57],   // the crest, from the west
    [16.0, 58.5, 2.4],     // the canyon from above
    [66.0, 64.5, 0.0],     // the security room and its screens
    [92.0, 20.0, 0.2],     // the turbine hall
    [92.0, 4.0, 3.14],     // the mouth of the mine
    [92.0, -22.0, 3.14],   // the first fork
    [66.0, -48.0, 3.14],   // timbers
    [78.0, -78.0, 3.14],   // the lift
    [80.0, -106.0, 0.8],   // the spillway
    [119.0, -40.0, 0.05],  // the road out
];

fn below() -> Vec<Passage> {
    let way = |key, half, pts: &[[f32; 3]]| Passage { key, kind: ZoneKind::Mine, pts: pts.to_vec(), half, land: 0.0, roof: Some(2.8), mask: 0.25 };
    vec![
        way("mouth", 1.9, &[[92.0, 0.0, 5.0], [92.0, DEEP, -8.0], [92.0, DEEP, -30.0]]),
        way("west", 1.8, &[[92.0, DEEP, -30.0], [66.0, DEEP, -34.0], [66.0, DEEP, -70.0], [78.0, DEEP, -72.0]]),
        way("east", 1.8, &[[92.0, DEEP, -30.0], [105.0, DEEP, -36.0], [105.0, DEEP, -68.0], [78.0, DEEP, -72.0]]),
        // The rail runs here. It never falls in.
        way("rail", 2.0, &[[92.0, DEEP, -30.0], [88.0, DEEP, -52.0], [78.0, DEEP, -72.0]]),
        way("shaft", 2.0, &[[78.0, DEEP, -72.0], [78.0, DEEP, -92.0], [78.0, 0.0, -103.0]]),
    ]
}

pub fn build(seed: u32) -> WorldData {
    let mut rng = Rng::new(seed ^ 0xB1AC_4A7E);
    let mut w = terrain(MapId::Site09, &mut rng);
    w.seed = seed;
    let zones = &def(MapId::Site09).zones;
    canyon(&mut w);
    dig(&mut w, &below());
    w.pit = PIT;
    Cut { pts: &[[ARENA[0], 0.0, ARENA[1]]], r: ARENA[2] + 1.0, blend: 6.0 }.apply(&mut w);
    for road in [
        &[[-70.0, 82.0], [-52.0, 80.0]][..],
        &[[-30.0, 76.0], [-16.0, 60.0]],
        &[[44.0, 60.0], [58.0, 60.0], [84.0, 46.0]],
        &[[92.0, 14.0], [92.0, 6.0]],
        &[[78.0, -102.0], [92.0, -112.0], [114.0, -96.0], [120.0, -70.0], [121.0, -6.0]],
    ] {
        w.open.extend(road.windows(2).map(|s| [s[0][0], s[0][1], s[1][0], s[1][1], 3.2]));
    }
    let [tx, tz, _] = zones["town"];
    w.fire([tx, 0.0, tz]);
    w.spawns = ring(&w, tx, tz, 5.0);
    town(&mut w, tx, tz);
    morgue(&mut w, zones["morgue"]);
    crest(&mut w);
    yard(&mut w, zones["yard"]);
    hall(&mut w, zones["hall"]);
    mine(&mut w);
    spillway(&mut w, zones["spill"]);
    forest(&mut w, &mut rng, 120, 760);
    w
}

/// From cliff to cliff, with the dam standing across it.
fn canyon(w: &mut WorldData) {
    let (n, size) = (w.grid, w.size);
    let at = |i: usize| (i as f32 / (n - 1) as f32 - 0.5) * size;
    for i in 0..n * n {
        let (x, z) = (at(i % n), at(i / n));
        let bend = (z * 0.045).sin() * 4.0;
        let d = (x - CANYON_X - bend).abs();
        let rim = 1.0 - smoothstep(20.0, 34.0, d);
        let h = w.heights[i] * (1.0 - rim);
        let k = 1.0 - smoothstep(13.0, 18.0, d);
        w.heights[i] = q(h + (CANYON_Y - h) * k);
    }
    for k in -28..28 {
        let (a, b) = (k as f32 * 5.0, (k + 1) as f32 * 5.0);
        let x = |z: f32| CANYON_X + (z * 0.045).sin() * 4.0;
        w.open.push([x(a), a, x(b), b, 20.0]);
    }
    Cut { pts: &[[CREST[0], 0.0, CREST_Z], [CREST[1], 0.0, CREST_Z]], r: 4.1, blend: 1.4 }.apply(w);
}

fn door(side: u8, at: f32) -> Opening {
    Opening { side, at, half: 0.55, sill: 0.0, top: 2.1, fill: Some(Door) }
}
fn window(side: u8, at: f32) -> Opening {
    Opening { side, at, half: 0.6, sill: 1.0, top: 1.9, fill: Some(Window) }
}
fn gate(side: u8, at: f32, half: f32, top: f32) -> Opening {
    Opening { side, at, half, sill: 0.0, top, fill: None }
}
fn put(w: &mut WorldData, h: &House, kind: InteractKind, key: &str, p: [f32; 3], turn: f32) {
    let at = h.inside(w, p[0], p[1], p[2]);
    w.interact(kind, key, at, h.yaw() + turn);
}
/// A locker against a wall: a thing to use, and a solid at its back so that nobody stands in it by accident.
fn locker(w: &mut WorldData, h: &House, x: f32, z: f32, turn: f32) {
    let yaw = h.yaw() + turn;
    let p = h.inside(w, x, 0.0, z);
    w.interact(I::Locker, "locker", [p[0], p[1] + 1.0, p[2]], yaw);
    w.solid_box([p[0], p[1] + 1.0, p[2]], [0.38, 1.0, 0.34], yaw);
}
fn drum(w: &mut WorldData, x: f32, z: f32) {
    let y = w.height_at(x, z);
    w.breakable(Drum, [x, y, z], [0.29, 0.44, 0.29], 0.0);
}

fn town(w: &mut WorldData, x: f32, z: f32) {
    let foreman = House { x: x - 14.0, z: z + 8.0, turn: 0, half: [3.0, 1.35, 2.6] };
    foreman.raise(w, &[door(2, 0.5), window(1, 0.4), window(3, 0.4)]);
    put(w, &foreman, I::Keycard, "morgue", [-2.4, 0.9, 1.8], 0.0);
    put(w, &foreman, I::Note, "roster", [2.2, 1.4, 2.5], 0.0);
    arm(w, &foreman, Loot::Part(1), 2.0, -1.4);
    locker(w, &foreman, 0.6, 2.2, std::f32::consts::PI);
    for (dx, dz, turn) in [(13.0, 9.0, 0), (14.0, -9.0, 2), (-13.0, -10.0, 2)] {
        let h = House { x: x + dx, z: z + dz, turn, half: [2.6, 1.3, 2.6] };
        h.raise(w, &[door(2, 0.5), window(0, 0.0)]);
        locker(w, &h, -1.6, 2.2, std::f32::consts::PI);
        if dx > 13.5 {
            put(w, &h, I::Note, "curtains", [1.6, 0.9, 2.0], 0.0);
        }
    }
    for (dx, dz) in [(8.0, -7.0), (-7.5, 12.0)] {
        drum(w, x + dx, z + dz);
    }
}

/// The company could not decide which it needed more.
fn morgue(w: &mut WorldData, [x, z, _]: [f32; 3]) {
    let h = House { x, z, turn: 0, half: [4.0, 2.0, 7.0] };
    h.raise(w, &[gate(2, 0.5, 1.0, 2.3), window(1, -3.0), window(3, -3.0), window(1, 3.0)]);
    let p = h.inside(w, 0.5, 0.0, -7.12);
    w.breakable(Shutter, p, [1.0, 1.15, 0.08], 0.0);
    let p = h.inside(w, 2.0, 1.3, -7.4);
    w.interact(I::Terminal, "morgue", p, 0.0);
    put(w, &h, I::Note, "shift_c", [0.0, 1.1, 5.6], 0.0);
    put(w, &h, I::Note, "shift_a", [-3.4, 1.1, 1.0], 0.0);
    arm(w, &h, Loot::Part(3), -2.8, 5.4);
    for k in 0..3 {
        locker(w, &h, 3.5, 0.5 + k as f32 * 1.4, -std::f32::consts::FRAC_PI_2);
    }
    for k in 0..2 {
        let p = h.inside(w, 0.0, 0.45, 1.2 + k as f32 * 2.4);
        w.solid_box(p, [1.0, 0.45, 0.4], 0.0);
    }
    w.zones.push(ZoneInit { key: "morgue".into(), kind: ZoneKind::Chapel, p: [x, 2.0, z], half: [4.0, 2.1, 7.0], yaw: 0.0, mask: 0.2 });
}

/// Seven metres of concrete, grates on both sides, and lamps somebody may prefer to be out.
fn crest(w: &mut WorldData) {
    let (a, b) = (CREST[0] - 3.0, CREST[1] + 3.0);
    let mid = (a + b) * 0.5;
    // Knee-high kerbs with gaps, where the grates begin.
    for side in [-1.0f32, 1.0] {
        let z = CREST_Z + side * 3.3;
        let mut x = a;
        while x < b - 1.0 {
            let len = 6.0f32.min(b - x);
            w.solid_box([x + len * 0.5, 0.22, z], [len * 0.5, 0.24, 0.12], 0.0);
            x += len + 2.4;
        }
        for k in 0..3 {
            let x = CREST[0] + 12.0 + k as f32 * 16.0;
            w.avoid.push(w.solids.len());
            w.solid_box([x, -0.06, z + side * 1.5], [2.6, 0.06, 1.55], 0.0);
        }
    }
    for k in 0..4 {
        let x = CREST[0] + 4.0 + k as f32 * 15.5;
        w.breakable(Floodlight, [x, 0.0, CREST_Z + if k % 2 == 0 { 2.7 } else { -2.7 }], [0.35, 1.6, 0.35], if k % 2 == 0 { std::f32::consts::PI } else { 0.0 });
    }
    // The gatehouse: a wall across the west end, one shutter in it.
    let x = CREST[0] - 1.5;
    for side in [-1.0f32, 1.0] {
        w.solid_box([x, 1.6, CREST_Z + side * 3.4], [0.2, 1.6, 1.9], 0.0);
    }
    w.solid_box([x, 2.9, CREST_Z], [0.2, 0.3, 1.5], 0.0);
    w.breakable(Shutter, [x, 0.0, CREST_Z], [1.5, 1.3, 0.1], std::f32::consts::FRAC_PI_2);
    w.interact(I::Terminal, "crest", [x - 0.3, 1.3, CREST_Z + 2.4], -std::f32::consts::FRAC_PI_2);
    w.zones.push(ZoneInit { key: "crest".into(), kind: ZoneKind::Dam, p: [mid, 2.0, CREST_Z], half: [(b - a) * 0.5, 3.0, 6.0], yaw: 0.0, mask: 0.3 });
}

fn yard(w: &mut WorldData, [x, z, _]: [f32; 3]) {
    let h = House { x, z: z + 5.0, turn: 0, half: [4.0, 1.5, 3.0] };
    h.raise(w, &[door(2, 0.5), window(2, -2.4), door(1, -0.5)]);
    put(w, &h, I::Pa, "security", [-2.0, 1.0, 2.4], 0.0);
    put(w, &h, I::Note, "shift_b", [3.4, 1.0, 2.2], 0.0);
    arm(w, &h, Loot::Shotgun, 2.8, 1.0);
    locker(w, &h, -3.4, 0.0, std::f32::consts::FRAC_PI_2);
    for (k, key) in ["screen_hall", "screen_mine"].into_iter().enumerate() {
        let p = h.inside(w, -0.6 + k as f32 * 1.6, 1.6, 2.9);
        w.landmarks.push(LandmarkInit { key: key.into(), p, yaw: h.yaw() + std::f32::consts::PI });
    }
    for (x, z, yaw) in [(84.0, 40.0, 2.5), (92.0, 8.5, 3.1), (-60.0, 70.0, 1.0), (92.0, -112.0, 0.6)] {
        let y = w.height_at(x, z);
        w.landmarks.push(LandmarkInit { key: "speaker".into(), p: [x, q(y + 4.2), z], yaw });
        w.solid_box([x, y + 2.1, z], [0.09, 2.1, 0.09], yaw);
    }
    for (dx, dz) in [(9.0, -4.0), (10.0, -4.6), (-9.0, 1.0)] {
        drum(w, x + dx, z + dz);
    }
}

fn hall(w: &mut WorldData, [x, z, _]: [f32; 3]) {
    let h = House { x, z, turn: 0, half: [9.0, 3.4, 11.0] };
    h.raise(w, &[gate(0, 0.5, 1.6, 2.8), gate(2, 0.5, 1.6, 2.8), door(3, 4.5), window(1, 0.0), window(1, 6.0)]);
    // Three machines down the middle. Between them and the walls there is room for two.
    for k in 0..3 {
        let p = h.inside(w, 0.0, 1.3, -6.4 + k as f32 * 6.4);
        w.solid_box(p, [2.2, 1.3, 1.9], 0.0);
        w.landmarks.push(LandmarkInit { key: "turbine".into(), p: [p[0], 0.0, p[2]], yaw: 0.0 });
    }
    put(w, &h, I::Switch, "breaker", [8.7, 1.4, 3.0], -std::f32::consts::FRAC_PI_2);
    arm(w, &h, Loot::Part(2), -7.4, -8.6);
    locker(w, &h, 8.5, -6.0, -std::f32::consts::FRAC_PI_2);
    locker(w, &h, 8.5, -7.4, -std::f32::consts::FRAC_PI_2);
    w.zones.push(ZoneInit { key: "hall".into(), kind: ZoneKind::Turbine, p: [x, 3.4, z], half: [9.0, 3.5, 11.0], yaw: 0.0, mask: 0.85 });
    for (dx, dz) in [(-7.8, 9.0), (-7.8, 8.2)] {
        drum(w, x + dx, z + dz);
    }
}

fn mine(w: &mut WorldData) {
    // Opens with the breaker.
    w.breakable(Shutter, [92.0, DEEP, -9.5], [1.85, 1.3, 0.12], 0.0);
    w.rails.push(vec![[91.4, DEEP, -31.0], [88.0, DEEP, -52.0], [79.0, DEEP, -71.0]]);
    for (x, z) in [(66.0, -56.0), (105.0, -52.0)] {
        let first = w.breakables.len() as u32 + 1;
        for (dx, dz) in [(-1.45, -1.2), (1.45, 0.0), (-1.45, 1.2)] {
            w.breakable(Support, [x + dx, DEEP, z + dz], [0.13, 1.35, 0.13], 0.0);
        }
        w.breakable(Rockfall, [x, DEEP, z], [1.95, 1.4, 1.5], 0.0);
        w.tunnels.push(Tunnel { supports: [first, first + 1, first + 2], rock: first + 3 });
    }
    for (x, z) in [(67.2, -38.0), (103.8, -60.0)] {
        drum(w, x, z);
    }
    w.interact(I::Note, "timbers", [93.6, DEEP + 1.4, -16.0], -std::f32::consts::FRAC_PI_2);
    let [x, z, _] = CAGE;
    w.interact(I::FuseSlot, "core_lift", [x + 1.8, DEEP + 1.2, z + 7.0], -std::f32::consts::FRAC_PI_2);
    w.interact(I::Switch, "lift", [x + 1.7, DEEP + 1.3, z], -std::f32::consts::FRAC_PI_2);
    for side in [1.0f32, -1.0] {
        w.breakable(Shutter, [x, DEEP, z + side * 4.0], [1.95, 1.35, 0.1], 0.0);
    }
    w.landmarks.push(LandmarkInit { key: "lift".into(), p: [x, DEEP, z], yaw: 0.0 });
}

fn spillway(w: &mut WorldData, [x, z, _]: [f32; 3]) {
    let shed = House { x: x + 6.0, z: z - 4.0, turn: 0, half: [2.2, 1.3, 2.2] };
    shed.raise(w, &[door(0, 0.5), window(3, 0.0)]);
    put(w, &shed, I::Gate, "blast", [-1.8, 1.2, -1.4], std::f32::consts::FRAC_PI_2);
    put(w, &shed, I::Note, "waiver9", [1.7, 1.0, -1.6], 0.0);
    arm(w, &shed, Loot::Part(0), 1.2, 1.2);
    w.carts = vec![([x + 1.0, 0.0, z + 1.5], 1.2)];
    let out = House { x: EXIT[0], z: EXIT[1], turn: 0, half: [4.0, 2.2, 6.0] };
    out.raise(w, &[gate(2, 0.0, 2.2, 3.2)]);
    w.breakable(Shutter, [EXIT[0], 0.0, EXIT[1] - 6.12], [2.2, 1.6, 0.12], 0.0);
    w.landmarks.push(LandmarkInit { key: "blast".into(), p: [EXIT[0], 0.0, EXIT[1] - 6.12], yaw: std::f32::consts::PI });
    for (dx, dz) in [(4.0, 5.0), (5.0, 5.4)] {
        drum(w, x + dx, z + dz);
    }
}
