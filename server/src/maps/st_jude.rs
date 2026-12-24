//! CS14: St. Jude, a morgue and an asylum round one glass room. Four wings at one level, a raised hub that looks into all of
//! them, a catwalk over the boilers, and what lies four metres under the north-west yard. One height of ground everywhere,
//! so the basement keeps to its own corner; the shafts into the booth are the business of `watch.rs`.
use std::f32::consts::{FRAC_PI_2, FRAC_PI_4, PI};

use super::dig::{Cut, Passage, dig};
use super::{House, Opening, arm, forest, terrain};
use crate::constants::MAX_PLAYERS;
use crate::director::Loot;
use crate::protocol::BreakableKind::*;
use crate::protocol::{InteractKind as I, LandmarkInit, MapId, TreeInit, ZoneInit, ZoneKind};
use crate::world::{Rng, WorldData, q};

/// Floor of the glass room, of the sub-morgue and of the catwalk.
pub const CORE: f32 = 2.4;
pub const DEEP: f32 = -4.0;
pub const WALK: f32 = 4.0;
/// Apothem of the glass room, half width of the hall round it, and where the wings begin.
pub const GLASS: f32 = 7.0;
const HUB: f32 = 17.0;
const WING: f32 = 17.5;
/// Where the operator stands, and how far the desk is heard and used.
pub const DESK: [f32; 3] = [0.0, CORE, 3.2];
/// Blast doors of wings A to D (north, east, south, west), from the hub outward.
pub const DOORS: [[f32; 3]; 4] = [[0.0, WING - 0.14, 0.0], [WING - 0.14, 0.0, FRAC_PI_2], [0.0, 0.14 - WING, PI], [0.14 - WING, 0.0, -FRAC_PI_2]];
/// The bulkhead of the transformer vault, and the main gate.
pub const VAULT: [f32; 2] = [-45.75, 0.5];
pub const GATE: [f32; 2] = [68.12, 0.5];
/// Out there it is morning. Radius of the place, too.
pub const OUT: [f32; 3] = [77.0, 0.5, 6.5];
/// Where they come from in each wing, and below.
pub const HOLES: [&[[f32; 2]]; 5] = [&[[-5.0, 57.0], [14.5, 34.0], [6.0, 48.0]], &[[65.0, 7.5], [65.0, -7.5]], &[[-6.0, -61.0], [6.5, -61.0], [-7.0, -43.0]], &[[-43.5, -6.5], [-33.0, -6.8]], &[[-34.0, 54.0], [-34.0, 23.0], [-50.5, 36.0]]];
/// What the booth's two holes lead to: the hatch at the back wall, the grate in the ceiling. Inside, and outside.
pub const SHAFTS: [[[f32; 2]; 2]; 2] = [[[-4.1, 4.1], [-34.0, 40.0]], [[-4.6, 0.5], [-20.0, 6.0]]];
/// Pairs of switches that must be thrown together.
pub const PAIRS: usize = 3;
pub const TOUR: [[f32; 3]; 12] = [
    [0.0, 2.6, 0.0],       // the desk
    [0.0, 19.5, 0.0],      // the autopsy hall
    [2.0, 48.5, 0.0],      // the drawers
    [10.5, 38.5, 1.57],    // the furnace
    [20.0, 0.0, 1.57],     // the long corridor
    [65.0, -6.0, 0.0],     // the junction
    [0.0, -19.5, 3.14],    // the ward
    [0.0, -48.5, 3.14],    // the baths
    [-20.0, -4.0, -1.57],  // the boilers
    [-48.0, 0.5, -1.57],   // the vault
    [-30.0, 52.5, -1.57],  // the sub-morgue
    [14.0, 0.5, 1.57],     // a blast door from inside
];

fn mark(w: &mut WorldData, key: &str, p: [f32; 3], yaw: f32) {
    w.landmarks.push(LandmarkInit { key: key.into(), p: p.map(q), yaw: q(yaw) });
}
fn gap(side: u8, at: f32, half: f32, top: f32) -> Opening {
    Opening { side, at, half, sill: 0.0, top, fill: None }
}
fn door(side: u8, at: f32) -> Opening {
    Opening { side, at, half: 0.55, sill: 0.0, top: 2.1, fill: Some(Door) }
}
fn window(side: u8, at: f32) -> Opening {
    Opening { side, at, half: 0.6, sill: 1.1, top: 2.0, fill: Some(Window) }
}
fn zone(w: &mut WorldData, key: &str, kind: ZoneKind, h: &House, mask: f32) {
    let [hx, hy, hz] = h.half;
    w.zones.push(ZoneInit { key: key.into(), kind, p: [q(h.x), q(hy), q(h.z)], half: [q(hx), q(hy + 0.3), q(hz)], yaw: 0.0, mask });
}
fn locker(w: &mut WorldData, x: f32, z: f32, yaw: f32) {
    w.interact(I::Locker, "locker", [x, 1.0, z], yaw);
    w.solid_box([x, 1.0, z], [0.38, 1.0, 0.34], yaw);
}

