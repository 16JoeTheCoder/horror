//! CS09 acceptance: the people who were here before you, and what becomes of the dead.
use std::sync::Arc;

use horror_server::blame::Stamp;
use horror_server::constants::*;
use horror_server::enemies::{EnemySystem, Hit};
use horror_server::enemies::npc::Twist;
use horror_server::maps;
use horror_server::noise::{NoiseEvent, NoiseKind};
use horror_server::protocol::*;
use horror_server::sim::Sim;
use horror_server::{tape, toys};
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
            sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), 0, i as u8, ([*x, data.height_at(*x, *z) + 0.03, *z], 0.0));
            sim.players[i].connected = true;
            sim.players[i].refill();
        }
        sim.phys.step();
        World { sim, en, log: vec![] }
    }
    fn tick(&mut self, f: impl Fn(usize) -> InputFrame) {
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
    fn heard(&self, what: &str) -> usize {
        self.log.iter().filter(|e| matches!(e, GameEvent::Npc { what: w, .. } if *w == what)).count()
    }
}

/// Whoever they turn out to be: found, followed, and then it happens, and a player who does nothing about it lives on.
#[test]
fn half_of_them_betray_you_and_half_are_eaten_and_nobody_is_shut_in() {
    let mut twists = [0; 2];
    for (map, at) in [(MapId::Pinefall, [-46.0, 64.0]), (MapId::Site09, [-37.0, 73.0])] {
        for seed in 1..9 {
            let mut w = World::new(map, seed, &[at, [at[0] + 1.5, at[1]]]);
            w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
            w.en.npcs[0].with = w.en.npcs[0].with.min(60.0);
            let twist = w.en.npcs[0].twist;
            twists[(twist == Twist::Eaten) as usize] += 1;
            let mut far: f32 = 0.0;
            for t in 0..(130.0 * TICK_HZ as f32) as u32 {
                w.sim.players.iter_mut().for_each(|p| p.hp = MAX_HP);
                // Up and down the street.
                let yaw = if t / 150 % 2 == 0 { 1.57 } else { -1.57 };
                w.tick(|_| InputFrame { yaw, move_z: 1.0, ..Default::default() });
                if let Some(n) = w.en.npcs.first().filter(|n| n.state == NpcState::Follow) {
                    far = far.max((n.pos.y - w.sim.data.height_at(n.pos.x, n.pos.z)).abs());
                }
                if w.en.npcs.first().is_none_or(|n| n.state == NpcState::Dead) {
                    break;
                }
            }
            assert_eq!(w.heard("found"), 1, "{map:?} {seed}");
            assert!(far < 0.05, "{map:?} {seed}: floats {far} m");
            match twist {
                Twist::Betrays => {
                    assert_eq!((w.heard("turns"), w.heard("torn")), (1, 0), "{map:?} {seed}");
                    assert!(w.en.list.iter().any(|e| e.kind == EnemyKind::Mimic), "{map:?} {seed}: it only ran away");
                    // Locked, but wood: a door that can be broken is no prison.
                    let doors: Vec<_> = w.sim.breakables.iter().filter(|b| b.locked).collect();
                    assert!(doors.iter().all(|b| b.kind == BreakableKind::Door && b.hp > 0.0 && b.hp < 500.0));
                    if map == MapId::Pinefall {
                        assert!(!doors.is_empty(), "{seed}: no door was locked");
                    }
                }
                Twist::Eaten => assert_eq!((w.heard("turns"), w.heard("torn")), (0, 1), "{map:?} {seed}"),
            }
        }
    }
    assert!(twists.iter().all(|n| *n >= 4), "{twists:?}");
}

