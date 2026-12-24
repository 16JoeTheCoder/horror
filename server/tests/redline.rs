//! CS17 acceptance (spec 2.4): what Sector-9 sends first, what a shot does, the minute after a bite, noise, ground and guns.
//! Everything goes through the inputs a player has; clocks are set, not waited for.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::constants::*;
use horror_server::maps::redline::PLAN;
use horror_server::nav::Nav;
use horror_server::protocol::*;
use horror_server::redline::scale;
use horror_server::room::Room;
use rapier3d::prelude::Vector;
use serde_json::Value;
use tokio::sync::mpsc;

struct Game {
    room: Room,
    c: Vec<(u32, mpsc::Receiver<Utf8Bytes>, u32)>,
    said: Vec<Value>,
}
impl Game {
    fn lobby(n: usize, mode: Mode) -> Self {
        let mut room = Room::new("TESTN".into(), 5, true);
        let c: Vec<_> = (0..n).map(|i| {
            let (tx, rx) = mpsc::channel(8192);
            (room.join(Identity { auth_id: format!("a{i}"), name: format!("P{i}") }, i as u64 + 1, tx).unwrap(), rx, 0)
        }).collect();
        room.story_map = MapId::Pinefall;
        room.handle(c[0].0, 1, ClientMsg::LobbySetMode { mode });
        Game { room, c, said: vec![] }
    }
    fn new(n: usize, mode: Mode) -> Self {
        let mut g = Self::lobby(n, mode);
        g.go();
        g
    }
    fn go(&mut self) {
        self.room.handle(self.c[0].0, 1, ClientMsg::LobbyStartMatch);
        (self.room.director.on, self.room.storm.on) = (false, false);
        self.room.redline.calm = true;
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
        while let Ok(m) = self.c[0].1.try_recv() {
            if m.contains("\"Events\"") || m.contains("\"MatchEnd\"") {
                self.said.push(serde_json::from_str(&m).unwrap());
            }
        }
        for c in &mut self.c[1..] { while c.1.try_recv().is_ok() {} }
    }
    fn quiet(&mut self, sec: f32, f: impl Fn(usize) -> InputFrame) {
        for _ in 0..(sec * TICK_HZ as f32).round() as u32 {
            self.room.enemies.clear();
            self.tick(&f);
        }
    }
    fn events(&self, kind: &str) -> Vec<Value> {
        self.said.iter().flat_map(|m| m["list"].as_array().cloned().unwrap_or_default()).filter(|e| e["kind"] == kind).collect()
    }
    fn put(&mut self, i: usize, x: f32, z: f32, yaw: f32) {
        let y = self.room.sim.data.height_at(x, z) + 0.03;
        self.room.sim.teleport(i, ([x, y, z], yaw));
    }
    fn face(&mut self, i: usize, key: &str) -> InputFrame {
        let (p, yaw) = self.room.sim.data.interacts.iter().find(|t| t.key == key).map(|t| (t.p, t.yaw)).unwrap_or_else(|| panic!("no {key}"));
        let (x, z) = (p[0] + yaw.sin() * 0.95, p[2] + yaw.cos() * 0.95);
        self.put(i, x, z, 0.0);
        let eye = self.room.sim.data.height_at(x, z) + 1.6;
        InputFrame { yaw: (p[0] - x).atan2(p[2] - z), pitch: ((p[1] - eye) / 0.95).atan(), ..Default::default() }
    }
    fn press(&mut self, i: usize, key: &str) {
        let f = self.face(i, key);
        self.quiet(0.1, |_| Default::default());
        self.face(i, key);
        self.quiet(1.0 / 30.0, |k| if k == i { InputFrame { revive: true, ..f.clone() } } else { Default::default() });
        self.quiet(1.0 / 30.0, |_| Default::default());
    }
}
fn none(_: usize) -> InputFrame { InputFrame::default() }
fn game(n: usize) -> Game { Game::new(n, Mode::ZombiesRedline) }

