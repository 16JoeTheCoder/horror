//! CS05: maps as data, doors that break, things to use, and teammates on your back.
use std::f32::consts::{FRAC_PI_2, PI};

use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::constants::*;
use horror_server::maps;
use horror_server::protocol::*;
use horror_server::room::Room;
use rapier3d::prelude::*;
use tokio::sync::mpsc;

struct Client {
    pid: u32,
    conn: u64,
    rx: mpsc::Receiver<Utf8Bytes>,
    seq: u32,
}
impl Client {
    fn events(&mut self, kind: &str) -> Vec<serde_json::Value> {
        std::iter::from_fn(|| self.rx.try_recv().ok())
            .map(|t| serde_json::from_str::<serde_json::Value>(&t).unwrap())
            .filter(|m| m["type"] == "Events")
            .flat_map(|m| m["list"].as_array().unwrap().clone())
            .filter(|e| e["kind"] == kind)
            .collect()
    }
}

fn playing(n: usize, map: MapId) -> (Room, Vec<Client>) {
    let mut room = Room::new("TESTC".into(), 4321, true);
    let mut c: Vec<_> = (0..n)
        .map(|i| {
            let (tx, rx) = mpsc::channel(20_000);
            let id = Identity { auth_id: format!("auth-{i}"), name: format!("P{i}") };
            Client { pid: room.join(id, i as u64 + 1, tx).unwrap(), conn: i as u64 + 1, rx, seq: 0 }
        })
        .collect();
    room.handle(c[0].pid, c[0].conn, ClientMsg::LobbyStartMatch);
    if map != MapId::Camp {
        room.start_on(map);
        // These tests are about things, not about the chapter.
        room.story.on = false;
    }
    (room.director.on, room.storm.on) = (false, false);
    run(&mut room, &mut c, 3, |_| InputFrame::default());
    (room, c)
}
fn run(room: &mut Room, c: &mut [Client], ticks: usize, f: impl Fn(usize) -> InputFrame) {
    for _ in 0..ticks {
        for (i, c) in c.iter_mut().enumerate() {
            c.seq += 1;
            room.handle(c.pid, c.conn, ClientMsg::InputFrame(InputFrame { seq: c.seq, ..f(i) }));
        }
        room.tick();
    }
}
fn put(room: &mut Room, i: usize, x: f32, z: f32, yaw: f32) {
    let y = room.sim.data.height_at(x, z) + 0.03;
    room.sim.teleport(i, ([x, y, z], yaw));
}
fn at(room: &Room, i: usize) -> Vector {
    room.sim.players[i].m.pos
}
/// Shares nothing with the game's own placement code: does a slimmer body overlap anything solid here?
fn stuck(room: &Room, i: usize) -> bool {
    let p = &room.sim.players[i];
    let body = Capsule::new_y(p.m.height * 0.5 - CAPSULE_RADIUS, CAPSULE_RADIUS - 0.04);
    let g = horror_server::world::groups(Group::GROUP_3, Group::GROUP_1 | Group::GROUP_2);
    let q = room.sim.phys.query_pipeline_with_filter(QueryFilter::new().groups(g));
    q.intersect_shape(Pose::from_translation(p.m.pos + Vector::Y * (p.m.height * 0.5 + 0.02)), &body).next().is_some()
}
fn door(room: &Room) -> (usize, BreakableInit) {
    let b = room.sim.data.breakables.iter().position(|b| b.kind == BreakableKind::Door).unwrap();
    (b, room.sim.data.breakables[b].clone())
}
const G: fn() -> InputFrame = || InputFrame { carry: true, ..Default::default() };

