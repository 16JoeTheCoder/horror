//! CS19 lane 1a acceptance: companions are players nobody sits behind, they see only what a person there would know,
//! they help without winning it for you, and they never count as people.
use std::collections::HashMap;

use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::combat;
use horror_server::companion::{Act, Companions, NAMES, TEMPER};
use horror_server::constants::*;
use horror_server::director::Loot;
use horror_server::enemies::EnemySystem;
use horror_server::maps::{self, site09};
use horror_server::nav::Nav;
use horror_server::noise::{NoiseEvent, NoiseKind};
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::senses::{self, Seen};
use horror_server::sim::Sim;
use horror_server::tune::{self, T};
use rapier3d::prelude::*;
use serde_json::Value;
use tokio::sync::mpsc;

struct Client {
    pid: u32,
    conn: u64,
    rx: mpsc::Receiver<Utf8Bytes>,
    seq: u32,
}

fn join(room: &mut Room, auth: &str, conn: u64) -> Client {
    let (tx, rx) = mpsc::channel(60_000);
    let pid = room.join(Identity { auth_id: auth.into(), name: auth.into() }, conn, tx).unwrap();
    Client { pid, conn, rx, seq: 0 }
}

struct Game {
    room: Room,
    c: Vec<Client>,
    log: Vec<Value>,
    bots: Vec<u32>,
    nav: Nav,
    f_cool: f32,
}

impl Game {
    fn new(people: usize, bots: u8, mode: Mode, seed: u32) -> Self {
        let mut room = Room::new("TESTC".into(), seed, true);
        let c: Vec<Client> = (0..people).map(|i| join(&mut room, &format!("auth-{i}"), i as u64 + 1)).collect();
        room.story_map = MapId::Pinefall;
        room.mode = mode;
        if bots > 0 {
            room.handle(c[0].pid, c[0].conn, ClientMsg::LobbyBots { n: bots });
        }
        room.handle(c[0].pid, c[0].conn, ClientMsg::LobbyStartMatch);
        (room.director.on, room.storm.on) = (false, false);
        room.enemies.clear();
        room.enemies.npcs.clear();
        room.sim.traps.clear();
        let nav = Nav::new(&room.sim.data);
        let bot_pids: Vec<u32> = room.sim.players.iter().filter(|p| p.bot).map(|p| p.pid).collect();
        Game { room, c, log: vec![], bots: bot_pids, nav, f_cool: 0.0 }
    }

    fn tick_with(&mut self, input: InputFrame) {
        if let Some(c) = self.c.first_mut() {
            c.seq += 1;
            let frame = InputFrame { seq: c.seq, ..input };
            self.room.handle(c.pid, c.conn, ClientMsg::InputFrame(frame));
        }
        self.tick_only();
    }

    fn tick_only(&mut self) {
        self.room.tick();
        self.f_cool = (self.f_cool - DT).max(0.0);
        for (i, c) in self.c.iter_mut().enumerate() {
            while let Ok(t) = c.rx.try_recv() {
                if i == 0 {
                    let m: Value = serde_json::from_str(&t).unwrap();
                    if m["type"] == "Events" {
                        self.log.extend(m["list"].as_array().unwrap().iter().cloned());
                    } else if m["type"] == "MatchEnd" {
                        self.log.push(m);
                    }
                }
            }
        }
    }

    fn idle(&mut self, ticks: usize) {
        for _ in 0..ticks {
            self.tick_with(InputFrame::default());
        }
    }

    fn human(&self) -> usize {
        self.room.sim.players.iter().position(|p| !p.bot).unwrap()
    }

    fn bot_indices(&self) -> Vec<usize> {
        (0..self.room.sim.players.len()).filter(|&i| self.room.sim.players[i].bot).collect()
    }

    fn step_human_toward(&mut self, goal: [f32; 2], aim: Option<Vector>, sprint: bool) {
        let broken: Vec<u32> = self.room.sim.breakables.iter().filter(|b| b.collider.is_none()).map(|b| b.id).collect();
        self.nav.sync(|id| broken.contains(&id));
        self.nav.rebuild(self.room.sim.layout, &self.room.sim.structures);
        self.nav.begin_tick();
        let i = self.human();
        let p = self.room.sim.players[i].clone();
        let pos = p.m.pos;
        let eye = p.eye();
        let mut f = InputFrame::default();
        let target = aim.unwrap_or(Vector::new(goal[0], 0.0, goal[1]));
        let align = |f: &mut InputFrame, to: Vector| -> bool {
            let d = to - eye;
            let h = d.x.hypot(d.z);
            f.yaw = d.x.atan2(d.z);
            f.pitch = if h > 1e-3 { d.y.atan2(h).clamp(-1.2, 1.2) } else { 0.0 };
            combat::aim_dir(f.yaw, f.pitch).dot(d.normalize_or_zero()) > 0.9
        };
        if aim.is_some() && (pos.x - target.x).hypot(pos.z - target.z) <= 1.8 {
            let ok = align(&mut f, target);
            if ok && self.f_cool <= 0.0 {
                f.revive = true;
                self.f_cool = 0.4;
            }
            self.tick_with(f);
            return;
        }
        let mut dir = self.nav.steer([pos.x, pos.z], [goal[0], goal[1]], 0);
        if dir.is_none() {
            let h = (goal[0] - pos.x).atan2(goal[1] - pos.z);
            dir = Some([h.sin(), h.cos()]);
        }
        let [dx, dz] = dir.unwrap();
        // A shut door in the way: face it and press F.
        let mut door = None;
        for (k, b) in self.room.sim.breakables.iter().enumerate() {
            if b.kind != BreakableKind::Door || b.hp <= 0.0 || b.collider.is_none() {
                continue;
            }
            let d = &self.room.sim.data.breakables[k];
            let (tx, tz) = (d.p[0] - pos.x, d.p[2] - pos.z);
            let dist = tx.hypot(tz);
            if dist <= 1.9 && (dist < 1.0 || (tx / dist) * dx + (tz / dist) * dz > 0.05) {
                if door.is_none_or(|(_, bd): (usize, f32)| dist < bd) {
                    door = Some((k, dist));
                }
            }
        }
        if let Some((k, dist)) = door {
            let d = &self.room.sim.data.breakables[k];
            let at = Vector::new(d.p[0], d.p[1] + d.half[1].min(1.1), d.p[2]);
            let ok = align(&mut f, at);
            if ok && dist <= 2.25 && self.f_cool <= 0.0 {
                f.revive = true;
                self.f_cool = 0.4;
            }
            self.tick_with(f);
            return;
        }
        f.yaw = dx.atan2(dz);
        f.pitch = 0.0;
        f.move_z = 1.0;
        f.sprint = sprint;
        self.tick_with(f);
    }

    fn callouts(&self) -> Vec<(u32, String)> {
        self.log
            .iter()
            .filter(|e| e["kind"] == "callout")
            .map(|e| (e["by"].as_u64().unwrap() as u32, e["key"].as_str().unwrap().to_string()))
            .collect()
    }

    fn count(&self, kind: &str) -> usize {
        self.log.iter().filter(|e| e["kind"] == kind).count()
    }
}

fn thing(sim: &Sim, kind: InteractKind, key: &str) -> [f32; 3] {
    sim.data.interacts.iter().find(|t| t.kind == kind && t.key == key).unwrap().p
}

fn bare(map: MapId, seed: u32) -> (Sim, EnemySystem) {
    let data = std::sync::Arc::new(maps::build(map, seed));
    (Sim::new(data.clone()), EnemySystem::new(&data))
}

fn flat(a: Vector, b: Vector) -> f32 {
    (a.x - b.x).hypot(a.z - b.z)
}

fn friend_at(pid: u32, at: Vector) -> senses::Percept {
    senses::Percept { what: senses::Seems::Friend(pid), at, sure: 0.9, seen: Some(Seen { person: true, ..Default::default() }) }
}

fn wrong_at(at: Vector) -> senses::Percept {
    senses::Percept { what: senses::Seems::Wrong, at, sure: 0.9, seen: None }
}

fn shot_at(at: Vector) -> senses::Percept {
    senses::Percept { what: senses::Seems::Shot, at, sure: 0.9, seen: None }
}

// ---------- senses ----------

#[test]
fn sight_is_distance_against_the_fog_in_a_hundred_degree_cone() {
    let (mut sim, _en) = bare(MapId::Camp, 3);
    let eye = Vector::new(0.0, 60.0, 0.0);
    // 5 m in front: clear. 8 m: past the dark range.
    assert!(senses::sight(&sim, eye, 0.0, 0.0, Vector::new(0.0, 60.0, 5.0)) > 0.0);
    assert_eq!(senses::sight(&sim, eye, 0.0, 0.0, Vector::new(0.0, 60.0, 8.0)), 0.0);
    // Behind: outside the 100 degree view.
    assert_eq!(senses::sight(&sim, eye, 0.0, 0.0, Vector::new(0.0, 60.0, -5.0)), 0.0);
    // 45 degrees to the side: still inside.
    assert!(senses::sight(&sim, eye, 0.0, 0.0, Vector::new(45f32.to_radians().sin() * 5.0, 60.0, 45f32.to_radians().cos() * 5.0)) > 0.0);
    // 60 degrees to the side: out.
    assert_eq!(senses::sight(&sim, eye, 0.0, 0.0, Vector::new(60f32.to_radians().sin() * 5.0, 60.0, 60f32.to_radians().cos() * 5.0)), 0.0);

    // A torch beam reaches 20 m, whoever holds it.
    let data = sim.data.clone();
    sim.add_player(1, "a".into(), "A".into(), 0, 0, ([1.5, 60.0, 1.0], 0.0));
    let target = Vector::new(0.0, 60.0, 18.0);
    let eye_p = sim.players[0].eye();
    let to = target - eye_p;
    let h = to.x.hypot(to.z);
    sim.players[0].m.yaw = to.x.atan2(to.z);
    sim.players[0].m.pitch = to.y.atan2(h);
    sim.players[0].torch.beam = 1.0;
    assert!(senses::sight(&sim, eye, 0.0, 0.0, target) > 0.0);
    sim.players[0].torch.beam = 0.0;
    assert_eq!(senses::sight(&sim, eye, 0.0, 0.0, target), 0.0);

    // Somebody carrying a light gives themselves away to 32 m, moving and standing tall.
    sim.add_player(2, "b".into(), "B".into(), 1, 1, ([0.0, 60.0, 26.0], 0.0));
    let k = sim.players.len() - 1;
    sim.players[k].m.vel = Vector::new(1.0, 0.0, 0.0);
    let lit = sim.players[k].center();
    assert_eq!(senses::sight(&sim, eye, 0.0, 0.0, lit), 0.0);
    sim.players[k].light = true;
    assert!(senses::sight(&sim, eye, 0.0, 0.0, lit) > 0.0);
    sim.players[k].light = false;

    // Standing still halves it, crouching halves it again.
    sim.add_player(3, "c".into(), "C".into(), 2, 2, ([0.0, 60.0, 5.0], 0.0));
    let k = sim.players.len() - 1;
    sim.players[k].m.vel = Vector::new(1.0, 0.0, 0.0);
    let center = sim.players[k].center();
    assert!(senses::sight(&sim, eye, 0.0, 0.0, center) > 0.0);
    sim.players[k].m.vel = Vector::ZERO;
    assert_eq!(senses::sight(&sim, eye, 0.0, 0.0, center), 0.0, "standing still halves 7 m to 3.5");
    sim.players[k].m.height = CROUCH_HEIGHT;
    sim.players[k].m.vel = Vector::new(1.0, 0.0, 0.0);
    assert_eq!(senses::sight(&sim, eye, 0.0, 0.0, sim.players[k].center()), 0.0, "crouching halves it");

    // Lightning lifts all of it for its half second.
    let far = Vector::new(0.0, 60.0, 10.0);
    assert_eq!(senses::sight(&sim, eye, 0.0, 0.0, far), 0.0);
    sim.flash_t = 0.3;
    assert!(senses::sight(&sim, eye, 0.0, 0.0, far) > 0.0);
    let _ = data;
}

