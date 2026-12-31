//! Deterministic gameplay tests: a Room driven tick by tick, no sockets or wall clock.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::combat::{self, WEAPONS};
use horror_server::constants::*;
use horror_server::noise::NoiseKind;
use horror_server::protocol::*;
use horror_server::room::{JoinError, Room};
use horror_server::sim::{MoveCtx, Motion, Sim, step_motion};
use horror_server::world;
use rapier3d::prelude::*;
use tokio::sync::mpsc;

struct Client {
    pid: u32,
    conn: u64,
    rx: mpsc::Receiver<Utf8Bytes>,
    seq: u32,
}

impl Client {
    fn frames(&mut self) -> Vec<serde_json::Value> {
        std::iter::from_fn(|| self.rx.try_recv().ok()).map(|t| serde_json::from_str(&t).unwrap()).collect()
    }
    /// Frames, with every `Events` batch unpacked into its events.
    fn msgs(&mut self) -> Vec<serde_json::Value> {
        self.frames().into_iter().flat_map(|m| if m["type"] == "Events" { m["list"].as_array().unwrap().clone() } else { vec![m] }).collect()
    }
}

fn join(room: &mut Room, auth: &str, conn: u64) -> Result<Client, JoinError> {
    let (tx, rx) = mpsc::channel(20_000);
    let id = Identity { auth_id: auth.into(), name: auth.into() };
    room.join(id, conn, tx).map(|pid| Client { pid, conn, rx, seq: 0 })
}

fn playing(n: usize) -> (Room, Vec<Client>) {
    let mut room = Room::new("TESTA".into(), 1234, true);
    let mut c: Vec<_> = (0..n).map(|i| join(&mut room, &format!("auth-{i}"), i as u64 + 1).unwrap()).collect();
    let (pid, conn) = (c[0].pid, c[0].conn);
    room.handle(pid, conn, ClientMsg::LobbyStartMatch);
    assert_eq!(room.phase, Phase::Playing);
    (room.director.on, room.storm.on) = (false, false);
    // Open ground, everyone facing +Z, well apart.
    for i in 0..n {
        room.sim.teleport(i, ([i as f32 * 3.0 - 3.0, 0.0, 3.0], 0.0));
    }
    let idle = InputFrame::default();
    run(&mut room, &mut c, 5, |_| idle.clone());
    (room, c)
}

fn run(room: &mut Room, c: &mut [Client], ticks: usize, f: impl Fn(usize) -> InputFrame) {
    for _ in 0..ticks {
        for (i, c) in c.iter_mut().enumerate() {
            c.seq += 1;
            room.handle(c.pid, c.conn, ClientMsg::InputFrame(InputFrame { seq: c.seq, ..f(i) }));
        }
        room.tick();
    }
}

fn pos(room: &Room, i: usize) -> Vector {
    room.sim.players[i].m.pos
}

#[test]
fn a_moves_screen_left_and_d_moves_screen_right() {
    // Facing +Z, screen-right is -X (three.js camera looking along +Z).
    for (move_x, sign) in [(1.0, -1.0f32), (-1.0, 1.0)] {
        let (mut room, mut c) = playing(1);
        let a = pos(&room, 0);
        run(&mut room, &mut c, 15, |_| InputFrame { move_x, ..Default::default() });
        let d = pos(&room, 0) - a;
        assert!(d.x * sign > WALK_SPEED * 0.39, "move_x {move_x} went {d:?}");
        assert!(d.z.abs() < 0.05);
        assert_eq!(room.sim.players[0].ack, c[0].seq);
    }
}

#[test]
fn speeds_match_the_constants() {
    let cases = [
        (InputFrame { move_z: 1.0, ..Default::default() }, WALK_SPEED),
        (InputFrame { move_z: 1.0, sprint: true, ..Default::default() }, SPRINT_SPEED),
        (InputFrame { move_z: 1.0, crouch: true, ..Default::default() }, CROUCH_SPEED),
        (InputFrame { move_z: 1.0, ads: true, ..Default::default() }, WALK_SPEED * ADS_SPEED_MULT),
        (InputFrame { move_z: 1.0, move_x: 1.0, ..Default::default() }, WALK_SPEED),
    ];
    for (f, want) in cases {
        let (mut room, mut c) = playing(1);
        run(&mut room, &mut c, 6, |_| f.clone());
        let a = pos(&room, 0);
        run(&mut room, &mut c, 15, |_| f.clone());
        let v = (pos(&room, 0) - a).length() / 0.5;
        assert!((v - want).abs() < 0.08, "{f:?}: {v} vs {want}");
    }
}

#[test]
fn crouch_shrinks_the_capsule_and_standing_needs_headroom() {
    let (mut room, mut c) = playing(1);
    let height = |r: &Room| {
        let p = &r.sim.players[0];
        let cap = *r.sim.phys.colliders[p.collider].shape().as_capsule().unwrap();
        cap.half_height() * 2.0 + cap.radius * 2.0
    };
    assert!((height(&room) - STAND_HEIGHT).abs() < 1e-4);
    run(&mut room, &mut c, 3, |_| InputFrame { crouch: true, ..Default::default() });
    assert!((height(&room) - CROUCH_HEIGHT).abs() < 1e-4);

    // A slab 1.4 m up: fits crouched, not standing.
    let at = pos(&room, 0) + Vector::new(0.0, 1.4 + 0.1, 0.0);
    let slab = room.sim.phys.insert_collider(ColliderBuilder::cuboid(2.0, 0.1, 2.0).translation(at), None);
    room.sim.phys.step();
    run(&mut room, &mut c, 20, |_| InputFrame::default());
    assert!((height(&room) - CROUCH_HEIGHT).abs() < 1e-4, "stood up through a ceiling");
    let top = pos(&room, 0).y + room.sim.players[0].m.height;
    assert!(top < 1.4, "head at {top}");

    room.sim.phys.remove_collider(slab);
    room.sim.phys.step();
    run(&mut room, &mut c, 3, |_| InputFrame::default());
    assert!((height(&room) - STAND_HEIGHT).abs() < 1e-4, "did not stand back up");
}

