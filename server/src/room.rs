//! Rooms: membership, lobby, reconnection, signalling, and the 30 Hz task that drives `Sim`.
use std::net::IpAddr;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::ws::Utf8Bytes;
use tokio::sync::{mpsc, oneshot};
use tokio::time::MissedTickBehavior;

use crate::beacons;
use crate::enemies::haunt::Haunts;
use crate::perimeter::Perimeter;
use crate::scare::Scares;
use crate::voices;
use crate::arms;
use crate::blame;
use crate::highlights::Highlights;
use crate::memory;
use crate::cue;
use crate::companion::{self, Companions};
use crate::drone::Drone;
use crate::store::{self, Profile, Store};
use crate::watch::Watch;
use crate::tally::Tally;
use crate::auth::Identity;
use crate::build;
use crate::characters::CHARACTERS;
use crate::combat::{self, WEAPONS};
use crate::constants::*;
use crate::director::{self, Director};
use crate::enemies::EnemySystem;
use crate::maps;
use crate::protocol::*;
use crate::told::Told;
use crate::redline::Redline;
use crate::storm::Storm;
use crate::survival::{Survival, Turn};
use crate::sim::Sim;
use crate::story::{self, Story};
use crate::comedy::{self, Comedy};
use crate::signal::Signals;
use crate::uncanny::{self, Uncanny};
use crate::{collapse, locker, rails, senses, solo, tape, tools, toys, trip, tune, vehicle};
use crate::world::lobby_slot;

pub type Outbox = mpsc::Sender<Utf8Bytes>;
pub const OUTBOX_CAP: usize = 256;
const RETAIN_TICKS: u64 = 10 * 60 * TICK_HZ as u64;
/// This long into the next chapter, what came along on the boat gets off.
const STOWAWAY: f32 = 50.0;
const EMPTY_TICKS: u64 = 60 * TICK_HZ as u64;
/// A full, busy room costs about 6 % of a laptop core and 2 MB (client/qa/load.mjs), so CPU, not
/// memory, is the limit in a 1-CPU container. Override with MAX_ROOMS.
pub const DEFAULT_MAX_ROOMS: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JoinError {
    Blocked,
    NotFound,
    Full,
    ServerFull,
}

impl JoinError {
    pub fn code(self) -> &'static str {
        match self {
            JoinError::NotFound => "room_not_found",
            JoinError::Full => "room_full",
            JoinError::Blocked => "blocked",
            JoinError::ServerFull => "server_full",
        }
    }
    pub fn message(self) -> &'static str {
        match self {
            JoinError::NotFound => "No room with that code.",
            JoinError::Blocked => "The host does not want you in that room.",
            JoinError::Full => "That room already has six players.",
            JoinError::ServerFull => "The server is full. Try again in a minute.",
        }
    }
}

struct Conn {
    conn_id: u64,
    tx: Outbox,
}

pub struct Room {
    /// The last change on `/admin` its players were told of.
    tuned: u32,
    pub code: String,
    pub phase: Phase,
    pub sim: Sim,
    pub host: u32,
    pub mode: Mode,
    /// Active `MOD` bits.
    pub modifiers: u8,
    pub enemies: EnemySystem,
    pub director: Director,
    pub storm: Storm,
    pub survival: Survival,
    pub watch: Watch,
    pub redline: Redline,
    pub story: Story,
    /// Where a story match starts.
    pub story_map: MapId,
    pub dev_actions: bool,
    pub highlights: Highlights,
    pub tally: Tally,
    pub store: Option<Store>,
    pub profiles: HashMap<u32, Profile>,
    /// Wall ticks, counted in the lobby too (`sim.tick` only runs while playing).
    pub clock: u64,
    pub haunts: Haunts,
    scares: Scares,
    pub perimeter: Perimeter,
    beacons: Vec<BeaconSnap>,
    beacons_changed: bool,
    hides: Vec<HideSnap>,
    hides_changed: bool,
    /// What everybody knows of the players already.
    told: Told,
    /// What a client of Sector-9 predicts from, as last sent: (soldier, biter, burst, syringe), then the gunners.
    predicted: Vec<(u32, u32, bool, bool)>,
    /// Props that were awake in the last snapshot, a bit each.
    awake: u64,
    /// The fort as last sent (`Sim::layout`), and whether its wear is still owed to everybody.
    layout: u32,
    worn: bool,
    /// Login secrets the host has shut out, for as long as this room lives. Never sent, never written down.
    blocked: HashSet<String>,
    conns: HashMap<u32, Conn>,
    next_pid: u32,
    empty_since: Option<u64>,
    /// Seconds nobody has been standing.
    down_t: f32,
    /// Seconds left of the opening, and whether matches have one: bots and tests want to start at once.
    pub opening: f32,
    film: u8,
    pub films: bool,
    /// What the host has set up for a night in St. Jude.
    pub setup: NightSetup,
    setup_changed: bool,
    comedy: Comedy,
    uncanny: Uncanny,
    signals: Signals,
    /// Who came along on the last boat: people, who left something behind for the next chapter, and what was not one.
    pub saved: u32,
    pub stowaways: u32,
    /// Seconds until the next of those gets off.
    stow_t: f32,
    pub drone: Drone,
    pub companions: Companions,
    /// How many of them the room has asked for.
    bots: usize,
    /// Whose voice is strange until the end of the next match.
    badge: (u32, VoiceBadge),
}

impl Room {
    pub fn new(code: String, seed: u32, dev_actions: bool) -> Self {
        let data = Arc::new(maps::build(MapId::Camp, seed));
        Room {
            code,
            phase: Phase::Lobby,
            enemies: EnemySystem::new(&data),
            director: Director::default(),
            storm: Storm::default(),
            survival: Survival::default(),
            watch: Watch::default(),
            redline: Redline::default(),
            story: Story::default(),
            story_map: MapId::Camp,
            sim: Sim::new(data),
            host: 0,
            mode: Mode::Story1,
            modifiers: 0,
            dev_actions,
            highlights: Highlights::default(),
            tally: Tally::default(),
            store: None,
            profiles: HashMap::new(),
            clock: 0,
            tuned: tune::turn(),
            haunts: Haunts::default(),
            scares: Scares::default(),
            perimeter: Perimeter::default(),
            beacons: vec![],
            beacons_changed: false,
            hides: vec![],
            hides_changed: false,
            told: Told::default(),
            predicted: vec![],
            awake: 0,
            layout: 0,
            worn: false,
            blocked: HashSet::new(),
            conns: HashMap::new(),
            next_pid: 1,
            empty_since: Some(0),
            down_t: 0.0,
            opening: 0.0,
            film: 0,
            films: !dev_actions,
            setup: NightSetup::default(),
            setup_changed: false,
            comedy: Comedy::default(),
            uncanny: Uncanny::default(),
            signals: Signals::default(),
            saved: 0,
            stowaways: 0,
            stow_t: 0.0,
            drone: Drone::start(),
            companions: Companions::default(),
            bots: 0,
            badge: (0, VoiceBadge::None),
        }
    }

    pub fn connected(&self) -> usize {
        self.conns.len()
    }

