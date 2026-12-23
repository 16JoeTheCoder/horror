//! What outlives a match: lifetime numbers and badges, in one SQLite file. One thread owns it, and the tick loop never
//! waits for it. Players are found by a hash of their `auth_id`; the secret itself is never written.
use std::path::Path;
use std::sync::mpsc;

use rusqlite::{Connection, params};
use sha2::{Digest, Sha256};
use tokio::sync::oneshot;

use crate::protocol::Lifetime;

/// Bit n of a profile's badges.
pub const BADGES: [&str; 10] = ["fooled", "chapter1", "chapter2", "night3", "night6", "matriarch", "abomination", "medic", "butterfingers", "regular"];
pub const FOOLED: u32 = 1;
pub const CHAPTER1: u32 = 1 << 1;
pub const CHAPTER2: u32 = 1 << 2;
pub const NIGHT3: u32 = 1 << 3;
pub const NIGHT6: u32 = 1 << 4;
pub const MATRIARCH: u32 = 1 << 5;
pub const ABOMINATION: u32 = 1 << 6;
const MEDIC: u32 = 1 << 7;
const JAMMED: u32 = 1 << 8;
/// Died ten times and came back for more.
const REGULAR: u32 = 1 << 9;

#[derive(Debug, Clone, Default)]
pub struct Profile {
    pub stats: Lifetime,
    pub badges: u32,
}

impl Profile {
    /// One match, or the part of it somebody stayed for, on top of the rest.
    pub fn add(&mut self, m: &Profile) {
        let (a, b) = (&mut self.stats, &m.stats);
        for (x, y) in [
            (&mut a.matches, b.matches),
            (&mut a.wins, b.wins),
            (&mut a.kills, b.kills),
            (&mut a.deaths, b.deaths),
            (&mut a.revives, b.revives),
            (&mut a.jams, b.jams),
            (&mut a.clips, b.clips),
            (&mut a.playtime, b.playtime),
        ] {
            *x = x.saturating_add(y);
        }
        a.best_night = a.best_night.max(b.best_night);
        self.badges |= m.badges;
        for (on, bit) in [(a.best_night >= 3, NIGHT3), (a.best_night >= 6, NIGHT6), (a.revives >= 25, MEDIC), (a.jams >= 25, JAMMED), (a.deaths >= 10, REGULAR)] {
            self.badges |= if on { bit } else { 0 };
        }
    }
    pub fn badges(&self) -> Vec<String> {
        BADGES.iter().enumerate().filter(|(i, _)| self.badges & (1 << i) != 0).map(|(_, b)| b.to_string()).collect()
    }
    /// Modifier bits a host with this profile may switch on. The texts are in `game_design.json`.
    pub fn unlocked(&self) -> u8 {
        let has = |b: u32| self.badges & b != 0;
        (has(FOOLED | CHAPTER1) as u8) | (has(JAMMED) as u8) << 1 | (has(REGULAR) as u8) << 2 | (has(NIGHT3) as u8) << 3
    }
}

enum Cmd {
    Load(String, oneshot::Sender<Profile>),
    Add(String, Box<Profile>),
}

#[derive(Clone)]
pub struct Store(mpsc::Sender<Cmd>);

fn key(auth_id: &str) -> String {
    Sha256::digest(auth_id.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

fn load(db: &Connection, k: &str) -> rusqlite::Result<Profile> {
    let mut q = db.prepare_cached("SELECT matches, wins, kills, deaths, revives, jams, clips, best_night, playtime, badges FROM profiles WHERE id = ?1")?;
    let mut rows = q.query([k])?;
    let Some(r) = rows.next()? else { return Ok(Profile::default()) };
    let stats = Lifetime {
        matches: r.get(0)?,
        wins: r.get(1)?,
        kills: r.get(2)?,
        deaths: r.get(3)?,
        revives: r.get(4)?,
        jams: r.get(5)?,
        clips: r.get(6)?,
        best_night: r.get(7)?,
        playtime: r.get(8)?,
    };
    Ok(Profile { stats, badges: r.get(9)? })
}

fn save(db: &Connection, k: &str, p: &Profile) -> rusqlite::Result<()> {
    let s = &p.stats;
    db.prepare_cached("INSERT OR REPLACE INTO profiles VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)")?
        .execute(params![k, s.matches, s.wins, s.kills, s.deaths, s.revives, s.jams, s.clips, s.best_night, s.playtime, p.badges])?;
    Ok(())
}

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, matches INTEGER, wins INTEGER, kills INTEGER, deaths INTEGER, revives INTEGER,
             jams INTEGER, clips INTEGER, best_night INTEGER, playtime INTEGER, badges INTEGER) WITHOUT ROWID",
        )?;
        let (tx, rx) = mpsc::channel::<Cmd>();
        std::thread::Builder::new()
            .name("store".into())
            .spawn(move || {
                for c in rx {
                    let done = match c {
                        Cmd::Load(k, reply) => load(&db, &k).map(|p| drop(reply.send(p))),
                        Cmd::Add(k, m) => load(&db, &k).and_then(|mut p| {
                            p.add(&m);
                            save(&db, &k, &p)
                        }),
                    };
                    if let Err(e) = done {
                        tracing::error!("store: {e}");
                    }
                }
            })
            .expect("a thread for the store");
        Ok(Store(tx))
    }
    /// A new player, or a database in trouble, gives an empty profile.
    pub async fn load(&self, auth_id: &str) -> Profile {
        let (tx, rx) = oneshot::channel();
        let _ = self.0.send(Cmd::Load(key(auth_id), tx));
        rx.await.unwrap_or_default()
    }
    pub fn add(&self, auth_id: &str, m: Profile) {
        let _ = self.0.send(Cmd::Add(key(auth_id), Box::new(m)));
    }
}
