//! CS19 acceptance: the Widowmaker. A tree between the trunks until somebody is loud; a step at a time, never while watched;
//! a grab within reach; fire sends it away; never counted, never needed, one per match, only where there are woods.
use std::sync::Arc;

use horror_server::constants::*;
use horror_server::design::DESIGN;
use horror_server::enemies::haunt::Haunts;
use horror_server::enemies::{EnemySystem, Hit};
use horror_server::maps;
use horror_server::noise::{NoiseEvent, NoiseKind};
use horror_server::protocol::*;
use horror_server::sim::Sim;
use horror_server::tape;
use horror_server::toys;
use horror_server::tune::{self, T};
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
    fn noise(&mut self, kind: NoiseKind, source: u32, pos: [f32; 3], radius: f32) {
        let tick = self.sim.tick + 1;
        self.sim.noise.push(NoiseEvent { tick, kind, source, pos, radius });
    }
    fn spawn(&mut self, kind: EnemyKind, x: f32, z: f32) -> u32 {
        let y = self.sim.data.height_at(x, z);
        self.en.spawn(&self.sim, kind, Vector::new(x, y, z)).unwrap()
    }
    fn at(&self, id: u32) -> Vector {
        self.en.get(id).unwrap().pos
    }
}

#[test]
fn where_there_are_woods_there_is_one_more_and_the_six_keep_their_numbers() {
    // Pinefall: the six pick two or three, and one Widowmaker comes later.
    let mut w = World::new(MapId::Pinefall, 7, &[[-86.0, 80.0]]);
    let mut h = Haunts::choose(&mut w.sim, false);
    assert!((2..=3).contains(&h.pool.len()), "the six changed: {:?}", h.pool);
    assert!(!h.pool.contains(&ArchetypeId::Widowmaker));
    for _ in 0..(80.0 * TICK_HZ as f32) as usize {
        h.tick(&mut w.sim, &mut w.en, true, DT);
    }
    let widows: Vec<&_> = w.en.list.iter().filter(|e| e.kind == EnemyKind::Widowmaker).collect();
    assert_eq!(widows.len(), 1, "a Widowmaker never came, or more than one did");
    assert_eq!(widows[0].state, EnemyState::Stalk);
    assert_eq!(w.en.alive(), 0, "the Widowmaker is counted as something to kill");
    assert_eq!(w.en.spent(), 0.0);
    // Asking again spawns no second one.
    assert!(w.en.send_haunter(&mut w.sim, EnemyKind::Widowmaker));
    assert_eq!(w.en.list.iter().filter(|e| e.kind == EnemyKind::Widowmaker).count(), 1);

    // St. Jude has dead trees in its yards, and no Widowmaker.
    let mut w = World::new(MapId::StJude, 7, &[[0.0, 0.0]]);
    let h = Haunts::choose(&mut w.sim, false);
    assert!((2..=3).contains(&h.pool.len()));
    let mut h = h;
    for _ in 0..(80.0 * TICK_HZ as f32) as usize {
        h.tick(&mut w.sim, &mut w.en, true, DT);
    }
    assert!(w.en.list.iter().all(|e| e.kind != EnemyKind::Widowmaker));
}

#[test]
fn it_waits_between_trunks_24_to_40_m_from_the_squad_and_out_of_sight() {
    let mut w = World::new(MapId::Pinefall, 7, &[[-86.0, 80.0]]);
    // Looking north across the clearing.
    w.step(|_| InputFrame { yaw: 0.4, ..Default::default() });
    assert!(w.en.send_haunter(&mut w.sim, EnemyKind::Widowmaker));
    let e = w.en.list.iter().find(|e| e.kind == EnemyKind::Widowmaker).unwrap();
    let p = w.sim.players[0].m.pos;
    let d = (e.pos.x - p.x).hypot(e.pos.z - p.z);
    assert!((24.0..=40.0).contains(&d), "came from {d} m");
    let trunks = w.sim.data.trees.iter().filter(|t| (t.p[0] - e.pos.x).hypot(t.p[2] - e.pos.z) < 7.0).count();
    assert!(trunks >= 2, "not between trunks: {trunks} near");
    assert!(!w.en.seen(&w.sim, e.pos), "it came in view");
    assert_eq!(e.state, EnemyState::Stalk);
}