#[test]
fn a_brute_shot_dead_in_time_lets_go_and_a_shot_at_a_traitor_ends_the_act() {
    for seed in 1..9 {
        let mut w = World::new(MapId::Pinefall, seed, &[[-46.0, 64.0]]);
        w.tick(|_| Default::default());
        let twist = w.en.npcs[0].twist;
        w.en.npcs[0].with = w.en.npcs[0].with.min(60.0);
        for _ in 0..60 {
            w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
        }
        assert_eq!(w.en.npcs[0].state, NpcState::Follow);
        if twist == Twist::Betrays {
            let n = &w.en.npcs[0];
            w.sim.enemy_hits.push(horror_server::enemies::Hit { id: n.id, by: 1, weapon: 1, dmg: 20.0, at: n.pos, dir: Vector::X, knock: 1.0 });
            w.tick(|_| Default::default());
            assert_eq!((w.heard("turns"), w.en.npcs[0].state), (1, NpcState::Flee));
            continue;
        }
        for _ in 0..100 * TICK_HZ {
            w.sim.players[0].hp = MAX_HP;
            w.tick(|_| Default::default());
            for e in w.en.list.iter().filter(|e| e.kind == EnemyKind::Brute && e.hp > 0.0) {
                w.sim.enemy_hits.push(horror_server::enemies::Hit { id: e.id, by: 1, weapon: 1, dmg: 9999.0, at: e.pos + Vector::Y * 1.2, dir: Vector::X, knock: 0.0 });
            }
        }
        assert_eq!(w.heard("torn"), 0);
        assert!(w.en.npcs[0].there());
        return;
    }
    panic!("nobody was eaten");
}

#[test]
fn a_body_is_only_carried_off_when_nobody_has_looked_for_twenty_seconds() {
    for (map, dead, away) in [(MapId::Pinefall, [-46.0, 66.0], [-92.0, 84.0]), (MapId::Site09, [92.0, 12.0], [66.0, 57.0])] {
        let mut w = World::new(map, 3, &[[dead[0], dead[1] + 5.0], dead]);
        // Just the two of them.
        w.tick(|_| Default::default());
        w.en.npcs.clear();
        w.sim.players[1].dead = true;
        let start = w.sim.players[1].m.pos;
        for _ in 0..40 * TICK_HZ {
            w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
        }
        assert!((w.sim.players[1].m.pos - start).length() < 0.2, "{map:?}: it moved while you looked: {start:?} {:?} seen from {:?}", w.sim.players[1].m.pos, w.sim.players[0].m.pos);
        w.sim.teleport(0, ([away[0], w.sim.data.height_at(away[0], away[1]) + 0.03, away[1]], 1.57));
        let mut gone = None;
        for t in 0..60 * TICK_HZ {
            w.tick(|_| InputFrame { yaw: 1.57, ..Default::default() });
            if w.sim.players[1].propped != 0 {
                gone = Some(t as f32 * DT);
                break;
            }
        }
        let t = gone.unwrap_or_else(|| panic!("{map:?}: it never moved"));
        assert!(t > 19.0, "{map:?}: after {t} s");
        let p = &w.sim.players[1];
        assert!((p.m.pos - start).length() > 8.0 && (p.m.pos.y - w.sim.data.height_at(p.m.pos.x, p.m.pos.z)).abs() < 0.1);
        let path = w.log.iter().find_map(|e| if let GameEvent::Hoard { path, .. } = e { Some(path.clone()) } else { None }).unwrap();
        assert!((3..=60).contains(&path.len()) && path.iter().flatten().all(|v| v.is_finite()));
        // Found there, it stays there, and the next stage gives them back.
        w.sim.respawn(1);
        assert_eq!(w.sim.players[1].propped, 0);
    }
}

