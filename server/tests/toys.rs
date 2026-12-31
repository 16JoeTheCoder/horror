//! CS07 acceptance: bear traps, the PA desk, and zones that keep noise to themselves.
use std::sync::Arc;

use horror_server::constants::*;
use horror_server::drone::Drone;
use horror_server::enemies::EnemySystem;
use horror_server::maps;
use horror_server::noise::{NoiseEvent, NoiseKind};
use horror_server::protocol::*;
use horror_server::sim::Sim;
use horror_server::toys::{self, HOLD_SEC, POCKET};
use horror_server::tune::{self, T};
use horror_server::world::WorldData;
use rapier3d::prelude::*;

fn camp(change: impl FnOnce(&mut WorldData)) -> (Sim, EnemySystem) {
    let mut data = maps::build(MapId::Camp, 7);
    data.props.clear();
    change(&mut data);
    let data = Arc::new(data);
    let (mut sim, enemies) = (Sim::new(data.clone()), EnemySystem::new(&data));
    for (i, z) in [10.0, 13.0].into_iter().enumerate() {
        sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), 0, i as u8, ([0.0, 0.0, z], std::f32::consts::PI));
        sim.players[i].connected = true;
        sim.players[i].refill();
    }
    sim.phys.step();
    (sim, enemies)
}

fn run(sim: &mut Sim, enemies: &mut EnemySystem, keys: &[InputFrame], ticks: usize) -> Vec<GameEvent> {
    let mut out = vec![];
    for _ in 0..ticks {
        for (i, k) in keys.iter().enumerate() {
            let seq = sim.players[i].ack + 1;
            sim.players[i].queue.push_back(InputFrame { seq, ..k.clone() });
        }
        sim.step(DT);
        enemies.tick(sim, DT);
        toys::step(sim, enemies, DT);
        out.append(&mut sim.events);
    }
    out
}
/// Looking north, towards the fire.
fn idle() -> InputFrame {
    InputFrame { weapon_slot: 1, yaw: std::f32::consts::PI, ..Default::default() }
}
fn walk() -> InputFrame {
    InputFrame { move_z: 1.0, ..idle() }
}
fn said(e: &[GameEvent], word: &str) -> usize {
    e.iter().filter(|e| matches!(e, GameEvent::Trap { what, .. } if *what == word)).count()
}

#[test]
fn a_trap_holds_a_player_for_2_5_s_and_lets_them_shoot() {
    let (mut sim, mut en) = camp(|w| w.traps.push(([0.0, 0.0, 7.0], 0.0)));
    let mut e = vec![];
    let mut t = 0;
    while said(&e, "snap") == 0 {
        e = run(&mut sim, &mut en, &[walk(), idle()], 1);
        t += 1;
        assert!(t < 90, "walked over it");
    }
    assert_eq!(sim.players[0].hp, MAX_HP - 20.0);
    let from = sim.players[0].m.pos;
    let fire = InputFrame { fire: true, jump: true, ..walk() };
    let e = run(&mut sim, &mut en, &[fire, idle()], (HOLD_SEC * TICK_HZ as f32) as usize - 3);
    assert!((sim.players[0].m.pos - from).length() < 0.15, "moved {} m", (sim.players[0].m.pos - from).length());
    assert!(e.iter().any(|e| matches!(e, GameEvent::ShotFx { .. })), "could not shoot");
    run(&mut sim, &mut en, &[walk(), idle()], 30);
    assert!((sim.players[0].m.pos - from).length() > 1.5, "still held");
    assert!(!sim.traps[0].set, "sprung traps stay sprung");
}

#[test]
fn a_trap_holds_every_monster_and_kills_a_crawler() {
    for kind in [EnemyKind::Crawler, EnemyKind::Lurker, EnemyKind::Shrieker, EnemyKind::Mimic, EnemyKind::Brute] {
        let (mut sim, mut en) = camp(|_| {});
        let id = en.spawn(&sim, kind, Vector::new(0.0, 0.0, -9.0)).unwrap();
        let at = en.get(id).unwrap().pos;
        let hp = en.get(id).unwrap().hp;
        let k = sim.traps.len();
        sim.players[0].traps = 1;
        // Straight under it.
        sim.data = { let mut d = (*sim.data).clone(); d.traps = vec![(at.into(), 0.0)]; Arc::new(d) };
        toys::place(&mut sim);
        assert_eq!(sim.traps.len(), k + 1);
        en.hunt(&sim, id, 1, 30.0);
        let e = run(&mut sim, &mut en, &[idle(), idle()], 1);
        assert_eq!(said(&e, "snap"), 1, "{kind:?}");
        if kind == EnemyKind::Crawler {
            assert!(en.get(id).is_none_or(|e| e.hp <= 0.0), "jaws this size are the end of anything knee-high");
            continue;
        }
        let from = en.get(id).unwrap().pos;
        run(&mut sim, &mut en, &[idle(), idle()], (HOLD_SEC * TICK_HZ as f32) as usize - 4);
        let m = en.get(id).expect("the trap killed it");
        assert!((m.pos - from).length() < 0.3, "{kind:?} got {} m away", (m.pos - from).length());
        assert!((hp - m.hp - 20.0).abs() < 0.1, "{kind:?} lost {}", hp - m.hp);
        run(&mut sim, &mut en, &[idle(), idle()], 45);
        assert!((en.get(id).unwrap().pos - from).length() > 1.0, "{kind:?} never left");
    }
}