#[test]
fn hearing_gives_a_kind_and_a_rough_place_never_an_id() {
    let (mut sim, _en) = bare(MapId::Camp, 3);
    sim.tick = 10;
    let at = [20.0f32, 0.0, 20.0];
    sim.noise.push(NoiseEvent { tick: 10, kind: NoiseKind::Gunshot, source: 1, pos: at, radius: 45.0 });
    let p = senses::hear(&sim, Vector::new(20.0, 0.0, 25.0), 9);
    assert_eq!(p.len(), 1);
    assert_eq!(p[0].what, senses::Seems::Shot);
    assert!((p[0].at - Vector::from(at)).length() <= 3.2);
    assert!(p[0].sure > 0.0 && p[0].sure <= 1.0);
    // Nothing before `since`, nothing beyond the radius.
    assert!(senses::hear(&sim, Vector::new(20.0, 0.0, 25.0), 10).is_empty());
    assert!(senses::hear(&sim, Vector::new(20.0, 0.0, 80.0), 9).is_empty());
    // The same sound from somebody else is heard in exactly the same place: no id comes through.
    sim.noise.push(NoiseEvent { tick: 10, kind: NoiseKind::Gunshot, source: 99, pos: at, radius: 45.0 });
    let q = senses::hear(&sim, Vector::new(20.0, 0.0, 25.0), 9);
    assert_eq!(q.len(), 2);
    assert_eq!(q[0].what, q[1].what);
    assert!((q[0].at - q[1].at).length() < 1e-4);

    // Kinds: a scream is a loud voice, a gasp a small one.
    let (mut sim, _en) = bare(MapId::Camp, 3);
    sim.tick = 20;
    sim.noise.push(NoiseEvent { tick: 20, kind: NoiseKind::Voice, source: 1, pos: [0.0, 0.0, 10.0], radius: 34.0 });
    sim.noise.push(NoiseEvent { tick: 20, kind: NoiseKind::Voice, source: 1, pos: [0.0, 0.0, 5.0], radius: 9.0 });
    sim.noise.push(NoiseEvent { tick: 20, kind: NoiseKind::Step, source: 1, pos: [0.0, 0.0, 12.0], radius: 15.0 });
    let all = senses::hear(&sim, Vector::new(0.0, 0.0, 0.0), 19);
    assert!(all.iter().any(|p| p.what == senses::Seems::Scream));
    assert!(all.iter().any(|p| p.what == senses::Seems::Voice));
    assert!(all.iter().any(|p| p.what == senses::Seems::Noise));

    // The rougher place grows with distance: average error near is smaller than far.
    let mut near = 0.0;
    let mut far = 0.0;
    let n = 32;
    for k in 0..n {
        let a = k as f32 / n as f32 * std::f32::consts::TAU;
        let pn = senses::hear(&sim, Vector::new(a.sin() * 8.0, 0.0, 10.0 + a.cos() * 8.0), 19);
        let pf = senses::hear(&sim, Vector::new(a.sin() * 32.0, 0.0, 10.0 + a.cos() * 32.0), 19);
        near += pn.iter().find(|p| p.what == senses::Seems::Scream).unwrap().at.distance(Vector::new(0.0, 0.0, 10.0));
        far += pf.iter().find(|p| p.what == senses::Seems::Scream).unwrap().at.distance(Vector::new(0.0, 0.0, 10.0));
    }
    assert!(far / n as f32 > near / n as f32 + 0.25, "near {} far {}", near / n as f32, far / n as f32);
}

// ---------- the source rule ----------

#[test]
fn companion_source_never_names_the_monster_list() {
    let src = include_str!("../src/companion.rs");
    assert!(!src.contains("enemies"), "companion.rs names the monster module");
    assert!(!src.contains(".list"), "companion.rs reaches into a list");
    assert!(!src.contains("sim.players.iter"), "companion.rs reads other bodies directly");
    assert!(!src.contains("senses::look") && !src.contains("::look("), "companion.rs still asks look() by pid instead of the percept");
}

// ---------- behaviour through a Room ----------

#[test]
fn two_companions_reach_the_first_note_behind_a_player_who_walks_there() {
    let mut g = Game::new(1, 2, Mode::Story1, 5);
    assert_eq!(g.bots.len(), 2);
    let note = thing(&g.room.sim, InteractKind::Note, "ranger1");
    let to = Vector::from(note);
    let start: Vec<Vector> = g.bot_indices().iter().map(|&i| g.room.sim.players[i].m.pos).collect();
    let mut ticks = 0;
    while g.room.story.key() == "arrive" && ticks < 3600 {
        g.step_human_toward([note[0], note[2]], Some(to), false);
        g.room.enemies.clear();
        ticks += 1;
    }
    assert_ne!(g.room.story.key(), "arrive", "the ranger's note was never read ({ticks} ticks)");
    // The person stops at the cabin; the companions catch up to the note behind them.
    for _ in 0..4 * TICK_HZ {
        g.idle(1);
        g.room.enemies.clear();
    }
    let human = g.room.sim.players[g.human()].m.pos;
    for (k, &i) in g.bot_indices().iter().enumerate() {
        let p = &g.room.sim.players[i];
        let d = (p.m.pos - human).length();
        assert!(d < 6.5, "companion {k} is {d} m away after the note");
        assert!((p.m.pos - to).length() < 8.0, "companion {k} never reached the cabin ({:.1} m from the note)", (p.m.pos - to).length());
        assert!((p.m.pos - start[k]).length() > 1.5, "companion {k} never followed");
        assert!(p.slung, "companion {k} walked with the gun in hand");
    }
    let _ = human;
}

#[test]
fn a_goal_interests_them_only_after_twenty_seconds_and_they_open_the_door_and_press_f() {
    let mut g = Game::new(1, 1, Mode::Story1, 5);
    let note = thing(&g.room.sim, InteractKind::Note, "ranger1");
    let bot_pid = g.room.sim.players[g.bot_indices()[0]].pid;
    // Eighteen seconds of a human standing at the fire: the note is not theirs to read yet.
    for _ in 0..18 * TICK_HZ {
        g.tick_with(InputFrame { flashlight: true, ..Default::default() });
        g.room.enemies.clear();
    }
    assert_eq!(g.room.story.key(), "arrive");
    assert!(!g.room.sim.used.iter().any(|id| g.room.sim.data.interacts.iter().any(|t| t.id == *id && t.key == "ranger1")), "the note was read before twenty seconds");
    // Past twenty seconds of the squad not going for it, they take it on themselves.
    let mut ticks = 0;
    while g.room.story.key() == "arrive" && ticks < 40 * TICK_HZ {
        g.tick_with(InputFrame { flashlight: true, ..Default::default() });
        g.room.enemies.clear();
        ticks += 1;
    }
    assert_ne!(g.room.story.key(), "arrive", "no companion ever went for the note");
    let events = g.log.clone();
    let door_by_bot = events.iter().any(|e| e["kind"] == "interact" && e["key"] == "open" && e["by"].as_u64() == Some(bot_pid as u64));
    let note_by_bot = events.iter().any(|e| e["kind"] == "interact" && e["what"] == "note" && e["key"] == "ranger1" && e["by"].as_u64() == Some(bot_pid as u64));
    assert!(door_by_bot, "the companion did not open the cabin door with F like anybody");
    assert!(note_by_bot, "the companion did not press F at the ranger's note");
    let _ = note;
}

#[test]
fn a_companion_fetches_a_core_and_seats_it_when_nobody_goes_for_it() {
    let mut g = Game::new(1, 1, Mode::Story1, 5);
    g.room.story.skip(&mut g.room.sim);
    assert_eq!(g.room.story.key(), "cores");
    let h = g.human();
    let b = g.bot_indices()[0];
    let camp = maps::def(MapId::Pinefall).zones["camp"];
    let y = g.room.sim.data.height_at(camp[0], camp[2]) + 0.03;
    g.room.sim.teleport(h, ([camp[0], y, camp[2]], 0.0));
    g.room.sim.teleport(b, ([camp[0] + 2.0, g.room.sim.data.height_at(camp[0] + 2.0, camp[2]) + 0.03, camp[2]], 0.0));
    let bot_pid = g.room.sim.players[b].pid;
    let mut took = false;
    let mut seated = false;
    for _ in 0..150 * TICK_HZ {
        g.tick_with(InputFrame { flashlight: true, ..Default::default() });
        g.room.enemies.clear();
        if g.room.sim.players[b].core != 0 {
            took = true;
        }
        if g.log.iter().any(|e| e["kind"] == "core" && e["what"] == "seat" && e["by"].as_u64() == Some(bot_pid as u64)) {
            seated = true;
            break;
        }
    }
    assert!(took, "the companion never picked up a core in 150 s (stage {}, pos {:?})", g.room.story.key(), g.room.sim.players[b].m.pos);
    assert!(seated, "the companion never seated a core in 150 s (stage {}, pos {:?}, core {})", g.room.story.key(), g.room.sim.players[b].m.pos, g.room.sim.players[b].core);
    assert!(g.room.story.progress >= 1);
}

