//! CS03 acceptance: monsters, The Extra, Dead Air, Wrong Camera and the owner's death rule.
//! A Room driven tick by tick, no sockets or wall clock.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::combat;
use horror_server::constants::*;
use horror_server::design::DESIGN;
use horror_server::extra;
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::sim::Sim;
use rapier3d::prelude::*;
use tokio::sync::mpsc;

struct Client {
    pid: u32,
    conn: u64,
    rx: mpsc::Receiver<Utf8Bytes>,
    seq: u32,
}
struct Game {
    room: Room,
    c: Vec<Client>,
    events: Vec<serde_json::Value>,
}

impl Game {
    fn new(n: usize, seed: u32, mode: Mode) -> Self {
        let mut room = Room::new("TESTM".into(), seed, true);
        let c: Vec<Client> = (0..n)
            .map(|i| {
                let (tx, rx) = mpsc::channel(20_000);
                let id = Identity { auth_id: format!("auth-{i}"), name: format!("P{i}") };
                Client { pid: room.join(id, i as u64 + 1, tx).unwrap(), conn: i as u64 + 1, rx, seq: 0 }
            })
            .collect();
        room.mode = mode;
        room.handle(c[0].pid, c[0].conn, ClientMsg::LobbyStartMatch);
        (room.director.on, room.storm.on) = (false, false);
        let mut g = Game { room, c, events: vec![] };
        g.run(3, |_, _| idle());
        g
    }
    /// f(player index, tick) is that player's input.
    fn run(&mut self, ticks: usize, f: impl Fn(usize, usize) -> InputFrame) {
        for t in 0..ticks {
            self.step(|i| f(i, t));
        }
    }
    fn step(&mut self, f: impl Fn(usize) -> InputFrame) {
        for (i, c) in self.c.iter_mut().enumerate() {
            c.seq += 1;
            self.room.handle(c.pid, c.conn, ClientMsg::InputFrame(InputFrame { seq: c.seq, ..f(i) }));
        }
        self.room.tick();
        for (i, c) in self.c.iter_mut().enumerate() {
            while let Ok(t) = c.rx.try_recv() {
                if i == 0 {
                    let m: serde_json::Value = serde_json::from_str(&t).unwrap();
                    if m["type"] == "Events" {
                        self.events.extend(m["list"].as_array().unwrap().clone());
                    }
                }
            }
        }
    }
    fn place(&mut self, i: usize, x: f32, z: f32, yaw: f32) {
        let y = self.room.sim.data.height_at(x, z);
        self.room.sim.teleport(i, ([x, y, z], yaw));
    }
    fn spawn(&mut self, kind: EnemyKind, x: f32, z: f32) -> u32 {
        self.room.enemies.spawn(&self.room.sim, kind, Vector::new(x, 0.0, z)).unwrap()
    }
    fn say(&mut self, i: usize, level: u8) {
        let (pid, conn) = (self.c[i].pid, self.c[i].conn);
        self.room.handle(pid, conn, ClientMsg::VoiceLevel { level });
    }
    fn dev(&mut self, i: usize, kind: &str) {
        let (pid, conn) = (self.c[i].pid, self.c[i].conn);
        self.room.handle(pid, conn, ClientMsg::DevAction { kind: kind.into() });
    }
    fn enemy(&self, id: u32) -> &horror_server::enemies::Enemy {
        self.room.enemies.get(id).expect("monster is gone")
    }
    fn count(&self, kind: &str) -> usize {
        self.events.iter().filter(|e| e["kind"] == kind).count()
    }
}

fn idle() -> InputFrame {
    InputFrame::default()
}
fn flat(a: Vector, b: Vector) -> f32 {
    (a.x - b.x).hypot(a.z - b.z)
}
/// The camp is flat and open inside 14 m, apart from the fire, logs, tents and crates.
fn clear_props(sim: &mut Sim) {
    for (k, h) in sim.props.clone().into_iter().enumerate() {
        sim.phys.bodies[h].set_translation(Vector::new(40.0, 30.0 + k as f32, 40.0), true);
        sim.phys.bodies[h].sleep();
    }
}

