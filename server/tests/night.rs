//! CS16 acceptance: everything is measured by who is there, the night in St. Jude keeps its hours, and what is in the pockets works.
//! Short on purpose: clocks are set, not waited for.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::combat;
use horror_server::constants::*;
use horror_server::director::Loot;
use horror_server::maps::st_jude::*;
use horror_server::noise::NoiseKind;
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::steps;
use horror_server::watch::SWAPPED;
use rapier3d::prelude::Vector;
use serde_json::Value;
use tokio::sync::mpsc;

struct Game {
    room: Room,
    c: Vec<(u32, mpsc::Receiver<Utf8Bytes>, u32)>,
    said: Vec<Value>,
}
impl Game {
    fn lobby(n: usize, mode: Mode) -> Self {
        let mut room = Room::new("TESTN".into(), 5, true);
        let c: Vec<_> = (0..n).map(|i| {
            let (tx, rx) = mpsc::channel(8192);
            (room.join(Identity { auth_id: format!("a{i}"), name: format!("P{i}") }, i as u64 + 1, tx).unwrap(), rx, 0)
        }).collect();
        room.story_map = MapId::Pinefall;
        room.handle(c[0].0, 1, ClientMsg::LobbySetMode { mode });
        Game { room, c, said: vec![] }
    }
    fn new(n: usize, mode: Mode) -> Self {
        let mut g = Self::lobby(n, mode);
        g.go();
        g
    }
    fn go(&mut self) {
        self.room.handle(self.c[0].0, 1, ClientMsg::LobbyStartMatch);
        (self.room.director.on, self.room.storm.on) = (false, false);
    }
    fn say(&mut self, i: usize, m: ClientMsg) {
        self.room.handle(self.c[i].0, i as u64 + 1, m);
    }
    fn tick(&mut self, f: impl Fn(usize) -> InputFrame) {
        for i in 0..self.c.len() {
            self.c[i].2 += 1;
            let seq = self.c[i].2;
            self.say(i, ClientMsg::InputFrame(InputFrame { seq, ..f(i) }));
        }
        self.room.tick();
        while let Ok(m) = self.c[0].1.try_recv() {
            if m.contains("\"Events\"") || m.contains("\"MatchEnd\"") {
                self.said.push(serde_json::from_str(&m).unwrap());
            }
        }
        for c in &mut self.c[1..] { while c.1.try_recv().is_ok() {} }
    }
    fn quiet(&mut self, sec: f32, f: impl Fn(usize) -> InputFrame) {
        for _ in 0..(sec * TICK_HZ as f32).round() as u32 {
            self.room.enemies.clear();
            self.tick(&f);
        }
    }
    fn events(&self, kind: &str) -> Vec<Value> {
        self.said.iter().flat_map(|m| m["list"].as_array().cloned().unwrap_or_default()).filter(|e| e["kind"] == kind).collect()
    }
    fn shift(&self, what: &str) -> usize {
        self.events("shift").iter().filter(|e| e["what"] == what).count()
    }
    fn put(&mut self, i: usize, x: f32, z: f32, yaw: f32) {
        let y = self.room.sim.data.height_at(x, z) + 0.03;
        self.room.sim.teleport(i, ([x, y, z], yaw));
    }
    fn face(&mut self, i: usize, key: &str) -> InputFrame {
        let (p, yaw) = self.room.sim.data.interacts.iter().find(|t| t.key == key).map(|t| (t.p, t.yaw)).unwrap_or_else(|| panic!("no {key}"));
        let (x, z) = (p[0] + yaw.sin() * 0.95, p[2] + yaw.cos() * 0.95);
        self.put(i, x, z, 0.0);
        let eye = self.room.sim.data.height_at(x, z) + 1.6;
        InputFrame { yaw: (p[0] - x).atan2(p[2] - z), pitch: ((p[1] - eye) / 0.95).atan(), ..Default::default() }
    }
    fn press(&mut self, i: usize, key: &str) {
        let f = self.face(i, key);
        self.quiet(0.1, |_| Default::default());
        self.face(i, key);
        self.quiet(1.0 / 30.0, |k| if k == i { InputFrame { revive: true, ..f.clone() } } else { Default::default() });
        self.quiet(1.0 / 30.0, |_| Default::default());
    }
    /// Sits down at the desk and looks at two screens.
    fn sit(&mut self, i: usize, on: bool) {
        self.put(i, DESK[0] + i as f32 * 0.9 - 0.4, DESK[2], 0.0);
        self.say(i, ClientMsg::Cctv { a: on as u8, b: 2 * on as u8 });
    }
    fn hour(&mut self, h: f32) {
        let w = &mut self.room.watch;
        w.left = w.length * (1.0 - h / 6.0);
    }
    fn loudest(&self, kind: NoiseKind) -> f32 {
        self.room.sim.noise.recent().filter(|n| n.kind == kind).map(|n| n.radius).fold(0.0, f32::max)
    }
}
fn none(_: usize) -> InputFrame { InputFrame::default() }

