//! CS07 part 2 acceptance: bots play the chapter from the fire to the landing with the keys a person has.
use std::collections::{HashMap, VecDeque};

use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::breakables;
use horror_server::combat;
use horror_server::constants::*;
use horror_server::director::Loot;
use horror_server::maps::{pinefall, site09};
use horror_server::nav::Nav;
use horror_server::protocol::*;
use horror_server::room::Room;
use horror_server::story::BELL_SEC;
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
    nav: Nav,
    /// The way each bot is on, and to where.
    way: HashMap<usize, ([f32; 2], VecDeque<[f32; 2]>)>,
    /// Where a bot last got on, and when: a parked car is on no map.
    got: HashMap<usize, (Vector, u64, u64)>,
    log: Vec<serde_json::Value>,
}

impl Game {
    fn new(n: usize, seed: u32) -> Self {
        Self::on(Mode::Story1, n, seed)
    }
    fn on(mode: Mode, n: usize, seed: u32) -> Self {
        let mut room = Room::new("TESTO".into(), seed, true);
        let c = (0..n)
            .map(|i| {
                let (tx, rx) = mpsc::channel(2_000);
                let id = Identity { auth_id: format!("auth-{i}"), name: format!("P{i}") };
                Client { pid: room.join(id, i as u64 + 1, tx).unwrap(), conn: i as u64 + 1, rx, seq: 0 }
            })
            .collect::<Vec<_>>();
        room.story_map = MapId::Pinefall;
        room.mode = mode;
        room.handle(c[0].pid, c[0].conn, ClientMsg::LobbyStartMatch);
        (room.director.on, room.storm.on) = (false, false);
        for k in 0..room.sim.breakables.len() {
            if room.sim.breakables[k].kind == BreakableKind::Door {
                breakables::swing(&mut room.sim, k);
            }
        }
        // Known by now: the traps are tested on their own.
        room.sim.traps.clear();
        let nav = Nav::new(&room.sim.data);
        Game { room, c, nav, way: HashMap::new(), got: HashMap::new(), log: vec![] }
    }
    fn tick(&mut self, f: impl Fn(usize) -> InputFrame) {
        for (i, c) in self.c.iter_mut().enumerate() {
            c.seq += 1;
            self.room.handle(c.pid, c.conn, ClientMsg::InputFrame(InputFrame { seq: c.seq, ..f(i) }));
        }
        self.room.tick();
        for (i, c) in self.c.iter_mut().enumerate() {
            while let Ok(t) = c.rx.try_recv() {
                if i == 0 && t.contains("\"Events\"") {
                    let m: serde_json::Value = serde_json::from_str(&t).unwrap();
                    self.log.extend(m["list"].as_array().unwrap().iter().cloned());
                }
            }
        }
    }
    fn at(&self, i: usize) -> Vector {
        self.room.sim.players[i].m.pos
    }
    fn stage(&self) -> &'static str {
        self.room.story.key()
    }
    fn count(&self, kind: &str) -> usize {
        self.log.iter().filter(|e| e["kind"] == kind).count()
    }
    fn thing(&self, kind: InteractKind, key: &str) -> [f32; 3] {
        self.room.sim.data.interacts.iter().find(|t| t.kind == kind && t.key == key).unwrap().p
    }

    /// Cells from one place to the walkable one nearest to another.
    fn path(&self, from: [f32; 2], to: [f32; 2]) -> Option<VecDeque<[f32; 2]>> {
        let n = self.room.sim.data.size as i32;
        let half = n as f32 * 0.5;
        // A monster goes through a lamp. A bot goes round it.
        let lamps: Vec<[f32; 2]> = self.room.sim.data.breakables.iter().filter(|b| b.kind == BreakableKind::Floodlight).map(|b| [b.p[0], b.p[2]]).collect();
        let cell = |p: [f32; 2]| ((p[0] + half).floor() as i32, (p[1] + half).floor() as i32);
        let mid = |c: (i32, i32)| [c.0 as f32 + 0.5 - half, c.1 as f32 + 0.5 - half];
        let open = |c: (i32, i32)| c.0 >= 0 && c.1 >= 0 && c.0 < n && c.1 < n && self.nav.walkable(mid(c), 0) && lamps.iter().all(|l| (l[0] - mid(c)[0]).hypot(l[1] - mid(c)[1]) > 0.95);
        let near = |p: [f32; 2]| {
            let c = cell(p);
            (-2..=2).flat_map(|x| (-2..=2).map(move |z| (c.0 + x, c.1 + z))).filter(|&c| open(c)).min_by(|a, b| {
                let d = |c: (i32, i32)| (mid(c)[0] - p[0]).hypot(mid(c)[1] - p[1]);
                d(*a).total_cmp(&d(*b))
            })
        };
        let (Some(a), Some(b)) = (near(from), near(to)) else { panic!("{from:?} or {to:?} is nowhere") };
        let mut back = HashMap::from([(b, b)]);
        let mut todo = VecDeque::from([b]);
        while let Some(c) = todo.pop_front() {
            if c == a {
                break;
            }
            for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                let d = (c.0 + dx, c.1 + dz);
                if open(d) && !back.contains_key(&d) {
                    back.insert(d, c);
                    todo.push_back(d);
                }
            }
        }
        let (mut out, mut c) = (VecDeque::new(), a);
        while c != b {
            c = *back.get(&c)?;
            out.push_back(mid(c));
        }
        Some(out)
    }

    fn doors(&mut self) {
        let shut = &self.room.sim.breakables;
        if self.nav.sync(|id| shut.iter().any(|b| b.id == id && b.collider.is_none())) {
            self.way.clear();
        }
    }
    /// Where to walk next. None = there.
    fn step(&mut self, i: usize, to: [f32; 2]) -> Option<InputFrame> {
        self.doors();
        let p = self.at(i);
        let here = [p.x, p.z];
        if self.way.get(&i).is_none_or(|w| w.0 != to) {
            let way = self.path(here, to).unwrap_or_else(|| panic!("no way from {here:?} to {to:?} in stage {}", self.stage()));
            self.way.insert(i, (to, way));
        }
        let way = &mut self.way.get_mut(&i).unwrap().1;
        while way.front().is_some_and(|w| (w[0] - here[0]).hypot(w[1] - here[1]) < 0.45) {
            way.pop_front();
        }
        let w = *way.front()?;
        if (w[0] - here[0]).hypot(w[1] - here[1]) > 4.0 {
            self.way.remove(&i);
        }
        let now = self.room.sim.tick;
        let got = self.got.entry(i).or_insert((p, now, now));
        if (got.0 - p).length() > 1.0 || got.2 + 2 < now {
            *got = (p, now, now);
        }
        got.2 = now;
        let round = if (60..120).contains(&((now - got.1) % 180)) { 1.9 } else { 0.0 };
        Some(InputFrame { yaw: (w[0] - here[0]).atan2(w[1] - here[1]) + round, move_z: 1.0, sprint: true, ..Default::default() })
    }

    /// Everybody walks to their own goal. Panics if that takes longer than somebody walking could need.
    fn go(&mut self, goals: &[[f32; 2]]) {
        for t in 0..9000 {
            let f: Vec<_> = (0..goals.len()).map(|i| self.step(i, goals[i])).collect();
            if f.iter().all(|f| f.is_none()) {
                return;
            }
            self.tick(|i| f[i].clone().unwrap_or_default());
            assert!(t < 8990, "stuck on the way to {goals:?}: {:?}", (0..goals.len()).map(|i| self.at(i)).collect::<Vec<_>>());
        }
    }

    /// Looks at a point and presses F, from a few steps around it.
    fn press(&mut self, i: usize, at: [f32; 3], done: impl Fn(&Game) -> bool) {
        self.doors();
        for k in 0..16 {
            let (a, r) = (k as f32 * 0.785, if k < 8 { 0.9 } else { 1.5 });
            let to = [at[0] + a.sin() * r, at[2] + a.cos() * r];
            let p = self.at(i);
            if !self.nav.walkable(to, 0) || self.path([p.x, p.z], to).is_none() {
                continue;
            }
            let mut goals: Vec<[f32; 2]> = (0..self.c.len()).map(|j| [self.at(j).x, self.at(j).z]).collect();
            goals[i] = to;
            self.go(&goals);
            for on in [false, true, false] {
                let eye = self.room.sim.players[i].eye();
                let d = Vector::from(at) - eye;
                let look = InputFrame { yaw: d.x.atan2(d.z), pitch: d.y.atan2(d.x.hypot(d.z)), revive: on, ..Default::default() };
                self.tick(|j| if j == i { look.clone() } else { Default::default() });
            }
            if done(self) {
                return;
            }
        }
        panic!("nobody can use {at:?} in stage {}", self.stage());
    }

    fn take_core(&mut self, i: usize) {
        let p = self.at(i);
        let core = self.room.sim.drops.iter().filter(|d| d.what == Loot::Core).map(|d| d.pos).min_by(|a, b| (*a - p).length().total_cmp(&(*b - p).length())).unwrap();
        self.press(i, [core.x, core.y + 0.25, core.z], |g| g.room.sim.players[i].core != 0);
    }

    /// Plays on until the stage called `to`.
    fn play_to(&mut self, to: &str) {
        while self.room.phase == Phase::Playing && self.stage() != to {
            let n = self.c.len();
            match self.stage() {
                "arrive" => {
                    let p = self.thing(InteractKind::Note, "ranger1");
                    self.press(0, p, |g| g.stage() != "arrive");
                }
                "radio" => {
                    let p = self.thing(InteractKind::Radio, "parish");
                    self.press(n - 1, p, |g| g.stage() != "radio");
                }
                "cores" => {
                    for (i, home) in pinefall::CORES.iter().enumerate() {
                        let mut goals: Vec<[f32; 2]> = (0..n).map(|j| [self.at(j).x, self.at(j).z]).collect();
                        goals[i] = [home[0], home[1] - 1.5];
                        self.go(&goals);
                        self.take_core(i);
                    }
                    for (i, key) in ["core_a", "core_b"].into_iter().enumerate() {
                        let p = self.thing(InteractKind::FuseSlot, key);
                        self.press(i, p, |g| g.room.sim.players[i].core == 0);
                    }
                }
                "pumps" => {
                    let goals: Vec<_> = (0..n).map(|i| [-60.0 + i as f32 * 1.5, -7.0]).collect();
                    self.go(&goals);
                    let t0 = self.room.sim.tick;
                    while self.stage() == "pumps" {
                        self.tick(|_| Default::default());
                        assert!(self.room.sim.tick - t0 < 100 * TICK_HZ as u64, "the pumps never finish");
                    }
                }
                "sluice" => {
                    let p = self.thing(InteractKind::Gate, "sluice");
                    self.press(0, p, |g| g.stage() != "sluice");
                }
                "matriarch" => {
                    while self.room.sim.water > WATER_LOW {
                        self.tick(|_| Default::default());
                    }
                    self.nav.tide(WATER_LOW);
                    let goals: Vec<_> = (0..n).map(|i| [-71.0 - (i % 2) as f32 * 1.4, -71.0 - (i / 2) as f32 * 1.4]).collect();
                    self.go(&goals);
                    self.fight(EnemyKind::Matriarch, pinefall::ARENA, &goals);
                }
                "array" => {
                    let goals: Vec<_> = (0..n).map(|i| [94.0, -112.0 + i as f32 * 1.4]).collect();
                    self.go(&goals);
                    self.fight(EnemyKind::Abomination, site09::ARENA, &goals);
                }
                "cross" => {
                    while self.room.sim.water > WATER_LOW {
                        self.tick(|_| Default::default());
                    }
                    self.nav.tide(WATER_LOW);
                    self.room.enemies.clear();
                    let goals: Vec<_> = (0..n).map(|i| [-101.0 + i as f32 * 1.5, -96.0]).collect();
                    for _ in 0..9000 {
                        let f: Vec<_> = (0..n).map(|i| self.step(i, goals[i])).collect();
                        self.tick(|i| f[i].clone().unwrap_or_default());
                        if self.room.phase != Phase::Playing {
                            return;
                        }
                    }
                    panic!("never arrived: {:?}", (0..n).map(|i| self.at(i)).collect::<Vec<_>>());
                }
                "town" => {
                    let p = self.thing(InteractKind::Keycard, "morgue");
                    self.press(0, p, |g| g.stage() != "town");
                }
                "code" => {
                    let p = self.thing(InteractKind::Terminal, "morgue");
                    self.press(0, p, |g| g.log.iter().any(|e| e["kind"] == "interact" && e["what"] == "terminal"));
                    let p = self.thing(InteractKind::Note, "shift_c");
                    self.press(n - 1, p, |g| g.stage() != "code");
                }
                "crest" => {
                    let p = self.thing(InteractKind::Terminal, "crest");
                    let id = self.room.sim.data.interacts.iter().find(|t| t.key == "crest").unwrap().id;
                    self.press(0, p, |g| g.room.sim.used.contains(&id));
                    let goals: Vec<_> = (0..n).map(|i| [62.5 + i as f32 * 1.5, 57.5]).collect();
                    self.go(&goals);
                }
                "breaker" => {
                    let p = self.thing(InteractKind::Switch, "breaker");
                    self.press(0, p, |g| g.stage() != "breaker");
                    assert!(!self.room.sim.turbines);
                }
                "mine" => {
                    self.take_core(0);
                    let p = self.thing(InteractKind::FuseSlot, "core_lift");
                    self.press(0, p, |g| g.room.sim.players[0].core == 0);
                }
                "lift" => {
                    let goals: Vec<_> = (0..n).map(|i| [76.9 + (i % 3) as f32 * 1.1, -83.5 - (i / 3) as f32 * 1.1]).collect();
                    self.go(&goals);
                    let p = self.thing(InteractKind::Switch, "lift");
                    self.press(0, p, |g| g.room.sim.lift > 0.0);
                    let from: Vec<_> = (0..n).map(|i| self.at(i)).collect();
                    while self.stage() == "lift" {
                        self.tick(|_| Default::default());
                    }
                    assert!((0..n).all(|i| (self.at(i) - from[i]).length() < 0.1), "the cage moved somebody");
                }
                "blast" => {
                    let p = self.thing(InteractKind::Gate, "blast");
                    self.press(0, p, |g| g.stage() != "blast");
                }
                "drive" => {
                    let goals: Vec<_> = (0..n).map(|i| [120.5 + (i % 3) as f32 * 1.5, 3.5 + (i / 3) as f32 * 1.5]).collect();
                    for _ in 0..9000 {
                        let f: Vec<_> = (0..n).map(|i| self.step(i, goals[i])).collect();
                        self.tick(|i| f[i].clone().unwrap_or_default());
                        if self.room.phase != Phase::Playing {
                            return;
                        }
                    }
                    panic!("never arrived: {:?}", (0..n).map(|i| self.at(i)).collect::<Vec<_>>());
                }
                s => panic!("what is {s}"),
            }
        }
    }
    /// Shoots at what can be hurt, keeps its distance, walks out of circles, jumps over rings and picks up its friends.
    fn fight(&mut self, kind: EnemyKind, [ax, az, ar]: [f32; 3], start: &[[f32; 2]]) {
        let mut tries = 1;
        let n = self.c.len();
        let (from, stage, seen) = (self.room.sim.tick, self.stage(), self.log.len());
        let (mut tells, mut read, mut boxes): (Vec<(Vector, f32, u64)>, usize, usize) = (vec![], seen, 0);
        let mut ring = (Vector::ZERO, 0u64);
        let mut charge = (Vector::ZERO, 0u64);
        while self.stage() == stage && self.room.phase == Phase::Playing {
            let now = self.room.sim.tick;
            assert!(now - from < 900 * TICK_HZ as u64, "{kind:?} is still alive: {} {:?}", self.room.enemies.boss_hp(), self.log[seen..].iter().filter(|e| e["kind"] == "player_downed").count());
            for e in &self.log[read..] {
                if e["kind"] != "boss" {
                    continue;
                }
                let p = Vector::new(e["p"][0].as_f64().unwrap() as f32, e["p"][1].as_f64().unwrap() as f32, e["p"][2].as_f64().unwrap() as f32);
                let at = now + (e["t"].as_f64().unwrap() * TICK_HZ as f64) as u64;
                match e["what"].as_str().unwrap() {
                    "slam" | "throw" => tells.push((p, e["r"].as_f64().unwrap() as f32, at)),
                    "ring" => ring = (p, at),
                    "charge" => charge = (p, at + 42),
                    _ => {}
                }
            }
            read = self.log.len();
            tells.retain(|t| t.2 + 3 > now);
            let Some(b) = self.room.enemies.list.iter().find(|e| e.is_boss()).map(|e| (e.pos, e.yaw, e.limbs, e.bare(), e.height())) else {
                // They all fell, and come back at the edge of it.
                for _ in 0..30 {
                    self.tick(|_| Default::default());
                }
                if self.stage() == stage && self.room.sim.players.iter().all(|p| p.alive()) && self.room.enemies.boss_hp() < 0.0 {
                    tries += 1;
                    self.way.clear();
                    self.go(start);
                }
                continue;
            };
            let sim = &mut self.room.sim;
            for p in sim.players.iter_mut().filter(|p| p.reserve[0] == 0 && p.mag[0] == 0) {
                p.refill();
                boxes += 1;
            }
            let f: Vec<InputFrame> = (0..n)
                .map(|i| {
                    let p = &sim.players[i];
                    let me = p.m.pos;
                    let (s, c) = b.1.sin_cos();
                    let local = |x: f32, y: f32, z: f32| b.0 + Vector::new(x * c + z * s, y * b.4, -x * s + z * c);
                    // Bit 1 and 2 are the arms, 3 what is under them, or the third arm.
                    let aim = if b.2 & 2 == 0 { local(0.95, 0.55, 0.0) } else if b.2 & 4 == 0 { local(-0.95, 0.55, 0.0) } else if kind == EnemyKind::Abomination && b.2 & 8 == 0 { local(0.0, 0.55, -1.1) } else if kind == EnemyKind::Abomination { local(0.0, 0.56, 0.6) } else { local(0.0, 0.76, 0.6) };
                    let to = aim - p.eye();
                    // Hands shake, and nobody holds the trigger all the time.
                    let w = now as f32 * 0.11 + i as f32 * 2.0;
                    let (yaw, pitch) = (to.x.atan2(to.z) + (w.sin() + (w * 2.3).sin()) * 0.05, to.y.atan2(to.x.hypot(to.z)) + (w * 1.7).sin() * 0.04);
                    let trigger = (now + i as u64 * 17) % 60 < 33;
                    let off = Vector::new(me.x - b.0.x, 0.0, me.z - b.0.z);
                    let d = off.length().max(0.1);
                    let turn = if i % 2 == 0 { 1.0 } else { -1.0 };
                    let mut go = Vector::new(off.z, 0.0, -off.x) / d * turn + off / d * ((8.0 - d) * 0.5).clamp(-1.0, 1.0);
                    let out = (me.x - ax).hypot(me.z - az);
                    if out > ar - 3.0 {
                        go = Vector::new(ax - me.x, 0.0, az - me.z) / out;
                    }
                    let friend = sim.players.iter().filter(|q| q.downed).min_by(|a, b| (a.m.pos - me).length().total_cmp(&(b.m.pos - me).length())).map(|q| q.m.pos);
                    let mut revive = false;
                    if let Some(q) = friend {
                        go = (q - me).normalize_or_zero();
                        revive = (q - me).length() < 1.3;
                    }
                    let mut run = false;
                    for t in &tells {
                        let away = Vector::new(me.x - t.0.x, 0.0, me.z - t.0.z);
                        if away.length() < t.1 + 0.8 {
                            (go, run, revive) = (if away.length() > 0.1 { away.normalize() } else { off / d }, true, false);
                        }
                    }
                    if now < charge.1 {
                        // Out of its line, not away from it.
                        let line = Vector::new(charge.0.x - b.0.x, 0.0, charge.0.z - b.0.z).normalize_or_zero();
                        let side = off.x * line.z - off.z * line.x;
                        if side.abs() < 3.5 && off.dot(line) > -1.0 {
                            (go, run, revive) = (Vector::new(line.z, 0.0, -line.x) * if side >= 0.0 { 1.0 } else { -1.0 }, true, false);
                        }
                    }
                    let near = ((me.x - ring.0.x).hypot(me.z - ring.0.z) - (now.saturating_sub(ring.1)) as f32 * DT * 10.0).abs();
                    let jump = now > ring.1 && now < ring.1 + 60 && near < 1.6;
                    if run {
                        return InputFrame { yaw: go.x.atan2(go.z), move_z: 1.0, sprint: true, jump, ..Default::default() };
                    }
                    let (sin, cos) = yaw.sin_cos();
                    let hold = if revive { 0.0 } else { 1.0 };
                    InputFrame { yaw, pitch, move_x: (-cos * go.x + sin * go.z) * hold, move_z: (sin * go.x + cos * go.z) * hold, fire: trigger && now % 2 == 0 && !revive && (b.3 || b.2 & 14 != if kind == EnemyKind::Abomination { 14 } else { 6 }), revive, jump, reload: p.mag[0] == 0 && now % 2 == 0, clear_jam: p.jammed, weapon_slot: 1, ..Default::default() }
                })
                .collect();
            self.tick(|i| f[i].clone());
            if std::env::var("TRACE").is_ok() && now % 150 == 0 {
                let p = &self.room.sim.players[0];
                let e = self.room.enemies.list.iter().find(|e| e.is_boss());
                eprintln!("{:.0} s: {:?} | {:?} hp {:.0} mag {:?}/{:?} jam {} fire {} | hits {}", (now - from) as f32 * DT, e.map(|e| (e.pos, e.state, e.boss.mv, e.limbs, e.boss.phase, e.hp)), p.m.pos, p.hp, p.mag[0], p.reserve[0], p.jammed, f[0].fire, self.log[seen..].iter().filter(|e| e["kind"] == "enemy_hit").count());
            }
        }
        let sec = (self.room.sim.tick - from) as f32 * DT;
        let count = |k: &str| self.log[seen..].iter().filter(|e| e["kind"] == k).count();
        let died = self.log[seen..].iter().any(|e| e["kind"] == "enemy_died" && e["enemy"].as_str().is_some_and(|k| k == "matriarch" || k == "abomination"));
        eprintln!("{kind:?}, {n} bots: {sec:.0} s, {} downed, {} died, {boxes} times out of ammo, try {tries}", count("player_downed"), count("player_died"));
        assert!(died && self.room.phase == Phase::Playing, "{kind:?} won");
        // Bots fight worse than people. They show that it can be done and never hangs, not how hard it is.
        assert!(sec > 45.0, "{kind:?} fell in {sec} s");
        self.room.enemies.clear();
        self.way.clear();
    }
    fn wipe(&mut self) {
        for i in 0..self.c.len() {
            combat::down(&mut self.room.sim, i, 0, Vector::Y);
        }
        for _ in 0..(8 * TICK_HZ) {
            self.tick(|_| Default::default());
        }
        self.way.clear();
    }
}