fn released_behind_a_rock(seeds: std::ops::Range<u32>) {
    let kinds = [EnemyKind::Shrieker, EnemyKind::Lurker, EnemyKind::Mimic, EnemyKind::Crawler, EnemyKind::Brute];
    for seed in seeds {
        let mut g = Game::new(1, 100 + seed, Mode::Story1);
        g.place(0, 0.0, 5.0, 0.0);
        let rocks: Vec<_> = g.room.sim.data.rocks.iter().filter(|r| matches!(r.kind, "ball" | "box") && r.half[0] > 0.9).cloned().collect();
        let r = &rocks[seed as usize % rocks.len()];
        // The far side of the rock, seen from the player.
        let (dx, dz) = (r.p[0], r.p[2] - 5.0);
        let d = dx.hypot(dz);
        let k = 1.0 + (r.half[0] + 1.2) / d;
        let kind = kinds[seed as usize % kinds.len()];
        let id = g.spawn(kind, dx * k, 5.0 + dz * k);
        g.room.enemies.hunt(&g.room.sim, id, 1, 20.0);
        let (reach, mut best) = (DESIGN.enemies[&kind].reach, f32::MAX);
        for _ in 0..45 * 30 {
            g.step(|_| idle());
            let Some(e) = g.room.enemies.get(id) else { break };
            best = best.min(flat(e.pos, g.room.sim.players[0].m.pos));
            assert!(g.room.enemies.gap(id) > -0.03, "seed {seed}: {kind:?} is {} m inside a solid", -g.room.enemies.gap(id));
            if best < reach {
                break;
            }
        }
        assert!(best < reach, "seed {seed}: {kind:?} only came within {best} m");
    }
}

#[test]
fn every_kind_released_behind_a_rock_reaches_the_player_and_never_enters_a_solid() {
    std::thread::scope(|s| {
        for k in 0..4 {
            s.spawn(move || released_behind_a_rock(k * 5..k * 5 + 5));
        }
    });
}

#[test]
fn a_rifle_shot_at_30_m_turns_a_shrieker_but_not_under_thunder() {
    for thunder in [false, true] {
        let mut g = Game::new(1, 7, Mode::Story1);
        // Behind it, in the dark: only the ears can find the player.
        g.place(0, 0.0, 13.0, 0.0);
        let id = g.spawn(EnemyKind::Shrieker, 0.0, -17.0);
        let d = flat(g.enemy(id).pos, g.room.sim.players[0].m.pos);
        assert!((28.0..32.0).contains(&d), "{d}");
        if thunder {
            g.dev(0, "thunder");
        }
        g.run(20, |_, t| InputFrame { fire: t == 1, weapon_slot: 1, pitch: 1.0, ..idle() });
        assert_eq!(g.count("shot_fx"), 1);
        assert_eq!(g.enemy(id).target == 1, !thunder, "thunder {thunder}: state {:?}", g.enemy(id).state);
        assert_eq!(g.count("shriek"), usize::from(!thunder));
    }
}

#[test]
fn a_shout_repels_the_lurker_within_two_seconds() {
    let mut g = Game::new(1, 7, Mode::Story1);
    g.place(0, 0.0, 6.0, 0.0);
    let id = g.spawn(EnemyKind::Lurker, 0.0, 13.0);
    g.room.enemies.hunt(&g.room.sim, id, 1, 1.0);
    g.run(6, |_, _| idle());
    let before = flat(g.enemy(id).pos, g.room.sim.players[0].m.pos);
    g.say(0, 255);
    g.run(60, |_, _| idle());
    let after = flat(g.enemy(id).pos, g.room.sim.players[0].m.pos);
    assert!(after > before + 4.0, "{before} to {after}");
}

#[test]
fn a_steady_scream_stays_audible() {
    let mut g = Game::new(1, 7, Mode::Story1);
    g.say(0, 255);
    for s in 0..5 {
        g.run(30, |_, _| idle());
        let now = g.room.sim.tick;
        assert!(g.room.sim.noise.recent().any(|n| now - n.tick <= 10), "silent after {} s", s + 1);
    }
    let (pid, conn) = (g.c[0].pid, g.c[0].conn);
    g.room.handle(pid, conn, ClientMsg::MicState { on: false });
    g.run(40, |_, _| idle());
    assert_eq!(g.room.sim.noise.recent().count(), 0, "muted, yet still screaming");
}

