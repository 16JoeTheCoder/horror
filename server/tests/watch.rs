//! CS14 acceptance: the night shift in St. Jude. The place can be walked, the battery is as the design says, every job can be
//! done by two and by the last one, nothing locks anybody in for good, and the dead can be fetched.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::blame::{self, Stamp};
use horror_server::constants::*;
use horror_server::cue;
use horror_server::maps::st_jude::*;
use horror_server::nav::Nav;
use horror_server::noise::NoiseKind;
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::watch::*;
use rapier3d::prelude::Vector;
use tokio::sync::mpsc;

struct Game {
    room: Room,
    c: Vec<(u32, mpsc::Receiver<Utf8Bytes>, u32)>,
    cues: Vec<Vec<u8>>,
    text: Vec<String>,
}
impl Game {
    fn new(n: usize, seed: u32, mode: Mode) -> Self {
        let mut room = Room::new("TESTW".into(), seed, true);
        let c: Vec<_> = (0..n)
            .map(|i| {
                let (tx, rx) = mpsc::channel(8192);
                (room.join(Identity { auth_id: format!("a{i}"), name: format!("P{i}") }, i as u64 + 1, tx).unwrap(), rx, 0)
            })
            .collect();
        room.handle(c[0].0, 1, ClientMsg::LobbySetMode { mode });
        room.handle(c[0].0, 1, ClientMsg::LobbyStartMatch);
        (room.director.on, room.storm.on) = (false, false);
        Game { room, c, cues: vec![], text: vec![] }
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
                let Some(b) = cue::unpack(&m).filter(|_| i == 0) else {
                    if i == 0 { self.text.push(m.to_string()); }
                    continue;
                };
                let mut k = 0;
                while k < b.len() {
                    let end = k + 1 + cue::LEN[b[k] as usize];
                    self.cues.push(b[k..end].to_vec());
                    k = end;
                }
                assert_eq!(k, b.len(), "a cue is cut off");
            }
        }
    }
    /// Nobody comes: only what the test itself does happens.
    fn quiet(&mut self, sec: f32, f: impl Fn(usize) -> InputFrame) {
        for _ in 0..(sec * TICK_HZ as f32).round() as u32 {
            self.room.enemies.clear();
            for p in &mut self.room.sim.players { if p.alive() { p.hp = MAX_HP; } }
            self.tick(&f);
        }
    }
    fn at(&self, key: &str) -> ([f32; 3], f32) {
        self.room.sim.data.interacts.iter().find(|t| t.key == key).map(|t| (t.p, t.yaw)).unwrap_or_else(|| panic!("no {key}"))
    }
    /// In front of it, looking at it. Returns yaw and pitch.
    fn face(&mut self, i: usize, key: &str) -> InputFrame {
        let (p, yaw) = self.at(key);
        let (x, z) = (p[0] + yaw.sin() * 0.95, p[2] + yaw.cos() * 0.95);
        self.put(i, x, z);
        let eye = self.room.sim.data.height_at(x, z) + 1.6;
        InputFrame { yaw: (p[0] - x).atan2(p[2] - z), pitch: ((p[1] - eye) / 0.95).atan(), ..Default::default() }
    }
    fn put(&mut self, i: usize, x: f32, z: f32) {
        let y = self.room.sim.data.height_at(x, z) + 0.03;
        self.room.sim.teleport(i, ([x, y, z], 0.0));
    }
    /// One press of F on it.
    fn press(&mut self, i: usize, key: &str) {
        let f = self.face(i, key);
        self.quiet(0.1, |_| Default::default());
        self.face(i, key);
        self.quiet(1.0 / 30.0, |k| if k == i { InputFrame { revive: true, ..f.clone() } } else { Default::default() });
        self.quiet(1.0 / 30.0, |_| Default::default());
    }
    fn hold(&mut self, i: usize, key: &str, sec: f32) {
        let f = self.face(i, key);
        self.quiet(sec, |k| if k == i { InputFrame { revive: true, ..f.clone() } } else { Default::default() });
    }
    fn heard(&self, id: u8) -> Vec<&Vec<u8>> {
        self.cues.iter().filter(|c| c[0] == id).collect()
    }
}

