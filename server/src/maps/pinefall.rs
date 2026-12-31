//! Oakhaven, the Sunken Parish. The clearing with the campfire is where it begins. From there: the village and its drowned
//! quay, the quarantine trenches, the chapel with the ossuary under its yard, the caves with the falls, the pump house, the
//! sluice, and the causeway to the landing, which lies under water until somebody turns the wheel.
use super::dig::{Cut, Passage, along, dig};
use super::*;
use BreakableKind::*;
use InteractKind as I;

/// Middle and radius of the water at the quay and of the moat round the landing.
pub const QUAY: [f32; 3] = [-12.0, 34.0, 22.0];
pub const MOAT: [f32; 3] = [-98.0, -98.0, 42.0];
/// From the sluice to the landing: the top of the causeway.
/// The Matriarch's ground, and where she lies under the water until it is gone.
pub const ARENA: [f32; 3] = [-98.0, -98.0, 34.0];
pub const NEST: [f32; 2] = [-79.0, -79.0];
pub const CAUSEWAY: [[f32; 3]; 4] = [[-68.0, 0.0, -68.0], [-72.5, -2.1, -72.5], [-85.0, -2.1, -85.0], [-90.0, 0.0, -90.0]];
/// Where the two cores lie at the start: in the ossuary and in the boathouse.
pub const CORES: [[f32; 2]; 2] = [[98.0, 94.0], [-14.0, 37.0]];
/// Twelve places to look at, and which way: x, z, yaw. The browser gate takes a picture at each.
pub const TOUR: [[f32; 3]; 12] = [
    [-86.0, 80.0, 1.8],  // the clearing
    [-46.0, 58.0, 0.6],  // the village street
    [-54.0, 55.0, 3.1],  // the barn and its loft
    [-20.0, 27.0, 0.5],  // the drowned quay
    [-6.0, 60.5, 1.57],  // the cellar tunnel
    [14.0, 56.0, 0.9],   // the trench
    [56.0, 38.5, 1.57],  // the nave
    [80.5, 58.0, 0.0],   // the ossuary
    [38.0, -13.5, 3.9],  // the cave
    [14.0, -28.0, 4.7],  // the falls
    [-64.0, 12.0, 3.3],  // the pump house
    [-66.0, -66.0, 3.9], // the causeway
];
const QUAY_Y: f32 = -1.1;

fn way(key: &'static str, kind: ZoneKind, half: f32, roof: Option<f32>, mask: f32, pts: &[[f32; 3]]) -> Passage {
    Passage { key, kind, pts: pts.to_vec(), half, land: 0.0, roof, mask }
}

fn below() -> Vec<Passage> {
    use ZoneKind::*;
    vec![
        // From the parson's cellar into what the quarantine dug, and out at the chapel yard. Two ways up on the way.
        way("cellar", Crypt, 1.5, Some(2.5), 0.3, &[[-19.0, 0.0, 60.5], [-12.0, -2.4, 60.5], [0.0, -2.4, 60.5]]),
        way("trench", Trench, 1.6, None, 0.0, &[[0.0, -2.4, 60.5], [10.0, -2.2, 52.5], [20.0, -2.2, 60.5], [30.0, -2.2, 48.5], [38.0, -2.2, 52.5], [45.0, 0.0, 47.0]]),
        way("trench_a", Trench, 1.6, None, 0.0, &[[10.0, -2.2, 52.5], [10.0, 0.0, 44.0]]),
        way("trench_b", Trench, 1.6, None, 0.0, &[[20.0, -2.2, 60.5], [20.0, 0.0, 69.0]]),
        // Bones under the chapel yard: in by the ramp, round, and out behind the apse.
        way("ossuary", Crypt, 1.6, Some(2.5), 0.4, &[[80.5, 0.0, 44.0], [80.5, -3.2, 55.0], [80.5, -3.2, 76.0], [98.0, -3.2, 76.0], [98.0, -3.2, 90.0]]),
        way("ossuary_end", Crypt, 3.6, Some(2.7), 0.4, &[[98.0, -3.2, 92.0], [98.0, -3.2, 94.0]]),
        way("ossuary_back", Crypt, 1.6, Some(2.5), 0.4, &[[80.5, -3.2, 76.0], [66.0, -3.2, 76.0], [57.0, 0.0, 66.0]]),
        // Through the hill to the pumps, past the falls, where nobody hears anything.
        way("cave_in", Cave, 1.9, Some(2.6), 0.3, &[[48.0, 0.0, -2.0], [40.0, -3.0, -12.0], [26.0, -3.0, -22.0]]),
        way("falls", Waterfall, 6.5, Some(4.4), 0.8, &[[9.0, -3.0, -28.0], [11.0, -3.0, -28.0]]),
        way("cave_mid", Cave, 1.9, Some(2.6), 0.3, &[[26.0, -3.0, -22.0], [16.0, -3.0, -27.0]]),
        way("cave_out", Cave, 1.9, Some(2.6), 0.3, &[[4.0, -3.0, -28.0], [-14.0, -3.0, -24.0], [-24.0, 0.0, -14.0]]),
        // Low enough to need your knees, and no monster follows.
        way("squeeze", Cave, 1.5, Some(2.6), 0.3, &[[26.0, -3.0, -22.0], [26.0, -3.0, -40.0], [10.0, -3.0, -40.0], [10.0, -3.0, -33.0]]),
    ]
}