#[test]
fn bullets_hurt_sever_and_kill_with_a_weak_spot() {
    let mut g = Game::new(1, 7, Mode::Story1);
    clear_props(&mut g.room.sim);
    g.place(0, 0.0, 3.0, 0.0);
    let id = g.spawn(EnemyKind::Brute, 0.0, 11.0);
    g.run(1, |_, _| idle());
    let e = g.enemy(id).clone();
    // The silenced pistol, aimed at the head as it comes closer: no jam and almost no spread.
    for t in 0..20 {
        let d = g.enemy(id).pos + Vector::Y * (DESIGN.enemies[&EnemyKind::Brute].height * 0.93) - g.room.sim.players[0].eye();
        let (yaw, pitch) = (d.x.atan2(d.z), d.y.atan2(d.x.hypot(d.z)));
        g.step(|_| InputFrame { weapon_slot: 2, ads: true, yaw, pitch, fire: t == 14, ..idle() });
    }
    let hit = g.events.iter().find(|e| e["kind"] == "enemy_hit").expect("missed a standing Brute at 8 m");
    assert_eq!((hit["weak"].as_bool(), hit["id"].as_u64()), (Some(true), Some(id as u64)), "{hit}");
    assert!((hit["dmg"].as_f64().unwrap() - (horror_server::combat::WEAPONS[1].dmg * DESIGN.enemies[&EnemyKind::Brute].head_mult) as f64).abs() < 0.01);
    // Enough of it kills, exactly once, and the body leaves the list.
    for _ in 0..80 {
        g.room.sim.enemy_hits.push(horror_server::enemies::Hit { id, by: 1, weapon: 1, dmg: 28.0, at: e.pos + Vector::Y * 1.3, dir: Vector::Z, knock: 1.0 });
        g.step(|_| idle());
    }
    assert_eq!(g.count("enemy_died"), 1);
    assert!(g.room.enemies.get(id).is_none());
}

#[test]
fn the_pipe_sends_crawlers_flying_and_reaches_low() {
    let mut g = Game::new(1, 7, Mode::Story1);
    clear_props(&mut g.room.sim);
    g.place(0, 0.0, 6.0, 0.0);
    let id = g.spawn(EnemyKind::Crawler, 0.0, 7.6);
    g.run(10, |_, _| InputFrame { weapon_slot: 3, ..idle() });
    g.run(2, |_, _| InputFrame { weapon_slot: 3, fire: true, ..idle() });
    let e = g.events.iter().find(|e| e["kind"] == "enemy_hit" && e["id"] == id).expect("the pipe went over its head");
    let v = e["impulse"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap().powi(2)).sum::<f64>().sqrt();
    assert!(v > 8.0, "only {v} m/s");
}

#[test]
fn monsters_attack_after_a_windup_and_skip_the_downed_and_the_disconnected() {
    let mut g = Game::new(3, 7, Mode::Story1);
    clear_props(&mut g.room.sim);
    g.place(0, 0.0, 6.0, 0.0);
    g.place(1, 0.0, 8.0, 0.0);
    g.place(2, 11.0, 0.0, 0.0);
    // The two nearest are of no interest: one hangs in the air, one lies down.
    let (pid, conn) = (g.c[0].pid, g.c[0].conn);
    g.room.disconnect(pid, conn);
    combat::down(&mut g.room.sim, 1, 0, Vector::ZERO);
    let id = g.spawn(EnemyKind::Shrieker, 0.0, 10.0);
    g.room.enemies.hunt(&g.room.sim, id, 3, 10.0);
    let mut wound = None;
    for t in 0..300 {
        g.step(|_| idle());
        assert!(matches!(g.enemy(id).target, 0 | 3), "hunts player {}", g.enemy(id).target);
        if g.enemy(id).state == EnemyState::Windup {
            wound.get_or_insert(t);
        }
        if g.room.sim.players[2].hp < MAX_HP {
            let w = (t - wound.expect("hit without a windup")) as f32 * DT;
            assert!((w - DESIGN.enemies[&EnemyKind::Shrieker].windup).abs() < 0.1, "windup took {w} s");
            return;
        }
    }
    panic!("never hit the only player it could hunt");
}

#[test]
fn a_mimic_repeats_a_teammate_with_a_microphone() {
    let mut g = Game::new(3, 7, Mode::Story1);
    let (pid, conn) = (g.c[1].pid, g.c[1].conn);
    g.room.handle(pid, conn, ClientMsg::MicState { on: true });
    g.place(0, 0.0, 6.0, 0.0);
    let id = g.spawn(EnemyKind::Mimic, 0.0, 14.0);
    g.room.enemies.hunt(&g.room.sim, id, 1, 1.0);
    // Watched from a distance it keeps its nerve and talks.
    g.room.enemies.list[0].state = EnemyState::Stalk;
    g.run(200, |_, _| idle());
    let b = g.events.iter().find(|e| e["kind"] == "mimic_broadcast").expect("said nothing");
    assert_eq!((b["monster_id"].as_u64(), b["victim_id"].as_u64()), (Some(id as u64), Some(pid as u64)));
}