/// E12: whatever a client needs is in the first snapshot of a match, not in the tenth.
#[test]
fn the_first_snapshot_is_whole() {
    for (mode, n) in [(Mode::Story1, 2), (Mode::Survival, 1), (Mode::Watch, 3)] {
        let mut g = Game::lobby(n, mode);
        g.say(0, ClientMsg::NightSetup { custom: true, levels: [20, 0, 5, 99, 0, 10, 0], quick: false });
        while g.c[0].1.try_recv().is_ok() {}
        g.go();
        let mut first = None;
        while let Ok(m) = g.c[0].1.try_recv() {
            let v: Value = serde_json::from_str(&m).unwrap();
            if v["type"] == "Snapshot" && v["phase"] == "playing" { first = Some(v.clone()); break; }
        }
        let s = first.expect("no snapshot of the match");
        let m = &s["match"];
        assert_eq!(m["scaling"]["players"], n as u64, "{mode:?}");
        assert!(m["beacons"].is_array(), "{mode:?}: nowhere to go");
        assert_eq!(m["setup"]["levels"], serde_json::json!([20, 0, 5, 20, 0, 10, 0]));
        assert_eq!(m["poles"].is_array(), mode == Mode::Survival);
        assert_eq!(m["watch"].is_object() && m["shift"]["length"] == 1200.0, mode == Mode::Watch, "{m}");
        for k in ["marks", "wires", "breakables", "pickups", "used", "traps", "hides"] { assert!(s[k].is_array(), "{mode:?}: {k}"); }
        assert!(s["radio"].is_object());
        for p in s["players"].as_array().unwrap() {
            assert_eq!((p["tired"].as_f64().or(Some(0.0)), p["chalk"].as_u64(), p["wires"].as_u64()), (Some(0.0), Some(12), Some(2)));
            assert_eq!(p["injector"].as_u64().unwrap_or(0), (n == 1) as u64);
            assert!(p["ammo"][0].as_u64().unwrap() > 0 && p["hp"] == 100.0);
        }
    }
}

#[test]
fn alone_there_is_one_needle() {
    let mut g = Game::new(1, Mode::Story1);
    let at = g.room.sim.players[0].m.pos;
    let id = g.room.enemies.spawn(&g.room.sim, EnemyKind::Brute, at + Vector::X * 5.0).unwrap();
    combat::down(&mut g.room.sim, 0, 0, Vector::ZERO);
    g.tick(none);
    assert_eq!(g.room.enemies.get(id).unwrap().state, EnemyState::Flee);
    assert!((11.0..12.01).contains(&g.room.sim.players[0].bleedout));
    let held = |_: usize| InputFrame { revive: true, ..Default::default() };
    g.quiet(2.0, held);
    assert!(g.room.sim.players[0].downed && g.room.phase == Phase::Playing);
    g.quiet(0.9, held);
    let p = &g.room.sim.players[0];
    assert!(!p.downed && (50.0..=60.0).contains(&p.hp) && p.injector == 0, "{}", p.hp);
    assert_eq!(g.events("injector").len(), 2);
    // Not twice, and nobody has one who is not alone.
    combat::down(&mut g.room.sim, 0, 0, Vector::ZERO);
    assert!(!horror_server::solo::hopes(&g.room.sim, 0));
    let mut g = Game::new(2, Mode::Watch);
    assert_eq!((g.room.sim.players[0].injector, g.room.sim.revive_sec, g.room.sim.scaling.stagger_mult), (0, 2.5, 0.75));
    let (pid, _, _) = g.c.remove(1);
    g.room.disconnect(pid, 2);
    g.tick(none);
    let s = g.room.sim.scaling;
    assert_eq!((s.players, s.stagger_mult, s.dual_key_window, s.bulkhead_latch, s.handover_every), (1, 0.6, 14.0, 12.0, 0.0));
    assert_eq!(g.room.sim.players[0].injector, 1);
}

