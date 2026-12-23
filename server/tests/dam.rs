//! CS08 acceptance: tunnels, trolley, lockers, grenades, drums and the drop.
use std::sync::Arc;

use horror_server::breakables;
use horror_server::collapse::{self, CRACK};
use horror_server::constants::*;
use horror_server::enemies::EnemySystem;
use horror_server::locker;
use horror_server::maps::{self, site09};
use horror_server::nav::Nav;
use horror_server::protocol::*;
use horror_server::rails;
use horror_server::sim::Sim;
use horror_server::throw;
use rapier3d::prelude::*;

const PI: f32 = std::f32::consts::PI;

struct World {
    sim: Sim,
    en: EnemySystem,
    log: Vec<GameEvent>,
}
impl World {
    fn new(at: &[[f32; 3]]) -> Self {
        let data = Arc::new(maps::build(MapId::Site09, 7));
        let (mut sim, en) = (Sim::new(data.clone()), EnemySystem::new(&data));
        for (i, [x, z, yaw]) in at.iter().enumerate() {
            sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), 0, i as u8, ([*x, data.height_at(*x, *z) + 0.03, *z], *yaw));
            sim.players[i].connected = true;
            sim.players[i].refill();
        }
        sim.phys.step();
        World { sim, en, log: vec![] }
    }
    fn run(&mut self, ticks: usize, f: impl Fn(usize) -> InputFrame) {
        for _ in 0..ticks {
            for i in 0..self.sim.players.len() {
                let seq = self.sim.players[i].ack + 1;
                self.sim.players[i].queue.push_back(InputFrame { seq, ..f(i) });
            }
            self.sim.step(DT);
            self.en.tick(&mut self.sim, DT);
            rails::step(&mut self.sim, &self.en, DT);
            collapse::step(&mut self.sim, &self.en, DT);
            locker::step(&mut self.sim, &self.en);
            self.log.append(&mut self.sim.events);
        }
    }
    fn index(&self, id: u32) -> usize {
        self.sim.breakables.iter().position(|b| b.id == id).unwrap()
    }
    fn bring_down(&mut self, t: usize) {
        for id in self.sim.data.tunnels[t].supports {
            let k = self.index(id);
            breakables::damage(&mut self.sim, k, 999.0, Vector::ZERO, Vector::ZERO);
        }
    }
}

/// Whatever falls in, in whatever order, everybody still gets everywhere.
#[test]
fn no_order_of_sealing_tunnels_cuts_anybody_off() {
    for seed in 0..20 {
        let w = maps::build(MapId::Site09, seed);
        let mut nav = Nav::new(&w);
        for sealed in 0..1u32 << w.tunnels.len() {
            let shut = |id: u32| w.tunnels.iter().enumerate().any(|(k, t)| t.rock == id && sealed & (1 << k) != 0);
            nav.sync(|id| !shut(id));
            let mut seen = std::collections::HashSet::new();
            let mut todo = vec![(92, 12)];
            while let Some((x, z)) = todo.pop() {
                if nav.walkable([x as f32 + 0.5, z as f32 + 0.5], 0) && seen.insert((x, z)) {
                    todo.extend([(x + 1, z), (x - 1, z), (x, z + 1), (x, z - 1)]);
                }
            }
            let near = |x: f32, z: f32| (-1..=1).any(|a| (-1..=1).any(|b| seen.contains(&(x.floor() as i32 + a, z.floor() as i32 + b))));
            for (name, x, z) in [("core", site09::CORE[0], site09::CORE[1]), ("lift", 78.0, -84.0), ("spill", 82.0, -106.0), ("east", 105.0, -40.0), ("east end", 105.0, -66.0), ("west end", 66.0, -68.0), ("yard", 66.0, 57.0), ("exit", 122.0, 4.0), ("rail", 88.0, -52.0)] {
                assert!(near(x, z), "seed {seed}, sealed {sealed:b}: no way to {name}");
            }
        }
    }
}