    /// Joins, or silently rebinds a known `auth_id` to its retained PlayerState.
    pub fn join(&mut self, id: Identity, conn_id: u64, tx: Outbox) -> Result<u32, JoinError> {
        if self.blocked.contains(&id.auth_id) {
            return Err(JoinError::Blocked);
        }
        let pid = if let Some(p) = self.sim.players.iter_mut().find(|p| p.auth_id == id.auth_id) {
            p.connected = true;
            p.name = id.name;
            // A reloaded page restarts its sequence numbers.
            p.queue.clear();
            p.ack = 0;
            p.starved = 0;
            p.pid
        } else {
            if self.sim.players.len() >= MAX_PLAYERS {
                // People come first.
                let Some(bot) = self.sim.players.iter().rev().find(|p| p.bot).map(|p| p.pid) else { return Err(JoinError::Full) };
                self.dismiss(bot);
            }
            let (char_id, slot) = self.seat();
            let pid = self.next_pid;
            self.next_pid += 1;
            self.sim.add_player(pid, id.auth_id, id.name, char_id, slot, lobby_slot(slot));
            if self.phase == Phase::Playing {
                let i = self.sim.players.len() - 1;
                self.sim.respawn(i);
                tools::pockets(&mut self.sim.players[i]);
            }
            pid
        };
        if let Some(old) = self.conns.remove(&pid) {
            let _ = old.tx.try_send(ServerMsg::Error { code: "replaced", message: "You joined from another tab." }.json().into());
        }
        self.conns.insert(pid, Conn { conn_id, tx });
        self.send_world(pid);
        // Late joiners need sleeping props too.
        self.told.forget();
        self.send_to(pid, &ServerMsg::Snapshot(&self.snapshot(true)));
        self.empty_since = None;
        self.pick_host();
        Ok(pid)
    }

    /// A character and a place by the fire that nobody has.
    fn seat(&self) -> (u8, u8) {
        let players = &self.sim.players;
        let char_id = (0..MAX_PLAYERS as u8).find(|c| !players.iter().any(|p| p.char_id == *c)).unwrap_or(0);
        // Centre of the campfire semicircle first, so small squads stay in frame.
        let slot = [2, 3, 1, 4, 0, 5].into_iter().find(|s| !players.iter().any(|p| p.slot == *s)).unwrap_or(0);
        (char_id, slot)
    }

    /// As many companions as asked for, as long as nobody needs the place. None of them goes down into Sector-9.
    fn company(&mut self) {
        let want = if self.sector() { 0 } else { self.bots };
        let have: Vec<u32> = self.sim.players.iter().filter(|p| p.bot).map(|p| p.pid).collect();
        for pid in have.iter().skip(want) {
            self.dismiss(*pid);
        }
        for _ in have.len()..want {
            if self.sim.players.len() >= MAX_PLAYERS {
                break;
            }
            let (char_id, slot) = self.seat();
            let pid = self.next_pid;
            self.next_pid += 1;
            let names = &companion::NAMES;
            let first = self.sim.data.seed as usize;
            let name = (0..names.len()).map(|k| names[(first + k) % names.len()]).find(|n| !self.sim.players.iter().any(|p| p.name == *n)).unwrap_or(names[0]);
            // Not a login: no client can send a space.
            self.sim.add_player(pid, format!("bot {pid}"), name.into(), char_id, slot, lobby_slot(slot));
            self.sim.players.last_mut().unwrap().bot = true;
        }
    }

    fn dismiss(&mut self, pid: u32) {
        self.companions.minds.remove(&pid);
        self.sim.remove_player(pid);
    }

    /// The whole world, to one client. Private: it carries that player's `auth_id`.
    fn send_world(&mut self, pid: u32) {
        let Some(i) = self.sim.index(pid) else { return };
        let auth_id = self.sim.players[i].auth_id.clone();
        let arsenal = if self.sector() { crate::redline::arsenal() } else { WEAPONS };
        let init = ServerMsg::WorldInit(WorldInit {
            room_code: &self.code,
            auth_id: &auth_id,
            player_id: pid,
            seed: self.sim.data.seed,
            map_id: self.sim.data.map,
            mode: self.mode,
            heights: &self.sim.data.heights,
            grid_res: self.sim.data.grid,
            map_size: self.sim.data.size,
            trees: &self.sim.data.trees,
            rocks: &self.sim.data.rocks,
            solids: &self.sim.data.solids,
            landmarks: &self.sim.data.landmarks,
            breakables: &self.sim.data.breakables,
            interacts: &self.sim.data.interacts,
            indoors: &self.sim.data.indoors,
            perches: &self.sim.data.perches,
            zones: &self.sim.data.zones,
            pools: &self.sim.data.pools,
            rails: &self.sim.data.rails,
            cameras: &self.sim.data.cameras,
            weapons: &arsenal,
            characters: &CHARACTERS,
            dev_actions: self.dev_actions,
        });
        let text = init.json();
        if self.conns.get(&pid).is_some_and(|c| c.tx.try_send(text.into()).is_err()) {
            self.drop_conn(pid);
        }
        self.send_to(pid, &tune::told(self.sector()));
    }

    /// Ignores sockets that were already replaced by a newer connection.
    pub fn disconnect(&mut self, pid: u32, conn_id: u64) {
        if self.conns.get(&pid).is_none_or(|c| c.conn_id != conn_id) {
            return;
        }
        self.drop_conn(pid);
    }

    fn drop_conn(&mut self, pid: u32) {
        self.conns.remove(&pid);
        let now = self.clock;
        if let Some(i) = self.sim.index(pid) {
            let p = &mut self.sim.players[i];
            p.connected = false;
            p.disconnected_tick = now;
            p.ready = false;
            p.voice_level = 0;
            p.mic = false;
            p.queue.clear();
        }
        if self.conns.is_empty() {
            self.empty_since = Some(now);
        }
        self.pick_host();
    }

    fn pick_host(&mut self) {
        if !self.conns.contains_key(&self.host) {
            self.host = self.sim.players.iter().filter(|p| p.person()).map(|p| p.pid).min().unwrap_or(0);
        }
    }

    /// Only ever told to its owner.
    pub fn set_profile(&mut self, pid: u32, p: Profile) {
        let (badges, unlocked) = (p.badges(), p.unlocked());
        self.send_to(pid, &ServerMsg::Profile { stats: &p.stats, badges: &badges, unlocked });
        self.profiles.insert(pid, p);
    }

    /// Puts one player's part of this match into their profile. `end`: the match is over, and won or not.
    fn settle(&mut self, pid: u32, end: Option<bool>) {
        if self.sim.players.iter().any(|p| p.pid == pid && p.bot) {
            return;
        }
        let badge = match self.mode {
            Mode::Story1 => store::CHAPTER1,
            Mode::Story2 => store::CHAPTER2,
            _ => 0,
        };
        // A night counts once it has been lived through.
        let night = if self.mode == Mode::Survival { self.survival.night.saturating_sub(1) } else { 0 };
        let Some(m) = self.tally.take(pid, night, end.map(|w| (w, badge))) else { return };
        if let (Some(s), Some(i)) = (&self.store, self.sim.index(pid)) {
            s.add(&self.sim.players[i].auth_id, m.clone());
        }
        let mut p = self.profiles.remove(&pid).unwrap_or_default();
        p.add(&m);
        self.set_profile(pid, p);
    }

    /// The room closes with a match still running: what was done is still theirs.
    pub fn close(&mut self) {
        if self.phase == Phase::Playing {
            for pid in self.sim.players.iter().map(|p| p.pid).collect::<Vec<_>>() {
                self.settle(pid, None);
            }
        }
    }

