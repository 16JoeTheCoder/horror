//! CS06: building rules, monsters against walls, and whole nights played by scripted squads.
use std::f32::consts::{PI, TAU};

use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::build::{self, Refusal};
use horror_server::combat;
use horror_server::constants::*;
use horror_server::design::DESIGN;
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::survival;
use rapier3d::prelude::*;
use tokio::sync::mpsc;

struct Game {
    room: Room,
    c: Vec<(u32, mpsc::Receiver<Utf8Bytes>, u32)>,
}

impl Game {
    fn new(n: usize, seed: u32) -> Self {
        let mut room = Room::new("TESTS".into(), seed, true);
        let c: Vec<_> = (0..n)
            .map(|i| {
                let (tx, rx) = mpsc::channel(4096);
                (room.join(Identity { auth_id: format!("a{i}"), name: format!("P{i}") }, i as u64 + 1, tx).unwrap(), rx, 0)
            })
            .collect();
        room.handle(c[0].0, 1, ClientMsg::LobbySetMode { mode: Mode::Survival });
        room.handle(c[0].0, 1, ClientMsg::LobbyStartMatch);
        assert_eq!((room.phase, room.sim.data.map), (Phase::Playing, MapId::Endless));
        Game { room, c }
    }
    fn tick(&mut self, f: impl Fn(&Room, usize) -> InputFrame) {
        for i in 0..self.c.len() {
            let input = f(&self.room, i);
            self.c[i].2 += 1;
            let (pid, seq) = (self.c[i].0, self.c[i].2);
            self.room.handle(pid, i as u64 + 1, ClientMsg::InputFrame(InputFrame { seq, ..input }));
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
    fn rich(&mut self) {
        self.room.sim.players.iter_mut().for_each(|p| p.scrap = 900);
    }
}

#[test]
fn the_server_refuses_what_the_rules_forbid() {
    use BuildKind::*;
    let mut g = Game::new(2, 7);
    g.tick(|_, _| Default::default());
    g.put(0, 0.0, 8.0);
    g.put(1, 6.0, 0.0);
    g.tick(|_, _| Default::default());
    let sim = &mut g.room.sim;
    let h = |x: f32, z: f32| [x, 0.0, z];
    assert_eq!(build::check(sim, 0, Barricade, h(0.0, 13.6), 0.0), Err(Refusal::Range));
    assert_eq!(build::check(sim, 0, Barricade, [f32::NAN, 0.0, 9.0], 0.0), Err(Refusal::Hands));
    assert_eq!(build::check(sim, 0, Barricade, h(0.0, 8.2), 0.0), Err(Refusal::Blocked), "on top of its builder");
    assert_eq!(build::check(sim, 0, Boards, h(0.0, 10.0), 0.0), Err(Refusal::Opening));
    assert_eq!(build::place(sim, 0, Barricade, h(0.1, 10.1), 0.05), Ok(1));
    assert_eq!((sim.structures[0].p.x, sim.structures[0].p.z, sim.structures[0].yaw, sim.players[0].scrap), (0.0, 10.0, 0.0, 8));
    // The same tick, before the physics world has noticed.
    assert_eq!(build::place(sim, 0, Barricade, h(1.0, 10.0), 0.0), Err(Refusal::Blocked));
    assert_eq!(build::place(sim, 0, Barricade, h(2.5, 10.0), 0.0), Ok(2), "walls may touch");
    sim.players[0].scrap = 3;
    assert_eq!(build::place(sim, 0, Barricade, h(-2.5, 10.0), 0.0), Err(Refusal::Scrap));
    // Half back, nothing for the far away.
    assert!(!build::demolish(sim, 1, 1));
    assert!(build::demolish(sim, 0, 1) && !build::demolish(sim, 0, 1));
    assert_eq!((sim.players[0].scrap, sim.structures.len()), (5, 1));
    sim.players[0].downed = true;
    assert_eq!(build::check(sim, 0, Spikes, h(-2.0, 9.0), 0.0), Err(Refusal::Hands));
}

/// Hundreds of wishes from all over the map: nothing accepted overlaps a tree, a wall, a person or another structure.
#[test]
fn nothing_is_ever_built_into_anything() {
    let mut g = Game::new(1, 11);
    g.room.director.on = false;
    let kinds = [BuildKind::Barricade, BuildKind::Platform, BuildKind::Bench, BuildKind::Floodlight, BuildKind::Spikes];
    let (mut ok, mut no) = (0, 0);
    for k in 0..900 {
        let (a, r) = (k as f32 * 2.399, 3.0 + (k as f32 / 900.0).sqrt() * 44.0);
        g.put(0, a.sin() * r, a.cos() * r);
        g.rich();
        let p = g.room.sim.players[0].m.pos;
        let wish = [p.x + (k as f32).sin() * 3.0, 0.0, p.z + (k as f32).cos() * 3.0];
        match build::place(&mut g.room.sim, 0, kinds[k % 5], wish, k as f32) {
            Err(_) => no += 1,
            Ok(id) => {
                ok += 1;
                g.room.sim.phys.step();
                let s = g.room.sim.structures.iter().find(|s| s.id == id).unwrap().clone();
                let [hx, hy, hz] = s.def().half;
                let body = Cuboid::new(Vector::new(hx - 0.1, (hy - 0.55).max(0.05), hz - 0.1));
                let pose = Pose::from_parts(s.p + Vector::Y * (hy + 0.5), Rotation::from_rotation_y(s.yaw));
                let other = |c: ColliderHandle, o: &Collider| Some(c) != s.collider && o.shape().as_heightfield().is_none();
                let q = g.room.sim.phys.query_pipeline_with_filter(QueryFilter::new().predicate(&other));
                assert!(q.intersect_shape(pose, &body).next().is_none(), "{:?} at {:?}", s.kind, s.p);
                if g.room.sim.structures.len() > 60 {
                    let old = g.room.sim.structures[0].id;
                    build::damage(&mut g.room.sim, old, 1e9, Vector::ZERO);
                }
            }
        }
    }
    assert!(ok > 150 && no > 150, "{ok} built, {no} refused");
}

/// Walls all round a squad that never fires back. The monsters must come through, not stand outside.
#[test]
fn a_fully_walled_camp_is_breached() {
    for seed in 0..3 {
        let mut g = Game::new(3, 40 + seed);
        g.room.storm.on = false;
        g.rich();
        for i in 0..3 {
            g.put(i, i as f32 * 1.5 - 1.5, 2.5);
        }
        g.tick(|_, _| Default::default());
        // A sealed square of twenty walls, laid by hand: the test is about the monsters.
        for k in 0..20 {
            let (side, along) = (k / 5, (k % 5) as f32 * 2.5 - 5.0);
            let (x, z, yaw) = [(along, 6.5, 0.0), (6.5, along, PI / 2.0), (along, -6.5, 0.0), (-6.5, along, PI / 2.0)][side];
            g.put(0, x * 0.7, z * 0.7);
            g.rich();
            build::place(&mut g.room.sim, 0, BuildKind::Barricade, [x, 0.0, z], yaw).unwrap();
        }
        let built = 20;
        g.put(0, -1.5, 2.5);
        g.room.survival.left = 0.0;
        let (mut hit, mut through) = (None, None);
        for t in 0..30 * 150 {
            g.tick(|_, _| Default::default());
            if hit.is_none() && (g.room.sim.structures.len() < built || g.room.sim.structures.iter().any(|s| s.hp < s.def().hp)) {
                hit = Some(t);
            }
            if g.room.phase != Phase::Playing || g.room.sim.players.iter().any(|p| p.hp < MAX_HP) {
                through = Some(t);
                break;
            }
        }
        println!("seed {seed}: first blow {:?} s, through {:?} s", hit.map(|t| t / 30), through.map(|t| t / 30));
        let hit = hit.expect("nobody touched the wall");
        assert!(hit < 60 * 30, "seed {seed}: first blow after {} s", hit / 30);
        assert!(through.is_some(), "seed {seed}: the wall held for ever");
    }
}

/// With a gap in the wall, monsters use it instead of chewing through beside it.
#[test]
fn a_gap_is_cheaper_than_a_wall() {
    let mut g = Game::new(1, 3);
    (g.room.director.on, g.room.storm.on) = (false, false);
    g.put(0, 0.0, 6.0);
    g.tick(|_, _| Default::default());
    for k in -3..=3 {
        g.rich();
        g.put(0, k as f32 * 2.5, 8.0);
        build::place(&mut g.room.sim, 0, BuildKind::Barricade, [k as f32 * 2.5, 0.0, 11.0], 0.0).unwrap();
    }
    g.put(0, 0.0, 7.0);
    let id = g.room.enemies.spawn(&g.room.sim, EnemyKind::Crawler, Vector::new(0.0, 0.0, 15.5)).unwrap();
    let pid = g.c[0].0;
    for t in 0..600 {
        if t % 45 == 0 {
            g.room.enemies.hunt(&g.room.sim, id, pid, 5.0);
        }
        g.tick(|_, _| Default::default());
        if (g.room.enemies.get(id).unwrap().pos - g.room.sim.players[0].m.pos).length() < 2.5 {
            break;
        }
    }
    assert!((g.room.enemies.get(id).unwrap().pos - g.room.sim.players[0].m.pos).length() < 2.5, "never arrived");
    assert!(g.room.sim.structures.iter().all(|s| s.hp == s.def().hp), "it chewed on a wall with a way round");
}

/// Walks to a point; shoots the nearest monster in sight, with a human's slowness.
fn soldier(room: &Room, i: usize, home: [f32; 2]) -> InputFrame {
    let me = &room.sim.players[i];
    let p = me.m.pos;
    let near = room.sim.targets.iter().map(|t| (t, (t.pos - p).length())).filter(|t| t.1 < 24.0).min_by(|a, b| a.1.total_cmp(&b.1));
    let down = room.sim.players.iter().enumerate().filter(|(j, q)| *j != i && q.downed).map(|(_, q)| q.m.pos).min_by(|a, b| (*a - p).length().total_cmp(&(*b - p).length()));
    let mut f = InputFrame { weapon_slot: if me.mag[0] + me.reserve[0] > 0 { 1 } else if me.mag[1] + me.reserve[1] > 0 { 2 } else { 3 }, flashlight: true, ..Default::default() };
    let go = |f: &mut InputFrame, to: [f32; 2]| {
        let (dx, dz) = (to[0] - p.x, to[1] - p.z);
        if dx.hypot(dz) > 0.6 {
            let a = dx.atan2(dz) - f.yaw;
            (f.move_z, f.move_x, f.sprint) = (a.cos(), -a.sin(), true);
        }
    };
    let tick = room.sim.tick as usize + i * 7;
    if let Some((t, d)) = near {
        let aim = t.pos + Vector::Y * t.height * 0.6 - me.eye();
        f.yaw = aim.x.atan2(aim.z) + (tick as f32 * 0.9).sin() * 0.03;
        f.pitch = aim.y.atan2(aim.x.hypot(aim.z));
        f.ads = d > 4.0;
        // Not through a friend: it is worth more to a friend than it was.
        let way = combat::aim_dir(f.yaw, f.pitch);
        let clear = room.sim.players.iter().enumerate().all(|(j, q)| { let to = q.m.pos - p; j == i || !q.alive() || to.length() > d + 1.0 || to.dot(way) < 0.0 || (to - way * to.dot(way)).length() > 0.9 });
        f.fire = tick % 2 == 0 && clear;
    }
    if let Some(q) = down {
        go(&mut f, [q.x, q.z]);
        f.revive = (q - p).length() < 2.0;
    } else {
        go(&mut f, home);
    }
    f.reload = me.mag[me.weapon] == 0;
    (f.clear_jam, f.reload) = (me.jammed, f.reload || me.jammed);
    f
}

/// Bots that spend the day fetching scrap and building, and the night defending the fire.
fn play(squad: usize, seed: u32, nights: u32, limit_sec: usize) -> (u32, usize, f32) {
    let mut g = Game::new(squad, seed);
    let mut built = 0;
    for t in 0..limit_sec * 30 {
        if t % 20 == 0 {
            for i in 0..squad {
                let p = g.room.sim.players[i].m.pos;
                let a = ((built * 5) % 16) as f32 / 16.0 * TAU;
                let (x, z) = (a.sin() * 6.5, a.cos() * 6.5);
                if (p.x - x).hypot(p.z - z) < 4.5 {
                    let kind = if built % 4 == 3 { BuildKind::Spikes } else { BuildKind::Barricade };
                    g.room.handle(g.c[i].0, i as u64 + 1, ClientMsg::Build { kind, p: [x, 0.0, z], yaw: a });
                    built += 1;
                }
            }
        }
        g.tick(|room, i| {
            let a = i as f32 / squad as f32 * TAU;
            let p = room.sim.players[i].m.pos;
            let home = [a.sin() * 3.5, a.cos() * 3.5];
            let pile = room.sim.drops.iter().filter(|d| matches!(d.what, horror_server::director::Loot::Scrap(_))).min_by(|a, b| (a.pos - p).length().total_cmp(&(b.pos - p).length()));
            let fetch = !room.survival.dark && room.survival.left > 14.0;
            soldier(room, i, pile.filter(|_| fetch).map_or(home, |d| [d.pos.x, d.pos.z]))
        });
        if g.room.phase != Phase::Playing || g.room.survival.night > nights {
            break;
        }
    }
    let on = g.room.phase == Phase::Playing;
    (if on { g.room.survival.night } else { 0 }, g.room.sim.structures.len(), g.room.sim.tick as f32 * DT)
}

#[test]
fn squads_of_two_and_five_build_and_see_the_second_day() {
    for squad in [2, 5] {
        let runs: Vec<_> = (0..4).map(|s| play(squad, 100 + s, 1, 400)).collect();
        println!("{squad}: {runs:?}");
        assert!(runs.iter().filter(|r| r.0 == 2).count() >= 3, "squad of {squad}: {runs:?}");
        assert!(runs.iter().any(|r| r.1 > 0), "nothing built");
    }
}

/// Six nights nobody can lose, to time the run. There is a seventh for whoever stays.
#[test]
fn a_whole_run_lasts_about_25_minutes() {
    let mut g = Game::new(4, 5);
    g.room.storm.on = false;
    let (mut alive, mut spent, mut night) = (0, 0.0f32, 1);
    let mut ticks = 0;
    while !g.room.survival.won() && ticks < 30 * 60 * 40 {
        for p in &mut g.room.sim.players {
            (p.hp, p.downed, p.mag, p.reserve) = (MAX_HP, false, [24, 12, 0, 0], [96, 60, 0, 0]);
        }
        let away = |_: &Room, i: usize| i;
        g.tick(|room, i| soldier(room, away(room, i), [(i as f32 * PI / 2.0).sin() * 3.0, (i as f32 * PI / 2.0).cos() * 3.0]));
        alive = alive.max(g.room.enemies.alive());
        if g.room.survival.night > night {
            night = g.room.survival.night;
        }
        spent = spent.max(g.room.enemies.spent());
        ticks += 1;
    }
    let min = ticks as f32 * DT / 60.0;
    println!("{min:.1} min, most alive {alive}, night {night}, dearest moment {spent}");
    assert!((18.0..=26.0).contains(&min), "{min} minutes");
    assert!(night == DESIGN.survival.max_nights + 1 && g.room.phase == Phase::Lobby && alive <= MAX_ENEMIES);
}

#[test]
fn nights_grow_and_bigger_squads_get_more() {
    for n in 1..DESIGN.survival.max_nights {
        assert!(survival::budget(n + 1, 3) > survival::budget(n, 3) && survival::budget(n, 5) > survival::budget(n, 2));
    }
}

#[test]
fn scrap_feeds_the_fire_and_the_fire_heals() {
    let mut g = Game::new(1, 9);
    (g.room.director.on, g.room.storm.on) = (false, false);
    g.put(0, 0.0, -1.6);
    let near = |use_it: bool| move |_: &Room, _: usize| InputFrame { revive: use_it, pitch: -0.5, ..Default::default() };
    g.room.sim.players[0].hp = 50.0;
    g.tick(near(false));
    g.tick(near(true));
    assert_eq!((g.room.sim.players[0].scrap, g.room.sim.fire_bank, g.room.sim.fire_tier), (0, 12, 0));
    g.room.sim.players[0].scrap = 10;
    g.tick(near(false));
    g.tick(near(true));
    assert_eq!((g.room.sim.players[0].scrap, g.room.sim.fire_bank, g.room.sim.fire_tier), (7, 0, 1), "gives no more than it needs");
    for _ in 0..60 {
        g.tick(near(false));
    }
    assert!(g.room.sim.players[0].hp > 52.0);
}

/// Walking into a watch platform takes you up it, from every side; walking into a wall does not.
#[test]
fn platforms_are_climbed_and_walls_are_not() {
    for (kind, up) in [(BuildKind::Platform, true), (BuildKind::Barricade, false)] {
        for side in 0..4 {
            let mut g = Game::new(2, 7);
            g.tick(|_, _| Default::default());
            g.put(0, 0.0, 6.0);
            g.put(1, -9.0, -4.0);
            g.rich();
            g.tick(|_, _| Default::default());
            build::place(&mut g.room.sim, 0, kind, [0.0, 0.0, 9.5], 0.0).unwrap();
            let a = side as f32 * PI / 2.0;
            g.put(0, a.sin() * 3.0, 9.5 + a.cos() * 3.0);
            let mut top = 0.0f32;
            for _ in 0..60 {
                g.tick(|_, i| InputFrame { move_z: if i == 0 { 1.0 } else { 0.0 }, yaw: a + PI, ..Default::default() });
                let p = &g.room.sim.players[0].m;
                if p.grounded {
                    top = top.max(p.pos.y);
                }
            }
            let high = 2.0 * DESIGN.buildables[&kind].half[1];
            assert_eq!((top - high).abs() < 0.1, up, "{kind:?} from side {side}: stood at {top}");
        }
    }
}

/// Every pile of scrap can be walked to from the fire, by a player and by the widest monster in the woods.
#[test]
fn scrap_never_lies_out_of_reach() {
    for seed in 0..30 {
        let w = horror_server::maps::build(MapId::Endless, seed);
        assert!(w.spots.len() >= 18, "seed {seed}: {} spots", w.spots.len());
        let mut nav = horror_server::nav::Nav::new(&w);
        nav.sync(|_| true); // every door open
        for s in &w.spots {
            let mut at = [0.0f32, 5.0];
            for _ in 0..400 {
                nav.begin_tick();
                let Some(d) = nav.steer(at, [s[0], s[2]], 0) else { continue };
                at = [at[0] + d[0] * 0.3, at[1] + d[1] * 0.3];
                nav.resolve(&mut at, 0.36);
                if (at[0] - s[0]).hypot(at[1] - s[2]) < 1.2 {
                    break;
                }
            }
            assert!((at[0] - s[0]).hypot(at[1] - s[2]) < 1.2, "seed {seed}: cannot reach the scrap at {s:?}, stuck at {at:?}");
        }
    }
}

use horror_server::maps::endless::{CRYPTS, FLOOD, FOOT};

/// Seconds pass; nobody is hurt.
fn wait(g: &mut Game, sec: f32, f: impl Fn(usize) -> InputFrame) {
    for _ in 0..(sec * TICK_HZ as f32) as u32 {
        g.room.sim.players.iter_mut().for_each(|p| p.hp = MAX_HP);
        g.tick(|_, i| f(i));
    }
}
fn shut(g: &Game, k: usize) -> bool {
    let [x, z] = CRYPTS[k].0;
    g.room.sim.data.breakables.iter().zip(&g.room.sim.breakables).any(|(d, b)| d.kind == BreakableKind::Shutter && (d.p[0] - x).hypot(d.p[2] - z) < 1.0 && b.collider.is_some())
}
fn into(g: &mut Game, i: usize, k: usize, by: f32) {
    let [x, z] = CRYPTS[k].0;
    let z = z + by * CRYPTS[k].1[1].signum();
    g.room.sim.teleport(i, ([x, FOOT - 2.97, z], 0.0));
}

#[test]
fn nobody_is_locked_in_a_crypt_for_good() {
    let mut g = Game::new(2, 7);
    (g.room.storm.on, g.room.director.on) = (false, false);
    assert!(!shut(&g, 0) && !shut(&g, 1), "open by day");
    g.room.survival.left = 0.2;
    into(&mut g, 0, 0, 5.0);
    wait(&mut g, 1.0, |_| Default::default());
    assert!(g.room.survival.dark && shut(&g, 0) && shut(&g, 1));
    // Pushing from inside does nothing while a friend could do it from outside.
    into(&mut g, 0, 0, 1.2);
    wait(&mut g, 8.0, |i| InputFrame { revive: i == 0, ..Default::default() });
    assert!(shut(&g, 0));
    into(&mut g, 1, 0, -1.2);
    wait(&mut g, 5.0, |i| InputFrame { revive: i == 1, ..Default::default() });
    assert!(shut(&g, 0), "too soon");
    wait(&mut g, 1.5, |i| InputFrame { revive: i == 1, ..Default::default() });
    assert!(!shut(&g, 0), "six seconds of it open the gate");
    // The other one, alone.
    into(&mut g, 0, 1, 1.2);
    g.room.sim.players[1].dead = true;
    wait(&mut g, 6.5, |i| InputFrame { revive: i == 0, ..Default::default() });
    assert!(!shut(&g, 1), "the last one alive gets out by themselves");
}

#[test]
fn the_hill_decays_and_the_real_ones_come() {
    let mut g = Game::new(2, 7);
    (g.room.storm.on, g.room.director.on) = (false, false);
    assert!(g.room.sim.water < FLOOD - 5.0);
    g.room.survival.night = 6;
    g.room.survival.left = 0.2;
    let mut boss = None;
    for _ in 0..120 {
        wait(&mut g, 1.0, |_| Default::default());
        if g.room.phase != Phase::Playing {
            break;
        }
        boss = boss.or(g.room.enemies.list.iter().find(|e| e.is_boss()).map(|e| e.kind));
        if boss.is_some() && (g.room.sim.water - FLOOD).abs() < 0.01 {
            break;
        }
    }
    assert_eq!(boss, Some(EnemyKind::Abomination));
    assert!((g.room.sim.water - FLOOD).abs() < 0.01 && !shut(&g, 0), "water {}, night five opens the crypts", g.room.sim.water);
    let w = &g.room.sim.data;
    let r = 65.0f32;
    let deep = FLOOD - w.height_at(r * 0.6, r * 0.8);
    assert!(deep > 0.4 && deep < WADE_DEEP, "{deep} m of water in the trench");
}
