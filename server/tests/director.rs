//! CS04 acceptance: the Horror Director, the storm, the Lightning Rod and mercy ammo.
use std::sync::Arc;

use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::constants::*;
use horror_server::design::DESIGN;
use horror_server::director::{self, Beat, Director};
use horror_server::enemies::{EnemySystem, Hit, dist2};
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::sim::Sim;
use horror_server::storm::Storm;
use horror_server::world::WorldData;
use rapier3d::prelude::*;
use tokio::sync::mpsc;

fn world(seed: u32, squad: &[[f32; 2]]) -> (Sim, EnemySystem) {
    let data = Arc::new(WorldData::generate(seed));
    let (mut sim, enemies) = (Sim::new(data.clone()), EnemySystem::new(&data));
    for (i, [x, z]) in squad.iter().enumerate() {
        sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), 0, i as u8, ([*x, data.height_at(*x, *z), *z], 0.0));
        sim.players[i].connected = true;
    }
    sim.phys.step();
    (sim, enemies)
}

/// One simulated hour per seed without physics: spawns, distances and the rhythm are what counts.
/// A monster is taken out after half a minute, as a squad would.
fn hour(seed: u32) {
    let (mut sim, mut enemies) = world(seed, &[[0.0, 6.0], [2.0, 6.0], [-2.0, 6.0]]);
    let mut d = Director::default();
    let (mut seen, mut peak, mut known, mut born) = ([0u32; 4], 0u32, 0, vec![]);
    for t in 0..3600 * TICK_HZ as u64 {
        sim.tick = t;
        // Everyone slowly turns, so there is always somebody to surprise.
        for (i, p) in sim.players.iter_mut().enumerate() {
            p.m.yaw = t as f32 * 0.004 + i as f32 * 0.4;
        }
        d.tick(&mut sim, &mut enemies, 1.0, DT);
        seen[d.beat as usize] += 1;
        peak = if d.beat == Beat::Peak { peak + 1 } else { 0 };
        assert!(peak as f32 * DT <= 45.0, "seed {seed}: a peak of {} s", peak as f32 * DT);
        assert!((0.0..=1.0).contains(&d.tension));
        for e in enemies.list.iter().filter(|e| e.id > known) {
            assert!(t as f32 * DT > 35.0, "seed {seed}: a monster in the grace period");
            for p in &sim.players {
                let gap = dist2(p.m.pos, e.pos);
                assert!(gap >= DESIGN.director.min_spawn_dist, "seed {seed}: {:?} spawned {gap} m away", e.kind);
                let to = e.pos + Vector::Y - p.eye();
                let ahead = horror_server::combat::aim_dir(p.m.yaw, p.m.pitch).dot(to) / to.length() > 0.55;
                let open = sim.phys.query_pipeline_with_filter(QueryFilter::new()).cast_ray(&Ray::new(p.eye(), to), 1.0, true).is_none();
                assert!(!(ahead && open), "seed {seed}: {:?} appeared in plain view", e.kind);
            }
            born.push((e.id, t));
        }
        known = enemies.list.iter().map(|e| e.id).max().unwrap_or(0).max(known);
        if t.is_multiple_of(30) {
            born.retain(|b| t - b.1 < 900);
            enemies.list.retain(|e| born.iter().any(|b| b.0 == e.id));
        }
        sim.events.clear();
    }
    assert!(seen.iter().all(|n| *n > 60 * 30), "seed {seed}: beats {seen:?}");
    assert!(known > 40, "seed {seed}: only {known} monsters in an hour");
}

#[test]
fn fifty_hours_keep_their_rhythm_and_never_spawn_close_or_in_view() {
    let n = std::thread::available_parallelism().map_or(4, |n| n.get()).clamp(2, 8) as u32;
    std::thread::scope(|s| {
        for k in 0..n {
            s.spawn(move || (k..50).step_by(n as usize).for_each(hour));
        }
    });
}

#[test]
fn whoever_strays_is_hunted_at_least_twice_as_often() {
    let (mut sim, _) = world(3, &[[0.0, 6.0], [2.0, 6.0], [-2.0, 6.0], [0.0, 31.0]]);
    let d = Director::default();
    let mut n = [0u32; 4];
    for _ in 0..4000 {
        n[d.pick(&mut sim).unwrap()] += 1;
    }
    let grouped = n[..3].iter().max().unwrap();
    assert!(n[3] >= 2 * grouped, "{n:?}");
    sim.players[3].dead = true;
    assert!((0..500).all(|_| d.pick(&mut sim) != Some(3)), "hunts the dead");
}