#[test]
fn only_loud_things_move_it_and_never_while_a_lens_is_on_it() {
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let id = w.spawn(EnemyKind::Widowmaker, 0.0, -30.0);
    w.tick();
    assert_eq!(w.en.get(id).unwrap().state, EnemyState::Stalk);
    let from = w.at(id);
    // Quiet feet: it is a tree.
    w.run(2.0);
    assert!((w.at(id) - from).length() < 0.01, "it moved without a sound");

    let pid = w.sim.players[0].pid;
    let measure = |w: &mut World, sec: f32| -> (usize, f32) {
        let start = w.at(id);
        let mut episodes = 0;
        let mut was = w.en.get(id).unwrap().state;
        for _ in 0..(sec * TICK_HZ as f32).round() as usize {
            w.tick();
            let s = w.en.get(id).unwrap().state;
            if s == EnemyState::Chase && was != EnemyState::Chase {
                episodes += 1;
            }
            was = s;
        }
        (episodes, (w.at(id) - start).length())
    };
    // A shot: three steps.
    w.noise(NoiseKind::Gunshot, pid, [0.0, 1.5, 0.0], 70.0);
    let (n, moved) = measure(&mut w, 2.0);
    assert_eq!(n, 3, "a shot was not three steps");
    assert!((moved - 3.0 * tune::get(T::WidowStep)).abs() < 0.5, "shot moved it {moved} m");
    assert_eq!(w.en.get(id).unwrap().state, EnemyState::Stalk);
    // A trap scream: two steps.
    tape::scream(&mut w.sim, 0);
    let (n, moved) = measure(&mut w, 2.0);
    assert_eq!(n, 2, "a scream was not two steps");
    assert!((moved - 2.0 * tune::get(T::WidowStep)).abs() < 0.5, "scream moved it {moved} m");
    // A shout: one step.
    w.noise(NoiseKind::Voice, pid, [0.0, 1.5, 0.0], 25.0);
    let (n, moved) = measure(&mut w, 1.5);
    assert_eq!(n, 1, "a shout was not one step");
    assert!((moved - tune::get(T::WidowStep)).abs() < 0.5, "shout moved it {moved} m");
    // A run: one step.
    w.noise(NoiseKind::Step, pid, [0.0, 0.0, 0.0], tune::get(T::StepRun));
    let (n, _) = measure(&mut w, 1.5);
    assert_eq!(n, 1, "a run was not one step");

    // Looking at it from near: held still, and then one step only in view.
    let mut w = World::new(MapId::Flat, 7, &[[0.0, 0.0]]);
    let id = w.spawn(EnemyKind::Widowmaker, 0.0, -18.0);
    w.tick();
    let look = |_: usize| InputFrame { yaw: std::f32::consts::PI, ..Default::default() };
    let away = |_: usize| InputFrame::default();
    w.step(look);
    let pid = w.sim.players[0].pid;
    let from = w.at(id);
    w.noise(NoiseKind::Gunshot, pid, [0.0, 1.5, 0.0], 70.0);
    for _ in 0..60 {
        w.step(look);
    }
    assert!((w.at(id) - from).length() < 0.01, "it moved in front of a lens");
    // Look away: one step begins. Turn back mid-step: that one finishes, then it is a tree again.
    w.step(away);
    let mut seen_step = false;
    for _ in 0..40 {
        w.step(away);
        if w.en.get(id).unwrap().state == EnemyState::Chase {
            seen_step = true;
            break;
        }
    }
    assert!(seen_step, "it never stepped once the lens looked away");
    for _ in 0..4 {
        w.step(away);
    }
    for _ in 0..120 {
        w.step(look);
    }
    let moved = (w.at(id) - from).length();
    assert!((moved - tune::get(T::WidowStep)).abs() < 0.5, "it took more than one step in view: {moved} m");
    // Look away again and the two it still owes are taken.
    for _ in 0..60 {
        w.step(away);
    }
    assert!((w.at(id) - from).length() > 2.5 * tune::get(T::WidowStep), "the rest of the three steps never came");
}