impl Game {
    /// One that stands `d` metres before player 0, who looks along +Z in the open north of the bunker, and does not move.
    fn dummy(&mut self, variant: ZombieVariant, d: f32) -> u32 {
        self.put(0, 6.0, 11.0, 0.0);
        let id = self.room.redline.spawn(variant, Vector::new(6.0, 0.0, 11.0 + d), false, 0);
        self.still(id);
        id
    }
    fn still(&mut self, id: u32) {
        let z = self.room.redline.list.iter_mut().find(|z| z.id == id).unwrap();
        (z.daze, z.bite_cd) = (99.0, 99.0);
    }
    fn z(&self, id: u32) -> Option<&horror_server::redline::Zombie> { self.room.redline.list.iter().find(|z| z.id == id) }
    /// One aimed shot of player 0 at this height above its feet, and until it is home.
    fn shot(&mut self, id: u32, weapon: u8, up: f32) {
        let eye = self.room.sim.players[0].eye();
        let Some(at) = self.z(id).map(|z| z.pos + Vector::Y * up) else { return };
        let to = at - eye;
        let f = InputFrame { yaw: to.x.atan2(to.z), pitch: (to.y / to.x.hypot(to.z)).atan(), weapon_slot: weapon, ads: true, ..Default::default() };
        self.room.sim.players[0].jammed = false;
        for k in 0..18 { let g = InputFrame { fire: k == 12, ..f.clone() }; self.tick(|i| if i == 0 { g.clone() } else { none(i) }); }
    }
    fn hold(&mut self, i: usize, sec: f32, f: InputFrame) {
        self.quiet(sec, |k| if k == i { InputFrame { revive: true, ..f.clone() } } else { none(k) });
        self.quiet(0.1, none);
    }
    fn mash(&mut self, taps: usize) { for _ in 0..taps { for on in [true, false] { self.tick(|i| InputFrame { revive: on && i == 0, ..Default::default() }); } } }
    fn soldier(&self, i: usize) -> &horror_server::redline::Soldier { self.room.redline.squad.iter().find(|s| s.id == self.c[i].0).unwrap() }
    fn infect(&mut self, i: usize, sec: f32) {
        let pid = self.c[i].0;
        self.room.redline.squad.iter_mut().find(|s| s.id == pid).unwrap().infected = sec;
        self.room.sim.players[i].tainted = true;
    }
}

/// 1. E12: the first snapshot of the match has all of it.
#[test]
fn the_first_snapshot_is_whole() {
    for n in [1, 2, 6] {
        let mut g = Game::lobby(n, Mode::ZombiesRedline);
        while g.c[0].1.try_recv().is_ok() {}
        g.go();
        let said: Vec<Value> = std::iter::from_fn(|| g.c[0].1.try_recv().ok()).map(|m| serde_json::from_str(&m).unwrap()).collect();
        let w = said.iter().find(|v| v["type"] == "WorldInit").expect("a world");
        assert_eq!((w["map_id"].as_str(), w["map_size"].as_f64(), w["cameras"].as_array().unwrap().len()), (Some("redline_sector9"), Some(220.0), 12));
        for kind in [("mg", 4), ("med", 5), ("ammo_crate", 5), ("flood_switch", 4), ("claymore_switch", 4), ("console", 5)] {
            assert_eq!(w["interacts"].as_array().unwrap().iter().filter(|t| t["kind"] == kind.0).count(), kind.1, "{}", kind.0);
        }
        let s = said.iter().find(|v| v["type"] == "Snapshot" && v["phase"] == "playing").expect("no snapshot of the match");
        let (m, r) = (&s["match"], &s["match"]["redline"]);
        assert_eq!((s["mode"].as_str(), m["scaling"]["players"].as_u64(), m["opening"].as_f64()), (Some("zombies_redline"), Some(n as u64), Some(0.0)));
        assert_eq!([&r["zones"], &r["mgs"], &r["gear"], &r["squad"], &m["poles"]].map(|a| a.as_array().map_or(0, |a| a.len())), [5, 4, 5, n, 12]);
        assert!(s["zombies"].is_array() && r["squad"][0]["syringe"] == true && r["squad"][0]["laser"] == true);
        let p = &s["players"][0];
        assert_eq!((p["ammo"][0].as_u64(), p["ammo"][1].as_u64()), (Some(30), Some(180)));
    }
}