#[test]
fn a_carrier_covers_ground_at_three_quarter_speed_and_sets_the_passenger_down() {
    let (mut room, mut c) = playing(2, MapId::Camp);
    put(&mut room, 0, -3.0, -6.0, FRAC_PI_2);
    put(&mut room, 1, -3.0, -4.8, 0.0);
    room.sim.players[1].downed = true;
    room.sim.players[1].bleedout = 60.0;
    run(&mut room, &mut c, 1, |i| if i == 0 { G() } else { Default::default() });
    assert_eq!((room.sim.players[0].carrying, room.sim.players[1].carried_by), (c[1].pid, c[0].pid));
    let walk = |i: usize| if i == 0 { InputFrame { move_z: 1.0, yaw: FRAC_PI_2, jump: true, roll_dir: 1, ..Default::default() } } else { InputFrame { move_z: 1.0, ..Default::default() } };
    run(&mut room, &mut c, 15, walk);
    let from = at(&room, 0);
    let mut ticks = 0;
    while (at(&room, 0) - from).length() < 8.0 && ticks < 300 {
        run(&mut room, &mut c, 1, walk);
        ticks += 1;
        let gap = at(&room, 1) - at(&room, 0);
        assert!(gap.x.hypot(gap.z) < 0.01 && gap.y < 1.0, "passenger drifted {gap:?}");
        assert!(room.sim.players[0].m.roll_t <= 0.0 && at(&room, 0).y < 0.3, "rolled or jumped with somebody on their back");
    }
    let speed = 8.0 / (ticks as f32 * DT);
    assert!((speed / (WALK_SPEED * CARRY_SPEED_MULT) - 1.0).abs() < 0.06, "{speed} m/s");
    run(&mut room, &mut c, 1, |i| if i == 0 { G() } else { Default::default() });
    run(&mut room, &mut c, 20, |_| Default::default());
    assert_eq!((room.sim.players[0].carrying, room.sim.players[1].carried_by), (0, 0));
    assert!(!stuck(&room, 1) && at(&room, 1).y.abs() < 0.1, "{:?}", at(&room, 1));
    let told = c[1].events("carry");
    assert_eq!(told.iter().map(|e| e["on"].as_bool().unwrap()).collect::<Vec<_>>(), [true, false]);
}

/// Setting somebody down beside walls, rocks and trees never leaves them inside one or behind one.
#[test]
fn a_passenger_is_never_set_down_inside_something() {
    let (mut room, mut c) = playing(2, MapId::Pinefall);
    // This test is about where a body is set down, not about the survivor in the village.
    room.enemies.npcs.clear();
    let mut spots: Vec<[f32; 3]> = room.sim.data.solids.iter().map(|s| s.p).collect();
    spots.extend(room.sim.data.rocks.iter().take(20).map(|r| r.p));
    let mut tried = 0;
    for (n, s) in spots.iter().enumerate() {
        for k in 0..4 {
            let a = (n + k * 2) as f32 * 0.785;
            put(&mut room, 0, s[0] + a.sin() * 1.1, s[2] + a.cos() * 1.1, a + PI);
            if stuck(&room, 0) {
                continue;
            }
            tried += 1;
            let base = at(&room, 0);
            room.sim.teleport(1, (base.into(), 0.0));
            (room.sim.players[1].downed, room.sim.players[1].bleedout) = (true, 60.0);
            run(&mut room, &mut c, 1, |i| if i == 0 { G() } else { Default::default() });
            assert_ne!(room.sim.players[0].carrying, 0);
            run(&mut room, &mut c, 1, |_| InputFrame { yaw: a + PI, ..Default::default() });
            run(&mut room, &mut c, 1, |i| if i == 0 { G() } else { Default::default() });
            run(&mut room, &mut c, 12, |_| InputFrame { yaw: a + PI, ..Default::default() });
            let (p, q) = (at(&room, 0), at(&room, 1));
            assert!(!stuck(&room, 1), "at {s:?} side {k}: {q:?}");
            assert!((p - q).length() < 2.6 && q.y > room.sim.data.height_at(q.x, q.z) - 0.1, "at {s:?} side {k}: {p:?} {q:?}");
            let ray = Ray::new(p + Vector::Y * 0.7, q - p);
            let g = horror_server::world::groups(Group::GROUP_3, Group::GROUP_1);
            assert!(room.sim.phys.query_pipeline_with_filter(QueryFilter::new().groups(g)).cast_ray(&ray, 1.0, true).is_none(), "through a wall at {s:?}");
            room.sim.players[1].downed = false;
        }
    }
    assert!(tried > 40, "{tried}");
}

