//! CS19 acceptance: the forest keeps a tape. Takes come from noise, only numbers travel, and an echo is also a noise that drives
//! hosts to its place without telling them who made it.
use std::sync::Arc;

use horror_server::constants::*;
use horror_server::enemies::EnemySystem;
use horror_server::maps;
use horror_server::noise::{NoiseEvent, NoiseKind};
use horror_server::protocol::*;
use horror_server::sim::Sim;
use horror_server::tape::{self, LENGTH};
use horror_server::toys;
use horror_server::tune::{self, T};
use horror_server::uncanny::Wireless;
use rapier3d::prelude::Vector;

struct World {
    sim: Sim,
    en: EnemySystem,
    log: Vec<GameEvent>,
}

impl World {
    fn new(map: MapId, seed: u32, at: &[[f32; 2]]) -> Self {
        let data = Arc::new(maps::build(map, seed));
        let (mut sim, en) = (Sim::new(data.clone()), EnemySystem::new(&data));
        for (i, [x, z]) in at.iter().enumerate() {
            let y = data.height_at(*x, *z);
            sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), (i + 2) as u8, i as u8, ([*x, y, *z], 0.0));
            sim.players[i].connected = true;
            sim.players[i].refill();
        }
        sim.phys.step();
        World { sim, en, log: vec![] }
    }
    fn step(&mut self, f: impl Fn(usize) -> InputFrame) {
        for i in 0..self.sim.players.len() {
            let seq = self.sim.players[i].ack + 1;
            self.sim.players[i].queue.push_back(InputFrame { seq, ..f(i) });
        }
        self.sim.step(DT);
        self.en.tick(&mut self.sim, DT);
        toys::step(&mut self.sim, &mut self.en, DT);
        tape::step(&mut self.sim, &self.en, DT);
        self.log.append(&mut self.sim.events);
    }
    fn tick(&mut self) {
        self.step(|_| InputFrame::default());
    }
    fn run(&mut self, sec: f32) {
        for _ in 0..(sec * TICK_HZ as f32).round() as usize {
            self.tick();
        }
    }
    /// A sound made now is heard on the coming tick.
    fn noise(&mut self, kind: NoiseKind, source: u32, pos: [f32; 3], radius: f32) {
        let tick = self.sim.tick + 1;
        self.sim.noise.push(NoiseEvent { tick, kind, source, pos, radius });
    }
    fn echoes(&self) -> Vec<(u32, TakeKind, u32, [f32; 3])> {
        self.log.iter().filter_map(|e| match e {
            GameEvent::Echo { id, take, by, p, .. } => Some((*id, *take, *by, *p)),
            _ => None,
        }).collect()
    }
    fn screams(&self) -> Vec<(u32, u32)> {
        self.log.iter().filter_map(|e| match e {
            GameEvent::Scream { by, seed } => Some((*by, *seed)),
            _ => None,
        }).collect()
    }
}

#[test]
fn a_scream_is_heard_recorded_and_the_events_are_only_numbers() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    w.tick();
    let pid = w.sim.players[0].pid;
    tape::scream(&mut w.sim, 0);
    w.tick();
    let s = w.screams();
    assert_eq!(s.len(), 1);
    assert_eq!(s[0].0, pid);
    // Heard further than any microphone, by that player, as a voice.
    assert!(w.sim.noise.recent().any(|n| n.kind == NoiseKind::Voice && n.source == pid && (n.radius - tune::get(T::TapeScream)).abs() < 0.01));
    let t = w.sim.tape.takes.back().expect("no take");
    assert_eq!((t.kind, t.by, t.weapon), (TakeKind::Scream, pid, 0));
    // Only numbers and the two enum words leave the server.
    let scream = serde_json::to_value(&GameEvent::Scream { by: pid, seed: 99 }).unwrap();
    let obj = scream.as_object().unwrap();
    let keys: Vec<&str> = obj.keys().map(|s| s.as_str()).collect();
    assert_eq!(keys, ["by", "kind", "seed"]);
    assert!(obj["by"].is_u64() && obj["seed"].is_u64() && obj["kind"] == "scream");
    let echo = serde_json::to_value(&GameEvent::Echo { id: 0, take: TakeKind::Voice, by: pid, char_id: 2, weapon: 1, p: [1.0, 2.0, 3.0], seed: 5 }).unwrap();
    let obj = echo.as_object().unwrap();
    let mut keys: Vec<&str> = obj.keys().map(|s| s.as_str()).collect();
    keys.sort();
    assert_eq!(keys, ["by", "char_id", "id", "kind", "p", "seed", "take", "weapon"]);
    for (k, v) in obj {
        if k == "kind" || k == "take" {
            let word = v.as_str().unwrap();
            assert!(matches!(word, "echo" | "shot" | "scream" | "voice"), "{k} = {word}");
        } else {
            assert!(v.is_number() || v.as_array().is_some_and(|a| a.iter().all(|n| n.is_number())), "{k} = {v}");
        }
    }
}