#[test]
fn a_tunnel_cracks_then_shuts_and_throws_out_who_is_under_it() {
    let mut w = World::new(&[[66.0, -55.6, 0.0], [66.0, -48.0, 0.0]]);
    let id = w.en.spawn(&w.sim, EnemyKind::Crawler, Vector::new(66.0, 0.0, -56.6)).unwrap();
    w.bring_down(0);
    let rock = w.index(w.sim.data.tunnels[0].rock);
    w.run((CRACK * 30.0) as usize - 2, |_| Default::default());
    assert!(w.sim.breakables[rock].on, "shut too soon");
    w.run(6, |_| Default::default());
    assert!(!w.sim.breakables[rock].on && w.sim.breakables[rock].collider.is_some());
    let p = &w.sim.players[0];
    assert!((p.m.pos.z + 56.0).abs() > 1.8 && !p.dead && p.hp < MAX_HP, "{:?}", p.m.pos);
    assert_eq!(w.sim.players[1].hp, MAX_HP);
    assert!(w.en.get(id).is_none_or(|e| e.hp <= 0.0));
    let done: Vec<bool> = w.log.iter().filter_map(|e| if let GameEvent::Collapse { done, .. } = e { Some(*done) } else { None }).collect();
    assert_eq!(done, [false, true]);
}

#[test]
fn hands_move_the_trolley_it_carries_the_core_and_never_leaves_the_line() {
    let mut w = World::new(&[[91.6, -29.6, PI]]);
    let line = w.sim.data.rails[0].clone();
    let (len, dir) = (rails::length(&line), rails::at(&line, 5.0).1);
    let yaw = dir.x.atan2(dir.z);
    let from = w.sim.trolleys[0].s;
    w.run(150, |_| InputFrame { move_z: 1.0, yaw, ..Default::default() });
    assert!(w.sim.trolleys[0].s > from + 4.0, "it did not move: {}", w.sim.trolleys[0].s);
    // A push it could never get from hands: to the end of the line, and through whoever stands there.
    let (p, _) = rails::at(&line, 30.0);
    w.sim.teleport(0, (p.into(), 0.0));
    (w.sim.trolleys[0].s, w.sim.trolleys[0].v) = (20.0, 10.0);
    for _ in 0..240 {
        w.run(1, |_| Default::default());
        let t = &w.sim.trolleys[0];
        assert!((0.0..=len).contains(&t.s) && t.v.abs() <= 11.0);
    }
    assert!(w.sim.players[0].hp < MAX_HP);
    assert_eq!(w.log.iter().filter(|e| matches!(e, GameEvent::TrolleyHit { target: 1, .. })).count(), 1);
}

#[test]
fn a_quiet_player_in_a_locker_is_passed_by_a_loud_or_lit_one_is_not() {
    for (what, voice, light) in [("quiet", 0u8, false), ("loud", 200, false), ("lit", 0, true)] {
        let mut w = World::new(&[[92.0, 10.0, 0.0]]);
        let k = w.sim.data.interacts.iter().position(|t| t.kind == InteractKind::Locker && (t.p[0] - 92.0).hypot(t.p[2] - 28.0) < 12.0).unwrap();
        let t = w.sim.data.interacts[k].clone();
        w.sim.players[0].voice_level = voice;
        locker::enter(&mut w.sim, 0, k);
        w.run(3, |_| InputFrame { flashlight: light, ..Default::default() });
        assert_eq!(w.sim.players[0].locker, t.id);
        let id = w.en.spawn(&w.sim, EnemyKind::Shrieker, Vector::new(t.p[0] - 4.0, 0.0, t.p[2] + 5.0)).unwrap();
        w.en.hunt(&w.sim, id, 1, 3.0);
        w.run(300, |_| InputFrame { flashlight: light, ..Default::default() });
        let hurt = w.sim.players[0].hp < MAX_HP;
        assert_eq!(hurt, what != "quiet", "{what}");
        assert_eq!(w.sim.players[0].locker == 0, what != "quiet", "{what}");
        if what == "quiet" {
            w.run(1, |_| InputFrame { revive: true, ..Default::default() });
            let p = w.sim.players[0].m.pos;
            assert!(w.sim.players[0].locker == 0 && (p.x - t.p[0]).hypot(p.z - t.p[2]) > 0.8, "could not get out");
        }
    }
}