#[test]
fn whatever_ends_a_carry_ends_it_for_both() {
    for what in ["carrier down", "carrier gone", "passenger gone", "stage", "revived"] {
        let (mut room, mut c) = playing(3, MapId::Camp);
        put(&mut room, 0, -3.0, -6.0, 0.0);
        put(&mut room, 1, -3.0, -5.0, 0.0);
        put(&mut room, 2, 5.0, -6.0, 0.0);
        (room.sim.players[1].downed, room.sim.players[1].bleedout) = (true, 60.0);
        run(&mut room, &mut c, 1, |i| if i == 0 { G() } else { Default::default() });
        assert_ne!(room.sim.players[0].carrying, 0, "{what}");
        match what {
            "carrier down" => horror_server::combat::down(&mut room.sim, 0, 0, Vector::Y),
            "carrier gone" => room.disconnect(c[0].pid, c[0].conn),
            "passenger gone" => room.disconnect(c[1].pid, c[1].conn),
            "stage" => room.stage_clear(),
            _ => (room.sim.players[1].downed, room.sim.players[1].hp) = (false, 40.0),
        }
        for _ in 0..4 {
            room.tick();
        }
        assert!(room.sim.players.iter().all(|p| p.carrying == 0 && p.carried_by == 0), "{what}");
        assert!(at(&room, 1).y < 0.3, "{what}: left in the air {:?}", at(&room, 1));
    }
}

/// One leg is enough to be carried, and riding does not disarm you or make you a target of your own carrier.
#[test]
fn a_rider_can_shoot_past_the_carrier_and_climb_down() {
    let (mut room, mut c) = playing(2, MapId::Camp);
    put(&mut room, 0, -4.0, -6.0, 0.0);
    put(&mut room, 1, -4.0, -7.0, 0.0);
    run(&mut room, &mut c, 1, |i| if i == 0 { G() } else { Default::default() });
    assert_eq!(room.sim.players[0].carrying, 0, "carried a healthy teammate");
    room.sim.players[1].limb_mask = 1 << 8;
    run(&mut room, &mut c, 1, |_| Default::default());
    run(&mut room, &mut c, 1, |i| if i == 0 { G() } else { Default::default() });
    assert_ne!(room.sim.players[0].carrying, 0);
    let fire = |i: usize| InputFrame { fire: true, weapon_slot: 1, pitch: if i == 0 { 0.0 } else { -0.5 }, ..Default::default() };
    run(&mut room, &mut c, 45, fire);
    assert_eq!(room.sim.players[0].weapon, 1, "the carrier has one hand");
    assert!(room.sim.players[1].mag[0] < WEAPON_MAG, "the rider never fired");
    assert_eq!((room.sim.players[0].hp, room.sim.players[1].hp), (MAX_HP, MAX_HP), "they shot each other");
    run(&mut room, &mut c, 1, |i| if i == 1 { G() } else { Default::default() });
    assert_eq!(room.sim.players[1].carried_by, 0, "could not climb down");
}
const DOOR: f32 = 90.0;
const WEAPON_MAG: u16 = horror_server::combat::WEAPONS[0].mag;

