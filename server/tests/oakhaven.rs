//! CS07 part 2: the parish as ground to stand on. Everything the story needs can be walked to, by people and by
//! monsters, for every seed, and the landing only once the water is gone.
use std::collections::VecDeque;

use horror_server::constants::*;
use horror_server::maps::{self, pinefall};
use horror_server::nav::Nav;
use horror_server::protocol::*;
use horror_server::world::WorldData;
use rapier3d::prelude::Vector;

/// Every cell a monster of this class reaches from here, as a lookup by position.
fn reach(w: &WorldData, nav: &Nav, class: usize, from: [f32; 2]) -> impl Fn(f32, f32) -> bool + use<> {
    let n = w.size as usize;
    let at = |v: f32| (v + w.size * 0.5).floor() as i32;
    let mid = |i: i32| i as f32 + 0.5 - w.size * 0.5;
    let mut seen = vec![false; n * n];
    let mut todo = VecDeque::from([(at(from[0]), at(from[1]))]);
    while let Some((x, z)) = todo.pop_front() {
        if x < 0 || z < 0 || x >= n as i32 || z >= n as i32 || seen[z as usize * n + x as usize] || !nav.walkable([mid(x), mid(z)], class) {
            continue;
        }
        seen[z as usize * n + x as usize] = true;
        todo.extend([(x + 1, z), (x - 1, z), (x, z + 1), (x, z - 1)]);
    }
    let half = w.size * 0.5;
    move |x, z| {
        let (cx, cz) = ((x + half).floor() as i32, (z + half).floor() as i32);
        (-1..=1).any(|dx| (-1..=1).any(|dz| seen.get(((cz + dz) * n as i32 + cx + dx) as usize) == Some(&true)))
    }
}

fn places(w: &WorldData) -> Vec<(String, [f32; 2])> {
    let mut out: Vec<_> = maps::def(MapId::Pinefall).zones.iter().filter(|z| z.0 != "landing").map(|(k, z)| (k.clone(), [z[0] + 4.5, z[1] - 5.5])).collect();
    out.extend(w.interacts.iter().map(|t| (format!("{:?} {}", t.kind, t.key), [t.p[0], t.p[2]])));
    out.extend(pinefall::CORES.iter().map(|c| ("core".into(), *c)));
    out.extend([[3.5, -28.0], [-14.0, -24.0], [80.5, 60.0], [70.0, 76.0], [20.0, 60.5], [-6.0, 60.5], [30.0, 48.5]].map(|p| (format!("below {p:?}"), p)));
    out
}

#[test]
fn everything_can_be_walked_to_from_the_fire_and_the_landing_only_after_the_sluice() {
    for seed in 0..6 {
        let w = maps::build(MapId::Pinefall, seed);
        let mut nav = Nav::new(&w);
        let [cx, cz, _] = maps::def(MapId::Pinefall).zones["camp"];
        let [lx, lz, _] = maps::def(MapId::Pinefall).zones["landing"];
        let start = [cx + 5.5, cz + 0.5];
        for class in 0..2 {
            let to = reach(&w, &nav, class, start);
            for (name, [x, z]) in places(&w) {
                // A brute does not fit through a door, but it gets to the wall beside it.
                let ok = to(x, z) || (class == 1 && w.indoors_at(x, z));
                assert!(ok, "seed {seed} class {class}: no way to {name} at {x},{z}");
            }
            assert!(!to(lx, lz), "seed {seed}: walked to the landing through the water");
        }
        assert!(nav.tide(WATER_LOW));
        assert!(reach(&w, &nav, 1, start)(lx, lz), "seed {seed}: the causeway does not lead anywhere");
        assert!(nav.tide(WATER_HIGH));
        assert!(!reach(&w, &nav, 0, start)(lx, lz));
    }
}

#[test]
fn the_squeeze_lets_nobody_through_who_stands() {
    let w = maps::build(MapId::Pinefall, 3);
    let nav = Nav::new(&w);
    assert!((-40..-33).any(|z| (0..2).all(|c| !nav.walkable([10.5, z as f32 + 0.5], c) && !nav.walkable([9.5, z as f32 + 0.5], c))));
}

#[test]
fn water_lies_where_the_ground_is_low_and_nowhere_else() {
    let w = maps::build(MapId::Pinefall, 3);
    let d = |x: f32, z: f32, level: f32| w.depth(level, Vector::new(x, w.height_at(x, z), z));
    assert!((0.4..0.7).contains(&d(-14.0, 30.0, WATER_HIGH)), "knee deep at the quay: {}", d(-14.0, 30.0, WATER_HIGH));
    assert!(d(-78.0, -78.0, WATER_HIGH) > WADE_DEEP && d(-78.0, -78.0, WATER_LOW) == 0.0);
    assert!(d(-78.0 + 14.0, -78.0 - 14.0, WATER_HIGH) > 2.0);
    for (x, z) in [(80.5, 70.0), (10.0, -28.0), (20.0, 60.5), (-92.0, 84.0), (-58.0, -58.0)] {
        assert_eq!(d(x, z, WATER_HIGH), 0.0, "water at {x},{z}");
    }
    // The bank is dry all the way round, but for the cliff.
    for [x, z, r] in &w.pools {
        for k in 0..64 {
            let a = k as f32 * 0.0982;
            let (px, pz) = (x + a.sin() * (r - 0.3), z + a.cos() * (r - 0.3));
            assert!(w.edge(px, pz) > w.limit || w.height_at(px, pz) > WATER_HIGH, "a wall of water at {px},{pz}: {}", w.height_at(px, pz));
        }
    }
}

#[test]
fn covers_are_too_high_to_climb_and_passages_high_enough_to_stand() {
    let w = maps::build(MapId::Pinefall, 1);
    for r in w.indoors.iter().filter(|r| r.p[1] < 0.0) {
        let floor = w.height_at(r.p[0], r.p[2]);
        let over = w.solids.iter().filter(|s| (s.p[0] - r.p[0]).abs() < 0.1 && (s.p[2] - r.p[2]).abs() < 0.1 && s.p[1] + s.half[1] > 1.0 && s.half[0].min(s.half[2]) > 1.2);
        let (mut under, mut top) = (f32::MAX, f32::MIN);
        for s in over {
            (under, top) = (under.min(s.p[1] - s.half[1]), top.max(s.p[1] + s.half[1]));
        }
        assert!(under - floor > STAND_HEIGHT + 0.2 && top > 1.6, "{:?}: floor {floor}, cover {under}..{top}", r.p);
    }
}