#[test]
fn rolls_go_both_ways_crouched_with_a_cooldown() {
    for (dir, sign) in [(1i8, -1.0f32), (-1, 1.0)] {
        let (mut room, mut c) = playing(1);
        let a = pos(&room, 0);
        let roll = InputFrame { roll_dir: dir, ..Default::default() };
        run(&mut room, &mut c, 1, |_| roll.clone());
        let s = room.snapshot(false).players[0].clone();
        assert_eq!((s.roll_dir, s.crouch), (dir, true));
        assert!((s.height - CROUCH_HEIGHT).abs() < 1e-4);
        // Hold the key: the cooldown must swallow it until 0.95 s after the start.
        let mut second = None;
        let mut end = Vector::ZERO;
        let end_at = (ROLL_DURATION * TICK_HZ as f32) as usize + 2;
        let until = (ROLL_COOLDOWN * TICK_HZ as f32) as usize + 12;
        for t in 2..until {
            let before = room.sim.players[0].m.roll_cd;
            run(&mut room, &mut c, 1, |_| roll.clone());
            if t == end_at {
                end = pos(&room, 0);
            }
            if room.sim.players[0].m.roll_cd > before {
                second = Some(t);
                break;
            }
        }
        let d = (end - a).x * sign;
        assert!((d - ROLL_SPEED * ROLL_DURATION).abs() < 0.1, "rolled {d} m");
        let gap = (second.expect("second roll never came") - 1) as f32 * DT;
        assert!((gap - ROLL_COOLDOWN).abs() < 0.05, "cooldown was {gap}");
    }
}

#[test]
fn trees_stop_players_and_rolls() {
    let (mut room, mut c) = playing(1);
    let t = room.sim.data.trees[0].clone();
    let y = room.sim.data.height_at(t.p[0] - 2.0, t.p[2]);
    // Face +X, tree 2 m ahead.
    let yaw = std::f32::consts::FRAC_PI_2;
    room.sim.teleport(0, ([t.p[0] - 2.0, y + 0.1, t.p[2]], yaw));
    let gap = |r: &Room| (pos(r, 0).x - t.p[0]).hypot(pos(r, 0).z - t.p[2]);
    for _ in 0..60 {
        run(&mut room, &mut c, 1, |_| InputFrame { move_z: 1.0, sprint: true, yaw, ..Default::default() });
        assert!(gap(&room) >= t.r + CAPSULE_RADIUS - 0.03, "inside a tree: {}", gap(&room));
    }
    // Roll straight at it: right of yaw 0 is -X.
    room.sim.teleport(0, ([t.p[0] + 1.5, room.sim.data.height_at(t.p[0] + 1.5, t.p[2]) + 0.1, t.p[2]], 0.0));
    run(&mut room, &mut c, 4, |_| InputFrame::default());
    for _ in 0..20 {
        run(&mut room, &mut c, 1, |_| InputFrame { roll_dir: 1, ..Default::default() });
        assert!(gap(&room) >= t.r + CAPSULE_RADIUS - 0.03, "rolled into a tree: {}", gap(&room));
    }
}

#[test]
fn cliff_contains_players_and_nobody_sinks() {
    let (mut room, mut c) = playing(5);
    for i in 0..5 {
        room.sim.players[i].m.yaw = i as f32 * 1.25;
    }
    for t in 0..600 {
        let jump = t % 20 == 0;
        run(&mut room, &mut c, 1, |i| InputFrame { move_z: 1.0, sprint: true, jump, yaw: i as f32 * 1.25 + (t / 40) as f32 * 0.35, ..Default::default() });
        for i in 0..5 {
            let p = pos(&room, i);
            assert!(p.x.hypot(p.z) < 49.5, "escaped at {p:?}");
            assert!(p.y > room.sim.data.height_at(p.x, p.z) - 0.05, "sank at {p:?}");
        }
    }
}

#[test]
fn running_into_a_crate_pushes_it() {
    let (mut room, mut c) = playing(1);
    let b = room.sim.props[0];
    let start = room.sim.phys.bodies[b].translation();
    room.sim.teleport(0, ([start.x - 1.6, 0.0, start.z], std::f32::consts::FRAC_PI_2));
    run(&mut room, &mut c, 30, |_| InputFrame { move_z: 1.0, sprint: true, yaw: std::f32::consts::FRAC_PI_2, ..Default::default() });
    let end = room.sim.phys.bodies[b].translation();
    assert!(end.x - start.x > 0.4, "crate moved {}", end.x - start.x);
    assert!(end.y > 0.2, "crate sank");
}