#[test]
fn a_door_stops_a_player_and_a_bullet_until_it_breaks() {
    let (mut room, mut c) = playing(1, MapId::Pinefall);
    let (k, d) = door(&room);
    // Outside, 3 m in front of it, looking at it.
    let (x, z, yaw) = (d.p[0] + d.yaw.sin() * 3.0, d.p[2] + d.yaw.cos() * 3.0, d.yaw + PI);
    let side = |v: Vector| (v.x - d.p[0]) * d.yaw.sin() + (v.z - d.p[2]) * d.yaw.cos();
    put(&mut room, 0, x, z, yaw);
    run(&mut room, &mut c, 60, |_| InputFrame { move_z: 1.0, sprint: true, yaw, ..Default::default() });
    assert!(side(at(&room, 0)) > 0.3, "walked through a closed door");
    assert!(room.sim.breakables[k].collider.is_some());

    let shots = |room: &mut Room, c: &mut Vec<Client>, n: usize| {
        put(room, 0, x, z, yaw);
        for _ in 0..n {
            room.sim.players[0].refill();
            run(room, c, 1, |_| InputFrame { fire: true, weapon_slot: 2, yaw, ..Default::default() });
            run(room, c, 14, |_| InputFrame { weapon_slot: 2, yaw, ..Default::default() });
        }
        c[0].events("impact")
    };
    run(&mut room, &mut c, 12, |_| InputFrame { weapon_slot: 2, yaw, ..Default::default() });
    c[0].events("impact");
    let hit = shots(&mut room, &mut c, 1);
    assert_eq!(hit.len(), 1, "{hit:?}");
    assert_eq!(hit[0]["surface"], "wood");
    let dmg = DOOR - room.sim.breakables[k].hp;
    assert!(dmg > 1.0);
    // A jam swallows a shot now and then.
    for _ in 0..(DOOR / dmg).ceil() as usize + 4 {
        if room.sim.breakables[k].collider.is_some() {
            shots(&mut room, &mut c, 1);
        }
    }
    assert!(room.sim.breakables[k].collider.is_none(), "{} left", room.sim.breakables[k].hp);
    // Now both go through.
    let hit = (0..5).map(|_| shots(&mut room, &mut c, 1)).find(|h| !h.is_empty()).expect("five jams");
    let p = &hit[0]["p"];
    assert!(side(Vector::new(p[0].as_f64().unwrap() as f32, 0.0, p[2].as_f64().unwrap() as f32)) < -1.0, "{hit:?}");
    run(&mut room, &mut c, 60, |_| InputFrame { move_z: 1.0, yaw, ..Default::default() });
    assert!(side(at(&room, 0)) < -0.3, "the open doorway still blocks: {}", side(at(&room, 0)));
    // The next match hangs it again.
    room.start_on(MapId::Pinefall);
    assert!(room.sim.breakables[k].collider.is_some());
}

#[test]
fn a_pipe_breaks_doors_and_windows() {
    let (mut room, mut c) = playing(1, MapId::Pinefall);
    for kind in [BreakableKind::Door, BreakableKind::Window] {
        let k = room.sim.data.breakables.iter().position(|b| b.kind == kind).unwrap();
        let d = room.sim.data.breakables[k].clone();
        put(&mut room, 0, d.p[0] + d.yaw.sin() * 1.2, d.p[2] + d.yaw.cos() * 1.2, d.yaw + PI);
        let mut swings = 0;
        while room.sim.breakables[k].collider.is_some() && swings < 12 {
            run(&mut room, &mut c, 1, |_| InputFrame { fire: true, weapon_slot: 3, yaw: d.yaw + PI, pitch: -0.1, ..Default::default() });
            run(&mut room, &mut c, 30, |_| InputFrame { weapon_slot: 3, yaw: d.yaw + PI, pitch: -0.1, ..Default::default() });
            swings += 1;
        }
        assert!((1..=8).contains(&swings), "{kind:?} took {swings} swings");
    }
}

