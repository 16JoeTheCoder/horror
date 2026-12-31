//! CS19 acceptance: torch signals. Two quick presses say "here"; companions answer; once the wood has learnt them,
//! something out between the trees answers with one blink too many.
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard};
use std::time::Instant;

use horror_server::constants::*;
use horror_server::enemies::{EnemySystem, huntable};
use horror_server::maps;
use horror_server::protocol::*;
use horror_server::signal::Signals;
use horror_server::sim::Sim;
use horror_server::tune::{self, T};
use rapier3d::prelude::Vector;

static SERIAL: Mutex<()> = Mutex::new(());

/// The tuning values are one process; keep the signal tests in a line and hand them back as they were.
struct Turn(#[allow(dead_code)] MutexGuard<'static, ()>);
impl Turn {
    fn new() -> Self {
        Turn(SERIAL.lock().unwrap_or_else(|e| e.into_inner()))
    }
    fn put(&self, list: &[(&str, f32)]) {
        tune::set(&list.iter().map(|(k, v)| (k.to_string(), *v)).collect::<BTreeMap<_, _>>(), false).unwrap();
    }
}
impl Drop for Turn {
    fn drop(&mut self) {
        tune::set(&BTreeMap::new(), true).unwrap();
    }
}

struct World {
    sim: Sim,
    en: EnemySystem,
    sig: Signals,
    log: Vec<GameEvent>,
}

impl World {
    fn new(map: MapId, seed: u32, at: &[[f32; 2]]) -> Self {
        let data = std::sync::Arc::new(maps::build(map, seed));
        let (mut sim, en) = (Sim::new(data.clone()), EnemySystem::new(&data));
        for (i, [x, z]) in at.iter().enumerate() {
            let y = data.height_at(*x, *z) + 0.03;
            sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), i as u8, i as u8, ([*x, y, *z], 0.0));
            sim.players[i].connected = true;
            sim.players[i].refill();
        }
        sim.phys.step();
        World { sim, en, sig: Signals::default(), log: vec![] }
    }
    fn step(&mut self, haunted: bool, f: impl Fn(usize) -> InputFrame) {
        for i in 0..self.sim.players.len() {
            let seq = self.sim.players[i].ack + 1;
            self.sim.players[i].queue.push_back(InputFrame { seq, ..f(i) });
        }
        self.sim.step(DT);
        self.en.tick(&mut self.sim, DT);
        self.sig.tick(&mut self.sim, &mut self.en, haunted, DT);
        self.log.append(&mut self.sim.events);
    }
    fn quiet(&mut self, ticks: usize, haunted: bool, lights: &[bool]) {
        for _ in 0..ticks {
            self.step(haunted, |i| InputFrame { flashlight: lights[i], ..Default::default() });
        }
    }
    fn blinks(&self, by: Option<u32>) -> Vec<(u32, u8, [f32; 3])> {
        self.log.iter().filter_map(|e| match e {
            GameEvent::Blink { by: b, n, p } if by.is_none_or(|w| w == *b) => Some((*b, *n, *p)),
            _ => None,
        }).collect()
    }
}

