//! CS15: the six haunters, what silences them, the dead, the poles and the door of the room.
use std::sync::Arc;

use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::constants::*;
use horror_server::design::DESIGN;
use horror_server::enemies::haunt::{Haunts, archetype};
use horror_server::enemies::{EnemySystem, Hit};
use horror_server::locker;
use horror_server::maps;
use horror_server::protocol::*;
use horror_server::room::{JoinError, Room};
use horror_server::sim::Sim;
use horror_server::voices;
use rapier3d::prelude::*;
use tokio::sync::mpsc;

const HAUNTERS: [EnemyKind; 6] = [EnemyKind::Confessor, EnemyKind::Spindle, EnemyKind::Seamstress, EnemyKind::FrameSkip, EnemyKind::Hollow, EnemyKind::Warden];

/// A sim and its monsters without a room round them.
struct World {
    sim: Sim,
    en: EnemySystem,
    log: Vec<GameEvent>,
}
impl World {
    fn new(map: MapId, at: &[[f32; 2]]) -> World {
        let mut sim = Sim::new(Arc::new(maps::build(map, 7)));
        for (i, [x, z]) in at.iter().enumerate() {
            let y = sim.data.height_at(*x, *z) + 0.03;
            sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), i as u8, i as u8, ([*x, y, *z], 0.0));
        }
        let en = EnemySystem::new(&sim.data);
        World { sim, en, log: vec![] }
    }
    fn run(&mut self, sec: f32, f: impl Fn(usize) -> InputFrame) {
        for _ in 0..(sec * TICK_HZ as f32).round() as usize {
            for i in 0..self.sim.players.len() {
                let seq = self.sim.players[i].ack + 1;
                self.sim.players[i].queue.push_back(InputFrame { seq, ..f(i) });
            }
            self.sim.step(DT);
            self.en.tick(&mut self.sim, DT);
            locker::step(&mut self.sim, &self.en);
            self.log.append(&mut self.sim.events);
        }
    }
    fn spawn(&mut self, kind: EnemyKind, x: f32, z: f32) -> u32 {
        let y = self.sim.data.height_at(x, z);
        self.en.spawn(&self.sim, kind, Vector::new(x, y, z)).unwrap()
    }
    fn at(&self, id: u32) -> Vector {
        self.en.get(id).unwrap().pos
    }
    fn shoot(&mut self, id: u32, weapon: u8, head: bool) {
        let e = self.en.get(id).unwrap();
        let at = e.pos + Vector::Y * DESIGN.enemies[&e.kind].height * if head { 0.93 } else { 0.5 };
        self.sim.enemy_hits.push(Hit { id, by: 1, weapon, dmg: 20.0, at, dir: Vector::Z, knock: 0.5 });
        self.run(DT, |_| idle());
    }
    fn whats(&self, what: &str) -> usize {
        self.log.iter().filter(|e| matches!(e, GameEvent::Haunt { what: w, .. } if *w == what)).count()
    }
}
fn idle() -> InputFrame {
    InputFrame::default()
}

#[test]
fn a_match_has_two_or_three_of_them_and_never_two_that_stutter() {
    let mut sim = Sim::new(Arc::new(maps::build(MapId::Flat, 7)));
    let mut rare = 0;
    for _ in 0..400 {
        let h = Haunts::choose(&mut sim, false);
        assert!((2..=3).contains(&h.pool.len()));
        let mut kinds = h.pool.clone();
        kinds.sort();
        kinds.dedup();
        assert_eq!(kinds.len(), h.pool.len(), "{:?}", h.pool);
        rare += h.pool.contains(&ArchetypeId::FrameSkip) as u32;
        assert_eq!(h.mercy(), 0.5);
    }
    assert!((70..180).contains(&rare), "{rare} of 400");
    assert_eq!(DESIGN.enemies[&EnemyKind::Crawler].dmg, 0.0);
    assert!(HAUNTERS.iter().all(|k| archetype(*k).is_some() && DESIGN.enemies[k].cost == 0.0));
}

