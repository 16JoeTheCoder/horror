//! CS11 acceptance: whose fault it was, which moments are kept, and what the monsters learn.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::blame::{self, Stamp};
use horror_server::combat;
use horror_server::constants::*;
use horror_server::memory;
use horror_server::protocol::*;
use horror_server::room::Room;
use rapier3d::prelude::Vector;
use tokio::sync::mpsc;

struct Game {
    room: Room,
    c: Vec<(u32, mpsc::Receiver<Utf8Bytes>, u32)>,
    log: Vec<String>,
}
impl Game {
    fn on(n: usize, map: MapId) -> Self {
        let mut room = Room::new("TESTS".into(), 7, true);
        let c = (0..n)
            .map(|i| {
                let (tx, rx) = mpsc::channel(4096);
                (room.join(Identity { auth_id: format!("a{i}"), name: format!("P{i}") }, i as u64 + 1, tx).unwrap(), rx, 0)
            })
            .collect();
        room.handle(1, 1, ClientMsg::LobbyStartMatch);
        (room.director.on, room.storm.on, room.story.on) = (false, false, false);
        room.start_on(map);
        room.enemies.npcs.clear();
        Game { room, c, log: vec![] }
    }
    fn tick(&mut self, f: impl Fn(usize) -> InputFrame) {
        for i in 0..self.c.len() {
            self.c[i].2 += 1;
            let seq = self.c[i].2;
            self.room.handle(self.c[i].0, i as u64 + 1, ClientMsg::InputFrame(InputFrame { seq, ..f(i) }));
        }
        self.room.tick();
        for (i, c) in self.c.iter_mut().enumerate() {
            while let Ok(m) = c.1.try_recv() {
                if i == 0 && m.contains("\"Events\"") {
                    self.log.push(m.to_string());
                }
            }
        }
    }
    fn wait(&mut self, sec: f32) {
        for _ in 0..(sec * TICK_HZ as f32) as u32 {
            self.tick(|_| Default::default());
        }
    }
    fn put(&mut self, i: usize, x: f32, z: f32) {
        let y = self.room.sim.data.height_at(x, z) + 0.03;
        self.room.sim.teleport(i, ([x, y, z], 0.0));
    }
    fn down(&mut self, i: usize) -> blame::Cause {
        let pid = self.c[i].0;
        self.tick(|_| Default::default());
        let c = blame::verdict(&self.room.sim, pid);
        self.room.sim.causes.clear();
        c
    }
    fn heard(&self, what: &str) -> usize {
        self.log.iter().map(|l| l.matches(what).count()).sum()
    }
}

#[test]
fn every_stamp_names_the_right_one_and_nobody_is_blamed_for_nothing() {
    let mut g = Game::on(3, MapId::Flat);
    for (i, x) in [0.0, 4.0, 8.0].into_iter().enumerate() {
        g.put(i, x, 0.0);
    }
    g.wait(0.5);
    let c = g.down(0);
    assert_eq!((c.stamp, c.by), (Stamp::ActOfGod, 0));
    // A friend's bullet.
    combat::damage(&mut g.room.sim, 0, 2, 1, 30.0, Vector::ZERO, Vector::X, 1.0, 0.0);
    let c = g.down(0);
    assert_eq!((c.stamp, c.by), (Stamp::ShotFriend, 2));
    // Their own grenade.
    combat::damage(&mut g.room.sim, 1, 2, 0, 30.0, Vector::ZERO, Vector::X, 1.0, 0.0);
    let c = g.down(1);
    assert_eq!((c.stamp, c.by), (Stamp::OwnGrenade, 2));
    // Somebody screamed first, then the bell rang: the scream began it, for whoever was near.
    g.room.handle(3, 3, ClientMsg::VoiceLevel { level: 250 });
    g.room.handle(3, 3, ClientMsg::VoiceLevel { level: 0 });
    g.wait(1.5);
    g.room.sim.events.push(GameEvent::Bell { by: 1, p: [0.0; 3] });
    let c = g.down(1);
    assert_eq!((c.stamp, c.by), (Stamp::Screamed, 3));
    assert!((c.level - 250.0 / 255.0).abs() < 0.01);
    g.room.sim.events.push(GameEvent::Bell { by: 1, p: [0.0; 3] });
    let c = g.down(1);
    assert_eq!((c.stamp, c.by), (Stamp::RangBell, 1));
    // Their own trap, and one that was always there.
    for (own, want) in [(true, Stamp::OwnTrap), (false, Stamp::ActOfGod)] {
        g.put(2, -33.0, 27.0);
        g.wait(1.0);
        g.room.sim.players[2].traps = 1;
        horror_server::toys::lay(&mut g.room.sim, 2);
        let t = g.room.sim.traps.last_mut().unwrap();
        let at = t.pos;
        if !own {
            t.by = 0;
        }
        g.put(2, at.x, at.z);
        g.tick(|_| Default::default());
        assert!(g.room.sim.players[2].snare_t > 0.0);
        let c = g.down(2);
        assert_eq!(c.stamp, want);
        g.room.sim.traps.clear();
        g.room.sim.players[2].snare_t = 0.0;
    }
    // A run, and R.
    g.put(0, 0.0, -20.0);
    let run = |r| move |_: usize| InputFrame { sprint: true, move_z: 1.0, reload: r, weapon_slot: 1, ..Default::default() };
    g.room.sim.players[0].mag[0] = 9;
    for _ in 0..30 {
        g.tick(run(false));
    }
    g.tick(run(true));
    let c = g.down(0);
    assert_eq!((c.stamp, c.by), (Stamp::ReloadedRunning, 1));
    // The pipe in a storm.
    g.room.sim.events.push(GameEvent::RodHum { target: 2, seconds: 1.0 });
    let c = g.down(1);
    assert_eq!((c.stamp, c.by), (Stamp::HeldPipe, 2));
    // Twenty seconds later it is nobody's fault any more.
    combat::damage(&mut g.room.sim, 0, 2, 1, 1.0, Vector::ZERO, Vector::X, 0.0, 0.0);
    g.wait(21.0);
    assert_eq!(g.down(0).stamp, Stamp::ActOfGod);
}