#[test]
fn everything_can_be_walked_to() {
    let g = Game::new(5, 3, Mode::Watch);
    let w = &g.room.sim.data;
    let mut nav = Nav::new(w);
    // Gates count as open here: what a shut one means is tested below.
    nav.sync(|_| true);
    assert_eq!(w.landmarks.iter().filter(|l| l.key.starts_with("cam_")).count(), 16);
    assert_eq!(w.landmarks.iter().filter(|l| l.key.starts_with("body_")).count(), 20);
    assert!(w.interacts.iter().filter(|t| t.kind == InteractKind::Locker).count() >= 8, "somewhere to hide");
    let mut goals: Vec<(String, [f32; 2])> = w.interacts.iter().map(|t| (t.key.clone(), [t.p[0] + t.yaw.sin() * 0.95, t.p[2] + t.yaw.cos() * 0.95])).collect();
    goals.extend(["fuse", "fuse_socket", "drum", "drum_socket", "extraction"].map(|k| { let l = w.landmarks.iter().find(|l| l.key == k).unwrap(); (k.to_string(), [l.p[0], l.p[2]]) }));
    goals.extend(HOLES.iter().flat_map(|h| h.iter()).map(|h| ("hole".to_string(), *h)));
    goals.extend(SHAFTS.iter().flat_map(|h| h.iter()).map(|h| ("shaft".to_string(), *h)));
    for (key, to) in goals {
        let to = nav.nearest(to, 0).filter(|n| (n[0] - to[0]).hypot(n[1] - to[1]) < 1.6).unwrap_or_else(|| panic!("{key} at {to:?} stands in a wall"));
        // Down below from the head of the stairs: a far goal is only found roughly.
        let mut at = if w.height_at(to[0], to[1]) < -2.0 { [-9.6, 52.5] } else { [DESK[0], DESK[2] - 1.0] };
        let mut n = 0;
        while (at[0] - to[0]).hypot(at[1] - to[1]) > 1.0 {
            // A long way takes the grid a few ticks to work out.
            let d = (0..200).find_map(|_| { nav.begin_tick(); nav.steer(at, to, 0) }).unwrap_or_else(|| panic!("no way to {key} {to:?}, stuck at {at:?}"));
            at = [at[0] + d[0] * 0.4, at[1] + d[1] * 0.4];
            nav.resolve(&mut at, 0.35);
            n += 1;
            assert!(n < 1500, "lost on the way to {key} {to:?} at {at:?}");
        }
    }
}

/// The same ways with a real body: up the ramps, through the doors, down the stairs and up to the catwalk.
#[test]
fn a_body_fits_through() {
    let mut g = Game::new(1, 3, Mode::Watch);
    for b in 0..g.room.sim.breakables.len() {
        let door = matches!(g.room.sim.breakables[b].kind, BreakableKind::Door);
        if door { horror_server::breakables::swing(&mut g.room.sim, b); }
    }
    let ways: [&[[f32; 2]]; 6] = [
        &[[0.0, 0.0], [4.9, 4.9], [10.5, 10.5], [0.0, 13.0], [0.0, 22.0], [0.0, 44.0], [0.0, 47.5], [-6.5, 52.5], [-10.5, 52.5], [-22.0, 52.5], [-33.5, 51.0], [-34.0, 38.5], [-34.0, 23.0]],
        &[[-34.0, 38.0], [-49.0, 38.0], [-50.5, 20.0], [-50.5, 5.0], [-49.0, 0.5]],
        &[[0.0, 0.0], [-4.9, -4.9], [-10.5, -10.5], [0.0, -13.0], [0.0, -20.0], [0.0, -44.0], [0.0, -47.5], [0.0, -54.5], [7.0, -54.5], [11.0, -54.5]],
        &[[13.0, 0.0], [20.0, 0.0], [60.0, 0.0], [64.0, 0.0], [65.0, 7.0]],
        &[[-13.0, 0.0], [-22.0, 0.0], [-42.0, 0.5], [-44.4, 3.0], [-44.4, 6.6], [-30.0, 6.6], [-18.5, 6.6]],
        &[[7.0, 24.0], [6.5, 38.5], [11.0, 38.5]],
    ];
    for way in ways {
        g.put(0, way[0][0], way[0][1]);
        for to in &way[1..] {
            let mut t = 0;
            loop {
                let p = g.room.sim.players[0].m.pos;
                let (dx, dz) = (to[0] - p.x, to[1] - p.z);
                if dx.hypot(dz) < 0.6 { break; }
                g.quiet(1.0 / 30.0, |_| InputFrame { move_z: 1.0, yaw: dx.atan2(dz), ..Default::default() });
                t += 1;
                assert!(t < 700, "stuck at {p:?} on the way to {to:?}");
            }
        }
        if way[1][0] == -22.0 {
            assert!(g.room.sim.players[0].m.pos.y > WALK - 0.2, "not on the catwalk: {:?}", g.room.sim.players[0].m.pos);
        }
    }
}