#[test]
fn walking_is_quiet_and_running_is_not() {
    let mut g = Game::new(2, Mode::Watch);
    g.room.watch.left = 900.0;
    g.put(0, 20.0, 0.0, 0.0);
    g.put(1, 60.0, 0.0, 0.0);
    let way = |sprint: bool, crouch: bool| move |i: usize| if i == 0 { InputFrame { yaw: std::f32::consts::FRAC_PI_2, move_z: 1.0, sprint, crouch, ..Default::default() } } else { InputFrame::default() };
    let mut run = |s: bool, c: bool| { g.quiet(2.0, none); g.put(0, 20.0, 0.0, 0.0); g.quiet(1.0, way(s, c)); let p = &g.room.sim.players[0]; (steps::loudness(p), g.loudest(NoiseKind::Step)) };
    assert_eq!(run(false, true), (0.0, 0.0));
    let (walk, sprint) = (run(false, false), run(true, false));
    assert!((walk.1 - 3.0).abs() < 0.1 && (sprint.1 - 42.0).abs() < 0.3, "{walk:?} {sprint:?}");
    g.room.sim.players[0].m.tired = 90.0;
    g.quiet(0.8, none);
    assert!((g.loudest(NoiseKind::Step) - 14.0).abs() < 0.3 || g.loudest(NoiseKind::Step) > 14.0);
}

#[test]
fn five_seconds_of_running_and_then_a_breath() {
    let mut g = Game::new(2, Mode::Watch);
    g.put(1, 60.0, 0.0, 0.0);
    let run = |i: usize| if i == 0 { InputFrame { yaw: std::f32::consts::FRAC_PI_2, move_z: 1.0, sprint: true, ..Default::default() } } else { InputFrame::default() };
    let mut t = 0;
    g.put(0, 14.0, 0.0, 0.0);
    while g.room.sim.players[0].m.tired < 99.5 {
        g.quiet(1.0 / 30.0, run);
        t += 1;
        assert!(t < 300);
    }
    let want = STAMINA_MAX / STAMINA_DRAIN;
    assert!(((want - 0.25)..=(want + 0.25)).contains(&(t as f32 / 30.0)), "{t} ticks, wanted {want} s");
    let spent = g.room.sim.players[0].m.tired;
    g.quiet(STAMINA_DELAY - 0.3, none);
    assert!(g.room.sim.players[0].m.tired >= spent - 0.1, "too soon");
    g.quiet(1.2, none);
    assert!(g.room.sim.players[0].m.tired < spent - 1.0);
}

#[test]
fn somebody_has_to_be_relieved() {
    let mut g = Game::new(3, Mode::Watch);
    (0..3).for_each(|i| g.put(i, 20.0 + i as f32, 0.0, 0.0));
    g.sit(0, true);
    g.quiet(0.2, none);
    assert_eq!(g.room.watch.shift.seat, g.c[0].0);
    g.room.watch.shift.handover = 15.1;
    g.quiet(0.3, none);
    assert_eq!(g.shift("warn"), 1);
    g.sit(1, true);
    g.quiet(0.1, none);
    assert_eq!((g.shift("relieved"), g.room.watch.shift.seat), (1, g.c[1].0));
    assert!(g.room.watch.shift.handover > 149.0);
    g.sit(0, false);
    g.put(0, 20.0, 0.0, 0.0);
    g.room.watch.shift.handover = 0.05;
    g.quiet(0.2, none);
    assert!(g.shift("buzzer") == 1 && g.room.watch.shift.dark());
    g.press(2, "door_0");
    assert!(!g.room.watch.shut(&g.room.sim, 0), "the desk is dead");
    g.quiet(10.0, none);
    assert!(!g.room.watch.shift.dark());
    g.press(2, "door_0");
    assert!(g.room.watch.shut(&g.room.sim, 0));
    // Nobody alone is asked to.
    let mut g = Game::new(1, Mode::Watch);
    g.sit(0, true);
    g.quiet(0.5, none);
    assert_eq!(g.room.watch.shift.seat, 0);
}