#[test]
fn ads_tightens_spread_by_seventy_percent() {
    assert!((combat::spread_deg(0, true) / combat::spread_deg(0, false) - 0.3).abs() < 1e-6);
    // Measured on real shots.
    let measure = |ads: bool| {
        let (mut room, mut c) = playing(1);
        let mut worst = 0.0f32;
        for n in 0..1200 {
            let p = &mut room.sim.players[0];
            p.refill();
            run(&mut room, &mut c, 1, |_| InputFrame { fire: n % 2 == 0, ads, pitch: 0.6, ..Default::default() });
            for m in c[0].msgs() {
                if m["kind"] == "shot_fx" {
                    let d: Vec<f32> = m["dir"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap() as f32).collect();
                    let aim = combat::aim_dir(0.0, 0.6);
                    let d = Vector::new(d[0], d[1], d[2]).normalize();
                    worst = worst.max(d.cross(aim).length().asin().to_degrees());
                }
            }
        }
        worst
    };
    let (hip, ads) = (measure(false), measure(true));
    assert!(hip > 2.0 && hip <= WEAPONS[0].spread + 0.2, "hip {hip}");
    assert!(ads > 0.3 && ads <= WEAPONS[0].spread * 0.3 + 0.2, "ads {ads}");
}

fn tap(room: &mut Room, c: &mut [Client], n: usize, every: usize) {
    for _ in 0..n {
        run(room, c, 1, |_| InputFrame { clear_jam: true, reload: true, weapon_slot: 2, ..Default::default() });
        run(room, c, every - 1, |_| InputFrame { weapon_slot: 2, ..Default::default() });
    }
}

#[test]
fn a_jam_is_hammered_free_and_never_held_free() {
    let (mut room, mut c) = playing(1);
    room.sim.players[0].char_id = 0;
    let jam = |room: &mut Room| { let p = &mut room.sim.players[0]; p.refill(); (p.weapon, p.jammed, p.clear_t, p.mag[1], p.tap_t) = (1, true, 0.0, 5, 9.0) };
    let perk = horror_server::characters::def(0).jam_clear_speed;
    let need = (1.0 / (JAM_TAP * perk) - 1e-3).ceil() as usize;
    if perk == 1.0 { assert_eq!(need, 14); }
    jam(&mut room);
    // Held: one blow at most, and it drains away again.
    run(&mut room, &mut c, 60, |_| InputFrame { reload: true, weapon_slot: 2, ..Default::default() });
    let p = &room.sim.players[0];
    assert!(p.jammed && p.clear_t == 0.0 && p.reload_t == 0.0, "holding R did something");
    tap(&mut room, &mut c, need - 1, 5);
    assert!(room.sim.players[0].jammed, "too early");
    tap(&mut room, &mut c, 1, 5);
    let p = &room.sim.players[0];
    assert!(!p.jammed && p.reload_t == 0.0, "{} after {need}", p.clear_t);
    // A pause loses ground: 0.14 a second once 0.22 s have gone by.
    jam(&mut room);
    tap(&mut room, &mut c, 6, 5);
    let had = room.sim.players[0].clear_t;
    run(&mut room, &mut c, 30, |_| InputFrame { weapon_slot: 2, ..Default::default() });
    let lost = had - room.sim.players[0].clear_t;
    assert!((0.10..0.15).contains(&lost), "{lost}");
    // Two presses inside 40 ms count once, and every one that counts is heard.
    jam(&mut room);
    let before = room.sim.players[0].clear_t;
    run(&mut room, &mut c, 2, |_| InputFrame { clear_jam: true, weapon_slot: 2, ..Default::default() });
    assert!((room.sim.players[0].clear_t - before - JAM_TAP * perk).abs() < 1e-4);
}

#[test]
fn the_rifle_is_one_shot_a_pull_and_only_the_pistol_jams() {
    let (mut room, mut c) = playing(1);
    // Ten minutes at the range, and nobody comes.
    (room.director.on, room.storm.on) = (false, false);
    room.sim.players[0].refill();
    let mag = room.sim.players[0].mag[0];
    run(&mut room, &mut c, 60, |_| InputFrame { pitch: 1.2, fire: true, ..Default::default() });
    assert_eq!(room.sim.players[0].mag[0], mag - 1, "held trigger");
    let from = room.clock;
    for t in 0..120 {
        run(&mut room, &mut c, 1, |_| InputFrame { pitch: 1.2, fire: t % 2 == 1, ..Default::default() });
    }
    let shots = mag - 1 - room.sim.players[0].mag[0];
    assert!((3..=5).contains(&shots), "{shots} shots in {} ticks", room.clock - from);
    assert!(!room.sim.players[0].jammed);
    let mut rate = |every: usize| {
        let (mut jams, mut shots) = (0, 0);
        for _ in 0..1200 {
            let p = &mut room.sim.players[0];
            (p.jammed, p.mag[1], p.reload_t) = (false, 12, 0.0);
            run(&mut room, &mut c, 1, |_| InputFrame { pitch: 1.2, weapon_slot: 2, fire: true, ..Default::default() });
            run(&mut room, &mut c, every - 1, |_| InputFrame { pitch: 1.2, weapon_slot: 2, ..Default::default() });
            shots += 1;
            c[0].msgs();
            jams += room.sim.players[0].jammed as u32;
        }
        jams as f32 / shots as f32
    };
    let (calm, rushed) = (rate(30), rate(11));
    assert!((0.03..0.075).contains(&calm), "calm {calm}");
    assert!((0.11..0.19).contains(&rushed), "rushed {rushed}");
}