#[test]
fn within_reach_the_next_loud_thing_is_a_grab_and_blows_or_fire_free_them() {
    // Blows get the victim out, and it is a tree again somewhere else.
    let mut w = World::new(MapId::Pinefall, 7, &[[-86.0, 80.0]]);
    let id = w.spawn(EnemyKind::Widowmaker, -83.0, 80.0);
    w.tick();
    let pid = w.sim.players[0].pid;
    let p = w.sim.players[0].m.pos;
    assert!((w.at(id) - p).length() <= tune::get(T::WidowReach));
    w.noise(NoiseKind::Gunshot, pid, [p.x, p.y + 1.5, p.z], 70.0);
    for _ in 0..(1.5 * TICK_HZ as f32) as usize {
        w.tick();
        if w.sim.players[0].grabbed_by != 0 {
            break;
        }
    }
    assert_eq!(w.sim.players[0].grabbed_by, id, "it did not fold over them");
    assert_eq!(w.en.get(id).unwrap().state, EnemyState::Grab);
    let at = w.at(id);
    w.sim.enemy_hits.push(Hit { id, by: pid, weapon: 2, dmg: 70.0, at: at + Vector::Y * 1.5, dir: Vector::X, knock: 0.0 });
    w.tick();
    assert_eq!(w.sim.players[0].grabbed_by, 0, "blows did not get them out");
    assert!(w.log.iter().any(|e| matches!(e, GameEvent::GrabEnd { saved: true, .. })));
    let e = w.en.get(id).unwrap();
    assert_eq!(e.state, EnemyState::Stalk);
    let p = w.sim.players[0].m.pos;
    let d = (e.pos.x - p.x).hypot(e.pos.z - p.z);
    assert!((e.pos - at).length() > 10.0 && (24.0..=40.0).contains(&d), "it did not leave to another tree: {d} m");
    assert!(!w.en.seen(&w.sim, e.pos));

    // A burning flare gets the victim out too.
    let mut w = World::new(MapId::Pinefall, 7, &[[-86.0, 80.0], [-80.0, 80.0]]);
    let id = w.spawn(EnemyKind::Widowmaker, -83.0, 80.0);
    w.tick();
    let pid = w.sim.players[0].pid;
    let p = w.sim.players[0].m.pos;
    w.noise(NoiseKind::Gunshot, pid, [p.x, p.y + 1.5, p.z], 70.0);
    for _ in 0..(1.5 * TICK_HZ as f32) as usize {
        w.tick();
        if w.sim.players[0].grabbed_by != 0 {
            break;
        }
    }
    assert!(w.sim.players[0].grabbed_by == id);
    // The other one lights a flare and it lands in the tree's face.
    w.sim.players[1].nades[0] = 2;
    w.sim.players[1].throw_press = 1;
    horror_server::throw::throw(&mut w.sim, 1);
    assert_eq!(w.sim.thrown.len(), 1, "no flare was thrown");
    let at = w.at(id);
    w.sim.thrown[0].pos = at + Vector::new(1.0, 0.5, 0.0);
    w.tick();
    assert_eq!(w.sim.players[0].grabbed_by, 0, "a flare did not get them out");
    assert!(w.log.iter().any(|e| matches!(e, GameEvent::GrabEnd { saved: true, .. })));
    assert!(w.en.get(id).unwrap().state == EnemyState::Stalk);
    assert!((w.at(id) - at).length() > 10.0, "it stayed beside the fire");

    // Fire alone sends it away: within seven metres of the camp fire it goes.
    let mut w = World::new(MapId::Pinefall, 7, &[[-92.0, 92.0]]);
    let fire = w.sim.data.landmarks.iter().find(|l| l.key == "campfire").map(|l| Vector::from(l.p)).unwrap();
    let id = w.spawn(EnemyKind::Widowmaker, fire.x, fire.z + 3.0);
    let before = w.at(id);
    w.tick();
    let e = w.en.get(id).unwrap();
    assert_eq!(e.state, EnemyState::Stalk);
    assert!((e.pos - before).length() > 10.0, "it stayed by the fire");
    assert!((e.pos.x - fire.x).hypot(e.pos.z - fire.z) > tune::get(T::WidowFire), "it moved to the fire");
}