#[test]
fn the_night_keeps_its_hours() {
    let mut g = Game::new(2, Mode::Watch);
    (0..2).for_each(|i| g.put(i, 20.0 + i as f32, 0.0, 0.0));
    // Half past one: a lift, empty.
    g.hour(1.51);
    g.quiet(9.0, none);
    let snap = |g: &Game| g.room.snapshot(true).match_.shift.unwrap();
    assert!(g.shift("ding") == 1 && snap(&g).lift == 1 && snap(&g).lift_door > 0.5);
    // Two: a minute of warning, then all four stand open and stay so.
    g.hour(2.0);
    g.press(1, "door_2");
    assert!(g.room.watch.shut(&g.room.sim, 2) && g.shift("drill") == 1);
    g.room.watch.shift.drill = 0.05;
    g.quiet(0.2, none);
    assert!(g.shift("doors") == 1 && (0..4).all(|k| !g.room.watch.shut(&g.room.sim, k)));
    g.press(1, "door_2");
    assert!(!g.room.watch.shut(&g.room.sim, 2), "not during a drill");
    g.quiet(20.0, none);
    g.press(1, "door_2");
    assert!(g.room.watch.shut(&g.room.sim, 2));
    g.put(1, 22.0, 0.0, 0.0);
    // Half past two: somebody who sits in the booth stands at the gate.
    g.sit(0, true);
    assert_eq!(snap(&g).swapped, [0, 0]);
    g.hour(2.51);
    g.tick(none);
    assert_eq!(snap(&g).visitor, g.c[0].0);
    assert!(g.room.enemies.list.iter().any(|e| e.kind == EnemyKind::Hollow && e.target == g.c[0].0));
    // Three: two labels.
    g.hour(3.01);
    g.tick(none);
    assert_eq!(snap(&g).swapped, SWAPPED);
    g.quiet(10.0, none); // the first lift is gone
    // Five: a guest, and the button that sends it away.
    for (h, send) in [(3.51, true), (5.01, false)] {
        g.hour(h);
        g.quiet(6.5, none);
        if send { g.press(1, "lift_button"); g.quiet(10.0, none); assert_eq!(snap(&g).lift, 0); }
    }
    assert_eq!((snap(&g).lift, g.shift("sent")), (3, 1));
    for _ in 0..9 * TICK_HZ { g.tick(none); }
    assert!(g.room.enemies.list.iter().any(|e| matches!(e.kind, EnemyKind::Warden | EnemyKind::Confessor)), "nobody sent it back");
}

#[test]
fn beds_and_the_guard() {
    let mut g = Game::new(3, Mode::Watch);
    (0..3).for_each(|i| g.put(i, 20.0 + i as f32, 0.0, 0.0));
    for n in [1, 8, 11, 12] {
        (g.room.watch.shift.bed, g.room.watch.shift.bed_t) = (n, 40.0);
        g.press(1, &format!("bed_{n}"));
        assert_eq!(g.room.watch.shift.bed, 0, "bed {n} cannot be answered");
    }
    assert_eq!(g.shift("answered"), 4);
    g.room.watch.shift.bed_next = 0.0;
    g.tick(none);
    assert_eq!(g.shift("call"), 1);
    // He walks where nobody looks.
    g.sit(0, true);
    let mut looked = false;
    for _ in 0..115 * TICK_HZ {
        g.room.enemies.clear();
        g.room.watch.shift.handover = 99.0;
        g.tick(none);
        let s = g.room.snapshot(true).match_.shift.unwrap();
        if s.guard_looks { looked = true; assert!(s.guard_cam > 2); }
        if s.guard_comes { break; }
    }
    assert!(looked && g.room.snapshot(true).match_.shift.unwrap().guard_comes, "nobody found him in 8 s");
}

