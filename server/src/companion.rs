//! CS19: companions. A companion is a player nobody sits behind: the same body, queue, damage and doors, and an `InputFrame` every
//! tick like everybody. It acts on what `senses::scan` tells it, on its own screen (`goals`), and on nothing else.
use std::collections::HashMap;

use crate::nav::Nav;
use crate::protocol::BeaconSnap;
use crate::senses::Percept;
use crate::sim::Sim;

pub const NAMES: [&str; 6] = ["Marek", "Jonah", "Tilda", "Ansel", "Ruth", "Petra"];

#[derive(Debug, Default)]
pub struct Mind {}

#[derive(Debug, Default)]
pub struct Companions {
    pub minds: HashMap<u32, Mind>,
}

impl Companions {
    /// Before `Sim::step`. `seen`: by pid, what each of them can make out; missing = nothing new this tick. `goals`: the beacons on every screen.
    pub fn tick(&mut self, _sim: &mut Sim, _nav: &mut Nav, _seen: &HashMap<u32, Vec<Percept>>, _goals: &[BeaconSnap], _stage: &str, _dt: f32) {}
}
