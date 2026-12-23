//! CS07 acceptance: bear traps, the PA desk, and zones that keep noise to themselves.
use std::sync::Arc;

use horror_server::constants::*;
use horror_server::enemies::EnemySystem;
use horror_server::maps;
use horror_server::noise::{NoiseEvent, NoiseKind};
use horror_server::protocol::*;
use horror_server::sim::Sim;
use horror_server::toys::{self, HOLD_SEC, POCKET};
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
    let zone = |key: &str, half: f32, mask| ZoneInit { key: key.into(), kind: ZoneKind::Waterfall, p: [0.0, 0.0, 10.0], half: [half, 6.0, half], yaw: 0.6, mask, wet: 0.0 };
    let (mut sim, _) = camp(|w| w.zones = vec![zone("falls", 4.0, 0.8), zone("woods", 40.0, 0.1)]);
    let shot = |x| NoiseEvent { tick: 0, kind: NoiseKind::Gunshot, source: 1, pos: [x, 1.0, 10.0], radius: 50.0 };
    sim.noise.push(shot(0.0));
    sim.noise.push(shot(15.0));
    let r: Vec<f32> = sim.noise.recent().map(|n| n.radius).collect();
    assert!((r[0] - 10.0).abs() < 0.01 && (r[1] - 45.0).abs() < 0.01, "{r:?}");
}