pub fn build(seed: u32) -> WorldData {
    let mut rng = Rng::new(seed ^ 0x9149_EFA1);
    let mut w = terrain(MapId::Pinefall, &mut rng);
    w.seed = seed;
    let zones = &def(MapId::Pinefall).zones;

    // The ground: a bank round each water, then its bed, then the causeway on top of that.
    let [qx, qz, qr] = QUAY;
    Cut { pts: &[[qx, 0.0, qz]], r: qr, blend: 6.0 }.apply(&mut w);
    Cut { pts: &[[qx, QUAY_Y, qz]], r: qr - 7.0, blend: 4.0 }.apply(&mut w);
    let ring: Vec<[f32; 3]> = (0..=40)
        .map(|k| {
            let a = k as f32 / 40.0 * std::f32::consts::TAU;
            [MOAT[0] + a.sin() * 28.0, -3.6, MOAT[1] + a.cos() * 28.0]
        })
        .filter(|p| w.edge(p[0], p[2]) < w.limit + 3.0)
        .collect();
    let bank: Vec<[f32; 3]> = ring.iter().map(|p| [p[0], 0.0, p[2]]).collect();
    moat(&mut w, &bank, 14.0, 5.0);
    moat(&mut w, &ring, 8.0, 5.0);
    Cut { pts: &CAUSEWAY, r: 2.4, blend: 2.0 }.apply(&mut w);
    w.pools = vec![QUAY, MOAT];
    dig(&mut w, &below());
    // The low place in the squeeze.
    w.solid_box([10.0, -1.05, -36.5], [1.5, 0.65, 1.0], 0.0);
    // Roads of mud: nothing grows on them.
    for road in [
        &[[-80.0, 80.0], [-60.0, 68.0], [-18.0, 66.0]][..],
        &[[-44.0, 44.0], [-58.0, 16.0]],
        &[[-24.0, 44.0], [-32.0, 48.0]],
        &[[-64.0, -12.0], [-58.0, -50.0]],
        &[[-24.0, -14.0], [-52.0, -4.0]],
        &[[56.0, 24.0], [48.0, 0.0]],
        &[[8.0, 40.0], [48.0, 36.0]],
    ] {
        w.open.extend(road.windows(2).map(|s| [s[0][0], s[0][1], s[1][0], s[1][1], 2.6]));
    }

    let [cx, cz, _] = zones["camp"];
    w.fire([cx, 0.0, cz]);
    w.spawns = ring_of(&w, cx, cz);
    camp(&mut w, cx, cz);
    village(&mut w);
    chapel(&mut w, zones["chapel"]);
    works(&mut w, zones["pumps"], zones["sluice"]);
    w.carts = vec![([cx + 9.0, 0.0, cz + 5.0], 1.9), ([-94.0, 0.0, -104.0], 0.8)];
    w.traps = [[-30.5, 47.0], [14.0, 74.0], [70.0, 60.0], [-40.0, -30.0], [40.0, 8.0], [-52.0, 30.0]].map(|[x, z]| ([x, q(w.height_at(x, z)), z], 0.4)).to_vec();
    for [x, z] in [[3.5, -28.0], [16.0, -30.5], [-12.0, -24.0]] {
        w.perches.push([x, q(w.height_at(x, z) + 2.1), z]);
    }
    old_wood(&mut w, &mut rng, 130, 1700);
    // What the woods have kept: client/src/world/props/landmarks.ts draws them at the same places. After the forest, so that no tree moves.
    for (x, z, yaw, half) in PROPS {
        let y = w.height_at(x, z);
        w.solid_box([x, y + half[1], z], half, yaw);
    }
    w
}