/// Another size, another grid, its own solids and spawns, after camp, in the same room and back again.
#[test]
fn another_map_loads_in_the_same_room_and_its_solids_are_solid() {
    let (mut room, mut c) = playing(2, MapId::Camp);
    room.start_on(MapId::Pinefall);
    let world = std::iter::from_fn(|| c[0].rx.try_recv().ok()).map(|t| serde_json::from_str::<serde_json::Value>(&t).unwrap()).filter(|m| m["type"] == "WorldInit").last().unwrap();
    let def = maps::def(MapId::Pinefall);
    assert_eq!(world["map_id"], "pinefall");
    assert_eq!((world["grid_res"].as_u64().unwrap() as usize, world["map_size"].as_f64().unwrap() as f32), (def.grid, def.size));
    assert_eq!(world["heights"].as_array().unwrap().len(), def.grid * def.grid);
    let camp = def.zones["camp"];
    run(&mut room, &mut c, 5, |_| Default::default());
    for i in 0..2 {
        assert!((at(&room, i).x - camp[0]).hypot(at(&room, i).z - camp[1]) < 7.0 && !stuck(&room, i), "{:?}", at(&room, i));
    }
    // Walk at every wall of every building from both sides of it.
    let walls: Vec<_> = room.sim.data.solids.iter().filter(|s| s.shape == "box" && s.half[1] > 0.4 && s.half[0].max(s.half[2]) > 0.3 && s.p[1] - s.half[1] < room.sim.data.height_at(s.p[0], s.p[2]) + 1.0).cloned().collect();
    assert!(walls.len() > 10);
    for w in &walls {
        let turn = 2.0 * w.q[1].atan2(w.q[3]) + if w.half[0] < w.half[2] { FRAC_PI_2 } else { 0.0 };
        for yaw in [turn, turn + PI] {
            put(&mut room, 0, w.p[0] - yaw.sin() * 1.0, w.p[2] - yaw.cos() * 1.0, yaw);
            if stuck(&room, 0) {
                continue;
            }
            run(&mut room, &mut c, 20, |_| InputFrame { move_z: 1.0, sprint: true, yaw, ..Default::default() });
            let past = (at(&room, 0).x - w.p[0]) * yaw.sin() + (at(&room, 0).z - w.p[2]) * yaw.cos();
            assert!(past < 0.0, "through {:?} heading {yaw}: {past}", w.p);
        }
    }
    room.end_match(false);
    assert_eq!((room.phase, room.sim.data.map), (Phase::Lobby, MapId::Camp));
}

#[test]
fn of_two_who_grab_the_fuse_together_exactly_one_gets_it() {
    let (mut room, mut c) = playing(2, MapId::Pinefall);
    let f = room.sim.data.interacts.iter().find(|t| t.kind == InteractKind::Fuse).unwrap().clone();
    let slot = room.sim.data.interacts.iter().find(|t| t.kind == InteractKind::FuseSlot && t.key == "generator").unwrap().clone();
    let used = |c: &mut Client, what: &str| c.events("interact").iter().filter(|e| e["what"] == what).count();
    let press = |i: usize| InputFrame { revive: true, yaw: [FRAC_PI_2, -FRAC_PI_2][i], pitch: -0.4, ..Default::default() };
    // An empty slot does nothing without the fuse.
    put(&mut room, 0, slot.p[0], slot.p[2] - 0.6, 0.0);
    run(&mut room, &mut c, 1, |_| InputFrame { revive: true, ..Default::default() });
    run(&mut room, &mut c, 1, |_| Default::default());
    assert_eq!(used(&mut c[0], "fuse_slot"), 0);

    put(&mut room, 0, f.p[0] + 0.2, f.p[2] - 0.5, 0.0);
    put(&mut room, 1, f.p[0] + 0.6, f.p[2] - 0.5, 0.0);
    run(&mut room, &mut c, 1, press);
    run(&mut room, &mut c, 3, |_| Default::default());
    run(&mut room, &mut c, 1, press);
    assert_eq!(used(&mut c[0], "fuse"), 1);
    assert_eq!((room.sim.used.contains(&f.id), room.sim.bag.len()), (true, 1));

    put(&mut room, 1, slot.p[0], slot.p[2] - 0.6, 0.0);
    run(&mut room, &mut c, 1, |_| Default::default());
    run(&mut room, &mut c, 1, |_| InputFrame { revive: true, ..Default::default() });
    assert_eq!(used(&mut c[0], "fuse_slot"), 1);
    assert!(room.sim.bag.is_empty() && room.sim.used.contains(&slot.id));
}