#[test]
fn six_in_the_morning_is_a_question() {
    for stay in [false, true] {
        let mut g = Game::new(3, Mode::Watch);
        (0..3).for_each(|i| g.put(i, 20.0 + i as f32, 0.0, 0.0));
        g.room.watch.left = 0.05;
        g.quiet(0.2, none);
        assert!(g.room.watch.shift.vote > 14.0 && g.room.sim.truce && !g.room.watch.open);
        let hp = g.room.sim.players[0].hp;
        combat::damage(&mut g.room.sim, 0, 0, 0, 50.0, Vector::ZERO, Vector::X, 0.0, 0.0);
        assert_eq!(g.room.sim.players[0].hp, hp, "nothing hurts while they think");
        for i in 0..3 { g.say(i, ClientMsg::Overtime { stay: stay && i > 0 }); }
        g.quiet(0.2, none);
        assert_eq!((g.room.watch.open, g.room.watch.shift.overtime, g.room.sim.truce), (!stay, stay, false));
        if stay {
            assert!(g.room.watch.left > 179.0 && g.room.haunts.pool.len() == 6 && g.room.sim.levels == [14; ARCHETYPES]);
            g.room.watch.left = 0.05;
            g.quiet(0.2, none);
            assert!(g.room.watch.open);
        }
    }
}

#[test]
fn a_night_made_to_measure() {
    let mut g = Game::lobby(2, Mode::Watch);
    g.say(0, ClientMsg::NightSetup { custom: true, levels: [1; ARCHETYPES], quick: false });
    g.say(1, ClientMsg::NightSetup { custom: true, levels: [0, 20, 3, 0, 0, 0, 0], quick: true });
    g.go();
    assert_eq!(g.room.haunts.pool, [ArchetypeId::Spindle, ArchetypeId::Seamstress]);
    assert_eq!((g.room.watch.length, g.room.sim.levels), (600.0, [0, 20, 3, 0, 0, 0, 0]));
}

#[test]
fn one_alone_does_the_work_of_two() {
    let mut g = Game::new(1, Mode::Watch);
    g.room.watch.sabotage(&mut g.room.sim, TaskKind::Keys);
    let pair = g.room.watch.task.as_ref().unwrap().pair;
    g.press(0, &format!("key_{pair}_0"));
    g.quiet(13.0, none);
    g.press(0, &format!("key_{pair}_1"));
    assert_eq!(g.room.watch.done, 1, "fourteen seconds between two keys");
    let f = g.face(0, "lever");
    g.quiet(1.7, |_| InputFrame { revive: true, ..f.clone() });
    g.quiet(10.5, none);
    assert!(!g.room.watch.shut(&g.room.sim, 4), "it ticks for twelve");
    g.quiet(2.5, none);
    assert!(g.room.watch.shut(&g.room.sim, 4));
    g.room.watch.sabotage(&mut g.room.sim, TaskKind::Code);
    g.sit(0, true);
    g.tick(none);
    g.sit(0, false);
    g.put(0, 60.0, 0.0, 0.0);
    g.quiet(8.0, none);
    let pager = |g: &Game| g.room.snapshot(true).match_.shift.unwrap().pager;
    assert_eq!(pager(&g), Some(g.room.watch.task.as_ref().unwrap().code));
    g.quiet(2.5, none);
    assert_eq!(pager(&g), None);
}