/// Three players; the first walks a wide loop for a minute, so there is a path to replay.
fn walked() -> (Game, Vec<Vector>) {
    let mut g = Game::new(3, 7, Mode::Story1);
    clear_props(&mut g.room.sim);
    g.place(0, 6.0, 9.0, 0.0);
    g.place(1, -12.0, 0.0, 0.0);
    g.place(2, -12.0, -3.0, 0.0);
    let mut path = vec![];
    for t in 0..extra::DELAY as usize + 15 {
        g.step(|i| if i == 0 { loop_input(t) } else { idle() });
        path.push(g.room.sim.players[0].m.pos);
    }
    (g, path)
}
fn loop_input(t: usize) -> InputFrame {
    InputFrame { move_z: if t % 200 < 150 { 1.0 } else { 0.0 }, yaw: t as f32 * 0.021, crouch: t % 300 > 260, ..idle() }
}

#[test]
fn the_extra_replays_the_path_of_a_minute_ago() {
    let (mut g, mut path) = walked();
    // Out of its way, so nothing ends the act.
    g.place(0, 12.0, -6.0, 0.0);
    g.dev(0, "extra");
    let id = g.room.enemies.list.last().expect("no Extra").id;
    let (mut worst, mut n) = (0.0f32, 0);
    for t in 0..240 {
        g.step(|_| idle());
        path.push(g.room.sim.players[0].m.pos);
        let e = g.enemy(id);
        if !e.disguised {
            break;
        }
        assert_eq!((e.kind, e.state, e.target), (EnemyKind::Mimic, EnemyState::Stalk, 1), "tick {t}");
        let was = path[path.len() - 1 - extra::DELAY as usize];
        worst = worst.max((e.pos - was).length());
        n += 1;
    }
    assert!(n > 200, "the act lasted {n} ticks");
    assert!(worst < 0.3, "{worst} m off the recorded path");
    let s = g.room.snapshot(false);
    let s = s.enemies.or_else(|| { g.step(|_| idle()); g.room.snapshot(false).enemies }).unwrap();
    // With a torch of its own or without.
    assert!(matches!(s[0].phase, 1 | 6) && s[0].target == 1, "phase {}", s[0].phase);
}

#[test]
fn a_hit_or_a_blocked_path_unmasks_the_extra() {
    for block in [false, true] {
        let (mut g, _) = walked();
        g.place(0, 12.0, -6.0, 0.0);
        g.dev(0, "extra");
        g.step(|_| idle());
        let e = g.room.enemies.list.last().unwrap().clone();
        assert!(e.disguised);
        if block {
            g.place(1, e.pos.x, e.pos.z, 0.0);
            for _ in 0..15 {
                // Stays in the way as it walks on.
                let p = g.enemy(e.id).pos;
                g.place(1, p.x, p.z, 0.0);
                g.step(|_| idle());
            }
        } else {
            g.room.sim.enemy_hits.push(horror_server::enemies::Hit { id: e.id, by: 2, weapon: 2, dmg: 11.0, at: e.pos + Vector::Y, dir: Vector::Z, knock: 0.6 });
            g.step(|_| idle());
        }
        let e = g.enemy(e.id);
        assert!(!e.disguised, "blocked {block}: still in costume");
        assert_ne!(e.state, EnemyState::Idle);
    }
}

#[test]
fn the_extra_never_joins_a_squad_of_two_or_wears_the_absent() {
    let mut g = Game::new(2, 7, Mode::Story1);
    g.run(extra::DELAY as usize + 15, |_, _| idle());
    assert!(g.room.enemies.spawn_extra(&g.room.sim, 1).is_none());
    let (mut g, _) = walked();
    let (pid, conn) = (g.c[0].pid, g.c[0].conn);
    g.room.disconnect(pid, conn);
    assert!(g.room.enemies.spawn_extra(&g.room.sim, 1).is_none());
}