    pub fn handle(&mut self, pid: u32, conn_id: u64, msg: ClientMsg) {
        if self.conns.get(&pid).is_none_or(|c| c.conn_id != conn_id) {
            return;
        }
        let Some(i) = self.sim.index(pid) else { return };
        let lobby = self.phase == Phase::Lobby;
        match msg {
            ClientMsg::JoinRoom { .. } => {}
            ClientMsg::LobbySelectChar { char_id } => {
                let valid = (char_id as usize) < CHARACTERS.len();
                if lobby && valid && !self.sim.players.iter().any(|p| p.char_id == char_id && !p.bot) {
                    let mine = std::mem::replace(&mut self.sim.players[i].char_id, char_id);
                    // A companion wears what is left.
                    if let Some(b) = self.sim.players.iter_mut().find(|p| p.bot && p.char_id == char_id) {
                        b.char_id = mine;
                    }
                }
            }
            ClientMsg::LobbyToggleReady => {
                if lobby {
                    self.sim.players[i].ready ^= true;
                }
            }
            // The room belongs to everybody in it. Only showing somebody the door is the host's.
            ClientMsg::LobbyStartMatch => {
                if lobby {
                    self.start_match();
                }
            }
            ClientMsg::LobbySetMode { mode } => {
                if lobby {
                    self.mode = mode;
                }
            }
            ClientMsg::LobbySetModifiers { mask } => {
                if lobby {
                    self.modifiers = mask & (MOD_VOICES | MOD_JAMS | MOD_RUDE | MOD_STORM);
                }
            }
            ClientMsg::LobbyBots { n } => {
                if lobby {
                    self.bots = (n as usize).min(MAX_BOTS);
                    self.company();
                }
            }
            ClientMsg::Drone { open } => {
                if !lobby {
                    self.drone.watch(pid, open);
                }
            }
            ClientMsg::RedlineRifle { burst, laser } => {
                if !lobby {
                    self.redline.rifle(&mut self.sim, i, burst, laser);
                }
            }
            ClientMsg::MicState { on } => {
                let p = &mut self.sim.players[i];
                p.mic = on;
                if !on {
                    p.voice_level = 0;
                }
            }
            ClientMsg::NoMic { on } => {
                self.sim.players[i].no_mic = on;
            }
            ClientMsg::Radio { on } => self.sim.players[i].radio_off = !on,
            ClientMsg::Cctv { a, b } => self.sim.players[i].cctv = [a.min(16), b.min(16)],
            ClientMsg::MapClosed => self.scares.map_closed(pid),
            ClientMsg::LampPing { target } => {
                if !lobby {
                    voices::lamp_ping(&mut self.sim, i, target);
                }
            }
            ClientMsg::Floodlight { cam } => {
                // Only from the desk: whoever is there watches a pair of screens.
                let p = &self.sim.players[i];
                let desk = self.sim.data.interacts.iter().any(|t| t.kind == InteractKind::Console && (rapier3d::prelude::Vector::from(t.p) - p.eye()).length() < 3.5);
                if !lobby && p.alive() && desk {
                    self.perimeter.flood(&mut self.sim, cam);
                }
            }
            ClientMsg::NightSetup { custom, levels, quick } => {
                if lobby {
                    self.setup = NightSetup { custom, levels: levels.map(|l| l.min(20)), quick };
                    self.setup_changed = true;
                }
            }
            _ if lobby && matches!(msg, ClientMsg::Excuse { .. } | ClientMsg::Overtime { .. } | ClientMsg::LensWipe | ClientMsg::Chalk { .. } | ClientMsg::Tripwire { .. } | ClientMsg::TapeRecord { .. } | ClientMsg::TapeThrow { .. }) => {}
            ClientMsg::Excuse { pick } => self.comedy.settle(&mut self.sim, pid, pick),
            ClientMsg::Overtime { stay } => self.watch.shift.stay(pid, stay),
            ClientMsg::LensWipe => uncanny::wipe(&mut self.sim, i),
            ClientMsg::Chalk { p, glyph, .. } => drop(tools::chalk(&mut self.sim, i, p.into(), glyph)),
            ClientMsg::Tripwire { a, b } => drop(tools::string(&mut self.sim, i, a.into(), b.into())),
            ClientMsg::TapeRecord { on } => tools::record(&mut self.sim, i, on),
            ClientMsg::TapeThrow { ms } => drop(tools::toss(&mut self.sim, i, ms)),
            ClientMsg::HostMod { id, block } => {
                if pid == self.host && id != pid {
                    self.show_out(id, block);
                }
            }
            ClientMsg::ClipCaptured { .. } => {
                if !lobby {
                    self.tally.clip(pid);
                }
            }
            ClientMsg::Build { kind, p, yaw } => {
                if !lobby && self.mode == Mode::Survival {
                    let _ = build::place(&mut self.sim, i, kind, p, yaw);
                }
            }
            ClientMsg::Demolish { id } => {
                if !lobby {
                    build::demolish(&mut self.sim, i, id);
                }
            }
            ClientMsg::InputFrame(f) => {
                // Nobody walks out of the film. They may look around, and talk.
                let f = if self.opening > 0.0 { InputFrame { seq: f.seq, yaw: f.yaw, pitch: f.pitch, flashlight: f.flashlight, weapon_slot: f.weapon_slot, ..Default::default() } } else { f };
                let p = &mut self.sim.players[i];
                let newest = p.queue.back().map_or(p.ack, |q| q.seq);
                if !lobby && f.seq > newest {
                    p.queue.push_back(f.sanitize());
                }
            }
            ClientMsg::VoiceLevel { level } => {
                self.sim.players[i].voice_level = level;
                if !lobby {
                    voices::speak(&mut self.sim, i);
                }
            }
            ClientMsg::RtcSignal { to_id, kind, payload } => {
                if to_id != pid && kind.len() <= 32 {
                    self.send_to(to_id, &ServerMsg::RtcSignal { from_id: pid, kind: &kind, payload: &payload });
                }
            }
            ClientMsg::DevAction { kind } => {
                // The dead may still ask for the things that end their wait.
                let global = matches!(kind.as_str(), "stage_clear" | "dawn" | "skip" | "end" | "clear_enemies" | "calm" | "horde");
                if self.dev_actions && !lobby && (global || self.sim.players[i].alive()) {
                    self.dev_action(i, &kind);
                }
            }
        }
    }

    /// The host has had enough of somebody. Blocked: until the room closes.
    fn show_out(&mut self, pid: u32, block: bool) {
        let Some(i) = self.sim.index(pid) else { return };
        if block {
            self.blocked.insert(self.sim.players[i].auth_id.clone());
        }
        if self.sim.players[i].bot {
            self.bots = self.bots.saturating_sub(1);
            return self.dismiss(pid);
        }
        self.settle(pid, None);
        if let Some(c) = self.conns.remove(&pid) {
            let (code, message) = if block { ("blocked", "The host has blocked you from this room.") } else { ("kicked", "The host has asked you to leave.") };
            let _ = c.tx.try_send(ServerMsg::Error { code, message }.json().into());
        }
        self.profiles.remove(&pid);
        self.sim.remove_player(pid);
    }

    /// Dev action: rings of everything there is to build, up to the limit. Called again, it fills the gaps.
    fn fort(&mut self, i: usize) {
        use BuildKind::*;
        if self.mode != Mode::Survival {
            return;
        }
        let (pos, scrap) = (self.sim.players[i].m.pos, self.sim.players[i].scrap);
        for (ring, r) in [6.5f32, 9.5, 12.5, 15.5].into_iter().enumerate() {
            let n = (std::f32::consts::TAU * r / 2.9) as usize;
            for k in 0..n {
                let a = k as f32 / n as f32 * std::f32::consts::TAU;
                let kind = [[Barricade, Bench, Barricade, Platform], [Barricade, Barricade, Spikes, Barricade], [Barricade, Floodlight, Barricade, Spikes], [Barricade, Barricade, Barricade, Spikes]][ring][k % 4];
                let at = [a.sin() * r, 0.0, a.cos() * r];
                // Inside the ring, in reach, and out of the way.
                self.sim.players[i].m.pos = rapier3d::prelude::Vector::new(a.sin() * (r - 3.4), 0.0, a.cos() * (r - 3.4));
                self.sim.players[i].scrap = 99;
                let _ = build::place(&mut self.sim, i, kind, at, a);
            }
        }
        (self.sim.players[i].m.pos, self.sim.players[i].scrap) = (pos, scrap);
    }

    fn scare(&mut self, target: u32, what: &'static str) {
        let side = if self.sim.tick.is_multiple_of(2) { 1 } else { -1 };
        self.sim.events.push(GameEvent::Scare { target, what, side });
    }