#[test]
fn power_and_the_dark() {
    let mut g = Game::new(2, 5, Mode::Watch);
    let zero = |g: &Game| 100.0 / g.room.watch.drain(&g.room.sim);
    g.put(0, 20.0, 0.0);
    g.put(1, 21.0, 1.0);
    // Twenty minutes in the dark, nearly, and for two it goes slower.
    let k = horror_server::pacing::scaling(2).power_drain_mult;
    let zero = |g: &Game| zero(g) * k;
    assert!((zero(&g) - 1250.0).abs() < 0.5);
    g.put(0, DESK[0], DESK[2]);
    assert!((zero(&g) - 769.2).abs() < 0.1);
    g.press(0, "door_2");
    g.put(0, DESK[0], DESK[2]);
    assert!((zero(&g) - 128.2).abs() < 0.1, "{}", zero(&g));
    for k in ["door_0", "door_3", "door_1", "light_0", "light_1", "light_2", "light_3"] { g.press(0, k); }
    g.put(0, DESK[0], DESK[2]);
    assert!((zero(&g) - 24.2).abs() < 0.1, "{}", zero(&g));
    assert!((0..4).all(|k| g.room.watch.shut(&g.room.sim, k)));
    g.quiet(24.5 / k, |_| Default::default());
    assert!(g.room.watch.out && g.room.watch.lights == 0);
    assert!((0..4).all(|k| !g.room.watch.shut(&g.room.sim, k)), "the doors open by themselves");
    assert!(g.heard(cue::DOOR_EVENT).iter().filter(|c| c[2] == 2).count() == 4);
    // Nothing on the desk works now.
    g.press(0, "door_0");
    assert!(!g.room.watch.shut(&g.room.sim, 0));
    let crank = CRANK_SEC * horror_server::pacing::scaling(2).crank_time / PRY_SEC;
    g.hold(1, "generator", crank - 0.5);
    assert!(g.room.watch.out);
    g.hold(1, "generator", 0.7);
    assert!(!g.room.watch.out && (g.room.watch.power - RESTORED).abs() < 1.0);
    // Too soon after, it does not turn.
    g.room.watch.blackout(&mut g.room.sim);
    g.hold(1, "generator", crank + 0.5);
    assert!(g.room.watch.out, "the capacitor is still warm");
    g.quiet(15.0, |_| Default::default());
    g.hold(1, "generator", crank + 0.2);
    assert!(!g.room.watch.out);
}

