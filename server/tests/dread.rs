//! CS06 part 2 acceptance: scare tokens, silence pockets, perches and stalkers behind trunks.
use std::collections::BTreeMap;
use std::sync::Arc;

use horror_server::combat;
use horror_server::constants::*;
use horror_server::design::DESIGN;
use horror_server::dread::Dread;
use horror_server::enemies::{EnemySystem, Hit, dist2};
use horror_server::fear;
use horror_server::maps;
use horror_server::protocol::*;
use horror_server::sim::Sim;
use rapier3d::prelude::*;

fn world(map: MapId, seed: u32, squad: &[[f32; 2]]) -> (Sim, EnemySystem) {
    let data = Arc::new(maps::build(map, seed));
    let (mut sim, enemies) = (Sim::new(data.clone()), EnemySystem::new(&data));
    for (i, [x, z]) in squad.iter().enumerate() {
        sim.add_player(i as u32 + 1, format!("a{i}"), format!("P{i}"), 0, i as u8, ([*x, data.height_at(*x, *z), *z], 0.0));
        sim.players[i].connected = true;
    }
    sim.phys.step();
    (sim, enemies)
}

fn put(sim: &mut Sim, i: usize, x: f32, z: f32) {
    sim.players[i].m.pos = Vector::new(x, sim.data.height_at(x, z), z);
}

#[derive(Default)]
struct Watch {
    last: Option<u64>,
    pocket: Option<(u64, f32)>,
    scares: u32,
    pockets: u32,
    broken: u32,
}

/// One hour of a squad that splits up, regroups, rests at the fire, gets hurt and shoots, without physics.
fn hour(seed: u32, total: &mut BTreeMap<String, u32>) {
    let d = &DESIGN.dread;
    let (mut sim, enemies) = world(MapId::Camp, seed, &[[30.0, 0.0], [-30.0, 0.0], [0.0, 34.0]]);
    let mut dread = Dread::default();
    let mut w: Vec<Watch> = (0..3).map(|_| Watch::default()).collect();
    for t in 0..3600 * TICK_HZ as u64 {
        sim.tick = t;
        sim.noise.expire(t);
        for i in 0..3 {
            let (roll, walk) = (sim.rng.f(), (t / 90 + i as u64).is_multiple_of(3));
            sim.players[i].m.vel = if walk { Vector::X * 3.0 } else { Vector::ZERO };
            if roll < 0.0004 {
                sim.players[i].hurt_t = 2.5;
            } else if roll < 0.0008 {
                sim.players[i].downed = !sim.players[i].downed;
            } else if roll < 0.0016 {
                // Off somewhere else: often far from the others, sometimes to the fire.
                let (a, r) = (sim.rng.range(0.0, 6.28), sim.rng.range(0.0, 40.0));
                put(&mut sim, i, a.sin() * r, a.cos() * r);
            }
        }
        fear::step(&mut sim, DT);
        let before: Vec<f32> = sim.players.iter().map(|p| p.fear).collect();
        dread.tick(&mut sim, &enemies, true, DT);
        for e in std::mem::take(&mut sim.events) {
            match e {
                GameEvent::Scare { target, what, side } => {
                    let (i, now) = (target as usize - 1, t);
                    assert!(before[i] > d.fear_min, "seed {seed}: scared at fear {}", before[i]);
                    assert!(side == 1 || side == -1);
                    if let Some(last) = w[i].last {
                        assert!((now - last) as f32 * DT >= d.lock_sec[0] - 0.1, "seed {seed}: scared again after {} s", (now - last) as f32 * DT);
                    }
                    if let Some((at, secs)) = w[i].pocket.take() {
                        assert!(((now - at) as f32 * DT - secs).abs() < 0.2, "seed {seed}: a pocket of {secs} s ended after {}", (now - at) as f32 * DT);
                    }
                    w[i].last = Some(now);
                    w[i].scares += 1;
                    *total.entry(what.into()).or_default() += 1;
                }
                GameEvent::Silence { target, seconds } => {
                    let i = target as usize - 1;
                    if seconds > 0.0 {
                        assert!((d.pocket_sec[0]..=d.pocket_sec[1]).contains(&seconds) && before[i] > d.fear_min);
                        assert!(w[i].pocket.replace((t, seconds)).is_none(), "seed {seed}: a pocket inside a pocket");
                        w[i].pockets += 1;
                    } else {
                        assert!(w[i].pocket.take().is_some(), "seed {seed}: broke a silence that was not there");
                        w[i].broken += 1;
                    }
                }
                _ => {}
            }
        }
    }
    let (s, p, b) = w.iter().fold((0, 0, 0), |a, w| (a.0 + w.scares, a.1 + w.pockets, a.2 + w.broken));
    *total.entry("scares".into()).or_default() += s;
    *total.entry("pockets".into()).or_default() += p;
    *total.entry("broken".into()).or_default() += b;
}