fn below() -> Vec<Passage> {
    let way = |key, kind, pts: &[[f32; 3]], half| Passage { key, kind, pts: pts.to_vec(), half, land: 0.0, roof: Some(3.0), mask: 0.25 };
    use ZoneKind::Crypt;
    vec![
        way("freezer_stairs", Crypt, &[[-9.6, 0.0, 52.5], [-22.0, DEEP, 52.5], [-31.0, DEEP, 52.5]], 1.6),
        way("sub_morgue", Crypt, &[[-34.0, DEEP, 52.0], [-34.0, DEEP, 40.0]], 4.0),
        way("ossuary", Crypt, &[[-34.0, DEEP, 38.0], [-50.5, DEEP, 38.0]], 1.6),
        way("service_stairs", Crypt, &[[-50.5, DEEP, 38.0], [-50.5, DEEP, 18.5], [-50.5, 0.0, 6.0]], 1.6),
        way("altar", Crypt, &[[-34.0, DEEP, 38.0], [-34.0, DEEP, 22.0]], 2.6),
    ]
}

pub fn build(seed: u32) -> WorldData {
    let mut rng = Rng::new(seed);
    let mut w = terrain(MapId::StJude, &mut rng);
    w.seed = seed;
    dig(&mut w, &below());
    // The glass room stands on a drum of concrete, with a ramp on two of its corners.
    let k = GLASS * FRAC_PI_4.sin();
    Cut { pts: &[[0.0, CORE, 0.0]], r: GLASS + 0.7, blend: 1.0 }.apply(&mut w);
    for s in [1.0f32, -1.0] {
        let (a, b) = (k * s, (k + 6.6) * s);
        Cut { pts: &[[a, CORE, a], [b, 0.0, b]], r: 2.7, blend: 1.4 }.apply(&mut w);
    }
    Cut { pts: &[[-3.0, -0.55, -55.0], [3.0, -0.55, -55.0]], r: 6.6, blend: 1.8 }.apply(&mut w);
    // Water stands in the baths. Down below it only drips.
    (w.pools, w.sea) = (vec![[0.0, -55.0, 9.2]], 0.0);
    hub(&mut w);
    morgue(&mut w);
    isolation(&mut w);
    ward(&mut w);
    boilers(&mut w);
    basement(&mut w);
    cameras(&mut w);
    // Wheelchairs along the walls: nobody walks through them, and a bullet stops in them (`world/jude/Props.ts` draws them there).
    for (x, z, yaw) in [(8.3, -24.0, -FRAC_PI_2), (-8.4, -28.4, FRAC_PI_2), (-8.35, -44.9, 0.7), (8.2, -44.8, -0.8), (62.7, -8.4, 0.6), (67.3, 8.3, 3.6), (-16.2, -15.9, 0.8), (15.9, 16.0, 3.9), (-7.3, 45.0, 2.4)] {
        w.solid_box([x, 0.48, z], [0.34, 0.48, 0.36], yaw);
    }
    // Dead trees in the yards, where the moon throws them on the windows.
    for (x, z, h) in [(26.0, 26.0, 9.0), (38.0, 17.0, 7.5), (22.0, 44.0, 10.5), (30.0, -24.0, 8.2), (44.0, -18.0, 11.0), (24.0, -47.0, 9.6), (-26.0, -24.0, 8.8), (-40.0, -20.0, 10.2), (-23.0, -46.0, 7.4), (74.0, 12.0, 9.9), (75.0, -13.0, 8.3)] {
        w.trees.push(TreeInit { p: [x, 0.0, z], r: 0.26, h });
    }
    w.spawns = (0..MAX_PLAYERS).map(|i| { let a = PI + (i as f32 - 2.5) * 0.5; ([q(a.sin() * 3.4), CORE, q(a.cos() * 3.4)], q(a + PI)) }).collect();
    forest(&mut w, &mut rng, 40, 260);
    w
}

