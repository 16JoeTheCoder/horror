#![allow(dead_code, unused_imports)]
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
    fn dev(&mut self, i: usize, kind: &str) {
        let (pid, conn) = (self.c[i].pid, self.c[i].conn);
        self.room.handle(pid, conn, ClientMsg::DevAction { kind: kind.into() });
    }
}
fn idle() -> InputFrame { InputFrame::default() }
fn p(v: &mut Vec<f64>, q: f64) -> f64 { v.sort_by(|a, b| a.total_cmp(b)); v[((v.len() - 1) as f64 * q) as usize] }
#[test]
fn time() {
    for fort in [false, true] {
        let mut g = Game::new(5, 7, Mode::Survival);
        let mut t: Vec<Vec<f64>> = vec![vec![]; 5];
        for k in 0..900usize {
            if k % 30 == 0 { for i in 0..5 { g.dev(i, "heal"); } g.dev(0, "stage_clear"); g.dev(0, "horde"); if fort { g.dev(0, "fort"); } }
            for (i, c) in g.c.iter_mut().enumerate() {
                c.seq += 1;
                let f = InputFrame { seq: c.seq, move_z: 1.0, move_x: (k as f32 / 30.0).sin(), yaw: k as f32 * 0.02 + i as f32, sprint: true, jump: k % 60 == 0, fire: true, reload: k % 40 < 27, flashlight: true, weapon_slot: if k % 300 < 220 { 1 } else { 3 }, ..Default::default() };
                g.room.handle(c.pid, c.conn, ClientMsg::InputFrame(f));
            }
            let mut last = std::time::Instant::now();
            let mut lap = |t: &mut Vec<f64>| { let n = std::time::Instant::now(); t.push((n - last).as_secs_f64() * 1e3); last = n; };
            g.room.sim.step(DT); lap(&mut t[0]);
            g.room.enemies.tick(&mut g.room.sim, DT); lap(&mut t[1]);
            horror_server::build::step(&mut g.room.sim, DT); lap(&mut t[2]);
            let s = serde_json::to_string(&g.room.snapshot(k % 30 == 0)).unwrap(); lap(&mut t[3]);
            t[4].push(s.len() as f64 / 1e3);
            let ch = g.room.sim.structures_changed;
            g.room.sim.structures_changed = false; g.room.sim.events.clear(); g.room.sim.drops_changed = false; g.room.sim.breakables_changed = false;
            if ch { t[2].push(9.0); }
        }
        for (n, v) in ["sim", "enemies", "build", "snapshot", "KB"].iter().zip(&mut t) { println!("fort {fort} {n}: p50 {:.2} p90 {:.2} p99 {:.2} max {:.2} n {}", p(v, 0.5), p(v, 0.9), p(v, 0.99), p(v, 1.0), v.len()); }
    }
}