#[test]
fn swept_projectiles_do_not_tunnel_through_a_thin_wall() {
    let (mut room, mut c) = playing(2);
    room.sim.teleport(0, ([0.0, 0.0, 2.0], 0.0));
    room.sim.teleport(1, ([0.0, 0.0, 12.0], 0.0));
    // 2 cm sheet; an AR round covers 3.2 m per tick.
    room.sim.phys.insert_collider(ColliderBuilder::cuboid(3.0, 3.0, 0.01).translation(Vector::new(0.0, 1.5, 8.0)), None);
    for n in 0..600 {
        room.sim.players[0].refill();
        run(&mut room, &mut c, 1, |i| InputFrame { fire: i == 0 && n % 2 == 0, ads: true, ..Default::default() });
    }
    assert_eq!(room.sim.players[1].hp, MAX_HP);
    let m = c[0].msgs();
    assert!(m.iter().filter(|m| m["kind"] == "impact" && m["surface"] == "world").count() > 10);
    assert!(m.iter().filter(|m| m["kind"] == "impact").all(|m| m["p"][2].as_f64().unwrap() < 8.0));
}

#[test]
fn friendly_fire_knockback_down_revive_loop() {
    let (mut room, mut c) = playing(2);
    room.sim.teleport(0, ([0.0, 0.0, 3.0], 0.0));
    room.sim.teleport(1, ([0.0, 0.0, 9.0], 0.0));
    let mut n = 0;
    while room.sim.players[1].hp == MAX_HP {
        n += 1;
        run(&mut room, &mut c, 1, |i| InputFrame { fire: i == 0 && n % 2 == 0, ads: true, ..Default::default() });
        assert!(room.clock < 100, "never hit");
    }
    let hp = room.sim.players[1].hp;
    assert!((MAX_HP - hp - WEAPONS[0].dmg * FRIENDLY_FIRE_SCALE).abs() < 1e-3, "hp {hp}");
    assert!(room.sim.players[1].m.vel.z > 0.5, "no knockback");
    let mut guard = 0;
    while !room.sim.players[1].downed {
        guard += 1;
        assert!(guard < 600, "never downed");
        room.sim.players[0].refill();
        room.sim.players[1].m.pos = Vector::new(0.0, 0.02, 9.0);
        n += 1;
        run(&mut room, &mut c, 1, |i| InputFrame { fire: i == 0 && n % 2 == 0, ads: true, ..Default::default() });
    }
    let seen = c[1].msgs();
    let kinds: Vec<&str> = seen.iter().filter_map(|m| m["kind"].as_str()).collect();
    assert!(kinds.contains(&"hit_impulse") && kinds.contains(&"player_downed"), "{kinds:?}");
    run(&mut room, &mut c, 2, |_| InputFrame::default());
    assert!((room.sim.players[1].m.height - CROUCH_HEIGHT).abs() < 1e-4);

    let hold = |i: usize| InputFrame { revive: i == 0, ..Default::default() };
    // Out of range: nothing happens.
    run(&mut room, &mut c, 90, hold);
    assert!(room.sim.players[1].downed);
    let z = pos(&room, 1).z;
    room.sim.teleport(0, ([0.0, 0.0, z - 1.5], 0.0));
    // Letting go resets progress.
    run(&mut room, &mut c, 60, hold);
    assert!(room.snapshot(false).players[1].revive > 0.7);
    run(&mut room, &mut c, 2, |_| InputFrame::default());
    assert_eq!(room.sim.players[1].revive, 0.0);
    run(&mut room, &mut c, 72, hold);
    assert!(room.sim.players[1].downed, "revived too early");
    run(&mut room, &mut c, 6, hold);
    assert!(!room.sim.players[1].downed);
    assert_eq!(room.sim.players[1].hp, REVIVE_HP);
    assert!(c[0].msgs().iter().any(|m| m["kind"] == "player_revived"));
}

#[test]
fn bleedout_kills_and_no_timer_revives() {
    let (mut room, mut c) = playing(2);
    combat::down(&mut room.sim, 1, 0, Vector::ZERO);
    run(&mut room, &mut c, (BLEEDOUT_SEC * 30.0) as usize - 5, |_| InputFrame::default());
    // char 1 has no bleedout perk
    assert!(room.sim.players[1].downed);
    run(&mut room, &mut c, 8, |_| InputFrame::default());
    assert!(room.sim.players[1].dead);
    run(&mut room, &mut c, 30 * 90, |_| InputFrame::default());
    assert!(room.sim.players[1].dead, "no timer may bring anyone back");
}

#[test]
fn melee_launches_teammates_and_props_inside_the_cone_only() {
    let (mut room, mut c) = playing(3);
    room.sim.teleport(0, ([0.0, 0.0, 3.0], 0.0));
    room.sim.teleport(1, ([0.0, 0.0, 5.0], 0.0));
    room.sim.teleport(2, ([2.0, 0.0, 3.0], 0.0));
    let b = room.sim.props[0];
    room.sim.phys.bodies[b].set_translation(Vector::new(0.7, 0.5, 4.8), true);
    run(&mut room, &mut c, 20, |_| InputFrame { weapon_slot: 3, ..Default::default() });
    let before = room.sim.phys.bodies[b].translation();
    run(&mut room, &mut c, 1, |i| InputFrame { weapon_slot: 3, fire: i == 0, ..Default::default() });
    assert!((MAX_HP - room.sim.players[1].hp - WEAPONS[2].dmg * FRIENDLY_FIRE_SCALE).abs() < 1e-3);
    assert_eq!(room.sim.players[2].hp, MAX_HP, "hit someone beside the cone");
    run(&mut room, &mut c, 20, |_| InputFrame { weapon_slot: 3, ..Default::default() });
    assert!(pos(&room, 1).z > 6.5, "launch only reached {}", pos(&room, 1).z);
    assert!((room.sim.phys.bodies[b].translation() - before).length() > 0.5);
}