#[test]
fn locked_out_but_never_for_good() {
    let mut g = Game::new(2, 5, Mode::Watch);
    g.press(0, "door_0");
    assert!(g.room.watch.shut(&g.room.sim, 0));
    let f = g.face(1, "crank_0");
    g.quiet(1.0, |_| Default::default());
    let c = blame::verdict(&g.room.sim, g.c[1].0);
    assert!(c.stamp == Stamp::LockedOut && c.by == g.c[0].0, "{c:?}");
    g.face(1, "crank_0");
    g.quiet(horror_server::pacing::scaling(2).crank_time - 0.3, |k| if k == 1 { InputFrame { revive: true, ..f.clone() } } else { Default::default() });
    assert!(g.room.watch.shut(&g.room.sim, 0));
    g.quiet(0.5, |k| if k == 1 { InputFrame { revive: true, ..f.clone() } } else { Default::default() });
    assert!(!g.room.watch.shut(&g.room.sim, 0));
    g.press(0, "door_0");
    assert!(!g.room.watch.shut(&g.room.sim, 0), "the booth has to wait");
    g.quiet(4.0, |_| Default::default());
    // Nor does it come down on somebody.
    g.put(1, DOORS[0][0], DOORS[0][1]);
    g.press(0, "door_0");
    assert!(!g.room.watch.shut(&g.room.sim, 0));
    g.put(1, 0.0, 30.0);
    g.press(0, "door_0");
    assert!(g.room.watch.shut(&g.room.sim, 0));
    // The one who died out there is told whose hand it was, at once.
    g.face(1, "crank_0");
    g.quiet(1.0, |_| Default::default());
    g.room.handle(g.c[1].0, 2, ClientMsg::DevAction { kind: "die".into() });
    g.quiet(0.2, |_| Default::default());
    assert_eq!(g.heard(cue::BLAME_STAMP).last().unwrap()[1..], [g.c[1].0 as u8, 0]);
}

#[test]
fn work_for_two_and_for_the_last_one() {
    let mut g = Game::new(3, 9, Mode::Lockdown);
    let none = |_: usize| InputFrame::default();
    // Two keys within three seconds.
    g.room.watch.sabotage(&mut g.room.sim, TaskKind::Keys);
    assert!(g.room.watch.cams != 0, "it took cameras with it");
    let pair = g.room.watch.task.as_ref().unwrap().pair;
    g.press(1, &format!("key_{pair}_0"));
    g.quiet(BOTH + 0.3, none);
    g.press(2, &format!("key_{pair}_1"));
    assert_eq!(g.room.watch.done, 0, "too slow");
    g.press(1, &format!("key_{pair}_0"));
    assert_eq!((g.room.watch.done, g.room.watch.cams), (1, 0));
    // The order from the booth, and a mistake.
    g.room.watch.sabotage(&mut g.room.sim, TaskKind::Code);
    let code = g.room.watch.task.as_ref().unwrap().code;
    g.press(1, &format!("code_{}", code[0]));
    g.press(1, &format!("code_{}", code[2]));
    assert_eq!(g.room.watch.task.as_ref().unwrap().step, 0);
    for n in code { g.press(1, &format!("code_{n}")); }
    assert_eq!(g.room.watch.done, 2);
    // One holds the lever, the other runs in.
    g.room.watch.sabotage(&mut g.room.sim, TaskKind::Fuse);
    let lever = g.face(1, "lever");
    let held = move |k: usize| if k == 1 { InputFrame { revive: true, ..lever.clone() } } else { InputFrame::default() };
    g.quiet(LEVER_SEC + 0.2, &held);
    assert!(!g.room.watch.shut(&g.room.sim, 4));
    g.put(2, -53.3, -1.6);
    g.quiet(0.5, &held);
    g.quiet(0.2, none);
    assert!(g.room.watch.shut(&g.room.sim, 4), "it falls when they let go");
    g.quiet(1.0, none);
    let c = blame::verdict(&g.room.sim, g.c[2].0);
    assert!(c.stamp == Stamp::DroppedBulkhead && c.by == g.c[1].0, "{c:?}");
    g.hold(2, "release", 4.2);
    assert!(!g.room.watch.shut(&g.room.sim, 4), "there is a handle inside");
    let at = g.room.sim.drops.iter().position(|d| d.what == horror_server::director::Loot::Core).unwrap();
    horror_server::story::take_core(&mut g.room.sim, 2, at);
    g.put(2, -20.2, -7.0);
    g.quiet(0.1, none);
    assert_eq!((g.room.watch.done, g.room.sim.players[2].core), (3, 0));
    // That was the third: the gate is open, and the last one out ends it.
    assert!(g.room.watch.open && !g.room.watch.shut(&g.room.sim, 5));
    for i in 0..3 { g.put(i, OUT[0], OUT[1] + i as f32 * 1.5 - 1.5); }
    g.quiet(0.1, none);
    assert_eq!(g.room.phase, Phase::Lobby);
    assert!(g.text.iter().any(|t| t.contains("MatchEnd") && t.contains("\"won\":true")));

    // The drum, and a partner who is dead.
    let mut g = Game::new(2, 9, Mode::Watch);
    g.room.watch.sabotage(&mut g.room.sim, TaskKind::Drum);
    let at = g.room.sim.drops.iter().position(|d| d.what == horror_server::director::Loot::Core).unwrap();
    horror_server::story::take_core(&mut g.room.sim, 1, at);
    g.put(1, -54.0, -0.6);
    g.quiet(0.1, none);
    assert_eq!(g.room.watch.done, 1);
    g.room.watch.sabotage(&mut g.room.sim, TaskKind::Keys);
    let pair = g.room.watch.task.as_ref().unwrap().pair;
    let key = format!("key_{pair}_0");
    g.hold(1, &key, BOTH * ALONE + 0.3);
    assert_eq!(g.room.watch.done, 1, "there are two of them");
    g.put(0, 0.0, 8.0);
    g.room.handle(g.c[0].0, 1, ClientMsg::DevAction { kind: "die".into() });
    g.quiet(0.2, none);
    g.hold(1, &key, BOTH * ALONE + 0.3);
    assert_eq!(g.room.watch.done, 2);
    g.hold(1, "lever", LEVER_SEC * ALONE + 0.2);
    g.quiet(5.0, none);
    assert!(!g.room.watch.shut(&g.room.sim, 4), "it stays up for one alone");
}

