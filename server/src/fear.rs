//! Fear and the camera lens, once per tick. Causes live in `game_design.json` under `fear`; the
//! wire carries only the result, so clients never guess why a player is afraid.
use crate::constants::*;
use crate::design::DESIGN;
use crate::protocol::GameEvent;
use crate::enemies::Threat;
use crate::sim::{PlayerState, Sim};

/// Moves every player's fear towards what their situation deserves, and heals the glass.
pub fn step(sim: &mut Sim, dt: f32) {
    let want: Vec<f32> = (0..sim.players.len()).map(|i| target(&sim.players, &sim.threats, sim.flash_t > 0.0, i)).collect();
    for (p, want) in sim.players.iter_mut().zip(want) {
        p.hurt_t = (p.hurt_t - dt).max(0.0);
        p.fear = if want > p.fear { (p.fear + FEAR_RISE_PER_SEC * dt).min(want) } else { (p.fear - FEAR_FALL_PER_SEC * dt).max(want) };
        if p.alive() && p.hp > MAX_HP * 0.5 {
            p.lens = (p.lens - LENS_HEAL_PER_SEC * dt).max(0.0);
        }
    }
}

fn target(all: &[PlayerState], threats: &[Threat], flash: bool, i: usize) -> f32 {
    let (p, d) = (&all[i], &DESIGN.fear);
    if p.dead || !p.connected {
        return 0.0;
    }
    let mates = || all.iter().filter(|q| q.pid != p.pid && q.connected && !q.dead);
    let near = |q: &PlayerState| (q.m.pos - p.m.pos).length() < DESIGN.director.isolation_dist;
    let mut f = p.dread;
    if p.hurt_t > 0.0 {
        f += d.hurt_add;
    }
    if p.downed || p.hp < d.low_hp {
        f += d.low_hp_add;
    }
    if p.jammed && p.weapon == 0 {
        f += d.jam_add;
    }
    if mates().any(|q| q.voice_level >= d.scream_voice && near(q)) {
        f += d.scream_add;
    }
    if !mates().any(near) {
        f += d.alone_add;
    }
    if flash {
        f += d.lightning_add;
    }
    // The worst single monster counts, not the sum: a swarm of crawlers is not five Brutes.
    let dread = |t: &Threat| {
        let k = 1.0 - (t.pos - p.m.pos).length() / d.enemy_near;
        if k <= 0.0 { 0.0 } else { t.scare * k + if t.sees == p.pid { d.los_bonus * t.scare } else { 0.0 } }
    };
    f += threats.iter().map(dread).fold(0.0, f32::max);
    f.clamp(p.hush, 1.0)
}

/// Called for every hit that cost health. `dmg` is what was really lost, after friendly-fire scaling.
pub fn on_damage(sim: &mut Sim, t: usize, dmg: f32) {
    if dmg <= 0.0 {
        return;
    }
    let p = &mut sim.players[t];
    p.hurt_t = DESIGN.fear.hurt_sec;
    if dmg >= LENS_CRACK_DMG {
        // The lightest cracking hit already has to be visible; a hit of about 80 shatters clean glass.
        let amount = (0.3 + (dmg - LENS_CRACK_DMG) * 0.01).min(1.0 - p.lens);
        p.lens += amount;
        let target = p.pid;
        sim.events.push(GameEvent::LensCrack { target, amount });
    }
}