#[test]
fn shot_apart_it_is_a_tree_again_somewhere_else_never_dead() {
    let mut w = World::new(MapId::Pinefall, 7, &[[-86.0, 80.0]]);
    let id = w.spawn(EnemyKind::Widowmaker, -80.0, 80.0);
    w.tick();
    let pid = w.sim.players[0].pid;
    for _ in 0..12 {
        let at = w.at(id) + Vector::Y * 1.0;
        w.sim.enemy_hits.push(Hit { id, by: pid, weapon: 1, dmg: 22.0, at, dir: Vector::Z, knock: 0.0 });
        w.tick();
        if w.en.get(id).unwrap().state == EnemyState::Recoil {
            break;
        }
    }
    assert_eq!(w.en.get(id).unwrap().state, EnemyState::Recoil, "shot enough it did not reel");
    assert!(w.log.iter().any(|e| matches!(e, GameEvent::Haunt { what: "stagger", .. })));
    w.run(DESIGN.archetypes[&ArchetypeId::Widowmaker].recoil_sec + 0.3);
    let e = w.en.get(id).expect("the Widowmaker vanished instead of standing again");
    assert_eq!(e.state, EnemyState::Stalk);
    let p = w.sim.players[0].m.pos;
    let d = (e.pos.x - p.x).hypot(e.pos.z - p.z);
    assert!((24.0..=40.0).contains(&d), "stood again {d} m away");
    assert!(!w.en.seen(&w.sim, e.pos));
    assert!(w.en.away.is_empty(), "it went into the haunters' away list");
}

#[test]
fn thirty_five_hosts_with_a_widowmaker_still_tick_under_two_ms() {
    let mut w = World::new(MapId::Pinefall, 7, &[[-86.0, 80.0], [-84.0, 80.0], [-86.0, 82.0], [-84.0, 82.0], [-85.0, 81.0]]);
    let kinds = [EnemyKind::Shrieker, EnemyKind::Lurker, EnemyKind::Mimic, EnemyKind::Crawler, EnemyKind::Brute];
    for k in 0..35 {
        let a = k as f32 * 2.399;
        let (x, z) = (-86.0 + a.sin() * 26.0, 80.0 + a.cos() * 26.0);
        if k == 34 {
            w.en.send_haunter(&mut w.sim, EnemyKind::Widowmaker);
        } else {
            w.en.spawn(&w.sim, kinds[k % kinds.len()], Vector::new(x, 0.0, z));
        }
    }
    assert!(w.en.list.iter().any(|e| e.kind == EnemyKind::Widowmaker));
    let pid = w.sim.players[0].pid;
    for _ in 0..30 {
        w.sim.step(DT);
        w.en.tick(&mut w.sim, DT);
    }
    let n = 150;
    let start = std::time::Instant::now();
    for t in 0..n {
        for p in &mut w.sim.players {
            p.hp = MAX_HP;
            let seq = p.ack + 1;
            p.queue.push_back(InputFrame { seq, ..Default::default() });
        }
        if t % 15 == 0 {
            let tick = w.sim.tick + 1;
            w.sim.noise.push(NoiseEvent { tick, kind: NoiseKind::Gunshot, source: pid, pos: [-86.0, 1.5, 80.0], radius: 70.0 });
        }
        w.sim.step(DT);
        w.en.tick(&mut w.sim, DT);
    }
    let each = start.elapsed().as_secs_f64() * 1000.0 / n as f64;
    assert!(each < 2.0, "35 hosts with a Widowmaker took {each:.2} ms a tick");
}

/// Camp Endless is all gunfire; there it would never be a tree.
#[test]
fn survival_has_no_widowmaker() {
    use horror_server::protocol::Mode;
    for (mode, there) in [(Mode::Survival, false), (Mode::Story1, true)] {
        let mut room = horror_server::room::Room::new("WIDOW".into(), 5, true);
        room.mode = mode;
        room.start_match();
        assert_eq!(room.haunts.widow, there, "{mode:?}");
    }
}