/// Where the props stand, in the order of the client's table. For the test that holds the two together.
pub fn props() -> impl Iterator<Item = [f32; 2]> {
    PROPS.iter().map(|p| [p.0, p.1])
}

type Prop = (f32, f32, f32, [f32; 3]);
const LOG: [f32; 3] = [1.0, 0.21, 0.26];
const POST: [f32; 3] = [0.16, 0.90, 0.16];
const BARREL: [f32; 3] = [0.31, 0.45, 0.31];
const CROSS: [f32; 3] = [0.44, 1.10, 0.44];
const BONES: [f32; 3] = [0.36, 0.14, 0.32];
const SKULL: [f32; 3] = [0.25, 0.22, 0.25];
/// x, z, yaw, half of the box.
const PROPS: [Prop; 21] = [
    (-83.0, 77.0, 0.7, LOG),
    (-80.5, 78.5, 2.2, POST),
    (-60.0, 72.5, 1.2, POST),
    // The well and the hand cart of the village.
    (-42.5, 69.5, 0.35, [1.10, 1.15, 0.95]),
    (-47.8, 61.2, 0.85, [0.62, 0.68, 1.25]),
    (-48.6, 64.8, 0.3, BARREL),
    (-34.0, 66.8, -0.35, CROSS),
    (-39.0, 63.0, -1.4, POST),
    // The boat, on its side.
    (-30.5, 45.5, 0.55, [0.55, 0.60, 1.50]),
    (-30.5, 51.5, 1.1, BARREL),
    (-29.5, 48.5, 0.2, POST),
    (-49.5, 47.0, 0.4, BONES),
    (-50.1, 46.6, 1.9, SKULL),
    (-48.9, 46.5, -0.7, SKULL),
    // The yard of the chapel.
    (54.0, 46.0, 0.9, CROSS),
    (52.8, 49.6, 2.7, POST),
    (55.2, 48.0, 2.1, BONES),
    // The yard of the pump house.
    (-68.2, 10.2, 0.4, BARREL),
    (-69.4, 10.9, 1.9, BARREL),
    (-62.0, 13.5, -0.7, POST),
    (-64.0, -61.0, 1.9, LOG),
];

fn ring_of(w: &WorldData, x: f32, z: f32) -> Vec<([f32; 3], f32)> {
    ring(w, x, z, 5.0)
}

/// Like `Cut::apply`, but the cliff stays: the water runs up to its foot.
fn moat(w: &mut WorldData, pts: &[[f32; 3]], r: f32, blend: f32) {
    let (n, size, limit) = (w.grid, w.size, w.limit);
    let at = |i: usize| (i as f32 / (n - 1) as f32 - 0.5) * size;
    for i in 0..n * n {
        let (x, z) = (at(i % n), at(i / n));
        let (d, y) = along(pts, x, z);
        let k = (1.0 - smoothstep(r, r + blend, d)) * (1.0 - smoothstep(limit - 2.0, limit + 1.0, w.edge(x, z)));
        w.heights[i] = q(w.heights[i] + (y - w.heights[i]) * k);
    }
    w.open.extend(pts.windows(2).map(|s| [s[0][0], s[0][2], s[1][0], s[1][2], r]));
}

fn door(side: u8, at: f32) -> Opening {
    Opening { side, at, half: 0.55, sill: 0.0, top: 2.1, fill: Some(Door) }
}
fn window(side: u8, at: f32) -> Opening {
    Opening { side, at, half: 0.6, sill: 1.0, top: 1.9, fill: Some(Window) }
}
/// Wide enough for a brute, or for two people with something heavy.
fn gate(side: u8, at: f32) -> Opening {
    Opening { side, at, half: 1.2, sill: 0.0, top: 2.5, fill: None }
}
fn put(w: &mut WorldData, h: &House, kind: InteractKind, key: &str, p: [f32; 3], turn: f32) {
    let at = h.inside(w, p[0], p[1], p[2]);
    w.interact(kind, key, at, h.yaw() + turn);
}

