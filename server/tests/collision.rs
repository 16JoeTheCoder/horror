//! One stress test for everything that has a body, on every map: players who mash the keys along every wall, thirty-five
//! monsters after them, carts at full speed. Nobody ends a tick inside something solid, under the ground or outside the
//! map. The tests of single maps and systems do not repeat this.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::constants::*;
use horror_server::design::DESIGN;
use horror_server::maps;
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::vehicle;
use horror_server::world::{Rng, groups};
use rapier3d::prelude::*;
use tokio::sync::mpsc;

const MAPS: [MapId; 7] = [MapId::Camp, MapId::Pinefall, MapId::Site09, MapId::Endless, MapId::Flat, MapId::StJude, MapId::RedlineSector9];
const KINDS: [EnemyKind; 5] = [EnemyKind::Crawler, EnemyKind::Lurker, EnemyKind::Shrieker, EnemyKind::Mimic, EnemyKind::Brute];
/// How far a body may press into something before it counts as inside.
const SKIN: f32 = 0.06;

/// Deepest a sphere of radius `r` at `at` is inside static scenery, terrain left out.
fn depth(room: &Room, at: Vector, r: f32) -> f32 {
    pressed(room, at, r, false)
}
fn pressed(room: &Room, at: Vector, r: f32, beside: bool) -> f32 {
    let ball = Ball::new(r);
    let pose = Pose::from_translation(at);
    let q = room.sim.phys.query_pipeline_with_filter(QueryFilter::new().groups(groups(Group::GROUP_3, Group::GROUP_1)));
    q.intersect_shape(pose, &ball)
        .filter(|(_, c)| c.shape().as_heightfield().is_none() && c.shape().as_halfspace().is_none())
        .filter_map(|(_, c)| rapier3d::parry::query::contact(&pose, &ball, c.position(), c.shape(), 0.0).ok().flatten())
        // A roof edge over a tall head is not a wall: they duck.
        .filter(|c| !beside || c.normal1.y.abs() < 0.7)
        .map(|c| -c.dist)
        .fold(0.0, f32::max)
}

/// Places worth trying: beside walls, rocks, trunks, below ground, in the open.
fn spots(room: &Room, rng: &mut Rng, n: usize) -> Vec<[f32; 2]> {
    let w = &room.sim.data;
    let mut at: Vec<[f32; 3]> = w.solids.iter().map(|s| s.p).collect();
    at.extend(w.rocks.iter().map(|r| r.p));
    at.extend(w.trees.iter().step_by(9).map(|t| t.p));
    at.extend(w.zones.iter().map(|z| z.p));
    let mut out = vec![];
    while out.len() < n {
        let p = at[(rng.f() * at.len() as f32) as usize % at.len()];
        let (a, r) = (rng.range(0.0, std::f32::consts::TAU), rng.range(0.6, 3.0));
        let [x, z] = [p[0] + a.sin() * r, p[2] + a.cos() * r];
        let y = w.height_at(x, z);
        if w.edge(x, z) < w.limit - 2.0 && depth(room, Vector::new(x, y + 0.5, z), 0.42) == 0.0 && depth(room, Vector::new(x, y + 1.4, z), 0.42) == 0.0 {
            out.push([x, z]);
        }
    }
    out
}