#[test]
fn a_shot_springs_it_and_f_arms_and_pockets_it() {
    let (mut sim, mut en) = camp(|w| w.traps.push(([0.0, 0.0, 8.6], 0.0)));
    let down = |f: InputFrame| InputFrame { pitch: -0.87, ..f };
    let e = run(&mut sim, &mut en, &[down(InputFrame { fire: true, ..idle() }), idle()], 8);
    assert_eq!(said(&e, "snap"), 1);
    assert_eq!(sim.players[0].hp, MAX_HP);
    let press = [down(InputFrame { revive: true, ..idle() }), idle()];
    let up = [down(idle()), idle()];
    let e = run(&mut sim, &mut en, &press, 1);
    assert!(said(&e, "arm") == 1 && sim.traps[0].set);
    run(&mut sim, &mut en, &up, 2);
    let e = run(&mut sim, &mut en, &press, 1);
    assert!(said(&e, "take") == 1 && sim.traps.is_empty() && sim.players[0].traps == 1);
    run(&mut sim, &mut en, &up, 2);
    let e = run(&mut sim, &mut en, &[InputFrame { carry: true, ..idle() }, idle()], 1);
    assert!(said(&e, "lay") == 1 && sim.traps[0].set && sim.players[0].traps == 0);
    assert!((sim.traps[0].pos.z - 8.9).abs() < 0.2, "laid at {:?}", sim.traps[0].pos);
}

#[test]
fn a_pocket_holds_two() {
    let (mut sim, mut en) = camp(|w| w.traps.push(([0.0, 0.0, 8.6], 0.0)));
    sim.players[0].traps = POCKET;
    let e = run(&mut sim, &mut en, &[InputFrame { revive: true, pitch: -0.87, ..idle() }, idle()], 2);
    assert_eq!((said(&e, "take"), sim.traps.len()), (0, 1));
}

#[test]
fn a_voice_at_the_desk_is_a_noise_at_every_speaker() {
    let (mut sim, mut en) = camp(|w| {
        w.interact(InteractKind::Pa, "parish", [0.0, 1.0, 9.0], 0.0);
        for (x, z) in [(30.0, 0.0), (-30.0, 5.0)] {
            w.landmarks.push(LandmarkInit { key: "speaker".into(), p: [x, 4.0, z], yaw: 0.0 });
        }
    });
    sim.players[0].voice_level = 200;
    let at = |sim: &Sim, x: f32| sim.noise.recent().filter(|n| n.kind == NoiseKind::Voice && (n.pos[0] - x).abs() < 0.1).count();
    run(&mut sim, &mut en, &[idle(), idle()], 12);
    assert_eq!((at(&sim, 30.0), sim.players[0].on_air), (0, false), "nobody holds the button");
    run(&mut sim, &mut en, &[InputFrame { revive: true, ..idle() }, idle()], 12);
    assert!(sim.players[0].on_air && at(&sim, 30.0) > 0 && at(&sim, -30.0) > 0);
    run(&mut sim, &mut en, &[InputFrame { revive: true, ..idle() }, idle()], 40);
    sim.players[0].voice_level = 0;
    run(&mut sim, &mut en, &[InputFrame { revive: true, ..idle() }, idle()], 45);
    assert_eq!(at(&sim, 30.0), 0, "silence is not a noise");
}

#[test]
fn a_waterfall_keeps_a_gunshot_to_itself() {
    let zone = |key: &str, half: f32, mask| ZoneInit { key: key.into(), kind: ZoneKind::Waterfall, p: [0.0, 0.0, 10.0], half: [half, 6.0, half], yaw: 0.6, mask };
    let (mut sim, _) = camp(|w| w.zones = vec![zone("falls", 4.0, 0.8), zone("woods", 40.0, 0.1)]);
    let shot = |x| NoiseEvent { tick: 0, kind: NoiseKind::Gunshot, source: 1, pos: [x, 1.0, 10.0], radius: 50.0 };
    sim.noise.push(shot(0.0));
    sim.noise.push(shot(15.0));
    let r: Vec<f32> = sim.noise.recent().map(|n| n.radius).collect();
    assert!((r[0] - 10.0).abs() < 0.01 && (r[1] - 45.0).abs() < 0.01, "{r:?}");
}

