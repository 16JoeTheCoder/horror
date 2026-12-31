//! Weapons, swept projectiles, friendly fire, downed / revive / respawn.
use rapier3d::prelude::*;
use serde::Serialize;

use crate::tune::{self, G, T};
use crate::arms;
use crate::blame::{self, Stamp};
use crate::breakables;
use crate::characters;
use crate::constants::*;
use crate::cue;
use crate::director::{self, Loot};
use crate::enemies::{Hit, Target};
use crate::fear;
use crate::noise::{NoiseEvent, NoiseKind};
use crate::protocol::{GameEvent, InputFrame, ProjectileSnap};
use crate::sim::{PlayerState, Sim};
use crate::world::{G_PLAYER, G_PROP, G_STATIC, groups};

#[derive(Debug, Clone, Copy, Serialize)]
pub struct WeaponDef {
    pub slot: u8,
    pub key: &'static str,
    pub mag: u16,
    pub reserve: u16,
    pub dmg: f32,
    /// Projectile speed; 0 for melee.
    pub speed: f32,
    pub interval: f32,
    pub auto: bool,
    /// Hip-fire cone half-angle in degrees.
    pub spread: f32,
    pub jam: f32,
    pub noise: f32,
    pub knock: f32,
    /// Projectiles per trigger pull.
    pub pellets: u8,
}

/// CS18: a gun is a loud, slow last resort, not a solution. Eight rounds in the rifle, six in the pistol, a two-shell
/// shotgun, and every shot carries across the whole wood. Sector-9 keeps its own numbers through the `Rl*` knobs.
pub const WEAPONS: [WeaponDef; 4] = [
    WeaponDef { slot: 1, key: "ar_rust", mag: 8, reserve: 16, dmg: 22.0, speed: 95.0, interval: 1.05, auto: false, spread: 3.4, jam: 0.0, noise: 70.0, knock: 2.6, pellets: 1 },
    WeaponDef { slot: 2, key: "pistol_silenced", mag: 6, reserve: 12, dmg: 7.0, speed: 80.0, interval: 0.34, auto: false, spread: 2.4, jam: 0.05, noise: 28.0, knock: 0.5, pellets: 1 },
    WeaponDef { slot: 3, key: "melee_pipe", mag: 0, reserve: 0, dmg: 14.0, speed: 0.0, interval: 0.65, auto: true, spread: 0.0, jam: 0.0, noise: 10.0, knock: 8.5, pellets: 1 },
    WeaponDef { slot: 4, key: "shotgun_pump", mag: 2, reserve: 4, dmg: 6.0, speed: 85.0, interval: 1.4, auto: false, spread: 5.2, jam: 0.0, noise: 80.0, knock: 1.2, pellets: 8 },
];
/// Shot loses its bite: from here on, over this many metres, down to this share.
const SPENT: [f32; 3] = [7.0, 13.0, 0.18];
/// Aiming a shotgun helps, but shot still spreads.
const SHOT_ADS: f32 = 0.7;
/// Seconds between shots: from here on the pistol jams as rarely as it can, and up to here as often.
const JAM_CALM_SEC: f32 = 0.75;
const JAM_RUSH_SEC: f32 = 0.30;
/// How far a blow on a jammed slide is heard.
pub const JAM_NOISE: f32 = 16.0;
/// ADS removes 70 % of the spread.
pub const ADS_SPREAD_MULT: f32 = 0.30;
pub const MELEE_RANGE: f32 = 2.4;
pub const MELEE_CONE_DEG: f32 = 55.0;
const PROJECTILE_GRAVITY: f32 = 9.81;
const PROJECTILE_LIFE: f32 = 1.6;

/// Bit order of `limb_mask`; matches CHOP_JOINTS in CharacterAnimController.ts.
pub const LIMBS: [&str; 9] = ["neck", "upperArm_l", "upperArm_r", "forearm_l", "forearm_r", "thigh_l", "thigh_r", "shin_l", "shin_r"];
/// Survivable limbs: never the head or the weapon arm.
const SEVERABLE: [usize; 6] = [1, 3, 5, 6, 7, 8];

#[derive(Debug, Clone)]
pub struct Projectile {
    pub id: u32,
    pub owner: u32,
    pub weapon: usize,
    pub pos: Vector,
    pub vel: Vector,
    pub life: f32,
    /// What the parts on the gun make of its damage.
    pub power: f32,
}