fn followed(w: &mut World) {
    let yaw = std::f32::consts::PI;
    w.tick(|_| InputFrame { yaw, ..Default::default() });
    for _ in 0..(4.0 * TICK_HZ as f32) as usize {
        if w.en.npcs.first().is_some_and(|n| n.state == NpcState::Follow) {
            return;
        }
        w.tick(|_| InputFrame { yaw, ..Default::default() });
    }
    panic!("Wade never followed");
}
fn wrap(a: f32) -> f32 {
    (a + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI
}

/// One to three on Pinefall, Wade still first, and nothing on the wire or in an event says who is a Mimic.
#[test]
fn one_to_three_survivors_by_seed_and_no_wire_field_says_which() {
    let mut counts = std::collections::BTreeSet::new();
    let mut names = std::collections::BTreeSet::new();
    let places = [("Hollis", [98.0, 92.5]), ("Prudence", [-66.5, -66.5]), ("Bram", [-40.0, 78.0])];
    for seed in 1..=30u32 {
        let mut w = World::new(MapId::Pinefall, seed, &[[-86.0, 80.0]]);
        w.tick(|_| InputFrame::default());
        let n = w.en.npcs.len();
        assert!((1..=3).contains(&n), "seed {seed}: {n} survivors");
        counts.insert(n);
        let snap = w.en.npcs[0].snap();
        assert_eq!((snap.name, snap.char_id), ("Wade", 2));
        for npc in &w.en.npcs {
            let snap = npc.snap();
            if snap.name == "Wade" {
                continue;
            }
            names.insert(snap.name);
            let place = places.iter().find(|p| p.0 == snap.name).unwrap_or_else(|| panic!("unknown survivor {}", snap.name));
            let d = (npc.pos.x - place.1[0]).hypot(npc.pos.z - place.1[1]);
            assert!(d < 4.0, "{} is {d} m from their place", snap.name);
            // No field on the wire says which of them is real.
            let v = serde_json::to_value(snap).unwrap();
            let mut keys: Vec<&str> = v.as_object().unwrap().keys().map(|s| s.as_str()).collect();
            keys.sort();
            assert_eq!(keys, ["char_id", "id", "name", "p", "speed", "state", "yaw"]);
        }
        // The same seed gives the same people.
        let mut again = World::new(MapId::Pinefall, seed, &[[-86.0, 80.0]]);
        again.tick(|_| InputFrame::default());
        let a: Vec<_> = w.en.npcs.iter().map(|n| (n.snap().name, n.twist, (n.pos.x * 100.0) as i32, (n.pos.z * 100.0) as i32)).collect();
        let b: Vec<_> = again.en.npcs.iter().map(|n| (n.snap().name, n.twist, (n.pos.x * 100.0) as i32, (n.pos.z * 100.0) as i32)).collect();
        assert_eq!(a, b, "seed {seed} is not repeatable");
    }
    assert_eq!(counts, [1, 2, 3].into_iter().collect());
    assert_eq!(names.len(), 3, "{names:?}");
    // No field or event reveals it either.
    let v = serde_json::to_value(GameEvent::Npc { id: 9, what: "found", key: "hello", by: 1, p: [0.0; 3] }).unwrap();
    let mut keys: Vec<&str> = v.as_object().unwrap().keys().map(|s| s.as_str()).collect();
    keys.sort();
    assert_eq!(keys, ["by", "id", "key", "kind", "p", "what"]);
    // Site 09 keeps Odile only.
    let mut w = World::new(MapId::Site09, 7, &[[-86.0, 80.0]]);
    w.tick(|_| InputFrame::default());
    assert_eq!(w.en.npcs.len(), 1);
    assert_eq!(w.en.npcs[0].snap().name, "Odile");
}

#[test]
fn a_real_one_ducks_at_once_and_a_mimic_a_beat_later() {
    for (twist, mimic) in [(Twist::Eaten, false), (Twist::Betrays, true)] {
        let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
        followed(&mut w);
        w.en.npcs[0].twist = twist;
        let pid = w.sim.players[0].pid;
        let p = w.sim.players[0].m.pos;
        let tick = w.sim.tick + 1;
        w.sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Gunshot, source: pid, pos: p.into(), radius: 70.0 });
        w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
        if !mimic {
            assert_eq!(w.en.npcs[0].state, NpcState::Cower, "a real survivor did not duck at once");
        } else {
            assert_ne!(w.en.npcs[0].state, NpcState::Cower, "a Mimic ducked as fast as a person");
            for _ in 0..(0.75 * TICK_HZ as f32) as usize {
                w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
            }
            assert_ne!(w.en.npcs[0].state, NpcState::Cower, "a Mimic ducked too soon");
            for _ in 0..(0.3 * TICK_HZ as f32) as usize {
                w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
            }
            assert_eq!(w.en.npcs[0].state, NpcState::Cower, "a Mimic never copied the duck");
        }
    }
}

