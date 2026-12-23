//! CS09 acceptance: the people who were here before you, and what becomes of the dead.
use std::sync::Arc;

use horror_server::constants::*;
use horror_server::enemies::EnemySystem;
use horror_server::enemies::npc::Twist;
use horror_server::maps;
use horror_server::protocol::*;
use horror_server::sim::Sim;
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