/// A locker against a wall.
fn locker(w: &mut WorldData, h: &House, x: f32, z: f32, turn: f32) {
    let (p, yaw) = (h.inside(w, x, 1.0, z), h.yaw() + turn);
    w.interact(I::Locker, "locker", p, yaw);
    w.solid_box(p, [0.38, 1.0, 0.34], yaw);
}

fn camp(w: &mut WorldData, cx: f32, cz: f32) {
    let cabin = House { x: cx + 1.0, z: cz - 9.0, turn: 0, half: [2.6, 1.3, 2.0] };
    cabin.raise(w, &[door(0, 1.5), window(0, -1.0), window(1, 0.0), window(3, 0.4)]);
    put(w, &cabin, I::Note, "rules", [0.6, 1.5, 1.95], 0.0);
    put(w, &cabin, I::Note, "ranger1", [-1.6, 0.9, -1.4], 0.6);
    put(w, &cabin, I::Radio, "cabin", [0.4, 0.95, -1.6], 0.0);
    locker(w, &cabin, 1.9, -1.6, 0.0);
    put(w, &cabin, I::Fuse, "generator", [-2.0, 0.8, 1.2], 0.0);
}

/// Six houses round one street. The quay below them has been under water since the pumps stopped.
fn village(w: &mut WorldData) {
    let butcher = House { x: -54.0, z: 72.0, turn: 0, half: [2.6, 1.3, 3.0] };
    butcher.raise(w, &[door(2, 0.5), window(1, 0.6), window(3, -0.6)]);
    locker(w, &butcher, -1.4, 2.6, std::f32::consts::PI);
    put(w, &butcher, I::Note, "butcher", [1.6, 0.9, 2.2], 0.0);
    let clinic = House { x: -40.0, z: 78.0, turn: 0, half: [3.6, 1.35, 2.6] };
    clinic.raise(w, &[door(2, 1.5), window(2, -1.4), window(1, 0.0)]);
    put(w, &clinic, I::Note, "waiver", [-3.0, 0.9, 1.8], 0.4);
    locker(w, &clinic, 1.0, 2.2, std::f32::consts::PI);
    arm(w, &clinic, Loot::Part(3), -2.4, -1.4);
    let shack = House { x: -27.0, z: 74.0, turn: 0, half: [2.0, 1.25, 2.0] };
    shack.raise(w, &[door(2, 0.5), window(3, 0.4)]);
    put(w, &shack, I::Radio, "parish", [-1.4, 0.95, 1.5], 0.0);
    put(w, &shack, I::Pa, "parish", [1.0, 0.95, 1.5], 0.0);
    let barn = House { x: -54.0, z: 54.0, turn: 0, half: [4.0, 2.4, 4.6] };
    barn.raise(w, &[gate(1, 0.5), window(0, -2.0)]);
    // Half a floor above the stalls. One of the animals on it is not stuffed.
    let loft = barn.inside(w, 0.0, 2.75, -3.2);
    w.solid_box(loft, [3.9, 0.08, 1.3], 0.0);
    let perch = barn.inside(w, -1.5, 2.9, -2.6);
    w.perches.push(perch);
    put(w, &barn, I::Note, "taxidermist", [3.2, 1.0, 3.8], 0.0);
    arm(w, &barn, Loot::Shotgun, 2.6, 2.6);
    let parson = House { x: -26.0, z: 60.0, turn: 0, half: [3.0, 1.35, 2.6] };
    parson.raise(w, &[door(3, -0.5), door(1, 0.5), window(0, 0.6)]);
    put(w, &parson, I::Note, "parson", [-1.8, 0.9, -2.0], 0.0);
    locker(w, &parson, 0.0, -2.2, 0.0);
    arm(w, &parson, Loot::Part(0), 1.8, -1.4);
    let boat = House { x: -14.0, z: 36.0, turn: 0, half: [3.6, 1.6, 4.6] };
    boat.raise(w, &[gate(3, 0.5), door(0, 1.5), window(1, -1.5)]);
    put(w, &boat, I::Note, "ranger2", [3.0, 1.1, 3.6], 0.0);
    arm(w, &boat, Loot::Part(1), -2.4, 3.2);
    for (x, z, yaw) in [(-46.0, 66.0, 0.8), (-18.0, 48.0, 2.6), (52.0, 52.0, 3.9), (-52.0, -12.0, 0.4)] {
        let y = w.height_at(x, z);
        w.landmarks.push(LandmarkInit { key: "speaker".into(), p: [x, q(y + 4.2), z], yaw });
        w.solid_box([x, y + 2.1, z], [0.09, 2.1, 0.09], yaw);
    }
}