#[test]
fn bodies_that_get_up() {
    let mut rose = 0;
    for seed in 1..5 {
        let mut g = Game::new(1, seed, Mode::Watch);
        let at: Vec<[f32; 3]> = (1..=20).map(|n| g.room.sim.data.landmarks.iter().find(|l| l.key == format!("body_{n}")).unwrap().p).collect();
        for p in &at {
            g.put(0, p[0] + if p[0] > 0.0 { -1.1 } else { 1.1 }, p[2] + 1.6);
            for _ in 0..25 {
                g.room.sim.players[0].hp = MAX_HP;
                g.tick(|_| Default::default());
                let n = g.heard(cue::RISER_BURST).len();
                if n > rose {
                    let me = g.room.sim.players[0].m.pos;
                    let e = g.room.enemies.list.last().unwrap();
                    assert!((e.pos - me).length() > 1.7, "on top of them: {:?} {me:?}", e.pos);
                }
                rose = n;
                assert!(g.room.enemies.list.iter().filter(|e| e.hp > 0.0).count() < 6);
            }
            g.room.enemies.clear();
        }
        assert!((4..=5).contains(&rose), "seed {seed}: {rose} got up");
        rose = 0;
    }
}

#[test]
fn something_in_the_wall() {
    for (dev, cam) in [("watch_breach", 0u8), ("watch_vent", 1)] {
        let mut g = Game::new(1, 5, Mode::Watch);
        g.put(0, DESK[0], DESK[2]);
        g.quiet(0.2, |_| Default::default());
        g.room.handle(g.c[0].0, 1, ClientMsg::DevAction { kind: dev.into() });
        for _ in 0..(TELEGRAPH * 30.0) as u32 - 3 { g.tick(|_| Default::default()); }
        let up = |g: &Game| g.room.enemies.list.iter().any(|e| e.pos.x.hypot(e.pos.z) < GLASS && e.pos.y > CORE - 0.5);
        assert_eq!(g.heard(cue::BOOTH_BREACH_TELEGRAPH).last().unwrap()[1], cam);
        assert!(!up(&g), "too early");
        for _ in 0..8 { g.tick(|_| Default::default()); }
        assert!(up(&g), "{dev}: {:?}", g.room.enemies.list.iter().map(|e| e.pos).collect::<Vec<_>>());
    }
}

