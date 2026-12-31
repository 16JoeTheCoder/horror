//! CS07: what a 280 m map with the squad in five corners costs, and whether monsters still find people on it.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::constants::*;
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

const CORNERS: [[f32; 2]; 5] = [[-95.0, -95.0], [95.0, -95.0], [95.0, 95.0], [-95.0, 95.0], [0.0, -110.0]];

/// Seven monsters for each player, `far` metres away in the woods, all of them on the scent.
fn siege(room: &mut Room, c: &[Client], far: f32) {
    use EnemyKind::*;
    room.enemies.clear();
    for n in 0..MAX_ENEMIES {
        let (i, a) = (n % 5, n as f32 * 2.399);
        let p = at(room, i) + Vector::new(a.sin(), 0.0, a.cos()) * far;
        let lim = room.sim.data.limit - 6.0;
        let p = Vector::new(p.x.clamp(-lim, lim), 0.0, p.z.clamp(-lim, lim));
        if let Some(id) = room.enemies.spawn(&room.sim, [Crawler, Shrieker, Brute, Crawler, Mimic, Shrieker, Crawler][n / 5], p) {
            room.enemies.hunt(&room.sim, id, c[i].pid, 60.0);
        }
    }
}
fn at(room: &Room, i: usize) -> Vector {
    room.sim.players[i].m.pos
}
fn scattered() -> (Room, Vec<Client>) {
    let (mut room, mut c) = playing(5, MapId::Flat);
    for (i, [x, z]) in CORNERS.into_iter().enumerate() {
        put(&mut room, i, x, z, 0.0);
    }
    run(&mut room, &mut c, 5, |_| InputFrame::default());
    (room, c)
}

#[test]
fn everyone_is_found_in_the_far_corners() {
    let (mut room, mut c) = scattered();
    siege(&mut room, &c, 55.0);
    let mut nearest = [99.0f32; 5];
    let mut arrived = 0.0;
    for t in 0..1800 {
        for p in &mut room.sim.players {
            p.hp = MAX_HP;
        }
        run(&mut room, &mut c, 1, |_| InputFrame::default());
        for (i, near) in nearest.iter_mut().enumerate() {
            *near = room.enemies.list.iter().map(|e| (e.pos - at(&room, i)).length()).fold(*near, f32::min);
        }
        if nearest.iter().all(|d| *d < 2.5) {
            arrived = t as f32 * DT;
            break;
        }
    }
    println!("T all five reached after {arrived} s");
    assert!(arrived > 0.0, "nobody came: {nearest:?}");
}

/// Prints what it costs. The limit is checked by `scripts/verify/budget.mjs`, which has the machine to itself.
#[test]
fn five_corners_and_35_hunters_stay_sane() {
    let (mut room, mut c) = scattered();
    let mut ms = vec![];
    for t in 0..900usize {
        if t % 150 == 0 {
            siege(&mut room, &c, 30.0);
        }
        for p in &mut room.sim.players {
            p.hp = MAX_HP;
        }
        for (i, c) in c.iter_mut().enumerate() {
            c.seq += 1;
            let f = InputFrame { seq: c.seq, move_z: 1.0, sprint: true, yaw: t as f32 * 0.012 + i as f32, flashlight: true, fire: t % 90 < 20, ..Default::default() };
            room.handle(c.pid, c.conn, ClientMsg::InputFrame(f));
        }
        let t0 = std::time::Instant::now();
        room.tick();
        ms.push(t0.elapsed().as_secs_f32() * 1e3);
        c.iter_mut().for_each(|c| drop(c.events("")));
    }
    ms.sort_by(f32::total_cmp);
    let q = |p: f32| ms[((ms.len() - 1) as f32 * p) as usize];
    println!("T tick p50 {:.2} p90 {:.2} p99 {:.2} max {:.2} ms", q(0.5), q(0.9), q(0.99), q(1.0));
    assert!(room.sim.players.iter().all(|p| p.m.pos.is_finite()) && room.enemies.list.iter().all(|e| e.pos.is_finite()));
}