/// Long nave, doors to the west, a bell rope by the altar.
fn chapel(w: &mut WorldData, [x, z, _]: [f32; 3]) {
    let nave = House { x, z, turn: 1, half: [4.5, 3.2, 8.0] };
    nave.raise(w, &[gate(2, 0.5), door(0, -2.5), window(1, -4.0), window(1, 0.0), window(1, 4.0), window(3, -4.0), window(3, 0.0), window(3, 4.0)]);
    for row in 0..5 {
        for side in [-1.0, 1.0] {
            let p = nave.inside(w, side * 2.7, 0.45, -4.6 + row as f32 * 2.0);
            w.solid_box(p, [1.2, 0.45, 0.22], nave.yaw());
        }
    }
    put(w, &nave, I::Switch, "bell", [3.6, 1.3, 7.0], 0.0);
    put(w, &nave, I::Note, "bell", [0.4, 1.1, 6.6], 0.0);
    let p = nave.inside(w, 0.0, 6.9, 6.0);
    w.landmarks.push(LandmarkInit { key: "bell".into(), p, yaw: nave.yaw() });
    w.zones.push(ZoneInit { key: "nave".into(), kind: ZoneKind::Chapel, p: [x, 3.2, z], half: [8.0, 3.3, 4.5], yaw: 0.0, mask: 0.2 });
}

fn works(w: &mut WorldData, [px, pz, _]: [f32; 3], [sx, sz, _]: [f32; 3]) {
    let hall = House { x: px - 4.0, z: pz - 2.0, turn: 0, half: [5.0, 1.9, 4.0] };
    hall.raise(w, &[gate(0, 0.5), door(1, 0.5), door(2, -2.5), window(3, 1.0), window(0, -3.0), window(0, 3.6)]);
    put(w, &hall, I::FuseSlot, "core_a", [-4.7, 1.2, -1.6], std::f32::consts::FRAC_PI_2);
    put(w, &hall, I::FuseSlot, "core_b", [-4.7, 1.2, 1.6], std::f32::consts::FRAC_PI_2);
    locker(w, &hall, 4.6, -2.4, -std::f32::consts::FRAC_PI_2);
    let p = hall.inside(w, 0.0, 0.8, 0.0);
    w.solid_box(p, [1.6, 0.8, 0.9], 0.0);
    w.landmarks.push(LandmarkInit { key: "pump".into(), p: [p[0], 0.0, p[2]], yaw: 0.0 });

    let shed = House { x: px + 9.0, z: pz + 5.0, turn: 1, half: [2.2, 1.25, 2.6] };
    shed.raise(w, &[door(0, 0.5), window(1, 0.6)]);
    let fuse = shed.inside(w, -2.05, 1.0, -1.0);
    w.breakable(Fusebox, fuse, [0.3, 0.4, 0.12], shed.yaw() + std::f32::consts::FRAC_PI_2);
    put(w, &shed, I::FuseSlot, "generator", [-1.7, 1.2, -1.0], 0.0);
    put(w, &shed, I::Switch, "floodlights", [1.9, 1.3, -1.6], 0.0);
    arm(w, &shed, Loot::Part(2), 1.0, 1.6);
    for (dx, dz) in [(-1.0, 11.0), (-12.0, 8.0), (3.0, -10.0)] {
        w.breakable(Floodlight, [px + dx, 0.0, pz + dz], [0.35, 1.6, 0.35], f32::atan2(-dx, -dz));
    }

    let wheel = House { x: sx, z: sz, turn: 0, half: [2.6, 1.3, 2.6] };
    wheel.raise(w, &[door(0, 0.5), gate(2, -0.5), window(1, 0.0)]);
    put(w, &wheel, I::Gate, "sluice", [2.2, 1.1, 1.4], -std::f32::consts::FRAC_PI_2);
}