/// Every outpost, the bunker and both kinds of ways hang together for whoever walks and whoever hunts, and nobody starts inside something.
#[test]
fn everything_can_be_reached() {
    let g = game(6);
    let mut nav = Nav::new(&g.room.sim.data);
    nav.sync(|_| true); // the blast doors, bashed in
    let ends: Vec<[f32; 2]> = (1..5).flat_map(|z| { let (t, c) = (PLAN.trench(z), PLAN.cave(z)); [PLAN.zones[z].p, [t[3][0], t[3][2]], [c[4][0], c[4][2]]] }).collect();
    for [x, z] in ends {
        let mut p = nav.nearest([x, z], 0).unwrap();
        assert!((p[0] - x).hypot(p[1] - z) < 1.6, "{x} {z}: no floor");
        for _ in 0..4000 {
            nav.begin_tick();
            if let Some(d) = nav.steer(p, [10.5, 10.5], 0) {
                p = [p[0] + d[0] * 0.15, p[1] + d[1] * 0.15];
                nav.resolve(&mut p, 0.36);
            }
            if (p[0] - 10.5).hypot(p[1] - 10.5) < 1.0 { break; }
        }
        assert!((p[0] - 10.5).hypot(p[1] - 10.5) < 1.0, "from {x} {z} it only got to {p:?}");
    }
}

/// 2. Damage and what comes off.
#[test]
fn shots_do_what_the_table_says() {
    use ZombieVariant::*;
    let mut g = game(3);
    // Head: one.
    let id = g.dummy(TrenchCorpse, 5.0);
    g.shot(id, 1, 1.6);
    assert!(g.z(id).is_none(), "one in the head is enough");
    let e = g.events("gore").pop().unwrap();
    assert_eq!((e["zone"].as_str(), e["off"].as_bool(), e["dead"].as_bool()), (Some("head"), Some(true), Some(true)));
    // Body: four, and the third puts it down.
    let id = g.dummy(CaveSpelunker, 5.0);
    for hp in [62.0, 34.0, 6.0] {
        g.room.redline.list[0].daze = 99.0;
        g.shot(id, 1, 1.1);
        assert_eq!(g.z(id).unwrap().hp, hp);
    }
    g.shot(id, 1, 1.1);
    assert!(g.z(id).is_none());
    // Legs: two, then it crawls with what is left.
    let id = g.dummy(BarbedStrangler, 5.0);
    g.shot(id, 1, 0.4);
    assert!(g.z(id).unwrap().legs);
    g.shot(id, 1, 0.4);
    let z = g.z(id).unwrap();
    assert_eq!((z.legs, z.hp, z.height()), (false, 42.0, 0.7));
    g.room.redline.list[0].daze = 0.0;
    let from = g.z(id).unwrap().pos;
    g.quiet(0.5, none);
    let z = g.z(id).unwrap();
    assert_eq!(z.state, ZombieState::LeglessCrawl);
    assert!(((z.pos - from).length() - 1.2).abs() < 0.35, "crawled {}", (z.pos - from).length());
    g.room.redline.list.clear();
    // Pistol: two in the head, never jammed by a check, three for a leg.
    let id = g.dummy(GasMaskSoldier, 5.0);
    g.shot(id, 2, 1.6);
    assert_eq!(g.z(id).unwrap().hp, 45.0);
    g.still(id);
    g.shot(id, 2, 1.6);
    assert!(g.z(id).is_none());
    // A mounted gun goes through one into the second, and no farther.
    g.put(0, PLAN.spot(3, [0.0, 7.0])[0], PLAN.spot(3, [0.0, 7.0])[1], 0.0);
    g.press(0, "mg_3");
    assert_eq!(g.room.redline.posts[3].operator, g.c[0].0);
    let ids: Vec<u32> = [10.0, 11.5, 13.0].iter().map(|d| { let [x, z] = PLAN.spot(3, [0.0, 8.0 + d]); let y = g.room.sim.data.height_at(x, z); let id = g.room.redline.spawn(TrenchCorpse, Vector::new(x, y, z), false, 0); g.still(id); id }).collect();
    let first = g.z(ids[0]).unwrap().pos;
    let [x, z] = PLAN.spot(3, [0.0, 8.0]);
    let pitch = ((first.y + 1.0 - 1.45) / (first.x - x).hypot(first.z - z)).atan();
    g.tick(|i| InputFrame { fire: i == 0, pitch, ..Default::default() });
    let hp: Vec<f32> = ids.iter().map(|&id| g.z(id).map_or(0.0, |z| z.hp)).collect();
    assert!(hp[0] < 90.0 && hp[1] < 90.0 && hp[2] == 90.0, "{hp:?}");
}

