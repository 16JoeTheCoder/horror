//! CS08 acceptance: torches that fail, and monsters that think a little.
use std::sync::Arc;

use horror_server::breakables;
use horror_server::constants::*;
use horror_server::director::Loot;
use horror_server::enemies::EnemySystem;
use horror_server::enemies::predator::{RATTLE_GAP, RATTLES};
use horror_server::maps;
use horror_server::protocol::*;
use horror_server::sim::Sim;
use horror_server::torch::{self, Faults};
use rapier3d::prelude::*;

struct World {
    sim: Sim,
    en: EnemySystem,
    log: Vec<GameEvent>,
}
impl World {
    fn new(map: MapId, at: &[[f32; 3]]) -> Self {
        let mut data = maps::build(map, 7);
        data.props.clear();
        let data = Arc::new(data);
        let (mut sim, en) = (Sim::new(data.clone()), EnemySystem::new(&data));
        for (i, [x, z, yaw]) in at.iter().enumerate() {
            sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), 0, i as u8, ([*x, data.height_at(*x, *z), *z], *yaw));
            sim.players[i].connected = true;
            sim.players[i].refill();
        }
        sim.phys.step();
        World { sim, en, log: vec![] }
    }
    fn run(&mut self, ticks: usize, f: impl Fn(usize, &Sim) -> InputFrame) {
        for _ in 0..ticks {
            for i in 0..self.sim.players.len() {
                let seq = self.sim.players[i].ack + 1;
                let keys = f(i, &self.sim);
                self.sim.players[i].queue.push_back(InputFrame { seq, flashlight: true, weapon_slot: 1, ..keys });
            }
            self.sim.step(DT);
            self.en.tick(&mut self.sim, DT);
            self.log.append(&mut self.sim.events);
        }
    }
    fn heard(&self) -> usize {
        self.sim.noise.recent().filter(|n| n.kind == horror_server::noise::NoiseKind::Torch).count()
    }
}
fn look(yaw: f32) -> impl Fn(usize, &Sim) -> InputFrame {
    move |_, _| InputFrame { yaw, ..Default::default() }
}

#[test]
fn a_torch_runs_down_never_out_and_the_crank_fills_it_loudly() {
    let mut w = World::new(MapId::Camp, &[[0.0, 10.0, 0.0]]);
    w.run(2, look(0.0));
    assert_eq!(w.sim.players[0].torch.beam, 1.0);
    w.sim.players[0].torch.charge = 0.0;
    w.run(30, look(0.0));
    let low = w.sim.players[0].torch.beam;
    assert!((0.1..0.4).contains(&low) && w.heard() == 0, "{low}");
    w.run(130, |_, _| InputFrame { crank: true, fire: true, ..Default::default() });
    let p = &w.sim.players[0];
    assert!(p.torch.charge > 0.95 && p.torch.beam == 1.0 && w.heard() > 0);
    assert!(!w.log.iter().any(|e| matches!(e, GameEvent::ShotFx { .. })), "both hands are on the crank");
}

#[test]
fn a_failing_torch_comes_back_by_cranking_by_hitting_by_waiting_and_by_a_friend() {
    let dead = |w: &mut World| w.sim.players[0].torch.break_for(TorchFault::Dead, 20.0);
    let until = |w: &mut World, f: &dyn Fn(usize, &Sim) -> InputFrame| {
        for t in 0..900 {
            if w.sim.players[0].torch.fault == TorchFault::None {
                return t as f32 * DT;
            }
            w.run(1, f);
        }
        99.0
    };
    let mut w = World::new(MapId::Camp, &[[0.0, 10.0, 0.0]]);
    dead(&mut w);
    w.run(1, look(0.0));
    assert_eq!(w.sim.players[0].torch.beam, 0.0);
    assert!((18.0..21.0).contains(&until(&mut w, &look(0.0))));
    dead(&mut w);
    assert!(until(&mut w, &|_, _| InputFrame { crank: true, ..Default::default() }) < 3.0);
    let mut hits = 0.0;
    for _ in 0..12 {
        dead(&mut w);
        hits += until(&mut w, &|_, s| InputFrame { crank: s.tick % 16 < 2, ..Default::default() });
    }
    assert!(hits / 12.0 < 5.0, "hitting it takes {} s", hits / 12.0);
    // Somebody shining at you steadies your hands.
    let mut w = World::new(MapId::Camp, &[[0.0, 10.0, 0.0], [0.0, 5.0, 0.0]]);
    dead(&mut w);
    assert!(until(&mut w, &look(0.0)) < 8.0);
}

#[test]
fn a_spike_breaks_one_or_two_torches_and_never_all_of_them() {
    let at: Vec<[f32; 3]> = (0..4).map(|i| [i as f32 * 4.0 - 6.0, 10.0, 0.0]).collect();
    let mut w = World::new(MapId::Camp, &at);
    w.run(2, look(0.0));
    let (mut f, mut spells) = (Faults::default(), 0);
    for _ in 0..60 * 60 * TICK_HZ as usize / 10 {
        f.tick(&mut w.sim, true, DT * 10.0);
        let broken = w.sim.players.iter().filter(|p| p.torch.fault != TorchFault::None).count();
        assert!(broken <= 2, "{broken} at once");
        if broken > 0 {
            spells += 1;
            w.sim.players.iter_mut().for_each(|p| p.torch.break_for(TorchFault::None, 0.0));
        }
        w.sim.players.iter_mut().for_each(|p| p.torch.beam = 1.0);
    }
    assert!((25..=62).contains(&spells), "{spells} spells in an hour");
}