#[test]
fn reviving_comes_before_using_things_and_walls_stop_hands() {
    let (mut room, mut c) = playing(2, MapId::Pinefall);
    let n = room.sim.data.interacts.iter().find(|t| t.kind == InteractKind::Radio).unwrap().clone();
    put(&mut room, 0, n.p[0], n.p[2] + 0.8, PI);
    put(&mut room, 1, n.p[0] + 0.5, n.p[2] + 1.2, 0.0);
    (room.sim.players[1].downed, room.sim.players[1].bleedout) = (true, 60.0);
    let f = |i: usize| if i == 0 { InputFrame { revive: true, yaw: PI, pitch: -0.3, ..Default::default() } } else { Default::default() };
    run(&mut room, &mut c, 5, f);
    assert!(room.sim.players[0].reviving && c[0].events("interact").is_empty());
    room.sim.players[1].downed = false;
    run(&mut room, &mut c, 1, |_| Default::default());
    run(&mut room, &mut c, 1, f);
    assert_eq!(c[0].events("interact").len(), 1);
    // The same radio from outside, through the back wall.
    put(&mut room, 0, n.p[0], n.p[2] - 1.4, 0.0);
    run(&mut room, &mut c, 1, |_| Default::default());
    run(&mut room, &mut c, 1, |i| InputFrame { revive: i == 0, pitch: -0.3, ..Default::default() });
    assert!(c[0].events("interact").is_empty(), "reached through a wall");
}

/// Every interactable can be reached by standing somewhere a player fits.
#[test]
fn everything_usable_can_be_used() {
    let (mut room, mut c) = playing(1, MapId::Pinefall);
    for t in room.sim.data.interacts.clone() {
        room.sim.bag.insert(t.key.clone());
        room.sim.players[0].core = if t.key.starts_with("core_") { 999 } else { 0 };
        room.sim.used.clear();
        let ok = (0..48).any(|k| {
            let (a, r) = (k as f32 * 0.785, [0.7, 1.1, 1.5, 1.9, 2.2, 0.4][k / 8]);
            put(&mut room, 0, t.p[0] - a.sin() * r, t.p[2] - a.cos() * r, a);
            let eye = at(&room, 0).y + EYE_STAND;
            let look = InputFrame { yaw: a, pitch: (t.p[1] - eye).atan2(r), ..Default::default() };
            if stuck(&room, 0) || !room.sim.data.indoors_at(at(&room, 0).x, at(&room, 0).z) {
                return false;
            }
            run(&mut room, &mut c, 1, |_| look.clone());
            run(&mut room, &mut c, 1, |_| InputFrame { revive: true, ..look.clone() });
            c[0].events("interact").iter().any(|e| e["id"] == t.id)
        });
        assert!(ok, "nobody can use {:?} {} at {:?}", t.kind, t.key, t.p);
    }
}

/// A shut door keeps a monster out until it has beaten the door down, and then it comes in.
#[test]
fn monsters_batter_doors_and_never_pass_a_closed_one() {
    for seed in 0..2 {
        let (mut room, mut c) = playing(1, MapId::Pinefall);
        let (k, d) = door(&room);
        let inside = |v: Vector| (v.x - d.p[0]) * d.yaw.sin() + (v.z - d.p[2]) * d.yaw.cos() < -0.15;
        put(&mut room, 0, d.p[0] - 1.5 * d.yaw.sin() - 1.0, d.p[2] - 1.5 * d.yaw.cos(), 0.0);
        let out = Vector::new(d.p[0] + d.yaw.sin() * (8.0 + seed as f32), 0.0, d.p[2] + d.yaw.cos() * 8.0 + 1.0);
        let id = room.enemies.spawn(&room.sim, EnemyKind::Lurker, out).unwrap();
        let (mut broke, mut hurt) = (0, false);
        for t in 0..1200 {
            let pid = c[0].pid;
            // Told once a second and a half: being told anew interrupts a bite.
            if t % 45 == 0 {
                room.enemies.hunt(&room.sim, id, pid, 5.0);
            }
            run(&mut room, &mut c, 1, |_| Default::default());
            let shut = room.sim.breakables[k].collider.is_some();
            if !shut && broke == 0 {
                broke = t;
            }
            if let Some(e) = room.enemies.get(id) {
                let near = (e.pos.x - d.p[0]).hypot(e.pos.z - d.p[2]) < 3.0;
                assert!(!(shut && near && inside(e.pos)), "crossed a closed door at {t}");
            }
            hurt |= room.sim.players[0].hp < MAX_HP;
            assert!(!(shut && hurt), "bitten through a closed door");
            if hurt {
                break;
            }
        }
        assert!(broke > 60 && hurt, "seed {seed}: broke {broke}, hurt {hurt}");
    }
}

