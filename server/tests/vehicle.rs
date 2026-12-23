//! CS07: the Camp Mule. Seats, pedals, crashes, whoever stands in the way, and a drive nobody watches.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::constants::*;
use horror_server::maps::flat;
use horror_server::protocol::*;
use horror_server::vehicle;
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
/// Shares nothing with the game's own placement code: does a slimmer body overlap anything solid here?
fn stuck(room: &Room, i: usize) -> bool {
    let p = &room.sim.players[i];
    let body = Capsule::new_y(p.m.height * 0.5 - CAPSULE_RADIUS, CAPSULE_RADIUS - 0.04);
    let g = horror_server::world::groups(Group::GROUP_3, Group::GROUP_1 | Group::GROUP_2);
    let q = room.sim.phys.query_pipeline_with_filter(QueryFilter::new().groups(g));
    q.intersect_shape(Pose::from_translation(p.m.pos + Vector::Y * (p.m.height * 0.5 + 0.02)), &body).next().is_some()
}

const IDLE: fn(usize) -> InputFrame = |_| InputFrame::default();
/// One press of F, G or whatever `key` sets, by player `i`.
fn tap(room: &mut Room, c: &mut [Client], i: usize, key: fn(&mut InputFrame)) {
    for down in [true, false] {
        run(room, c, 1, |n| {
            let mut f = InputFrame { yaw: room_yaw(), ..Default::default() };
            if n == i && down {
                key(&mut f);
            }
            f
        });
    }
}
fn room_yaw() -> f32 {
    -std::f32::consts::FRAC_PI_2
}
fn yard(n: usize) -> (Room, Vec<Client>) {
    let (mut room, mut c) = playing(n, MapId::Flat);
    // Beside the cart, looking at it.
    for i in 0..n {
        put(&mut room, i, 1.7, 11.0 + i as f32 * 0.9, room_yaw());
    }
    run(&mut room, &mut c, 30, |_| InputFrame { yaw: room_yaw(), ..Default::default() });
    (room, c)
}
/// Everybody aboard, player 0 at the wheel.
fn aboard(n: usize) -> (Room, Vec<Client>) {
    let (mut room, c) = yard(n);
    for i in 0..n {
        vehicle::board(&mut room.sim, i, 0, i as u8, "in");
    }
    (room, c)
}
fn cart(room: &Room) -> (Vector, Vector, f32) {
    let c = &room.sim.carts[0];
    let b = &room.sim.phys.bodies[c.body];
    (b.translation(), b.linvel(), (b.position().rotation * Vector::Y).y)
}

#[test]
fn it_stands_still_on_its_wheels() {
    let (mut room, mut c) = yard(1);
    let at0 = cart(&room).0;
    run(&mut room, &mut c, 300, IDLE);
    let (p, v, up) = cart(&room);
    assert!((p - at0).length() < 0.03 && v.length() < 0.05 && up > 0.999, "drifted {} m, {} m/s, up {up}", (p - at0).length(), v.length());
    assert!((0.55..0.95).contains(&p.y), "chassis at {} m", p.y);
}

#[test]
fn f_takes_the_nearest_free_seat_and_f_again_gets_off() {
    let (mut room, mut c) = yard(5);
    for i in 0..5 {
        tap(&mut room, &mut c, i, |f| f.revive = true);
        assert_ne!(room.sim.players[i].vehicle, 0, "player {i} found no seat");
    }
    let mut seats: Vec<u8> = room.sim.players.iter().map(|p| p.seat).collect();
    seats.sort();
    assert_eq!(seats, [0, 1, 2, 3, 4]);
    let snap = &vehicle::snaps(&room.sim)[0];
    assert!(room.sim.players.iter().all(|p| snap.seats[p.seat as usize] == p.pid));
    for i in 0..5 {
        tap(&mut room, &mut c, i, |f| f.revive = true);
        run(&mut room, &mut c, 6, IDLE);
        let p = &room.sim.players[i];
        assert!(p.vehicle == 0 && p.m.pos.y < 0.2, "player {i} at {:?}", p.m.pos);
        assert!(vehicle::inside(&room.sim, [p.m.pos.x, p.m.pos.z], p.m.pos.y, CAPSULE_RADIUS - 0.05).is_none(), "player {i} stands in the cart");
    }
    let events = c[0].events("interact");
    assert_eq!(events.iter().filter(|e| e["what"] == "seat" && e["key"] == "in").count(), 5);
    assert_eq!(events.iter().filter(|e| e["what"] == "seat" && e["key"] == "out").count(), 5);
}

