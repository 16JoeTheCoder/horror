//! Camp Endless: a wide flat camp to fortify, and three places worth the walk for scrap.
use super::*;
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

pub fn build(seed: u32) -> WorldData {
    let mut rng = Rng::new(seed ^ 0xE4D1_E550);
    let mut w = terrain(MapId::Endless, &mut rng);
    w.seed = seed;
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

    let mut spots = vec![];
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
    // Crates at the edge of the camp, out of the way of the first walls.
    w.props = WorldData::generate(seed).props.into_iter().map(|mut p| {
        let r = p.p[0].hypot(p.p[2]);
        let k = 15.5 / r;
        (p.p[0], p.p[2]) = (q(p.p[0] * k), q(p.p[2] * k));
        p
    }).collect();
    forest(&mut w, &mut rng, 34, 270);
    w
}