/// How many shots it takes, that it does not die of them, and how long it is gone.
#[test]
fn enough_shots_send_it_off_in_smoke_and_it_comes_back() {
    for (kind, weapon, head, shots) in [
        (EnemyKind::Confessor, 1, false, 4),
        (EnemyKind::Confessor, 1, true, 2),
        (EnemyKind::Confessor, 2, false, 14),
        (EnemyKind::Seamstress, 2, true, 7),
        (EnemyKind::Warden, 1, false, 14),
        (EnemyKind::Warden, 1, true, 2),
        (EnemyKind::FrameSkip, 1, false, 2),
    ] {
        let mut w = World::new(MapId::Flat, &[[0.0, -30.0]]);
        let id = w.spawn(kind, 0.0, 20.0);
        let mut n = 0;
        while w.whats("stagger") == 0 && n < 40 {
            w.shoot(id, weapon, head);
            n += 1;
        }
        assert_eq!(n, shots, "{kind:?} weapon {weapon}, head {head}");
        let hp = w.sim.players[0].hp;
        w.run(DESIGN.archetypes[&archetype(kind).unwrap()].recoil_sec + 0.1, |_| idle());
        assert_eq!((w.whats("vanish"), w.sim.players[0].hp), (1, hp));
        assert!(w.en.get(id).is_none() && w.en.away.len() == 1);
        let mut h = Haunts::default();
        let mut gone = 0.0;
        while w.en.away.len() == 1 && gone < 60.0 {
            h.tick(&mut w.sim, &mut w.en, true, DT);
            gone += DT;
        }
        assert!((19.5..32.0).contains(&gone), "{kind:?} was gone for {gone}");
    }
}

#[test]
fn they_are_with_you_before_the_first_minute_is_over() {
    for seed in 0..3 {
        let mut w = World::new(MapId::Pinefall, &[[-92.0, 84.0], [-90.0, 84.0]]);
        w.sim.rng = horror_server::world::Rng::new(seed);
        let mut h = Haunts::choose(&mut w.sim, false);
        let mut first = None;
        for t in 0..60 * TICK_HZ {
            w.run(DT, |_| idle());
            h.tick(&mut w.sim, &mut w.en, true, DT);
            assert!(t > 24 * TICK_HZ || !w.en.list.iter().any(|e| e.is_haunter()), "too early");
            first = first.or(w.en.list.iter().any(|e| e.is_haunter()).then_some(t));
        }
        assert!(first.is_some_and(|t| t < 50 * TICK_HZ), "seed {seed}: {first:?}");
        assert!(w.sim.mercy < 0.51);
    }
}

#[test]
fn the_spindle_stands_still_in_the_light_and_runs_when_it_has_gone() {
    let mut w = World::new(MapId::Flat, &[[0.0, -10.0]]);
    let id = w.spawn(EnemyKind::Spindle, 0.0, 8.0);
    w.en.hunt(&w.sim, id, 1, 20.0);
    let lit = |_| InputFrame { flashlight: true, yaw: 0.0, pitch: 0.0, ..idle() };
    w.run(0.6, lit);
    let from = w.at(id);
    w.run(1.5, lit);
    assert!((w.at(id) - from).length() < 0.05, "it walked in the light");
    w.run(1.4, |_| InputFrame { yaw: 3.1, ..idle() });
    assert!((w.at(id) - from).length() > 2.5, "only {}", (w.at(id) - from).length());
}

#[test]
fn the_seamstress_is_blind_and_comes_to_what_it_hears() {
    let mut w = World::new(MapId::Flat, &[[0.0, 0.0]]);
    let id = w.spawn(EnemyKind::Seamstress, 0.0, 5.0);
    w.run(6.0, |_| InputFrame { crouch: true, flashlight: true, yaw: 0.0, ..idle() });
    assert_eq!(w.sim.players[0].hp, MAX_HP, "it found somebody who made no sound");
    // A slide being hammered.
    let mut near = f32::MAX;
    for t in 0..240 {
        w.sim.players[0].weapon = 1;
        w.sim.players[0].jammed = true;
        w.sim.players[0].clear_t = 0.1;
        w.run(DT, |_| InputFrame { weapon_slot: 2, clear_jam: t % 5 == 0, crouch: true, ..idle() });
        near = near.min((w.at(id) - w.sim.players[0].m.pos).length());
    }
    assert!(near < 2.2, "it never came nearer than {near}");
}