impl Projectile {
    fn dmg(&self) -> f32 {
        let def = &WEAPONS[self.weapon];
        let far = (PROJECTILE_LIFE - self.life) * def.speed;
        let bite = if def.pellets > 1 { (1.0 - (far - SPENT[0]) / SPENT[1]).clamp(SPENT[2], 1.0) } else { 1.0 };
        tune::gun(self.weapon, G::Damage) * self.power * bite
    }

    pub fn snap(&self) -> ProjectileSnap {
        ProjectileSnap { id: self.id, owner: self.owner, weapon: self.weapon as u8 + 1, p: self.pos.into(), v: self.vel.into() }
    }
}

pub fn aim_dir(yaw: f32, pitch: f32) -> Vector {
    let (sy, cy) = yaw.sin_cos();
    let (sp, cp) = pitch.sin_cos();
    Vector::new(sy * cp, sp, cy * cp)
}

/// A number of this gun, as this player has it: in Sector-9 the rifle and the pistol are others.
fn gun(p: &PlayerState, w: usize, what: G) -> f32 {
    match (p.sector, w, what) {
        (true, 0, G::Damage) => tune::get(T::RlRifleTorso),
        (true, 1, G::Damage) => tune::get(T::RlPistolTorso),
        (true, 0, G::Interval) => tune::get(T::RlRifleInterval),
        _ => tune::gun(w, what),
    }
}

pub fn spread_deg(weapon: usize, ads: bool) -> f32 {
    tune::gun(weapon, G::Spread) * if !ads { 1.0 } else if WEAPONS[weapon].pellets > 1 { SHOT_ADS } else { ADS_SPREAD_MULT }
}

/// Uniform direction inside a cone.
fn scatter(dir: Vector, half_deg: f32, u: f32, v: f32) -> Vector {
    let right = dir.cross(Vector::Y).normalize_or_zero();
    let up = right.cross(dir);
    let (r, a) = (half_deg.to_radians().tan() * u.sqrt(), v * std::f32::consts::TAU);
    (dir + right * (r * a.cos()) + up * (r * a.sin())).normalize()
}

