//! F: one press uses the nearest thing in front of you, unless somebody needs reviving first. What a use
//! means for the story is the stage machine's business (CS08); this file decides who used what, once.
use std::collections::BTreeSet;

use rapier3d::prelude::*;

use crate::combat;
use crate::constants::*;
use crate::protocol::{GameEvent, InteractKind};
use crate::sim::Sim;
use crate::world::{G_PLAYER, G_STATIC, groups};

/// Gone or fixed after the first use; everything else can be used again.
fn single(kind: InteractKind) -> bool {
    use InteractKind::*;
    matches!(kind, Fuse | FuseSlot | Keycard | FlareBox)
}

/// The one a player would use right now. The client runs the same rule for its prompt.
pub fn nearest(sim: &Sim, i: usize) -> Option<usize> {
    let p = &sim.players[i];
    if !p.alive() || !p.connected || p.carried_by != 0 || p.m.roll_t > 0.0 {
        return None;
    }
    if sim.players.iter().any(|q| q.downed && q.carried_by == 0 && (q.m.pos - p.m.pos).length() <= REVIVE_RANGE) {
        return None;
    }
    let (eye, look) = (p.eye(), combat::aim_dir(p.m.yaw, p.m.pitch));
    let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
    let world = sim.phys.query_pipeline_with_filter(f);
    let near = |k: &usize| {
        let t = &sim.data.interacts[*k];
        let to = Vector::from(t.p) - eye;
        let d = to.length();
        // In front, and not through a wall. Things hang on walls, so the ray stops a little short.
        let open = || world.cast_ray(&Ray::new(eye, to * (1.0 - (0.25 / d.max(0.3)).min(0.8))), 1.0, true).is_none();
        (d <= INTERACT_RANGE && (d < 0.8 || look.dot(to) / d > 0.5) && !sim.used.contains(&t.id) && open()).then_some(d)
    };
    (0..sim.data.interacts.len()).filter_map(|k| near(&k).map(|d| (k, d))).min_by(|a, b| a.1.total_cmp(&b.1)).map(|a| a.0)
}

/// Called after every input was applied, in player order, so of two who press together the first gets it.
pub fn step(sim: &mut Sim) {
    for i in 0..sim.players.len() {
        let p = &mut sim.players[i];
        let pressed = std::mem::take(&mut p.use_press);
        if !pressed {
            continue;
        }
        let by = p.pid;
        let Some(k) = nearest(sim, i) else { continue };
        let t = &sim.data.interacts[k];
        let (id, what, key) = (t.id, t.kind, t.key.clone());
        match what {
            InteractKind::Fuse | InteractKind::Keycard => {
                sim.bag.insert(key.clone());
            }
            // Needs the fuse somebody brought.
            InteractKind::FuseSlot if !sim.bag.remove(&key) => continue,
            InteractKind::Switch => {
                for b in sim.breakables.iter_mut().filter(|b| b.kind == crate::protocol::BreakableKind::Floodlight) {
                    b.on = !b.on;
                }
                sim.breakables_changed = true;
            }
            _ => {}
        }
        if single(what) {
            sim.used.insert(id);
            sim.used_changed = true;
        }
        sim.events.push(GameEvent::Interact { id, by, what, key });
    }
}

/// Things the squad carries between them: keys of fuses and keycards.
pub type Bag = BTreeSet<String>;