#[test]
fn dead_air_haunts_the_nearest_monster_and_moves_when_it_dies() {
    let mut g = Game::new(3, 7, Mode::Story1);
    g.place(0, 0.0, 6.0, 0.0);
    g.place(1, 1.5, 6.0, 0.0);
    g.place(2, -1.5, 6.0, 0.0);
    g.dev(1, "die");
    g.run(3, |_, _| idle());
    assert!(g.room.sim.players[1].dead);
    assert_eq!(g.room.sim.players[1].haunts, 0, "no monster, so the voice stays at the body");
    g.room.enemies.hijack_now(g.room.sim.players[1].pid);
    let (near, far) = (g.spawn(EnemyKind::Brute, 0.0, -16.0), g.spawn(EnemyKind::Brute, 0.0, -30.0));
    g.run(2, |_, _| idle());
    assert_eq!(g.room.sim.players[1].haunts, near);
    assert_eq!(g.room.snapshot(false).players[1].haunts, near);
    let at = g.enemy(near).pos;
    g.room.sim.enemy_hits.push(horror_server::enemies::Hit { id: near, by: 1, weapon: 1, dmg: 9999.0, at, dir: Vector::Z, knock: 0.0 });
    g.run(15, |_, _| idle());
    assert_eq!(g.room.sim.players[1].haunts, far, "within half a second");
    // The dead are never heard by monsters.
    g.say(1, 255);
    g.run(30, |_, _| idle());
    assert!(g.room.sim.noise.recent().all(|n| n.source != g.c[1].pid));
}

#[test]
fn story_revives_only_on_stage_clear_whole_and_with_starter_ammo() {
    let mut g = Game::new(2, 7, Mode::Story1);
    g.room.sim.players[1].reserve = [0; 4];
    g.room.sim.players[1].mag = [0; 4];
    combat::sever_random(&mut g.room.sim, 1, Vector::ZERO);
    g.room.sim.players[0].reserve[0] = 5;
    g.dev(1, "die");
    // Twice the 60 s the old plan would have waited.
    g.run(30 * 120, |_, _| idle());
    assert!(g.room.sim.players[1].dead);
    assert_eq!(g.count("player_respawned"), 0);
    g.dev(1, "stage_clear");
    g.run(1, |_, _| idle());
    let p = &g.room.sim.players[1];
    assert!(p.alive() && p.hp == MAX_HP && p.limb_mask == 0);
    let w = horror_server::combat::WEAPONS;
    assert_eq!((p.mag, p.reserve), ([w[0].mag, w[1].mag, 0, 0], [w[0].reserve, w[1].reserve, 0, 0]));
    assert_eq!(g.room.sim.players[0].reserve[0], 5, "the living keep what they have");
    assert_eq!((g.count("player_respawned"), g.count("stage")), (1, 1));
}

#[test]
fn a_full_wipe_restarts_the_stage_in_story_and_ends_the_run_in_survival() {
    for mode in [Mode::Story1, Mode::Survival] {
        let mut g = Game::new(3, 7, mode);
        g.spawn(EnemyKind::Lurker, 0.0, -30.0);
        // Someone who lost their connection cannot keep the squad alive.
        let (pid, conn) = (g.c[2].pid, g.c[2].conn);
        g.room.disconnect(pid, conn);
        g.dev(0, "die");
        g.run(30 * 6, |_, _| idle());
        assert!(g.room.sim.players[0].dead, "{mode:?}: one is still standing");
        combat::down(&mut g.room.sim, 1, 0, Vector::ZERO);
        g.run((WIPE_SEC * 30.0) as usize - 3, |_, _| idle());
        assert!(!g.room.sim.players[1].alive(), "{mode:?}: too early");
        g.run(5, |_, _| idle());
        if mode == Mode::Survival {
            assert_eq!(g.room.phase, Phase::Lobby);
        } else {
            assert_eq!(g.room.phase, Phase::Playing);
            assert!(g.room.sim.players.iter().all(|p| p.alive()) && g.room.enemies.list.is_empty());
            assert!(g.events.iter().any(|e| e["kind"] == "stage" && e["what"] == "restart"));
        }
    }
}

#[test]
fn dawn_brings_back_the_dead() {
    let mut g = Game::new(2, 7, Mode::Survival);
    g.dev(1, "die");
    g.run(60, |_, _| idle());
    assert!(g.room.sim.players[1].dead);
    g.room.dawn();
    assert!(g.room.sim.players[1].alive());
}