    fn dev_action(&mut self, i: usize, kind: &str) {
        use rapier3d::prelude::Vector;
        let sector = self.sector();
        let p = &mut self.sim.players[i];
        let pid = p.pid;
        let back = combat::aim_dir(p.m.yaw, 0.0) * -5.0 + Vector::Y * 4.0;
        match kind {
            "ammo" => p.refill(),
            "ragdoll" => {
                let at = p.center();
                self.sim.events.push(GameEvent::HitImpulse { target: pid, by: pid, weapon: 0, dmg: 0.0, p: at.into(), impulse: back.into(), ragdoll: true });
                combat::sever_random(&mut self.sim, i, back);
            }
            "down" => combat::down(&mut self.sim, i, pid, back),
            "heal" => {
                p.hp = MAX_HP;
                p.limb_mask = 0;
                p.lens = 0.0;
            }
            "hit" => {
                let at = p.center();
                combat::damage(&mut self.sim, i, 0, 0, 25.0, at, back, 2.0, 0.0);
            }
            "end" => self.end_match(false),
            "die" => {
                combat::down(&mut self.sim, i, 0, back);
                self.sim.players[i].bleedout = 0.0;
            }
            "stage_clear" => {
                self.story.skip(&mut self.sim);
                self.stage_clear();
            }
            "dawn" => self.dawn(),
            "calm" => (self.director.on, self.storm.on, self.redline.calm) = (false, false, true),
            "clear_enemies" => {
                self.enemies.clear();
                self.redline.list.clear();
            }
            "horde" if sector => self.redline.dev(&mut self.sim, i, "full"),
            "jam" | "unjam" => {
                let p = &mut self.sim.players[i];
                (p.weapon, p.jammed, p.clear_t) = (1, kind == "jam", 0.0);
            }
            "console" | "locker" => {
                let want = if kind == "locker" { InteractKind::Locker } else { InteractKind::Console };
                let at = self.sim.players[i].m.pos;
                let near = |t: &crate::protocol::InteractInit| (t.p[0] - at.x).hypot(t.p[2] - at.z);
                let Some(t) = self.sim.data.interacts.iter().filter(|t| t.kind == want).min_by(|a, b| near(a).total_cmp(&near(b))) else { return };
                let (x, z) = (t.p[0] + t.yaw.sin() * 0.9, t.p[2] + t.yaw.cos() * 0.9);
                let pose = ([x, self.sim.data.height_at(x, z) + 0.03, z], t.yaw + std::f32::consts::PI);
                self.sim.teleport(i, pose);
            }
            "duck" | "doorway" | "wall" => {
                let duck = self.sim.data.interacts.iter().find(|t| t.kind == InteractKind::Duck).map(|t| t.p);
                let (x, z, yaw) = match (kind, duck) { ("duck", Some(p)) => (p[0], p[2], 0.0), ("wall", _) => (28.0, -1.0, std::f32::consts::PI), _ => (24.5, 1.2, 0.0) };
                let y = self.sim.data.height_at(x, z) + 0.03;
                self.sim.teleport(i, ([x, y, z], yaw));
            }
            "frost" => {
                p.frost = 1.0;
                self.sim.events.push(GameEvent::LensBreath { target: pid, wiped: false, face: false });
            }
            "carried" => {
                let (at, dir) = (p.m.pos + combat::aim_dir(p.m.yaw, 0.0) * 4.0, combat::aim_dir(p.m.yaw + std::f32::consts::FRAC_PI_2, 0.0) * 2.2);
                self.sim.events.push(GameEvent::WindowCarry { target: pid, from: (at - dir).into(), to: (at + dir).into(), seconds: 3.0 });
            }
            "tape" => p.tape = 1,
            // CS19: jaws under these feet, and an echo as soon as there is something to play.
            "trap" => {
                let at = p.m.pos;
                self.sim.next_trap += 1;
                self.sim.traps.push(toys::Trap { id: self.sim.next_trap, pos: at, yaw: 0.0, set: true, by: 0 });
                self.sim.traps_changed = true;
            }
            "echo" => self.sim.tape.due(),
            "hold_door" => self.sim.hold.due = true,
            "bed" => self.watch.shift.bed_next = 0.0,
            "friendly" => {
                if let Some(by) = self.sim.players.iter().map(|o| o.pid).find(|&o| o != pid) {
                    combat::damage(&mut self.sim, i, by, 1, 900.0, Vector::ZERO, back, 0.0, 0.0);
                }
            }
            _ if kind.starts_with("hour_") => {
                if let Ok(h) = kind[5..].parse::<f32>() {
                    self.watch.left = self.watch.length * (1.0 - h.clamp(0.0, 6.0) / 6.0);
                }
            }
            "smash_pole" => self.perimeter.smash(&mut self.sim, 0),
            "blackout" => self.director.blackout(&mut self.sim),
            "storm" => self.storm.peak(),
            "drop" => {
                let p = &mut self.sim.players[i];
                p.reserve = [0; 4];
                let to = p.m.pos + combat::aim_dir(p.m.yaw, 0.0) * 4.0;
                let at = Vector::new(to.x, self.sim.data.height_at(to.x, to.z), to.z);
                director::leave(&mut self.sim, at, director::Loot::Ammo);
            }
            "map_camp" => self.start_on(MapId::Camp),
            "map_pinefall" => self.start_on(MapId::Pinefall),
            "map_site09" => self.start_on(MapId::Site09),
            "map_flat" => self.start_on(MapId::Flat),
            "map_endless" => {
                self.mode = Mode::Survival;
                self.start_on(MapId::Endless);
            }
            "map_redline" => {
                self.mode = Mode::ZombiesRedline;
                self.start_on(MapId::RedlineSector9);
            }
            _ if kind.starts_with("rl_") => self.redline.dev(&mut self.sim, i, &kind[3..]),
            "map_watch" | "map_lockdown" => {
                self.mode = if kind == "map_watch" { Mode::Watch } else { Mode::Lockdown };
                self.start_on(MapId::StJude);
            }
            "watch_keys" => self.watch.sabotage(&mut self.sim, TaskKind::Keys),
            "watch_fuse" => self.watch.sabotage(&mut self.sim, TaskKind::Fuse),
            "watch_drum" => self.watch.sabotage(&mut self.sim, TaskKind::Drum),
            "watch_code" => self.watch.sabotage(&mut self.sim, TaskKind::Code),
            "watch_dark" => self.watch.blackout(&mut self.sim),
            "watch_breach" => self.watch.break_in(&mut self.sim, &mut self.enemies, 0),
            "watch_vent" => self.watch.break_in(&mut self.sim, &mut self.enemies, 1),
            "watch_ring" => self.watch.ring_t = 0.0,
            "watch_crank" => self.watch.borrow_t = 0.0,
            "watch_three" => self.watch.left = self.watch.length * 0.5 + 0.1,
            "watch_open" => (self.watch.left, self.watch.done) = (0.0, 3),
            "legless" => p.limb_mask |= 1 << 8,
            "scrap" => p.scrap = p.scrap.saturating_add(50),
            "unlock" => {
                let p = Profile { badges: u32::MAX >> (32 - store::BADGES.len()), ..self.profiles.get(&pid).cloned().unwrap_or_default() };
                self.set_profile(pid, p);
            }
            "skip" => (self.survival.left, self.watch.left) = (0.0, 0.0),
            // The state of the hill on a late night, without playing the ones before it.
            _ if kind.starts_with("night_") => self.survival.night = kind[6..].parse().unwrap_or(1),
            "fort" => self.fort(i),
            "strike" => self.storm.strike(&mut self.sim),
            "thunder" => self.sim.mask_t = THUNDER_MASK_SEC,
            "horde" => {
                use EnemyKind::*;
                for n in 0..MAX_ENEMIES {
                    let a = n as f32 * 2.399;
                    let (kind, r) = ([Crawler, Shrieker, Lurker, Crawler, Mimic, Shrieker, Brute][n % 7], 14.0 + n as f32 * 0.7);
                    let at = Vector::new(a.sin() * r, 0.0, a.cos() * r);
                    if let Some(id) = self.enemies.spawn(&self.sim, kind, at) {
                        self.enemies.hunt(&self.sim, id, pid, 20.0);
                    }
                }
            }
            "extra" => drop(self.enemies.spawn_extra(&self.sim, pid)),
            "hush" => self.director.dread.force(&mut self.sim, pid, 6.0),
            "perch" => drop(self.enemies.perch_near(&self.sim, EnemyKind::Lurker, self.sim.players[i].m.pos)),
            "peek" => {
                let at = self.sim.players[i].m.pos + combat::aim_dir(self.sim.players[i].m.yaw, 0.0) * 14.0;
                if let Some(id) = self.enemies.spawn(&self.sim, EnemyKind::Lurker, at) {
                    self.enemies.scent(&self.sim, id, pid);
                }
            }
            "mule" => {
                let m = &self.sim.players[i].m;
                let (at, yaw) = (m.pos + combat::aim_dir(m.yaw, 0.0) * 4.0, m.yaw + std::f32::consts::FRAC_PI_2);
                while self.sim.carts.len() > 2 {
                    let old = self.sim.carts[0].id;
                    vehicle::remove(&mut self.sim, old);
                }
                vehicle::spawn(&mut self.sim, at, yaw);
            }
            "scare_twig" => self.scare(pid, "twig"),
            "scare_breath" => self.scare(pid, "breath"),
            "scare_knock" => self.scare(pid, "knock"),
            "scare_whisper" => self.scare(pid, "whisper"),
            "scare_steps" => self.scare(pid, "steps"),
            "feed_cut" => {
                self.enemies.rest_camera(pid);
                self.enemies.force_cut(&mut self.sim, i);
            }
            _ if kind.starts_with("tour_") => {
                let stop = kind[5..].parse().ok().and_then(|n: usize| match self.sim.data.map {
                    MapId::Site09 => maps::site09::TOUR.get(n),
                    MapId::Pinefall => maps::pinefall::TOUR.get(n),
                    MapId::Endless => maps::endless::TOUR.get(n),
                    MapId::StJude => maps::st_jude::TOUR.get(n),
                    _ => None,
                });
                if let Some(&[x, z, yaw]) = stop {
                    let y = self.sim.data.height_at(x, z) + 0.03;
                    self.sim.teleport(i, ([x, y, z], yaw));
                }
            }
            _ => {
                // cue_<archetype>: the scare itself, right now.
                if let Some(a) = kind.strip_prefix("cue_").and_then(|k| serde_json::from_value(k.into()).ok()) {
                    crate::scare::send(&mut self.sim, pid, a, crate::protocol::ScareWindow::QuietDrift);
                    return;
                }
                // spawn_<kind>: 12 m ahead of the caller.
                let Some(kind) = kind.strip_prefix("spawn_").and_then(|k| serde_json::from_value(k.into()).ok()) else { return };
                let at = self.sim.players[i].m.pos + combat::aim_dir(self.sim.players[i].m.yaw, 0.0) * 12.0;
                self.enemies.spawn(&self.sim, kind, at);
            }
        }
    }