/// Runs once per consumed InputFrame.
pub fn step_weapon(sim: &mut Sim, i: usize, input: &InputFrame, prev: &InputFrame, dt: f32) {
    let solo = sim.scaling.players == 1;
    let p = &mut sim.players[i];
    // The rest of a tick counts for the next shot, or a gun could only fire every whole tick.
    p.fire_cd = (p.fire_cd - dt).max(if p.sector { -dt } else { 0.0 });
    if !p.alive() || p.pinned {
        p.burst_left = 0;
        return;
    }
    // One hand holds the teammate, the other the pistol.
    let slot = if p.carrying != 0 || p.core == DRUM_ID && solo { 2 } else { input.weapon_slot };
    // On its sling. Whoever pulls the trigger wants it back, and that takes a moment.
    if slot == 5 && !p.sector && !p.jammed && p.reload_t <= 0.0 {
        p.slung = true;
    }
    let draw = p.slung && ((1..=4).contains(&slot) || input.fire && !prev.fire || p.carrying != 0);
    if p.slung && !draw {
        (p.mag_t, p.burst_left) = (0.0, 0);
        return;
    }
    if (1..=4).contains(&slot) && slot as usize - 1 != p.weapon && p.owns(slot as usize - 1) || draw {
        p.slung = false;
        if (1..=4).contains(&slot) && p.owns(slot as usize - 1) {
            p.weapon = slot as usize - 1;
        }
        p.reload_t = 0.0;
        p.clear_t = 0.0;
        p.mag_t = 0.0;
        p.fire_cd = 0.25;
    }
    let w = p.weapon;
    let def = &WEAPONS[w];
    let reload = if p.sector && w == 0 { tune::get(T::RlRifleReload) } else { RELOAD_SEC };
    let perks = characters::def(p.char_id);
    let busy = p.m.roll_t > 0.0 || p.reviving || p.trip_t > 0.0 || p.core != 0 && !(p.core == DRUM_ID && solo) || input.crank;

    // One press is one look at the magazine. Hands are busy until it ends; a roll ends it early.
    p.mag_t = if busy { 0.0 } else { (p.mag_t - dt).max(0.0) };
    if input.mag_check && !prev.mag_check && p.mag_t == 0.0 && def.mag > 0 && !busy && p.reload_t <= 0.0 && p.clear_t <= 0.0 {
        p.mag_t = MAG_CHECK_SEC;
    }
    if p.mag_t > 0.0 {
        return;
    }

    p.last_shot += dt;
    p.tap_t += dt;
    if w == 1 && p.jammed {
        // Every press of R is one blow on the slide. Holding it does nothing, and whoever stops loses ground. It can be heard.
        p.jam_idle += dt;
        let blow = input.clear_jam && !busy && p.tap_t >= JAM_DEBOUNCE_SEC;
        if blow {
            (p.tap_t, p.jam_idle) = (0.0, 0.0);
            p.clear_t += tune::get(T::JamTap) / 100.0 * perks.jam_clear_speed;
        } else if p.jam_idle > JAM_IDLE_SEC {
            p.clear_t = (p.clear_t - JAM_DECAY * dt).max(0.0);
        }
        let (by, at) = (p.pid, p.m.pos);
        if p.clear_t >= 1.0 - 1e-4 {
            p.jammed = false;
            p.shots = 0;
            p.clear_t = 0.0;
            p.fire_cd = p.fire_cd.max(0.15);
        }
        if blow {
            make_noise(sim, NoiseKind::Jam, by, at, JAM_NOISE);
        }
        if input.fire && !prev.fire {
            sim.events.push(GameEvent::JamClick { by });
        }
        return;
    }

    if p.reload_t > 0.0 {
        if input.tap && !prev.tap && !p.tapped {
            // One try each time. In the window the magazine is home at once, beside it everybody hears.
            p.tapped = true;
            let off = (1.0 - p.reload_t / reload - TAP_AT).abs();
            let good = off <= (TAP_CALM + (TAP_FEAR - TAP_CALM) * p.fear.clamp(0.0, 1.0)) * 0.5;
            p.reload_t = if good { dt } else { p.reload_t + TAP_JAM_SEC };
            let (by, at) = (p.pid, p.m.pos);
            if !good {
                make_noise(sim, NoiseKind::Melee, by, at, 14.0);
            }
            cue::send(sim, cue::RELOAD_FEEDBACK, &[by as u8, !good as u8]);
        }
        let p = &mut sim.players[i];
        p.reload_t = (p.reload_t - dt).max(0.0);
        if p.reload_t == 0.0 {
            let n = p.cap(w).saturating_sub(p.mag[w]).min(p.reserve[w]);
            p.mag[w] += n;
            p.reserve[w] -= n;
            p.shots = 0;
        }
        return;
    }
    // The last blows on a jam are not the first press of a reload.
    let wants_reload = (input.reload && !prev.reload && p.tap_t > 0.35) || (input.fire && !prev.fire && p.mag[w] == 0);
    if def.mag > 0 && wants_reload && p.mag[w] < p.cap(w) && p.reserve[w] > 0 && !busy {
        (p.reload_t, p.tapped) = (reload, false);
        // At a run nobody puts the old magazine away: what is left in it falls to the ground.
        let running = input.sprint && input.move_z > 0.0 && p.m.vel.x.hypot(p.m.vel.z) > WALK_SPEED + 0.5;
        let rounds = if running { std::mem::take(&mut p.mag[w]) } else { 0 };
        if rounds > 0 {
            let at = p.m.pos;
            let by = p.pid;
            director::leave(sim, at, Loot::Mag { weapon: w as u8, rounds });
            blame::note(sim, Stamp::ReloadedRunning, by, by, at, 0.0);
        }
        return;
    }

    // Two hands on the wheel.
    let busy = busy || (p.vehicle != 0 && p.seat == 0);
    let mut trigger = input.fire && (def.auto || p.sector && w == 0 || !prev.fire);
    if p.sector && w == 0 && p.burst {
        if input.fire && !prev.fire && p.burst_left == 0 && p.fire_cd <= 0.0 {
            p.burst_left = 3;
        }
        trigger = p.burst_left > 0;
    }
    if !trigger || busy || p.fire_cd > 0.0 {
        return;
    }
    if def.speed == 0.0 {
        p.fire_cd = tune::gun(w, G::Interval) / perks.melee_speed;
        swing(sim, i);
        return;
    }
    if p.mag[w] == 0 {
        p.burst_left = 0;
        return;
    }
    p.fire_cd = p.fire_cd.min(0.0) + gun(p, w, G::Interval) - 1e-3;
    if p.burst_left > 0 {
        p.burst_left -= 1;
        if p.burst_left == 0 {
            p.fire_cd = tune::get(T::RlBurstRest);
        }
    }
    // Panic jams it: steady fire 5 %, hammering the trigger 15 %.
    let rush = ((JAM_CALM_SEC - p.last_shot) / (JAM_CALM_SEC - JAM_RUSH_SEC)).clamp(0.0, 1.0);
    let odds = if def.jam > 0.0 { let [calm, rushed] = [T::JamCalm, T::JamRush].map(|t| tune::get(t) / 100.0); calm + (rushed - calm) * rush } else { 0.0 };
    p.last_shot = 0.0;
    if sim.rng.f() < odds * if sim.mods & MOD_JAMS != 0 { 3.0 } else { 1.0 } {
        p.jammed = true;
        (p.clear_t, p.jam_idle, p.tap_t) = (0.0, 0.0, 9.0);
        let by = p.pid;
        sim.events.push(GameEvent::JamClick { by });
        return;
    }
    p.shots += 1;
    p.mag[w] -= 1;
    let (pid, eye) = (p.pid, p.eye());
    let (aim, atts) = (aim_dir(p.m.yaw, p.m.pitch), p.atts[w]);
    let spread = spread_deg(w, input.ads) * arms::mult(atts, |a| a.spread) * if input.ads { arms::mult(atts, |a| a.ads_spread) } else { 1.0 };
    let power = arms::mult(atts, |a| a.dmg) * gun(p, w, G::Damage) / tune::gun(w, G::Damage).max(1e-3);
    let mut dir = aim;
    for _ in 0..def.pellets {
        dir = scatter(aim, spread, sim.rng.f(), sim.rng.f());
        let id = sim.next_projectile;
        sim.next_projectile = sim.next_projectile.wrapping_add(1);
        sim.projectiles.push(Projectile { id, owner: pid, weapon: w, pos: eye, vel: dir * def.speed, life: PROJECTILE_LIFE, power });
    }
    let dir = if def.pellets > 1 { aim } else { dir };
    sim.events.push(GameEvent::ShotFx { by: pid, weapon: def.slot, p: eye.into(), dir: dir.into() });
    make_noise(sim, NoiseKind::Gunshot, pid, eye, def.noise * arms::mult(atts, |a| a.noise));
}