/// F opens and shuts. A shut door hides you, an open one lets everything in, and it never shuts on a body.
#[test]
fn doors_open_and_shut_but_never_on_somebody() {
    let (mut room, mut c) = playing(2, MapId::Pinefall);
    let (k, d) = door(&room);
    let spot = |m: f32| (d.p[0] + d.yaw.sin() * m, d.p[2] + d.yaw.cos() * m);
    let press = |room: &mut Room, c: &mut Vec<Client>, yaw: f32| {
        run(room, c, 1, |_| InputFrame { yaw, ..Default::default() });
        run(room, c, 1, |i| InputFrame { yaw, revive: i == 0, ..Default::default() });
        run(room, c, 1, |_| InputFrame { yaw, ..Default::default() });
    };
    put(&mut room, 0, spot(1.6).0, spot(1.6).1, d.yaw + PI);
    press(&mut room, &mut c, d.yaw + PI);
    assert!(room.sim.breakables[k].on && room.sim.breakables[k].collider.is_none());
    run(&mut room, &mut c, 45, |i| InputFrame { move_z: if i == 0 { 1.0 } else { 0.0 }, yaw: d.yaw + PI, ..Default::default() });
    let side = |v: Vector| (v.x - d.p[0]) * d.yaw.sin() + (v.z - d.p[2]) * d.yaw.cos();
    assert!(side(at(&room, 0)) < -0.8, "could not walk through an open door");
    // Somebody in the frame: it stays open.
    put(&mut room, 0, spot(-1.3).0, spot(-1.3).1, d.yaw);
    put(&mut room, 1, spot(0.1).0, spot(0.1).1, 0.0);
    press(&mut room, &mut c, d.yaw);
    assert!(room.sim.breakables[k].on, "shut on a teammate");
    put(&mut room, 1, spot(4.0).0, spot(4.0).1, 0.0);
    press(&mut room, &mut c, d.yaw);
    assert!(!room.sim.breakables[k].on && room.sim.breakables[k].collider.is_some());
    let told: Vec<_> = c[1].events("interact").iter().map(|e| (e["what"].clone(), e["key"].clone())).collect();
    assert_eq!(told, [("door".into(), "open".into()), ("door".into(), "shut".into())]);
    // Shut again, it stops the one outside.
    run(&mut room, &mut c, 40, |i| InputFrame { move_z: if i == 1 { 1.0 } else { 0.0 }, yaw: d.yaw + if i == 1 { PI } else { 0.0 }, ..Default::default() });
    assert!(side(at(&room, 1)) > 0.3);
}

/// Every zone of the design is flat, inside the cliff, and everybody spawns on level ground.
#[test]
fn zones_and_spawns_are_level_ground() {
    for map in [MapId::Pinefall, MapId::Endless] {
        for seed in 0..10 {
            let w = maps::build(map, seed);
            for (name, [x, z, r]) in &maps::def(map).zones {
                for k in 0..16 {
                    let (a, r) = (k as f32 * 0.3927, r.min(w.limit - w.edge(*x, *z) - w.size / (w.grid - 1) as f32));
                    let h = w.height_at(x + a.sin() * r, z + a.cos() * r);
                    assert!(h.abs() < 0.05, "{map:?} seed {seed}: {name} is {h} m high at its rim");
                }
            }
            assert!(w.spawns.iter().all(|(p, _)| p[1].abs() < 0.05), "{:?}", w.spawns);
        }
    }
}