#[test]
fn chalk_cans_and_a_tape() {
    let mut g = Game::new(2, Mode::Watch);
    // The south wall of the long corridor, and the door of a cell.
    g.put(0, 28.0, -1.0, std::f32::consts::PI);
    g.put(1, 60.0, 0.0, 0.0);
    g.tick(none);
    let eye = g.room.sim.players[0].eye();
    let hit = g.room.sim.data.solids.iter().filter(|s| s.shape == "box" && (s.p[0] - 28.0).abs() < s.half[0] && s.p[2] < -1.5 && s.p[2] > -2.5 && s.half[2] < 0.3).map(|s| s.p[2] + s.half[2]).fold(-9.0, f32::max);
    assert!(hit > -3.0);
    g.say(0, ClientMsg::Chalk { p: [28.0, eye.y, hit], n: [0.0, 1.0, 0.0], glyph: ChalkGlyph::Arrow });
    g.say(0, ClientMsg::Chalk { p: [28.0, eye.y, hit], n: [0.0, 0.0, 1.0], glyph: ChalkGlyph::Behind });
    g.say(0, ClientMsg::Chalk { p: [28.0, eye.y, -0.2], n: [0.0, 0.0, 1.0], glyph: ChalkGlyph::Arrow });
    assert_eq!((g.room.sim.kit.marks.len(), g.room.sim.players[0].chalk), (1, 11), "one of three");
    // Across the opening of a blast door: too wide. Across the door of a cell it holds.
    let (x, z) = (24.5, 2.0);
    g.put(0, x, 1.2, 0.0);
    g.tick(none);
    let floor = 0.35f32;
    g.say(0, ClientMsg::Tripwire { a: [x - 0.5, floor, z], b: [x + 0.5, floor, z] });
    assert_eq!((g.room.sim.kit.wires.len(), g.room.sim.players[0].wires), (1, 1));
    g.quiet(0.2, none);
    let k = g.room.sim.data.breakables.iter().position(|b| (b.p[0] - x).abs() < 0.3 && (0.0..3.5).contains(&b.p[2])).unwrap();
    horror_server::breakables::set(&mut g.room.sim, k, true);
    g.put(0, 28.0, 0.0, 0.0);
    g.quiet(0.2, none);
    let id = g.room.enemies.spawn(&g.room.sim, EnemyKind::Lurker, Vector::new(x, 0.0, z)).unwrap();
    g.room.enemies.list.iter_mut().find(|e| e.id == id).unwrap().pos = Vector::new(x, 0.0, z);
    g.tick(none);
    assert!(g.room.sim.kit.wires.is_empty() && (g.loudest(NoiseKind::Clatter) - 24.0).abs() < 0.1, "{}", g.loudest(NoiseKind::Clatter));
    // The recorder: found, thrown, heard, found again.
    g.say(0, ClientMsg::TapeThrow { ms: 3000 });
    assert!(g.room.sim.kit.tapes.is_empty(), "nobody has one yet");
    let at = g.room.sim.drops.iter().find(|d| d.what == Loot::Recorder).unwrap().pos;
    g.put(0, at.x, at.z, 0.0);
    g.quiet(0.2, none);
    assert_eq!(g.room.sim.players[0].tape, 1);
    g.put(0, 30.0, 0.0, std::f32::consts::FRAC_PI_2);
    let east = |_: usize| InputFrame { yaw: std::f32::consts::FRAC_PI_2, ..Default::default() };
    g.quiet(1.2, east);
    g.say(0, ClientMsg::TapeRecord { on: true });
    assert_eq!(g.room.sim.players[0].tape, 2);
    g.say(0, ClientMsg::TapeThrow { ms: 3000 });
    g.quiet(3.0, none);
    assert!((g.loudest(NoiseKind::Clatter) - 22.0).abs() < 0.1);
    assert!(g.room.sim.kit.tapes[0].pos.x > 33.0);
    g.quiet(17.5, none);
    assert!(g.room.sim.kit.tapes.is_empty() && g.room.sim.drops.iter().any(|d| d.what == Loot::Recorder));
}

