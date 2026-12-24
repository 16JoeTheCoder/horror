//! The hour of the old soak in about a minute. Nothing here waits for a clock: matches run as fast as they can be worked out, with the
//! same seeds every time, and an allocator that counts says to the byte what each of them left behind.
use axum::extract::ws::Utf8Bytes;
use horror_server::auth::Identity;
use horror_server::constants::*;
use horror_server::protocol::*;
use horror_server::room::Room;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use tokio::sync::mpsc;

struct Counting;
thread_local!(static LIVE: Cell<i64> = const { Cell::new(0) });
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let _ = LIVE.try_with(|c| c.set(c.get() + l.size() as i64));
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        let _ = LIVE.try_with(|c| c.set(c.get() - l.size() as i64));
        unsafe { System.dealloc(p, l) }
    }
}
#[global_allocator]
static COUNTING: Counting = Counting;

const MODES: [Mode; 6] = [Mode::ZombiesRedline, Mode::Watch, Mode::Survival, Mode::Story2, Mode::Lockdown, Mode::Story1];

struct Squad {
    room: Room,
    rx: Vec<mpsc::Receiver<Utf8Bytes>>,
    conn: [u64; 5],
}
impl Squad {
    fn new(seed: u32) -> Self {
        let mut s = Squad { room: Room::new("SOAKS".into(), seed, true), rx: vec![], conn: [0; 5] };
        (0..5).for_each(|i| s.join(i));
        s
    }
    fn join(&mut self, i: usize) {
        let (tx, rx) = mpsc::channel(256);
        self.conn[i] += 10;
        let id = Identity { auth_id: format!("soak-login-{i}"), name: format!("P{i}") };
        assert_eq!(self.room.join(id, self.conn[i], tx).ok(), Some(i as u32 + 1), "a player who comes back is the same player");
        if i < self.rx.len() { self.rx[i] = rx } else { self.rx.push(rx) }
    }
    fn say(&mut self, pid: u32, msg: ClientMsg) {
        self.room.handle(pid, self.conn[pid as usize - 1], msg);
    }
    fn dev(&mut self, pid: u32, kind: &str) {
        self.say(pid, ClientMsg::DevAction { kind: kind.into() });
    }
    /// One match of `sec` seconds: the room full of monsters, a fort where there may be one, five who run and shoot, one who drops out.
    fn play(&mut self, mode: Mode, sec: u32, seq: &mut u32) -> usize {
        self.room.mode = mode;
        self.say(1, ClientMsg::LobbyStartMatch);
        let (mut most, mut bytes) = (0, 0);
        for t in 0..sec * TICK_HZ as u32 {
            if t % TICK_HZ as u32 == 0 {
                (1..=5).for_each(|p| self.dev(p, "heal"));
                for k in ["stage_clear", "horde", "fort"] {
                    if k != "stage_clear" || mode == Mode::Survival { self.dev(1, k) }
                }
            }
            if t == sec * TICK_HZ as u32 / 2 {
                self.room.disconnect(5, self.conn[4]);
                self.join(4);
            }
            *seq += 1;
            for p in 1..=5u32 {
                let a = (t / 20 + p * 7) as f32;
                let f = InputFrame { seq: *seq, move_z: 1.0, move_x: a.sin(), yaw: a * 0.7, sprint: p % 2 == 0, fire: t % 9 < 3, flashlight: true, weapon_slot: 1, ..Default::default() };
                self.say(p, ClientMsg::InputFrame(f));
            }
            self.room.tick();
            most = most.max(self.room.enemies.list.len() + self.room.redline.list.len());
            for rx in &mut self.rx {
                while let Ok(m) = rx.try_recv() { bytes += m.len() }
            }
        }
        assert!(most >= 25 && bytes > 100_000, "{mode:?}: {most} monsters, {bytes} bytes sent: the room was not under load");
        self.room.end_match(false);
        for _ in 0..10 { self.room.tick(); }
        for rx in &mut self.rx { while rx.try_recv().is_ok() {} }
        most
    }
}

/// What lies in memory between two matches does not grow with the number of matches.
fn soak(seed: u32) {
    let (rounds, sec) = (std::env::var("SOAK_ROUNDS").ok().and_then(|v| v.parse().ok()).unwrap_or(6usize), 18);
    let (mut s, mut seq, mut live) = (Squad::new(seed), 0, vec![]);
    for _ in 0..rounds {
        for m in MODES { s.play(m, sec, &mut seq); }
        live.push(LIVE.get() / 1024);
    }
    // The first two rounds fill the buffers that are kept on purpose.
    let grown = live[rounds - 1] - live[1];
    println!("seed {seed}: {} matches, {} minutes of play, live KB after each round {live:?}", rounds * MODES.len(), rounds * MODES.len() * sec as usize / 60);
    assert!(grown < 64, "{grown} KB more after {} matches: {live:?}", (rounds - 2) * MODES.len());
    drop(s);
    // Rooms that open and close leave nothing either, once the tables all rooms share are read.
    let shared = LIVE.get() / 1024;
    for n in 0..4 {
        Squad::new(seed + 10 + n).play(MODES[n as usize], 4, &mut 0);
    }
    let left = LIVE.get() / 1024 - shared;
    assert!(left < 16, "{left} KB stay behind after four more rooms");
}
#[test]
fn matches_leave_nothing_behind_seed_1() { soak(1); }
#[test]
fn matches_leave_nothing_behind_seed_2() { soak(2); }
#[test]
fn matches_leave_nothing_behind_seed_3() { soak(3); }
#[test]
fn matches_leave_nothing_behind_seed_4() { soak(4); }