/// Source 0 = nobody made it. Monsters only follow a noise to somebody, so it then counts as whoever is nearest.
pub fn make_noise(sim: &mut Sim, kind: NoiseKind, source: u32, pos: Vector, radius: f32) {
    let near = || sim.players.iter().filter(|p| crate::enemies::huntable(p)).min_by(|a, b| (a.m.pos - pos).length().total_cmp(&(b.m.pos - pos).length())).map_or(0, |p| p.pid);
    let source = if source == 0 { near() } else { source };
    sim.noise.push(NoiseEvent { tick: sim.tick, kind, source, pos: pos.into(), radius });
}

fn swing(sim: &mut Sim, i: usize) {
    let me = &sim.players[i];
    let def = &WEAPONS[2];
    let dmg = tune::gun(2, G::Damage);
    let (pid, eye, look) = (me.pid, me.eye(), aim_dir(me.m.yaw, me.m.pitch));
    let knock = def.knock * characters::def(me.char_id).melee_knockback;
    let flat = aim_dir(me.m.yaw, 0.0);
    let cos_cone = (MELEE_CONE_DEG * 0.5).to_radians().cos();
    sim.events.push(GameEvent::ShotFx { by: pid, weapon: def.slot, p: eye.into(), dir: look.into() });
    make_noise(sim, NoiseKind::Melee, pid, eye, def.noise);

    // Horizontal cone plus a height window, so looking slightly up or down still connects.
    let in_cone = |to: Vector, pad: f32| {
        let h = Vector::new(to.x, 0.0, to.z);
        let d = h.length();
        d <= MELEE_RANGE + pad && to.y.abs() < 1.7 && (d < 0.4 || h.dot(flat) / d >= cos_cone)
    };
    let sees = |sim: &Sim, to: Vector| {
        let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
        sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(eye, to), 1.0, true).is_none()
    };
    for t in 0..sim.players.len() {
        let c = sim.players[t].center();
        if t != i && sim.players[t].connected && !sim.players[t].dead && in_cone(c - eye, 0.0) && sees(sim, c - eye) {
            damage(sim, t, pid, 3, dmg, c, flat, knock, 4.5);
        }
    }
    for k in 0..sim.targets.len() {
        let t = sim.targets[k];
        // Swing at the part of the body level with the eyes, or at the top of a short one.
        let c = t.pos + Vector::Y * (eye.y - 0.35 - t.pos.y).clamp(t.height * 0.3, t.height * 0.95);
        if in_cone(c - eye, t.radius) && sees(sim, c - eye) {
            let at = c - Vector::new(c.x - eye.x, 0.0, c.z - eye.z).normalize_or_zero() * t.radius;
            sim.enemy_hits.push(Hit { id: t.id, by: pid, weapon: 3, dmg, at, dir: flat, knock });
            sim.events.push(GameEvent::Impact { p: at.into(), n: (-flat).into(), surface: "enemy" });
        }
    }
    // The first solid thing straight ahead, if it can break.
    let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP));
    let front = sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(eye, look), MELEE_RANGE, true);
    if let Some((h, d)) = front
        && let Some(k) = breakables::index_of(sim, h)
    {
        let (at, kind) = (eye + look * d, sim.breakables[k].kind);
        sim.hitter = pid;
        breakables::damage(sim, k, dmg, at, flat * knock);
        sim.events.push(GameEvent::Impact { p: at.into(), n: (-flat).into(), surface: breakables::surface(kind) });
    }
    for k in 0..sim.props.len() {
        let h = sim.props[k];
        let c = sim.phys.bodies[h].translation();
        if in_cone(c - eye, 0.3) {
            let b = &mut sim.phys.bodies[h];
            let impulse = (flat * knock * 0.7 + Vector::Y * 3.0) * b.mass();
            b.apply_impulse_at_point(impulse, c + Vector::Y * 0.15, true);
            sim.events.push(GameEvent::Impact { p: c.into(), n: (-flat).into(), surface: "prop" });
        }
    }
}

