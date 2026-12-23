//! CS12 acceptance: profiles outlive the server and never hold a secret, awards name the right one, modifiers do what they say.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::combat;
use horror_server::constants::*;
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::store::{self, Profile, Store};
use rapier3d::prelude::Vector;
use tokio::sync::mpsc;

const SECRET: &str = "c0ffee-secret-login-0123456789";

fn squad(n: usize) -> (Room, Vec<mpsc::Receiver<Utf8Bytes>>) {
    let mut room = Room::new("TESTS".into(), 7, true);
    let rx = (0..n)
        .map(|i| {
            let (tx, rx) = mpsc::channel(4096);
            room.join(Identity { auth_id: format!("{SECRET}{i}"), name: format!("P{i}") }, i as u64 + 1, tx).unwrap();
            rx
        })
        .collect();
    (room, rx)
}
fn play(room: &mut Room, map: MapId) {
    room.handle(1, 1, ClientMsg::LobbyStartMatch);
    room.start_on(map);
    (room.director.on, room.storm.on, room.story.on) = (false, false, false);
}
fn sent(rx: &mut mpsc::Receiver<Utf8Bytes>, kind: &str) -> Vec<serde_json::Value> {
    let mut v = vec![];
    while let Ok(m) = rx.try_recv() {
        let j: serde_json::Value = serde_json::from_str(&m).unwrap();
        if j["type"] == kind {
            v.push(j);
        }
    }
    v
}