/// Full automatic and bursts, as fast as they should be.
#[test]
fn the_rifle_has_two_ways() {
    let mut g = game(2);
    g.put(0, 0.0, 11.0, 0.0);
    g.quiet(0.4, none);
    g.quiet(2.0, |i| InputFrame { fire: i == 0, weapon_slot: 1, ..Default::default() });
    let shots = g.events("shot_fx").len();
    assert!((20..=22).contains(&shots), "{shots} in two seconds");
    g.quiet(0.4, none);
    g.said.clear();
    g.say(0, ClientMsg::RedlineRifle { burst: true, laser: false });
    g.quiet(1.0, |i| InputFrame { fire: i == 0, weapon_slot: 1, ..Default::default() });
    assert_eq!(g.events("shot_fx").len(), 3, "one pull, three rounds");
    let s = g.room.redline.snap(&g.room.sim).squad;
    assert!(s[0].burst && !s[0].laser && !s[1].burst && s[1].laser);
}

/// 3. Bite, shove, minute, cure, and what gets up.
#[test]
fn a_bite_is_a_minute() {
    let mut g = game(3);
    let bite = |g: &mut Game| {
        g.room.sim.players[0].hp = 100.0;
        let p = g.room.sim.players[0].m.pos;
        let id = g.room.redline.spawn(ZombieVariant::TrenchCorpse, p + Vector::Z * 1.2, false, 0);
        g.quiet(0.1, none);
        assert_eq!(g.soldier(0).biter, id);
        id
    };
    g.put(0, 6.0, 11.0, 0.0);
    let id = bite(&mut g);
    assert_eq!((g.room.sim.players[0].hp, g.soldier(0).infected.round(), g.room.sim.players[0].pinned), (70.0, 60.0, true));
    // Held down is one press.
    g.quiet(0.4, |i| InputFrame { revive: i == 0, ..Default::default() });
    assert_eq!(g.soldier(0).biter, id);
    g.quiet(0.1, none);
    g.mash(3);
    assert_eq!(g.soldier(0).biter, 0, "four presses");
    assert!(!g.room.sim.players[0].pinned && g.room.sim.players[0].hp == 70.0);
    // The second one costs twenty seconds, and with nobody's help some more flesh.
    g.room.redline.list.clear();
    g.quiet(2.1, none);
    let left = g.soldier(0).infected;
    bite(&mut g);
    assert!((left - g.soldier(0).infected - 20.0).abs() < 0.2);
    g.quiet(2.3, none);
    assert_eq!((g.soldier(0).biter, g.room.sim.players[0].hp), (0, 45.0));
    // Never under three seconds.
    g.room.redline.list.clear();
    g.quiet(2.1, none);
    g.infect(0, 9.0);
    bite(&mut g);
    assert!((2.8..=3.0).contains(&g.soldier(0).infected));
    // A friend shoots it off.
    let (z, pid) = (g.room.redline.list[0].id, g.c[1].0);
    let at = g.room.redline.list[0].pos + Vector::Y;
    g.room.sim.enemy_hits.push(horror_server::enemies::Hit { id: z, by: pid, weapon: 0, dmg: 36.0, at, dir: Vector::X, knock: 0.0 });
    g.tick(none);
    assert_eq!((g.soldier(0).biter, g.events("bite").last().unwrap()["what"].as_str()), (0, Some("shove")));
    g.room.redline.list.clear();

    // The station.
    g.infect(0, 30.0);
    g.room.sim.players[0].hp = 50.0;
    let f = g.face(0, "med_0");
    g.hold(0, 2.4, f.clone());
    assert!(g.soldier(0).infected > 0.0, "not before its time");
    g.hold(0, 2.7, f.clone());
    assert_eq!((g.soldier(0).infected, g.room.sim.players[0].hp, g.room.redline.cured), (0.0, 70.0, 1));
    g.infect(0, 30.0);
    g.hold(0, 3.0, f);
    assert!(g.soldier(0).infected > 0.0, "one every thirty seconds");
    // The syringe, for somebody else, once.
    g.put(1, 6.0, 12.0, 0.0);
    g.put(0, 6.0, 11.0, 0.0);
    g.hold(1, 3.1, none(1));
    assert_eq!((g.soldier(0).infected, g.soldier(1).syringe, g.soldier(2).syringe), (0.0, false, true));

    // Out of time.
    g.infect(0, 0.2);
    g.said.clear();
    g.quiet(0.4, none);
    let p = &g.room.sim.players[0];
    assert!(p.dead && !p.downed);
    let z = g.room.redline.list[0].clone();
    assert_eq!((z.variant, z.hp, z.of, g.room.redline.turned), (ZombieVariant::TurnedTeammate, 225.0, g.c[0].0, 1));
    assert_eq!(g.events("turned").len(), 1);
    // It goes for the nearest friend, and faster than any other.
    g.put(1, 6.0, 40.0, 0.0);
    g.put(2, 60.0, 0.0, 0.0);
    g.room.redline.list[0].daze = 0.0;
    let from = g.room.redline.list[0].pos;
    g.quiet(1.0, none);
    let went = (g.room.redline.list[0].pos - from).length();
    assert!((4.6..6.0).contains(&went), "{went}");
    // Nobody brings that one back.
    g.room.redline.list.clear();
    let at = g.room.sim.players[0].m.pos;
    g.put(1, at.x + 1.0, at.z, 0.0);
    g.hold(1, 4.0, none(1));
    assert!(g.room.sim.players[0].dead);
    // Everybody gone: the debrief says how it went.
    g.infect(1, 0.05);
    g.infect(2, 0.05);
    g.quiet(4.0, none);
    let end = g.said.iter().find(|m| m["type"] == "MatchEnd").expect("a debrief");
    assert_eq!((end["redline"]["turned"].as_u64(), end["redline"]["cured"].as_u64(), end["mode"].as_str()), (Some(3), Some(2), Some("zombies_redline")));
    // And again, from nothing.
    g.go();
    g.quiet(0.2, none);
    assert!(g.room.redline.turned == 0 && g.room.sim.players.iter().all(|p| p.alive() && !p.tainted && !p.pinned));
}