/// Where along `step` (0..1) a ray enters an upright capsule standing at `t.pos`.
pub fn ray_target(from: Vector, step: Vector, t: &Target) -> Option<f32> {
    // Slightly generous, so a shot at a hanging arm counts.
    let r = t.radius + 0.06;
    let (lo, hi) = (t.pos.y + r, (t.pos.y + t.height - r).max(t.pos.y + r));
    let root = |a: f32, b: f32, c: f32| {
        // Entry root of a*k^2 + 2*b*k + c = 0; a start inside counts as 0.
        let disc = b * b - a * c;
        if c <= 0.0 { Some(0.0) } else if disc < 0.0 || a < 1e-9 { None } else { Some((-b - disc.sqrt()) / a) }
    };
    let (ox, oz) = (from.x - t.pos.x, from.z - t.pos.z);
    let side = root(step.x * step.x + step.z * step.z, ox * step.x + oz * step.z, ox * ox + oz * oz - r * r).filter(|k| (lo..=hi).contains(&(from.y + step.y * k)));
    let cap = |y: f32| {
        let o = Vector::new(ox, from.y - y, oz);
        root(step.length_squared(), o.dot(step), o.length_squared() - r * r)
    };
    [side, cap(lo), cap(hi)].into_iter().flatten().filter(|k| (0.0..=1.0).contains(k)).min_by(f32::total_cmp)
}