#[tokio::test]
async fn a_profile_outlives_the_server_and_the_secret_is_not_in_the_file() {
    let dir = std::env::temp_dir().join(format!("horror-store-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("horror.db");
    let who = format!("{SECRET}0");
    {
        let store = Store::open(&file).unwrap();
        assert_eq!(store.load(&who).await.stats.matches, 0);
        let (mut room, mut rx) = squad(2);
        room.store = Some(store.clone());
        play(&mut room, MapId::Flat);
        for _ in 0..90 {
            room.tick();
        }
        for _ in 0..3 {
            room.sim.events.push(GameEvent::JamClick { by: 1 });
        }
        room.sim.events.push(GameEvent::PlayerDied { target: 2 });
        room.tick();
        sent(&mut rx[1], "Profile");
        room.end_match(true);
        let p = store.load(&who).await;
        assert_eq!((p.stats.matches, p.stats.wins, p.stats.jams, p.stats.playtime), (1, 1, 3, 3));
        assert!(p.badges & store::CHAPTER1 != 0);
        assert_eq!(p.unlocked(), 1);
        // Everybody hears only about themselves, and only the numbers.
        let own = sent(&mut rx[1], "Profile");
        assert_eq!(own.len(), 1);
        assert_eq!((own[0]["stats"]["deaths"].as_u64(), own[0]["stats"]["jams"].as_u64()), (Some(1), Some(0)));
        assert!(!own[0].to_string().contains(SECRET));
    }
    let again = Store::open(&file).unwrap().load(&who).await;
    assert_eq!(again.stats.matches, 1);
    assert!(std::fs::metadata(&file).unwrap().len() > 0);
    for f in std::fs::read_dir(&dir).unwrap() {
        // The journal goes away when the last writer closes.
        let Ok(bytes) = std::fs::read(f.unwrap().path()) else { continue };
        assert!(!bytes.windows(SECRET.len()).any(|w| w == SECRET.as_bytes()), "the login secret is on the disk");
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn awards_go_to_the_right_one_and_nobody_gets_one_for_nothing() {
    let (mut room, mut rx) = squad(3);
    play(&mut room, MapId::Flat);
    room.tick();
    room.handle(3, 3, ClientMsg::VoiceLevel { level: 204 });
    let ev = |room: &mut Room, e: GameEvent| room.sim.events.push(e);
    for by in [1, 2, 2] {
        ev(&mut room, GameEvent::JamClick { by });
    }
    ev(&mut room, GameEvent::PlayerRevived { target: 2, by: 1 });
    ev(&mut room, GameEvent::HitImpulse { target: 1, by: 3, weapon: 1, dmg: 12.0, p: [0.0; 3], impulse: [0.0; 3], ragdoll: false });
    // Hurting yourself is no friendly fire.
    ev(&mut room, GameEvent::HitImpulse { target: 2, by: 2, weapon: 0, dmg: 90.0, p: [0.0; 3], impulse: [0.0; 3], ragdoll: false });
    room.tick();
    room.end_match(false);
    let end = sent(&mut rx[0], "MatchEnd").remove(0);
    let won: Vec<(String, u64)> = end["awards"].as_array().unwrap().iter().map(|a| (a["key"].as_str().unwrap().into(), a["player_id"].as_u64().unwrap())).collect();
    assert_eq!(won, [("jams".into(), 2), ("ff_dmg".into(), 3), ("loudest".into(), 3), ("revives".into(), 1)]);
    assert_eq!(end["totals"].as_array().unwrap().len(), 3);
}

#[test]
fn only_what_the_host_has_earned_can_be_switched_on() {
    let (mut room, _rx) = squad(2);
    room.handle(1, 1, ClientMsg::LobbySetModifiers { mask: 15 });
    assert_eq!(room.modifiers, 0);
    let stats = Lifetime { jams: 25, deaths: 10, ..Default::default() };
    let mut p = Profile::default();
    p.add(&Profile { stats, badges: 0 });
    assert_eq!(p.unlocked(), MOD_JAMS | MOD_RUDE);
    room.set_profile(1, p);
    room.handle(2, 2, ClientMsg::LobbySetModifiers { mask: 15 });
    assert_eq!(room.modifiers, 0, "only the host");
    room.handle(1, 1, ClientMsg::LobbySetModifiers { mask: 15 });
    assert_eq!(room.modifiers, MOD_JAMS | MOD_RUDE);
    // The host leaves, and with them what they had earned.
    room.disconnect(1, 1);
    assert_eq!((room.host, room.modifiers), (2, 0));
}

#[test]
fn every_modifier_does_what_it_says() {
    let run = |mods: u8| {
        let (mut room, _rx) = squad(1);
        play(&mut room, MapId::Flat);
        room.sim.mods = mods;
        combat::damage(&mut room.sim, 0, 0, 0, 1.0, Vector::ZERO, Vector::X, 3.0, 0.0);
        let push = room.sim.players[0].m.vel.x;
        let at = room.sim.players[0].m.pos;
        let id = room.enemies.spawn(&room.sim, EnemyKind::Crawler, at + Vector::X * 12.0).unwrap();
        room.enemies.hunt(&room.sim, id, 1, 30.0);
        let mut talk = 0;
        for _ in 0..TICK_HZ * 3 {
            room.sim.events.clear();
            room.enemies.tick(&mut room.sim, DT);
            room.storm.tick(&mut room.sim, &mut room.enemies, DT);
            talk += room.sim.events.iter().filter(|e| matches!(e, GameEvent::MimicBroadcast { .. })).count();
        }
        (push, talk, room.storm.level)
    };
    let (push, talk, storm) = run(0);
    assert!(talk == 0 && storm < 0.2, "{talk} {storm}");
    assert!((run(MOD_RUDE).0 / push - RUDE).abs() < 0.01);
    assert!(run(MOD_VOICES).1 > 0);
    assert!(run(MOD_STORM).2 > 0.99);
}

#[test]
fn an_opening_holds_everybody_still_and_nothing_hunts_until_it_is_over() {
    let (mut room, mut rx) = squad(1);
    room.films = true;
    room.mode = Mode::Survival;
    sent(&mut rx[0], "");
    room.handle(1, 1, ClientMsg::LobbyStartMatch);
    // The client chooses film or no film by the first snapshot that says "playing".
    let first = sent(&mut rx[0], "Snapshot").into_iter().find(|s| s["phase"] == "playing").expect("the match is announced at once");
    assert!(first["match"]["opening"].as_f64().unwrap() > 40.0, "{}", first["match"]);
    let at = room.sim.players[0].m.pos;
    let day = room.snapshot(false).match_.timer;
    let run = |room: &mut Room, n: u32, from: u32| {
        for seq in from + 1..=from + n {
            room.handle(1, 1, ClientMsg::InputFrame(InputFrame { seq, move_z: 1.0, sprint: true, yaw: 1.0, fire: true, ..Default::default() }));
            room.tick();
        }
    };
    let n = (OPENING_SEC * TICK_HZ as f32) as u32 - 5;
    run(&mut room, n, 0);
    let s = room.snapshot(false).match_;
    assert!(s.opening > 0.0 && s.film < 2 && s.timer == day, "{s:?}");
    assert!((room.sim.players[0].m.pos - at).length() < 0.2 && room.sim.players[0].m.yaw == 1.0);
    assert!(room.enemies.list.is_empty());
    run(&mut room, 60, n);
    let s = room.snapshot(false).match_;
    assert!(s.opening == 0.0 && s.timer < day);
    assert!((room.sim.players[0].m.pos - at).length() > 1.0);
    // Back in the lobby it is over at once.
    room.start_match();
    room.end_match(false);
    assert_eq!(room.opening, 0.0);
}