#[test]
fn two_and_five_bots_play_the_chapter_to_the_end() {
    for (n, seed) in [(2, 5), (5, 11)] {
        let mut g = Game::new(n, seed);
        for s in ["arrive", "radio", "cores", "pumps", "sluice", "matriarch", "cross"] {
            g.play_to(s);
            assert_eq!(g.stage(), s);
        }
        g.play_to("the end");
        assert_eq!(g.room.phase, Phase::Lobby);
        assert_eq!(g.log.iter().filter(|e| e["kind"] == "stage" && e["what"] == "clear").count(), 6);
        assert_eq!(g.log.iter().filter(|e| e["kind"] == "core" && e["what"] == "seat").count(), 2);
    }
}

const DAM: [&str; 9] = ["town", "code", "crest", "breaker", "mine", "lift", "array", "blast", "drive"];

#[test]
fn bots_play_the_dam_to_the_end_and_a_wipe_restarts_any_stage() {
    let mut g = Game::on(Mode::Story2, 5, 11);
    for s in DAM {
        g.play_to(s);
        assert_eq!(g.stage(), s);
    }
    g.play_to("the end");
    assert_eq!(g.room.phase, Phase::Lobby);
    let mut g = Game::on(Mode::Story2, 2, 5);
    for s in DAM {
        g.play_to(s);
        if s == "lift" {
            // In the middle of the ride.
            let p = g.thing(InteractKind::Switch, "lift");
            g.go(&[[77.5, -84.0], [78.6, -84.0]]);
            g.press(0, p, |g| g.room.sim.lift > 0.0);
        }
        g.wipe();
        assert_eq!((g.stage(), g.room.phase), (s, Phase::Playing));
        assert!(g.room.sim.players.iter().all(|p| p.alive()), "{s}");
    }
    g.play_to("the end");
    assert_eq!(g.room.phase, Phase::Lobby);
}

