//! CS10 acceptance: shotgun, parts, the open channel, the microphone gate and held breath.
use axum::extract::ws::Utf8Bytes;
use horror_server::arms::SHOTGUN;
use horror_server::auth::Identity;
use horror_server::combat::WEAPONS;
use horror_server::constants::*;
use horror_server::director::Loot;
use horror_server::maps;
use horror_server::nav::Nav;
use horror_server::noise::NoiseKind;
use horror_server::protocol::*;
use horror_server::room::Room;
use rapier3d::prelude::Vector;
use tokio::sync::mpsc;

struct Game {
    room: Room,
    c: Vec<(u32, mpsc::Receiver<Utf8Bytes>, u32)>,
}
impl Game {
    fn lobby(n: usize) -> Self {
        let mut room = Room::new("TESTS".into(), 7, true);
        let c = (0..n)
            .map(|i| {
                let (tx, rx) = mpsc::channel(4096);
                (room.join(Identity { auth_id: format!("a{i}"), name: format!("P{i}") }, i as u64 + 1, tx).unwrap(), rx, 0)
            })
            .collect();
        Game { room, c }
    }
    fn new(n: usize) -> Self {
        let mut g = Self::lobby(n);
        g.say(0, ClientMsg::LobbyStartMatch);
        assert_eq!(g.room.phase, Phase::Playing);
        (g.room.director.on, g.room.storm.on, g.room.story.on) = (false, false, false);
        g.room.start_on(MapId::Flat);
        g
    }
    fn say(&mut self, i: usize, m: ClientMsg) {
        self.room.handle(self.c[i].0, i as u64 + 1, m);
    }
    fn tick(&mut self, f: impl Fn(usize) -> InputFrame) {
        for i in 0..self.c.len() {
            self.c[i].2 += 1;
            let seq = self.c[i].2;
            self.say(i, ClientMsg::InputFrame(InputFrame { seq, ..f(i) }));
        }
        self.room.tick();
        for c in &mut self.c {
            while c.1.try_recv().is_ok() {}
        }
    }
    fn put(&mut self, i: usize, x: f32, z: f32) {
        let y = self.room.sim.data.height_at(x, z) + 0.03;
        self.room.sim.teleport(i, ([x, y, z], 0.0));
    }
    fn arm(&mut self, i: usize) {
        self.room.sim.players[i].take_gun();
    }
    /// Shoots one round of `slot` at a monster this far away. What it lost, whether it lost a part, and pellets in the air.
    fn shoot(&mut self, slot: u8, dist: f32) -> (f32, bool, usize) {
        self.room.enemies.clear();
        let p = &mut self.room.sim.players[0];
        (p.mag[SHOTGUN], p.reserve[SHOTGUN]) = (WEAPONS[SHOTGUN].mag, WEAPONS[SHOTGUN].reserve);
        self.put(0, 0.0, 0.0);
        for _ in 0..30 {
            self.tick(|_| InputFrame { weapon_slot: slot, ..Default::default() });
        }
        let id = self.room.enemies.spawn(&self.room.sim, EnemyKind::Shrieker, Vector::new(0.0, 0.0, dist)).unwrap();
        let hp = self.room.enemies.list[0].hp;
        let down = (0.45 / dist).atan();
        let mut most = 0;
        for t in 0..12 {
            // It stands still for this.
            if let Some(e) = self.room.enemies.list.iter_mut().find(|e| e.id == id && e.hp > 0.0) {
                (e.pos.x, e.pos.z) = (0.0, dist);
            }
            self.tick(|_| InputFrame { weapon_slot: slot, ads: true, pitch: -down, fire: t == 1, ..Default::default() });
            most = most.max(self.room.sim.projectiles.len());
        }
        let e = self.room.enemies.list.iter().find(|e| e.id == id);
        e.map_or((hp, true, most), |e| (hp - e.hp, e.limbs != 0, most))
    }
}

#[test]
fn a_shotgun_hurts_up_close_and_only_stings_far_away() {
    let mut g = Game::new(1);
    let w = &WEAPONS[SHOTGUN];
    assert_eq!((w.slot, w.pellets), (4, 8));
    g.tick(|_| InputFrame { weapon_slot: 4, ..Default::default() });
    assert_eq!(g.room.sim.players[0].weapon, 0, "nobody starts with one");
    g.arm(0);
    let near: Vec<_> = (0..12).map(|_| g.shoot(4, 2.0)).collect();
    let far: Vec<_> = (0..12).map(|_| g.shoot(4, 20.0)).collect();
    println!("near {near:?}\nfar {far:?}");
    // CS18: a shotgun at arm's length hurts more than one at twenty metres, and neither kills a Shrieker outright.
    let hurt = |v: &Vec<(f32, bool, usize)>| v.iter().map(|n| n.0).sum::<f32>() / v.len() as f32;
    assert!(hurt(&near) > hurt(&far) * 2.0, "near {:?}, far {:?}", hurt(&near), hurt(&far));
    assert!(far.iter().all(|f| f.0 < DESIGN_HP() && !f.1));
    assert!(far.iter().any(|f| f.2 == 8), "eight pellets at once");
}
#[allow(non_snake_case)]
fn DESIGN_HP() -> f32 {
    horror_server::design::DESIGN.enemies[&EnemyKind::Shrieker].hp
}