#[test]
fn it_drives_brakes_and_reverses() {
    let (mut room, mut c) = aboard(5);
    run(&mut room, &mut c, 90, |i| InputFrame { move_z: if i == 0 { 1.0 } else { -1.0 }, ..Default::default() });
    let (p, v, _) = cart(&room);
    assert!(v.z > 6.0 && p.z > 22.0, "after 3 s: {} m/s at z {}", v.z, p.z);
    assert!(p.x.abs() < 0.3, "it pulls {} m to one side", p.x);
    // Everyone is where their seat is.
    assert!(room.sim.players.iter().all(|q| (q.m.pos - p).length() < 1.8));
    let mut top = 0.0f32;
    let z0 = p.z;
    for _ in 0..75 {
        run(&mut room, &mut c, 1, |i| InputFrame { move_z: if i == 0 { -1.0 } else { 0.0 }, ..Default::default() });
        top = top.max(cart(&room).1.z.abs());
        if cart(&room).1.z < 0.1 {
            break;
        }
    }
    assert!(cart(&room).1.z < 0.5 && cart(&room).0.z - z0 < 12.0, "braking took {} m", cart(&room).0.z - z0);
    run(&mut room, &mut c, 90, |i| InputFrame { move_z: if i == 0 { -1.0 } else { 0.0 }, ..Default::default() });
    let back = cart(&room).1.z;
    assert!((-5.0..-2.5).contains(&back), "reverse at {back} m/s");
}

#[test]
fn it_never_goes_faster_than_it_may_and_stays_on_its_wheels_in_a_bend() {
    let (mut room, mut c) = aboard(5);
    let (mut top, mut low) = (0.0f32, 1.0f32);
    for t in 0..600 {
        run(&mut room, &mut c, 1, |i| InputFrame { move_z: if i == 0 { 1.0 } else { 0.0 }, move_x: if i == 0 && t > 60 { if t / 60 % 2 == 0 { 1.0 } else { -1.0 } } else { 0.0 }, ..Default::default() });
        let (_, v, up) = cart(&room);
        top = top.max(v.x.hypot(v.z));
        low = low.min(up);
    }
    assert!(top > 8.0 && top < CART_MAX_SPEED + 0.6, "top speed {top}");
    assert!(low > 0.85, "leaned to {low}");
}

/// Steers for the next gap of the slalom the way a person would, `late` ticks behind what happens.
fn slalom(late: usize) -> (f32, usize) {
    let (mut room, mut c) = aboard(1);
    let body = room.sim.carts[0].body;
    let start = Pose::from_parts(Vector::new(flat::POSTS[0] - 2.0, 0.8, flat::POSTS[1] - 14.0), Rotation::IDENTITY);
    room.sim.phys.bodies[body].set_position(start, true);
    let mut seen = std::collections::VecDeque::new();
    let (mut passed, mut crashes) = (0, 0);
    let mut t = 0;
    while passed < 8 && t < 1500 {
        let b = &room.sim.phys.bodies[body];
        seen.push_back((b.translation(), *b.rotation(), b.linvel().length()));
        if seen.len() > late + 1 {
            seen.pop_front();
        }
        let (p, r, v) = seen[0];
        let side = if passed % 2 == 0 { -1.0 } else { 1.0 };
        let goal = Vector::new(flat::POSTS[0] + side * 2.4, p.y, flat::POSTS[1] + passed as f32 * flat::GAP + 1.0);
        let l = r.inverse() * (goal - p);
        let wheel = (-(l.x.atan2(l.z)) * 2.2).clamp(-1.0, 1.0);
        run(&mut room, &mut c, 1, |_| InputFrame { move_z: if v > 6.5 { 0.0 } else { 1.0 }, move_x: wheel, ..Default::default() });
        let z = room.sim.phys.bodies[body].translation().z;
        if z > flat::POSTS[1] + passed as f32 * flat::GAP {
            passed += 1;
        }
        t += 1;
    }
    crashes += c[0].events("vehicle_crash").len();
    assert_eq!(passed, 8, "only {passed} gates in {} s", t as f32 * DT);
    (t as f32 * DT, crashes)
}
#[test]
fn a_slalom_can_be_driven_with_everything_a_blink_late() {
    let now = slalom(0);
    // 100 ms of extra latency on top of the 100 ms the picture is always behind.
    let late = slalom(6);
    assert!(now.1 == 0 && late.1 == 0, "crashes {now:?} {late:?}");
    assert!(late.0 < now.0 * 1.35, "{} s against {} s", late.0, now.0);
}