/// Swept: each tick casts prev -> next, so nothing tunnels at 95 m/s (3.2 m per tick).
pub fn step_projectiles(sim: &mut Sim, dt: f32) {
    let mut live = std::mem::take(&mut sim.projectiles);
    live.retain_mut(|b| {
        b.life -= dt;
        b.vel.y -= PROJECTILE_GRAVITY * dt;
        let step = b.vel * dt;
        let own = sim.players.iter().find(|p| p.pid == b.owner).map(|p| p.collider);
        // Whoever rides on a back cannot shoot the one below, nor the other way round.
        let pair = |p: &PlayerState| p.carried_by == b.owner || p.carrying == b.owner;
        let ghosts: Vec<ColliderHandle> = sim.players.iter().filter(|p| !p.connected || p.dead || pair(p)).map(|p| p.collider).collect();
        let ride = sim.players.iter().find(|p| p.pid == b.owner).map_or(0, |p| p.vehicle);
        let ride = sim.carts.iter().find(|c| c.id == ride).map(|c| c.collider);
        let skip = |h: ColliderHandle, _: &Collider| Some(h) != own && Some(h) != ride && !ghosts.contains(&h);
        let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP | G_PLAYER)).predicate(&skip);
        let hit = sim.phys.query_pipeline_with_filter(f).cast_ray_and_get_normal(&Ray::new(b.pos, step), 1.0, true);
        let wall = hit.as_ref().map_or(1.0, |(_, h)| h.time_of_impact);
        let monster = sim.targets.iter().filter_map(|t| ray_target(b.pos, step, t).map(|k| (k, t.id))).filter(|m| m.0 < wall).min_by(|a, b| a.0.total_cmp(&b.0));
        if let Some((k, id)) = monster {
            let (at, dir, def) = (b.pos + step * k, step.normalize_or_zero(), &WEAPONS[b.weapon]);
            sim.enemy_hits.push(Hit { id, by: b.owner, weapon: def.slot, dmg: b.dmg(), at, dir, knock: def.knock });
            sim.events.push(GameEvent::Impact { p: at.into(), n: (-dir).into(), surface: "enemy" });
            return false;
        }
        let Some((h, hit)) = hit else {
            b.pos += step;
            return b.life > 0.0;
        };
        let at = b.pos + step * hit.time_of_impact;
        let dir = step.normalize_or_zero();
        let def = &WEAPONS[b.weapon];
        let surface = if let Some(t) = sim.players.iter().position(|p| p.collider == h) {
            damage(sim, t, b.owner, def.slot, b.dmg(), at, dir, def.knock, 0.0);
            "player"
        } else if sim.structures.iter().any(|s| s.collider == Some(h)) {
            "wood"
        } else if let Some(k) = breakables::index_of(sim, h) {
            let kind = sim.breakables[k].kind;
            sim.hitter = b.owner;
            breakables::damage(sim, k, b.dmg(), at, dir * def.knock);
            breakables::surface(kind)
        } else if let Some(body) = sim.phys.colliders[h].parent() {
            sim.phys.bodies[body].apply_impulse_at_point(dir * (b.dmg() * 3.5), at, true);
            if let Some(c) = sim.carts.iter_mut().find(|c| c.collider == h) {
                c.hp = (c.hp - b.dmg()).max(0.0);
            }
            "prop"
        } else {
            crate::toys::shot(sim, at, b.owner);
            "world"
        };
        sim.events.push(GameEvent::Impact { p: at.into(), n: hit.normal.into(), surface });
        false
    });
    sim.projectiles = live;
}

/// The fastest a blow can throw a player, along the ground and up.
const THROWN: [f32; 2] = [13.0, 7.5];

/// All damage enters here. Damage from a teammate is scaled by FRIENDLY_FIRE_SCALE; v0.2 enemies
/// pass `by = 0`, which is never a player id.
#[allow(clippy::too_many_arguments)]
pub fn damage(sim: &mut Sim, t: usize, by: u32, weapon: u8, raw: f32, at: Vector, dir: Vector, knock: f32, lift: f32) {
    let friendly = sim.players.iter().any(|p| p.pid == by);
    let (knock, lift) = if sim.mods & MOD_RUDE != 0 { (knock * RUDE, lift * RUDE) } else { (knock, lift) };
    let p = &mut sim.players[t];
    if p.dead {
        return;
    }
    let dmg = if p.downed { 0.0 } else { raw * tune::get(if friendly && p.sector { T::RlFriendly } else if friendly { T::FriendlyFire } else { T::HurtAll }) * if sim.truce && !friendly { 0.0 } else { 1.0 } };
    let impulse = Vector::new(dir.x, 0.0, dir.z).normalize_or_zero() * knock + Vector::Y * lift;
    p.m.vel += impulse;
    // A crowd hits as hard as it likes, but nobody flies over the cliff.
    let flat = p.m.vel.x.hypot(p.m.vel.z);
    if flat > THROWN[0] {
        (p.m.vel.x, p.m.vel.z) = (p.m.vel.x * THROWN[0] / flat, p.m.vel.z * THROWN[0] / flat);
    }
    p.m.vel.y = p.m.vel.y.min(THROWN[1]);
    p.m.stagger = p.m.stagger.max(if lift > 0.0 { 0.5 } else { 0.12 });
    p.hp = (p.hp - dmg).max(0.0);
    let (target, lethal) = (p.pid, p.hp <= 0.0 && !p.downed);
    sim.events.push(GameEvent::HitImpulse { target, by, weapon, dmg, p: at.into(), impulse: impulse.into(), ragdoll: false });
    fear::on_damage(sim, t, dmg);
    if lethal {
        down(sim, t, by, impulse);
        if sim.rng.f() < 0.5 {
            sever_random(sim, t, impulse);
        }
    }
}