#[test]
fn two_hundred_hours_without_a_cheap_scare() {
    let mut total = BTreeMap::new();
    for seed in 0..200 {
        hour(seed, &mut total);
    }
    println!("200 h, three players: {total:?}");
    for k in ["twig", "breath", "whisper", "steps", "pockets"] {
        assert!(total.get(k).is_some_and(|n| *n > 50), "{k} hardly ever happens: {total:?}");
    }
}

/// Fear has to come from the quiet itself: alone in the dark for a minute is enough, company or a fire is not.
#[test]
fn silence_frightens_the_lonely() {
    let (mut sim, enemies) = world(MapId::Camp, 3, &[[30.0, 0.0], [-30.0, 2.0], [-28.0, 0.0], [4.0, 0.0]]);
    let mut dread = Dread::default();
    let mut top = [0.0f32; 4];
    for t in 0..70 * TICK_HZ as u64 {
        sim.tick = t;
        fear::step(&mut sim, DT);
        dread.tick(&mut sim, &enemies, true, DT);
        for (top, p) in top.iter_mut().zip(&sim.players) {
            *top = top.max(p.fear);
        }
    }
    assert!(top[0] > DESIGN.dread.fear_min, "alone: {top:?}");
    assert!(top[1] < DESIGN.dread.fear_min && top[2] < DESIGN.dread.fear_min, "in company: {top:?}");
    assert!(top[3] < 0.2, "at the fire: {top:?}");
    // Daylight, or the director's switch, ends it at once.
    dread.tick(&mut sim, &enemies, false, DT);
    assert!(sim.players.iter().all(|p| p.dread == 0.0 && p.hush == 0.0));
}

#[test]
fn perches_hang_beside_trunks_above_open_ground() {
    for map in [MapId::Camp, MapId::Endless] {
        for seed in 0..20 {
            let w = maps::build(map, seed);
            assert!((10..=22).contains(&w.perches.len()), "{map:?} seed {seed}: {} perches", w.perches.len());
            for p in &w.perches {
                assert!((p[1] - w.height_at(p[0], p[2]) - 4.6).abs() < 1.2 && w.edge(p[0], p[2]) < w.limit - 1.0);
                assert!(w.trees.iter().any(|t| (t.p[0] - p[0]).hypot(t.p[2] - p[2]) < t.r + 0.5 && t.h > 9.0));
            }
        }
    }
    assert!(maps::build(MapId::Pinefall, 1).perches.len() > 12);
}

/// Runs only monsters and fear: players stand where they are put.
fn tick(sim: &mut Sim, enemies: &mut EnemySystem) -> Vec<GameEvent> {
    sim.tick += 1;
    enemies.tick(sim, DT);
    std::mem::take(&mut sim.events)
}

/// Bark first, then the monster, aimed at where you stood: staying hurts, walking on does not.
#[test]
fn a_dropper_always_gives_its_tell_and_misses_who_moves_on() {
    let (mut hit, mut dodged) = (0, 0);
    for seed in 0..12 {
        for moves in [false, true] {
            let (mut sim, mut enemies) = world(MapId::Camp, seed, &[[0.0, 6.0]]);
            // Away from every branch, so any of them may be used.
            let id = enemies.perch(&mut sim, EnemyKind::Lurker, Vector::ZERO);
            let Some(id) = id else { continue };
            let at = enemies.get(id).unwrap().pos;
            let own = at.y - sim.data.height_at(at.x, at.z);
            for _ in 0..90 {
                assert!(tick(&mut sim, &mut enemies).is_empty());
                assert_eq!((enemies.get(id).unwrap().pos, enemies.snaps()[0].phase), (at, 4));
            }
            assert!(sim.threats.is_empty(), "fear gives it away");
            put(&mut sim, 0, at.x + 0.6, at.z + 0.6);
            let (mut tell, mut fell, mut landed) = (None, None, None);
            for t in 0..90 {
                if moves && t == 20 {
                    put(&mut sim, 0, at.x + 5.0, at.z);
                }
                for e in tick(&mut sim, &mut enemies) {
                    match e {
                        GameEvent::PerchDrop { id: who, .. } => {
                            assert!(who == id && tell.is_none());
                            tell = Some(t);
                        }
                        GameEvent::HitImpulse { target, .. } if landed.is_none_or(|l| t <= l + 1) => {
                            assert_eq!(target, 1);
                            hit += 1;
                            assert!(!moves, "seed {seed}: hit somebody who had walked on");
                        }
                        _ => {}
                    }
                }
                let s = &enemies.snaps()[0];
                if s.phase == 5 && fell.is_none() {
                    fell = Some(t);
                }
                if s.phase == 0 && fell.is_some() && landed.is_none() {
                    landed = Some(t);
                    assert!((s.p[1] - sim.data.height_at(s.p[0], s.p[2])).abs() < 0.01 && enemies.gap(id) > -0.05);
                }
            }
            let (tell, fell, landed) = (tell.unwrap(), fell.unwrap(), landed.unwrap());
            assert!((fell - tell) as f32 * DT > 0.9, "fell {} ticks after the bark", fell - tell);
            assert!(landed > fell && own > 3.0);
            dodged += u32::from(moves);
        }
    }
    assert!(hit >= 8 && dodged >= 8, "{hit} hits, {dodged} dodges");
}

