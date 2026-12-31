//! CS07 acceptance: the live grab and the Yoink. Whoever is taken ends as exactly one of saved, dropped or downed,
//! on ground a body fits on, whatever happens to either side in the middle. A Room driven tick by tick.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::carry;
use horror_server::constants::*;
use horror_server::enemies::Hit;
use horror_server::grab::{BREAK, DRAG_SEC, LIFT_SEC};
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
struct Game {
    room: Room,
    c: Vec<Client>,
    events: Vec<serde_json::Value>,
}

impl Game {
    fn new(n: usize, seed: u32) -> Self {
        let mut room = Room::new("TESTG".into(), seed, true);
        let c: Vec<Client> = (0..n)
            .map(|i| {
                let (tx, rx) = mpsc::channel(20_000);
                let id = Identity { auth_id: format!("auth-{i}"), name: format!("P{i}") };
                Client { pid: room.join(id, i as u64 + 1, tx).unwrap(), conn: i as u64 + 1, rx, seq: 0 }
            })
            .collect();
        room.handle(c[0].pid, c[0].conn, ClientMsg::LobbyStartMatch);
        (room.director.on, room.storm.on) = (false, false);
        let mut g = Game { room, c, events: vec![] };
        g.run(3);
        g
    }
    fn step(&mut self) {
        for c in &mut self.c {
            c.seq += 1;
            self.room.handle(c.pid, c.conn, ClientMsg::InputFrame(InputFrame { seq: c.seq, ..Default::default() }));
        }
        self.room.tick();
        for (i, c) in self.c.iter_mut().enumerate() {
            while let Ok(t) = c.rx.try_recv() {
                let m: serde_json::Value = serde_json::from_str(&t).unwrap();
                // The last one never leaves in these tests.
                if i == 1 && m["type"] == "Events" {
                    self.events.extend(m["list"].as_array().unwrap().clone());
                }
            }
        }
    }
    fn run(&mut self, ticks: usize) {
        (0..ticks).for_each(|_| self.step());
    }
    fn place(&mut self, i: usize, x: f32, z: f32) {
        let y = self.room.sim.data.height_at(x, z);
        self.room.sim.teleport(i, ([x, y, z], 0.0));
    }
    /// A monster an arm's length from player 0, already after them.
    fn attack(&mut self, kind: EnemyKind) -> u32 {
        let p = self.room.sim.players[0].m.pos;
        let id = self.room.enemies.spawn(&self.room.sim, kind, Vector::new(p.x, 0.0, p.z + 2.0)).unwrap();
        self.room.enemies.hunt(&self.room.sim, id, self.c[0].pid, 30.0);
        id
    }
    fn count(&self, kind: &str) -> usize {
        self.events.iter().filter(|e| e["kind"] == kind).count()
    }
    fn until(&mut self, kind: &str, seconds: f32) -> bool {
        for _ in 0..(seconds * TICK_HZ as f32) as usize {
            if self.count(kind) > 0 {
                return true;
            }
            self.step();
        }
        self.count(kind) > 0
    }
    fn shoot(&mut self, id: u32, by: usize, dmg: f32) {
        let at = self.room.enemies.get(id).unwrap().pos;
        self.room.sim.enemy_hits.push(Hit { id, by: self.c[by].pid, weapon: 1, dmg, at, dir: Vector::X, knock: 0.0 });
    }
}

/// A blow that would down somebody lifts them instead, and nobody helps.
#[test]
fn a_deadly_blow_lifts_first_and_downs_after_0_9_s() {
    let mut g = Game::new(2, 7);
    g.place(0, 0.0, 6.0);
    g.place(1, 4.0, 6.0);
    g.room.sim.players[0].hp = 5.0;
    g.attack(EnemyKind::Brute);
    assert!(g.until("grab", 8.0), "it never took anybody");
    assert!(g.room.sim.players[0].alive() && g.count("player_downed") == 0);
    let mut held = 0;
    while g.count("grab_end") == 0 && held < 90 {
        g.step();
        held += 1;
    }
    let sec = held as f32 / TICK_HZ as f32;
    assert!((sec - LIFT_SEC).abs() < 0.1, "held for {sec} s");
    assert!(g.room.sim.players[0].downed && g.count("player_downed") == 1);
    assert_eq!(g.room.sim.players[0].grabbed_by, 0);
}