fn hub(w: &mut WorldData) {
    let h = House { x: 0.0, z: 0.0, turn: 0, half: [HUB, 4.2, HUB] };
    // The floor of the hall is level; the drum in its middle is not, so the walls take their height from here.
    let wide = |s| gap(s, 0.0, 2.0, 3.2);
    let at = w.solids.len();
    h.raise(w, &[wide(0), wide(1), wide(2), wide(3)]);
    for s in &mut w.solids[at..] {
        s.p[1] = q(s.p[1] - CORE);
    }
    if let Some(r) = w.indoors.last_mut() {
        r.p[1] = q(r.p[1] - CORE);
    }
    zone(w, "hub", ZoneKind::Chapel, &h, 0.15);
    for (k, [x, z, yaw]) in DOORS.into_iter().enumerate() {
        w.breakable(Shutter, [x, 0.0, z], [2.0, 1.6, 0.12], yaw);
        mark(w, &format!("blast_{k}"), [x, 0.0, z], yaw);
        // The crank is on the wrong side, on purpose.
        let (s, c) = yaw.sin_cos();
        let (ax, az) = if k == 1 { (18.9, 1.85) } else { (x + s * 0.3 + c * 2.7, z + c * 0.3 - s * 2.7) };
        w.interact(I::Crank, &format!("crank_{k}"), [ax, 1.25, az], if k == 1 { PI } else { yaw });
        mark(w, "speaker", [x + s * 6.0, 2.6, z + c * 6.0], yaw);
        mark(w, &format!("flood_{k}"), [x + s * 1.0, 3.0, z + c * 1.0], yaw);
    }
    // Eight sides of armoured glass on a parapet, two of them open where the ramps arrive.
    let half = GLASS * (FRAC_PI_4 * 0.5).tan();
    for side in 0..8 {
        let yaw = side as f32 * FRAC_PI_4;
        let (s, c) = yaw.sin_cos();
        let (x, z) = (s * GLASS, c * GLASS);
        w.solid_box([x, CORE + 3.5, z], [half + 0.1, 0.3, 0.12], yaw);
        if side == 1 || side == 5 {
            for e in [-1.0f32, 1.0] {
                let o = e * (half + 1.9) * 0.5;
                w.solid_box([x + c * o, (CORE + 3.2) * 0.5 - 0.1, z - s * o], [(half - 1.9) * 0.5 + 0.1, (CORE + 3.4) * 0.5, 0.12], yaw);
            }
            continue;
        }
        w.solid_box([x, (CORE + 0.9) * 0.5 - 0.1, z], [half + 0.1, (CORE + 1.1) * 0.5, 0.12], yaw);
        w.solid_box([x, CORE + 2.05, z], [half + 0.1, 1.15, 0.06], yaw);
        mark(w, &format!("pane_{side}"), [x, CORE + 2.05, z], yaw);
        if side % 2 == 0 {
            // What a wing needs is at the glass that looks into it.
            let k = side / 2;
            for (key, o) in [("door", -0.7f32), ("light", 0.7)] {
                w.interact(I::Switch, &format!("{key}_{k}"), [x - s * 0.3 + c * o, CORE + 1.05, z - c * 0.3 - s * o], yaw + PI);
            }
        }
    }
    w.solid_box([0.0, CORE + 3.9, 0.0], [GLASS, 0.1, GLASS], 0.0);
    // The desk faces the morgue. Two people fit side by side.
    let [x, y, z] = DESK;
    w.solid_box([x, y + 0.45, z + 1.0], [1.9, 0.45, 0.4], 0.0);
    mark(w, "desk", [x, y, z], 0.0);
    mark(w, "screen_a", [x + 0.95, y + 1.3, z + 1.15], PI);
    mark(w, "screen_b", [x - 0.95, y + 1.3, z + 1.15], PI);
    mark(w, "phone", [x - 1.55, y + 0.9, z + 0.85], PI);
    w.interact(I::Switch, "phone", [x - 1.55, y + 1.0, z + 0.8], PI);
    w.interact(I::Pa, "panopticon", [x, y + 1.0, z + 0.85], PI);
    w.interact(I::Console, "console", [x, y + 1.05, z + 0.7], PI);
    mark(w, "dumbwaiter", [-k(4.75), CORE, k(4.75)], -FRAC_PI_4 + PI);
    mark(w, "vent", [-4.6, CORE + 3.7, 0.5], 0.0);
    // A lift that is on no plan either. Its cage is behind the doors, whatever they do.
    mark(w, "hub_lift", [-9.0, 0.0, 15.2], PI);
    w.solid_box([-9.0, 1.25, 16.05], [1.35, 1.25, 0.8], 0.0);
    w.interact(I::LiftButton, "lift_button", [-7.2, 1.25, 16.75], PI);
    for (x, z) in [(12.5, -12.5), (-12.5, 12.5)] {
        w.breakable(Drum, [x, 0.0, z], [0.29, 0.44, 0.29], 0.0);
    }
    w.spots.extend([[13.5, 0.1, -9.0], [-13.5, 0.1, 9.5], [-2.8, CORE + 0.1, -3.6]]);
}
fn k(v: f32) -> f32 {
    q(v)
}