#[test]
fn a_wall_throws_everybody_off_but_not_to_the_moon() {
    let (mut room, mut c) = aboard(5);
    room.sim.phys.bodies[room.sim.carts[0].body].set_position(Pose::from_translation(Vector::new(0.0, 0.8, 34.0)), true);
    for _ in 0..150 {
        run(&mut room, &mut c, 1, |i| InputFrame { move_z: if i == 0 { 1.0 } else { 0.0 }, ..Default::default() });
        if room.sim.players.iter().all(|p| p.vehicle == 0) {
            break;
        }
    }
    let out = c[0].events("eject");
    assert_eq!(out.len(), 5, "thrown off: {}", out.len());
    for e in &out {
        let v: Vec<f32> = e["impulse"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap() as f32).collect();
        let n = v.iter().map(|x| x * x).sum::<f32>().sqrt();
        assert!(n > 5.0 && n <= 14.01, "thrown at {n} m/s");
    }
    run(&mut room, &mut c, 60, IDLE);
    for (i, p) in room.sim.players.iter().enumerate() {
        // On the wall or on the roof is a fine place to land. In them is not.
        assert!(!p.dead && p.m.pos.y < 2.6 && p.m.grounded && !stuck(&room, i), "landed at {:?}", p.m.pos);
    }
    assert!(room.sim.carts[0].hp < 700.0);
}

#[test]
fn whoever_stands_in_front_is_knocked_aside_not_dragged_along() {
    let (mut room, mut c) = aboard(2);
    vehicle::leave(&mut room.sim, 1);
    put(&mut room, 1, 0.3, 30.0, 0.0);
    let mut inside = 0;
    for _ in 0..120 {
        run(&mut room, &mut c, 1, |i| InputFrame { move_z: if i == 0 { 1.0 } else { 0.0 }, ..Default::default() });
        let p = &room.sim.players[1];
        inside += vehicle::inside(&room.sim, [p.m.pos.x, p.m.pos.z], p.m.pos.y, CAPSULE_RADIUS - 0.1).is_some() as u32;
    }
    let hits = c[1].events("hit_impulse");
    assert_eq!(hits.len(), 1, "hit {} times", hits.len());
    assert!(hits[0]["by"] == c[0].pid && room.sim.players[1].hp < MAX_HP);
    assert!(inside <= 3, "{inside} ticks inside the cart");
    assert!(cart(&room).0.z > 36.0 && cart(&room).1.z > 6.0, "a pedestrian stopped it at {}", cart(&room).0.z);
}

#[test]
fn monsters_go_under_and_a_brute_nearly_stops_it() {
    let after = |kind: EnemyKind| {
        let (mut room, mut c) = aboard(1);
        let id = room.enemies.spawn(&room.sim, kind, Vector::new(0.0, 0.0, 34.0)).unwrap();
        let full = room.enemies.get(id).unwrap().hp;
        let mut slowest = 99.0f32;
        for _ in 0..140 {
            run(&mut room, &mut c, 1, |_| InputFrame { move_z: 1.0, ..Default::default() });
            let (p, v, _) = cart(&room);
            if p.z > 28.0 {
                slowest = slowest.min(v.length());
            }
        }
        (room.enemies.get(id).map_or(1.0, |e| 1.0 - e.hp / full), slowest)
    };
    let (hurt, pace) = after(EnemyKind::Crawler);
    assert!(hurt > 0.5 && pace > 5.0, "crawler lost {hurt}, cart down to {pace} m/s");
    let (hurt, pace) = after(EnemyKind::Brute);
    assert!(hurt > 0.02 && pace < 5.5, "brute lost {hurt}, cart down to {pace} m/s");
}

#[test]
fn a_downed_friend_can_be_loaded_and_picked_up_on_the_way() {
    let (mut room, mut c) = yard(2);
    room.handle(c[1].pid, c[1].conn, ClientMsg::DevAction { kind: "down".into() });
    run(&mut room, &mut c, 2, |_| InputFrame { yaw: room_yaw(), ..Default::default() });
    assert!(room.sim.players[1].downed);
    tap(&mut room, &mut c, 0, |f| f.carry = true);
    assert_eq!(room.sim.players[0].carrying, c[1].pid);
    tap(&mut room, &mut c, 0, |f| f.revive = true);
    let p = &room.sim.players;
    assert!(p[0].carrying == 0 && p[1].carried_by == 0 && p[1].vehicle != 0 && p[1].seat != 0 && p[0].vehicle == 0, "loaded into seat {}", p[1].seat);
    tap(&mut room, &mut c, 0, |f| f.revive = true);
    assert_ne!(room.sim.players[0].vehicle, 0, "no seat for the one who did the lifting");
    // Hands off the wheel while you help.
    run(&mut room, &mut c, 150, |i| InputFrame { revive: i == 0, ..Default::default() });
    let p = &room.sim.players;
    assert!(p[1].alive() && p[1].vehicle != 0 && p[0].vehicle != 0, "downed {} seats {} {}", p[1].downed, p[0].vehicle, p[1].vehicle);
}

