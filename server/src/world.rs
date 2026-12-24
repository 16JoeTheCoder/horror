//! Deterministic night-forest generator. The same data builds the Rapier colliders here and is
//! sent to clients in `WorldInit`, so both sides collide with identical geometry.
use rapier3d::parry::utils::Array2;
use rapier3d::prelude::*;

use crate::breakables::{self, Breakable};
use crate::constants::*;
use crate::design::MapDef;
use crate::protocol::*;

pub const G_STATIC: Group = Group::GROUP_1;
pub const G_PROP: Group = Group::GROUP_2;
pub const G_PLAYER: Group = Group::GROUP_3;
/// Terrain is a mesh, and a step on it costs six times a step on a plane. On level ground players walk on a plane
/// instead: they query as G_LEVEL, which the mesh ignores and only the plane answers. It has to be a plane: against a
/// box this wide the shape cast is off by centimetres, and never by the same ones in the browser. `physics/World.ts` does the same.
pub const G_FLOOR: Group = Group::GROUP_6;
pub const G_LEVEL: Group = Group::GROUP_7;

pub fn groups(member: Group, filter: Group) -> InteractionGroups {
    InteractionGroups::new(member, filter, InteractionTestMode::And)
}

/// SplitMix64: tiny, seedable, identical on every platform.
#[derive(Clone)]
pub struct Rng(u64);
impl Rng {
    pub fn new(seed: u32) -> Self {
        Rng((seed as u64) ^ 0x9E37_79B9_7F4A_7C15)
    }
    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    pub fn f(&mut self) -> f32 {
        (self.next_u64() >> 40) as f32 / (1u64 << 24) as f32
    }
    pub fn range(&mut self, a: f32, b: f32) -> f32 {
        a + (b - a) * self.f()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PropKind {
    Crate,
    Barrel,
}

#[derive(Debug, Clone)]
pub struct PropInit {
    pub kind: PropKind,
    pub half: [f32; 3],
    pub p: [f32; 3],
    pub yaw: f32,
}

#[derive(Debug, Clone)]
pub struct WorldData {
    /// The six poles of Gallows Hill.
    pub cameras: Vec<crate::protocol::CameraInit>,
    pub map: MapId,
    pub seed: u32,
    /// Side length in metres, grid points per side, and the `edge` distance where the cliff begins.
    pub size: f32,
    pub grid: usize,
    pub limit: f32,
    /// Where Camp Mules stand, and which way they face.
    pub carts: Vec<([f32; 3], f32)>,
    pub heights: Vec<f32>,
    pub trees: Vec<TreeInit>,
    pub rocks: Vec<RockInit>,
    pub props: Vec<PropInit>,
    pub solids: Vec<SolidInit>,
    pub landmarks: Vec<LandmarkInit>,
    pub breakables: Vec<BreakableInit>,
    pub interacts: Vec<InteractInit>,
    pub indoors: Vec<IndoorInit>,
    /// Branches a monster can wait on, beside a trunk, above where people walk.
    pub perches: Vec<[f32; 3]>,
    /// Bear traps lying armed, and which way they face.
    pub traps: Vec<([f32; 3], f32)>,
    pub zones: Vec<ZoneInit>,
    pub pools: Vec<[f32; 3]>,
    pub rails: Vec<Vec<[f32; 3]>>,
    pub tunnels: Vec<crate::collapse::Tunnel>,
    /// Whoever lands below this is dead.
    pub pit: f32,
    /// Level of all water when a match begins.
    pub sea: f32,
    /// Lines [x, z, x, z, radius] the forest keeps clear of. Server only.
    pub open: Vec<[f32; 5]>,
    /// Solids (by index) that monsters keep off although they hang over lower ground.
    pub avoid: Vec<usize>,
    /// Solids (by index) level with the ground beside a dug way. Whoever walks below them does not notice them.
    pub shelves: Vec<usize>,
    /// Middle lines and half widths of the ways dug below ground.
    pub dug: Vec<(Vec<[f32; 3]>, f32)>,
    /// One pose per player slot.
    pub spawns: Vec<([f32; 3], f32)>,
    /// Where scrap can lie in the morning.
    pub spots: Vec<[f32; 3]>,
    /// Free floor in and around the houses, on every map: for a radio, a recorder, a duck. Server only.
    pub nooks: Vec<[f32; 3]>,
    /// Where the best of it lies, behind a gate.
    pub treasure: Vec<[f32; 3]>,
    /// Guns and parts for them.
    pub arms: Vec<([f32; 3], crate::director::Loot)>,
}

pub fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Distance from the middle as the cliff sees it: a circle round the small camp, a rounded square on the big maps,
/// whose zones reach into the corners.
pub fn edge(map: MapId, x: f32, z: f32) -> f32 {
    if map == MapId::Camp { x.hypot(z) } else { (x.powi(4) + z.powi(4)).sqrt().sqrt() }
}

/// Rounded to the wire's 3 decimals, so clients rebuild exactly these shapes.
pub fn q(v: f32) -> f32 {
    (v * 1000.0).round() / 1000.0
}

impl WorldData {
    pub fn empty() -> Self {
        WorldData {
            map: MapId::Camp,
            seed: 0,
            size: MAP_SIZE,
            grid: GRID_RES,
            limit: CLIFF_RADIUS,
            carts: vec![],
            heights: vec![],
            trees: vec![],
            rocks: vec![],
            props: vec![],
            solids: vec![],
            landmarks: vec![],
            breakables: vec![],
            interacts: vec![],
            cameras: vec![],
            indoors: vec![],
            perches: vec![],
            traps: vec![],
            zones: vec![],
            pools: vec![],
            rails: vec![],
            tunnels: vec![],
            pit: f32::MIN,
            sea: crate::constants::WATER_HIGH,
            open: vec![],
            avoid: vec![],
            shelves: vec![],
            dug: vec![],
            spawns: vec![],
            spots: vec![],
            nooks: vec![],
            treasure: vec![],
            arms: vec![],
        }
    }

    pub fn edge(&self, x: f32, z: f32) -> f32 {
        edge(self.map, x, z)
    }

    pub fn def(&self) -> &'static MapDef {
        crate::maps::def(self.map)
    }

    pub fn solid_box(&mut self, p: [f32; 3], half: [f32; 3], yaw: f32) {
        let (s, c) = (yaw * 0.5).sin_cos();
        self.solids.push(SolidInit { shape: "box", p: p.map(q), half: half.map(q), q: [0.0, q(s), 0.0, q(c)] });
    }

    /// The campfire: a thing to look at and a low round solid.
    pub fn fire(&mut self, p: [f32; 3]) {
        self.landmarks.push(LandmarkInit { key: "campfire".into(), p: p.map(q), yaw: 0.0 });
        self.solids.push(SolidInit { shape: "cylinder", p: [q(p[0]), q(p[1] + 0.25), q(p[2])], half: [FIRE_RADIUS, 0.25, FIRE_RADIUS], q: [0.0, 0.0, 0.0, 1.0] });
    }

    /// `p` is the bottom centre. Ids count from 1.
    pub fn breakable(&mut self, kind: BreakableKind, p: [f32; 3], half: [f32; 3], yaw: f32) {
        let id = self.breakables.len() as u32 + 1;
        self.breakables.push(BreakableInit { id, kind, p: p.map(q), half: half.map(q), yaw: q(yaw) });
    }

    pub fn interact(&mut self, kind: InteractKind, key: &str, p: [f32; 3], yaw: f32) {
        let id = self.interacts.len() as u32 + 1;
        self.interacts.push(InteractInit { id, kind, key: key.into(), p: p.map(q), yaw: q(yaw) });
    }

    /// Is the ground perfectly level at height 0 here and one grid cell around? Farther than anybody moves in a tick.
    pub fn level_at(&self, x: f32, z: f32) -> bool {
        let cell = |v: f32| ((v / self.size + 0.5) * (self.grid - 1) as f32).floor() as isize;
        let (cx, cz, n) = (cell(x), cell(z), self.grid as isize);
        cx >= 1 && cz >= 1 && cx + 2 < n && cz + 2 < n && (cz - 1..=cz + 2).all(|iz| (cx - 1..=cx + 2).all(|ix| self.heights[(iz * n + ix) as usize] == 0.0))
    }

    /// How deep somebody whose feet are here stands in water of this height.
    pub fn depth(&self, water: f32, p: Vector) -> f32 {
        if self.pools.iter().any(|c| (p.x - c[0]).hypot(p.z - c[1]) < c[2]) { (water - p.y).max(0.0) } else { 0.0 }
    }

    pub fn indoors_at(&self, x: f32, z: f32) -> bool {
        self.indoors.iter().any(|r| {
            let (s, c) = r.yaw.sin_cos();
            let (dx, dz) = (x - r.p[0], z - r.p[2]);
            (dx * c - dz * s).abs() < r.half[0] + 0.3 && (dx * s + dz * c).abs() < r.half[2] + 0.3
        })
    }

    pub fn generate(seed: u32) -> Self {
        let mut rng = Rng::new(seed);
        let waves: Vec<[f32; 4]> = (0..6)
            .map(|i| {
                let ang = rng.range(0.0, std::f32::consts::TAU);
                let len = rng.range(16.0, 34.0) / (1.0 + i as f32 * 0.12);
                let k = std::f32::consts::TAU / len;
                [ang.cos() * k, ang.sin() * k, rng.range(0.0, std::f32::consts::TAU), len * 0.013]
            })
            .collect();
        let mut heights = Vec::with_capacity(GRID_RES * GRID_RES);
        for iz in 0..GRID_RES {
            for ix in 0..GRID_RES {
                let x = (ix as f32 / (GRID_RES - 1) as f32 - 0.5) * MAP_SIZE;
                let z = (iz as f32 / (GRID_RES - 1) as f32 - 0.5) * MAP_SIZE;
                let r = x.hypot(z);
                // +2 m keeps every grid cell that touches the clearing perfectly flat.
                let hills: f32 = waves.iter().map(|w| (x * w[0] + z * w[1] + w[2]).sin() * w[3]).sum();
                let mut h = (hills + 0.5) * smoothstep(CAMP_RADIUS + 2.0, CAMP_RADIUS + 11.0, r);
                h += 15.0 * smoothstep(CLIFF_RADIUS, CLIFF_RADIUS + 4.0, r);
                heights.push(q(h));
            }
        }
        let mut w = WorldData { seed, heights, ..WorldData::empty() };
        w.fire([0.0; 3]);
        w.spawns = crate::maps::ring(&w, 0.0, 0.0, 6.0);

        // Log benches around the fire, outside the lobby semicircle, inside the spawn ring.
        for i in 0..3 {
            let a = std::f32::consts::PI * (0.75 + 0.25 * i as f32) + std::f32::consts::FRAC_PI_2;
            let (x, z) = (a.cos() * 4.6, a.sin() * 4.6);
            w.rocks.push(RockInit { kind: "log", p: [q(x), 0.2, q(z)], half: [0.9, 0.2, 0.2], yaw: q(-a + std::f32::consts::FRAC_PI_2) });
        }
        // Two tents behind the spawn ring: landmarks for finding camp, and solid cover.
        for (x, z, yaw) in [(-9.4, -7.6, 0.8), (9.2, -8.4, -0.75)] {
            w.rocks.push(RockInit { kind: "tent", p: [x, 0.0, z], half: [1.2, 1.9, 1.7], yaw });
        }
        let camp = w.rocks.len();
        let mut guard = 0;
        while w.rocks.len() < camp + 38 && guard < 4000 {
            guard += 1;
            let (a, r) = (rng.range(0.0, std::f32::consts::TAU), rng.range(CAMP_RADIUS + 2.5, CLIFF_RADIUS - 1.0));
            let (x, z) = (a.cos() * r, a.sin() * r);
            let s = rng.range(0.45, 1.5);
            if w.rocks.iter().any(|o| (o.p[0] - x).hypot(o.p[2] - z) < 4.5) {
                continue;
            }
            let ball = rng.f() < 0.5;
            let half = if ball { [q(s), q(s), q(s)] } else { [q(s), q(s * rng.range(0.5, 0.9)), q(s * rng.range(0.7, 1.1))] };
            let y = w.height_at(x, z) + half[1] * 0.35;
            w.rocks.push(RockInit { kind: if ball { "ball" } else { "box" }, p: [q(x), q(y), q(z)], half, yaw: q(rng.range(0.0, std::f32::consts::TAU)) });
        }
        guard = 0;
        while w.trees.len() < 230 && guard < 20000 {
            guard += 1;
            // sqrt for uniform area density
            let (lo, hi) = (CAMP_RADIUS + 1.5, CLIFF_RADIUS + 0.5);
            let r = (lo * lo + (hi * hi - lo * lo) * rng.f()).sqrt();
            let a = rng.range(0.0, std::f32::consts::TAU);
            let (x, z) = (a.cos() * r, a.sin() * r);
            let near_tree = w.trees.iter().any(|t| (t.p[0] - x).hypot(t.p[2] - z) < 2.8);
            let near_rock = w.rocks.iter().any(|t| (t.p[0] - x).hypot(t.p[2] - z) < t.half[0] + 1.1);
            if near_tree || near_rock {
                continue;
            }
            let y = w.height_at(x, z);
            w.trees.push(TreeInit { p: [q(x), q(y), q(z)], r: q(rng.range(0.17, 0.34)), h: q(rng.range(6.2, 14.0)) });
        }
        // Camp props: outside the 6 m spawn ring, two of them stacked.
        for i in 0..PROP_COUNT {
            let stacked = i >= PROP_COUNT - 2;
            let (x, z, base) = if stacked {
                let b = &w.props[i - (PROP_COUNT - 2)];
                (b.p[0], b.p[2], b.p[1] + b.half[1])
            } else {
                let a = (i as f32 + rng.range(0.2, 0.8)) / (PROP_COUNT - 2) as f32 * std::f32::consts::TAU;
                let r = rng.range(7.8, 9.0);
                (a.cos() * r, a.sin() * r, 0.0)
            };
            let kind = if i % 3 == 2 { PropKind::Barrel } else { PropKind::Crate };
            let half = match kind {
                PropKind::Barrel => [0.3, 0.45, 0.3],
                PropKind::Crate => {
                    let s = q(if stacked { 0.28 } else { rng.range(0.34, 0.46) });
                    [s, s, s]
                }
            };
            w.props.push(PropInit { kind, half, p: [q(x), q(base + half[1] + 0.02), q(z)], yaw: q(rng.range(0.0, std::f32::consts::TAU)) });
        }
        w
    }

    /// Exact surface height, using the same triangle split as Parry's heightfield.
    pub fn height_at(&self, x: f32, z: f32) -> f32 {
        let n = self.grid - 1;
        let gx = ((x / self.size + 0.5) * n as f32).clamp(0.0, n as f32 - 0.0001);
        let gz = ((z / self.size + 0.5) * n as f32).clamp(0.0, n as f32 - 0.0001);
        let (ix, iz) = (gx as usize, gz as usize);
        let (fx, fz) = (gx - ix as f32, gz - iz as f32);
        let h = |ix: usize, iz: usize| self.heights[iz * self.grid + ix];
        if fx + fz <= 1.0 {
            let a = h(ix, iz);
            a + fx * (h(ix + 1, iz) - a) + fz * (h(ix, iz + 1) - a)
        } else {
            let d = h(ix + 1, iz + 1);
            d + (1.0 - fx) * (h(ix, iz + 1) - d) + (1.0 - fz) * (h(ix + 1, iz) - d)
        }
    }

    pub fn build_static(&self, w: &mut PhysicsWorld) {
        let g = groups(G_STATIC, Group::ALL);
        // Parry wants column-major [row = z, col = x]; ours is row-major [z][x].
        let mut cm = Vec::with_capacity(self.heights.len());
        for ix in 0..self.grid {
            for iz in 0..self.grid {
                cm.push(self.heights[iz * self.grid + ix]);
            }
        }
        let hf = ColliderBuilder::heightfield(Array2::new(self.grid, self.grid, cm), Vector::new(self.size, 1.0, self.size));
        w.insert_collider(hf.collision_groups(groups(G_STATIC, !G_LEVEL)).friction(0.9), None);
        let floor = ColliderBuilder::halfspace(rapier3d::na::Unit::new_unchecked(Vector::Y));
        w.insert_collider(floor.collision_groups(groups(G_FLOOR, G_LEVEL)).friction(0.9), None);
        for s in &self.solids {
            let c = if s.shape == "cylinder" { ColliderBuilder::cylinder(s.half[1], s.half[0]) } else { ColliderBuilder::cuboid(s.half[0], s.half[1], s.half[2]) };
            let pose = Pose::from_parts(Vector::from(s.p), Rotation::from_xyzw(s.q[0], s.q[1], s.q[2], s.q[3]).normalize());
            w.insert_collider(c.position(pose).collision_groups(g).friction(0.9), None);
        }
        for t in &self.trees {
            let c = ColliderBuilder::cylinder(t.h * 0.5, t.r).translation(Vector::new(t.p[0], t.p[1] + t.h * 0.5 - 0.3, t.p[2]));
            w.insert_collider(c.collision_groups(g), None);
        }
        for r in &self.rocks {
            let [hx, hy, hz] = r.half;
            let b = match r.kind {
                "ball" => ColliderBuilder::ball(hx),
                "tent" => {
                    let v = |x: f32, y: f32, z: f32| Vector::new(x, y, z);
                    let pts = [v(-hx, 0.0, hz), v(hx, 0.0, hz), v(0.0, hy, hz), v(-hx, 0.0, -hz), v(hx, 0.0, -hz), v(0.0, hy, -hz)];
                    ColliderBuilder::convex_hull(&pts).expect("tent prism is convex")
                }
                _ => ColliderBuilder::cuboid(hx, hy, hz),
            };
            let c = b.translation(Vector::from(r.p)).rotation(Vector::new(0.0, r.yaw, 0.0));
            w.insert_collider(c.collision_groups(g), None);
        }
    }

    pub fn build_breakables(&self, w: &mut PhysicsWorld) -> Vec<Breakable> {
        let build = |b: &BreakableInit| {
            // A tunnel is open until it falls in.
            let open = b.kind == BreakableKind::Rockfall;
            let collider = (!open).then(|| w.insert_collider(breakables::collider(b), None));
            Breakable { id: b.id, kind: b.kind, hp: breakables::hit_points(b.kind), on: !matches!(b.kind, BreakableKind::Door | BreakableKind::Shutter), locked: false, by: 0, collider }
        };
        self.breakables.iter().map(build).collect()
    }

    pub fn build_props(&self, w: &mut PhysicsWorld) -> Vec<RigidBodyHandle> {
        let g = groups(G_PROP, Group::ALL);
        self.props
            .iter()
            .map(|p| {
                let body = RigidBodyBuilder::dynamic()
                    .translation(Vector::from(p.p))
                    .rotation(Vector::new(0.0, p.yaw, 0.0))
                    .linear_damping(0.25)
                    .angular_damping(0.5)
                    .ccd_enabled(true);
                let c = match p.kind {
                    PropKind::Crate => ColliderBuilder::cuboid(p.half[0], p.half[1], p.half[2]).density(70.0),
                    PropKind::Barrel => ColliderBuilder::cylinder(p.half[1], p.half[0]).density(90.0),
                };
                w.insert(body, c.friction(0.7).collision_groups(g)).0
            })
            .collect()
    }
}

/// Lobby semicircle behind the fire, facing the camera that sits on +Z.
pub fn lobby_slot(slot: u8) -> ([f32; 3], f32) {
    let a = (slot as f32 - 2.5) * 0.46;
    let (x, z) = (a.sin() * 2.9, -a.cos() * 2.3);
    // Yaw 0 faces +Z; turn the outer slots part-way in towards the fire.
    ([x, 0.0, z], -a * 0.45)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_flat_camp_and_steep_cliff() {
        let (a, b, c) = (WorldData::generate(7), WorldData::generate(7), WorldData::generate(8));
        assert_eq!(a.heights, b.heights);
        assert_eq!(a.trees.len(), b.trees.len());
        assert_ne!(a.heights, c.heights);
        assert_eq!(a.heights.len(), GRID_RES * GRID_RES);
        assert_eq!(a.props.len(), PROP_COUNT);
        assert!(a.trees.len() > 180, "{}", a.trees.len());
        for i in 0..200 {
            let (ang, r) = (i as f32, CAMP_RADIUS * (i as f32 / 200.0));
            assert_eq!(a.height_at(ang.cos() * r, ang.sin() * r), 0.0);
        }
        for i in 0..32 {
            let ang = i as f32 / 32.0 * std::f32::consts::TAU;
            let at = |r: f32| a.height_at(ang.cos() * r, ang.sin() * r);
            assert!(at(49.5) - at(45.5) > 9.0, "cliff too low at {ang}");
        }
        assert!(a.trees.iter().all(|t| t.p[0].hypot(t.p[2]) > CAMP_RADIUS));
    }

    #[test]
    fn height_at_matches_the_rapier_heightfield() {
        let d = WorldData::generate(42);
        let mut w = PhysicsWorld::new();
        d.build_static(&mut w);
        w.step();
        let hf = w.colliders.iter().find(|(_, c)| c.shape().as_heightfield().is_some()).unwrap().0;
        let only = |h: ColliderHandle, _: &Collider| h == hf;
        let qp = w.query_pipeline_with_filter(QueryFilter::new().predicate(&only));
        let mut rng = Rng::new(1);
        for _ in 0..500 {
            let (x, z) = (rng.range(-48.0, 48.0), rng.range(-48.0, 48.0));
            let ray = Ray::new(Vector::new(x, 60.0, z), Vector::new(0.0, -1.0, 0.0));
            let (_, toi) = qp.cast_ray(&ray, 100.0, true).expect("terrain has no holes");
            assert!((60.0 - toi - d.height_at(x, z)).abs() < 0.01, "at {x},{z}");
        }
    }
}