#[test]
fn the_dead_are_bait() {
    let mut g = Game::new(2, 5, Mode::Watch);
    g.put(0, 0.0, -30.0);
    g.put(1, DESK[0], DESK[2]);
    g.press(1, "door_2");
    g.room.enemies.spawn(&g.room.sim, EnemyKind::Crawler, Vector::new(0.0, 0.0, -40.0)).unwrap();
    g.room.handle(g.c[0].0, 1, ClientMsg::DevAction { kind: "die".into() });
    for _ in 0..30 { g.tick(|_| Default::default()); }
    let (pid, id) = g.room.enemies.guards().next().expect("nobody stays with the body");
    assert_eq!(pid, g.c[0].0);
    let mut far = 0.0f32;
    for _ in 0..20 * TICK_HZ {
        g.room.enemies.list.retain(|e| e.id == id);
        g.room.watch.power = 100.0;
        g.tick(|_| Default::default());
        let Some(e) = g.room.enemies.get(id) else { break };
        far = far.max((e.pos - g.room.sim.players[0].m.pos).length());
    }
    assert!(g.room.enemies.guards().next().is_some() && far < 21.0, "it went away: {far}");
    assert_eq!(g.room.sim.players[0].snap(4.0).haunts, id, "and speaks with their voice");
    // A louder thing takes it off.
    g.room.sim.noise.push(horror_server::noise::NoiseEvent { tick: g.room.sim.tick + 1, kind: NoiseKind::Horn, source: g.c[1].0, pos: [0.0, 0.0, -42.0], radius: 80.0 });
    for _ in 0..15 { g.tick(|_| Default::default()); }
    let e = g.room.enemies.get(id).unwrap();
    assert!(e.state != EnemyState::Idle, "{:?} {:?} {:?}", e.pos, e.kind, g.room.sim.noise.recent().collect::<Vec<_>>());
    // The paddles, dead or not. Two have them ready sooner.
    let paddles = horror_server::pacing::scaling(2).revive_time;
    let at = g.room.sim.players[0].m.pos;
    g.put(1, at.x + 0.8, at.z);
    g.quiet(paddles - 0.3, |k| InputFrame { revive: k == 1, ..Default::default() });
    assert!(g.room.sim.players[0].dead);
    g.quiet(0.5, |k| InputFrame { revive: k == 1, ..Default::default() });
    let p = &g.room.sim.players[0];
    assert!(p.alive() && p.hp > 0.0 && p.propped == 0);
}

#[test]
fn a_faster_reload() {
    let mut g = Game::new(1, 5, Mode::Watch);
    g.put(0, 30.0, 0.0);
    // Frames from the press of R to a full magazine, with Space after `n` of them.
    let mut run = |n: u32| {
        g.room.sim.players[0].mag[0] = 1;
        g.room.sim.players[0].fear = 0.0;
        g.cues.clear();
        g.quiet(0.1, |_| Default::default());
        for k in 0..120 {
            g.quiet(1.0 / 30.0, |_| InputFrame { reload: k == 0, tap: k == n, ..Default::default() });
            if g.room.sim.players[0].mag[0] > 1 { return (k, g.heard(cue::RELOAD_FEEDBACK).first().map(|c| c[2])); }
        }
        panic!("never full");
    };
    let (plain, none) = run(999);
    let (good, ok) = run(22);
    let (bad, jam) = run(8);
    assert_eq!((none, ok, jam), (None, Some(0), Some(1)));
    assert!((good as f32 / plain as f32 - TAP_AT).abs() < 0.06, "{good} of {plain}");
    assert_eq!(bad - plain, (TAP_JAM_SEC * TICK_HZ as f32) as u32);
}

/// Whole shifts, nobody touching anything but their triggers: it ends in the morning or with everybody dead, never in between.
#[test]
fn a_shift_ends() {
    for seed in [2] {
        let mut g = Game::new(5, seed, Mode::Watch);
        let mut most = 0;
        // Three times as fast as the clock on the wall.
        for t in 0..((SHIFT + 90.0) * TICK_HZ as f32) as u32 {
            for p in &mut g.room.sim.players { if p.alive() { p.hp = MAX_HP; } }
            if g.room.watch.shift.vote <= 0.0 { g.room.watch.left -= 2.0 * DT; }
            g.tick(|i| InputFrame { yaw: (t as f32 * 0.03 + i as f32).rem_euclid(6.28), fire: t % 40 == 0, ..Default::default() });
            most = most.max(g.room.enemies.alive());
            g.text.retain(|t| t.contains("MatchEnd") || t.contains("\"task\""));
            if g.room.phase == Phase::Lobby { break; }
        }
        assert_eq!(g.room.phase, Phase::Lobby, "seed {seed}");
        assert!(g.text.iter().any(|t| t.contains("\"won\":true")));
        assert!((6..=MAX_ENEMIES).contains(&most), "at most {most} at once");
    }
}