/// Wing A. Twenty tables, and somebody on every one.
fn morgue(w: &mut WorldData) {
    let hall = House { x: 0.0, z: WING + 14.0, turn: 0, half: [8.0, 2.2, 14.0] };
    hall.raise(w, &[gap(2, 0.0, 2.0, 3.2), gap(0, 0.0, 1.5, 2.6), gap(1, 7.0, 1.5, 2.6), window(3, -5.0), window(3, 5.0)]);
    let cold = House { x: 0.0, z: 52.0, turn: 0, half: [8.0, 1.9, 6.0] };
    cold.raise(w, &[gap(2, 0.0, 1.5, 2.6), door(3, 0.5)]);
    let fire = House { x: 14.0, z: 38.0, turn: 0, half: [5.5, 2.2, 5.0] };
    fire.raise(w, &[gap(3, 0.5, 1.5, 2.6)]);
    for (key, h, mask) in [("autopsy", &hall, 0.1), ("cold", &cold, 0.15), ("crematorium", &fire, 0.7)] {
        zone(w, key, ZoneKind::Chapel, h, mask);
    }
    let mut at = vec![];
    for z in [22.0, 27.0, 32.0, 37.0] {
        at.extend([-6.0f32, -3.0, 3.0, 6.0].map(|x| [x, z]));
    }
    at.pop();
    at.extend([[-4.0, 48.8], [4.0, 48.8], [4.0, 55.0], [0.0, 55.0], [-4.0, 55.6]]);
    for (n, [x, z]) in at.into_iter().enumerate() {
        w.solid_box([x, 0.42, z], [0.36, 0.42, 0.95], 0.0);
        mark(w, &format!("body_{}", n + 1), [x, 0.84, z], if n % 2 == 0 { 0.0 } else { PI });
    }
    mark(w, "drawers", [0.0, 0.0, 57.9], PI);
    // The furnace fills the end of its room.
    w.solid_box([18.6, 1.4, 38.0], [0.9, 1.4, 2.2], 0.0);
    mark(w, "furnace", [17.7, 0.0, 38.0], -FRAC_PI_2);
    for (x, z) in [(-7.4, 41.0), (7.5, 24.5)] {
        w.solid_box([x, 1.0, z], [0.3, 1.0, 1.1], 0.0);
        mark(w, "cabinet", [x, 0.0, z], if x < 0.0 { FRAC_PI_2 } else { -FRAC_PI_2 });
    }
    locker(w, 7.55, 54.0, -FRAC_PI_2);
    locker(w, 7.55, 52.6, -FRAC_PI_2);
    locker(w, -7.55, 33.0, FRAC_PI_2);
    w.interact(I::Switch, "key_1_0", [-7.85, 1.4, 20.0], FRAC_PI_2);
    w.interact(I::Switch, "key_1_1", [7.85, 1.4, 44.0], -FRAC_PI_2);
    w.interact(I::Note, "jude_tags", [-7.8, 1.4, 24.0], FRAC_PI_2);
    arm(w, &fire, Loot::Part(0), 2.0, -4.0);
    w.spots.extend([[-7.0, 0.1, 44.5], [6.5, 0.1, 57.0], [11.0, 0.1, 34.5]]);
}