#[test]
fn a_companion_revives_a_friend_on_the_ground() {
    let mut g = Game::new(1, 1, Mode::Story1, 5);
    let h = g.human();
    let b = g.bot_indices()[0];
    let bp = g.room.sim.players[b].m.pos;
    let x = bp.x + 1.5;
    let z = bp.z;
    let y = g.room.sim.data.height_at(x, z) + 0.03;
    g.room.sim.teleport(h, ([x, y, z], 0.0));
    let human_pid = g.room.sim.players[h].pid;
    let bot_pid = g.room.sim.players[b].pid;
    combat::down(&mut g.room.sim, h, 0, Vector::Y);
    assert!(g.room.sim.players[h].downed);
    let mut ticks = 0;
    while g.room.sim.players[h].downed && ticks < 20 * TICK_HZ {
        g.idle(1);
        g.room.enemies.clear();
        ticks += 1;
    }
    assert!(!g.room.sim.players[h].downed, "nobody got the human up in 20 s");
    assert!((g.room.sim.players[h].hp - tune::get(T::ReviveHp)).abs() < 0.5, "hp {}", g.room.sim.players[h].hp);
    assert!(
        g.log.iter().any(|e| e["kind"] == "player_revived" && e["target"].as_u64() == Some(human_pid as u64) && e["by"].as_u64() == Some(bot_pid as u64)),
        "the revive event did not name the companion: {:?}",
        g.log.iter().filter(|e| e["kind"] == "player_revived").collect::<Vec<_>>()
    );
}

