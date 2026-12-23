//! CS07 acceptance: falling over things while running backwards, and the magazine lost by reloading at a run.
use std::sync::Arc;

use horror_server::constants::*;
use horror_server::director::{self, Loot};
use horror_server::maps;
use horror_server::protocol::*;
use horror_server::sim::Sim;
use horror_server::trip::{self, Litter, TRIP_SEC};
use rapier3d::prelude::*;

/// One player in the flat middle of the camp, looking along +z, every crate moved away.
fn alone() -> Sim {
    let data = Arc::new(maps::build(MapId::Camp, 7));
    let mut sim = Sim::new(data.clone());
    for (k, h) in sim.props.clone().into_iter().enumerate() {
        sim.phys.bodies[h].set_translation(Vector::new(40.0, 30.0 + k as f32 * 2.0, 40.0), true);
        sim.phys.bodies[h].sleep();
    }
    sim.add_player(1, "a".into(), "A".into(), 0, 0, ([0.0, 0.0, 10.0], 0.0));
    sim.players[0].connected = true;
    sim.phys.step();
    sim
}

/// `n` ticks of the same keys. Returns the events.
fn hold(sim: &mut Sim, keys: &InputFrame, n: usize) -> Vec<GameEvent> {
    let mut out = vec![];
    for _ in 0..n {
        let seq = sim.players[0].ack + 1;
        sim.players[0].queue.push_back(InputFrame { seq, ..keys.clone() });
        sim.step(DT);
        director::drops(sim, DT);
        trip::watch(sim, |_| None, DT);
        out.append(&mut sim.events);
    }
    out
}
fn back() -> InputFrame {
    InputFrame { move_z: -1.0, sprint: true, weapon_slot: 1, ..Default::default() }
}
fn trips(e: &[GameEvent]) -> usize {
    e.iter().filter(|e| matches!(e, GameEvent::Trip { .. })).count()
}
fn corpse(sim: &mut Sim, z: f32) {
    sim.litter.push(Litter { what: "corpse", pos: Vector::new(0.0, 0.0, z), age: 0.0 });
}

#[test]
fn running_backwards_over_a_corpse_puts_you_on_the_ground_for_1_1_s() {
    let mut sim = alone();
    corpse(&mut sim, 7.0);
    let mut fell = false;
    for _ in 0..60 {
        if trips(&hold(&mut sim, &back(), 1)) == 1 {
            fell = true;
            break;
        }
    }
    assert!(fell, "never fell, now at {:?}", sim.players[0].m.pos);
    let from = sim.players[0].m.pos;
    let ticks = (TRIP_SEC * TICK_HZ as f32) as usize;
    let fire = InputFrame { fire: true, jump: true, roll_dir: 1, ..back() };
    let e = hold(&mut sim, &fire, ticks - 2);
    let p = &sim.players[0];
    assert!(p.m.crouched() && p.m.roll_t <= 0.0, "not lying down");
    assert!((p.m.pos - from).length() < 0.6, "slid {} m", (p.m.pos - from).length());
    assert!(!e.iter().any(|e| matches!(e, GameEvent::ShotFx { .. })), "shot from the ground");
    hold(&mut sim, &InputFrame { weapon_slot: 1, ..Default::default() }, 6);
    assert!(!sim.players[0].m.crouched() && sim.players[0].trip_t == 0.0, "still down");
}

#[test]
fn nobody_falls_over_nothing_or_while_being_careful() {
    let far = |s: &mut Sim| corpse(s, 2.0);
    let beside = |s: &mut Sim| s.litter.push(Litter { what: "corpse", pos: Vector::new(1.6, 0.0, 7.0), age: 0.0 });
    let on_it = |s: &mut Sim| corpse(s, 7.0);
    let cases: [(&str, &dyn Fn(&mut Sim), InputFrame); 5] = [
        ("nothing there", &far, back()),
        ("beside the way", &beside, back()),
        ("without sprint", &on_it, InputFrame { sprint: false, ..back() }),
        ("crouched", &on_it, InputFrame { crouch: true, ..back() }),
        ("forwards", &on_it, InputFrame { move_z: 1.0, yaw: std::f32::consts::PI, ..back() }),
    ];
    for (name, set, keys) in cases {
        let mut sim = alone();
        set(&mut sim);
        assert_eq!(trips(&hold(&mut sim, &keys, 40)), 0, "{name}");
    }
}

#[test]
fn a_crate_counts_and_the_next_fall_waits() {
    let mut sim = alone();
    let k = sim.data.props.iter().position(|p| p.kind == horror_server::world::PropKind::Crate).unwrap();
    let half = sim.data.props[k].half[1];
    let b = sim.props[k];
    sim.phys.bodies[b].set_translation(Vector::new(0.0, half, 7.5), true);
    let e = hold(&mut sim, &back(), 60);
    assert_eq!(trips(&e), 1);
    assert!(e.iter().any(|e| matches!(e, GameEvent::Trip { over: "crate", .. })));
    let z = sim.players[0].m.pos.z - 1.0;
    corpse(&mut sim, z);
    assert_eq!(trips(&hold(&mut sim, &back(), 60)), 0, "twice within five seconds");
}

#[test]
fn reloading_at_a_run_drops_what_is_left_and_it_can_be_picked_up() {
    let mut sim = alone();
    sim.players[0].refill();
    sim.players[0].mag[0] = 11;
    let spare = sim.players[0].reserve[0];
    let run = InputFrame { move_z: 1.0, sprint: true, yaw: std::f32::consts::PI, weapon_slot: 1, ..Default::default() };
    hold(&mut sim, &run, 15);
    hold(&mut sim, &InputFrame { reload: true, ..run.clone() }, 1);
    assert_eq!(sim.players[0].mag[0], 0);
    assert_eq!(sim.drops.iter().map(|d| d.what).collect::<Vec<_>>(), [Loot::Mag { weapon: 0, rounds: 11 }]);
    let at = sim.drops[0].pos;
    hold(&mut sim, &run, 20);
    hold(&mut sim, &InputFrame { weapon_slot: 1, ..Default::default() }, 60);
    let full = sim.players[0].mag[0];
    assert_eq!(sim.players[0].reserve[0], spare - full);
    sim.players[0].m.pos = at;
    let e = hold(&mut sim, &InputFrame { weapon_slot: 1, ..Default::default() }, 2);
    assert!(e.iter().any(|e| matches!(e, GameEvent::Pickup { item: PickupKind::Mag, .. })));
    assert_eq!(sim.players[0].reserve[0], spare - full + 11);
    assert!(sim.drops.is_empty());
}

#[test]
fn a_lost_magazine_is_gone_after_half_a_minute() {
    let mut sim = alone();
    director::leave(&mut sim, Vector::new(9.0, 0.0, -9.0), Loot::Mag { weapon: 1, rounds: 5 });
    hold(&mut sim, &InputFrame { weapon_slot: 1, ..Default::default() }, 29 * TICK_HZ as usize);
    assert_eq!(sim.drops.len(), 1);
    hold(&mut sim, &InputFrame { weapon_slot: 1, ..Default::default() }, 2 * TICK_HZ as usize);
    assert!(sim.drops.is_empty());
}
