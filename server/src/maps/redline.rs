//! Sector-9 (CS17): a bunker, four outposts 72 m out, a zigzag trench to each and a ring of caves between them. The whole ground
//! plan stands in `shared/redline.json`; `shared/redline.ts` reads the same file.
use std::sync::LazyLock;

use serde::Deserialize;

use super::dig::{Passage, dig};
use super::*;

#[derive(Debug, Deserialize)]
pub struct ZoneDef {
    pub key: String,
    pub p: [f32; 2],
    pub yaw: f32,
}
#[derive(Debug, Deserialize)]
pub struct TrenchDef {
    half: f32,
    depth: f32,
    line: Vec<[f32; 2]>,
}
#[derive(Debug, Deserialize)]
pub struct CaveDef {
    half: f32,
    depth: f32,
    roof: f32,
    radius: f32,
    from: f32,
    ramp: f32,
    steps: usize,
}
#[derive(Debug, Deserialize)]
pub struct BunkerDef {
    half: f32,
    height: f32,
    door: f32,
    top: f32,
    console: [f32; 2],
    med: [f32; 2],
    ammo: [f32; 2],
    pub vents: Vec<[f32; 2]>,
}
#[derive(Debug, Deserialize)]
pub struct OutpostDef {
    pub mg: [f32; 2],
    parapet: f32,
    med: [f32; 2],
    ammo: [f32; 2],
    flood: [f32; 2],
    clay_switch: [f32; 2],
    pub claymore: [f32; 2],
    monitor: [f32; 2],
}
#[derive(Debug, Deserialize)]
pub struct CamDef {
    label: String,
    zone: Option<usize>,
    at: Option<[f32; 2]>,
    to: Option<[f32; 2]>,
    trench: Option<usize>,
    cave: Option<usize>,
}
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Scale {
    pub cap: f32,
    pub taps: u8,
    pub med: f32,
    pub revive: f32,
}
#[derive(Debug, Deserialize)]
pub struct Plan {
    pub radius: f32,
    pub zones: Vec<ZoneDef>,
    trench: TrenchDef,
    cave: CaveDef,
    pub bunker: BunkerDef,
    pub outpost: OutpostDef,
    cameras: Vec<CamDef>,
    pub scaling: [Scale; 3],
}
pub static PLAN: LazyLock<Plan> = LazyLock::new(|| serde_json::from_str(include_str!("../../../shared/redline.json")).expect("shared/redline.json"));

impl Plan {
    /// World x and z of a [side, forward] offset in this zone.
    pub fn spot(&self, zone: usize, [side, forward]: [f32; 2]) -> [f32; 2] {
        let z = &self.zones[zone];
        let (s, c) = z.yaw.sin_cos();
        [z.p[0] + side * c + forward * s, z.p[1] - side * s + forward * c]
    }
    pub fn trench(&self, zone: usize) -> Vec<[f32; 3]> {
        let (s, c) = self.zones[zone].yaw.sin_cos();
        let last = self.trench.line.len() - 1;
        self.trench.line.iter().enumerate().map(|(i, [out, side])| [out * s + side * c, if i == 0 || i == last { 0.0 } else { -self.trench.depth }, out * c - side * s]).collect()
    }
    /// From this outpost to the next one.
    pub fn cave(&self, zone: usize) -> Vec<[f32; 3]> {
        let (a, v) = (self.zones[zone].yaw, &self.cave);
        let low = v.from + v.ramp;
        let mut turns = vec![v.from];
        turns.extend((0..=v.steps).map(|i| low + (90.0 - 2.0 * low) * i as f32 / v.steps as f32));
        turns.push(90.0 - v.from);
        let last = turns.len() - 1;
        turns.iter().enumerate().map(|(i, d)| { let at = a - d.to_radians(); [at.sin() * v.radius, if i == 0 || i == last { 0.0 } else { -v.depth }, at.cos() * v.radius] }).collect()
    }
    /// The zone these feet stand in.
    pub fn zone_at(&self, x: f32, z: f32) -> Option<usize> {
        self.zones.iter().position(|c| (x - c.p[0]).hypot(z - c.p[1]) <= self.radius)
    }
}

const TRENCHES: [&str; 4] = ["trench_n", "trench_e", "trench_s", "trench_w"];
const CAVES: [&str; 4] = ["cave_ne", "cave_se", "cave_sw", "cave_nw"];
/// How high a lens hangs in an outpost, and how far under the cover of a cave.
const LENS: f32 = 3.4;