#[test]
fn the_last_timber_shuts_a_friend_in() {
    let mut g = Game::on(2, MapId::Site09);
    let t = g.room.sim.data.tunnels[0];
    let rock = g.room.sim.data.breakables.iter().find(|b| b.id == t.rock).unwrap().p;
    g.put(0, rock[0] + 10.0, rock[2]);
    g.put(1, rock[0] - 10.0, rock[2]);
    g.wait(0.2);
    for id in t.supports {
        let k = g.room.sim.breakables.iter().position(|b| b.id == id).unwrap();
        g.room.sim.hitter = 1;
        horror_server::breakables::damage(&mut g.room.sim, k, 9999.0, Vector::ZERO, Vector::X);
    }
    g.tick(|_| Default::default());
    let c = blame::verdict(&g.room.sim, 2);
    assert_eq!((c.stamp, c.by), (Stamp::SealedIn, 1));
    assert_ne!(blame::verdict(&g.room.sim, 1).stamp, Stamp::SealedIn);
}

#[test]
fn the_best_three_moments_are_kept_and_each_fits_on_a_tape() {
    let mut g = Game::on(4, MapId::Flat);
    for i in 0..4 {
        g.put(i, i as f32 * 30.0 - 45.0, 0.0);
    }
    g.wait(9.0);
    let show = |g: &mut Game, e: GameEvent| {
        g.room.sim.events.push(e);
        g.wait(4.0);
    };
    let downed = |target| GameEvent::PlayerDowned { target, by: 0, impulse: [0.0; 3] };
    for pid in 1..=3 {
        show(&mut g, downed(pid));
    }
    assert_eq!(g.heard("\"highlight\""), 3);
    // Not better than any of them, then better than all.
    show(&mut g, GameEvent::FeedCut { target: 4, source: 9, seconds: 1.0 });
    assert_eq!(g.heard("\"highlight\""), 3);
    show(&mut g, GameEvent::LimbSever { target: 4, limb: "forearm_l".into(), impulse: [0.0; 3] });
    assert_eq!(g.heard("\"highlight\""), 4);
    let mut slots = vec![];
    for l in g.log.iter().filter(|l| l.contains("\"highlight\"")) {
        let v: serde_json::Value = serde_json::from_str(l).unwrap();
        let h = v["list"].as_array().unwrap().iter().find(|e| e["kind"] == "highlight").unwrap().clone();
        let sec = (h["tick_to"].as_u64().unwrap() - h["tick_from"].as_u64().unwrap()) as f32 / TICK_HZ as f32;
        assert!((9.0..12.0).contains(&sec), "{sec} s");
        slots.push(h["slot"].as_u64().unwrap());
    }
    assert_eq!(slots[..3], [0, 1, 2]);
}