fn storm(map: MapId, seed: u32) {
    let mut room = Room::new("TESTX".into(), seed, true);
    let mut c: Vec<(u32, mpsc::Receiver<Utf8Bytes>)> = (0..5)
        .map(|i| {
            let (tx, rx) = mpsc::channel(8_000);
            (room.join(Identity { auth_id: format!("a{i}"), name: format!("P{i}") }, i as u64 + 1, tx).unwrap(), rx)
        })
        .collect();
    room.handle(c[0].0, 1, ClientMsg::LobbyStartMatch);
    if map != MapId::Camp {
        room.start_on(map);
    }
    (room.director.on, room.storm.on) = (false, false);
    // The probe itself: it feels a rock and a trunk it is put into.
    room.tick();
    for p in room.sim.data.rocks.iter().map(|r| r.p).chain(room.sim.data.trees.iter().map(|t| [t.p[0], t.p[1] + 1.0, t.p[2]])).take(60) {
        assert!(depth(&room, p.into(), 0.3) > 0.15, "{map:?}: the probe is blind at {p:?}");
    }
    let mut rng = Rng::new(seed ^ 0xC011);
    let mut pressed = 0u32;
    let mut keys = vec![InputFrame::default(); 5];
    let (mut seq, mut deep) = (0, [0u32; 64]);
    for round in 0..10 {
        room.enemies.clear();
        let at = spots(&room, &mut rng, 5);
        for (i, [x, z]) in at.iter().enumerate() {
            let y = room.sim.data.height_at(*x, *z) + 0.03;
            room.sim.respawn(i);
            room.sim.teleport(i, ([*x, y, *z], 0.0));
        }
        for n in 0..MAX_ENEMIES {
            let near = at[n % 5];
            let a = n as f32 * 2.4;
            let p = Vector::new(near[0] + a.sin() * (4.0 + n as f32 * 0.4), 0.0, near[1] + a.cos() * (4.0 + n as f32 * 0.4));
            if let Some(id) = room.enemies.spawn(&room.sim, KINDS[n % 5], p) {
                room.enemies.hunt(&room.sim, id, c[n % 5].0, 60.0);
            }
        }
        if round % 3 == 0 && !room.sim.carts.is_empty() {
            let cart = room.sim.carts[0].id;
            let k = room.sim.carts.iter().position(|c| c.id == cart).unwrap();
            vehicle::board(&mut room.sim, 0, k, 0, "in");
        }
        for t in 0..150 {
            for (i, (pid, _)) in c.iter().enumerate() {
                if (t + i * 7) % 20 == 0 {
                    keys[i] = InputFrame {
                        move_x: rng.range(-1.0, 1.0),
                        move_z: if rng.f() < 0.8 { 1.0 } else { -1.0 },
                        yaw: rng.range(0.0, std::f32::consts::TAU),
                        sprint: rng.f() < 0.7,
                        jump: rng.f() < 0.4,
                        crouch: rng.f() < 0.2,
                        roll_dir: if rng.f() < 0.2 { 1 } else { 0 },
                        weapon_slot: 1,
                        ..Default::default()
                    };
                }
                seq += 1;
                room.handle(*pid, i as u64 + 1, ClientMsg::InputFrame(InputFrame { seq, ..keys[i].clone() }));
            }
            // Nobody dies of this, they have walls to run into.
            room.sim.players.iter_mut().for_each(|p| p.hp = MAX_HP);
            room.tick();
            c.iter_mut().for_each(|(_, rx)| while rx.try_recv().is_ok() {});
            let w = &room.sim.data;
            for (i, p) in room.sim.players.iter().enumerate() {
                let m = &p.m;
                assert!(m.pos.is_finite() && w.edge(m.pos.x, m.pos.z) < w.limit + 4.5, "{map:?} {seed}: player {i} left the map at {:?}", m.pos);
                if p.held() || p.vehicle != 0 {
                    continue;
                }
                assert!(m.pos.y > w.height_at(m.pos.x, m.pos.z) - 0.12, "{map:?} {seed}: player {i} is {} m under the ground at {:?}", w.height_at(m.pos.x, m.pos.z) - m.pos.y, m.pos);
                for y in [CAPSULE_RADIUS + 0.03, m.height - CAPSULE_RADIUS] {
                    let d = depth(&room, m.pos + Vector::Y * y, CAPSULE_RADIUS);
                    pressed += (depth(&room, m.pos + Vector::Y * y, CAPSULE_RADIUS + 0.08) > 0.0) as u32;
                    assert!(d < SKIN, "{map:?} {seed} round {round} tick {t}: player {i} is {d} m inside something at {:?}", m.pos);
                }
            }
            for e in room.enemies.list.iter().filter(|e| e.hp > 0.0 && !e.perched()) {
                assert!(e.pos.is_finite() && (e.pos.y - w.height_at(e.pos.x, e.pos.z)).abs() < 0.05, "{map:?} {seed}: {:?} floats at {:?}", e.kind, e.pos);
                // At the height of its belly: what is over its head or under its knees is not a wall.
                let r = e.radius();
                let d = self::pressed(&room, e.pos + Vector::Y * (e.height() * 0.5).max(r + 0.05), r * 0.9, true);
                let k = (e.id % 64) as usize;
                deep[k] = if d > SKIN * 2.0 { deep[k] + 1 } else { 0 };
                assert!(deep[k] < 4, "{map:?} {seed} round {round} tick {t}: {:?} is {d} m inside something at {:?}", e.kind, e.pos);
            }
            for k in &room.sim.carts {
                let at = room.sim.phys.bodies[k.body].translation();
                assert!(at.is_finite() && at.y > w.height_at(at.x, at.z) - 0.3, "{map:?} {seed}: a cart under the ground at {at:?}");
            }
        }
        for i in 0..5 {
            if room.sim.players[i].vehicle != 0 {
                vehicle::leave(&mut room.sim, i);
            }
        }
    }
    assert!(pressed > 200, "{map:?} {seed}: hardly anybody touched a wall: {pressed}");
}

#[test]
fn nothing_with_a_body_is_ever_inside_anything_solid() {
    std::thread::scope(|s| {
        for map in MAPS {
            for seed in [3, 77] {
                s.spawn(move || storm(map, seed));
            }
        }
    });
}

/// Wherever a player can land, a player can leave: from every hollow and gap that no monster's map knows, some way of
/// walking and jumping leads back to where the map does.
#[test]
fn there_is_no_hole_nobody_gets_out_of() {
    std::thread::scope(|s| {
        for map in MAPS {
            s.spawn(move || pits(map));
        }
    });
}

