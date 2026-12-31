//! F: one press uses the nearest thing in front of you, unless somebody needs reviving first. What a use
//! means for the story is the stage machine's business (CS08); this file decides who used what, once.
use std::collections::BTreeSet;

use rapier3d::prelude::*;

use crate::breakables;
use crate::combat;
use crate::constants::*;
use crate::design::DESIGN;
use crate::noise::NoiseKind;
use crate::director::Loot;
use crate::protocol::{BreakableKind, GameEvent, InteractInit, InteractKind};
use crate::locker;
use crate::rails;
use crate::sim::Sim;
use crate::story;
use crate::toys;
use crate::vehicle;
use crate::world::{G_PLAYER, G_STATIC, groups};

/// A hinge carries this far.
const DOOR_NOISE: f32 = 7.0;

/// How straight you look at somebody to speak to them, and how many metres they stand back behind everything else (`Reach.ts`).
const PERSON_FACE: f32 = 0.9;
const PERSON_LAST: f32 = 2.6;

/// Gone or fixed after the first use; everything else can be used again.
fn single(kind: InteractKind) -> bool {
    use InteractKind::*;
    matches!(kind, Fuse | FuseSlot | Keycard | FlareBox | Gate | Terminal)
}
/// Takes a fuse core instead of a fuse.
fn core_slot(t: &InteractInit) -> bool {
    t.kind == InteractKind::FuseSlot && t.key.starts_with("core_")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Use {
    Thing(usize),
    Door(usize),
    /// Get on: which cart, which seat. A carrier puts the friend there first.
    Seat(usize, u8),
    Trap(usize),
    /// A fuse core on the ground, by its place in `Sim::drops`.
    Core(usize),
    /// The trolley, to put a core in or take it out.
    Trolley(usize),
    /// A survivor, by number: ask, or take along.
    Person(u32),
    Leave,
}

/// The one a player would use right now. The client runs the same rule for its prompt.
pub fn nearest(sim: &Sim, i: usize) -> Option<Use> {
    let p = &sim.players[i];
    if !p.alive() || !p.connected || p.carried_by != 0 || p.grabbed_by != 0 || p.pinned || p.m.roll_t > 0.0 {
        return None;
    }
    // Aboard, only friends aboard are in reach.
    if sim.players.iter().enumerate().any(|(t, q)| combat::fallen(sim, t) && q.carried_by == 0 && q.vehicle == p.vehicle && (q.m.pos - p.m.pos).length() <= REVIVE_RANGE) {
        return None;
    }
    if p.vehicle != 0 || p.locker != 0 {
        return Some(Use::Leave);
    }
    let (eye, look) = (p.eye(), combat::aim_dir(p.m.yaw, p.m.pitch));
    let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
    let world = sim.phys.query_pipeline_with_filter(f);
    let reach = |at: Vector| {
        let to = at - eye;
        let d = to.length();
        // In front, and not through a wall. Things hang on walls, so the ray stops a little short.
        let open = || world.cast_ray(&Ray::new(eye, to * (1.0 - (0.25 / d.max(0.3)).min(0.8))), 1.0, true).is_none();
        (d <= INTERACT_RANGE && (d < 0.8 || look.dot(to) / d > 0.5) && open()).then_some(d)
    };
    let things = sim.data.interacts.iter().enumerate().filter(|(_, t)| !sim.used.contains(&t.id)).filter_map(|(k, t)| {
        // A locker is used at its door: its middle is a solid that no reach goes through.
        let front = if t.kind == InteractKind::Locker { locker::FRONT } else { 0.0 };
        reach(Vector::from(t.p) + Vector::new(t.yaw.sin(), 0.0, t.yaw.cos()) * front).map(|d| (Use::Thing(k), d))
    });
    // A door is used at eye height in the middle of its frame, whichever way the leaf hangs.
    let doors = sim.breakables.iter().enumerate().filter(|(_, b)| b.kind == BreakableKind::Door && b.hp > 0.0).filter_map(|(k, _)| {
        let d = &sim.data.breakables[k];
        reach(Vector::new(d.p[0], eye.y.clamp(d.p[1], d.p[1] + 2.0 * d.half[1]), d.p[2])).map(|r| (Use::Door(k), r))
    });
    let seats = sim.carts.iter().enumerate().filter_map(|(k, _)| {
        let d = reach(vehicle::nearest_point(sim, k, eye))?;
        vehicle::free_seat(sim, k, p.m.pos, p.carrying == 0).map(|s| (Use::Seat(k, s), d))
    });
    let full = p.traps >= toys::POCKET;
    let traps = sim.traps.iter().enumerate().filter(|(_, t)| !t.set || !full).filter_map(|(k, t)| reach(t.pos + Vector::Y * 0.1).map(|d| (Use::Trap(k), d)));
    let cores = sim.drops.iter().enumerate().filter(|(_, d)| d.what == Loot::Core).filter_map(|(k, d)| reach(d.pos + Vector::Y * 0.25).map(|r| (Use::Core(k), r)));
    let trolleys = sim.trolleys.iter().enumerate().filter(|(_, t)| (t.core != 0) != (p.core != 0)).filter_map(|(k, t)| {
        let at = rails::at(&sim.data.rails[t.line], t.s).0 + Vector::Y * 0.7;
        reach(at).map(|r| (Use::Trolley(k), r))
    });
    // They walk close behind you: whatever else is in reach is meant first, and only a look at them means them.
    let folk = sim.folk.iter().filter_map(|&(id, feet)| {
        let at = feet + Vector::Y * 1.4;
        let to = at - eye;
        let d = reach(at).filter(|d| look.dot(to) / d.max(0.01) > PERSON_FACE)?;
        Some((Use::Person(id), d + PERSON_LAST))
    });
    // Arms full: only a pump takes what is in them, and an elbow opens a door.
    let pump = |u: &Use| matches!(u, Use::Door(_) | Use::Trolley(_)) || matches!(u, Use::Thing(k) if core_slot(&sim.data.interacts[*k]));
    things.chain(doors).chain(seats).chain(traps).chain(cores).chain(trolleys).chain(folk).filter(|u| p.core == 0 || pump(&u.0)).min_by(|a, b| a.1.total_cmp(&b.1)).map(|a| a.0)
}

/// Called after every input was applied, in player order, so of two who press together the first gets it.
pub fn step(sim: &mut Sim) {
    for i in 0..sim.players.len() {
        let p = &mut sim.players[i];
        let pressed = std::mem::take(&mut p.use_press);
        if !pressed {
            continue;
        }
        let (by, at) = (p.pid, p.m.pos);
        let k = match nearest(sim, i) {
            None => continue,
            Some(Use::Leave) => {
                if sim.players[i].locker != 0 {
                    locker::leave(sim, i);
                } else {
                    vehicle::leave(sim, i);
                }
                continue;
            }
            Some(Use::Seat(k, seat)) => {
                let friend = std::mem::take(&mut sim.players[i].carrying);
                match sim.index(friend) {
                    Some(t) => {
                        sim.players[t].carried_by = 0;
                        sim.events.push(GameEvent::Carry { by, target: friend, on: false });
                        vehicle::board(sim, t, k, seat, "load");
                    }
                    None => vehicle::board(sim, i, k, seat, "in"),
                }
                continue;
            }
            Some(Use::Trolley(k)) => {
                let what = if sim.trolleys[k].core == 0 { "drop" } else { "take" };
                std::mem::swap(&mut sim.trolleys[k].core, &mut sim.players[i].core);
                let id = sim.trolleys[k].core.max(sim.players[i].core);
                sim.events.push(GameEvent::Core { id, what, by, p: at.into() });
                continue;
            }
            Some(Use::Core(k)) => {
                if sim.players[i].carrying == 0 {
                    story::take_core(sim, i, k);
                }
                continue;
            }
            Some(Use::Person(id)) => {
                if sim.players[i].carrying == 0 {
                    sim.asked.push((by, id));
                }
                continue;
            }
            Some(Use::Trap(k)) => {
                toys::take(sim, i, k);
                continue;
            }
            Some(Use::Thing(k)) if sim.data.interacts[k].kind == InteractKind::Locker => {
                if sim.players[i].carrying == 0 {
                    locker::enter(sim, i, k);
                }
                continue;
            }
            Some(Use::Thing(k)) => k,
            Some(Use::Door(k)) if sim.breakables[k].locked => {
                let id = sim.breakables[k].id;
                combat::make_noise(sim, NoiseKind::Door, by, at, DOOR_NOISE * 0.5);
                sim.events.push(GameEvent::Interact { id, by, what: InteractKind::Door, key: "locked".into() });
                continue;
            }
            Some(Use::Door(k)) if crate::uncanny::held(sim, k, by, at) => continue,
            Some(Use::Door(k)) => {
                if let Some(open) = breakables::swing(sim, k) {
                    let id = sim.breakables[k].id;
                    combat::make_noise(sim, NoiseKind::Door, by, at, DOOR_NOISE);
                    sim.events.push(GameEvent::Interact { id, by, what: InteractKind::Door, key: if open { "open" } else { "shut" }.into() });
                }
                continue;
            }
        };
        let t = &sim.data.interacts[k];
        let (id, what, key) = (t.id, t.kind, t.key.clone());
        match what {
            // Held, not pressed: `watch.rs`.
            InteractKind::Crank | InteractKind::Console | InteractKind::Pole | InteractKind::Med | InteractKind::AmmoCrate => continue,
            InteractKind::Fuse | InteractKind::Keycard => {
                sim.bag.insert(key.clone());
            }
            InteractKind::FuseSlot if core_slot(t) => {
                let core = std::mem::take(&mut sim.players[i].core);
                if core == 0 {
                    continue;
                }
                sim.core_homes.retain(|h| h.0 != core);
                let p = t.p;
                sim.events.push(GameEvent::Core { id: core, what: "seat", by, p });
            }
            // A terminal asks for a card only if there is one for it.
            InteractKind::Terminal if sim.data.interacts.iter().any(|t| t.kind == InteractKind::Keycard && t.key == key) && !sim.bag.contains(&key) => continue,
            // Needs the fuse somebody brought.
            InteractKind::FuseSlot if !sim.bag.remove(&key) => continue,
            InteractKind::Switch if key == "floodlights" => {
                for b in sim.breakables.iter_mut().filter(|b| b.kind == BreakableKind::Floodlight) {
                    b.on = !b.on;
                }
                sim.breakables_changed = true;
            }
            // Everything in your pockets goes on the fire, up to what the next tier still needs.
            InteractKind::Campfire => {
                let Some(cost) = DESIGN.survival.campfire_cost.get(sim.fire_tier) else { continue };
                let give = sim.players[i].scrap.min(cost - sim.fire_bank);
                if give == 0 {
                    continue;
                }
                sim.players[i].scrap -= give;
                sim.fire_bank += give;
                if sim.fire_bank >= *cost {
                    (sim.fire_tier, sim.fire_bank) = (sim.fire_tier + 1, 0);
                }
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