/// Down and infected: first the cure, then the hand.
#[test]
fn nobody_lifts_the_infected() {
    let mut g = game(3);
    g.put(0, 6.0, 11.0, 0.0);
    g.put(1, 6.0, 12.0, 0.0);
    g.infect(0, 50.0);
    horror_server::combat::down(&mut g.room.sim, 0, 0, Vector::ZERO);
    assert_eq!(g.room.sim.players[0].bleedout, 25.0 * horror_server::characters::def(g.room.sim.players[0].char_id).bleedout_mult);
    g.hold(1, 3.05, none(1));
    assert!(g.room.sim.players[0].downed && g.soldier(0).infected == 0.0);
    g.hold(1, 3.6, none(1));
    assert!(g.room.sim.players[0].alive());
}

/// 4. Noise and ground, on at one mark and off at another.
#[test]
fn noise_enrages_and_ground_gives_way() {
    let mut g = game(3);
    g.put(0, 6.0, 21.0, 0.0);
    g.put(1, 6.0, 22.0, 0.0);
    g.put(2, 7.0, 22.0, 0.0);
    g.room.redline.loud(66.0, Vector::new(3.0, 0.0, 30.0));
    g.tick(none);
    assert!(g.room.redline.enraged && g.room.redline.hottest.z == 30.0);
    // A second at a third of the rate, then all of it.
    g.quiet(1.0, none);
    assert!((g.room.redline.heat - 64.5).abs() < 0.3, "{}", g.room.redline.heat);
    g.quiet(3.0, none);
    assert!(g.room.redline.enraged && g.room.redline.heat < 60.0, "{}", g.room.redline.heat);
    g.quiet(1.7, none);
    assert!(!g.room.redline.enraged, "{}", g.room.redline.heat);
    let said: Vec<_> = g.events("redline").iter().map(|e| e["what"].as_str().unwrap().to_owned()).collect();
    assert_eq!(said, ["enraged", "calm"]);

    // Ground: up while somebody stands there, down while nobody does.
    let [x, z] = PLAN.zones[2].p;
    g.put(0, x, z, 0.0);
    g.room.redline.zones[2].value = 63.0;
    g.quiet(2.0, none);
    assert!((g.room.redline.zones[2].value - 65.5).abs() < 0.1 && g.room.redline.zones[2].tremor && !g.room.redline.zones[2].overrun);
    g.room.redline.zones[2].value = 94.8;
    g.quiet(0.3, none);
    assert!(g.room.redline.zones[2].overrun);
    g.put(0, 6.0, 21.0, 0.0);
    g.room.redline.zones[2].value = 36.0;
    g.quiet(0.4, none);
    assert!(g.room.redline.zones[2].overrun, "still");
    g.quiet(0.4, none);
    assert!(!g.room.redline.zones[2].overrun);

    // Ten seconds in a new outpost: syringes for everybody, and not twice for the same.
    g.room.redline.squad.iter_mut().for_each(|s| s.syringe = false);
    g.put(0, x, z, 0.0);
    g.quiet(9.0, none);
    assert_eq!(g.room.redline.rotated, 0);
    g.quiet(1.2, none);
    assert!(g.room.redline.rotated == 1 && g.room.redline.squad.iter().all(|s| s.syringe));
    g.quiet(10.5, none);
    assert_eq!(g.room.redline.rotated, 1);

    // During an overrun they come out of the ground close by, and never walk.
    g.room.redline.calm = false;
    g.room.redline.zones[2].value = 99.0;
    g.room.sim.truce = true;
    g.quiet(4.0, none);
    let near = g.room.redline.list.iter().filter(|z| z.of == 0).count();
    assert!(near >= 3, "{near} came");
}