#[test]
fn the_hollow_walks_behind_you_until_you_look_too_long() {
    let mut w = World::new(MapId::Flat, &[[0.0, 0.0]]);
    let id = w.spawn(EnemyKind::Hollow, 0.0, -13.0);
    w.en.hunt(&w.sim, id, 1, 20.0);
    w.run(4.0, |_| idle());
    assert!(w.en.get(id).unwrap().haunt.masked);
    assert!((w.at(id) - w.sim.players[0].m.pos).length() > 8.0);
    let look = |_: usize| InputFrame { yaw: std::f32::consts::PI, ..idle() };
    w.run(1.0, look);
    assert!(w.en.get(id).unwrap().haunt.masked, "a glance is allowed");
    w.run(1.2, look);
    assert!(!w.en.get(id).unwrap().haunt.masked, "that was too long");
}

#[test]
fn a_locker_keeps_neither_the_spindle_nor_the_warden_out() {
    for (kind, breath, sec) in [(EnemyKind::Spindle, true, 2.5), (EnemyKind::Warden, false, BASH_SEC), (EnemyKind::Warden, true, 99.0)] {
        let mut w = World::new(MapId::Pinefall, &[[0.0, 0.0]]);
        let k = w.sim.data.interacts.iter().position(|t| t.kind == InteractKind::Locker).unwrap();
        let t = w.sim.data.interacts[k].clone();
        locker::enter(&mut w.sim, 0, k);
        assert_eq!(locker::snaps(&w.sim)[0].occupant, 1);
        w.run(0.2, |_| idle());
        let id = w.spawn(kind, t.p[0] + t.yaw.sin() * 1.2, t.p[2] + t.yaw.cos() * 1.2);
        let mut open = None;
        for n in 0..(5.0 * TICK_HZ as f32) as u32 {
            w.sim.players[0].breath = 0.0;
            w.run(DT, |_| InputFrame { hold: breath, ..idle() });
            if w.sim.players[0].locker == 0 {
                open = Some(n as f32 * DT);
                break;
            }
        }
        assert!(w.en.get(id).is_some());
        match open {
            Some(t) => assert!((t - sec).abs() < 1.0, "{kind:?} after {t}, breath {breath}"),
            None => assert!(sec > 5.0, "{kind:?} never got in"),
        }
        if open.is_some() {
            assert!(locker::snaps(&w.sim).iter().any(|h| h.forced && h.open == 1.0));
        }
    }
}

// ---------- in a room ----------

struct Bot {
    pid: u32,
    rx: mpsc::Receiver<Utf8Bytes>,
}
fn join(room: &mut Room, n: usize) -> Result<Bot, JoinError> {
    let (tx, rx) = mpsc::channel(4096);
    room.join(Identity { auth_id: format!("secret-{n}"), name: format!("P{n}") }, n as u64 + 1, tx).map(|pid| Bot { pid, rx })
}
fn game(n: usize, mode: Mode) -> (Room, Vec<Bot>) {
    let mut room = Room::new("TEST".into(), 7, true);
    let bots = (0..n).map(|i| join(&mut room, i).unwrap()).collect();
    room.mode = mode;
    room.start_match();
    (room, bots)
}
fn ticks(room: &mut Room, sec: f32) {
    for _ in 0..(sec * TICK_HZ as f32) as usize {
        room.tick();
    }
}
fn texts(b: &mut Bot) -> Vec<String> {
    std::iter::from_fn(|| b.rx.try_recv().ok()).map(|t| t.to_string()).collect()
}