#[test]
#[ignore = "prints the floor plan"]
fn plan() {
    let g = Game::new(1, 3, Mode::Watch);
    let mut nav = Nav::new(&g.room.sim.data);
    nav.sync(|_| true);
    for z in (16..62).rev() {
        println!("{z:4} {}", (-58..-2).map(|x| if nav.walkable([x as f32 + 0.5, z as f32 + 0.5], 0) { if g.room.sim.data.height_at(x as f32 + 0.5, z as f32 + 0.5) < -2.0 { 'o' } else { '.' } } else { '#' }).collect::<String>());
    }
}

#[test]
fn somebody_else_is_on_this_shift() {
    // --- the register: as many tables as get up, one of them wrong ---
    let mut g = Game::new(2, 5, Mode::Watch);
    assert!((4..=5).contains(&g.room.watch.tags.count_ones()));
    // --- the telephone rings, is heard, and says something once ---
    g.put(1, 0.0, 30.0);
    g.put(0, DESK[0], DESK[2]);
    g.quiet(25.0, |_| Default::default());
    assert!(g.room.watch.ring > 0.0, "it never rang");
    g.press(0, "phone");
    assert_eq!((g.room.watch.ring, g.room.watch.calls), (0.0, 1));
    let said = |g: &Game| g.text.iter().filter(|t| t.contains("\"kind\":\"radio\"")).count();
    assert_eq!(said(&g), 1);
    g.press(0, "phone");
    assert_eq!(said(&g), 1, "nobody is on the line");
    // Every caller has something to say, and no wing is claimed by somebody who really stands there.
    for _ in 0..6 {
        g.room.watch.ring = 1.0;
        g.press(0, "phone");
    }
    assert_eq!(said(&g), 7);
    assert!(!g.text.iter().any(|t| t.contains("It's me") && t.contains("wing A.")), "P1 is in wing A");

    // --- a crank nobody turns: it opens the door, unless somebody looks ---
    let borrowed = |cams: [u8; 2]| {
        let mut g = Game::new(1, 5, Mode::Watch);
        for k in 0..4 { g.press(0, &format!("door_{k}")); }
        g.put(0, DESK[0], DESK[2]);
        g.room.watch.borrow_t = 0.0;
        for _ in 0..90 { if g.room.watch.borrow.is_none() { g.room.watch.power = 100.0; g.quiet(1.0 / 30.0, |_| Default::default()); } }
        let (k, _) = g.room.watch.borrow.expect("nobody at the crank");
        if cams[0] > 0 { g.room.handle(g.c[0].0, 1, ClientMsg::Cctv { a: [1, 5, 1, 5][k], b: [9, 9, 9, 12][k] }); }
        g.quiet(PRY_SEC + 0.3, |_| Default::default());
        g.room.watch.shut(&g.room.sim, k)
    };
    assert!(!borrowed([0, 0]), "the door is still shut");
    assert!(borrowed([1, 1]), "it went on while somebody watched");

    // --- three o'clock: silence, then every hall ---
    let mut g = Game::new(1, 5, Mode::Watch);
    g.put(0, DESK[0], DESK[2]);
    g.room.handle(g.c[0].0, 1, ClientMsg::DevAction { kind: "watch_three".into() });
    g.cues.clear();
    g.quiet(HUSH - 0.5, |_| Default::default());
    assert!(g.heard(cue::HALL_CASCADE).is_empty());
    g.quiet(6.0, |_| Default::default());
    assert_eq!((g.heard(cue::HALL_CASCADE).len(), g.heard(cue::BOOTH_GLASS_SLAM).len()), (4, 1));
    g.quiet(8.5, |_| Default::default());
    assert!(g.room.watch.ring > 0.0, "and then somebody calls");
}
