//! Where the squad has to go next, in two to four words a place. Drawn as pillars of light and on the map.
use rapier3d::prelude::Vector;

use crate::director::Loot;
use crate::maps::{endless, pinefall, site09};
use crate::protocol::{BeaconSnap, InteractKind as I};
use crate::sim::Sim;

pub type Goals = Vec<(Vector, &'static str)>;

fn thing(sim: &Sim, kind: I, key: &str) -> Option<Vector> {
    sim.data.interacts.iter().find(|t| t.kind == kind && t.key == key).map(|t| t.p.into())
}
fn cores(sim: &Sim) -> Vec<Vector> {
    sim.drops.iter().filter(|d| d.what == Loot::Core).map(|d| d.pos).collect()
}

/// What this stage of a story wants.
pub fn story(sim: &Sim, stage: &str) -> Goals {
    let one = |at: Option<Vector>, what| at.map(|p| (p, what)).into_iter().collect::<Goals>();
    let spot = |p: [f32; 2]| Some(Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]));
    let load = |keys: &[&str], what, home| {
        let mut list: Goals = cores(sim).into_iter().map(|p| (p, what)).collect();
        if sim.players.iter().any(|p| p.core != 0) || sim.trolleys.iter().any(|t| t.core != 0) {
            list.extend(keys.iter().filter_map(|k| sim.data.interacts.iter().find(|t| t.kind == I::FuseSlot && t.key == *k && !sim.used.contains(&t.id))).map(|t| (t.p.into(), home)));
        }
        list
    };
    match stage {
        "arrive" => one(thing(sim, I::Note, "ranger1"), "RANGER LOG"),
        "radio" => one(thing(sim, I::Radio, "parish"), "PARISH RADIO"),
        "cores" => load(&["core_a", "core_b"], "FUSE CORE", "PUMP HOUSE SOCKET"),
        "pumps" => one(sim.data.landmarks.iter().find(|l| l.key == "pump").map(|l| l.p.into()), "HOLD PUMP HOUSE"),
        "sluice" => one(thing(sim, I::Gate, "sluice"), "SLUICE WHEEL"),
        "cross" => one(spot([pinefall::CAUSEWAY[3][0], pinefall::CAUSEWAY[3][2]]), "CROSS THE CAUSEWAY"),
        "town" => one(thing(sim, I::Keycard, "morgue"), "MORGUE KEYCARD"),
        "code" => one(thing(sim, I::Note, "shift_c"), "SHIFT LOG"),
        "crest" => one(spot([site09::CREST[0], site09::CREST_Z]), "CROSS THE DAM"),
        "breaker" => one(thing(sim, I::Switch, "breaker"), "TURBINE BREAKER"),
        "mine" => load(&["core_lift"], "FUEL CORE", "MINE LIFT SOCKET"),
        "lift" => one(thing(sim, I::Switch, "lift"), "MINE LIFT SWITCH"),
        "blast" => one(thing(sim, I::Gate, "blast"), "BLAST DOOR WHEEL"),
        "drive" => one(spot(site09::EXIT), "WAY OUT"),
        _ => vec![],
    }
}

/// By day the fire and the two crypts, by night only what is broken.
pub fn hill(sim: &Sim, dark: bool, hungry: bool, broken: &[usize]) -> Goals {
    let mut list = Goals::new();
    if hungry {
        list.push((Vector::new(0.0, 0.5, 0.0), if dark { "HOLD THE FIRE" } else { "FEED THE FIRE" }));
    }
    if !dark {
        list.extend(endless::CRYPTS.iter().map(|(gate, _)| (Vector::new(gate[0], endless::FOOT, gate[1]), "SEARCH THE CRYPT")));
    }
    list.extend(broken.iter().map(|&k| (Vector::from(sim.data.cameras[k].p), "FIX CAMERA POLE")));
    list
}

pub fn snaps(goals: Goals) -> Vec<BeaconSnap> {
    goals.into_iter().enumerate().map(|(k, (p, label))| BeaconSnap { id: k as u32 + 1, p: p.into(), label: label.into() }).collect()
}