/// S2 and Dead Air: whatever the dead say, and wherever it comes out, nothing hears it.
#[test]
fn the_dead_are_never_heard_not_even_out_of_a_monster() {
    let (mut room, mut c) = game(3, Mode::Story1);
    (room.director.on, room.storm.on) = (false, false);
    room.handle(c[1].pid, 2, ClientMsg::DevAction { kind: "die".into() });
    room.tick();
    assert!(room.sim.players[1].dead);
    let at = room.sim.players[0].m.pos;
    let id = room.enemies.spawn(&room.sim, EnemyKind::Brute, at + Vector::new(0.0, 0.0, 14.0)).unwrap();
    room.enemies.hijack_now(c[1].pid);
    let before = room.sim.noise.recent().filter(|n| n.source == c[1].pid).count();
    for _ in 0..90 {
        room.sim.players.iter_mut().for_each(|p| p.hp = MAX_HP);
        room.handle(c[1].pid, 2, ClientMsg::VoiceLevel { level: 255 });
        room.tick();
        assert_eq!(room.sim.noise.recent().filter(|n| n.source == c[1].pid || n.kind == horror_server::noise::NoiseKind::Voice).count(), before);
    }
    assert_eq!(room.sim.players[1].haunts, id);
    assert!(texts(&mut c[1]).iter().any(|t| t.contains("dead_air")));
}

#[test]
fn the_dead_may_touch_a_lamp_every_twenty_seconds() {
    let (mut room, c) = game(2, Mode::Story1);
    (room.director.on, room.storm.on) = (false, false);
    assert!(!voices::lamp_ping(&mut room.sim, 1, c[0].pid), "the living have hands");
    room.handle(c[1].pid, 2, ClientMsg::DevAction { kind: "die".into() });
    room.tick();
    let noises = room.sim.noise.recent().count();
    assert!(voices::lamp_ping(&mut room.sim, 1, c[0].pid));
    let GameEvent::LampFlicker { target, p, seconds, .. } = room.sim.events.last().unwrap().clone() else { panic!() };
    let at = room.sim.players[0].m.pos;
    assert!(target == c[0].pid && seconds == LAMP_PING_SEC && (Vector::from(p) - at).length() < 11.0);
    assert_eq!(room.sim.noise.recent().count(), noises);
    ticks(&mut room, LAMP_PING_CD - 1.0);
    assert!(!voices::lamp_ping(&mut room.sim, 1, c[0].pid), "too soon");
    ticks(&mut room, 1.2);
    assert!(!voices::lamp_ping(&mut room.sim, 1, c[1].pid), "nobody pings the dead");
    assert!(voices::lamp_ping(&mut room.sim, 1, c[0].pid));
}

#[test]
fn scares_leave_half_a_minute_of_peace_and_do_no_harm() {
    let (mut room, mut c) = game(2, Mode::Story1);
    let mut last = [0u64; 2];
    let (mut n, pids) = (0, [c[0].pid, c[1].pid]);
    for _ in 0..(400 * TICK_HZ) {
        room.enemies.clear();
        room.sim.players.iter_mut().for_each(|p| p.hp = MAX_HP);
        room.tick();
        for t in texts(&mut c[0]).iter().filter(|t| t.contains("scare_cue")) {
            let v: serde_json::Value = serde_json::from_str(t).unwrap();
            for e in v["list"].as_array().unwrap().iter().filter(|e| e["kind"] == "scare_cue") {
                assert_eq!(e["non_lethal"], true);
                let k = pids.iter().position(|p| e["target"] == *p).unwrap();
                assert!(room.clock - last[k] >= 35 * TICK_HZ as u64 - 2, "{} ticks", room.clock - last[k]);
                last[k] = room.clock;
                n += 1;
            }
        }
        texts(&mut c[1]);
    }
    assert!((6..=22).contains(&n), "{n} scares in 400 s for two");
}