#[test]
fn takes_come_from_the_noise_bus_and_the_ring_keeps_thirty_two() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    w.tick();
    let pid = w.sim.players[0].pid;
    w.noise(NoiseKind::Gunshot, pid, [0.0, 1.5, 0.0], 70.0);
    w.tick();
    let t = *w.sim.tape.takes.back().unwrap();
    assert_eq!((t.kind, t.by, t.weapon, t.char_id), (TakeKind::Shot, pid, 1, 2));
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    let t = *w.sim.tape.takes.back().unwrap();
    assert_eq!((t.kind, t.by, t.weapon), (TakeKind::Voice, pid, 0));
    for _ in 0..40 {
        w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
        w.tick();
    }
    assert_eq!(w.sim.tape.takes.len(), LENGTH);
    assert!(w.sim.tape.takes.iter().all(|t| t.tick > 10));
}

#[test]
fn an_echo_never_comes_in_the_first_minute_and_waits_a_quiet_spell_after() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let id = w.en.spawn(&w.sim, EnemyKind::Mimic, Vector::new(80.0, 0.0, -80.0)).unwrap();
    w.tick();
    let pid = w.sim.players[0].pid;
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    assert!(w.sim.tape.takes.iter().any(|t| t.kind == TakeKind::Voice));
    while w.sim.tick < (60.0 * TICK_HZ as f32) as u64 - 1 {
        w.tick();
    }
    assert!(w.echoes().is_empty(), "echoed in the first minute");
    w.tick();
    let e = w.echoes();
    assert_eq!(e.len(), 1, "nothing played at the minute mark");
    assert_eq!((e[0].0, e[0].1, e[0].2), (id, TakeKind::Voice, pid));
    assert!(w.sim.tape.quiet > tune::get(T::TapeQuiet) - 0.1);
    w.run(tune::get(T::TapeQuiet) - 1.0);
    assert_eq!(w.echoes().len(), 1, "two echoes inside the quiet spell");
    // Never like clockwork: up to 2.4 times that.
    w.run(tune::get(T::TapeQuiet) * 1.4 + 1.5);
    assert!(w.echoes().len() >= 2, "the forest went quiet for good");
}

#[test]
fn nobody_hears_their_own_recent_voice_but_an_older_one_comes_back() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    w.en.spawn(&w.sim, EnemyKind::Mimic, Vector::new(80.0, 0.0, -80.0));
    w.tick();
    let pid = w.sim.players[0].pid;
    w.run(44.0);
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    let made = w.sim.tick;
    // Past the first minute, the take is still younger than twenty seconds.
    while w.sim.tick < (60.0 * TICK_HZ as f32) as u64 + 10 {
        w.tick();
    }
    assert!(w.echoes().is_empty(), "played back inside 20 s");
    let mut at = 0;
    while w.echoes().is_empty() && at < 10 * TICK_HZ {
        w.tick();
        at += 1;
    }
    assert_eq!(w.echoes().len(), 1);
    assert!((w.sim.tick - made) as f32 / TICK_HZ as f32 >= 19.9, "after {} s", (w.sim.tick - made) as f32 / TICK_HZ as f32);
}

#[test]
fn only_a_voice_out_of_sight_is_worn_by_a_mimic_or_hollow() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0], [0.0, 4.0]]);
    let a = w.sim.players[0].pid;
    w.en.spawn(&w.sim, EnemyKind::Hollow, Vector::new(80.0, 0.0, -80.0));
    // They face each other: the voice is in plain sight.
    let face = |i: usize| InputFrame { yaw: if i == 0 { 0.0 } else { std::f32::consts::PI }, ..Default::default() };
    w.step(face);
    w.noise(NoiseKind::Voice, a, [0.0, 1.5, 0.0], 25.0);
    w.step(face);
    assert!(w.sim.tape.takes.iter().any(|t| t.by == a && t.kind == TakeKind::Voice));
    while w.sim.tick < (61.0 * TICK_HZ as f32) as u64 {
        w.step(face);
    }
    assert!(w.echoes().is_empty(), "a voice in plain sight was played back");
    // Look away: now it is out of sight, and the woods say it.
    let away = |_: usize| InputFrame::default();
    w.step(away);
    let e = w.echoes();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].1, TakeKind::Voice);
    assert_eq!(e[0].2, a);
}

#[test]
fn an_echo_comes_only_from_a_mimic_hollow_the_radio_or_the_widowmaker() {
    // Nobody to wear it: silence even at the minute mark.
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    w.tick();
    let pid = w.sim.players[0].pid;
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    while w.sim.tick < (62.0 * TICK_HZ as f32) as u64 {
        w.tick();
    }
    assert!(w.echoes().is_empty());
    // Now a Mimic: it answers.
    let id = w.en.spawn(&w.sim, EnemyKind::Mimic, Vector::new(30.0, 0.0, -30.0)).unwrap();
    w.tick();
    let e = w.echoes();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].0, id);

    // The parish radio, from its own place.
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    w.tick();
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    w.sim.radio = Some(Wireless { p: Vector::new(5.0, 1.0, 5.0), plays: Some((0.0, 60.0)) });
    while w.sim.tick < (61.0 * TICK_HZ as f32) as u64 + 2 {
        w.tick();
    }
    let e = w.echoes();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].0, 0);
    assert!((Vector::from(e[0].3) - Vector::new(5.0, 1.0, 5.0)).length() < 0.01);

    // The Widowmaker keeps what it heard too.
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    w.tick();
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    let id = w.en.spawn(&w.sim, EnemyKind::Widowmaker, Vector::new(18.0, 0.0, -18.0)).unwrap();
    while w.sim.tick < (61.0 * TICK_HZ as f32) as u64 + 2 {
        w.tick();
    }
    let e = w.echoes();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].0, id);
}