/// Wing B. One corridor, eight doors, and a corner at the end of it.
fn isolation(w: &mut WorldData) {
    let hall = House { x: WING + 22.0, z: 0.0, turn: 0, half: [22.0, 1.6, 2.0] };
    let rooms = [24.0f32, 33.0, 42.0, 51.0];
    let mut open = vec![gap(3, 0.0, 1.98, 3.18), gap(1, 0.0, 1.5, 2.6)];
    for x in rooms {
        open.extend([gap(0, x + 0.5 - hall.x, 0.55, 2.1), gap(2, x + 0.5 - hall.x, 0.55, 2.1)]);
    }
    hall.raise(w, &open);
    zone(w, "isolation", ZoneKind::Village, &hall, 0.0);
    for (n, x) in rooms.into_iter().enumerate() {
        for side in [1.0f32, -1.0] {
            let h = House { x, z: side * 4.5, turn: 0, half: [2.2, 1.35, 2.0] };
            h.raise(w, &[door(if side > 0.0 { 2 } else { 0 }, 0.5)]);
            mark(w, if n % 2 == 0 { "padded" } else { "linen" }, [x, 0.0, side * 4.5], if side > 0.0 { PI } else { 0.0 });
            if n % 2 == 1 {
                locker(w, x - 1.7, side * 5.6, FRAC_PI_2);
            }
        }
    }
    // Two of the padded rooms have somebody in them too, as far as the board knows.
    for (n, x, side) in [(11, 24.0f32, 1.0f32), (12, 42.0, -1.0)] {
        w.interact(I::Bed, &format!("bed_{n}"), [x - 0.9, 1.0, side * 5.3], if side > 0.0 { PI } else { 0.0 });
    }
    let end = House { x: 65.0, z: 0.0, turn: 0, half: [3.0, 1.6, 9.0] };
    end.raise(w, &[gap(3, 0.0, 1.5, 2.6), gap(1, 0.5, 1.5, 2.8), window(0, 0.0), window(2, 0.0)]);
    zone(w, "junction", ZoneKind::Village, &end, 0.0);
    w.breakable(Shutter, [GATE[0], 0.0, GATE[1]], [1.5, 1.4, 0.12], FRAC_PI_2);
    mark(w, "gate", [GATE[0], 0.0, GATE[1]], FRAC_PI_2);
    mark(w, "extraction", [OUT[0], 0.0, OUT[1]], FRAC_PI_2);
    // Three switches without a name. Only the booth knows the order.
    for n in 0..3 {
        w.interact(I::Switch, &format!("code_{n}"), [64.0 + n as f32, 1.35, 8.85], PI);
    }
    locker(w, 62.45, 4.0, FRAC_PI_2);
    locker(w, 62.45, -4.0, FRAC_PI_2);
    w.interact(I::Switch, "key_2_0", [20.4, 1.4, -1.88], 0.0);
    w.interact(I::Switch, "key_2_1", [46.5, 1.4, 1.88], PI);
    let h = House { x: 51.0, z: -4.5, turn: 0, half: [2.2, 1.35, 2.0] };
    arm(w, &h, Loot::Part(2), 1.4, -1.2);
    w.spots.extend([[66.8, 0.1, -8.0], [33.0, 0.1, 5.8], [42.0, 0.1, -5.8]]);
}