fn pits(map: MapId) {
    use horror_server::{maps, nav::Nav, sim::Sim};
    let data = std::sync::Arc::new(maps::build(map, 7));
    let nav = Nav::new(&data);
    let mut open = std::collections::HashSet::new();
    let cell = |x: f32, z: f32| (x.floor() as i32, z.floor() as i32);
    let mut todo: Vec<_> = data.spawns.iter().map(|s| cell(s.0[0], s.0[2])).collect();
    while let Some((x, z)) = todo.pop() {
        if nav.walkable([x as f32 + 0.5, z as f32 + 0.5], 0) && open.insert((x, z)) {
            todo.extend([(x + 1, z), (x - 1, z), (x, z + 1), (x, z - 1)]);
        }
    }
    // Shut doors and shutters part the map; every part with room in it counts as a place to be.
    let n = data.size as i32 / 2;
    let mut seen = open.clone();
    for (x, z) in (-n..n).flat_map(|x| (-n..n).map(move |z| (x, z))) {
        let (mut part, mut todo) = (vec![], vec![(x, z)]);
        while let Some((x, z)) = todo.pop() {
            if nav.walkable([x as f32 + 0.5, z as f32 + 0.5], 0) && seen.insert((x, z)) {
                part.push((x, z));
                todo.extend([(x + 1, z), (x - 1, z), (x, z + 1), (x, z - 1)]);
            }
        }
        if part.len() > 12 {
            open.extend(part);
        }
    }
    let mut sim = Sim::new(data.clone());
    sim.add_player(1, "a".into(), "P".into(), 0, 0, ([0.0, 0.0, 0.0], 0.0));
    sim.players[0].connected = true;
    sim.phys.step();
    let down = |sim: &Sim, x: f32, z: f32| {
        let y = data.height_at(x, z);
        let f = QueryFilter::new().groups(groups(Group::GROUP_3, Group::GROUP_1));
        sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(Vector::new(x, y + 6.0, z), -Vector::Y), 20.0, true).map(|h| y + 6.0 - h.1)
    };
    // Where feet can get from where the map is open: over anything no higher than a good jump. A yard behind four mounds is nowhere.
    let mut reach: std::collections::HashMap<(i32, i32), f32> = open.iter().map(|&(x, z)| ((x, z), data.height_at(x as f32 + 0.5, z as f32 + 0.5))).collect();
    let mut todo: Vec<_> = reach.keys().copied().collect();
    while let Some((x, z)) = todo.pop() {
        let from = reach[&(x, z)];
        for c in [(x + 1, z), (x - 1, z), (x, z + 1), (x, z - 1)] {
            if !reach.contains_key(&c)
                && let Some(y) = down(&sim, c.0 as f32 + 0.47, c.1 as f32 + 0.47)
                && y < from + 1.5
            {
                reach.insert(c, y);
                todo.push(c);
            }
        }
    }
    let mut tried = 0;
    let (mut stuck, mut rng) = (vec![], Rng::new(5));
    for (cx, cz) in (-n..n).flat_map(|x| (-n..n).map(move |z| (x, z))) {
        // Not on the grid that walls are laid on: a ray fits between two of them.
        let (x, z) = (cx as f32 + 0.47, cz as f32 + 0.47);
        if open.contains(&(cx, cz)) || data.edge(x, z) > data.limit - 2.0 {
            continue;
        }
        let y = data.height_at(x, z);
        let Some(&feet) = reach.get(&(cx, cz)) else { continue };
        if feet > y + 0.5 || feet < data.pit {
            continue;
        }
        tried += 1;
        let mut free = false;
        // A way out is a way out for every place it leads through.
        let mut way = vec![(cx, cz)];
        'ways: for k in 0..16 {
            way.truncate(1);
            sim.teleport(0, ([x, feet + 0.05, z], 0.0));
            let yaw = k as f32 * std::f32::consts::TAU / 16.0 + rng.range(-0.1, 0.1);
            for t in 0..180 {
                let seq = sim.players[0].ack + 1;
                sim.players[0].queue.push_back(InputFrame { seq, move_z: 1.0, sprint: true, jump: t % 12 == 0, yaw: yaw + if t > 90 { 0.7 } else { 0.0 }, ..Default::default() });
                sim.step(DT);
                let p = sim.players[0].m.pos;
                let (here, stands) = (cell(p.x, p.z), (p.y - data.height_at(p.x, p.z)).abs() < 0.6);
                if stands && way.last() != Some(&here) {
                    way.push(here);
                }
                if p.y < data.pit || open.contains(&here) && stands {
                    free = true;
                    break 'ways;
                }
            }
        }
        if sim.players[0].dead {
            sim.respawn(0);
        }
        if free {
            open.extend(way);
        } else {
            stuck.push([x, feet, z]);
        }
    }
    assert!(stuck.is_empty(), "{map:?}: {} of {tried} places hold whoever falls in: {:.1?}", stuck.len(), stuck.iter().step_by(stuck.len().div_ceil(24)).collect::<Vec<_>>());
}

#[test]
fn every_note_has_something_on_it() {
    for map in MAPS {
        for t in maps::build(map, 7).interacts.iter().filter(|t| t.kind == InteractKind::Note) {
            assert!(DESIGN.notes.get(&t.key).is_some_and(|n| !n.text.is_empty()), "{map:?}: {} is blank", t.key);
        }
    }
}