#[test]
fn a_monster_behind_a_wall_is_nothing_to_them_until_the_wall_is_gone() {
    let (mut sim, mut en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([0.0, h(&sim, 0.0, 0.0), 0.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 2.0), 2.0], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    let id = en.spawn(&sim, EnemyKind::Shrieker, Vector::new(0.0, 0.0, 8.0)).unwrap();
    // Without a wall, the bot in front of it sees it.
    let eye = sim.players[1].eye();
    assert!(senses::sight(&sim, eye, 0.0, 0.0, en.get(id).unwrap().pos + Vector::Y * 0.9) > 0.0, "test spot has no line to the monster");
    // A wall between: the same monster is not a percept at all.
    let wall = sim.phys.insert_collider(ColliderBuilder::cuboid(4.0, 4.0, 0.2).translation(Vector::new(0.0, 4.0, 5.0)), None);
    sim.phys.step();
    let mut seen = senses::scan(&mut sim, &en, 1);
    assert!(seen.iter().all(|p| p.what != senses::Seems::Wrong), "saw through a wall: {seen:?}");
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let mut events = vec![];
    for t in 0..90u32 {
        if t % 5 == 0 {
            seen = senses::scan(&mut sim, &en, 1);
        }
        let s: HashMap<u32, Vec<senses::Percept>> = if t % 5 == 0 { HashMap::from([(2, seen.clone())]) } else { HashMap::new() };
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
        events.append(&mut sim.events);
    }
    assert_eq!(sim.players[1].shots, 0, "fired at a wall");
    let act = companions.minds[&2].act;
    assert!(matches!(act, Act::Follow | Act::Wait), "acted on a monster behind a wall: {act:?}");
    assert!(!events.iter().any(|e| matches!(e, GameEvent::Callout { key, .. } if matches!(*key, "see" | "scared" | "friend_wrong" | "coming"))), "{events:?}");
    assert!(sim.players[1].slung, "drew the gun for a monster behind a wall");

    // Take the wall away and look again: now it is a percept, and the bot reacts after its reaction time.
    sim.phys.remove_collider(wall);
    sim.phys.step();
    // Face it again.
    sim.players[1].m.yaw = 0.0;
    sim.players[1].m.pitch = 0.0;
    let seen = senses::scan(&mut sim, &en, 1);
    assert!(seen.iter().any(|p| p.what == senses::Seems::Wrong), "no line to the monster once the wall is gone: test geometry");
    let s: HashMap<u32, Vec<senses::Percept>> = HashMap::from([(2, seen)]);
    for _ in 0..40 {
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
    }
    let act = companions.minds[&2].act;
    assert!(matches!(act, Act::Search | Act::Panic), "still doing nothing with the monster in view: {act:?}");
}

#[test]
fn a_disguised_one_is_believed_a_teammate_until_it_is_close() {
    let (mut sim, mut en) = bare(MapId::Camp, 3);
    let h_at = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([-4.0, h_at(&sim, -4.0, 0.5), 0.5], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h_at(&sim, 0.0, 0.5), 0.5], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    // A Mimic wearing the human's face, six metres ahead: too far to see it is wrong.
    let id = en.spawn(&sim, EnemyKind::Mimic, Vector::new(0.0, 0.0, 6.6)).unwrap();
    {
        let e = en.list.iter_mut().find(|e| e.id == id).unwrap();
        e.pos = Vector::new(0.0, sim.data.height_at(0.0, 6.6), 6.6);
        e.disguised = true;
        e.target = 1;
    }
    let bot_i = 1;
    let seen = senses::scan(&mut sim, &en, bot_i);
    assert!(seen.iter().any(|p| p.what == senses::Seems::Friend(1) && p.at.z > 5.0), "the disguise was not believed: {seen:?}");
    assert!(!seen.iter().any(|p| p.what == senses::Seems::Wrong), "saw through the disguise from six metres: {seen:?}");

    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let s: HashMap<u32, Vec<senses::Percept>> = HashMap::from([(2, seen)]);
    companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
    sim.step(DT);
    assert_eq!(sim.players[bot_i].shots, 0, "shot at a teammate's face");
    assert!(sim.players[bot_i].slung, "drew on a teammate");
    assert!(matches!(companions.minds[&2].act, Act::Follow | Act::Wait), "act {:?}", companions.minds[&2].act);
    assert!(!sim.events.iter().any(|e| matches!(e, GameEvent::Callout { key, .. } if matches!(*key, "friend_wrong" | "see" | "scared"))));

    // Same face, now four metres away: the mask comes off.
    {
        let e = en.list.iter_mut().find(|e| e.id == id).unwrap();
        e.pos = Vector::new(0.0, sim.data.height_at(0.0, 4.2), 4.2);
        e.disguised = true;
        e.target = 1;
    }
    let seen = senses::scan(&mut sim, &en, bot_i);
    assert!(seen.iter().any(|p| p.what == senses::Seems::Wrong), "no unmasking under five metres: {seen:?}");
    assert!(!seen.iter().any(|p| p.what == senses::Seems::Friend(1) && p.at.z > 3.0), "still taken for the teammate up close");
    let s: HashMap<u32, Vec<senses::Percept>> = HashMap::from([(2, seen)]);
    companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
    let called = sim.events.iter().any(|e| matches!(e, GameEvent::Callout { by: 2, key } if matches!(*key, "friend_wrong" | "see" | "scared")));
    assert!(called, "no callout when the face came apart: {:?}", sim.events);
    // The reaction takes a moment: 0.35 to 0.8 s.
    for _ in 0..30 {
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
    }
    assert!(matches!(companions.minds[&2].act, Act::Panic | Act::Search), "act {:?} after the reaction", companions.minds[&2].act);

    // The Hollow still wearing somebody is taken for them too, out of reach.
    let bx = sim.players[bot_i].m.pos;
    let (hx, hz) = (bx.x + 0.0, bx.z + 6.2);
    let hy = sim.data.height_at(hx, hz) + 0.03;
    sim.teleport(bot_i, ([hx, hy, hz - 6.2], 0.0));
    sim.players[bot_i].m.yaw = 0.0;
    sim.players[bot_i].m.pitch = 0.0;
    let masked = en.spawn(&sim, EnemyKind::Hollow, Vector::new(hx, 0.0, hz)).unwrap();
    {
        let e = en.list.iter_mut().find(|e| e.id == masked).unwrap();
        e.pos = Vector::new(hx, sim.data.height_at(hx, hz), hz);
        e.haunt.masked = true;
        e.target = 1;
    }
    let seen = senses::scan(&mut sim, &en, bot_i);
    assert!(seen.iter().any(|p| p.what == senses::Seems::Friend(1) && p.at.z > hz - 1.0), "the Hollow's mask was not believed: {seen:?}");
}

#[test]
fn they_draw_and_fire_at_something_they_see_out_of_the_dark() {
    let (mut sim, mut en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([0.0, h(&sim, 0.0, 0.0), 0.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 2.0), 2.0], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    // A monster ahead and walking in: two percepts show it closing, and only then does the gun come up.
    let id = en.spawn(&sim, EnemyKind::Shrieker, Vector::new(0.0, 0.0, 8.6)).unwrap();
    let mut ring = 6.6f32;
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let mut fired = false;
    for t in 0..240u32 {
        let s: HashMap<u32, Vec<senses::Percept>> = if t % 5 == 0 {
            let mut seen = senses::scan(&mut sim, &en, 1);
            seen.retain(|p| p.what == senses::Seems::Wrong);
            HashMap::from([(2, seen)])
        } else {
            HashMap::new()
        };
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
        if !sim.players[1].slung && sim.players[1].shots > 0 {
            fired = true;
        }
        // Keep the monster in front of the bot, a little nearer every look.
        if t % 5 == 0 {
            let bp = sim.players[1].m.pos;
            let e = en.list.iter_mut().find(|e| e.id == id).unwrap();
            e.pos = Vector::new(bp.x, sim.data.height_at(bp.x, bp.z + ring), bp.z + ring);
            ring = (ring - 0.28).max(2.2);
        }
    }
    assert!(fired, "never drew and fired at a closing monster in plain view (act {:?}, shots {})", companions.minds[&2].act, sim.players[1].shots);
    let _ = h;
}

#[test]
fn a_hunted_companion_near_a_locker_hides_in_it_and_comes_out_when_it_is_quiet() {
    let (mut sim, _en) = bare(MapId::Pinefall, 5);
    let t = sim.data.interacts.iter().find(|t| t.kind == InteractKind::Locker).cloned().expect("Pinefall has lockers");
    let (s, c) = t.yaw.sin_cos();
    let (sx, sz) = (t.p[0] + s * (horror_server::locker::FRONT + 1.0), t.p[2] + c * (horror_server::locker::FRONT + 1.0));
    let sy = sim.data.height_at(sx, sz) + 0.03;
    sim.add_player(2, "bot".into(), "B".into(), 0, 0, ([sx, sy, sz], t.yaw + std::f32::consts::PI));
    sim.players[0].bot = true;
    sim.phys.step();
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let threat = Vector::new(sx + 5.0, sy + 0.9, sz);
    let mut hid = false;
    for tick in 0..6 * TICK_HZ as u64 {
        nav.begin_tick();
        let seen: HashMap<u32, Vec<senses::Percept>> = if tick % 5 == 0 {
            HashMap::from([(2, vec![senses::Percept { what: senses::Seems::Wrong, at: threat, sure: 1.0, seen: None }])])
        } else {
            HashMap::new()
        };
        companions.tick(&mut sim, &mut nav, &seen, &[], "arrive", DT);
        sim.step(DT);
        if sim.players[0].locker == t.id {
            hid = true;
            // Inside: dark, low, holding breath.
            assert!(!sim.players[0].light || sim.players[0].torch.beam == 0.0);
            break;
        }
    }
    assert!(hid, "did not hide in the locker 1.3 m away (act {:?}, pos {:?})", companions.minds[&2].act, sim.players[0].m.pos);
    // Quiet again: it comes back out.
    let mut out = false;
    for _ in 0..5 * TICK_HZ as u64 {
        nav.begin_tick();
        companions.tick(&mut sim, &mut nav, &HashMap::new(), &[], "arrive", DT);
        sim.step(DT);
        if sim.players[0].locker == 0 {
            out = true;
            break;
        }
    }
    assert!(out, "stayed in the locker after it went quiet");
}

#[test]
fn a_companion_drags_a_downed_friend_out_of_danger_and_then_revives_them() {
    let (mut sim, _en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([0.0, h(&sim, 0.0, 0.0), 0.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([1.5, h(&sim, 1.5, 0.0), 0.0], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    let hpos0 = sim.players[0].m.pos;
    combat::down(&mut sim, 0, 0, Vector::Y);
    let threat = hpos0 + Vector::new(4.0, 0.9, 0.0);
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let mut carried = false;
    let mut revived = false;
    let mut events = vec![];
    for tick in 0..18 * TICK_HZ as u64 {
        nav.begin_tick();
        let seen: HashMap<u32, Vec<senses::Percept>> = if tick % 5 == 0 {
            let mut list = senses::scan(&mut sim, &_en, 1);
            list.push(senses::Percept { what: senses::Seems::Wrong, at: threat, sure: 0.9, seen: None });
            HashMap::from([(2, list)])
        } else {
            HashMap::new()
        };
        companions.tick(&mut sim, &mut nav, &seen, &[], "arrive", DT);
        sim.step(DT);
        if sim.players[1].carrying == 1 {
            carried = true;
        }
        events.append(&mut sim.events);
        if !sim.players[0].downed && !sim.players[0].dead {
            revived = true;
            break;
        }
    }
    assert!(carried, "never lifted the downed friend out of danger (events {:?})", events.iter().filter(|e| matches!(e, GameEvent::Carry { .. })).collect::<Vec<_>>());
    assert!(revived, "the dragged friend was never put back on their feet");
    let moved = (sim.players[0].m.pos - hpos0).length();
    assert!(moved > 4.0, "only moved the friend {moved} m from where they fell");
    assert!(events.iter().any(|e| matches!(e, GameEvent::Carry { on: true, .. })) && events.iter().any(|e| matches!(e, GameEvent::PlayerRevived { .. })));
}

#[test]
fn a_companion_throws_a_flare_for_a_friend_in_a_grip() {
    let (mut sim, _en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([1.5, h(&sim, 1.5, 0.0), 0.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 0.0), 0.0], 0.0));
    sim.players[1].bot = true;
    sim.players[0].grabbed_by = 999; // the person is in something's grip
    sim.players[1].nades[0] = 1;
    sim.phys.step();
    let human_mid = sim.players[0].center();
    let bot_pid = sim.players[1].pid;
    let bot_pos = sim.players[1].m.pos;
    let threat = Vector::new(bot_pos.x, bot_pos.y + 0.9, bot_pos.z + 6.0);
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let mut threw = false;
    for tick in 0..3 * TICK_HZ as u64 {
        nav.begin_tick();
        let seen: HashMap<u32, Vec<senses::Percept>> = if tick % 5 == 0 {
            HashMap::from([(
                2,
                vec![
                    senses::Percept { what: senses::Seems::Friend(1), at: human_mid, sure: 0.9, seen: Some(Seen { grabbed: true, person: true, ..Default::default() }) },
                    senses::Percept { what: senses::Seems::Wrong, at: threat, sure: 0.9, seen: None },
                ],
            )])
        } else {
            HashMap::new()
        };
        companions.tick(&mut sim, &mut nav, &seen, &[], "arrive", DT);
        sim.step(DT);
        if sim.thrown.iter().any(|t| t.owner == bot_pid && t.kind == ThrowKind::Flare) {
            threw = true;
            break;
        }
    }
    assert!(threw, "no flare for a grabbed friend (act {:?}, nades {}, events {:?})", companions.minds[&2].act, sim.players[1].nades[0], sim.events);
}

#[test]
fn they_push_one_sanitised_frame_every_tick_with_increasing_seq() {
    let (mut sim, _en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "a".into(), "A".into(), 0, 0, ([0.0, h(&sim, 0.0, 0.0), 0.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 2.0), 2.0], 0.0));
    sim.players[1].bot = true;
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let seen: HashMap<u32, Vec<senses::Percept>> = HashMap::from([(2, Vec::new())]);
    for _ in 0..7 {
        companions.tick(&mut sim, &mut nav, &seen, &[], "arrive", DT);
    }
    let q = &sim.players[1].queue;
    assert_eq!(q.len(), 7);
    let seqs: Vec<u32> = q.iter().map(|f| f.seq).collect();
    assert!(seqs.windows(2).all(|w| w[1] > w[0]), "{seqs:?}");
    assert!(q.iter().all(|f| f.move_x.is_finite() && f.move_z.is_finite() && f.yaw.is_finite() && f.pitch.is_finite()));
    assert!(q.iter().all(|f| f.weapon_slot == 5), "a story companion had the gun in hand");
}

#[test]
fn one_person_and_two_companions_are_still_measured_as_one() {
    let g = Game::new(1, 2, Mode::Story1, 5);
    assert_eq!(g.bots.len(), 2);
    assert_eq!(g.room.sim.players.iter().filter(|p| p.person()).count(), 1);
    assert_eq!(g.room.sim.scaling.players, 1);
    assert_eq!(g.room.host, g.room.sim.players[g.human()].pid);
    let h = g.human();
    assert!(g.room.sim.players[h].injector > 0, "the person alone did not get the needle");
    for i in g.bot_indices() {
        assert_eq!(g.room.sim.players[i].injector, 0, "a companion got the alone needle");
        assert!(g.room.sim.players[i].connected, "a companion is not a real slot");
        assert!(!g.room.sim.players[i].person());
    }
}

#[test]
fn the_wipe_waits_while_a_companion_stands_but_not_with_only_a_companion_standing() {
    let mut g = Game::new(1, 1, Mode::Story1, 5);
    let h = g.human();
    let b = g.bot_indices()[0];
    // Put the companion far away and down the human. The companion on its feet is still hope while they are only down.
    let bp = g.room.sim.players[b].m.pos;
    let far = Vector::new(bp.x + 20.0, 0.0, bp.z);
    let fy = g.room.sim.data.height_at(far.x, far.z) + 0.03;
    g.room.sim.teleport(b, ([far.x, fy, far.z], 0.0));
    g.room.sim.players[h].injector = 0;
    combat::down(&mut g.room.sim, h, 0, Vector::Y);
    let mut ticks = ((WIPE_SEC + 2.0) * TICK_HZ as f32) as usize;
    while ticks > 0 {
        g.idle(1);
        g.room.enemies.clear();
        ticks -= 1;
    }
    assert_eq!(g.room.story.key(), "arrive", "the stage restarted while a companion could still reach the downed person");
    assert!(g.room.sim.players[h].downed && !g.room.sim.players[h].dead);
    assert_eq!(g.count("stage"), 0, "a stage event went out during a possible rescue");
    // Now the companion is down too: nobody stands, nobody can reach, wipe.
    combat::down(&mut g.room.sim, b, 0, Vector::Y);
    for _ in 0..((WIPE_SEC + 2.0) * TICK_HZ as f32) as usize {
        g.idle(1);
        g.room.enemies.clear();
    }
    assert_eq!(g.room.phase, Phase::Playing);
    assert!(g.room.sim.players[h].alive(), "a wipe did not put the person back on their feet");
    assert!(g.room.sim.players[b].alive(), "a wipe did not put the companion back on their feet");
    assert!(g.log.iter().any(|e| e["kind"] == "stage" && e["what"] == "restart"), "no restart event");
}

#[test]
fn the_lift_leaves_without_a_companion_and_the_way_out_waits_for_people() {
    let mut g = Game::new(1, 1, Mode::Story2, 11);
    // Story2 runs on Blackwater.
    g.room.start_on(MapId::Site09);
    (g.room.director.on, g.room.storm.on) = (false, false);
    g.room.enemies.clear();
    g.room.enemies.npcs.clear();
    g.room.sim.traps.clear();
    g.nav = Nav::new(&g.room.sim.data);
    let h = g.human();
    let b = g.bot_indices()[0];
    // Skip the stages before the lift through the dev hook.
    for _ in 0..4 {
        g.room.story.skip(&mut g.room.sim);
    }
    assert_eq!(g.room.story.key(), "lift");
    // Person in the cage, companion outside it, far away.
    let [cx, cz, r] = site09::CAGE;
    let hy = g.room.sim.data.height_at(cx, cz) + 0.03;
    g.room.sim.teleport(h, ([cx, hy, cz], 0.0));
    let bx = cx + r + 6.0;
    let bz = cz + 6.0;
    let by = g.room.sim.data.height_at(bx, bz) + 0.03;
    g.room.sim.teleport(b, ([bx, by, bz], 0.0));
    let sw = thing(&g.room.sim, InteractKind::Switch, "lift");
    let sw_pos = Vector::from(sw);
    // Walk the person to the switch and press F.
    let mut ticks = 0;
    while g.room.sim.lift < 0.0 && ticks < 600 {
        g.step_human_toward([sw[0], sw[2]], Some(sw_pos), false);
        g.room.enemies.clear();
        ticks += 1;
    }
    assert!(g.room.sim.lift >= 0.0, "the lift never started with the companion outside the cage");
    // Let the ride finish; nobody in it is moved by the cage, and the stage still ends.
    let mut guard = 0;
    while g.room.story.key() == "lift" && guard < 45 * TICK_HZ {
        let before = g.room.sim.players[b].m.pos;
        g.idle(1);
        g.room.enemies.clear();
        let after = g.room.sim.players[b].m.pos;
        assert!((after - before).length() < 1.0, "the cage moved the companion who was not in it");
        guard += 1;
    }
    assert_eq!(g.room.story.key(), "escape", "the lift never arrived");
    // At the way out, the living person finishes the chapter while the companion is still far behind.
    g.room.sim.teleport(b, ([bx, by, bz], 0.0));
    let [ex, ez] = site09::EXIT;
    let ey = g.room.sim.data.height_at(ex, ez) + 0.03;
    g.room.sim.teleport(h, ([ex, ey, ez], 0.0));
    let mut guard = 0;
    while g.room.phase == Phase::Playing && guard < 600 {
        g.idle(1);
        g.room.enemies.clear();
        guard += 1;
    }
    assert_eq!(g.room.phase, Phase::Lobby, "the way out waited for a companion");
    assert!(g.log.iter().any(|e| e["type"] == "MatchEnd" && e["won"] == true), "the match did not end as won");
}

#[test]
fn people_take_a_companion_place_in_a_full_room() {
    let mut room = Room::new("TESTF".into(), 7, true);
    let first = join(&mut room, "person-0", 1);
    room.handle(first.pid, first.conn, ClientMsg::LobbyBots { n: 2 });
    assert_eq!(room.sim.players.iter().filter(|p| p.bot).count(), 2);
    assert_eq!(room.sim.players.len(), 3);
    let mut clients = vec![first];
    for k in 1..MAX_PLAYERS {
        clients.push(join(&mut room, &format!("person-{k}"), k as u64 + 1));
        assert!(room.sim.players.len() <= MAX_PLAYERS, "over the cap at {} joins", k + 1);
    }
    assert_eq!(room.sim.players.len(), MAX_PLAYERS);
    assert_eq!(room.sim.players.iter().filter(|p| p.person()).count(), MAX_PLAYERS);
    assert_eq!(room.sim.players.iter().filter(|p| p.bot).count(), 0, "a companion kept a person's place");
    // Asking for company in a full room adds nobody.
    room.handle(clients[0].pid, clients[0].conn, ClientMsg::LobbyBots { n: 2 });
    assert_eq!(room.sim.players.len(), MAX_PLAYERS);
    assert_eq!(room.sim.players.iter().filter(|p| p.bot).count(), 0);
}

#[test]
fn a_companion_costs_at_most_six_rays_for_one_look_around() {
    let (mut sim, mut en) = bare(MapId::Camp, 1234);
    let z0 = 3.0f32;
    let y0 = sim.data.height_at(0.0, z0) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([-3.0, sim.data.height_at(-3.0, z0) + 0.03, z0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, y0, z0], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    let mut visible = 0;
    for k in 0..16 {
        let a = (k as f32 - 7.5) * 0.09;
        let d = 4.0 + (k % 3) as f32 * 1.2;
        let (x, z) = (0.0 + a.sin() * d, z0 + a.cos() * d);
        if let Some(id) = en.spawn(&sim, EnemyKind::Shrieker, Vector::new(x, 0.0, z)) {
            let mid = en.get(id).unwrap().pos + Vector::Y * 0.9;
            if senses::sight(&sim, sim.players[1].eye(), 0.0, 0.0, mid) > 0.0 {
                visible += 1;
            }
        }
    }
    assert!(visible > senses::MAX_RAYS, "only {visible} of the monsters had a line; test geometry");
    assert_eq!(senses::MAX_RAYS, 6);
    let seen = senses::scan(&mut sim, &en, 1);
    let sighted = seen.iter().filter(|p| matches!(p.what, senses::Seems::Wrong | senses::Seems::Friend(_))).count();
    assert!(sighted <= 6, "{sighted} sight percepts in one scan");
    assert!(sighted >= 4, "the scan barely saw anything: {seen:?}");
}

#[test]
fn one_left_far_behind_runs_back_by_itself() {
    let mut g = Game::new(1, 1, Mode::Story1, 5);
    let h = g.human();
    let b = g.bot_indices()[0];
    // A couple of seconds together so the companion knows where the person was.
    for _ in 0..3 * TICK_HZ {
        g.tick_with(InputFrame { flashlight: true, ..Default::default() });
        g.room.enemies.clear();
    }
    let hp = g.room.sim.players[h].m.pos;
    let mut to = None;
    'search: for r in [50.0f32, 55.0, 60.0, 46.0] {
        for k in 0..72 {
            let a = k as f32 / 72.0 * std::f32::consts::TAU;
            let (x, z) = (hp.x + a.sin() * r, hp.z + a.cos() * r);
            if !g.nav.walkable([x, z], 0) {
                continue;
            }
            for _ in 0..12 {
                g.nav.begin_tick();
            }
            if g.nav.steer([x, z], [hp.x, hp.z], 0).is_none() {
                continue;
            }
            let y = g.room.sim.data.height_at(x, z) + 0.03;
            g.room.sim.teleport(b, ([x, y, z], 0.0));
            to = Some(Vector::new(x, y, z));
            break 'search;
        }
    }
    let start = to.expect("no spot 60 m away with a way back on Pinefall");
    assert!((start - hp).length() > 50.0);
    let mut ticks = 0;
    while ticks < 40 * TICK_HZ {
        g.tick_with(InputFrame { flashlight: true, ..Default::default() });
        g.room.enemies.clear();
        ticks += 1;
        let bp = g.room.sim.players[b].m.pos;
        if (bp - hp).length() < 12.0 {
            break;
        }
    }
    let bp = g.room.sim.players[b].m.pos;
    let d = (bp - hp).length();
    assert!(d < 15.0, "left behind at 60 m, the companion only got to {d} m in {} s", ticks as f32 * DT);
}

#[test]
fn callouts_are_one_at_a_time_ranging_over_what_they_believe() {
    let mut g = Game::new(1, 2, Mode::Story1, 5);
    let h = g.human();
    // A few noises near the camp while the squad walks a little.
    let hp = g.room.sim.players[h].m.pos;
    for k in 0..6 {
        let at = [hp.x + 4.0 + k as f32, hp.y + 0.5, hp.z + 3.0];
        g.room.sim.noise.push(NoiseEvent { tick: g.room.sim.tick, kind: if k % 2 == 0 { NoiseKind::Gunshot } else { NoiseKind::Voice }, source: 0, pos: at, radius: 40.0 });
        for _ in 0..TICK_HZ {
            g.idle(1);
            g.room.enemies.clear();
        }
    }
    let lines = g.callouts();
    assert!(!lines.is_empty(), "nobody ever said anything");
    let keys = ["see", "heard", "behind", "friend_wrong", "help", "reload", "down", "coming", "safe", "lost", "core", "here", "scared", "joke"];
    for (by, key) in &lines {
        assert!(g.bots.contains(by), "callout by somebody not a companion: {by}");
        assert!(keys.contains(&key.as_str()), "unknown callout key {key}");
    }
}

#[test]
fn callout_spacing_is_shared_by_every_companion() {
    let mut g = Game::new(1, 2, Mode::Story1, 5);
    let h = g.human();
    let hp = g.room.sim.players[h].m.pos;
    let mut spoken: Vec<u64> = Vec::new();
    for k in 0..8 {
        let at = [hp.x + 4.0 + k as f32, hp.y + 0.5, hp.z + 3.0];
        g.room.sim.noise.push(NoiseEvent { tick: g.room.sim.tick, kind: if k % 2 == 0 { NoiseKind::Gunshot } else { NoiseKind::Voice }, source: 0, pos: at, radius: 40.0 });
        for _ in 0..TICK_HZ {
            let before = g.log.len();
            g.idle(1);
            g.room.enemies.clear();
            let tick = g.room.sim.tick;
            if g.log[before..].iter().any(|e| e["kind"] == "callout") {
                spoken.push(tick);
            }
        }
    }
    assert!(!spoken.is_empty(), "nobody ever said anything");
    let gap = tune::get(T::BotTalk) * TICK_HZ as f32;
    for w in spoken.windows(2) {
        let d = w[1] - w[0];
        assert!(d as f32 >= gap - 1.5, "two callouts {d} ticks apart with BotTalk {gap}");
    }
}

#[test]
fn something_wrong_in_sight_stops_dark_and_backs_to_a_person_and_only_a_shot_brings_the_gun_up() {
    let (mut sim, _en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([-3.0, h(&sim, -3.0, 2.0), 2.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 3.0), 3.0], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    let human_mid = sim.players[0].center();
    let human_pid = sim.players[0].pid;
    let threat = Vector::new(0.0, sim.players[1].eye().y, 3.0 + 6.2);
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let start = sim.players[1].m.pos;
    let seen_at = |shot: bool| {
        let mut v = vec![
            senses::Percept { what: senses::Seems::Friend(human_pid), at: human_mid, sure: 0.9, seen: Some(Seen { person: true, ..Default::default() }) },
            wrong_at(threat),
        ];
        if shot {
            v.push(shot_at(human_mid));
        }
        HashMap::from([(2, v)])
    };
    // Stop dead for the reaction time, crouched, dark, facing it.
    for t in 0..8u32 {
        nav.begin_tick();
        let s = if t % 5 == 0 { seen_at(false) } else { HashMap::new() };
        sim.players[1].fear = 0.0;
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
    }
    let p = &sim.players[1];
    assert!((p.m.pos - start).length() < 0.08, "moved during the reaction time: {}", (p.m.pos - start).length());
    assert!(p.m.crouched(), "did not crouch");
    assert!(!p.light, "light on");
    assert!(p.slung && p.shots == 0, "gun up on something six metres away and not closing");
    let dir = Vector::new(threat.x - p.m.pos.x, 0.0, threat.z - p.m.pos.z).normalize();
    assert!(combat::aim_dir(p.m.yaw, 0.0).dot(dir) > 0.7, "not facing it");
    // Then back away towards the person, still facing it and still unarmed.
    for t in 8..150u32 {
        nav.begin_tick();
        let s = if t % 5 == 0 { seen_at(false) } else { HashMap::new() };
        sim.players[1].fear = 0.0;
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
    }
    let p = &sim.players[1];
    let moved = p.m.pos - start;
    assert!(moved.x < -0.8, "did not back toward the person on the left: moved {moved:?}");
    let to_threat = Vector::new(threat.x - p.m.pos.x, 0.0, threat.z - p.m.pos.z).normalize();
    assert!(combat::aim_dir(p.m.yaw, 0.0).dot(to_threat) > 0.65, "turned its back on it");
    assert!(p.m.crouched() && !p.light && p.slung && p.shots == 0, "crouched {} light {} slung {} shots {}", p.m.crouched(), p.light, p.slung, p.shots);
    assert_eq!(companions.minds[&2].act, Act::Search);
    // A person fires: now the gun may come up, still facing it.
    for t in 150..280u32 {
        nav.begin_tick();
        let s = if t % 5 == 0 { seen_at(true) } else { HashMap::new() };
        sim.players[1].fear = 0.0;
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
    }
    assert!(!sim.players[1].slung && sim.players[1].shots > 0, "a person's shot did not bring the gun up: slung {} shots {}", sim.players[1].slung, sim.players[1].shots);
}

#[test]
fn panic_runs_to_a_friend_waits_fifteen_seconds_and_fear_is_halved_beside_a_person() {
    // Part one: panic runs to a point behind the friend, not away from it, and cannot happen again for 15 s.
    let (mut sim, _en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([-8.0, h(&sim, -8.0, 3.0), 3.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 3.0), 3.0], 0.0));
    sim.players[1].bot = true;
    sim.players[1].fear = 1.0;
    sim.phys.step();
    let human_mid = sim.players[0].center();
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let mut panics: Vec<(u64, u64)> = vec![];
    let mut in_panic = false;
    let mut scan_i = 0u32;
    let total = 30 * TICK_HZ as u64;
    for t in 0..total {
        nav.begin_tick();
        let bp = sim.players[1].m.pos;
        let d = [5.3f32, 4.9, 4.5, 4.1, 3.8][(scan_i % 5) as usize];
        let mut list = vec![friend_at(1, human_mid)];
        list.push(wrong_at(Vector::new(bp.x, bp.y + 0.9, bp.z + d)));
        let s: HashMap<u32, Vec<senses::Percept>> = if t % 5 == 0 {
            scan_i += 1;
            HashMap::from([(2, list)])
        } else {
            HashMap::new()
        };
        sim.players[1].fear = 1.0;
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
        let act = companions.minds[&2].act;
        if act == Act::Panic && !in_panic {
            in_panic = true;
            panics.push((t, 0));
        } else if act != Act::Panic && in_panic {
            in_panic = false;
            panics.last_mut().unwrap().1 = t;
        }
    }
    let hp = sim.players[0].m.pos;
    let bp = sim.players[1].m.pos;
    assert!(bp.x < -5.5 && (bp - hp).length() < 4.0, "panic did not run behind the friend: bot {bp:?}, friend {hp:?}");
    assert!(panics.len() >= 2, "expected a panic, a 15 s wait, then another: {panics:?}");
    let gap = panics[1].0 - panics[0].1;
    assert!(gap as f32 >= 15.0 * TICK_HZ as f32 - 2.0, "second panic only {gap} ticks after the first ended");
    assert!(panics[0].1 > panics[0].0 && panics[0].0 < 4 * TICK_HZ as u64, "first panic did not finish in time: {panics:?}");

    // Part two: being within 5 m of a person halves the fear of what is seen.
    let (mut sim, _en) = bare(MapId::Camp, 3);
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([-2.0, h(&sim, -2.0, 3.0), 3.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 3.0), 3.0], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let threat = Vector::new(0.0, sim.players[1].eye().y, 3.0 + 10.0);
    let mut run = |sim: &mut Sim, nav: &mut Nav, human_mid: Vector, ticks: u32| -> Vec<Act> {
        let mut acts = vec![];
        for t in 0..ticks {
            nav.begin_tick();
            let s: HashMap<u32, Vec<senses::Percept>> = if t % 5 == 0 {
                HashMap::from([(2, vec![friend_at(1, human_mid), wrong_at(threat)])])
            } else {
                HashMap::new()
            };
            sim.players[1].fear = 0.9;
            companions.tick(sim, nav, &s, &[], "arrive", DT);
            sim.step(DT);
            acts.push(companions.minds[&2].act);
        }
        acts
    };
    let near_mid = sim.players[0].center();
    let acts = run(&mut sim, &mut nav, near_mid, 70);
    assert!(acts.iter().all(|a| *a != Act::Panic), "panicked with a person right beside it: {acts:?}");
    // Same fear, the person now far away: panic.
    let far = [-14.0f32, 3.0];
    let fy = sim.data.height_at(far[0], far[1]) + 0.03;
    sim.teleport(0, ([far[0], fy, far[1]], 0.0));
    let far_mid = sim.players[0].center();
    let acts = run(&mut sim, &mut nav, far_mid, 90);
    assert!(acts.iter().any(|a| *a == Act::Panic), "never panicked with the person far and fear high: {acts:?}");
}

#[test]
fn six_temperaments_make_six_different_people() {
    assert_eq!(TEMPER.len(), NAMES.len());
    for i in 0..TEMPER.len() {
        for j in i + 1..TEMPER.len() {
            assert_ne!(TEMPER[i], TEMPER[j], "{} and {} have the same temperament", NAMES[i], NAMES[j]);
        }
    }
    let marek = TEMPER[0];
    let jonah = TEMPER[1];
    let petra = TEMPER[5];
    assert!(marek.nerve == TEMPER.iter().map(|t| t.nerve).fold(0.0f32, f32::max));
    assert!(marek.reaction == TEMPER.iter().map(|t| t.reaction).fold(0.0f32, f32::max));
    assert!(petra.chat == TEMPER.iter().map(|t| t.chat).fold(9.0f32, f32::min));
    assert!(petra.follow == TEMPER.iter().map(|t| t.follow).fold(0.0f32, f32::max));
    assert!(petra.chat < 0.5 && marek.chat > petra.chat);
    assert!(jonah.chat >= 1.3 && jonah.reaction <= 0.8 && jonah.follow < 3.6);
    assert!(TEMPER[3].curiosity == TEMPER.iter().map(|t| t.curiosity).fold(0.0f32, f32::max));
    assert!(TEMPER[2].behind == TEMPER.iter().map(|t| t.behind).fold(0.0f32, f32::max));

    // Two in one squad, clearly different: seed 0 gives Marek (brave, slow, keeps back) and Jonah (runs forward, talks).
    let mut g = Game::new(1, 2, Mode::Story1, 0);
    g.room.story.on = false; // no beacons pulling them off after twenty seconds
    let names: Vec<String> = g.room.sim.players.iter().filter(|p| p.bot).map(|p| p.name.clone()).collect();
    assert!(names.contains(&"Marek".to_string()) && names.contains(&"Jonah".to_string()), "{names:?}");
    let h = g.human();
    let mut sum = [0.0f32; 2];
    let mut cnt = [0u32; 2];
    let mut max_turn = 0.0f32;
    for t in 0..24 * TICK_HZ {
        let before: Vec<f32> = g.bot_indices().iter().map(|&i| g.room.sim.players[i].m.yaw).collect();
        g.tick_with(InputFrame { flashlight: true, ..Default::default() });
        g.room.enemies.clear();
        for (k, &i) in g.bot_indices().iter().enumerate() {
            let p = &g.room.sim.players[i];
            let mut d = (p.m.yaw - before[k]).rem_euclid(std::f32::consts::TAU);
            if d > std::f32::consts::PI {
                d -= std::f32::consts::TAU;
            }
            max_turn = max_turn.max(d.abs() / DT);
            if t >= 15 * TICK_HZ {
                sum[k] += (p.m.pos - g.room.sim.players[h].m.pos).length();
                cnt[k] += 1;
            }
        }
    }
    let bots: Vec<usize> = g.bot_indices();
    let mut mean = [0.0f32; 2];
    for k in 0..2 {
        mean[k] = sum[k] / cnt[k] as f32;
    }
    let marek_k = bots.iter().position(|&i| g.room.sim.players[i].name == "Marek").unwrap();
    let jonah_k = bots.iter().position(|&i| g.room.sim.players[i].name == "Jonah").unwrap();
    let calls = g.callouts();
    println!("temperaments:");
    for (k, &i) in bots.iter().enumerate() {
        let name = &g.room.sim.players[i].name;
        let row = &TEMPER[NAMES.iter().position(|n| n == name).unwrap()];
        let by = g.room.sim.players[i].pid;
        println!(
            "  {name}: nerve {:.2} reaction {:.2} follow {:.1} chat {:.2} curiosity {:.2} behind {:.2} | mean distance {:.2} m, callouts {}",
            row.nerve, row.reaction, row.follow, row.chat, row.curiosity, row.behind, mean[k], calls.iter().filter(|(b, _)| *b == by).count()
        );
    }
    assert!(mean[jonah_k] + 0.7 < mean[marek_k], "Jonah {:.2} m vs Marek {:.2} m", mean[jonah_k], mean[marek_k]);
    assert!(max_turn <= 6.1, "head snapped at {max_turn} rad/s");
}

#[test]
fn seeing_your_own_face_is_wrong_at_once_whatever_the_distance() {
    for dist in [4.0f32, 6.2] {
        let (mut sim, mut en) = bare(MapId::Camp, 3);
        let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
        sim.add_player(2, "bot".into(), "B".into(), 0, 0, ([0.0, h(&sim, 0.0, 3.0), 3.0], 0.0));
        sim.players[0].bot = true;
        sim.phys.step();
        let id = en.spawn(&sim, EnemyKind::Mimic, Vector::new(0.0, 0.0, 3.0 + dist)).unwrap();
        {
            let e = en.list.iter_mut().find(|e| e.id == id).unwrap();
            e.pos = Vector::new(0.0, sim.data.height_at(0.0, 3.0 + dist), 3.0 + dist);
            e.disguised = true;
            e.target = 2; // the companion's own face
        }
        let seen = senses::scan(&mut sim, &en, 0);
        assert!(seen.iter().any(|p| p.what == senses::Seems::Friend(2)), "scan no longer hands over the own-face mask at {dist} m: {seen:?}");
        let mut companions = Companions::default();
        let mut nav = Nav::new(&sim.data);
        let mut events = vec![];
        let start = sim.players[0].m.pos;
        for t in 0..120u32 {
            nav.begin_tick();
            let s: HashMap<u32, Vec<senses::Percept>> = if t % 5 == 0 { HashMap::from([(2, senses::scan(&mut sim, &en, 0))]) } else { HashMap::new() };
            sim.players[0].fear = 0.0;
            companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
            sim.step(DT);
            events.append(&mut sim.events);
            // Keep the mimic in the companion's view while it backs away.
            if t % 5 == 0 {
                let bp = sim.players[0].m.pos;
                let e = en.list.iter_mut().find(|e| e.id == id).unwrap();
                let yaw = sim.players[0].m.yaw;
                e.pos = Vector::new(bp.x + yaw.sin() * dist, sim.data.height_at(bp.x + yaw.sin() * dist, bp.z + yaw.cos() * dist), bp.z + yaw.cos() * dist);
            }
        }
        assert!(events.iter().any(|e| matches!(e, GameEvent::Callout { by: 2, key: "friend_wrong" })), "no friend_wrong at {dist} m: {events:?}");
        assert!(companions.minds[&2].act == Act::Search || companions.minds[&2].act == Act::Panic, "acted like it was a friend at {dist} m: {:?}", companions.minds[&2].act);
        assert!(sim.players[0].slung && sim.players[0].shots == 0, "gun up on your own face, static, at {dist} m");
        let moved = sim.players[0].m.pos - start;
        assert!(moved.length() > 0.4, "never backed away from its own face at {dist} m");
    }
}

#[test]
fn the_same_friend_in_two_places_is_nobodys_until_one_shows_itself() {
    let (mut sim, mut en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([-1.7, h(&sim, -1.7, 8.0), 8.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 3.0), 3.0], 0.0));
    sim.players[1].bot = true;
    sim.players[0].light = true; // the real friend is easy to see
    sim.players[0].torch.beam = 1.0;
    sim.phys.step();
    let id = en.spawn(&sim, EnemyKind::Mimic, Vector::new(1.7, 0.0, 8.0)).unwrap();
    {
        let e = en.list.iter_mut().find(|e| e.id == id).unwrap();
        e.pos = Vector::new(1.7, sim.data.height_at(1.7, 8.0), 8.0);
        e.disguised = true;
        e.target = 1;
    }
    let seen = senses::scan(&mut sim, &en, 1);
    let friends: Vec<Vector> = seen.iter().filter(|p| p.what == senses::Seems::Friend(1)).map(|p| p.at).collect();
    assert_eq!(friends.len(), 2, "expected two places for one friend: {seen:?}");
    assert!(flat(friends[0], friends[1]) > 3.0);
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let mut events = vec![];
    let start = sim.players[1].m.pos;
    let far_wrong = Vector::new(0.0, sim.players[1].eye().y, 3.0 + 8.0);
    for t in 0..60u32 {
        nav.begin_tick();
        let s: HashMap<u32, Vec<senses::Percept>> = if t % 5 == 0 {
            let mut list = senses::scan(&mut sim, &en, 1);
            // A person's shot and a wrong thing elsewhere: still not one shot while the two are unknown.
            list.push(shot_at(Vector::new(0.0, 0.5, 3.0)));
            list.push(wrong_at(far_wrong));
            HashMap::from([(2, list)])
        } else {
            HashMap::new()
        };
        sim.players[1].fear = 0.0;
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
        events.append(&mut sim.events);
    }
    assert!(events.iter().any(|e| matches!(e, GameEvent::Callout { by: 2, key: "friend_wrong" })), "{events:?}");
    assert_eq!(companions.minds[&2].act, Act::Search);
    assert!(sim.players[1].slung && sim.players[1].shots == 0, "shot while it did not know which was which");
    let moved = sim.players[1].m.pos - start;
    assert!(moved.z < -0.4 || moved.x.abs() > 0.4, "did not back away from both: moved {moved:?}");
    // One of them shows itself: a Wrong where the face was. Now the gun may speak.
    let shown = friends[1];
    for t in 60..200u32 {
        nav.begin_tick();
        let s: HashMap<u32, Vec<senses::Percept>> = if t % 5 == 0 {
            HashMap::from([(2, vec![shot_at(Vector::new(0.0, 0.5, 3.0)), wrong_at(shown)])])
        } else {
            HashMap::new()
        };
        sim.players[1].fear = 0.0;
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
        events.append(&mut sim.events);
    }
    assert!(sim.players[1].shots > 0, "still would not shoot after one of them showed itself");
}

#[test]
fn what_look_tells_comes_on_the_percept_and_not_from_the_real_player() {
    // A Mimic wearing a dead friend: the percept shows a teammate standing there; the truth is dead.
    let (mut sim, mut en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([-6.0, h(&sim, -6.0, 3.0), 3.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 3.0), 3.0], 0.0));
    sim.players[1].bot = true;
    sim.players[0].dead = true;
    sim.phys.step();
    let id = en.spawn(&sim, EnemyKind::Mimic, Vector::new(0.0, 0.0, 9.0)).unwrap();
    {
        let e = en.list.iter_mut().find(|e| e.id == id).unwrap();
        e.pos = Vector::new(0.0, sim.data.height_at(0.0, 9.0), 9.0);
        e.disguised = true;
        e.target = 1;
    }
    let seen = senses::scan(&mut sim, &en, 1);
    let f = seen.iter().find(|p| p.what == senses::Seems::Friend(1)).expect("mask not believed");
    let shown = f.seen.expect("a friend percept carries what the eyes see");
    let truth = senses::look(&sim, 1).unwrap();
    assert!(truth.dead, "the real player is dead");
    assert!(!shown.dead && !shown.down && shown.person, "the mask showed the real player's death: {shown:?}");

    // A real friend: light, crouch and down come from the player himself.
    let (mut sim, _en) = bare(MapId::Camp, 3);
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([0.0, h(&sim, 0.0, 8.0), 8.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 3.0), 3.0], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    let light = 1.0; // light on
    sim.players[0].light = true;
    sim.players[0].torch.beam = light;
    sim.players[0].m.height = CROUCH_HEIGHT;
    let seen = senses::scan(&mut sim, &_en, 1);
    let f = seen.iter().find(|p| p.what == senses::Seems::Friend(1)).expect("real friend not seen");
    let s = f.seen.unwrap();
    assert!(s.light && s.crouch && s.person && !s.down);
    // Downed close by: noticed with its state.
    sim.players[0].m.height = STAND_HEIGHT;
    sim.players[0].light = false;
    sim.players[0].torch.beam = 0.0;
    combat::down(&mut sim, 0, 0, Vector::Y);
    let x = sim.players[1].m.pos.x + 1.5;
    let z = sim.players[1].m.pos.z;
    sim.teleport(0, ([x, sim.data.height_at(x, z) + 0.03, z], 0.0));
    let seen = senses::scan(&mut sim, &_en, 1);
    let f = seen.iter().find(|p| p.what == senses::Seems::Friend(1)).expect("downed friend not noticed");
    assert!(f.seen.unwrap().down && !f.seen.unwrap().dead);
}

#[test]
fn a_companion_may_follow_a_mimic_it_believes_in_until_it_is_close() {
    let (mut sim, mut en) = bare(MapId::Camp, 3);
    let h = |sim: &Sim, x: f32, z: f32| sim.data.height_at(x, z) + 0.03;
    sim.add_player(1, "human".into(), "H".into(), 0, 0, ([40.0, h(&sim, 40.0, 3.0), 3.0], 0.0));
    sim.add_player(2, "bot".into(), "B".into(), 1, 1, ([0.0, h(&sim, 0.0, 3.0), 3.0], 0.0));
    sim.players[1].bot = true;
    sim.phys.step();
    let id = en.spawn(&sim, EnemyKind::Mimic, Vector::new(0.0, 0.0, 9.0)).unwrap();
    {
        let e = en.list.iter_mut().find(|e| e.id == id).unwrap();
        e.pos = Vector::new(0.0, sim.data.height_at(0.0, 9.0), 9.0);
        e.disguised = true;
        e.target = 1;
    }
    let mut companions = Companions::default();
    let mut nav = Nav::new(&sim.data);
    let mut events = vec![];
    let mut followed = false;
    let mut betrayed = false;
    for t in 0..260u32 {
        nav.begin_tick();
        let s: HashMap<u32, Vec<senses::Percept>> = if t % 5 == 0 {
            let list = senses::scan(&mut sim, &en, 1);
            if list.iter().any(|p| p.what == senses::Seems::Wrong) && !betrayed {
                betrayed = true;
            }
            HashMap::from([(2, list)])
        } else {
            HashMap::new()
        };
        sim.players[1].fear = 0.0;
        companions.tick(&mut sim, &mut nav, &s, &[], "arrive", DT);
        sim.step(DT);
        events.append(&mut sim.events);
        let epos = en.get(id).unwrap().pos;
        let d = (sim.players[1].m.pos - epos).length();
        if companions.minds[&2].act == Act::Follow && d < 5.6 && d > 5.0 && !betrayed {
            followed = true;
        }
        if followed && betrayed && events.iter().any(|e| matches!(e, GameEvent::Callout { by: 2, key: "friend_wrong" })) {
            break;
        }
    }
    assert!(followed, "never followed the face it believed in (dist {:.1}, act {:?})", (sim.players[1].m.pos - en.get(id).unwrap().pos).length(), companions.minds[&2].act);
    assert!(betrayed, "never saw through the face at arm's length");
    assert!(events.iter().any(|e| matches!(e, GameEvent::Callout { by: 2, key: "friend_wrong" })), "{events:?}");
    assert!(sim.players[1].shots == 0, "shot the teammate it thought it followed");
}

fn act_name(a: Act) -> &'static str {
    match a {
        Act::Follow => "Follow",
        Act::Wait => "Wait",
        Act::Fetch => "Fetch",
        Act::Use => "Use",
        Act::Revive => "Revive",
        Act::Hide => "Hide",
        Act::Panic => "Panic",
        Act::Search => "Search",
    }
}









struct SeedReport {
    ticks: u64,
    bots: Vec<BotLine>,
    human_downs: usize,
    revived: usize,
    doors: usize,
    stage: &'static str,
    calm: f32,
    calm_ticks: u32,
}

struct BotLine {
    name: String,
    acts: HashMap<&'static str, f32>,
    near_up: f32,
    up_ticks: u32,
    calm_near: f32,
    calm_ticks: u32,
    shots: usize,
    downs: usize,
    end: String,
}

fn play_seed(seed: u32) -> SeedReport {
    let mut g = Game::new(1, 2, Mode::Story1, seed);
    g.room.director.on = true;
    g.room.storm.on = true;
    let note = thing(&g.room.sim, InteractKind::Note, "ranger1");
    let note_v = Vector::from(note);
    let h = g.human();
    let human_pid = g.room.sim.players[h].pid;
    let bots: Vec<usize> = g.bot_indices();
    let total = 120 * TICK_HZ as u64;
    let start_tick = g.room.sim.tick;
    let mut act_ticks: HashMap<(u32, &'static str), u32> = HashMap::new();
    let mut near_up: HashMap<u32, u32> = HashMap::new();
    let mut up_ticks: HashMap<u32, u32> = HashMap::new();
    let mut calm_near: HashMap<u32, u32> = HashMap::new();
    let mut calm_ticks: HashMap<u32, u32> = HashMap::new();
    while g.room.sim.tick - start_tick < total && g.room.phase == Phase::Playing {
        let stage = g.room.story.key();
        let hp = g.room.sim.players[h].m.pos;
        let downed = g.room.sim.players[h].downed;
        let dead = g.room.sim.players[h].dead;
        if dead {
            g.idle(1);
        } else if downed {
            // Alone with the needle: the person holds F on it while a companion runs over.
            g.tick_with(InputFrame { revive: true, ..Default::default() });
        } else {
            match stage {
                "arrive" => {
                    if (hp.x - note[0]).hypot(hp.z - note[2]) > 1.6 {
                        g.step_human_toward([note[0], note[2]], Some(note_v), false);
                    } else {
                        let eye = g.room.sim.players[h].eye();
                        let d = note_v - eye;
                        let mut f = InputFrame { yaw: d.x.atan2(d.z), pitch: d.y.atan2(d.x.hypot(d.z)).clamp(-1.2, 1.2), ..Default::default() };
                        if g.f_cool <= 0.0 {
                            f.revive = true;
                            g.f_cool = 0.4;
                        }
                        g.tick_with(f);
                    }
                }
                "cores" => {
                    if g.room.sim.players[h].core == 0 {
                        let drop = g.room.sim.drops.iter().filter(|d| d.what == Loot::Core).min_by(|a, b| (a.pos - hp).length().total_cmp(&(b.pos - hp).length())).map(|d| d.pos);
                        if let Some(at) = drop {
                            g.step_human_toward([at.x, at.z], Some(at + Vector::Y * 0.25), false);
                        } else {
                            g.idle(1);
                        }
                    } else {
                        let slot = g
                            .room
                            .sim
                            .data
                            .interacts
                            .iter()
                            .filter(|t| t.kind == InteractKind::FuseSlot && t.key.starts_with("core_") && !g.room.sim.used.contains(&t.id))
                            .min_by(|a, b| (Vector::from(a.p) - hp).length().total_cmp(&(Vector::from(b.p) - hp).length()))
                            .map(|t| Vector::from(t.p));
                        if let Some(at) = slot {
                            g.step_human_toward([at.x, at.z], Some(at), false);
                        } else {
                            g.idle(1);
                        }
                    }
                }
                "pumps" => {
                    let pv = [-60.0f32, -7.0f32];
                    if (hp.x - pv[0]).hypot(hp.z - pv[1]) > 1.5 {
                        g.step_human_toward(pv, None, false);
                    } else {
                        g.tick_with(InputFrame { yaw: (g.room.sim.tick as f32 * 0.03).sin() * 2.0, ..Default::default() });
                    }
                }
                _ => {
                    g.tick_with(InputFrame { yaw: (g.room.sim.tick as f32 * 0.03).sin() * 2.0, ..Default::default() });
                }
            }
        }
        let hp = g.room.sim.players[h].m.pos;
        let human_up = !g.room.sim.players[h].downed && !g.room.sim.players[h].dead;
        for &i in &bots {
            let p = &g.room.sim.players[i];
            let act = g.room.companions.minds.get(&p.pid).map(|m| m.act);
            if p.alive() && let Some(a) = act {
                *act_ticks.entry((p.pid, act_name(a))).or_insert(0) += 1;
            }
            if human_up && p.alive() {
                *up_ticks.entry(p.pid).or_insert(0) += 1;
                if (p.m.pos - hp).length() < 12.0 {
                    *near_up.entry(p.pid).or_insert(0) += 1;
                }
                let clear = matches!(act, Some(Act::Follow | Act::Wait))
                    && !g.room.enemies.list.iter().chain(g.room.enemies.away.iter()).any(|e| {
                        e.hp > 0.0 && ((e.pos - hp).length() < 15.0 || (e.pos - p.m.pos).length() < 15.0)
                    });
                if clear {
                    *calm_ticks.entry(p.pid).or_insert(0) += 1;
                    if (p.m.pos - hp).length() < 12.0 {
                        *calm_near.entry(p.pid).or_insert(0) += 1;
                    }
                }
            }
        }
    }
    let mut lines = vec![];
    for &i in &bots {
        let p = &g.room.sim.players[i];
        let pid = p.pid;
        let mut acts: HashMap<&'static str, f32> = HashMap::new();
        for a in ["Follow", "Wait", "Fetch", "Use", "Revive", "Hide", "Panic", "Search"] {
            acts.insert(a, *act_ticks.get(&(pid, a)).unwrap_or(&0) as f32 * DT);
        }
        let up = *up_ticks.get(&pid).unwrap_or(&0);
        let shots = g.log.iter().filter(|e| e["kind"] == "shot_fx" && e["by"].as_u64() == Some(pid as u64)).count();
        let downs = g.log.iter().filter(|e| e["kind"] == "player_downed" && e["target"].as_u64() == Some(pid as u64)).count();
        let ct = *calm_ticks.get(&pid).unwrap_or(&0);
        lines.push(BotLine {
            name: p.name.clone(),
            acts,
            near_up: if up > 0 { *near_up.get(&pid).unwrap_or(&0) as f32 / up as f32 } else { 0.0 },
            up_ticks: up,
            calm_near: if ct > 0 { *calm_near.get(&pid).unwrap_or(&0) as f32 / ct as f32 } else { 0.0 },
            calm_ticks: ct,
            shots,
            downs,
            end: if p.alive() { "up".into() } else if p.downed { "down".into() } else { "dead".into() },
        });
    }
    let human_downs = g.log.iter().filter(|e| e["kind"] == "player_downed" && e["target"].as_u64() == Some(human_pid as u64)).count();
    let revived = g.log.iter().filter(|e| e["kind"] == "player_revived").count();
    let doors = g.log.iter().filter(|e| e["kind"] == "interact" && e["what"] == "door").count();
    let stage = match g.room.story.key() {
        "arrive" => "arrive",
        "cores" => "cores",
        "pumps" => "pumps",
        _ => "escape",
    };
    let seed_calm_n: u32 = lines.iter().map(|b| (b.calm_near * b.calm_ticks as f32).round() as u32).sum();
    let seed_calm_t: u32 = lines.iter().map(|b| b.calm_ticks).sum();
    let calm = if seed_calm_t > 0 { seed_calm_n as f32 / seed_calm_t as f32 } else { 0.0 };
    SeedReport { ticks: g.room.sim.tick - start_tick, bots: lines, human_downs, revived, doors, stage, calm, calm_ticks: seed_calm_t }
}

#[test]
fn two_companions_play_a_full_two_minute_match_on_five_seeds() {
    let started = std::time::Instant::now();
    let seeds = [0u32, 5, 11, 22, 1234];
    let mut reports = Vec::new();
    let mut total_act: HashMap<&'static str, f32> = HashMap::from([("Follow", 0.0), ("Wait", 0.0), ("Fetch", 0.0), ("Use", 0.0), ("Revive", 0.0), ("Hide", 0.0), ("Panic", 0.0), ("Search", 0.0)]);
    let mut total_up = 0u32;
    let mut total_near = 0.0f32;
    let mut seed_calm: Vec<f32> = Vec::new();
    let mut total_shots = 0usize;
    let mut total_downs = 0usize;
    let mut total_bots = 0usize;
    println!("two-minute matches (director on, 1 person + 2 companions):");
    for seed in seeds {
        let r = play_seed(seed);
        println!(
            "seed {seed}: {} ticks, stage {} | human downs {}, revived {}, doors {} | clear Follow/Wait within 12 m {:.0}% ({} s)",
            r.ticks, r.stage, r.human_downs, r.revived, r.doors, r.calm * 100.0, r.calm_ticks as f32 * DT
        );
        seed_calm.push(r.calm);
        for b in &r.bots {
            let acts: Vec<String> = ["Follow", "Wait", "Fetch", "Use", "Revive", "Hide", "Panic", "Search"]
                .iter()
                .filter(|a| b.acts[*a] >= 0.05)
                .map(|a| format!("{a} {:.1}s", b.acts[*a]))
                .collect();
            println!(
                "  {}: within 12 m while both up {:.0}% ({} s up), clear Follow/Wait {:.0}% ({} s), shots {}, downs {}, end {} | {}",
                b.name,
                b.near_up * 100.0,
                b.up_ticks as f32 * DT,
                b.calm_near * 100.0,
                b.calm_ticks as f32 * DT,
                b.shots,
                b.downs,
                b.end,
                acts.join(", ")
            );
            for (a, v) in &b.acts {
                *total_act.entry(*a).or_insert(0.0) += *v;
            }
            total_shots += b.shots;
            total_downs += b.downs;
            total_bots += 1;
            if b.up_ticks > 0 {
                total_up += b.up_ticks;
                total_near += b.near_up * b.up_ticks as f32;
            }
        }
        assert_eq!(r.ticks, 120 * TICK_HZ as u64, "seed {seed} did not run the full two minutes");
        assert_eq!(r.bots.len(), 2);
        reports.push(r);
    }
    let elapsed = started.elapsed().as_secs_f32();
    let denom: f32 = reports.iter().map(|r| r.ticks as f32 * DT * r.bots.len() as f32).sum();
    let frac = |a: &str| total_act.get(a).copied().unwrap_or(0.0) / denom;
    let near = if total_up > 0 { total_near / total_up as f32 } else { 0.0 };
    let calm_avg = seed_calm.iter().sum::<f32>() / seed_calm.len().max(1) as f32;
    println!(
        "average over {} companion-runs in {:.1} s: Follow {:.0}%, Wait {:.0}%, Fetch {:.0}%, Use {:.0}%, Revive {:.0}%, Hide {:.0}%, Panic {:.1}%, Search {:.0}% | within 12 m while both up {:.0}% | clear Follow/Wait within 12 m {:.0}% | shots {} downs {}",
        total_bots,
        elapsed,
        frac("Follow") * 100.0,
        frac("Wait") * 100.0,
        frac("Fetch") * 100.0,
        frac("Use") * 100.0,
        frac("Revive") * 100.0,
        frac("Hide") * 100.0,
        frac("Panic") * 100.0,
        frac("Search") * 100.0,
        near * 100.0,
        calm_avg * 100.0,
        total_shots,
        total_downs
    );
    assert!(elapsed < 60.0, "five matches took {elapsed:.1} s");
    // What the lead expects: Follow is the only act above 40% on average, Panic below 15%, and close while both stand.
    for a in ["Wait", "Fetch", "Use", "Revive", "Hide", "Search"] {
        assert!(frac(a) <= 0.40, "{a} took {:.0}% on average", frac(a) * 100.0);
    }
    assert!(frac("Panic") < 0.15, "Panic took {:.1}% on average", frac("Panic") * 100.0);
    assert!(near > 0.50, "plain within 12 m while both up only {:.0}%", near * 100.0);
    assert!(calm_avg > 0.80, "clear Follow/Wait within 12 m averaged only {:.0}%", calm_avg * 100.0);
    for (k, &c) in seed_calm.iter().enumerate() {
        assert!(c > 0.60, "seed {} clear Follow/Wait within 12 m only {:.0}%", seeds[k], c * 100.0);
    }
}
