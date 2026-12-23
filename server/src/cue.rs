//! CS14: what is over in a moment goes out as a few bytes in a binary frame, and the clients make the rest of it. A cue is its
//! id and a fixed number of bytes; every cue of a tick travels in one frame. What lasts is in the snapshot, never here.
use axum::body::Bytes;
use axum::extract::ws::{Message, Utf8Bytes};

use crate::sim::Sim;

pub const HALL_CASCADE: u8 = 0x01;
pub const BODY_TWITCH: u8 = 0x02;
pub const RISER_BURST: u8 = 0x03;
pub const DOOR_EVENT: u8 = 0x04;
pub const CAM_TRIP: u8 = 0x05;
pub const BOOTH_BREACH_TELEGRAPH: u8 = 0x06;
pub const BOOTH_GLASS_SLAM: u8 = 0x07;
pub const RELOAD_FEEDBACK: u8 = 0x08;
pub const POWER_STATE: u8 = 0x09;
pub const BLAME_STAMP: u8 = 0x0A;

/// Bytes after the id, by id.
pub const LEN: [usize; 11] = [0, 3, 2, 2, 2, 2, 1, 1, 2, 2, 2];

/// No JSON begins with this. Every char after it is one byte, so the outbox stays a queue of one kind of thing.
const MARK: char = '\u{1}';

pub fn send(sim: &mut Sim, id: u8, body: &[u8]) {
    debug_assert_eq!(LEN[id as usize], body.len(), "cue {id}");
    sim.cues.push(id);
    sim.cues.extend_from_slice(body);
}

pub fn pack(cues: &[u8]) -> Utf8Bytes {
    std::iter::once(MARK).chain(cues.iter().map(|b| *b as char)).collect::<String>().into()
}

/// The bytes, if this is a frame of them.
pub fn unpack(text: &str) -> Option<Vec<u8>> {
    text.strip_prefix(MARK).map(|t| t.chars().map(|c| c as u8).collect())
}

pub fn message(text: Utf8Bytes) -> Message {
    unpack(&text).map_or_else(|| Message::Text(text.clone()), |b| Message::Binary(Bytes::from(b)))
}