#[test]
fn the_company_counts() {
    let mut g = Game::new(3, Mode::Watch);
    (0..3).for_each(|i| g.put(i, 20.0 + i as f32 * 2.0, 0.0, 0.0));
    // A friend, and what is said about it.
    let (a, b) = (g.c[0].0, g.c[1].0);
    combat::damage(&mut g.room.sim, 1, a, 1, 900.0, Vector::ZERO, Vector::X, 0.0, 0.0);
    g.tick(none);
    let ask = &g.events("excuse_prompt")[0];
    assert_eq!((ask["killer"].as_u64(), ask["victim"].as_u64()), (Some(a as u64), Some(b as u64)));
    let second = ask["choices"][1].clone();
    g.say(0, ClientMsg::Excuse { pick: 1 });
    g.tick(none);
    assert_eq!(g.events("excuse")[0]["excuse"], second);
    // A duck under a shoe, once.
    let duck = g.room.sim.data.interacts.iter().find(|t| t.kind == InteractKind::Duck).unwrap().clone();
    g.put(2, duck.p[0], duck.p[2], 0.0);
    g.quiet(0.3, none);
    let squeak = g.loudest(NoiseKind::Clatter);
    assert!(squeak > 3.0 && squeak < 18.1, "{squeak}");
    g.quiet(0.7, none);
    assert_eq!(g.events("comic_prop").len(), 1);
    // The button is real once.
    g.room.watch.power = 50.0;
    for _ in 0..6 { g.press(2, "red_button"); }
    assert_eq!(g.events("red_button").iter().filter(|e| e["real"] == true).count(), 1);
    assert!((70.0..76.0).contains(&g.room.watch.power), "{}", g.room.watch.power);
    // Dead, and then the bill.
    g.say(1, ClientMsg::DevAction { kind: "die".into() });
    g.room.sim.players[1].bleedout = 0.0;
    g.quiet(0.2, none);
    g.said.clear();
    g.room.end_match(false);
    g.tick(none);
    let end = g.said.iter().find(|m| m["type"] == "MatchEnd").unwrap().clone();
    let line = |k: &str| end["bill"].as_array().unwrap().iter().find(|i| i["key"] == k).map(|i| (i["count"].as_u64().unwrap(), i["each"].as_u64().unwrap()));
    assert_eq!((line("ambulance"), line("friendly_fire"), line("props")), (Some((1, 8500)), Some((1, 350)), Some((1, 15))));
    assert_eq!(end["badge"], b);
    g.go();
    assert!(g.room.sim.players[1].badge != VoiceBadge::None && g.room.sim.players[0].badge == VoiceBadge::None);
}

#[test]
fn a_door_that_is_held() {
    let mut g = Game::new(2, Mode::Watch);
    let k = g.room.sim.breakables.iter().position(|b| b.kind == BreakableKind::Door && b.collider.is_some()).unwrap();
    let d = g.room.sim.data.breakables[k].clone();
    let (sx, sz) = (d.yaw.sin(), d.yaw.cos());
    let stand = |g: &mut Game, i: usize, o: f32| { g.put(i, d.p[0] + sx * 1.0 + sz * o, d.p[2] + sz * 1.0 - sx * o, 0.0); };
    let look = InputFrame { yaw: (-sx).atan2(-sz), ..Default::default() };
    let f = |both: bool| { let look = look.clone(); move |i: usize| InputFrame { revive: both || i == 0, ..look.clone() } };
    stand(&mut g, 0, -0.4);
    stand(&mut g, 1, 0.4);
    g.quiet(0.1, |_| look.clone());
    g.room.sim.hold.due = true;
    g.quiet(0.3, f(false));
    assert_eq!(g.events("door_hold").len(), 1);
    assert!(!g.room.sim.breakables[k].on, "one is not enough");
    g.quiet(0.2, f(true));
    assert!(g.room.sim.breakables[k].on && g.room.sim.hold.door.is_none(), "two are");
}

#[test]
fn nothing_goes_near_the_music() {
    let mut g = Game::new(2, Mode::Watch);
    let r = g.room.sim.radio.as_mut().unwrap();
    (r.p, r.plays) = (Vector::new(40.0, 0.0, 0.0), Some((0.0, 6.0)));
    g.put(0, 40.0, 0.5, 0.0);
    g.put(1, 41.0, 0.0, 0.0);
    let (pid, far) = (g.c[0].0, Vector::new(54.0, 0.0, 0.0));
    let id = g.room.enemies.spawn(&g.room.sim, EnemyKind::Crawler, far).unwrap();
    for t in 0..11 * TICK_HZ {
        g.room.enemies.hunt(&g.room.sim, id, pid, 20.0);
        g.tick(none);
        let Some(e) = g.room.enemies.get(id) else { panic!("gone") };
        let d = (e.pos.x - 40.0).hypot(e.pos.z);
        if t < 6 * TICK_HZ - 3 { assert!(d > SAFE_RADIUS - 0.2, "{d} at {t}"); } else if d < 6.0 { return; }
    }
    panic!("it never came");
}