#[test]
fn a_mimic_always_faces_the_nearest_person_and_a_real_one_looks_around_and_drifts_when_afraid() {
    // A Mimic is always turned exactly towards the nearest person.
    let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
    followed(&mut w);
    w.en.npcs[0].twist = Twist::Betrays;
    for _ in 0..90 {
        w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
        let n = &w.en.npcs[0];
        let p = w.sim.players[0].m.pos;
        let want = (p.x - n.pos.x).atan2(p.z - n.pos.z);
        let got = n.snap().yaw;
        assert!(wrap(got - want).abs() < 0.01, "a Mimic looked {:.2} rad off the nearest person", wrap(got - want));
    }
    // A real one looks around, and drifts away when afraid.
    let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
    followed(&mut w);
    w.en.npcs[0].twist = Twist::Eaten;
    let mut off = 0.0f32;
    for _ in 0..90 {
        w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
        let n = &w.en.npcs[0];
        let p = w.sim.players[0].m.pos;
        let want = (p.x - n.pos.x).atan2(p.z - n.pos.z);
        off = off.max(wrap(n.snap().yaw - want).abs());
    }
    assert!(off > 0.03, "a real one stared without looking around: {off} rad");
    let pid = w.sim.players[0].pid;
    let p = w.sim.players[0].m.pos;
    let n = w.en.npcs[0].pos;
    let d0 = (n.x - p.x).hypot(n.z - p.z);
    let tick = w.sim.tick + 1;
    w.sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Gunshot, source: pid, pos: p.into(), radius: 70.0 });
    for _ in 0..(4.4 * TICK_HZ as f32) as usize {
        w.sim.players[0].hp = MAX_HP;
        w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
    }
    let n = w.en.npcs[0].pos;
    let d1 = (n.x - p.x).hypot(n.z - p.z);
    assert!(d1 > d0 + 1.0, "a real one did not drift from you when afraid: {d0} to {d1}");
}

#[test]
fn a_real_one_will_not_go_near_a_trap_and_a_mimic_steps_where_you_stepped() {
    for (twist, mimic) in [(Twist::Eaten, false), (Twist::Betrays, true)] {
        let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
        followed(&mut w);
        w.en.npcs[0].twist = twist;
        let x = -42.0;
        let trap = Vector::new(x, w.sim.data.height_at(x, 64.8), 64.8);
        w.sim.traps.push(toys::Trap { id: 999, pos: trap, yaw: 0.0, set: true, by: 0 });
        let mut min = f32::MAX;
        for _ in 0..(4.0 * TICK_HZ as f32) as usize {
            w.tick(|i| if i == 0 {
                InputFrame { yaw: 1.57, move_z: 1.0, ..Default::default() }
            } else {
                InputFrame { yaw: std::f32::consts::PI, ..Default::default() }
            });
            let n = w.en.npcs[0].pos;
            min = min.min((n.x - trap.x).hypot(n.z - trap.z));
        }
        assert!(w.sim.traps[0].set, "the player or survivor sprang the trap");
        if mimic {
            assert!(min < 1.3, "a Mimic did not step where you stepped: {min} m from the trap");
        } else {
            assert!(min > 1.5, "a real one went near a trap: {min} m");
        }
    }
}

#[test]
fn a_mimic_knows_words_you_said_and_a_real_one_does_not() {
    for (twist, expect) in [(Twist::Betrays, true), (Twist::Eaten, false)] {
        let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
        followed(&mut w);
        w.en.npcs.truncate(1);
        w.en.npcs[0].twist = twist;
        // Jump to just before the minute mark; the take will be twenty seconds old when it may come back.
        w.sim.tick = (60 * TICK_HZ) as u64 - 2;
        let pid = w.sim.players[0].pid;
        let p = w.sim.players[0].m.pos;
        let tick = w.sim.tick + 1;
        w.sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Voice, source: pid, pos: p.into(), radius: 25.0 });
        w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
        assert!(w.sim.tape.takes.iter().any(|t| t.kind == TakeKind::Voice && t.by == pid));
        for _ in 0..(22.0 * TICK_HZ as f32) as usize {
            w.sim.players[0].hp = MAX_HP;
            w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
        }
        let echoes: Vec<(TakeKind, u32, [f32; 3])> = w.log.iter().filter_map(|e| match e {
            GameEvent::Echo { take, by, p, .. } => Some((*take, *by, *p)),
            _ => None,
        }).collect();
        if expect {
            assert_eq!(echoes.len(), 1, "the Mimic never said your words");
            assert_eq!((echoes[0].0, echoes[0].1), (TakeKind::Voice, pid));
            let n = w.en.npcs[0].pos;
            assert!((Vector::from(echoes[0].2) - n).length() < 1.0, "it did not speak from where it stood");
        } else {
            assert!(echoes.is_empty(), "a real one repeated words it never knew");
        }
    }
}