#[test]
fn an_echo_is_a_noise_with_nobody_behind_it_and_hosts_come_to_its_place() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let pid = w.sim.players[0].pid;
    w.tick();
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    // Most of the minute passes quietly; the host comes in just before the echo.
    w.run(58.0);
    let host = w.en.spawn(&w.sim, EnemyKind::Shrieker, Vector::new(0.0, 0.0, -25.0)).unwrap();
    let at = Vector::new(0.0, 1.0, -10.0);
    w.sim.radio = Some(Wireless { p: at, plays: Some((0.0, 60.0)) });
    while w.echoes().is_empty() && w.sim.tick < (62.0 * TICK_HZ as f32) as u64 {
        w.tick();
    }
    let e = w.echoes();
    assert_eq!(e.len(), 1);
    // The echo is also a noise with source 0 at its place.
    assert!(w.sim.noise.recent().any(|n| n.kind == NoiseKind::Voice && n.source == 0 && (Vector::from(n.pos) - at).length() < 0.2));
    let before = {
        let h = w.en.get(host).unwrap();
        assert_eq!(h.target, 0, "it learnt whose shot it was");
        (h.pos.x - at.x).hypot(h.pos.z - at.z)
    };
    for _ in 0..45 {
        w.sim.players[0].hp = MAX_HP;
        w.tick();
    }
    let h = w.en.get(host).unwrap();
    let after = (h.pos.x - at.x).hypot(h.pos.z - at.z);
    assert_eq!(h.target, 0, "it learnt a name from a noise with nobody behind it");
    assert!(after < before - 0.8, "the host did not come to the echo: {before} to {after}");
}

#[test]
fn a_mimic_plays_a_take_from_where_it_waits_not_from_where_it_is() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let pid = w.sim.players[0].pid;
    let id = w.en.spawn(&w.sim, EnemyKind::Mimic, Vector::new(20.0, 0.0, -20.0)).unwrap();
    w.tick();
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    while w.sim.tick < (60.0 * TICK_HZ as f32) as u64 - 1 {
        w.tick();
    }
    let wait = w.en.get(id).unwrap().react.wait_at;
    let moved = w.en.list.iter_mut().find(|e| e.id == id).unwrap();
    moved.pos = wait + Vector::new(7.0, 0.0, 0.0);
    moved.state = EnemyState::Chase;
    w.tick();
    let e = w.echoes();
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].0, id);
    assert!((Vector::from(e[0].3) - wait).length() < 0.2, "echo came from the body instead of where it waits");
}

#[test]
fn a_mimic_answers_a_shot_later_without_moving_for_the_sound() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let id = w.en.spawn(&w.sim, EnemyKind::Mimic, Vector::new(0.0, 0.0, -12.0)).unwrap();
    w.tick();
    let start = w.en.get(id).unwrap().pos;
    // Fire the rifle away from it, to the north.
    w.step(|_| InputFrame { weapon_slot: 1, fire: true, ..Default::default() });
    for _ in 0..10 {
        w.step(|_| InputFrame { weapon_slot: 1, ..Default::default() });
    }
    let h = w.en.get(id).unwrap();
    assert_eq!(h.target, 0, "the Mimic moved for the noise: target {}", h.target);
    assert!((h.pos - start).length() < 0.05, "the Mimic moved for the noise");
    let a = h.react.answer;
    assert!(a > 18.0 && a <= 50.0, "answer due in {a} s");
    assert!(w.echoes().is_empty());
    while w.sim.tick < (62.0 * TICK_HZ as f32) as u64 {
        w.step(|_| InputFrame::default());
    }
    let e = w.echoes();
    assert_eq!(e.len(), 1, "no answer came out of the woods");
    assert_eq!((e[0].0, e[0].1), (id, TakeKind::Shot));
}

#[test]
fn due_plays_the_next_echo_at_once_but_waits_for_a_take() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let id = w.en.spawn(&w.sim, EnemyKind::Mimic, Vector::new(30.0, 0.0, -30.0)).unwrap();
    w.tick();
    w.sim.tape.due();
    w.run(2.0);
    assert!(w.echoes().is_empty(), "nothing has been taken yet");
    let pid = w.sim.players[0].pid;
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    w.tick();
    let e = w.echoes();
    assert_eq!(e.len(), 1, "due did not play at once");
    assert_eq!(e[0].0, id);
    assert!(w.sim.tick < 5 * TICK_HZ as u64, "it waited for the minute mark");
    assert!(w.sim.tape.quiet > tune::get(T::TapeQuiet) - 0.1);
}