#[test]
fn the_wrong_camera_needs_calm_and_keeps_its_cooldown() {
    let mut g = Game::new(1, 7, Mode::Story1);
    g.place(0, 0.0, 6.0, 0.0);
    g.spawn(EnemyKind::Lurker, 0.0, -20.0);
    let force = |g: &mut Game| g.room.enemies.force_cut(&mut g.room.sim, 0);
    g.step(|_| InputFrame { fire: true, weapon_slot: 3, ..idle() });
    assert!(!force(&mut g), "while attacking");
    g.step(|_| idle());
    g.room.sim.players[0].hurt_t = 1.0;
    assert!(!force(&mut g), "while hurt");
    g.room.sim.players[0].hurt_t = 0.0;
    assert!(force(&mut g));
    g.room.enemies.clear();
    g.run((FEED_CUT_COOLDOWN * 30.0) as usize - 5, |_, _| idle());
    g.spawn(EnemyKind::Lurker, 0.0, -20.0);
    assert!(!force(&mut g), "inside three minutes");
    g.run(10, |_, _| idle());
    g.room.sim.players[0].hurt_t = 0.0;
    assert!(force(&mut g));
    let e = g.events.iter().find(|e| e["kind"] == "feed_cut").unwrap();
    assert!(e["seconds"].as_f64().unwrap() <= 2.0);
}

#[test]
fn a_monster_close_by_frightens_and_a_disguised_one_does_not() {
    let (mut g, _) = walked();
    g.place(0, 12.0, -6.0, 0.0);
    g.run(90, |_, _| idle());
    g.dev(0, "extra");
    let e = g.room.enemies.list.last().unwrap().pos;
    g.place(1, e.x + 4.5, e.z, 0.0);
    g.place(2, e.x + 5.5, e.z, 0.0);
    g.run(20, |_, _| idle());
    assert!(g.room.enemies.list[0].disguised && g.room.sim.players[1].fear < 0.05, "fear {}", g.room.sim.players[1].fear);
    let p = g.room.sim.players[1].m.pos;
    g.spawn(EnemyKind::Brute, p.x + 3.0, p.z + 3.0);
    g.run(20, |_, _| idle());
    assert!(g.room.sim.players[1].fear > 0.25, "fear {}", g.room.sim.players[1].fear);
}

#[test]
fn snapshots_carry_monsters_on_even_ticks_and_never_more_than_the_cap() {
    let mut g = Game::new(5, 7, Mode::Survival);
    g.dev(0, "horde");
    assert_eq!(g.room.enemies.list.len(), MAX_ENEMIES);
    assert!(g.room.enemies.spawn(&g.room.sim, EnemyKind::Crawler, Vector::ZERO).is_none());
    for _ in 0..30 {
        g.step(|_| idle());
        let s = g.room.snapshot(false);
        assert_eq!(s.enemies.is_some(), s.tick.is_multiple_of(2));
        assert!(g.room.enemies.list.iter().all(|e| e.pos.is_finite() && e.yaw.is_finite()));
    }
}

/// A camera inside a Brute shows nothing but the inside of a Brute.
#[test]
fn monsters_never_stand_inside_a_living_player() {
    for seed in 1..=16 {
        crowded(seed);
    }
}

fn crowded(seed: u32) {
    let mut g = Game::new(3, seed, Mode::Survival);
    g.place(0, 0.0, 6.0, 0.0);
    g.place(1, 1.5, 6.0, 0.0);
    g.place(2, -1.5, 6.0, 0.0);
    g.dev(0, "horde");
    let (mut worst, mut deep) = (9.0f32, std::collections::HashMap::<(u32, u32), u32>::new());
    // Per monster: the last tick in which somebody was thrown about next to it.
    let (mut thrown, mut calm) = (std::collections::HashMap::<u32, i32>::new(), 0);
    for t in 0..450 {
        for p in &mut g.room.sim.players {
            p.hp = MAX_HP;
        }
        g.step(|_| idle());
        for e in g.room.enemies.list.iter().filter(|e| t > 30 && !e.disguised && e.state != EnemyState::Dead) {
            // Nobody here touches a key: whoever moves was hit.
            if g.room.sim.players.iter().any(|p| p.m.vel.x.hypot(p.m.vel.z) > 0.5 && flat(e.pos, p.m.pos) < 2.0) {
                thrown.insert(e.id, t);
            }
            // Somebody over its shoulder is meant to be there (grab.rs); once they are let go the rule holds again.
            for p in g.room.sim.players.iter().filter(|p| p.alive()) {
                if p.grabbed_by != 0 {
                    deep.remove(&(e.id, p.pid));
                    thrown.insert(e.id, t);
                    continue;
                }
                let above = p.m.pos.y - e.pos.y > DESIGN.enemies[&e.kind].height;
                let gap = if above { 9.0 } else { flat(e.pos, p.m.pos) - DESIGN.enemies[&e.kind].radius - CAPSULE_RADIUS };
                // A blow can throw somebody right into the next monster. That may last three ticks, not longer.
                let ticks = deep.entry((e.id, p.pid)).or_default();
                *ticks = if gap < -0.12 { *ticks + 1 } else { 0 };
                assert!(*ticks <= 3, "seed {seed}: {:?} {} m deep in a player for {ticks} ticks", e.kind, -gap);
                if t > thrown.get(&e.id).map_or(0, |t| t + 3) {
                    calm += (gap < 0.5) as u32;
                    worst = worst.min(gap);
                }
            }
        }
        assert!(g.room.enemies.list.iter().all(|e| g.room.enemies.gap(e.id) > -0.05), "pushed into a solid");
    }
    assert!(calm > 100, "seed {seed}: only {calm} close encounters looked at");
    assert!(worst > -0.03, "seed {seed}: a monster stood {} m deep in a player", -worst);
}