#[test]
fn one_press_is_no_signal_and_two_are() {
    let _t = Turn::new();
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let mut lights = vec![false];
    w.quiet(3, false, &lights);
    // One press: the light goes on and stays on.
    lights[0] = true;
    w.quiet(30, false, &lights);
    assert!(w.blinks(None).is_empty(), "one press was a signal");
    // Two quick presses: on, then off within 0.6 s. The second flip is the signal.
    lights[0] = false;
    w.quiet(4, false, &lights);
    lights[0] = true;
    w.quiet(12, false, &lights);
    let b = w.blinks(Some(1));
    assert_eq!(b.len(), 1, "{b:?}");
    assert_eq!(b[0].1, 2);
    let eye = w.sim.players[0].eye();
    assert!((Vector::from(b[0].2) - eye).length() < 0.05);
    // A second signal too soon is nothing; after 1.5 s it is one again.
    lights[0] = false;
    w.quiet(4, false, &lights);
    lights[0] = true;
    w.quiet(12, false, &lights);
    assert_eq!(w.blinks(Some(1)).len(), 1, "signalled again inside 1.5 s");
    w.quiet(25, false, &lights);
    lights[0] = false;
    w.quiet(4, false, &lights);
    lights[0] = true;
    w.quiet(6, false, &lights);
    assert_eq!(w.blinks(Some(1)).len(), 2);
    // A faulty torch and a flat battery do not signal.
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let mut lights = vec![false];
    w.quiet(3, false, &lights);
    w.sim.players[0].torch.break_for(TorchFault::Dim, 10.0);
    lights[0] = true;
    w.quiet(4, false, &lights);
    lights[0] = false;
    w.quiet(12, false, &lights);
    assert!(w.blinks(None).is_empty(), "a faulty torch signalled");
    w.sim.players[0].torch.break_for(TorchFault::None, 0.0);
    w.sim.players[0].torch.charge = 0.0;
    lights[0] = true;
    w.quiet(4, false, &lights);
    lights[0] = false;
    w.quiet(12, false, &lights);
    assert!(w.blinks(None).is_empty(), "a flat torch signalled");
}

#[test]
fn companions_answer_within_1_7_seconds_and_their_light_ends_as_it_was() {
    let _t = Turn::new();
    // One person, a companion beside them (heard within 12 m), one across the open yard within 40 m, one too far.
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0], [8.0, 0.0], [30.0, 0.0], [70.0, 0.0]]);
    for i in 1..4 {
        w.sim.players[i].bot = true;
    }
    // Their own mind: bot 1 and 2 want the light on, bot 3 wants it off.
    let mut lights = vec![false, true, true, false];
    w.quiet(3, false, &lights);
    lights[0] = true;
    w.quiet(4, false, &lights);
    lights[0] = false;
    let answer_from = w.sim.tick;
    let mut seen_off = [false; 4];
    for _ in 0..60 {
        w.quiet(1, false, &lights);
        for i in 1..4 {
            if !w.sim.players[i].light {
                seen_off[i] = true;
            }
        }
        if w.blinks(Some(2)).len() == 1 && w.blinks(Some(3)).len() == 1 {
            break;
        }
    }
    assert!(seen_off[1], "the near companion never went dark");
    let (b2, b3, b4) = (w.blinks(Some(2)), w.blinks(Some(3)), w.blinks(Some(4)));
    assert_eq!((b2.len(), b3.len(), b4.len()), (1, 1, 0), "near/clear/far: {:?} {:?} {:?}", b2.len(), b3.len(), b4.len());
    assert!((b2[0].0, b2[0].1) == (2, 2) && (b3[0].0, b3[0].1) == (3, 2));
    let waited = (w.sim.tick - answer_from) as f32 * DT;
    assert!(waited <= 1.7, "answer took {waited} s");
    // Let the twice-off-and-on finish, then each torch is back to what its own input wanted.
    w.quiet(45, false, &lights);
    assert!(w.sim.players[1].light && w.sim.players[2].light, "a companion's torch was left off: {} {}", w.sim.players[1].light, w.sim.players[2].light);
    assert!(!w.sim.players[3].light);
    // The wire says no more than a blink.
    let real = serde_json::to_value(&GameEvent::Blink { by: 1, n: 2, p: [0.0; 3] }).unwrap();
    let comp = serde_json::to_value(&GameEvent::Blink { by: 2, n: 2, p: [0.0; 3] }).unwrap();
    let false_one = serde_json::to_value(&GameEvent::Blink { by: 0, n: 3, p: [0.0; 3] }).unwrap();
    assert_eq!(real.as_object().unwrap().keys().collect::<Vec<_>>(), comp.as_object().unwrap().keys().collect::<Vec<_>>());
    assert_eq!(real.as_object().unwrap().keys().collect::<Vec<_>>(), false_one.as_object().unwrap().keys().collect::<Vec<_>>());
}