    /// Everyone gets the world again: it may be another map, and its props are back in place.
    fn send_world_to_all(&mut self) {
        let pids: Vec<u32> = self.conns.keys().copied().collect();
        for pid in pids {
            self.send_world(pid);
        }
        self.told.forget();
        self.broadcast(&ServerMsg::Snapshot(&self.snapshot(true)));
    }

    /// The only way out of a match. The room, its people and its code stay; everything else resets.
    pub fn end_match(&mut self, won: bool) {
        if self.phase != Phase::Playing {
            return;
        }
        self.flush_events();
        let (totals, awards) = (self.tally.totals(), self.tally.awards());
        let elapsed = self.sim.tick as f32 * DT;
        let bill = self.comedy.bill();
        let story = matches!(self.mode, Mode::Story1 | Mode::Story2);
        let aboard = if won && story { self.enemies.aboard(&self.sim) } else { vec![] };
        if story {
            self.saved = aboard.iter().filter(|a| a.real).count() as u32;
            self.stowaways = aboard.len() as u32 - self.saved;
        }
        self.badge = self.comedy.badge(&mut self.sim);
        self.broadcast(&ServerMsg::MatchEnd { won, mode: self.mode, elapsed, night: self.survival.night, awards: &awards, totals: &totals, bill: &bill, badge: self.badge.0, voice: self.badge.1, aboard: &aboard, redline: self.sector().then(|| self.redline.end()) });
        self.phase = Phase::Lobby;
        self.opening = 0.0;
        for pid in self.sim.players.iter().map(|p| p.pid).collect::<Vec<_>>() {
            self.settle(pid, Some(won));
        }
        // The way out of Pinefall leads to the dam: the next chapter is already chosen.
        if won && self.mode == Mode::Story1 && self.story_map == MapId::Pinefall {
            self.mode = Mode::Story2;
        }
        self.fresh();
        self.down_t = 0.0;
        self.load(MapId::Camp);
        self.sim.reset();
        self.company();
        self.send_world_to_all();
    }

    /// Swaps the map under the squad. The caller resets the sim and sends the new world.
    fn load(&mut self, map: MapId) {
        if self.sim.data.map != map {
            self.sim.data = Arc::new(maps::build(map, self.sim.data.seed));
            self.enemies.remap(&self.sim.data);
        }
    }

    /// One frame per tick, however much happened: a full outbox drops the player.
    fn flush_events(&mut self) {
        let list = std::mem::take(&mut self.sim.events);
        if !list.is_empty() {
            self.broadcast(&ServerMsg::Events { list: &list });
        }
        let cues = std::mem::take(&mut self.sim.cues);
        if !cues.is_empty() {
            self.publish(cue::pack(&cues));
        }
    }

    pub fn start_match(&mut self) {
        self.company();
        self.tally = Tally::default();
        // Before `start_on`: it sends the first snapshot of the match, and the client chooses film or no film by that one.
        if self.films && !self.sector() {
            (self.opening, self.film) = (OPENING_SEC, (self.sim.rng.next_u64() % FILMS) as u8);
        }
        self.start_on(if self.night_shift() { MapId::StJude } else if self.mode == Mode::ZombiesRedline { MapId::RedlineSector9 } else if self.mode == Mode::Survival { MapId::Endless } else if self.mode == Mode::Story2 { MapId::Site09 } else { self.story_map });
    }

    fn night_shift(&self) -> bool {
        matches!(self.mode, Mode::Watch | Mode::Lockdown)
    }

    fn sector(&self) -> bool {
        self.mode == Mode::ZombiesRedline
    }