#[test]
fn sixty_damage_shoots_them_free_with_15_health() {
    let mut g = Game::new(2, 7);
    g.place(0, 0.0, 6.0);
    g.place(1, 4.0, 6.0);
    g.room.sim.players[0].hp = 5.0;
    let id = g.attack(EnemyKind::Brute);
    assert!(g.until("grab", 8.0));
    g.shoot(id, 1, BREAK - 1.0);
    g.run(2);
    assert_eq!(g.count("grab_end"), 0, "59 is not 60");
    g.shoot(id, 1, 1.5);
    g.run(3);
    let end = g.events.iter().find(|e| e["kind"] == "grab_end").expect("it held on");
    assert_eq!(end["saved"], true);
    let p = &g.room.sim.players[0];
    assert!(p.alive() && p.hp > 0.0 && p.hp <= 15.0, "hp {}", p.hp);
}

/// At most one a minute: the next deadly blow is an ordinary one.
#[test]
fn the_same_player_is_not_lifted_twice_in_a_minute() {
    let mut g = Game::new(2, 7);
    g.place(0, 0.0, 6.0);
    g.place(1, 4.0, 6.0);
    g.room.sim.players[0].hp = 5.0;
    let id = g.attack(EnemyKind::Brute);
    assert!(g.until("grab", 8.0));
    g.shoot(id, 1, BREAK + 1.0);
    assert!(g.until("grab_end", 1.0) && g.room.sim.players[0].alive());
    g.room.sim.players[0].hp = 5.0;
    assert!(g.until("player_downed", 20.0), "the Brute gave up");
    assert_eq!(g.count("grab"), 1);
}

/// 22 m from everybody: carried off through the woods, alive, and set down in the open inside the cliff.
#[test]
fn a_lone_player_is_dragged_off_and_dropped_alive() {
    let mut g = Game::new(2, 7);
    g.place(0, 0.0, 12.0);
    g.place(1, 0.0, -14.0);
    let from = g.room.sim.players[0].m.pos;
    g.attack(EnemyKind::Lurker);
    assert!(g.until("grab", 8.0), "nobody was taken");
    assert_eq!(g.events.iter().find(|e| e["kind"] == "grab").unwrap()["drag"], true);
    assert!(g.until("grab_end", DRAG_SEC + 0.5));
    let p = &g.room.sim.players[0];
    let far = (p.m.pos.x - from.x).hypot(p.m.pos.z - from.z);
    assert!(p.alive() && p.hp >= 1.0 && far > 12.0, "alive {}, hp {}, {far} m", p.alive(), p.hp);
    assert!(g.room.sim.data.edge(p.m.pos.x, p.m.pos.z) < g.room.sim.data.limit);
}

#[derive(Default, Debug)]
struct Tally {
    grabs: usize,
    drags: usize,
    downed: usize,
    saved: usize,
}