#[test]
fn grenades_bounce_and_drums_go_off_in_a_row() {
    let mut w = World::new(&[[66.0, 57.0, 0.0]]);
    w.run(1, |_| InputFrame { throw_kind: 2, yaw: PI, pitch: -0.45, ..Default::default() });
    assert_eq!((w.sim.thrown.len(), w.sim.players[0].nades[1]), (1, 0));
    let mut low = f32::MAX;
    for _ in 0..90 {
        w.sim.players[0].hp = MAX_HP;
        w.run(1, |_| InputFrame { yaw: PI, ..Default::default() });
        if let Some(t) = w.sim.thrown.first() {
            low = low.min(t.pos.y - w.sim.data.height_at(t.pos.x, t.pos.z));
        }
    }
    assert!(low > -0.05 && w.sim.thrown.is_empty(), "{low}");
    assert!(w.log.iter().any(|e| matches!(e, GameEvent::Explosion { .. })), "it never went off");
    let id = w.en.spawn(&w.sim, EnemyKind::Crawler, Vector::new(66.0, 0.0, 47.0)).unwrap();
    w.run(1, |_| Default::default());
    throw::explode(&mut w.sim, Vector::new(66.0, 0.3, 45.0), 6.5, 160.0, 14.0, 1, 70.0);
    w.run(1, |_| Default::default());
    assert!(w.en.get(id).is_none_or(|e| e.hp <= 0.0), "it hurt nobody");
    let bang = |w: &World| w.log.iter().filter(|e| matches!(e, GameEvent::Explosion { .. })).count();
    let before = bang(&w);
    let k = w.sim.data.breakables.iter().position(|b| b.kind == BreakableKind::Drum && (b.p[0] - 75.0).abs() < 0.1).unwrap();
    breakables::damage(&mut w.sim, k, 50.0, Vector::ZERO, Vector::ZERO);
    w.run(4, |_| Default::default());
    assert_eq!(bang(&w) - before, 2, "its neighbour stayed whole");
}

#[test]
fn falling_from_the_crest_is_one_death() {
    let mut w = World::new(&[[16.0, 60.0, PI]]);
    w.run(150, |_| InputFrame { move_z: 1.0, sprint: true, jump: true, yaw: PI, ..Default::default() });
    let p = &w.sim.players[0];
    assert!(p.dead && p.m.pos.y < -9.0, "{:?} dead {}", p.m.pos, p.dead);
    assert_eq!(w.log.iter().filter(|e| matches!(e, GameEvent::PlayerDied { .. })).count(), 1);
}

#[test]
fn a_flare_keeps_lurkers_off_calls_shriekers_and_burns_through_a_drum() {
    let mut w = World::new(&[[66.0, 57.0, 0.0]]);
    let (x, z) = w.sim.data.breakables.iter().find(|b| b.kind == BreakableKind::Drum && (b.p[0] - 75.0).abs() < 0.1).map(|b| (b.p[0], b.p[2])).unwrap();
    // The hand stands beside it and drops the flare at its foot.
    w.sim.teleport(0, ([x - 1.6, 0.03, z], 0.0));
    let lurker = w.en.spawn(&w.sim, EnemyKind::Lurker, Vector::new(x - 6.0, 0.0, z - 5.0)).unwrap();
    let shrieker = w.en.spawn(&w.sim, EnemyKind::Shrieker, Vector::new(x - 4.0, 0.0, z - 22.0)).unwrap();
    let far = |w: &World, id| w.en.get(id).map(|e| (e.pos.x - x).hypot(e.pos.z - z)).unwrap();
    let s = far(&w, shrieker);
    w.run(1, |_| InputFrame { throw_kind: 1, yaw: PI * 0.5, pitch: -0.9, ..Default::default() });
    w.run(60, |_| InputFrame { yaw: PI * 0.5, ..Default::default() });
    let lies = w.sim.thrown[0].pos;
    let off = w.en.get(lurker).map(|e| (e.pos - lies).length()).unwrap();
    assert!(off > 7.0, "the lurker is {off} m from the flare at {lies:?}");
    assert!(far(&w, shrieker) < s - 3.0, "the shrieker stayed away");
    w.sim.thrown[0].pos = Vector::new(x - 0.5, 0.1, z);
    w.run(75, |_| InputFrame { yaw: PI * 0.5, ..Default::default() });
    assert!(w.log.iter().any(|e| matches!(e, GameEvent::Explosion { .. })), "the drum never went off");
}