/// The voice is the whole point of it: nobody gets hit by a Mimic that never said a word.
#[test]
fn a_mimic_always_speaks_before_it_strikes() {
    for (k, away) in [(0, false), (1, true), (2, false), (3, true)] {
        let mut g = Game::new(2, 7, Mode::Story1);
        clear_props(&mut g.room.sim);
        g.place(0, 0.0, 6.0, 0.0);
        g.place(1, 1.5, 6.0, 0.0);
        g.spawn(EnemyKind::Mimic, 0.0, 12.0 + k as f32);
        let yaw = if away { std::f32::consts::PI } else { 0.0 };
        for _ in 0..30 * 45 {
            g.step(|_| InputFrame { yaw, ..idle() });
            if g.count("enemy_attack") > 0 {
                break;
            }
        }
        assert!(g.count("enemy_attack") > 0, "case {k}: it never came");
        assert!(g.count("mimic_broadcast") > 0, "case {k}, looking away {away}: it struck without a word");
    }
}

/// Gun reactions: the word is in game_design.json and the behaviour is on the host.
#[test]
fn a_shot_makes_a_shrieker_or_brute_charge_faster_at_the_sound() {
    for kind in [EnemyKind::Shrieker, EnemyKind::Brute] {
        let mut g = Game::new(1, 7, Mode::Story1);
        clear_props(&mut g.room.sim);
        g.place(0, 0.0, 6.0, 0.0);
        let id = g.spawn(kind, 0.0, -14.0);
        let from = flat(g.enemy(id).pos, g.room.sim.players[0].m.pos);
        assert!(from > 18.0, "{kind:?} spawned {from} m away");
        g.run(20, |_, t| InputFrame { fire: t == 1, weapon_slot: 1, pitch: 1.0, ..idle() });
        let e = g.enemy(id);
        assert_eq!((e.target, e.state), (1, EnemyState::Chase), "{kind:?} did not come for the shot");
        assert!(e.react.haste > 0.0, "{kind:?} did not run faster");
        if kind == EnemyKind::Shrieker {
            assert_eq!(g.count("shriek"), 1, "the Shrieker did not call");
        }
        let start = g.enemy(id).pos;
        let p = g.room.sim.players[0].m.pos;
        let d0 = flat(start, p);
        for _ in 0..30 {
            g.step(|_| InputFrame { weapon_slot: 1, ..idle() });
        }
        let d1 = flat(g.enemy(id).pos, p);
        let def = &DESIGN.enemies[&kind];
        let accel = def.accel;
        let hours = 1.0f32;
        let normal = def.speed * def.speed / (2.0 * accel) + def.speed * (hours - def.speed / accel);
        let moved = d0 - d1;
        assert!(moved > normal * 1.1, "{kind:?} moved {moved} m in a second; a plain chase moves about {normal} m");
    }
}