#[test]
fn a_beam_makes_a_crawler_dart_aside_until_it_is_too_near() {
    let far = |lit: bool| {
        let mut w = World::new(MapId::Camp, &[[0.0, 10.0, PI]]);
        let id = w.en.spawn(&w.sim, EnemyKind::Crawler, Vector::new(0.0, 0.0, -8.0)).unwrap();
        w.en.hunt(&w.sim, id, 1, 20.0);
        let (mut side, mut came) = (0.0f32, f32::MAX);
        for _ in 0..180 {
            w.run(1, look(if lit { PI } else { 0.0 }));
            let Some(e) = w.en.get(id) else { break };
            came = came.min((e.pos - w.sim.players[0].m.pos).length());
            if (e.pos - w.sim.players[0].m.pos).length() > 5.0 {
                side = side.max(e.pos.x.abs());
            }
        }
        assert!(came < 2.2 && w.sim.players[0].hp == MAX_HP, "it comes, and it no longer bites");
        side
    };
    // The fire is in the way of both.
    let (lit, dark) = (far(true), far(false));
    assert!(lit > dark + 0.8, "lit {lit}, dark {dark}");
}

const PI: f32 = std::f32::consts::PI;

#[test]
fn of_three_one_makes_the_noise_and_one_comes_from_behind() {
    let mut w = World::new(MapId::Camp, &[[0.0, 8.0, 0.0]]);
    let mut ids = vec![];
    for (kind, x) in [(EnemyKind::Crawler, -2.0), (EnemyKind::Crawler, 2.0), (EnemyKind::Lurker, 5.0)] {
        let id = w.en.spawn(&w.sim, kind, Vector::new(x, 0.0, 26.0)).unwrap();
        w.en.hunt(&w.sim, id, 1, 30.0);
        ids.push(id);
    }
    let mut behind = false;
    for _ in 0..240 {
        w.sim.players[0].hp = MAX_HP;
        w.run(1, look(0.0));
        behind |= w.en.get(ids[2]).is_some_and(|e| e.pos.z < w.sim.players[0].m.pos.z - 1.5);
    }
    assert!(w.log.iter().any(|e| matches!(e, GameEvent::Decoy { .. })), "nobody made a noise");
    assert!(behind, "nobody came round");
}

#[test]
fn a_handle_is_tried_three_times_before_a_door_breaks() {
    let mut w = World::new(MapId::Endless, &[[0.0, 6.0, 0.0]]);
    let (k, d) = w.sim.data.breakables.iter().enumerate().find(|(_, b)| b.kind == BreakableKind::Door).map(|(k, b)| (k, b.clone())).unwrap();
    let (s, c) = d.yaw.sin_cos();
    let at = |m: f32| [d.p[0] + s * m, d.p[2] + c * m];
    let [x, z] = at(-1.6);
    let y = w.sim.data.height_at(x, z);
    w.sim.teleport(0, ([x, y, z], 0.0));
    let [x, z] = at(6.0);
    let id = w.en.spawn(&w.sim, EnemyKind::Shrieker, Vector::new(x, 0.0, z)).unwrap();
    let full = w.sim.breakables[k].hp;
    let (mut first, mut hurt) = (None, None);
    for t in 0..900 {
        if t % 60 == 0 {
            w.en.hunt(&w.sim, id, 1, 10.0);
        }
        w.run(1, look(0.0));
        let beats = w.log.iter().filter(|e| matches!(e, GameEvent::Rattle { .. })).count();
        if beats > 0 && first.is_none() {
            first = Some(t);
        }
        if w.sim.breakables[k].hp < full {
            assert_eq!(beats, RATTLES as usize);
            hurt = Some(t);
            break;
        }
    }
    let (a, b) = (first.expect("never tried the handle"), hurt.expect("never broke in"));
    assert!((b - a) as f32 * DT > RATTLE_GAP * 2.5, "only {} ticks", b - a);
    let _ = breakables::hit_points;
}

#[test]
fn a_burning_torch_in_the_leaves_has_something_beside_it() {
    let mut w = World::new(MapId::Endless, &[[0.0, 10.0, 0.0]]);
    let at = w.sim.players[0].m.pos;
    assert!((0..20).any(|_| w.en.bait(&mut w.sim, at)));
    let torch = *w.sim.drops.iter().find(|d| d.what == Loot::Torch).unwrap();
    w.run(300, look(0.0));
    let e = w.en.list[0].clone();
    assert!((e.pos - torch.pos).length() < 9.0 && e.state == EnemyState::Idle, "it did not wait");
    let near = torch.pos + (torch.pos - e.pos).normalize() * 3.0;
    let y = w.sim.data.height_at(near.x, near.z);
    w.sim.teleport(0, ([near.x, y, near.z], 0.0));
    w.run(5, look(0.0));
    assert_eq!((w.en.list[0].target, w.en.list[0].state), (1, EnemyState::Chase));
    let _ = torch::REACH;
}