#[test]
fn real_ones_call_out_once_open_a_door_and_shooting_them_is_on_the_bill() {
    // A real one calls out once when it sees a host.
    let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
    followed(&mut w);
    w.en.npcs.truncate(1);
    w.en.npcs[0].twist = Twist::Eaten;
    let nid = w.en.npcs[0].id;
    let np = w.en.npcs[0].pos;
    let p = w.sim.players[0].m.pos;
    w.en.spawn(&w.sim, EnemyKind::Shrieker, (np + p) * 0.5);
    for _ in 0..90 {
        w.sim.players[0].hp = MAX_HP;
        w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
    }
    let calls = w.log.iter().filter(|e| matches!(e, GameEvent::Npc { id, what: "says", key: "close", .. } if *id == nid)).count();
    assert_eq!(calls, 1, "a real one called out {calls} times");

    // A real one opens a shut door it stands by; a Mimic does not.
    for (twist, helps) in [(Twist::Eaten, true), (Twist::Betrays, false)] {
        let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
        followed(&mut w);
        w.en.npcs.truncate(1);
        w.en.npcs[0].twist = twist;
        let k = w.sim.breakables.iter().position(|b| b.kind == BreakableKind::Door && !b.on && !b.locked && b.hp > 0.0).expect("no shut door");
        let d = w.sim.data.breakables[k].clone();
        let id = w.sim.breakables[k].id;
        let (x, z) = (d.p[0] + 6.0, d.p[2]);
        let y = w.sim.data.height_at(x, z) + 0.03;
        w.sim.teleport(0, ([x, y, z], 0.0));
        let (nx, nz) = (d.p[0] + 2.4, d.p[2]);
        w.en.npcs[0].pos = Vector::new(nx, w.sim.data.height_at(nx, nz), nz);
        w.tick(|_| InputFrame::default());
        assert_eq!(w.sim.breakables[k].on, helps, "a survivor that {} open the door", if helps { "did not" } else { "did" });
        if helps {
            assert!(w.log.iter().any(|e| matches!(e, GameEvent::Interact { id: i, what: InteractKind::Door, key, .. } if *i == id && key == "open")));
        }
    }

    // Shooting a real one is on the bill, and the sound of it is heard.
    let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
    followed(&mut w);
    w.en.npcs.truncate(1);
    w.en.npcs[0].twist = Twist::Eaten;
    let n = w.en.npcs[0].clone();
    let pid = w.sim.players[0].pid;
    w.sim.enemy_hits.push(Hit { id: n.id, by: pid, weapon: 1, dmg: 999.0, at: n.pos + Vector::Y, dir: Vector::X, knock: 0.0 });
    w.tick(|_| InputFrame::default());
    assert!(!w.en.npcs[0].there());
    assert!(w.log.iter().any(|e| matches!(e, GameEvent::Npc { id, what: "torn", key: "shot", .. } if *id == n.id)));
    assert!(w.sim.noise.recent().any(|e| e.kind == NoiseKind::Voice && e.source == 0 && (Vector::from(e.pos) - n.pos).length() < 2.0));
    assert!(w.sim.causes.iter().any(|c| c.stamp == Stamp::ShotFriend && c.by == pid && c.to == n.id));

    // Wounding a Mimic unmasks it.
    let mut w = World::new(MapId::Pinefall, 7, &[[-46.0, 64.0]]);
    followed(&mut w);
    w.en.npcs.truncate(1);
    w.en.npcs[0].twist = Twist::Betrays;
    let n = w.en.npcs[0].clone();
    let pid = w.sim.players[0].pid;
    w.sim.enemy_hits.push(Hit { id: n.id, by: pid, weapon: 1, dmg: 20.0, at: n.pos + Vector::Y, dir: Vector::X, knock: 0.0 });
    w.tick(|_| InputFrame::default());
    assert_eq!(w.en.npcs[0].state, NpcState::Flee);
    assert!(w.log.iter().any(|e| matches!(e, GameEvent::Npc { id, what: "turns", .. } if *id == n.id)));
}