#[test]
fn bullets_move_props() {
    let (mut room, mut c) = playing(1);
    let b = room.sim.props[0];
    room.sim.phys.bodies[b].set_translation(Vector::new(0.0, 0.5, 6.0), true);
    room.sim.teleport(0, ([0.0, 0.0, 2.0], 0.0));
    run(&mut room, &mut c, 15, |_| InputFrame::default());
    let a = room.sim.phys.bodies[b].translation();
    for _ in 0..5 {
        room.sim.players[0].refill();
        run(&mut room, &mut c, 1, |_| InputFrame { fire: true, ads: true, pitch: -0.27, ..Default::default() });
        run(&mut room, &mut c, 35, |_| InputFrame { ads: true, pitch: -0.27, ..Default::default() });
    }
    assert!((room.sim.phys.bodies[b].translation() - a).length() > 0.2);
}

#[test]
fn noise_bus_hears_guns_melee_and_loud_voices() {
    let (mut room, mut c) = playing(2);
    let (pid, conn) = (c[1].pid, c[1].conn);
    room.handle(pid, conn, ClientMsg::VoiceLevel { level: 40 });
    assert_eq!(room.sim.players[1].voice_level, 40);
    assert_eq!(room.sim.noise.recent().count(), 0, "40 is not loud");
    room.handle(pid, conn, ClientMsg::VoiceLevel { level: 200 });
    assert_eq!(room.snapshot(false).players[1].voice, 200);
    let v = *room.sim.noise.recent().next().unwrap();
    assert_eq!((v.kind, v.source), (NoiseKind::Voice, pid));
    let shot = |slot: u8| move |i: usize| InputFrame { weapon_slot: slot, fire: i == 0, pitch: 1.0, ..Default::default() };
    for (slot, kind, radius) in [(1, NoiseKind::Gunshot, WEAPONS[0].noise), (2, NoiseKind::Gunshot, WEAPONS[1].noise), (3, NoiseKind::Melee, WEAPONS[2].noise)] {
        run(&mut room, &mut c, 12, |_| InputFrame { weapon_slot: slot, ..Default::default() });
        run(&mut room, &mut c, 1, shot(slot));
        assert!(room.sim.noise.recent().any(|e| e.kind == kind && e.radius == radius), "slot {slot}");
    }
    assert!(room.enemies.ticks > 0, "EnemySystem hook is not wired");
}

#[test]
fn rtc_signals_reach_only_their_target_in_both_phases() {
    let mut room = Room::new("TESTA".into(), 9, true);
    let mut c: Vec<_> = (0..3).map(|i| join(&mut room, &format!("auth-{i}"), i + 1).unwrap()).collect();
    for phase in ["lobby", "playing"] {
        c.iter_mut().for_each(|c| drop(c.msgs()));
        let msg = ClientMsg::RtcSignal { to_id: c[2].pid, kind: "offer".into(), payload: serde_json::json!({ "sdp": phase }) };
        room.handle(c[0].pid, c[0].conn, msg);
        let got: Vec<Vec<_>> = c.iter_mut().map(|c| c.msgs().into_iter().filter(|m| m["type"] == "RtcSignal").collect()).collect();
        assert_eq!((got[0].len(), got[1].len(), got[2].len()), (0, 0, 1));
        assert_eq!(got[2][0]["from_id"], c[0].pid);
        assert_eq!(got[2][0]["payload"]["sdp"], phase);
        room.start_match();
    }
}

#[test]
fn reconnect_rebinds_and_never_exceeds_six() {
    let (mut room, mut c) = playing(MAX_PLAYERS);
    assert_eq!(join(&mut room, "auth-new", 50).err(), Some(JoinError::Full));
    run(&mut room, &mut c, 20, |_| InputFrame { move_z: 1.0, weapon_slot: 2, ..Default::default() });
    room.sim.players[2].hp = 61.0;
    room.sim.players[2].limb_mask = 2;
    room.sim.players[2].mag[1] = 5;
    let old = room.sim.players[2].clone();
    room.disconnect(c[2].pid, c[2].conn);
    assert!(!room.sim.players[2].connected);
    assert_eq!(join(&mut room, "auth-new", 51).err(), Some(JoinError::Full), "retained slot was given away");
    for _ in 0..90 {
        room.tick();
    }
    let mut back = join(&mut room, "auth-2", 52).unwrap();
    assert_eq!(back.pid, old.pid);
    assert_eq!(room.sim.players.len(), MAX_PLAYERS);
    let p = &room.sim.players[2];
    assert!(p.connected);
    assert_eq!((p.char_id, p.hp, p.limb_mask, p.mag[1]), (old.char_id, 61.0, 2, 5));
    assert!((p.m.pos - old.m.pos).length() < 0.6);
    // The stale socket can no longer act or disconnect the player.
    room.disconnect(c[2].pid, c[2].conn);
    assert!(room.sim.players[2].connected);
    // Sequence numbers restart from 1 on the new page.
    room.handle(back.pid, 52, ClientMsg::InputFrame(InputFrame { seq: 1, ..Default::default() }));
    room.tick();
    assert_eq!(room.sim.players[2].ack, 1);
    assert_eq!(back.msgs()[0]["type"], "WorldInit");
}

#[test]
fn rejoining_from_a_second_tab_replaces_the_first() {
    let (mut room, mut c) = playing(1);
    c[0].msgs();
    let b = join(&mut room, "auth-0", 99).unwrap();
    assert_eq!((b.pid, room.connected(), room.sim.players.len()), (c[0].pid, 1, 1));
    assert_eq!(c[0].msgs().last().unwrap()["code"], "replaced");
}