    /// Everyone fresh at the spawn points of this map. Also how a running match changes maps.
    pub fn start_on(&mut self, map: MapId) {
        self.phase = Phase::Playing;
        self.load(map);
        self.fresh();
        self.down_t = 0.0;
        self.sim.reset();
        self.sim.mods = self.modifiers;
        let custom = self.night_shift() && self.setup.custom;
        if custom {
            self.sim.levels = self.setup.levels;
        }
        solo::measure(&mut self.sim);
        self.measured();
        self.haunts = Haunts::choose(&mut self.sim, custom);
        // It lives off noise, and a night at the fire is nothing but gunfire: it belongs to the quiet chapters.
        self.haunts.widow &= self.mode != Mode::Survival;
        self.scares = Scares::default();
        self.perimeter = Perimeter::start(&self.sim);
        (self.drone, self.companions) = (Drone::start(), Companions::default());
        (self.beacons, self.hides) = (vec![], vec![]);
        for i in 0..self.sim.players.len() {
            self.sim.respawn(i);
            let p = &mut self.sim.players[i];
            p.badge = if p.pid == self.badge.0 { self.badge.1 } else { VoiceBadge::None };
        }
        solo::grant(&mut self.sim);
        tools::start(&mut self.sim);
        self.comedy = Comedy::start(&mut self.sim);
        self.uncanny = Uncanny::start(&mut self.sim);
        self.signals = Signals::default();
        self.stow_t = STOWAWAY;
        if matches!(self.mode, Mode::Story1 | Mode::Story2) {
            for _ in 0..std::mem::take(&mut self.saved) {
                director::thanks(&mut self.sim);
            }
        }
        if self.mode == Mode::Survival {
            self.survival.start(&mut self.sim);
        } else if self.sector() {
            self.redline.start(&mut self.sim);
        } else if self.night_shift() {
            self.watch.start(&mut self.sim, self.mode == Mode::Lockdown, self.setup.quick);
        } else {
            self.story.start(&mut self.sim);
        }
        arms::stock(&mut self.sim);
        self.highlights.reset();
        // The first snapshot has everything: where to go, too.
        self.point();
        self.send_world_to_all();
    }

    /// What depends on how many they are, wherever they are.
    fn measured(&mut self) {
        let base = if self.night_shift() { crate::watch::DEFIB } else { REVIVE_HOLD_SEC };
        if self.sector() {
            let hold = crate::redline::scale(self.sim.scaling.players as usize).revive;
            self.sim.revive_sec = if hold > 0.0 { hold } else { REVIVE_HOLD_SEC };
            return;
        }
        let quick = self.sim.scaling.revive_time;
        self.sim.revive_sec = if quick > 0.0 { base.min(quick) } else { base };
    }

    /// New stage or match: no monsters, a rested director, and the weather from the start.
    fn fresh(&mut self) {
        self.enemies.reset();
        self.director.reset();
        self.storm.reset();
    }

    /// Puts everyone who is dead or down back on their feet at the camp: whole, and with starter ammo.
    fn raise(&mut self, what: &'static str) {
        self.sim.events.push(GameEvent::Stage { what });
        solo::grant(&mut self.sim);
        for i in 0..self.sim.players.len() {
            if !self.sim.players[i].alive() {
                self.sim.respawn(i);
                self.sim.events.push(GameEvent::PlayerRespawned { target: self.sim.players[i].pid });
            }
        }
        self.down_t = 0.0;
    }

    /// Story: the only thing that brings the dead back. The stage machine calls it from CS08 on.
    pub fn stage_clear(&mut self) {
        self.raise("clear");
    }

    /// Survival: morning brings everyone back. The night cycle calls it from CS06 on.
    pub fn dawn(&mut self) {
        self.raise("dawn");
    }

    /// Nobody is standing. A companion alone does not carry on, but it may still reach somebody who is only down. Story starts the stage again, survival ends the run.
    fn check_wipe(&mut self) {
        let helped = self.sim.players.iter().any(|p| p.bot && p.alive()) && self.sim.players.iter().any(|p| p.person() && p.downed && !p.dead);
        let mut here = (0..self.sim.players.len()).filter(|&i| self.sim.players[i].person()).peekable();
        if helped || here.peek().is_none() || here.any(|i| self.sim.players[i].alive() || solo::hopes(&self.sim, i)) {
            self.down_t = 0.0;
            return;
        }
        self.down_t += DT;
        if self.down_t < WIPE_SEC {
            return;
        }
        if self.mode == Mode::Survival || self.sector() || self.night_shift() {
            return self.end_match(self.mode == Mode::Survival && self.survival.won());
        }
        self.fresh();
        self.story.restart(&mut self.sim);
        self.haunts.again();
        self.sim.projectiles.clear();
        self.sim.targets.clear();
        self.raise("restart");
    }

    /// One 30 Hz step. Returns false when the room should close.
    pub fn tick(&mut self) -> bool {
        self.clock += 1;
        let now = self.clock;
        if self.tuned != tune::turn() {
            self.tuned = tune::turn();
            self.broadcast(&tune::told(self.sector()));
        }
        let expired: Vec<u32> =
            self.sim.players.iter().filter(|p| !p.connected && now - p.disconnected_tick > RETAIN_TICKS).map(|p| p.pid).collect();
        for pid in expired {
            self.settle(pid, None);
            self.profiles.remove(&pid);
            self.sim.remove_player(pid);
        }
        if self.empty_since.is_some_and(|t| now - t > EMPTY_TICKS) {
            return false;
        }
        if self.conns.is_empty() {
            return true;
        }
        if self.phase == Phase::Playing && self.opening > 0.0 {
            // Nothing hunts, no clock runs, and it cannot be skipped.
            self.opening = (self.opening - DT).max(0.0);
            self.sim.step(DT);
        } else if self.phase == Phase::Playing {
            if solo::measure(&mut self.sim) {
                self.measured();
            }
            self.accompany();
            self.sim.step(DT);
            if self.sector() {
                self.redline.hits(&mut self.sim);
            }
            self.enemies.tick(&mut self.sim, DT);
            if self.sector() {
                self.redline.tick(&mut self.sim, &mut self.enemies.nav, DT);
            }
            crate::throw::choke(&mut self.sim, &self.enemies, DT);
            toys::step(&mut self.sim, &mut self.enemies, DT);
            tape::step(&mut self.sim, &self.enemies, DT);
            if Drone::flies(self.sim.data.map) {
                self.drone.tick(&mut self.sim, &self.enemies, DT);
            }
            rails::step(&mut self.sim, &self.enemies, DT);
            collapse::step(&mut self.sim, &self.enemies, DT);
            locker::step(&mut self.sim, &self.enemies);
            build::step(&mut self.sim, DT);
            if self.mode == Mode::Survival {
                self.director.score(&mut self.sim, &self.enemies, self.survival.mood(), self.survival.dark, DT);
                match self.survival.tick(&mut self.sim, &mut self.enemies, DT) {
                    Some(Turn::Dawn) => {
                        self.dawn();
                        // Six nights lived: the hill is done. Whoever stays for a seventh does so in the lobby's memory.
                        if self.survival.won() {
                            self.end_match(true);
                            return true;
                        }
                    }
                    _ => {}
                }
            } else if self.sector() {
                // Its own rhythm: nothing else comes here.
            } else if self.night_shift() {
                self.director.score(&mut self.sim, &self.enemies, self.watch.mood(), true, DT);
                if self.watch.tick(&mut self.sim, &mut self.enemies, DT).is_some() {
                    self.tally.overtime = self.watch.shift.overtime;
                    self.end_match(true);
                    return true;
                }
                if self.watch.shift.overtime && self.haunts.pool.len() < 6 {
                    self.haunts.everybody();
                }
            } else {
                self.director.tick(&mut self.sim, &mut self.enemies, self.story.intensity(), DT);
                match self.story.tick(&mut self.sim, &mut self.enemies, DT) {
                    Some(story::Turn::Clear) => self.stage_clear(),
                    Some(story::Turn::Won) => {
                        self.end_match(true);
                        return true;
                    }
                    None => {}
                }
            }
            if self.director.on && !self.sector() {
                let dark = self.mode != Mode::Survival || self.survival.dark;
                self.haunts.tick(&mut self.sim, &mut self.enemies, dark, DT);
                // In a night made to measure the scares go by its average. Whoever stays in the woods does not count.
                let of: Vec<f32> = crate::design::DESIGN.archetypes.iter().filter(|(_, d)| !d.woods).map(|(a, _)| self.sim.levels[*a as usize] as f32).collect();
                let keen = of.iter().sum::<f32>() / (10.0 * of.len() as f32);
                self.scares.tick(&mut self.sim, &self.enemies, &self.haunts.pool, keen, DT);
            }
            let haunted = self.director.on && !self.sector();
            self.uncanny.tick(&mut self.sim, &mut self.enemies, haunted, DT);
            if self.stowaways > 0 && haunted && !self.night_shift() && self.mode != Mode::Survival {
                self.stow_t -= DT;
                if self.stow_t <= 0.0 {
                    let off = self.enemies.disembark(&mut self.sim);
                    self.stowaways -= off as u32;
                    self.stow_t = if off { STOWAWAY * 2.0 } else { 3.0 };
                }
            }
            self.signals.tick(&mut self.sim, &mut self.enemies, haunted, DT);
            tools::watch(&mut self.sim, &self.enemies, DT);
            self.perimeter.tick(&mut self.sim, &self.enemies, &self.redline.list, DT);
            self.point();
            self.storm.tick(&mut self.sim, &mut self.enemies, DT);
            director::drops(&mut self.sim, DT);
            trip::watch(&mut self.sim, |id| self.enemies.get(id).map(|e| e.pos), DT);
            memory::step(&mut self.sim, &mut self.director);
            blame::watch(&mut self.sim);
            if self.comedy.tick(&mut self.sim, DT) && self.night_shift() && !self.watch.out {
                self.watch.power = (self.watch.power + comedy::POWER).min(100.0);
            }
            self.highlights.tick(&mut self.sim, now);
            self.tally.tick(&self.sim);
            self.check_wipe();
        }
        self.flush_events();
        // What is owed for wear goes out on the second. A bench mends without saying so: with one standing, the same.
        self.sim.structures_changed |= now.is_multiple_of(TICK_HZ as u64) && (self.worn || self.sim.structures.iter().any(|s| s.kind == BuildKind::Bench));
        let mut snap = self.snapshot(false);
        self.thin(&mut snap);
        let text = self.told.json(snap);
        self.publish(text.into());
        self.sim.drops_changed = false;
        self.sim.breakables_changed = false;
        self.sim.structures_changed = false;
        self.sim.used_changed = false;
        self.sim.traps_changed = false;
        (self.sim.kit.marks_changed, self.sim.kit.wires_changed) = (false, false);
        (self.beacons_changed, self.hides_changed, self.setup_changed) = (false, false, false);
        true
    }