#[test]
fn they_come_for_the_loudest_and_forget_it_by_the_next_match() {
    let mut g = Game::on(3, MapId::Flat);
    for (i, x) in [0.0, 3.0, 6.0].into_iter().enumerate() {
        g.put(i, x, 0.0);
    }
    let share = |g: &mut Game| {
        let d = std::mem::take(&mut g.room.director);
        let n = (0..3000).filter(|_| d.pick(&mut g.room.sim) == Some(1)).count();
        g.room.director = d;
        g.room.director.on = false;
        n as f32 / 3000.0
    };
    assert!((share(&mut g) - 0.33).abs() < 0.05);
    g.room.handle(2, 2, ClientMsg::VoiceLevel { level: 255 });
    g.wait(8.0);
    assert_eq!(g.room.sim.memory.loudest(), Some(2));
    let now = share(&mut g);
    assert!((now - 0.6).abs() < 0.05, "{now}");
    g.room.start_on(MapId::Flat);
    assert_eq!((g.room.sim.memory.loudest(), g.room.sim.memory.hides, g.room.sim.memory.flares), (None, 0, 0));
}

#[test]
fn they_learn_to_tread_on_flares() {
    for learnt in [false, true] {
        let mut g = Game::on(1, MapId::Flat);
        g.put(0, 0.0, 0.0);
        g.room.sim.memory.flares = if learnt { memory::FLARES } else { 0 };
        g.tick(|_| InputFrame { throw_kind: 1, pitch: 0.1, ..Default::default() });
        g.wait(2.5);
        let at = g.room.sim.thrown[0].pos;
        g.put(0, -60.0, -60.0);
        g.room.enemies.spawn(&g.room.sim, EnemyKind::Crawler, Vector::new(at.x + 6.0, 0.0, at.z)).unwrap();
        g.wait(9.0);
        assert_eq!(g.room.sim.thrown.is_empty(), learnt, "learnt: {learnt}");
    }
}

#[test]
fn they_learn_to_listen_at_lockers_and_a_held_breath_still_saves_you() {
    let run = |hides: u32, hold: bool| {
        let mut g = Game::on(1, MapId::Site09);
        let k = g.room.sim.data.interacts.iter().position(|t| t.kind == InteractKind::Locker).unwrap();
        let t = g.room.sim.data.interacts[k].clone();
        // The light is off, and nobody has seen it.
        g.room.sim.players[0].light = false;
        horror_server::locker::enter(&mut g.room.sim, 0, k);
        g.room.sim.memory.hides = hides;
        g.tick(|_| Default::default());
        let front = Vector::new(t.p[0] + t.yaw.sin(), 0.0, t.p[2] + t.yaw.cos());
        let id = g.room.enemies.spawn(&g.room.sim, EnemyKind::Crawler, front).unwrap();
        for _ in 0..5 * TICK_HZ {
            if let Some(e) = g.room.enemies.list.iter_mut().find(|e| e.id == id) {
                (e.pos.x, e.pos.z) = (front.x, front.z);
            }
            g.tick(|_| InputFrame { hold, ..Default::default() });
        }
        (g.room.sim.players[0].locker != 0, g.heard("\"knock\""))
    };
    assert_eq!(run(1, false), (true, 0), "at first nobody looks there");
    assert_eq!(run(3, true), (true, 1), "a knock, and nothing more");
    assert!(!run(3, false).0, "and then the door opens");
}

#[test]
fn no_match_breaks_more_than_two_rules() {
    let mut g = Game::on(1, MapId::Endless);
    let fire = g.room.sim.data.landmarks.iter().find(|l| l.key == "campfire").unwrap().p;
    g.put(0, fire[0] + 3.0, fire[2]);
    let mut d = horror_server::director::Director::default();
    let mut said = 0;
    for _ in 0..TICK_HZ * 60 * 40 {
        g.room.sim.tick += 1;
        memory::step(&mut g.room.sim, &mut d);
        said += g.room.sim.events.iter().filter(|e| matches!(e, GameEvent::Sabotage { .. })).count();
        g.room.sim.events.clear();
    }
    assert_eq!((said, g.room.sim.memory.breaks), (2, 2));
    // A repaired breaker, many times: sometimes it trips, and it says so.
    let mut tripped = 0;
    for _ in 0..60 {
        g.room.sim.memory = Default::default();
        d.blackout_t = 0.0;
        g.room.sim.events.push(GameEvent::Interact { id: 1, by: 1, what: InteractKind::FuseSlot, key: "generator".into() });
        for _ in 0..TICK_HZ * 11 {
            memory::step(&mut g.room.sim, &mut d);
            g.room.sim.events.retain(|e| matches!(e, GameEvent::Sabotage { .. }));
        }
        for _ in 0..TICK_HZ * 28 {
            memory::step(&mut g.room.sim, &mut d);
        }
        tripped += g.room.sim.events.iter().filter(|e| matches!(e, GameEvent::Sabotage { what: "breaker", .. })).count();
        g.room.sim.events.clear();
    }
    assert!((8..36).contains(&tripped), "{tripped} of 60");
}