#[test]
fn retention_and_empty_room_timeouts() {
    let (mut room, c) = playing(2);
    room.disconnect(c[1].pid, c[1].conn);
    // Keep player 0's outbox out of the way: 10 minutes of snapshots.
    let mut rx = c.into_iter().next().unwrap().rx;
    for _ in 0..(10 * 60 * 30 + 2) {
        assert!(room.tick());
        while rx.try_recv().is_ok() {}
    }
    assert_eq!(room.sim.players.len(), 1);
    room.disconnect(1, 1);
    let alive = (0..60 * 30 + 5).take_while(|_| room.tick()).count();
    assert!((1799..=1801).contains(&alive), "{alive}");
}

#[test]
fn lobby_rules() {
    let mut room = Room::new("TESTA".into(), 9, true);
    let c: Vec<_> = (0..3).map(|i| join(&mut room, &format!("auth-{i}"), i + 1).unwrap()).collect();
    let mut ids: Vec<u8> = room.sim.players.iter().map(|p| p.char_id).collect();
    ids.dedup();
    assert_eq!(ids, [0, 1, 2]);
    let send = |room: &mut Room, i: usize, m: ClientMsg| room.handle(c[i].pid, c[i].conn, m);
    send(&mut room, 1, ClientMsg::LobbySelectChar { char_id: 0 });
    assert_eq!(room.sim.players[1].char_id, 1, "stole a claimed character");
    send(&mut room, 1, ClientMsg::LobbySelectChar { char_id: 4 });
    assert_eq!(room.sim.players[1].char_id, 4);
    send(&mut room, 1, ClientMsg::LobbySelectChar { char_id: 77 });
    assert_eq!(room.sim.players[1].char_id, 4);
    send(&mut room, 1, ClientMsg::LobbyToggleReady);
    assert!(room.sim.players[1].ready);
    assert!(room.sim.players.iter().all(|p| p.m.pos.z < 0.0 && p.m.pos.x.hypot(p.m.pos.z) > FIRE_RADIUS + CAPSULE_RADIUS));
    room.disconnect(c[0].pid, c[0].conn);
    assert_eq!(room.host, c[1].pid, "host did not migrate");
    send(&mut room, 1, ClientMsg::LobbyStartMatch);
    assert_eq!(room.phase, Phase::Playing);
}

#[test]
fn input_flooding_is_not_a_speed_hack() {
    let (mut room, mut c) = playing(1);
    let a = pos(&room, 0);
    for _ in 0..30 {
        for _ in 0..6 {
            c[0].seq += 1;
            let f = InputFrame { seq: c[0].seq, move_z: 1.0, ..Default::default() };
            room.handle(c[0].pid, c[0].conn, ClientMsg::InputFrame(f));
        }
        room.tick();
    }
    let d = (pos(&room, 0) - a).length();
    assert!(d < WALK_SPEED * 1.25, "moved {d} m in one second");
}

#[test]
fn spawn_and_lobby_slots_are_clear_of_obstacles() {
    for seed in 0..20 {
        let room = Room::new("TESTA".into(), seed, true);
        let shape = Capsule::new_y(STAND_HEIGHT * 0.5 - CAPSULE_RADIUS, CAPSULE_RADIUS);
        for s in 0..5u8 {
            for (p, _) in [room.sim.data.spawns[s as usize], world::lobby_slot(s)] {
                let at = Pose::from_translation(Vector::from(p) + Vector::new(0.0, STAND_HEIGHT * 0.5 + 0.03, 0.0));
                let n = room.sim.phys.query_pipeline().intersect_shape(at, &shape).count();
                assert_eq!(n, 0, "seed {seed} slot {s} at {p:?}");
            }
        }
    }
}

/// Rapier's controller can snag on heightfield triangle edges for a tick; players feel that as stutter.
#[test]
fn bare_terrain_never_snags_movement() {
    let mut data = world::WorldData::generate(77);
    data.trees.clear();
    data.rocks.clear();
    data.props.clear();
    let sim = Sim::new(std::sync::Arc::new(data));
    let ctx = MoveCtx::default();
    let (mut snags, mut total) = (vec![], 0);
    for walk in 0..90 {
        let (yaw, r) = (walk as f32 * 0.7, 3.0 + (walk % 12) as f32 * 3.0);
        let (x, z) = ((walk as f32).cos() * r, (walk as f32).sin() * r);
        let mut m = Motion::at([x, sim.data.height_at(x, z) + 0.05, z], yaw);
        let f = InputFrame { move_z: 1.0, yaw, crouch: walk % 3 == 0, sprint: walk % 3 == 1, ..Default::default() };
        for t in 0..90 {
            let a = m.pos;
            step_motion(&sim.phys, &mut m, &f, &ctx, DT, |_| {});
            let r = m.pos.x.hypot(m.pos.z);
            if r > CLIFF_RADIUS - 2.0 || r < FIRE_RADIUS + 1.0 {
                break;
            }
            let moved = (m.pos.x - a.x).hypot(m.pos.z - a.z) / (m.vel.x.hypot(m.vel.z) * DT);
            if t > 6 {
                total += 1;
                if moved < 0.75 {
                    snags.push((walk, t, moved));
                }
            }
        }
    }
    assert!(total > 4000, "{total}");
    assert!(snags.is_empty(), "{} of {total}: {:?}", snags.len(), &snags[..snags.len().min(8)]);
}