#[test]
fn a_wipe_in_any_stage_starts_that_stage_again() {
    let mut g = Game::new(2, 5);
    for s in ["arrive", "radio", "cores", "pumps", "sluice", "matriarch", "cross"] {
        g.play_to(s);
        if s == "cores" {
            // One in somebody's arms, one still where it was.
            g.go(&[[pinefall::CORES[1][0], pinefall::CORES[1][1] - 1.5], [-40.0, 64.0]]);
            g.take_core(0);
        }
        g.wipe();
        assert_eq!((g.stage(), g.room.phase), (s, Phase::Playing));
        assert!(g.room.sim.players.iter().all(|p| p.alive() && p.core == 0), "{s}");
        let back = g.room.sim.back.unwrap();
        for i in 0..2 {
            let p = g.at(i);
            assert!((p.x - back[0]).hypot(p.z - back[1]) < 3.0, "{s}: back at {p:?}");
        }
        if s == "cores" {
            assert_eq!(g.room.sim.drops.iter().filter(|d| d.what == Loot::Core).count(), 2);
        }
    }
    g.play_to("the end");
    assert_eq!(g.room.phase, Phase::Lobby);
}

#[test]
fn a_core_is_never_lost_with_its_carrier() {
    for what in ["leaves", "falls", "lets go", "drowns"] {
        let mut g = Game::new(2, 5);
        g.play_to("cores");
        g.go(&[[pinefall::CORES[1][0], pinefall::CORES[1][1] - 1.5], [-40.0, 64.0]]);
        g.take_core(0);
        let v = InputFrame { fire: true, weapon_slot: 1, ..Default::default() };
        g.tick(|i| if i == 0 { v.clone() } else { Default::default() });
        assert!(g.room.sim.projectiles.is_empty(), "{what}: fired with both arms full");
        let at = g.at(0);
        match what {
            "leaves" => g.room.disconnect(g.c[0].pid, g.c[0].conn),
            "falls" => combat::down(&mut g.room.sim, 0, 0, Vector::Y),
            "lets go" => g.tick(|_| InputFrame { carry: true, ..Default::default() }),
            _ => {
                g.room.sim.teleport(0, ([-64.0, -3.5, -92.0], 0.0));
                combat::down(&mut g.room.sim, 0, 0, Vector::Y);
            }
        }
        g.tick(|_| Default::default());
        let cores: Vec<_> = g.room.sim.drops.iter().filter(|d| d.what == Loot::Core).map(|d| d.pos).collect();
        assert_eq!(cores.len(), 2, "{what}");
        let near = cores.iter().map(|c| (*c - at).length()).fold(f32::MAX, f32::min);
        assert!(near < 2.5, "{what}: {near} m from where it was carried");
        assert_eq!(g.room.sim.players[0].core, 0);
    }
}