#[test]
fn the_storm_comes_and_goes_and_thunder_masks_noise() {
    let (mut sim, mut enemies) = world(5, &[[0.0, 6.0]]);
    let mut s = Storm::default();
    let (mut calm, mut full, mut flashes, mut masked, mut last) = (0, 0, 0, 0, s.level);
    for _ in 0..30 * 60 * 20 {
        sim.mask_t = (sim.mask_t - DT).max(0.0);
        s.tick(&mut sim, &mut enemies, DT);
        assert!((s.level - last).abs() < 0.01, "the weather jumped");
        last = s.level;
        calm += u32::from(s.level < 0.2);
        full += u32::from(s.level > 0.95);
        masked += u32::from(sim.mask_t > 0.0);
        flashes += sim.events.iter().filter(|e| matches!(e, GameEvent::Lightning { .. })).count();
        assert!(!sim.events.iter().any(|e| matches!(e, GameEvent::Lightning { .. })) || s.level > 0.5, "lightning in fair weather");
        sim.events.clear();
    }
    assert!(calm > 30 * 60 && full > 30 * 60, "calm {calm}, full {full} ticks");
    assert!(flashes > 20 && masked as usize > flashes * 60, "{flashes} flashes masked {masked} ticks");
    // The mask itself: below a fifth of the normal radius.
    sim.mask_t = 1.0;
    sim.step(DT);
    let at = sim.players[0].eye().into();
    sim.noise.push(horror_server::noise::NoiseEvent { tick: sim.tick, kind: horror_server::noise::NoiseKind::Gunshot, source: 1, pos: at, radius: 45.0 });
    assert!(sim.noise.recent().last().unwrap().radius < 45.0 * 0.2);
}

#[test]
fn the_pipe_draws_lightning_outdoors_and_letting_go_in_time_always_saves_you() {
    for k in 0..200 {
        let (mut sim, mut enemies) = world(7, &[[0.0, 6.0]]);
        let mut s = Storm::default();
        s.on = false;
        // 0 holds on, 1 puts it away during the hum, 2 stands under a roof, 3 never drew it.
        let case = k % 4;
        sim.players[0].weapon = if case == 3 { 0 } else { 2 };
        if case == 2 {
            let p = sim.players[0].m.pos;
            sim.phys.colliders.insert(ColliderBuilder::cuboid(3.0, 0.2, 3.0).translation(Vector::new(p.x, p.y + 4.0, p.z)).collision_groups(horror_server::world::groups(horror_server::world::G_STATIC, Group::ALL)));
            sim.phys.step();
        }
        let near = enemies.spawn(&sim, EnemyKind::Shrieker, sim.players[0].m.pos + Vector::X * 3.0).unwrap();
        s.strike(&mut sim);
        assert_eq!(sim.events.iter().any(|e| matches!(e, GameEvent::RodHum { target: 1, .. })), case < 2, "case {case}");
        for t in 0..40 {
            if case == 1 && t == k / 4 % 29 {
                sim.players[0].weapon = 1;
            }
            s.tick(&mut sim, &mut enemies, DT);
        }
        let p = &sim.players[0];
        assert!(!p.dead, "a strike must never kill");
        assert_eq!(p.downed, case == 0, "case {case}, put away after {} ticks", k / 4 % 29);
        assert!(sim.events.iter().any(|e| matches!(e, GameEvent::Lightning { .. })));
        assert_eq!(enemies.get(near).unwrap().state == EnemyState::Stagger, case == 0);
    }
}

struct Seat {
    room: Room,
    rx: mpsc::Receiver<Utf8Bytes>,
}
fn seat() -> Seat {
    let (tx, rx) = mpsc::channel(60_000);
    let mut room = Room::new("TESTD".into(), 7, true);
    let pid = room.join(Identity { auth_id: "auth-0".into(), name: "P0".into() }, 1, tx).unwrap();
    room.handle(pid, 1, ClientMsg::LobbyStartMatch);
    (room.director.on, room.storm.on) = (false, false);
    Seat { room, rx }
}

#[test]
fn a_nearly_dry_squad_finds_rounds_on_the_dead() {
    let mut g = seat();
    let kill = |g: &mut Seat| {
        let at = g.room.sim.players[0].m.pos + Vector::X * 6.0;
        let id = g.room.enemies.spawn(&g.room.sim, EnemyKind::Crawler, at).unwrap();
        let at = g.room.enemies.get(id).unwrap().pos;
        g.room.sim.enemy_hits.push(Hit { id, by: 1, weapon: 1, dmg: 999.0, at, dir: Vector::X, knock: 0.0 });
        g.room.tick();
        at
    };
    kill(&mut g);
    assert!(g.room.sim.drops.is_empty(), "rich squads get nothing");
    g.room.sim.players[0].mag = [2, 1, 0, 0];
    g.room.sim.players[0].reserve = [0; 4];
    assert!(director::ammo_share(&g.room.sim) < DESIGN.director.ammo_mercy);
    let at = kill(&mut g);
    assert_eq!(g.room.sim.drops.len(), 1);
    while g.rx.try_recv().is_ok() {}
    g.room.sim.teleport(0, (at.into(), 0.0));
    g.room.tick();
    g.room.tick();
    let w = horror_server::combat::WEAPONS;
    assert_eq!(g.room.sim.players[0].reserve, [w[0].mag, w[1].mag, 0, 0]);
    assert!(g.room.sim.drops.is_empty());
    let mut heard = false;
    while let Ok(t) = g.rx.try_recv() {
        heard |= t.contains("\"kind\":\"pickup\"") && t.contains("\"ammo\"");
    }
    assert!(heard, "nobody was told");
}

#[test]
fn a_blackout_ends_by_itself_and_reaches_the_snapshot() {
    let mut g = seat();
    g.room.director.blackout(&mut g.room.sim);
    g.room.tick();
    assert!(g.room.snapshot(false).env.blackout);
    for _ in 0..(DESIGN.director.blackout_sec[1] * 30.0) as usize + 5 {
        g.room.tick();
        while g.rx.try_recv().is_ok() {}
    }
    assert!(!g.room.snapshot(false).env.blackout);
}