#[test]
fn tents_are_solid_and_props_never_spawn_inside_scenery() {
    let (mut room, mut c) = playing(1);
    let tent = room.sim.data.rocks.iter().find(|r| r.kind == "tent").unwrap().clone();
    let (x, z) = (tent.p[0], tent.p[2]);
    for k in 0..8 {
        let yaw = k as f32 * 0.785;
        // Start 4 m out and sprint straight at the middle.
        room.sim.teleport(0, ([x - yaw.sin() * 4.0, 0.05, z - yaw.cos() * 4.0], yaw));
        run(&mut room, &mut c, 45, |_| InputFrame { move_z: 1.0, sprint: true, yaw, ..Default::default() });
        let p = pos(&room, 0);
        let passed = (p.x - x) * yaw.sin() + (p.z - z) * yaw.cos();
        assert!(p.y < 0.4, "climbed the tent from {yaw}: {p:?}");
        assert!(passed < 0.0 || (p.x - x).hypot(p.z - z) > 1.2, "walked into the tent from {yaw}: {p:?}");
    }
    for seed in 0..30 {
        let d = world::WorldData::generate(seed);
        for p in &d.props {
            let clear = d.rocks.iter().all(|r| (r.p[0] - p.p[0]).hypot(r.p[2] - p.p[2]) > r.half[0].max(r.half[2]).min(1.75) + p.half[0] * 0.9);
            assert!(clear, "seed {seed}: prop {:?} overlaps scenery", p.p);
        }
    }
}

/// The snag retry lifts players 4 cm; it must not let them ratchet up slopes over the climb limit.
#[test]
fn slopes_over_the_limit_cannot_be_climbed() {
    for (deg, climbs) in [(42.0f32, true), (56.0, false), (65.0, false), (75.0, false)] {
        let mut data = world::WorldData::generate(1);
        data.trees.clear();
        data.rocks.clear();
        data.props.clear();
        let mut sim = Sim::new(std::sync::Arc::new(data));
        let a = deg.to_radians();
        let ramp = ColliderBuilder::cuboid(5.0, 0.5, 10.0)
            .rotation(Vector::new(-a, 0.0, 0.0))
            .translation(Vector::new(0.0, a.sin() * 10.0 - 0.5 * a.cos(), 5.0 + a.cos() * 10.0 + 0.5 * a.sin()));
        sim.phys.insert_collider(ramp, None);
        sim.phys.step();
        let ctx = MoveCtx::default();
        let mut m = Motion::at([0.0, 0.05, 3.0], 0.0);
        for _ in 0..90 {
            step_motion(&sim.phys, &mut m, &InputFrame { move_z: 1.0, sprint: true, ..Default::default() }, &ctx, DT, |_| {});
        }
        assert_eq!(m.pos.y > 1.0, climbs, "{deg} degrees: reached y {}", m.pos.y);
    }
}

#[test]
fn everybody_sets_mode_and_modifiers_in_the_lobby() {
    let mut room = Room::new("TESTA".into(), 1, true);
    let a = join(&mut room, "auth-host", 1).unwrap();
    let b = join(&mut room, "auth-guest", 2).unwrap();
    room.handle(b.pid, b.conn, ClientMsg::LobbySetMode { mode: Mode::Survival });
    room.handle(b.pid, b.conn, ClientMsg::LobbySetModifiers { mask: 1 });
    assert_eq!((room.mode, room.modifiers), (Mode::Survival, 1));
    room.handle(a.pid, a.conn, ClientMsg::LobbySetMode { mode: Mode::Survival });
    room.handle(a.pid, a.conn, ClientMsg::LobbySetModifiers { mask: 0b1111_0010 });
    room.handle(b.pid, b.conn, ClientMsg::MicState { on: true });
    let s = room.snapshot(true);
    assert_eq!((s.mode, s.modifiers), (Mode::Survival, 0b0010), "bits that mean nothing are dropped");
    assert_eq!(s.players.iter().map(|p| p.mic).collect::<Vec<_>>(), [false, true]);
    room.handle(a.pid, a.conn, ClientMsg::LobbyStartMatch);
    room.handle(a.pid, a.conn, ClientMsg::LobbySetMode { mode: Mode::Story2 });
    assert_eq!(room.mode, Mode::Survival, "mode changed mid-match");
}

/// Somebody else's hit, so friendly-fire scaling does not apply.
fn hurt(room: &mut Room, t: usize, dmg: f32) {
    let at = room.sim.players[t].center();
    combat::damage(&mut room.sim, t, 0, 0, dmg, at, Vector::Z, 0.0, 0.0);
}

#[test]
fn fear_rises_after_a_hit_and_falls_again() {
    let (mut room, mut c) = playing(2);
    let idle = |_: usize| InputFrame::default();
    run(&mut room, &mut c, 30, idle);
    assert_eq!(room.sim.players[0].fear, 0.0, "calm next to a friend");
    hurt(&mut room, 0, 10.0);
    run(&mut room, &mut c, 30, idle);
    let peak = room.snapshot(false).players[0].fear;
    assert!((0.4..=1.0).contains(&peak), "fear {peak}");
    assert_eq!(room.sim.players[1].fear, 0.0, "only the victim is scared");
    run(&mut room, &mut c, 300, idle);
    assert_eq!(room.sim.players[0].fear, 0.0, "never calmed down");
    // Being alone is a small, lasting worry.
    room.sim.teleport(1, ([0.0, 0.0, 40.0], 0.0));
    run(&mut room, &mut c, 30, idle);
    assert!((0.05..0.3).contains(&room.sim.players[0].fear), "alone: {}", room.sim.players[0].fear);
}