#[test]
fn no_false_answer_before_blink_learn() {
    let _t = Turn::new();
    // With a high learning count, plenty of signals and no answer from nobody.
    _t.put(&[("blink.learn", 50.0), ("blink.gap", 5.0)]);
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0], [4.0, 0.0]]);
    let mut lights = vec![false, false];
    w.quiet(3, true, &lights);
    for _ in 0..12 {
        lights[0] = true;
        w.quiet(3, true, &lights);
        lights[0] = false;
        w.quiet(60, true, &lights);
    }
    assert!(w.blinks(Some(0)).is_empty(), "a false answer before BlinkLearn: {:?}", w.blinks(Some(0)));
    assert!(w.blinks(Some(1)).len() >= 12);
}

#[test]
fn after_learning_the_woods_answer_where_it_can_be_seen_and_not_too_often() {
    let _t = Turn::new();
    _t.put(&[("blink.learn", 3.0), ("blink.gap", 5.0)]);
    let mut total = 0usize;
    for seed in 1..=6u32 {
        let mut w = World::new(MapId::Pinefall, seed, &[[-86.0, 80.0], [-88.0, 80.0]]);
        let mut lights = vec![false, false];
        w.quiet(3, true, &lights);
        let mut signals = 0u32;
        let mut false_times: Vec<f32> = vec![];
        let mut last_signal_time = 0.0f32;
        // A signal every 4 s for a minute, plenty of chances after the third.
        for cycle in 0..15 {
            for step in 0..(4.0 * TICK_HZ as f32) as usize {
                lights[0] = step < 3;
                let before = w.log.len();
                w.step(true, |i| InputFrame { flashlight: lights[i], ..Default::default() });
                let now = w.sim.tick as f32 * DT;
                for e in &w.log[before..] {
                    match e {
                        GameEvent::Blink { by: 1, .. } => {
                            signals += 1;
                            last_signal_time = now;
                        }
                        GameEvent::Blink { by: 0, n, p } => {
                            assert_eq!(*n, 3);
                            assert!(signals as f32 >= tune::get(T::BlinkLearn), "seed {seed} cycle {cycle}: answered before it learnt ({signals})");
                            assert!(false_times.last().is_none_or(|&t| now - t >= tune::get(T::BlinkGap)), "seed {seed}: twice inside BlinkGap");
                            let delay = now - last_signal_time;
                            assert!((1.8 - 0.001..=3.5 + 0.05).contains(&delay), "seed {seed}: answered {delay} s after the signal");
                            // Check every rule of the place itself, on the tick it comes.
                            let signaller = w.sim.players[0].clone();
                            let at = Vector::from(*p);
                            let flat = (at.x - signaller.m.pos.x).hypot(at.z - signaller.m.pos.z);
                            assert!((22.0..=42.0).contains(&flat), "seed {seed}: {flat} m away");
                            assert!((at.y - (w.sim.data.height_at(at.x, at.z) + 1.4)).abs() < 0.02, "seed {seed}: height {at:?}");
                            assert!(w.en.sight(signaller.eye(), at, &w.sim), "seed {seed}: not visible from the signaller");
                            for q in &w.sim.players {
                                assert!((q.m.pos - at).x.hypot((q.m.pos - at).z) >= 15.0, "seed {seed}: a player is within 15 m");
                            }
                            if !w.sim.data.indoors_at(signaller.m.pos.x, signaller.m.pos.z) {
                                assert!(!w.sim.data.indoors_at(at.x, at.z), "seed {seed}: indoors while the signaller is out");
                            }
                            assert!(w.en.list.is_empty(), "seed {seed}: spawned something");
                            false_times.push(now);
                            total += 1;
                        }
                        _ => {}
                    }
                }
            }
        }
        assert!(!false_times.is_empty(), "seed {seed}: the woods never answered");
    }
    assert!(total >= 6, "only {total} false answers over six seeds");
}