#[test]
fn the_bell_calls_shriekers_drives_lurkers_off_and_deafens_mimics() {
    let mut g = Game::new(1, 5);
    let ring = g.thing(InteractKind::Switch, "bell");
    g.go(&[[60.0, 38.5]]);
    let far = g.room.enemies.spawn(&g.room.sim, EnemyKind::Shrieker, Vector::new(-60.0, 0.0, 20.0)).unwrap();
    let near = g.room.enemies.spawn(&g.room.sim, EnemyKind::Lurker, Vector::new(44.0, 0.0, 22.0)).unwrap();
    let mimic = g.room.enemies.spawn(&g.room.sim, EnemyKind::Mimic, Vector::new(30.0, 0.0, 30.0)).unwrap();
    let was = |g: &Game, id: u32| g.room.enemies.get(id).unwrap().pos;
    let (a, l, m) = (was(&g, far), was(&g, near), was(&g, mimic));
    g.press(0, ring, |g| g.count("bell") == 1);
    let bell = Vector::new(62.0, 0.0, 38.0);
    let flat = |v: Vector| Vector::new(v.x, 0.0, v.z);
    let mut closest = f32::MAX;
    for _ in 0..(BELL_SEC as usize - 2) * TICK_HZ as usize {
        g.room.sim.players[0].hp = MAX_HP;
        g.tick(|_| InputFrame { fire: true, weapon_slot: 2, pitch: 1.2, ..Default::default() });
        closest = closest.min((flat(was(&g, near)) - bell).length());
    }
    assert!((flat(was(&g, far)) - bell).length() < (flat(a) - bell).length() - 15.0, "the Shrieker stayed where it was");
    assert!(closest > (flat(l) - bell).length() - 5.0 && (flat(was(&g, near)) - bell).length() > 30.0, "the Lurker came: {closest}");
    assert!((flat(was(&g, mimic)) - m).length() < 40.0);
    // The rope answers again only after a while.
    let ring_again = g.count("bell");
    g.press(0, ring, |g| g.count("interact") > 1);
    assert_eq!(g.count("bell"), ring_again);
}

#[test]
fn water_is_one_number_and_wading_costs_speed() {
    let mut g = Game::new(2, 5);
    let run = |g: &mut Game, x: f32, z: f32| {
        let y = g.room.sim.data.height_at(x, z) + 0.03;
        g.room.sim.teleport(0, ([x, y, z], 0.0));
        let a = g.at(0);
        for _ in 0..30 {
            g.tick(|_| InputFrame { move_z: 1.0, ..Default::default() });
        }
        (g.at(0) - a).length()
    };
    let (dry, wet) = (run(&mut g, -84.0, 78.0), run(&mut g, -6.0, 26.0));
    assert!(wet < dry * 0.92 && wet > dry * 0.5, "dry {dry}, wet {wet}");
    g.play_to("matriarch");
    let mut last = g.room.sim.water;
    let mut ticks = 0;
    while last > WATER_LOW {
        g.tick(|_| Default::default());
        assert!(g.room.sim.water <= last);
        (last, ticks) = (g.room.sim.water, ticks + 1);
    }
    assert!((570..=630).contains(&ticks), "{ticks} ticks");
    g.tick(|_| Default::default());
    assert_eq!(g.room.enemies.boss_hp(), -1.0, "she waits until somebody comes");
}