#[test]
fn a_trap_scream_is_automatic_heard_at_34_m_and_kept_on_the_tape() {
    let (mut sim, mut en) = camp(|w| w.traps.push(([0.0, 0.0, 7.0], 0.0)));
    let mut events = vec![];
    let mut t = 0;
    while said(&events, "snap") == 0 {
        events = run(&mut sim, &mut en, &[walk(), idle()], 1);
        t += 1;
        assert!(t < 90, "walked over it");
    }
    let pid = sim.players[0].pid;
    let screams: Vec<_> = events.iter().filter_map(|e| if let GameEvent::Scream { by, seed } = e { Some((*by, *seed)) } else { None }).collect();
    assert_eq!(screams.len(), 1, "a body in the jaws did not scream on its own");
    assert_eq!(screams[0].0, pid);
    assert!(sim.noise.recent().any(|n| n.kind == NoiseKind::Voice && n.source == pid && (n.radius - tune::get(T::TapeScream)).abs() < 0.01));
    assert!(sim.tape.takes.iter().any(|t| t.kind == TakeKind::Scream && t.by == pid && t.weapon == 0));
    assert_eq!(sim.players[0].hp, MAX_HP - tune::get(T::TrapDamage));
}

#[test]
fn the_drone_tears_near_a_host_and_in_storm_and_drains_only_while_watched() {
    let (mut sim, mut en) = camp(|_| {});
    let mut d = Drone::start();
    for _ in 0..60 {
        d.tick(&mut sim, &en, DT);
    }
    let s = d.snap();
    assert!(s.jam < 0.01 && (s.battery - 1.0).abs() < 1e-3);
    let mid = (sim.players[0].m.pos + sim.players[1].m.pos) / 2.0;
    assert!((Vector::from(s.p) - (mid + Vector::Y * horror_server::drone::HEIGHT)).length() < 0.2);
    // A host close to the squad: the picture tears, and tells nothing else.
    en.spawn(&sim, EnemyKind::Crawler, Vector::new(0.0, 0.0, 5.0)).unwrap();
    for _ in 0..60 {
        d.tick(&mut sim, &en, DT);
    }
    assert!(d.snap().jam > 0.1, "jam {}", d.snap().jam);
    let json = serde_json::to_value(d.snap()).unwrap();
    let mut keys: Vec<&str> = json.as_object().unwrap().keys().map(|s| s.as_str()).collect();
    keys.sort();
    assert_eq!(keys, ["battery", "down", "jam", "p"]);
    en.clear();
    for _ in 0..120 {
        d.tick(&mut sim, &en, DT);
    }
    assert!(d.snap().jam < 0.03, "jam stayed at {}", d.snap().jam);
    // Storm alone lifts it.
    sim.mask_t = THUNDER_MASK_SEC;
    for _ in 0..60 {
        d.tick(&mut sim, &en, DT);
    }
    assert!(d.snap().jam > 0.1);
    sim.mask_t = 0.0;
    // Battery: 90 s watched to empty, 180 s back, and never while nobody looks.
    let pid = sim.players[0].pid;
    for _ in 0..(10.0 * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
    }
    assert!((d.snap().battery - 1.0).abs() < 1e-3, "drained unwatched");
    d.watch(pid, true);
    for _ in 0..(90.0 * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
    }
    assert!(d.snap().battery < 0.02, "battery {}", d.snap().battery);
    d.watch(pid, false);
    for _ in 0..(90.0 * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
    }
    let b = d.snap().battery;
    assert!((b - 0.5).abs() < 0.02, "twice as slow back: {b}");
}

#[test]
fn watching_a_host_too_long_swats_the_drone_down_for_thirty_seconds() {
    let (mut sim, mut en) = camp(|_| {});
    let pid = sim.players[0].pid;
    // No host near: somebody may watch all day.
    let mut d = Drone::start();
    d.watch(pid, true);
    for _ in 0..(20.0 * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
    }
    assert_eq!(d.snap().down, 0.0);
    // A host near the squad: patience runs out and the lens is taken.
    d.watch(pid, false);
    d.watch(pid, true);
    en.spawn(&sim, EnemyKind::Warden, Vector::new(0.0, 0.0, 6.0)).unwrap();
    let mut swatted = None;
    for t in 0..(20.0 * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
        if d.snap().down > 0.0 {
            swatted = Some(t as f32 * DT);
            break;
        }
    }
    let at = swatted.expect("the drone was never swatted");
    let patience = tune::get(T::DronePatience);
    assert!((patience - 0.1..=patience + 2.5).contains(&at), "swatted after {at} s");
    let down = d.snap().down;
    assert!((down - tune::get(T::DroneDown)).abs() < 0.2, "down {down}");
    for _ in 0..((tune::get(T::DroneDown) - 1.0) * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
    }
    assert!(d.snap().down > 0.5);
    for _ in 0..(2.0 * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
    }
    assert_eq!(d.snap().down, 0.0);
    // Looking away in time keeps it.
    let mut d = Drone::start();
    d.watch(pid, true);
    for _ in 0..(6.0 * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
    }
    d.watch(pid, false);
    for _ in 0..(20.0 * TICK_HZ as f32) as usize {
        d.tick(&mut sim, &en, DT);
    }
    assert_eq!(d.snap().down, 0.0);
}