fn camera(w: &mut WorldData, k: usize, c: &'static CamDef) {
    let p = &*PLAN;
    let (at, y, to) = if let (Some(z), Some(at), Some(to)) = (c.zone, c.at, c.to) {
        let at = p.spot(z, at);
        w.solids.push(SolidInit { shape: "cylinder", p: [q(at[0]), q(LENS * 0.5), q(at[1])], half: [0.12, q(LENS * 0.5), 0.12], q: [0.0, 0.0, 0.0, 1.0] });
        (at, LENS, p.spot(z, to))
    } else if let Some(z) = c.trench {
        // At the third bend, looking along the way to the outpost, from above the parapet.
        let l = p.trench(z);
        ([l[3][0], l[3][2]], 1.6, [l[4][0], l[4][2]])
    } else {
        let l = p.cave(c.cave.expect("a camera hangs somewhere"));
        let m = l.len() / 2;
        ([l[m - 1][0], l[m - 1][2]], p.cave.roof - p.cave.depth - 0.35, [l[m][0], l[m][2]])
    };
    let (dx, dz) = (to[0] - at[0], to[1] - at[1]);
    let floor = w.height_at(to[0], to[1]);
    w.cameras.push(CameraInit { id: k as u8 + 1, label: &c.label, p: [q(at[0]), q(y), q(at[1])], yaw: q(dx.atan2(dz)), pitch: q(-(y - floor - 1.0).atan2(dx.hypot(dz))) });
}

pub fn build(seed: u32) -> WorldData {
    let p = &*PLAN;
    let mut rng = Rng::new(seed ^ 0x5EC7_0009);
    let mut w = terrain(MapId::RedlineSector9, &mut rng);
    w.seed = seed;
    let mut ways = vec![];
    for z in 1..=4 {
        ways.push(Passage { key: TRENCHES[z - 1], kind: ZoneKind::Trench, pts: p.trench(z), half: p.trench.half, land: 0.0, roof: None, mask: 0.0 });
        ways.push(Passage { key: CAVES[z - 1], kind: ZoneKind::Cave, pts: p.cave(z), half: p.cave.half, land: 0.0, roof: Some(p.cave.roof), mask: 0.3 });
    }
    dig(&mut w, &ways);
    w.spawns = ring(&w, 0.0, 0.0, 4.2);

    let b = &p.bunker;
    let door = |side| Opening { side, at: 0.0, half: b.door, sill: 0.0, top: b.top, fill: Some(BreakableKind::Door) };
    House { x: 0.0, z: 0.0, turn: 0, half: [b.half, b.height, b.half] }.raise(&mut w, &[door(0), door(1), door(2), door(3)]);
    let put = |w: &mut WorldData, z: usize, kind, key: &str, at: [f32; 2], y: f32, half: Option<[f32; 3]>| {
        let ([x, zz], yaw) = (p.spot(z, at), p.zones[z].yaw);
        if let Some(h) = half {
            w.solid_box([x, h[1], zz], h, yaw);
        }
        w.interact(kind, key, [x, y, zz], yaw);
    };
    put(&mut w, 0, InteractKind::Console, "console", b.console, 1.0, Some([0.9, 0.45, 0.4]));
    put(&mut w, 0, InteractKind::Med, "med_0", b.med, 1.0, Some([0.45, 0.8, 0.3]));
    put(&mut w, 0, InteractKind::AmmoCrate, "ammo_0", b.ammo, 0.8, Some([0.7, 0.4, 0.45]));
    for v in &b.vents {
        w.landmarks.push(LandmarkInit { key: "vent".into(), p: [v[0], q(2.0 * b.height), v[1]], yaw: 0.0 });
    }
    let o = &p.outpost;
    for z in 1..=4 {
        let yaw = p.zones[z].yaw;
        // Sandbags in five flat pieces round the front, and the gun behind them.
        for k in -2i32..=2 {
            let a = k as f32 * 0.42;
            let [x, zz] = p.spot(z, [a.sin() * o.parapet, a.cos() * o.parapet]);
            // The client knows them by this size: `isParapet` in terrain.ts.
            w.solid_box([x, 0.5, zz], [2.0, 0.5, 0.35], yaw + a);
        }
        put(&mut w, z, InteractKind::Mg, &format!("mg_{z}"), o.mg, 1.1, None);
        put(&mut w, z, InteractKind::Med, &format!("med_{z}"), o.med, 1.0, Some([0.45, 0.8, 0.3]));
        put(&mut w, z, InteractKind::AmmoCrate, &format!("ammo_{z}"), o.ammo, 0.8, Some([0.7, 0.4, 0.45]));
        put(&mut w, z, InteractKind::FloodSwitch, &format!("flood_{z}"), o.flood, 1.2, Some([0.12, 0.7, 0.12]));
        put(&mut w, z, InteractKind::ClaymoreSwitch, &format!("clay_{z}"), o.clay_switch, 1.2, Some([0.12, 0.7, 0.12]));
        put(&mut w, z, InteractKind::Console, &format!("monitor_{z}"), o.monitor, 1.0, Some([0.6, 0.45, 0.3]));
        let [x, zz] = p.zones[z].p;
        w.landmarks.push(LandmarkInit { key: "outpost".into(), p: [x, 0.0, zz], yaw: q(yaw) });
    }
    for (k, c) in p.cameras.iter().enumerate() {
        camera(&mut w, k, c);
    }
    // A dead wood over the caves: few trunks, some rubble.
    forest(&mut w, &mut rng, 70, 150);
    w
}