/// Wing C. Beds, then water.
fn ward(w: &mut WorldData) {
    let hall = House { x: 0.0, z: -(WING + 14.0), turn: 0, half: [9.0, 1.9, 14.0] };
    hall.raise(w, &[gap(0, 0.0, 2.0, 3.2), gap(2, 0.0, 1.5, 2.6), window(1, -4.0), window(1, 4.0), window(3, -4.0), window(3, 4.0)]);
    zone(w, "ward", ZoneKind::Village, &hall, 0.1);
    for (n, z) in [-21.5f32, -26.0, -30.5, -35.0, -39.5].into_iter().enumerate() {
        for x in [-7.6f32, 7.6] {
            w.solid_box([x, 0.35, z], [1.0, 0.35, 0.5], 0.0);
            mark(w, "bed", [x, 0.0, z], if x < 0.0 { FRAC_PI_2 } else { -FRAC_PI_2 });
            w.interact(I::Bed, &format!("bed_{}", n * 2 + if x < 0.0 { 1 } else { 2 }), [x * 0.88, 1.0, z], if x < 0.0 { FRAC_PI_2 } else { -FRAC_PI_2 });
        }
        // One bed of each row has been pushed into the way.
        let x = if n % 2 == 0 { -2.8 } else { 2.8 };
        w.solid_box([x, 0.4, z - 2.0], [0.5, 0.4, 1.0], 0.5);
        mark(w, "bed_over", [x, 0.0, z - 2.0], 0.5);
    }
    let bath = House { x: 0.0, z: -55.0, turn: 0, half: [9.0, 2.2, 9.0] };
    let at = (w.solids.len(), w.indoors.len());
    bath.raise(w, &[gap(0, 0.0, 1.5, 3.1), door(1, 0.5)]);
    // Built on the edge of the pool, not on its floor.
    for s in &mut w.solids[at.0..] {
        s.p[1] = q(s.p[1] + 0.3);
        s.half[1] = q(s.half[1] + 0.3);
    }
    w.indoors[at.1].p[1] = q(w.indoors[at.1].p[1] + 0.55);
    if let Some(d) = w.breakables.last_mut() {
        d.p[1] = 0.0;
    }
    zone(w, "baths", ZoneKind::Waterfall, &bath, 0.35);
    for (x, z) in [(-5.5f32, -51.0f32), (-5.5, -57.0), (5.5, -60.5)] {
        w.solid_box([x, 0.05, z], [0.5, 0.6, 1.0], 0.0);
        mark(w, "tub", [x, -0.55, z], 0.0);
    }
    let closet = House { x: 12.0, z: -55.0, turn: 0, half: [2.5, 1.35, 2.0] };
    closet.raise(w, &[gap(3, 0.5, 0.55, 2.1)]);
    w.interact(I::Switch, "key_0_0", [14.35, 1.4, -55.0], -FRAC_PI_2);
    mark(w, "breaker_closet", [12.0, 0.0, -55.0], -FRAC_PI_2);
    locker(w, 5.0, -45.05, PI);
    arm(w, &closet, Loot::Part(1), 1.6, -1.4);
    w.interact(I::Note, "jude_ward", [-8.8, 1.4, -24.0], FRAC_PI_2);
    w.spots.extend([[8.0, 0.1, -43.5], [-8.0, 0.1, -19.0], [13.5, 0.1, -56.3]]);
}

/// Wing D. The loudest room, the only one with an upstairs.
fn boilers(w: &mut WorldData) {
    let hall = House { x: -(WING + 14.0), z: 0.0, turn: 0, half: [14.0, 3.6, 8.0] };
    hall.raise(w, &[gap(1, 0.0, 2.0, 3.2), gap(3, 0.5, 1.0, 2.4), window(2, -8.0), window(2, 4.0)]);
    zone(w, "boilers", ZoneKind::Turbine, &hall, 0.8);
    for (n, x) in [-25.0f32, -32.0, -39.0].into_iter().enumerate() {
        w.solid_box([x, 1.5, -3.5], [1.6, 1.5, 1.4], 0.0);
        mark(w, "boiler", [x, 0.0, -3.5], 0.0);
        if n < 2 {
            w.interact(I::Switch, &format!("valve_{n}"), [x, 1.3, -1.95], 0.0);
        }
    }
    // The catwalk along the north wall, and the stairs up to it. Nothing but steam comes up here: see `watch.rs`.
    w.solid_box([-27.7, WALK - 0.08, 6.6], [9.9, 0.08, 1.2], 0.0);
    w.solid_box([-27.7, WALK + 0.95, 5.45], [9.8, 0.05, 0.05], 0.0);
    for n in 0..12 {
        let y = WALK * (n + 1) as f32 / 12.0;
        w.solid_box([-43.25 + n as f32 * 0.5, y * 0.5, 6.7], [0.25, y * 0.5, 1.1], 0.0);
    }
    mark(w, "catwalk", [-27.7, WALK, 6.6], 0.0);
    mark(w, "stairs", [-40.5, 0.0, 6.7], FRAC_PI_2);
    let vault = House { x: -51.0, z: 0.0, turn: 0, half: [5.0, 1.6, 4.0] };
    vault.raise(w, &[gap(1, 0.5, 1.0, 2.4), gap(0, 0.5, 1.0, 2.4)]);
    zone(w, "vault", ZoneKind::Mine, &vault, 0.5);
    w.breakable(Shutter, [VAULT[0], 0.0, VAULT[1]], [1.0, 1.2, 0.12], FRAC_PI_2);
    mark(w, "bulkhead", [VAULT[0], 0.0, VAULT[1]], FRAC_PI_2);
    w.interact(I::Crank, "lever", [-45.4, 1.25, -1.6], FRAC_PI_2);
    w.interact(I::Crank, "release", [-46.1, 1.25, -1.6], -FRAC_PI_2);
    w.interact(I::Switch, "key_0_1", [-55.85, 1.4, 2.0], FRAC_PI_2);
    mark(w, "fuse", [-54.6, 0.0, -2.6], FRAC_PI_2);
    mark(w, "fuse_socket", [-20.2, 1.2, -7.85], 0.0);
    mark(w, "drum", [-22.0, 0.0, 3.4], 0.0);
    mark(w, "drum_socket", [-54.4, 0.0, -1.0], FRAC_PI_2);
    for (x, z) in [(-52.0, -3.2), (-53.4, 3.0)] {
        w.solid_box([x, 1.0, z], [0.7, 1.0, 0.5], 0.0);
        mark(w, "transformer", [x, 0.0, z], 0.0);
    }
    w.breakable(Drum, [-19.0, 0.0, 7.2], [0.29, 0.44, 0.29], 0.0);
    locker(w, -28.5, -7.6, 0.0);
    w.interact(I::Note, "jude_boiler", [-18.0, 1.4, -5.0], -FRAC_PI_2);
    w.spots.extend([[-41.5, 0.1, -7.0], [-19.0, 0.1, -7.0], [-30.0, WALK + 0.1, 7.0]]);
}