/// Wade, two metres in front of the first player, who looks at them.
fn face_to_face(twist: Twist) -> World {
    let mut w = World::new(MapId::Pinefall, 3, &[[-46.0, 64.0]]);
    w.tick(|_| Default::default());
    w.en.npcs.truncate(1);
    w.en.npcs[0].twist = twist;
    w.en.npcs[0].with = f32::INFINITY;
    for _ in 0..90 {
        w.tick(|_| InputFrame { yaw: std::f32::consts::PI, ..Default::default() });
    }
    assert_eq!(w.en.npcs[0].state, NpcState::Follow);
    w
}
fn towards(w: &World) -> f32 {
    let (a, b) = (w.sim.players[0].m.pos, w.en.npcs[0].pos);
    (b.x - a.x).atan2(b.z - a.z)
}
/// Asks once and waits until they would answer again.
fn ask(w: &mut World) -> Vec<&'static str> {
    let from = w.log.len();
    for t in 0..8 * TICK_HZ {
        w.sim.players[0].hp = MAX_HP;
        let yaw = towards(w);
        w.tick(|_| InputFrame { yaw, revive: t == 2, ..Default::default() });
    }
    w.log[from..].iter().filter_map(|e| match e { GameEvent::Npc { what: "says", key, .. } if key.starts_with("fact") => Some(*key), _ => None }).collect()
}

/// The one question. A person never changes the answer; what only looks like one does, sooner or later, and does not like to be caught.
#[test]
fn a_person_answers_the_same_every_time_and_a_mimic_does_not() {
    for twist in [Twist::Eaten, Twist::Betrays] {
        let mut w = face_to_face(twist);
        let mut said = vec![];
        for _ in 0..12 {
            if w.en.npcs.first().is_none_or(|n| n.state != NpcState::Follow) {
                break;
            }
            said.extend(ask(&mut w));
        }
        let kinds: std::collections::BTreeSet<_> = said.iter().collect();
        if twist == Twist::Eaten {
            assert_eq!((said.len(), kinds.len()), (12, 1), "{said:?}");
        } else {
            assert!(kinds.len() > 1, "{said:?}");
            for _ in 0..25 * TICK_HZ {
                w.sim.players[0].hp = MAX_HP;
                w.tick(|_| Default::default());
            }
            assert_eq!(w.heard("turns"), 1, "it was caught twice and went on pretending: {said:?}");
        }
    }
}

/// Aim at them and they stay. F and they come along. Left alone, only a person is still there.
#[test]
fn at_gunpoint_they_stay_and_only_a_person_is_still_there_afterwards() {
    for twist in [Twist::Eaten, Twist::Betrays] {
        let mut w = face_to_face(twist);
        w.sim.players[0].slung = false;
        for _ in 0..3 * TICK_HZ {
            let yaw = towards(&w);
            let (p, n) = (w.sim.players[0].eye(), w.en.npcs[0].pos + Vector::Y * 1.2);
            let pitch = ((n.y - p.y) / (n.x - p.x).hypot(n.z - p.z)).atan();
            w.tick(|_| InputFrame { yaw, pitch, ads: true, ..Default::default() });
        }
        assert_eq!(w.en.npcs[0].state, NpcState::Stay);
        let mut far = w.en.npcs[0].clone();
        assert!(ask(&mut w).is_empty());
        assert_eq!(w.en.npcs[0].state, NpcState::Follow, "F did not take them along again");
        // Out of sight.
        far.pos = w.en.npcs[0].pos;
        w.en.npcs[0] = far;
        let (x, z) = (-92.0, 84.0);
        let at = Vector::new(x, w.sim.data.height_at(x, z) + 0.03, z);
        w.sim.players[0].m.pos = at;
        w.sim.phys.step();
        for _ in 0..40 * TICK_HZ {
            w.sim.players[0].hp = MAX_HP;
            w.tick(|_| Default::default());
        }
        let there = w.en.npcs.first().is_some_and(|n| n.state == NpcState::Stay);
        assert_eq!(there, twist == Twist::Eaten);
        assert_eq!(w.en.list.iter().any(|e| e.kind == EnemyKind::Mimic), twist == Twist::Betrays);
    }
}

#[test]
fn whoever_stands_with_the_squad_comes_along_and_what_came_along_gets_off_again() {
    for twist in [Twist::Eaten, Twist::Betrays] {
        let w = face_to_face(twist);
        let aboard = w.en.aboard(&w.sim);
        assert_eq!(aboard.iter().map(|a| (a.name, a.real)).collect::<Vec<_>>(), [("Wade", twist == Twist::Eaten)]);
    }
    let mut w = World::new(MapId::Site09, 3, &[[-37.0, 73.0]]);
    w.tick(|_| Default::default());
    assert!((0..20).any(|_| w.en.disembark(&mut w.sim)), "it never found a place to get off");
    let e = w.en.list.iter().find(|e| e.kind == EnemyKind::Mimic).unwrap();
    assert!((e.pos - w.sim.players[0].m.pos).length() > 15.0);
}