pub fn down(sim: &mut Sim, t: usize, by: u32, impulse: Vector) {
    let p = &mut sim.players[t];
    p.hp = 0.0;
    p.downed = true;
    p.revive = 0.0;
    p.reviving = false;
    p.reload_t = 0.0;
    p.mag_t = 0.0;
    p.bleedout = tune::get(if p.sector { T::RlBleedout } else { T::Bleedout }) * characters::def(p.char_id).bleedout_mult;
    sim.events.push(GameEvent::PlayerDowned { target: p.pid, by, impulse: impulse.into() });
    crate::solo::fell(sim, t);
}

/// Severs one survivable limb, keeping at least one leg so the player can still hop.
pub fn sever_random(sim: &mut Sim, t: usize, impulse: Vector) {
    let mask = sim.players[t].limb_mask;
    let has = |i: usize| mask & (1 << i) != 0;
    let lost_leg = [5, 6, 7, 8].iter().any(|&i| has(i));
    let pool: Vec<usize> = SEVERABLE
        .into_iter()
        .filter(|&i| !has(i) && !(i >= 5 && lost_leg) && !(i == 3 && has(1)))
        .collect();
    if pool.is_empty() {
        return;
    }
    let limb = pool[(sim.rng.next_u64() % pool.len() as u64) as usize];
    let p = &mut sim.players[t];
    p.limb_mask |= 1 << limb;
    sim.events.push(GameEvent::LimbSever { target: p.pid, limb: LIMBS[limb], impulse: impulse.into() });
}

/// On the ground, and can be helped up here.
pub fn fallen(sim: &Sim, t: usize) -> bool {
    let p = &sim.players[t];
    p.downed || p.dead && p.connected && sim.raise_dead
}

/// Revive holds and bleedout. Server time, once per tick.
pub fn step_life(sim: &mut Sim, dt: f32) {
    let n = sim.players.len();
    let mut helper: Vec<Option<(usize, f32)>> = vec![None; n];
    for r in 0..n {
        let p = &sim.players[r];
        let mut target = None;
        if p.alive() && p.connected && p.input.revive && p.m.roll_t <= 0.0 && p.carried_by == 0 && p.grabbed_by == 0 && p.carrying == 0 {
            let dist = |t: usize| (sim.players[t].m.pos - p.m.pos).length();
            target = (0..n)
                .filter(|&t| t != r && fallen(sim, t) && !sim.players[t].tainted && sim.players[t].carried_by == 0 && sim.players[t].vehicle == p.vehicle && dist(t) <= REVIVE_RANGE)
                .min_by(|&a, &b| dist(a).total_cmp(&dist(b)));
        }
        if let Some(t) = target {
            let speed = characters::def(p.char_id).revive_speed;
            if helper[t].is_none_or(|(_, s)| speed > s) {
                helper[t] = Some((r, speed));
            }
        }
        sim.players[r].reviving = target.is_some();
    }
    for t in 0..n {
        let p = &mut sim.players[t];
        if p.dead && !sim.raise_dead {
            // No timer brings anyone back: see `Room::stage_clear`, `Room::dawn` and `Room::wipe`.
            continue;
        } else if p.downed || p.dead {
            if let Some((r, speed)) = helper[t] {
                // Bleedout pauses while someone is working on them.
                p.revive += dt * speed / tune::get(T::ReviveTime);
                if p.revive >= sim.revive_sec - 1e-4 {
                    (p.downed, p.dead, p.propped, p.unseen) = (false, false, 0, 0.0);
                    p.hp = tune::get(T::ReviveHp);
                    p.revive = 0.0;
                    p.bleedout = 0.0;
                    let target = p.pid;
                    sim.players[r].reviving = false;
                    let by = sim.players[r].pid;
                    sim.events.push(GameEvent::PlayerRevived { target, by });
                }
            } else if p.dead {
                p.revive = 0.0;
            } else {
                p.revive = 0.0;
                p.bleedout -= dt;
                if p.bleedout <= 0.0 {
                    p.bleedout = 0.0;
                    p.downed = false;
                    p.dead = true;
                    sim.events.push(GameEvent::PlayerDied { target: p.pid });
                }
            }
        }
    }
}