/// What the hospital stands on. It was not on the plan the squad was given.
fn basement(w: &mut WorldData) {
    w.interact(I::Crank, "generator", [-35.0, DEEP + 1.1, 55.3], PI);
    w.solid_box([-34.2, DEEP + 0.7, 55.6], [1.3, 0.7, 0.35], 0.0);
    mark(w, "generator", [-34.2, DEEP, 55.6], PI);
    w.solid_box([-34.0, DEEP + 0.5, 20.4], [1.1, 0.5, 0.55], 0.0);
    mark(w, "altar", [-34.0, DEEP, 20.4], 0.0);
    for (x, z, yaw) in [(-29.6, 52.5, FRAC_PI_2), (-34.0, 35.4, 0.0), (-38.4, 38.0, FRAC_PI_2)] {
        mark(w, "strips", [x, DEEP, z], yaw);
    }
    for (x, z) in [(-36.6, 44.0), (-31.4, 47.0)] {
        w.solid_box([x, DEEP + 0.42, z], [0.36, 0.42, 0.95], 0.0);
        mark(w, "old_table", [x, DEEP, z], 0.0);
    }
    mark(w, "bones", [-50.5, DEEP, 30.0], FRAC_PI_2);
    w.arms.push(([-32.6, DEEP, 24.0], Loot::Shotgun));
    w.arms.push(([-49.6, DEEP, 26.0], Loot::Part(3)));
    w.treasure.extend([[-35.4, DEEP + 0.1, 24.0], [-51.4, DEEP + 0.1, 34.0]]);
}

/// What each of the sixteen looks at. The order is the one on the desk.
fn cameras(w: &mut WorldData) {
    let all: [([f32; 3], [f32; 2]); 16] = [
        ([7.4, 3.7, 18.4], [-3.0, 30.0]),
        ([-7.4, 3.2, 46.8], [3.0, 56.0]),
        ([9.3, 3.8, 33.6], [17.0, 39.0]),
        ([-5.5, 3.7, 27.0], [0.5, 17.6]),
        ([18.2, 2.9, 1.6], [50.0, 0.0]),
        ([46.0, 2.9, -1.6], [24.0, 1.0]),
        ([67.4, 2.9, -8.2], [63.0, 4.0]),
        ([27.0, 2.9, -1.6], [17.0, 0.0]),
        ([-8.4, 3.3, -18.2], [2.0, -34.0]),
        ([8.2, 3.7, -47.0], [-3.0, -58.0]),
        ([9.9, 2.4, -53.4], [14.4, -55.6]),
        ([-18.4, 6.4, -7.2], [-36.0, 1.0]),
        ([-46.6, 2.9, 3.4], [-55.0, -2.0]),
        ([-43.6, 6.6, 7.4], [-20.0, 6.4]),
        ([-24.0, DEEP + 2.7, 53.6], [-12.0, 52.5]),
        ([-37.4, DEEP + 2.7, 41.0], [-32.0, 53.0]),
    ];
    for (n, (p, to)) in all.into_iter().enumerate() {
        mark(w, &format!("cam_{:02}", n + 1), p, (to[0] - p[0]).atan2(to[1] - p[2]));
    }
}