    /// What the companions make out, and what they do about it. They look around one after the other, six times a second each.
    fn accompany(&mut self) {
        let turn: Vec<usize> = (0..self.sim.players.len()).filter(|&i| self.sim.players[i].bot && (self.sim.tick + self.sim.players[i].pid as u64 * 2).is_multiple_of(5)).collect();
        if !self.sim.players.iter().any(|p| p.bot) {
            return;
        }
        let seen = turn.into_iter().map(|i| (self.sim.players[i].pid, senses::scan(&mut self.sim, &self.enemies, i))).collect();
        let stage = if self.mode == Mode::Survival { if self.survival.dark { "night" } else { "day" }.to_owned() } else if self.night_shift() { "watch".into() } else { self.story.snap().stage };
        self.companions.tick(&mut self.sim, &mut self.enemies.nav, &seen, &self.beacons, &stage, DT);
    }

    /// Takes out of the snapshot for everybody what they all have already. Never out of the one for a newcomer.
    fn thin(&mut self, s: &mut Snapshot) {
        // A roll that is over leaves its speed behind, and nobody reads it.
        s.players.iter_mut().filter(|p| p.roll_t <= 0.0).for_each(|p| p.roll_v = [0.0; 2]);
        // Thirty-five scratch at a fort all the time: what is built or falls goes at once, the wear once a second. `StructureHit` tells each blow.
        if s.structures.is_some() {
            self.worn = self.layout == self.sim.layout && !self.clock.is_multiple_of(TICK_HZ as u64);
            self.layout = self.sim.layout;
            if self.worn {
                s.structures = None;
            }
        }
        // Sector-9 at 10 Hz, but at once when burst fire or being pinned hangs on it.
        if let Some(r) = &s.match_.redline {
            let now = || r.squad.iter().map(|q| (q.id, q.biter, q.burst, q.syringe)).chain(r.mgs.iter().map(|m| (m.operator, 0, false, false)));
            if !now().eq(self.predicted.iter().copied()) {
                self.predicted = now().collect();
            } else if !self.clock.is_multiple_of(3) {
                s.match_.redline = None;
            }
        }
        // A prop that has just fallen asleep is sent once more, where it came to lie.
        let awake = s.props.iter().fold(0u64, |a, p| a | 1 << (p.id & 63));
        let slept = self.awake & !awake;
        if slept != 0 {
            s.props.extend(self.sim.prop_snaps(true).into_iter().filter(|p| slept & 1 << (p.id & 63) != 0));
        }
        self.awake = awake;
    }

    /// Where to go, and which lockers are not simply shut.
    fn point(&mut self) {
        if self.sim.tick.is_multiple_of(10) {
            let goals = if self.mode == Mode::Survival {
                let broken: Vec<usize> = self.perimeter.broken().collect();
                beacons::hill(&self.sim, self.survival.dark, crate::design::DESIGN.survival.campfire_cost.get(self.sim.fire_tier).is_some() || self.survival.dark, &broken)
            } else if self.sector() {
                vec![]
            } else if self.night_shift() {
                self.watch.goals(&self.sim)
            } else {
                beacons::story(&self.sim, &self.story.snap().stage)
            };
            let now = beacons::snaps(goals);
            self.beacons_changed |= now != self.beacons;
            self.beacons = now;
        }
        // Six times a second is plenty for a cabinet door.
        if self.sim.tick.is_multiple_of(5) {
            let hides = locker::snaps(&self.sim);
            self.hides_changed |= hides != self.hides;
            self.hides = hides;
        }
    }

    fn match_snap(&self, whole: bool) -> MatchSnap {
        if self.phase != Phase::Playing {
            let setup = (self.setup_changed || self.clock.is_multiple_of(TICK_HZ as u64)).then_some(self.setup);
            return MatchSnap { setup, ..Default::default() };
        }
        let m = if self.mode == Mode::Survival { self.survival.snap(&self.sim, &self.enemies) } else if self.sector() { MatchSnap { stage: "redline".into(), redline: Some(self.redline.snap(&self.sim)), ..Default::default() } } else if self.night_shift() { self.watch.snap(&self.sim, &self.enemies, whole) } else { self.story.snap() };
        let full = whole || self.clock.is_multiple_of(TICK_HZ as u64);
        MatchSnap { scaling: full.then_some(self.sim.scaling), setup: full.then_some(self.setup), elapsed: self.sim.tick as f32 * DT, boss_hp: self.enemies.boss_hp(), opening: self.opening, film: self.film, beacons: (self.beacons_changed || full).then(|| self.beacons.clone()), drone: (Drone::flies(self.sim.data.map) && (whole || self.clock.is_multiple_of(6))).then(|| self.drone.snap()), poles: (!self.sim.data.cameras.is_empty() && (whole || self.clock.is_multiple_of(10))).then(|| self.perimeter.snap(&self.sim)), ..m }
    }