#[test]
fn a_shot_knocks_it_off_its_branch_without_hurting_anybody() {
    let (mut sim, mut enemies) = world(MapId::Camp, 4, &[[0.0, 6.0]]);
    let id = enemies.perch(&mut sim, EnemyKind::Lurker, Vector::ZERO).unwrap();
    tick(&mut sim, &mut enemies);
    let at = enemies.get(id).unwrap().pos;
    put(&mut sim, 0, at.x + 3.2, at.z);
    let hp = sim.players[0].hp;
    sim.enemy_hits.push(Hit { id, by: 1, weapon: 2, dmg: 8.0, at: at + Vector::Y * 0.8, dir: Vector::X, knock: 1.0 });
    for _ in 0..20 {
        tick(&mut sim, &mut enemies);
    }
    let e = &enemies.snaps()[0];
    assert!((e.p[1] - sim.data.height_at(e.p[0], e.p[2])).abs() < 0.01, "still up there: {e:?}");
    assert_eq!((e.phase, e.state, sim.players[0].hp), (0, EnemyState::Stagger, hp));
}

/// It hides half behind a real trunk, freezes while you look, and comes when you look away.
#[test]
fn stalkers_peek_freeze_and_then_run() {
    let (mut peeked, mut ran) = (0, 0);
    for seed in 0..10 {
        let (mut sim, mut enemies) = world(MapId::Camp, seed, &[[24.0, 0.0]]);
        let me = sim.players[0].m.pos;
        let (yaw, start) = (0.0f32, me + Vector::new(-3.0, 0.0, -18.0));
        sim.players[0].m.yaw = yaw;
        let Some(id) = enemies.spawn(&sim, EnemyKind::Lurker, start) else { continue };
        enemies.scent(&sim, id, 1);
        let mut at = None;
        for _ in 0..25 * TICK_HZ {
            tick(&mut sim, &mut enemies);
            if matches!(enemies.snaps()[0].phase, 2 | 3) {
                at = Some(enemies.get(id).unwrap().pos);
                break;
            }
            if enemies.get(id).unwrap().state != EnemyState::Stalk {
                break;
            }
        }
        let Some(at) = at else { continue };
        let trunk = sim.data.trees.iter().min_by(|a, b| dist2(a.p.into(), at).total_cmp(&dist2(b.p.into(), at))).unwrap();
        assert!(dist2(trunk.p.into(), at) < trunk.r + 0.95 && dist2(trunk.p.into(), me) < dist2(at, me), "seed {seed}: not behind it");
        // Look at it.
        let to = enemies.get(id).unwrap().pos + Vector::Y * 1.4 - sim.players[0].eye();
        sim.players[0].m.yaw = to.x.atan2(to.z);
        assert!(combat::aim_dir(sim.players[0].m.yaw, 0.0).dot(to) / to.length() > 0.9);
        for _ in 0..45 {
            tick(&mut sim, &mut enemies);
        }
        let e = enemies.get(id).unwrap();
        // A trunk may still hide it completely from exactly here; then there is nothing to stare at.
        if e.state != EnemyState::Stalk || dist2(e.pos, at) > 0.5 {
            continue;
        }
        peeked += 1;
        let still = e.pos;
        for _ in 0..30 {
            tick(&mut sim, &mut enemies);
        }
        assert!(dist2(enemies.get(id).unwrap().pos, still) < 0.05, "seed {seed}: moved while stared at");
        sim.players[0].m.yaw += 3.0;
        for _ in 0..30 {
            tick(&mut sim, &mut enemies);
        }
        ran += u32::from(enemies.get(id).unwrap().state != EnemyState::Stalk);
    }
    println!("{peeked} peeked, {ran} ran");
    assert!(peeked >= 5 && ran == peeked, "{peeked} peeked, {ran} ran");
}

/// The dev action works beside the fire and with the director asleep, and still ends in exactly one scare.
#[test]
fn a_forced_silence_ends_in_one_scare_whatever_the_rules_say() {
    let (mut sim, enemies) = world(MapId::Camp, 7, &[[2.0, 2.0]]);
    let (mut dread, pid) = (Dread::default(), sim.players[0].pid);
    dread.force(&mut sim, pid, 6.0);
    let (mut scares, mut broken) = (0, 0);
    for _ in 0..TICK_HZ * 12 {
        dread.tick(&mut sim, &enemies, false, DT);
        for e in sim.events.drain(..) {
            match e {
                GameEvent::Scare { .. } => scares += 1,
                GameEvent::Silence { seconds, .. } if seconds == 0.0 => broken += 1,
                _ => {}
            }
        }
    }
    assert_eq!((scares, broken), (1, 0));
}

/// The very first match of a room runs on a finished map. It once came straight from the generator, without a branch to sit on.
#[test]
fn the_first_match_of_a_room_has_perches() {
    let room = horror_server::room::Room::new("TESTP".into(), 7, true);
    assert!(room.sim.data.perches.len() > 10, "{} perches", room.sim.data.perches.len());
}