#[test]
fn parts_go_on_the_gun_they_fit_and_a_suppressor_lets_it_sleep() {
    let mut g = Game::new(1);
    let mut wakes = |parts: &[u8]| {
        let p = &mut g.room.sim.players[0];
        p.atts = [0; 4];
        parts.iter().for_each(|k| p.fit(*k));
        g.room.enemies.clear();
        g.put(0, 0.0, 0.0);
        for _ in 0..40 {
            g.tick(|_| Default::default());
        }
        // Behind it and in the dark, thirty metres off.
        g.room.enemies.spawn(&g.room.sim, EnemyKind::Shrieker, Vector::new(0.0, 0.0, -30.0)).unwrap();
        g.room.enemies.list[0].yaw = std::f32::consts::PI;
        for t in 0..20 {
            g.tick(|_| InputFrame { fire: t == 5, pitch: 0.8, ..Default::default() });
        }
        g.room.enemies.list[0].target != 0
    };
    assert!(wakes(&[]) && !wakes(&[0]));
    let p = &mut g.room.sim.players[0];
    p.atts = [0; 4];
    // The rifle first, then the pistol, and then nobody needs it.
    for want in [[2, 0, 0, 0], [2, 2, 0, 0]] {
        assert!(p.wants(Loot::Part(1)));
        p.fit(1);
        assert_eq!(p.atts, want);
    }
    let full = (WEAPONS[0].mag as f32 * 1.5).round() as u16;
    assert!(!p.wants(Loot::Part(1)) && p.cap(0) == full);
    p.refill();
    assert_eq!((p.mag[0], p.mag[SHOTGUN]), (full, 0));
}

#[test]
fn everything_lies_where_somebody_can_get_it() {
    for map in [MapId::Pinefall, MapId::Site09, MapId::Endless] {
        for seed in 1..6 {
            let w = maps::build(map, seed);
            let mut nav = Nav::new(&w);
            nav.begin_tick();
            assert_eq!(w.arms.len(), 5, "{map:?}");
            for (p, what) in &w.arms {
                let near = nav.nearest([p[0], p[2]], 0).unwrap();
                assert!((near[0] - p[0]).hypot(near[1] - p[2]) < 0.9, "{map:?} {seed}: {what:?} at {p:?} is inside something");
                assert!((w.height_at(p[0], p[2]) - p[1]).abs() < 0.3, "{map:?} {seed}: {what:?} at {p:?} floats");
            }
        }
    }
}

#[test]
fn a_shout_far_away_comes_out_of_your_pocket() {
    // Two people 70 m apart (out of earshot of a shout), and one Shrieker beside the silent one.
    let run = |walkie: bool| {
        let mut g = Game::new(2);
        g.put(0, 0.0, 0.0);
        g.put(1, 70.0, 0.0);
        g.say(0, ClientMsg::Radio { on: walkie });
        for _ in 0..5 {
            g.tick(|_| Default::default());
        }
        g.room.enemies.spawn(&g.room.sim, EnemyKind::Shrieker, Vector::new(0.0, 0.0, -5.0)).unwrap();
        g.room.enemies.list[0].yaw = std::f32::consts::PI;
        g.say(1, ClientMsg::VoiceLevel { level: 255 });
        for _ in 0..30 {
            g.tick(|_| Default::default());
        }
        g.room.enemies.list[0].target
    };
    assert_eq!(run(true), 1);
    assert_eq!(run(false), 0);
    // Five who never stop.
    let mut g = Game::new(5);
    for i in 0..5 {
        g.put(i, i as f32 * 25.0 - 50.0, 0.0);
        g.say(i, ClientMsg::VoiceLevel { level: 255 });
    }
    let mut leaks = 0;
    for _ in 0..TICK_HZ * 4 {
        g.tick(|_| Default::default());
        let now = g.room.sim.tick;
        leaks += g.room.sim.noise.recent().filter(|e| e.tick == now && e.kind == NoiseKind::Voice && e.radius < 13.0).count();
    }
    assert!((20..=45).contains(&leaks), "{leaks} in 4 s for five listeners");
}

#[test]
fn a_microphone_is_nobodys_duty() {
    let mut g = Game::lobby(2);
    g.say(0, ClientMsg::MicState { on: true });
    g.say(0, ClientMsg::LobbyToggleReady);
    g.say(1, ClientMsg::NoMic { on: true });
    g.say(1, ClientMsg::LobbyToggleReady);
    assert!(g.room.sim.players[0].ready && g.room.sim.players[1].ready);
    let snap = g.room.snapshot(true);
    assert_eq!((snap.players[0].no_mic, snap.players[1].no_mic), (false, true));
    g.say(1, ClientMsg::NoMic { on: false });
    assert!(g.room.sim.players[1].ready);
    g.say(1, ClientMsg::LobbyStartMatch);
    assert_eq!(g.room.phase, Phase::Playing);
    assert!(g.room.sim.players[0].mic);
}

#[test]
fn a_held_breath_swallows_a_voice_until_the_air_runs_out() {
    let mut g = Game::new(1);
    g.say(0, ClientMsg::VoiceLevel { level: 255 });
    let voices = |g: &Game| g.room.sim.noise.recent().filter(|e| e.tick == g.room.sim.tick && e.kind == NoiseKind::Voice).count();
    let mut heard = 0;
    for _ in 0..10 {
        g.tick(|_| Default::default());
        heard += voices(&g);
    }
    assert!(heard > 0);
    let mut quiet = 0;
    g.tick(|_| InputFrame { hold: true, ..Default::default() });
    for _ in 0..TICK_HZ * 12 {
        g.tick(|_| InputFrame { hold: true, ..Default::default() });
        if voices(&g) > 0 {
            break;
        }
        quiet += 1;
    }
    let sec = quiet as f32 * DT;
    assert!((8.5..9.5).contains(&sec), "{sec} s");
    assert!(g.room.sim.players[0].gasp_t > 0.0 && !g.room.sim.players[0].holding());
    g.say(0, ClientMsg::VoiceLevel { level: 0 });
    for _ in 0..TICK_HZ * 8 {
        g.tick(|_| Default::default());
    }
    assert_eq!(g.room.sim.players[0].breath, 0.0);
}