    pub fn snapshot(&self, all_props: bool) -> Snapshot {
        Snapshot {
            tick: self.clock,
            phase: self.phase,
            host_id: self.host,
            mode: self.mode,
            modifiers: self.modifiers,
            players: self.sim.players.iter().map(|p| p.snap(self.sim.revive_sec)).collect(),
            projectiles: self.sim.projectiles.iter().map(|p| p.snap()).collect(),
            props: self.sim.prop_snaps(all_props),
            enemies: self.clock.is_multiple_of(2).then(|| self.enemies.snaps()),
            zombies: (self.sector() && self.phase == Phase::Playing && (all_props || self.clock.is_multiple_of(2))).then(|| self.redline.zombies()),
            vehicles: vehicle::snaps(&self.sim),
            env: self.storm.snap(&self.sim, self.director.tension, self.director.blackout_t > 0.0),
            match_: self.match_snap(all_props),
            structures: (all_props || self.sim.structures_changed).then(|| self.sim.structures.iter().map(|s| s.snap()).collect()),
            breakables: (all_props || self.sim.breakables_changed).then(|| self.sim.breakables.iter().map(|b| b.snap()).collect()),
            pickups: (all_props || self.sim.drops_changed).then(|| self.sim.drops.iter().map(|d| PickupSnap { id: d.id, kind: d.kind(), p: d.pos.into() }).collect()),
            used: (all_props || self.sim.used_changed).then(|| self.sim.used.iter().copied().collect()),
            traps: (all_props || self.sim.traps_changed).then(|| self.sim.traps.iter().map(|t| t.snap()).collect()),
            hides: (all_props || self.hides_changed).then(|| self.hides.clone()),
            bashed: (!self.sim.bashed.is_empty() && self.clock.is_multiple_of(3)).then(|| self.sim.breakables.iter().filter(|b| self.sim.bashed.contains_key(&b.id)).map(|b| DoorSnap { id: b.id, bash: 1.0 - b.snap().hp }).collect()),
            thrown: self.sim.thrown.iter().map(|t| t.snap()).collect(),
            trolleys: rails::snaps(&self.sim),
            marks: (all_props || self.sim.kit.marks_changed).then(|| self.sim.kit.marks.iter().map(|m| m.snap()).collect()),
            wires: (all_props || self.sim.kit.wires_changed).then(|| self.sim.kit.wires.iter().map(|w| w.snap()).collect()),
            tapes: self.sim.kit.tapes.iter().map(|t| t.snap()).collect(),
            radio: self.sim.radio.map(|r| r.snap()),
            npcs: self.enemies.npcs.iter().filter(|n| n.t_shown()).map(|n| n.snap()).collect(),
        }
    }

    fn send_to(&mut self, pid: u32, msg: &ServerMsg) {
        if self.conns.get(&pid).is_some_and(|c| c.tx.try_send(msg.json().into()).is_err()) {
            self.drop_conn(pid);
        }
    }

    /// Serialises once. A client whose outbox is full (about 8 s behind) is disconnected.
    fn broadcast(&mut self, msg: &ServerMsg) {
        self.publish(msg.json().into());
    }
    fn publish(&mut self, text: Utf8Bytes) {
        let dead: Vec<u32> = self.conns.iter().filter(|(_, c)| c.tx.try_send(text.clone()).is_err()).map(|(p, _)| *p).collect();
        for pid in dead {
            self.drop_conn(pid);
        }
    }
}

pub enum RoomCmd {
    Join { id: Identity, profile: Box<Profile>, conn_id: u64, tx: Outbox, reply: oneshot::Sender<Result<u32, JoinError>> },
    Msg { pid: u32, conn_id: u64, msg: ClientMsg },
    Leave { pid: u32, conn_id: u64 },
}

/// Films there are of each map.
const FILMS: u64 = 2;

/// Rooms one address may have open.
const ROOMS_EACH: usize = 2;

#[derive(Clone)]
pub struct RoomHandle {
    pub code: String,
    pub tx: mpsc::Sender<RoomCmd>,
    by: Option<IpAddr>,
    players: Arc<AtomicUsize>,
}

pub struct RoomManager {
    rooms: Mutex<HashMap<String, RoomHandle>>,
    dev_actions: bool,
    max_rooms: usize,
    pub store: Option<Store>,
}

impl RoomManager {
    pub fn new(dev_actions: bool, max_rooms: usize, store: Option<Store>) -> Arc<Self> {
        Arc::new(RoomManager { rooms: Mutex::new(HashMap::new()), dev_actions, max_rooms, store })
    }

    pub fn stats(&self) -> (usize, usize) {
        let rooms = self.rooms.lock().unwrap();
        (rooms.len(), rooms.values().map(|r| r.players.load(Ordering::Relaxed)).sum())
    }

    pub fn find(&self, code: &str) -> Option<RoomHandle> {
        self.rooms.lock().unwrap().get(&code.trim().to_ascii_uppercase()).cloned()
    }

    /// `by`: the address that asks, if it is known.
    pub fn create(self: &Arc<Self>, by: Option<IpAddr>) -> Result<RoomHandle, JoinError> {
        // No I or O: they read as digits when a code is spoken or copied by hand.
        const LETTERS: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ";
        let (tx, rx) = mpsc::channel(1024);
        let handle = {
            let mut rooms = self.rooms.lock().unwrap();
            if rooms.len() >= self.max_rooms || by.is_some() && rooms.values().filter(|r| r.by == by).count() >= ROOMS_EACH {
                return Err(JoinError::ServerFull);
            }
            let code = loop {
                let c: String = (0..5).map(|_| LETTERS[rand::random_range(0..LETTERS.len())] as char).collect();
                if !rooms.contains_key(&c) {
                    break c;
                }
            };
            let h = RoomHandle { code: code.clone(), tx, by, players: Arc::new(AtomicUsize::new(0)) };
            rooms.insert(code, h.clone());
            h
        };
        tokio::spawn(run_room(self.clone(), handle.clone(), rx));
        Ok(handle)
    }
}

/// Removes the room from the registry even if its task panics.
struct Registered(Arc<RoomManager>, String);
impl Drop for Registered {
    fn drop(&mut self) {
        self.0.rooms.lock().unwrap().remove(&self.1);
        tracing::info!(room = %self.1, "room closed");
    }
}

async fn run_room(mgr: Arc<RoomManager>, handle: RoomHandle, mut rx: mpsc::Receiver<RoomCmd>) {
    let (dev, store) = (mgr.dev_actions, mgr.store.clone());
    let _registered = Registered(mgr, handle.code.clone());
    // ROOM_SEED pins the world for QA checks that measure distances; unset, every room is different.
    let seed = std::env::var("ROOM_SEED").ok().and_then(|s| s.parse().ok()).unwrap_or_else(rand::random);
    let mut room = Room::new(handle.code.clone(), seed, dev);
    room.store = store;
    // The checks of the earlier checkstones measure in the small camp.
    if !std::env::var("STORY_MAP").is_ok_and(|m| m == "camp") {
        room.story_map = MapId::Pinefall;
    }
    // OPENING=1 shows the films with the dev actions on too, 0 never.
    if let Ok(v) = std::env::var("OPENING") {
        room.films = v != "0";
    }
    tracing::info!(room = %handle.code, seed = room.sim.data.seed, "room open");
    let mut interval = tokio::time::interval(Duration::from_secs_f64(1.0 / TICK_HZ as f64));
    interval.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            _ = interval.tick() => {
                let t = std::time::Instant::now();
                let open = room.tick();
                // Idle lobbies would flatter the percentiles.
                if room.phase == Phase::Playing && room.connected() > 0 {
                    crate::metrics::TICKS.record(t.elapsed());
                }
                if !open {
                    break;
                }
            }
            cmd = rx.recv() => match cmd {
                Some(RoomCmd::Join { id, profile, conn_id, tx, reply }) => {
                    let joined = room.join(id, conn_id, tx);
                    if let Ok(pid) = joined {
                        // Coming back mid-match: what the room knows is newer than nothing, and never older.
                        room.set_profile(pid, *profile);
                    }
                    let _ = reply.send(joined);
                }
                Some(RoomCmd::Msg { pid, conn_id, msg }) => room.handle(pid, conn_id, msg),
                Some(RoomCmd::Leave { pid, conn_id }) => room.disconnect(pid, conn_id),
                None => break,
            }
        }
        handle.players.store(room.connected(), Ordering::Relaxed);
    }
    room.close();
}