#[test]
fn none_when_not_haunted() {
    let _t = Turn::new();
    _t.put(&[("blink.learn", 1.0), ("blink.gap", 5.0)]);
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let mut lights = vec![false];
    w.quiet(3, false, &lights);
    for _ in 0..10 {
        lights[0] = true;
        w.quiet(3, false, &lights);
        lights[0] = false;
        w.quiet(60, false, &lights);
    }
    assert!(w.blinks(Some(1)).len() >= 10);
    assert!(w.blinks(Some(0)).is_empty());
}

#[test]
fn a_free_host_goes_to_the_false_light_and_waits() {
    let _t = Turn::new();
    _t.put(&[("blink.learn", 1.0), ("blink.gap", 5.0)]);
    // Two people side by side, so the far side is west. A crawler waits to the south, within 60 m of the light.
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0], [8.0, 0.0]]);
    let id = w.en.spawn(&w.sim, EnemyKind::Crawler, Vector::new(0.0, w.sim.data.height_at(0.0, -30.0), -30.0)).unwrap();
    assert_eq!(w.en.list.len(), 1);
    let mut lights = vec![false, false];
    w.quiet(3, true, &lights);
    let mut at = None;
    'outer: for _ in 0..20 {
        lights[0] = true;
        w.quiet(3, true, &lights);
        lights[0] = false;
        for _ in 0..(4.0 * TICK_HZ as f32) as usize {
            let before = w.log.len();
            w.step(true, |i| InputFrame { flashlight: lights[i], ..Default::default() });
            if let Some(GameEvent::Blink { by: 0, p, .. }) = w.log[before..].iter().find(|e| matches!(e, GameEvent::Blink { by: 0, .. })) {
                at = Some(Vector::from(*p));
                break 'outer;
            }
        }
    }
    let at = at.expect("the woods never answered");
    assert_eq!(w.en.list.len(), 1, "something was spawned");
    let e = w.en.get(id).unwrap();
    let before = (e.pos.x - at.x).hypot(e.pos.z - at.z);
    for _ in 0..(6.0 * TICK_HZ as f32) as usize {
        w.step(true, |i| InputFrame { flashlight: lights[i], ..Default::default() });
        let e = w.en.get(id).unwrap();
        // It waits there, quietly, not hunting anybody.
        assert!(matches!(e.state, EnemyState::Idle | EnemyState::Stalk), "state {:?}", e.state);
    }
    let e = w.en.get(id).unwrap();
    let after = (e.pos.x - at.x).hypot(e.pos.z - at.z);
    assert!(after < before - 1.0, "host did not go to the light: {before} -> {after}");
}

#[test]
fn tick_costs_under_a_tenth_of_a_millisecond_with_five_people_and_thirty_five_hosts() {
    let _t = Turn::new();
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0], [3.0, 0.0], [-3.0, 0.0], [0.0, 3.0], [0.0, -3.0]]);
    let mut added = 0;
    for k in 0..35 {
        let a = k as f32 / 35.0 * std::f32::consts::TAU;
        let x = a.sin() * 22.0;
        let z = a.cos() * 22.0;
        let y = w.sim.data.height_at(x, z);
        if w.en.spawn(&w.sim, EnemyKind::Crawler, Vector::new(x, y, z)).is_some() {
            added += 1;
        }
    }
    assert_eq!(added, 35);
    assert_eq!(w.en.list.len(), 35);
    assert_eq!(w.sim.players.len(), 5);
    let mut d = Vec::with_capacity(3000);
    for _ in 0..3000 {
        let t0 = Instant::now();
        w.sig.tick(&mut w.sim, &mut w.en, true, DT);
        d.push(t0.elapsed().as_secs_f64() * 1000.0);
    }
    d.sort_by(|a, b| a.total_cmp(b));
    let p99 = d[(d.len() as f64 * 0.99) as usize];
    assert!(p99 < 0.1, "p99 tick cost {p99} ms");
    // The players are still people the next tick will see.
    assert!(w.sim.players.iter().filter(|p| p.person() && huntable(p)).count() == 5);
}