#[test]
fn the_wheel_changes_hands_and_the_driver_cannot_shoot() {
    let (mut room, mut c) = aboard(2);
    let (a, b) = (room.sim.players[0].mag[0], room.sim.players[1].mag[0]);
    run(&mut room, &mut c, 20, |_| InputFrame { fire: true, weapon_slot: 1, ..Default::default() });
    assert_eq!(room.sim.players[0].mag[0], a);
    assert!(room.sim.players[1].mag[0] < b);
    let hp = room.sim.carts[0].hp;
    assert_eq!(hp, 700.0, "a rider shot the cart");
    vehicle::leave(&mut room.sim, 0);
    tap(&mut room, &mut c, 1, |f| f.carry = true);
    assert_eq!(room.sim.players[1].seat, 0, "G slides over to the wheel");
}

#[test]
fn the_horn_is_the_loudest_thing_on_wheels() {
    let (mut room, mut c) = aboard(1);
    c[0].events("horn");
    run(&mut room, &mut c, 60, |_| InputFrame { horn: true, ..Default::default() });
    let n = c[0].events("horn").len();
    assert!((1..=2).contains(&n), "{n} blasts in 2 s");
    assert!(vehicle::snaps(&room.sim)[0].horn);
}

#[test]
fn a_cart_on_its_side_gets_up_again() {
    let (mut room, mut c) = aboard(1);
    let b = room.sim.carts[0].body;
    room.sim.phys.bodies[b].set_position(Pose::from_parts(Vector::new(0.0, 1.2, 12.0), Rotation::from_rotation_z(1.6)), true);
    run(&mut room, &mut c, 150, IDLE);
    let (p, _, up) = cart(&room);
    assert!(up > 0.98 && p.y < 1.0, "up {up}, y {}", p.y);
}

/// What a room full of friends does to it: a minute of full throttle, wild steering and handbrake, into woods and cliffs.
#[test]
fn a_minute_of_mad_driving_breaks_nothing() {
    for seed in 0..6u32 {
        let (mut room, mut c) = aboard(5);
        let (mut tipped, mut worst) = (0u32, 0u32);
        let mut rng = horror_server::world::Rng::new(seed + 1);
        let (mut gas, mut wheel, mut hand) = (1.0, 0.0, false);
        for t in 0..1800 {
            if t % 25 == 0 {
                (gas, wheel, hand) = (if rng.f() < 0.85 { 1.0 } else { -1.0 }, rng.range(-1.0, 1.0), rng.f() < 0.15);
            }
            // Thrown off? Back on.
            for i in 0..5 {
                room.sim.players[i].hp = MAX_HP;
                if room.sim.players[i].vehicle == 0 && room.sim.players[i].alive() && t % 60 == 0 {
                    vehicle::board(&mut room.sim, i, 0, i as u8, "in");
                }
            }
            run(&mut room, &mut c, 1, |i| InputFrame { move_z: if i == 0 { gas } else { 0.0 }, move_x: if i == 0 { wheel } else { 0.0 }, jump: i == 0 && hand, ..Default::default() });
            let (p, v, up) = cart(&room);
            assert!(p.is_finite() && v.is_finite(), "seed {seed} tick {t}: not a number");
            let floor = room.sim.data.height_at(p.x, p.z);
            assert!(p.y > floor - 0.6, "seed {seed} tick {t}: {} m under the ground", floor - p.y);
            assert!(room.sim.data.edge(p.x, p.z) < room.sim.data.limit + 2.5, "seed {seed} tick {t}: over the cliff");
            tipped = if up < 0.45 { tipped + 1 } else { 0 };
            worst = worst.max(tipped);
            assert!(room.sim.players.iter().all(|q| q.m.pos.is_finite() && q.m.pos.y > -5.0));
        }
        assert!(worst < 150, "seed {seed}: {} s on its side", worst as f32 * DT);
        c.iter_mut().for_each(|c| drop(c.events("")));
    }
}