/// 5. A gun that gets too hot, the switches, and how much of everything there is for how many.
#[test]
fn hardware_and_scaling() {
    let mut g = game(3);
    g.press(0, "mg_1");
    let out = PLAN.zones[1].yaw;
    assert_eq!(g.room.redline.posts[1].operator, g.c[0].0);
    let mut sec = 0.0;
    while g.room.redline.posts[1].steam == 0.0 && sec < 5.0 {
        g.tick(|i| InputFrame { fire: i == 0, yaw: out + 2.0, pitch: 1.2, ..Default::default() });
        sec += 1.0 / 30.0;
    }
    let p = &g.room.redline.posts[1];
    assert!((2.0..2.4).contains(&sec) && p.heat == 100.0, "{sec}");
    let turn = (p.yaw - out + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI;
    assert!((turn.to_degrees() - 60.0).abs() < 0.1 && (p.pitch.to_degrees() - 35.0).abs() < 0.1);
    let n = g.events("mg_shot").len();
    assert_eq!(n, 32);
    g.quiet(4.3, |i| InputFrame { fire: i == 0, ..Default::default() });
    assert_eq!(g.events("mg_shot").len(), n, "it steams");
    g.quiet(0.4, |i| InputFrame { fire: i == 0, ..Default::default() });
    assert!(g.events("mg_shot").len() > n);
    // Nobody walks away with it; one press lets go.
    let at = g.room.sim.players[0].m.pos;
    g.quiet(0.5, |i| InputFrame { move_z: if i == 0 { 1.0 } else { 0.0 }, ..Default::default() });
    assert!((g.room.sim.players[0].m.pos - at).length() < 0.1);
    g.mash(1);
    assert!(g.room.redline.posts[1].operator == 0 && !g.room.sim.players[0].pinned);

    // Light, and the mine: once, at whatever comes out of the trench.
    g.press(0, "flood_1");
    assert!((g.room.redline.posts[1].flood - 45.0).abs() < 0.5);
    g.press(0, "clay_1");
    assert!(g.room.redline.posts[1].armed);
    let [x, z] = PLAN.spot(1, [0.4, -10.0]);
    for k in 0..3 { let y = g.room.sim.data.height_at(x + k as f32, z); g.room.redline.spawn(ZombieVariant::TrenchCorpse, Vector::new(x + k as f32, y, z), false, 0); }
    g.quiet(0.2, none);
    assert!(g.room.redline.list.is_empty() && !g.room.redline.posts[1].armed && g.events("claymore").len() == 1);
    g.press(0, "clay_1");
    assert!(!g.room.redline.posts[1].armed, "not before 45 seconds are over");
    // Ammunition, once per player and 45 seconds.
    g.room.sim.players[0].reserve[0] = 0;
    let f = g.face(0, "ammo_1");
    g.hold(0, 2.1, f.clone());
    assert_eq!(g.room.sim.players[0].reserve[0], 180);
    g.room.sim.players[0].reserve[0] = 0;
    g.hold(0, 2.1, f);
    assert_eq!(g.room.sim.players[0].reserve[0], 0);

    for (n, cap, taps, med, revive) in [(1, 19, 3, 1.5, 0.0), (2, 26, 4, 2.0, 2.5), (6, 35, 4, 2.5, 3.0)] {
        let mut g = game(n);
        let s = scale(n);
        assert_eq!((s.taps, s.med, s.revive), (taps, med, revive));
        assert_eq!(g.room.sim.players[0].injector, (n == 1) as u8);
        if n > 1 { assert_eq!(g.room.sim.revive_sec, revive); }
        assert_eq!(g.room.redline.wanted(n), ((10.0 * s.cap).round() as usize).max(6));
        g.room.redline.t = 6000.0;
        assert_eq!(g.room.redline.wanted(n), cap);
    }
}

/// The real thing: six players, everything they can send, and whether anything is where it cannot be. The longest tick is printed.
#[test]
fn thirty_five_of_them() {
    let mut g = game(6);
    g.room.redline.calm = false;
    g.room.redline.t = 6000.0;
    g.room.sim.truce = true;
    for i in 0..6 { let p = PLAN.spot(i % 5, [2.0 + i as f32 * 0.3, 3.0]); g.put(i, p[0], p[1], 0.0); }
    let (mut most, mut ms, mut bitten) = (0, vec![], 0);
    for t in 0..2400u32 {
        let now = std::time::Instant::now();
        g.tick(|i| InputFrame { move_x: ((t / 40 + i as u32) % 3) as f32 - 1.0, move_z: 1.0, yaw: t as f32 * 0.01 + i as f32, fire: t % 90 < 20, revive: t % 4 < 2, weapon_slot: 1, sprint: t % 300 < 60, ..Default::default() });
        ms.push(now.elapsed().as_secs_f32() * 1000.0);
        most = most.max(g.room.redline.list.len());
        bitten += g.room.redline.squad.iter().filter(|s| s.biter != 0).count();
        g.room.redline.squad.iter_mut().for_each(|s| if s.infected > 0.0 { s.infected = 30.0 });
        for z in &g.room.redline.list {
            assert!(z.pos.is_finite() && (z.pos.y - g.room.sim.data.height_at(z.pos.x, z.pos.z)).abs() < 0.01, "{t}: {z:?} floor {}", g.room.sim.data.height_at(z.pos.x, z.pos.z));
        }
    }
    ms.sort_by(f32::total_cmp);
    println!("most {most}, bitten ticks {bitten}, kills {}, p99 {:.2} ms, worst {:.2} ms", g.room.redline.kills, ms[ms.len() * 99 / 100], ms[ms.len() - 1]);
    assert!(most >= 33 && bitten > 0);
}

/// Nobody is safe behind the blast doors: six seconds each, and then they are in.
#[test]
fn they_get_into_the_bunker() {
    let mut g = game(3);
    for i in 0..3 { g.put(i, i as f32 - 1.0, 4.0, 0.0); }
    let id = g.room.redline.spawn(ZombieVariant::TrenchCorpse, Vector::new(0.5, 0.0, 11.0), false, 0);
    g.room.redline.list[0].bite_cd = 99.0;
    let shut = g.room.sim.breakables.iter().filter(|b| b.collider.is_some()).count();
    assert_eq!(shut, 4);
    let mut sec = 0.0;
    while g.room.sim.breakables.iter().all(|b| b.collider.is_some()) && sec < 12.0 { g.tick(none); sec += 1.0 / 30.0; }
    assert!((5.8..7.5).contains(&sec), "{sec}");
    g.quiet(2.0, none);
    assert!(g.z(id).unwrap().pos.z < 7.0);
    // When the bunker is quiet again its doors are back.
    for i in 0..3 { g.put(i, 40.0 + i as f32, 40.0, 0.0); }
    (g.room.redline.zones[0].value, g.room.redline.zones[0].overrun) = (35.5, true);
    g.quiet(0.5, none);
    assert!(g.room.sim.breakables.iter().all(|b| b.hp > 0.0) && g.room.sim.breakables.iter().any(|b| b.on));
}