#[test]
fn six_poles_watch_the_foot_of_the_hill() {
    let (mut room, mut c) = game(2, Mode::Survival);
    (room.director.on, room.storm.on) = (false, false);
    let cams = room.sim.data.cameras.clone();
    assert_eq!(cams.len(), 6);
    let pid = c[0].pid;
    // The light only from the desk, and only every twenty seconds.
    room.handle(pid, 1, ClientMsg::Floodlight { cam: 1 });
    assert_eq!(room.perimeter.snap(&room.sim)[0].flood, 0.0);
    room.handle(pid, 1, ClientMsg::DevAction { kind: "console".into() });
    room.handle(pid, 1, ClientMsg::Floodlight { cam: 1 });
    assert_eq!(room.perimeter.snap(&room.sim)[0].flood, FLOOD_SEC);
    ticks(&mut room, 10.0);
    room.handle(pid, 1, ClientMsg::Floodlight { cam: 1 });
    assert_eq!(room.perimeter.snap(&room.sim)[0].flood, 0.0);
    // What walks into the picture is told, and what is big enough breaks it.
    let foot = |k: usize, d: f32| {
        let (x, z) = (cams[k].p[0] + cams[k].yaw.sin() * d, cams[k].p[2] + cams[k].yaw.cos() * d);
        Vector::new(x, room.sim.data.height_at(x, z), z)
    };
    let (seen, near) = (foot(2, 8.0), foot(2, 1.6));
    room.enemies.spawn(&room.sim, EnemyKind::Crawler, seen).unwrap();
    ticks(&mut room, 0.4);
    assert!(room.perimeter.snap(&room.sim)[2].alert > 0.0);
    room.enemies.clear();
    room.enemies.spawn(&room.sim, EnemyKind::Brute, near).unwrap();
    ticks(&mut room, 2.6);
    assert_eq!(room.perimeter.broken().collect::<Vec<_>>(), [2]);
    room.enemies.clear();
    // Three seconds of F, in one go.
    let (x, z) = (cams[2].p[0] + 0.9, cams[2].p[2]);
    let y = room.sim.data.height_at(x, z) + 0.03;
    room.sim.teleport(0, ([x, y, z], 0.0));
    for t in 0..(3.2 * TICK_HZ as f32) as u32 {
        assert!(t < 85 || t > 88 || room.perimeter.broken().count() == 1);
        room.handle(pid, 1, ClientMsg::InputFrame(InputFrame { seq: 1000 + t, revive: true, yaw: -1.57, ..idle() }));
        room.tick();
    }
    assert_eq!(room.perimeter.broken().count(), 0);
    let log = texts(&mut c[1]).join("\n");
    for what in ["motion", "smash", "fixed", "flood", "\"beacons\"", "NORTH BRIDGE"] {
        assert!(log.contains(what), "{what}");
    }
}

#[test]
fn every_goal_has_a_short_name_and_a_place() {
    for mode in [Mode::Story1, Mode::Story2, Mode::Survival] {
        let (mut room, mut c) = game(2, mode);
        if mode == Mode::Story1 {
            room.start_on(MapId::Pinefall);
        }
        (room.director.on, room.storm.on) = (false, false);
        ticks(&mut room, 1.5);
        let log = texts(&mut c[0]);
        let v: serde_json::Value = log.iter().filter(|t| t.contains("\"beacons\"")).map(|t| serde_json::from_str(t).unwrap()).next_back().unwrap();
        let list = v["match"]["beacons"].as_array().unwrap();
        assert!(!list.is_empty(), "{mode:?}");
        for b in list {
            let label = b["label"].as_str().unwrap();
            assert!((2..=4).contains(&label.split(' ').count()) && label == label.to_uppercase(), "{label}");
        }
    }
}

#[test]
fn the_host_may_show_somebody_out_and_keep_them_out() {
    let (mut room, mut c) = game(3, Mode::Story1);
    room.handle(c[1].pid, 2, ClientMsg::HostMod { id: c[2].pid, block: true });
    assert_eq!(room.connected(), 3, "only the host");
    room.handle(c[0].pid, 1, ClientMsg::HostMod { id: c[0].pid, block: true });
    assert_eq!(room.connected(), 3, "never themselves");
    room.handle(c[0].pid, 1, ClientMsg::HostMod { id: c[1].pid, block: false });
    assert!(texts(&mut c[1]).last().unwrap().contains("\"kicked\""));
    assert!(join(&mut room, 1).is_ok(), "asked to leave, not forbidden to come");
    room.handle(c[0].pid, 1, ClientMsg::HostMod { id: c[2].pid, block: true });
    assert!(texts(&mut c[2]).last().unwrap().contains("\"blocked\""));
    assert_eq!(join(&mut room, 2).err(), Some(JoinError::Blocked));
    room.tick();
    let all = texts(&mut c[0]);
    let out = all.iter().find_map(|t| t.find("secret-1").or(t.find("secret-2")).map(|k| t[k.saturating_sub(60)..(k + 20).min(t.len())].to_owned()));
    assert_eq!(out, None, "a login secret went out");
}