#[test]
fn only_hard_hits_crack_the_lens_and_it_heals_above_half_health() {
    let (mut room, mut c) = playing(1);
    let idle = |_: usize| InputFrame::default();
    c[0].msgs();
    hurt(&mut room, 0, LENS_CRACK_DMG - 0.1);
    assert_eq!(room.sim.players[0].lens, 0.0);
    hurt(&mut room, 0, LENS_CRACK_DMG);
    let cracked = room.sim.players[0].lens;
    assert!((0.2..0.5).contains(&cracked), "lens {cracked}");
    run(&mut room, &mut c, 30, idle);
    let n = c[0].msgs().iter().filter(|m| m["kind"] == "lens_crack").count();
    assert_eq!(n, 1);
    let healed = room.sim.players[0].lens;
    assert!((cracked - healed - LENS_HEAL_PER_SEC).abs() < 0.002, "{cracked} to {healed}");
    hurt(&mut room, 0, 40.0);
    let low = room.sim.players[0].lens;
    run(&mut room, &mut c, 30, idle);
    assert_eq!(room.sim.players[0].lens, low, "glass must not heal at low health");
    for _ in 0..5 {
        room.sim.players[0].hp = MAX_HP;
        hurt(&mut room, 0, 90.0);
    }
    assert!(room.sim.players[0].lens <= 1.0);
}

#[test]
fn a_mag_check_blocks_the_trigger_for_its_whole_length() {
    let (mut room, mut c) = playing(1);
    run(&mut room, &mut c, 1, |_| InputFrame { mag_check: true, ..Default::default() });
    let (mag, mut ticks) = (room.sim.players[0].mag[0], 1);
    // V stays held: one press is one look, never an endless one.
    while room.snapshot(false).players[0].mag_check {
        assert_eq!(room.sim.players[0].mag[0], mag, "fired during a mag-check");
        run(&mut room, &mut c, 1, |_| InputFrame { mag_check: true, fire: true, ..Default::default() });
        ticks += 1;
        assert!(ticks < 60, "never ended");
    }
    assert!((ticks as f32 * DT - MAG_CHECK_SEC).abs() <= 2.0 * DT, "{ticks} ticks");
    run(&mut room, &mut c, 1, |_| InputFrame { mag_check: true, ..Default::default() });
    run(&mut room, &mut c, 1, |_| InputFrame { mag_check: true, fire: true, ..Default::default() });
    assert!(room.sim.players[0].mag[0] < mag, "trigger still dead afterwards");
    // A roll drops the magazine back in.
    run(&mut room, &mut c, 40, |_| InputFrame::default());
    run(&mut room, &mut c, 1, |_| InputFrame { mag_check: true, ..Default::default() });
    assert!(room.sim.players[0].mag_t > 0.0);
    run(&mut room, &mut c, 2, |_| InputFrame { roll_dir: 1, ..Default::default() });
    assert_eq!(room.sim.players[0].mag_t, 0.0);
}

#[test]
fn a_match_ends_in_the_lobby_and_the_room_can_play_again() {
    let (mut room, mut c) = playing(3);
    let gone = c.pop().unwrap();
    room.disconnect(gone.pid, gone.conn);
    let crate0 = room.sim.phys.bodies[room.sim.props[0]].translation();
    let b = &mut room.sim.phys.bodies[room.sim.props[0]];
    b.set_translation(crate0 + Vector::Y * 5.0, true);
    hurt(&mut room, 0, 60.0);
    combat::down(&mut room.sim, 1, 0, Vector::ZERO);
    run(&mut room, &mut c, 30, |_| InputFrame { fire: true, ..Default::default() });
    let elapsed = room.snapshot(false).match_.elapsed;
    assert!((elapsed - 35.0 * DT).abs() < 1e-3, "clock says {elapsed}");
    c[0].msgs();
    room.end_match(true);
    assert_eq!(room.phase, Phase::Lobby);
    room.end_match(true); // a second call must not send a second result
    let seen = c[0].frames();
    let order: Vec<&str> = seen.iter().map(|m| m["type"].as_str().unwrap()).filter(|t| *t != "Events").collect();
    assert_eq!(order, ["MatchEnd", "Profile", "WorldInit", "Tuning", "Snapshot"]);
    let end = seen.iter().find(|m| m["type"] == "MatchEnd").unwrap();
    assert_eq!((&end["won"], &seen[seen.len() - 1]["phase"]), (&serde_json::json!(true), &serde_json::json!("lobby")));
    assert!(room.sim.projectiles.is_empty());
    assert!((room.sim.phys.bodies[room.sim.props[0]].translation() - crate0).length() < 0.05, "props not reset");
    for p in &room.sim.players {
        assert!(p.alive() && p.hp == MAX_HP && !p.ready && p.fear == 0.0 && p.lens == 0.0);
        assert_eq!(p.connected, p.pid != gone.pid);
    }

    room.handle(c[0].pid, c[0].conn, ClientMsg::LobbyStartMatch);
    assert_eq!(room.phase, Phase::Playing);
    // The clients start counting from 1 again.
    c.iter_mut().for_each(|c| c.seq = 0);
    let from = pos(&room, 0);
    run(&mut room, &mut c, 20, |_| InputFrame { move_z: 1.0, ..Default::default() });
    assert!((pos(&room, 0) - from).length() > 1.5, "nobody can move in the second match");
}

#[test]
fn a_tick_sends_at_most_one_events_frame() {
    let (mut room, mut c) = playing(2);
    c[1].msgs();
    for _ in 0..20 {
        hurt(&mut room, 0, 1.0);
    }
    room.tick();
    let f = c[1].frames();
    assert_eq!(f.iter().map(|m| m["type"].as_str().unwrap()).collect::<Vec<_>>(), ["Events", "Snapshot"]);
    assert_eq!(f[0]["list"].as_array().unwrap().len(), 20);
    room.tick();
    assert_eq!(c[1].frames().len(), 1, "an empty batch was sent");
}