/// One grab after another in random places, with random trouble in the middle of it.
fn chaos(seed: u32, rounds: usize) -> Tally {
    let kinds = [EnemyKind::Brute, EnemyKind::Lurker, EnemyKind::Shrieker, EnemyKind::Mimic];
    let mut g = Game::new(2, seed);
    let mut n = seed.wrapping_mul(7919).max(1);
    let mut roll = |k: u32| {
        n ^= n << 13;
        n ^= n >> 17;
        n ^= n << 5;
        n % k
    };
    let mut tally = Tally::default();
    for round in 0..rounds {
        g.room.enemies.clear();
        g.room.stage_clear();
        // Any place a body fits on, up to the foot of the cliff.
        let (x, z) = loop {
            let (a, r) = (roll(628) as f32 * 0.01, roll(1000) as f32 * 0.001 * (g.room.sim.data.limit - 3.0));
            let (x, z) = (a.sin() * r, a.cos() * r);
            if carry::fits(&g.room.sim, Vector::new(x, g.room.sim.data.height_at(x, z) + 0.05, z)) && g.room.sim.data.edge(x, z) < g.room.sim.data.limit - 1.0 {
                break (x, z);
            }
        };
        g.place(0, x, z);
        let drag = roll(2) == 0;
        // The friend: near enough to be company, or straight across the map.
        let k = if drag { -30.0 / x.hypot(z).max(1.0) } else { 0.0 };
        let (fx, fz) = if drag { (x + x * k, z + z * k) } else { (x * 0.9, z * 0.9) };
        g.place(1, fx, fz);
        g.run(2);
        for p in &mut g.room.sim.players {
            (p.hp, p.grab_cd) = (MAX_HP, [0.0; 2]);
        }
        if !drag {
            g.room.sim.players[0].hp = 3.0;
        }
        g.events.clear();
        g.attack(kinds[if drag { roll(2) } else { roll(4) } as usize]);
        if !g.until("grab", 4.0) {
            continue;
        }
        tally.grabs += 1;
        let trouble = roll(6);
        g.run(roll(20) as usize);
        let mut back = None;
        if g.count("grab_end") == 0 {
            match trouble {
                0 => {
                    let (pid, conn) = (g.c[0].pid, g.c[0].conn);
                    g.room.disconnect(pid, conn);
                    back = Some(());
                }
                1 => g.room.enemies.clear(),
                2 => {
                    let id = g.room.sim.players[0].grabbed_by;
                    g.shoot(id, 1, 9999.0);
                }
                3 => g.room.stage_clear(),
                _ => {}
            }
        }
        g.run(((DRAG_SEC + 0.5) * TICK_HZ as f32) as usize);
        // A second, brief grab may start just as the window ends; let it finish too.
        let mut extra = 0;
        while g.count("grab_end") < g.count("grab") && extra < ((DRAG_SEC + 1.0) * TICK_HZ as f32) as usize {
            g.run(1);
            extra += 1;
        }
        let (grabs, ends) = (g.count("grab"), g.count("grab_end"));
        assert_eq!(grabs, ends, "seed {seed} round {round} trouble {trouble}: {grabs} grabs, {ends} ends");
        let sim = &g.room.sim;
        let p = &sim.players[0];
        assert_eq!(p.grabbed_by, 0, "seed {seed} round {round} trouble {trouble}: still held");
        assert!(p.m.pos.is_finite() && sim.data.edge(p.m.pos.x, p.m.pos.z) < sim.data.limit + 0.5, "seed {seed} round {round} trouble {trouble} drag {drag} from {x:.1} {z:.1}: outside at {:?}, {:.2} m past {}, downed {} v {:?}", p.m.pos, sim.data.edge(p.m.pos.x, p.m.pos.z) - sim.data.limit, sim.data.limit, p.downed, p.m.vel);
        let floor = sim.data.height_at(p.m.pos.x, p.m.pos.z);
        assert!(p.m.pos.y > floor - 0.1, "seed {seed} round {round}: {} m under the ground", floor - p.m.pos.y);
        tally.drags += drag as usize;
        tally.downed += p.downed as usize;
        tally.saved += g.events.iter().filter(|e| e["kind"] == "grab_end" && e["saved"] == true).count();
        if back.is_some() {
            let (tx, rx) = mpsc::channel(20_000);
            g.c[0].rx = rx;
            g.c[0].conn += 100;
            let id = Identity { auth_id: "auth-0".into(), name: "P0".into() };
            assert_eq!(g.room.join(id, g.c[0].conn, tx).unwrap(), g.c[0].pid);
            g.c[0].seq = 0;
        }
    }
    tally
}

#[test]
fn a_thousand_random_grabs_end_exactly_once_and_on_the_ground() {
    let all: Vec<Tally> = std::thread::scope(|s| {
        let jobs: Vec<_> = (1..=8).map(|k| s.spawn(move || chaos(k, 160))).collect();
        jobs.into_iter().map(|j| j.join().unwrap()).collect()
    });
    let sum = |f: fn(&Tally) -> usize| all.iter().map(f).sum::<usize>();
    let (grabs, drags, downed, saved) = (sum(|t| t.grabs), sum(|t| t.drags), sum(|t| t.downed), sum(|t| t.saved));
    println!("{grabs} grabs, {drags} of them drags, {downed} downed, {saved} saved");
    assert!(grabs >= 1000 && drags > 200 && downed > 100 && saved > 100, "{grabs} grabs, {drags} drags, {downed} downed, {saved} saved");
}