#[test]
fn a_shot_sends_a_lurker_round_the_back_and_returns_it_behind() {
    let mut g = Game::new(1, 7, Mode::Story1);
    clear_props(&mut g.room.sim);
    g.place(0, 0.0, 0.0, 0.0);
    let id = g.spawn(EnemyKind::Lurker, 0.0, 24.0);
    let from = flat(g.enemy(id).pos, g.room.sim.players[0].m.pos);
    g.run(20, |_, t| InputFrame { fire: t == 1, weapon_slot: 1, pitch: 1.0, ..idle() });
    let e = g.enemy(id);
    assert_eq!((e.target, e.state), (1, EnemyState::Flee), "the Lurker did not leave: {:?}", e.state);
    assert!((7.5..=14.0).contains(&e.react.circle), "it goes round in {} s", e.react.circle);
    for _ in 0..30 {
        g.sim_reset_hp();
        g.step(|_| idle());
    }
    let away = flat(g.enemy(id).pos, g.room.sim.players[0].m.pos);
    assert!(away > from + 1.0, "it did not leave: {from} to {away}");
    let mut back = None;
    for t in 0..(16.0 * TICK_HZ as f32) as usize {
        g.sim_reset_hp();
        g.step(|_| idle());
        if g.room.enemies.get(id).is_none_or(|e| e.state != EnemyState::Flee) {
            back = Some(t as f32 * DT);
            break;
        }
    }
    let at = back.expect("the Lurker never came back");
    assert!((7.5..=15.0).contains(&at), "came back after {at} s");
    let e = g.enemy(id);
    assert_eq!((e.target, e.state), (1, EnemyState::Stalk));
    assert!(!g.room.enemies.seen(&g.room.sim, e.pos), "it came back in plain sight");
    let p = g.room.sim.players[0].m.pos;
    assert!(e.pos.z < p.z - 3.0, "it did not come from behind: at z {:.1} for a player at {:.1}", e.pos.z, p.z);
}

#[test]
fn a_shot_lays_a_crawler_flat_for_three_seconds_then_it_runs_fast() {
    let mut g = Game::new(1, 7, Mode::Story1);
    clear_props(&mut g.room.sim);
    g.place(0, 0.0, 0.0, 0.0);
    let id = g.spawn(EnemyKind::Crawler, 0.0, -14.0);
    g.run(20, |_, t| InputFrame { fire: t == 1, weapon_slot: 1, pitch: 1.0, ..idle() });
    let e = g.enemy(id);
    assert_eq!((e.target, e.state), (1, EnemyState::Stagger), "the Crawler did not flatten: {:?}", e.state);
    assert!(e.react.haste > 0.0);
    let down = e.pos;
    for _ in 0..(1.8 * TICK_HZ as f32) as usize {
        g.sim_reset_hp();
        g.step(|_| idle());
    }
    assert!((g.enemy(id).pos - down).length() < 0.05, "the Crawler moved while flat");
    assert_eq!(g.room.sim.players[0].hp, MAX_HP);
    let before = flat(g.enemy(id).pos, g.room.sim.players[0].m.pos);
    for _ in 0..(1.4 * TICK_HZ as f32) as usize {
        g.sim_reset_hp();
        g.step(|_| idle());
    }
    let e = g.enemy(id);
    assert!(e.react.haste > 0.0, "it stopped running fast at once");
    let after = flat(e.pos, g.room.sim.players[0].m.pos);
    assert!(before - after > 1.5, "it did not come low and fast after freezing: {before} to {after}");
}

#[test]
fn a_host_that_ignores_guns_comes_to_a_shot_as_it_always_did() {
    let mut g = Game::new(1, 7, Mode::Story1);
    clear_props(&mut g.room.sim);
    g.place(0, 0.0, 6.0, 0.0);
    let id = g.spawn(EnemyKind::Confessor, 0.0, -16.0);
    g.run(20, |_, t| InputFrame { fire: t == 1, weapon_slot: 1, pitch: 1.0, ..idle() });
    let e = g.enemy(id);
    assert_eq!((e.target, e.state), (1, EnemyState::Stalk), "an ignore host changed its ways");
    assert_eq!(e.react.haste, 0.0, "an ignore host ran faster");
}

impl Game {
    fn sim_reset_hp(&mut self) {
        self.room.sim.players.iter_mut().for_each(|p| p.hp = MAX_HP);
    }
}

/// Only the first shot of a fight surprises it: a magazine does not nail a Crawler to the ground.
#[test]
fn a_rifle_that_keeps_firing_does_not_hold_a_crawler_down() {
    let mut g = Game::new(1, 7, Mode::Story1);
    clear_props(&mut g.room.sim);
    g.place(0, 0.0, 0.0, 0.0);
    let id = g.spawn(EnemyKind::Crawler, 0.0, -14.0);
    let (mut flat_t, mut last) = (0, EnemyState::Idle);
    for t in 0..30 * 10 {
        g.sim_reset_hp();
        g.room.sim.players[0].mag = [30; 4].map(|n| n as _);
        g.step(|_| InputFrame { fire: t % 6 == 1, weapon_slot: 1, pitch: 1.0, ..idle() });
        let s = g.room.enemies.get(id).map_or(EnemyState::Dead, |e| e.state);
        flat_t += (s == EnemyState::Stagger && last != EnemyState::Stagger) as u32;
        last = s;
    }
    assert_eq!(flat_t, 1, "it lay down {flat_t} times in ten seconds of fire");
}
