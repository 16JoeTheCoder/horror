//! Sector-9 (CS17). The horde that never ends, the bite and its minute, the noise that enrages them, the ground that gives way
//! under whoever stays, and the hardware of the outposts. All of it runs beside `EnemySystem`, whose list stays empty here, on the
//! same paths through the map.
use std::collections::BTreeMap;

use rapier3d::prelude::*;

use crate::breakables;
use crate::combat::{self, WEAPONS, WeaponDef, aim_dir, make_noise, ray_target};
use crate::constants::*;
use crate::enemies::{Hit, Target, Threat, huntable};
use crate::maps::redline::{PLAN, Scale};
use crate::nav::{Nav, P2};
use crate::noise::NoiseKind;
use crate::protocol::*;
use crate::sim::Sim;
use crate::tune::{self, T};
use crate::world::{G_PLAYER, G_PROP, G_STATIC, groups};
use ZombieState as Z;
use ZombieVariant as V;

const RADIUS: f32 = 0.36;
const HEIGHT: [f32; 2] = [1.75, 0.7];
/// Reach of a bite, and of a blow.
const REACH: f32 = 1.45;
/// A blow lands every so often from each of them, and never two at once on the same player.
const SWIPE_EVERY: f32 = 1.2;
const SWIPE_GAP: f32 = 0.35;
/// After a bite nobody has teeth in them for this long.
const SPARED: f32 = 2.0;
/// What a friend has to do to the one that bites.
const SAVE_DMG: f32 = 35.0;
/// Share of its health the legs take.
const SHEAR: f32 = 0.45;
const TUMBLE: f32 = 0.6;
const FLINCH: f32 = 0.65;
const FLINCH_ODDS: f32 = 0.3;
/// Metres off the straight line, and how quickly from side to side.
const WEAVE: [f32; 2] = [0.6, 2.2];
/// Seen from here on, and noticed without a look from here on.
const SIGHT: f32 = 30.0;
const SIGHT_RAGE: f32 = 14.0;
const SMELL: f32 = 5.0;
/// Below this it is quiet, and they only wander your way.
const HEARD: f32 = 12.0;
const SPAWN: [f32; 2] = [28.0, 42.0];
const BREACH: [f32; 2] = [14.0, 18.0];
/// Farther than this from everybody it is taken away and comes back nearer.
const LOST: f32 = 68.0;
const STUCK: f32 = 5.0;
const ROTATE_SEC: f32 = 10.0;
const INJECTOR_EVERY: f32 = 300.0;
const MG_YAW: f32 = 60.0;
const MG_PITCH: [f32; 2] = [-25.0, 35.0];
const MG_HIGH: f32 = 1.45;
const MG_RANGE: f32 = 90.0;
const PIERCE: usize = 2;
const CLAY_NEAR: f32 = 4.5;
const CLAY_MOST: usize = 8;

#[derive(Debug, Clone)]
pub struct Zombie {
    pub id: u32,
    pub variant: V,
    pub pos: Vector,
    pub yaw: f32,
    pub hp: f32,
    pub state: Z,
    pub legs: bool,
    /// Whose body this was.
    pub of: u32,
    leg_hurt: f32,
    torso_hits: u8,
    head_hits: u8,
    /// On the ground or reeling, for this long.
    pub daze: f32,
    pub bite_cd: f32,
    swipe_cd: f32,
    /// Came up through a breach: it never walks.
    rage: bool,
    phase: f32,
    /// Player it sees.
    sees: u32,
    stuck: f32,
    was: P2,
    /// Thrown this far, taken up with the next step so that no wall is passed.
    thrown: Vector,
}

/// What this mode knows of a player and nothing else does.
#[derive(Debug, Clone, Default)]
pub struct Soldier {
    pub id: u32,
    pub infected: f32,
    pub biter: u32,
    pub shove: f32,
    bite_t: f32,
    saved: f32,
    spared: f32,
    swiped: f32,
    pub syringe: bool,
    pub ammo_cd: f32,
    hold: f32,
    need: f32,
    /// What the hold is for: 1000 + zone a med station, 2000 + zone a crate, else a player.
    what: u32,
    pub mg: usize,
    laser: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Outpost {
    pub operator: u32,
    pub yaw: f32,
    pub pitch: f32,
    pub heat: f32,
    pub steam: f32,
    cd: f32,
    firing: bool,
    pub flood: f32,
    pub flood_cd: f32,
    pub armed: bool,
    pub clay_cd: f32,
    pub med_cd: f32,
}

#[derive(Debug, Clone, Default)]
pub struct Pressure {
    pub value: f32,
    pub tremor: bool,
    pub overrun: bool,
}

#[derive(Debug, Default)]
pub struct Redline {
    pub list: Vec<Zombie>,
    pub squad: Vec<Soldier>,
    pub posts: [Outpost; 5],
    pub zones: [Pressure; 5],
    pub heat: f32,
    pub enraged: bool,
    pub hottest: Vector,
    /// Seconds since something loud, and since a shot.
    silent: f32,
    next: u32,
    spawn_t: f32,
    bash: BTreeMap<u32, f32>,
    last_post: usize,
    held: [f32; 5],
    pub kills: u32,
    pub rotated: u16,
    pub cured: u16,
    pub turned: u8,
    pub t: f32,
    /// For tests and checks: nothing comes by itself.
    pub calm: bool,
}

fn flat(v: Vector) -> P2 {
    [v.x, v.z]
}
fn gap(a: Vector, b: Vector) -> f32 {
    (a.x - b.x).hypot(a.z - b.z)
}
fn wrap(a: f32) -> f32 {
    (a + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI
}
fn sees(sim: &Sim, from: Vector, to: Vector) -> bool {
    let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
    sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(from, to - from), 1.0, true).is_none()
}
pub fn scale(players: usize) -> Scale {
    PLAN.scaling[players.clamp(1, 3) - 1]
}
/// What stands in the hands here, for the client.
pub fn arsenal() -> [WeaponDef; 4] {
    let mut all = WEAPONS;
    all[0] = WeaponDef { mag: tune::get(T::RlRifleMag) as u16, reserve: tune::get(T::RlRifleReserve) as u16, dmg: tune::get(T::RlRifleTorso), interval: tune::get(T::RlRifleInterval), auto: true, ..all[0] };
    all[1] = WeaponDef { mag: tune::get(T::RlPistolMag) as u16, reserve: tune::get(T::RlPistolReserve) as u16, dmg: tune::get(T::RlPistolTorso), ..all[1] };
    all
}
/// Points a hit takes: rifle and pistol by where it lands, everything else what it brings.
fn worth(weapon: u8, zone: HitZone, raw: f32) -> f32 {
    use HitZone::*;
    let t = match (weapon, zone) {
        (1, Head) => T::RlRifleHead,
        (1, Torso) => T::RlRifleTorso,
        (1, Leg) => T::RlRifleLeg,
        (2, Head) => T::RlPistolHead,
        (2, Torso) => T::RlPistolTorso,
        (2, Leg) => T::RlPistolLeg,
        (MG, Head) => T::RlMgHead,
        (MG, Torso | Leg) => T::RlMgTorso,
        _ => return raw,
    };
    tune::get(t)
}
/// Weapon number of a mounted gun. Nobody carries one.
const MG: u8 = 9;

impl Zombie {
    fn max(&self) -> f32 {
        tune::get(if self.variant == V::TurnedTeammate { T::RlTurnedHealth } else { T::RlHealth })
    }
    pub fn height(&self) -> f32 {
        HEIGHT[!self.legs as usize]
    }
    fn target(&self) -> Target {
        Target { id: self.id, pos: self.pos, radius: RADIUS, height: self.height() }
    }
    /// Where a shot along `dir` through `at` really goes in. The head is narrower than the body the ray was tested against.
    fn zone(&self, at: Vector, dir: Vector) -> HitZone {
        let up = (at.y - self.pos.y) / self.height();
        let (dx, dz) = (self.pos.x - at.x, self.pos.z - at.z);
        let side = (dx * dir.z - dz * dir.x).abs() / dir.x.hypot(dir.z).max(1e-3);
        if !self.legs {
            return if up > 0.45 && side < 0.3 { HitZone::Head } else { HitZone::Torso };
        }
        if up > 0.82 && side < 0.24 { HitZone::Head } else if up < 0.42 { HitZone::Leg } else { HitZone::Torso }
    }
}

impl Redline {
    /// A new run: everybody armed, nobody bitten, four guns cold.
    pub fn start(&mut self, sim: &mut Sim) {
        *self = Redline { next: 50_000, spawn_t: 4.0, silent: 9.0, ..Default::default() };
        for z in 1..5 {
            self.posts[z].yaw = PLAN.zones[z].yaw;
        }
        self.muster(sim);
    }

    /// Whoever is new here gets what everybody has.
    fn muster(&mut self, sim: &mut Sim) {
        self.squad.retain(|s| sim.players.iter().any(|p| p.pid == s.id));
        for p in &mut sim.players {
            if !self.squad.iter().any(|s| s.id == p.pid) {
                (p.sector, p.burst, p.pinned, p.tainted) = (true, false, false, false);
                p.refill();
                p.nades = [3, 0];
                self.squad.push(Soldier { id: p.pid, syringe: true, laser: true, ..Default::default() });
            }
        }
    }

    pub fn rifle(&mut self, sim: &mut Sim, i: usize, burst: bool, laser: bool) {
        let p = &mut sim.players[i];
        if p.sector {
            (p.burst, p.burst_left) = (burst, 0);
            if let Some(s) = self.squad.iter_mut().find(|s| s.id == p.pid) {
                s.laser = laser;
            }
        }
    }

    pub fn end(&self) -> RedlineEnd {
        RedlineEnd { survived: self.t, kills: self.kills, rotated: self.rotated, cured: self.cured, turned: self.turned }
    }

    pub fn zombies(&self) -> Vec<ZombieSnap> {
        self.list.iter().map(|z| ZombieSnap { id: z.id, variant: z.variant, state: z.state, p: z.pos.into(), yaw: z.yaw, legs: z.legs, of: z.of }).collect()
    }

    pub fn snap(&self, sim: &Sim) -> RedlineSnap {
        RedlineSnap {
            heat: self.heat,
            hottest: self.hottest.into(),
            enraged: self.enraged,
            zones: self.zones.iter().map(|z| PressureSnap { pressure: z.value, tremor: z.tremor, overrun: z.overrun }).collect(),
            mgs: (1..5).map(|z| { let p = &self.posts[z]; MgSnap { zone: z as u8, operator: p.operator, yaw: p.yaw, pitch: p.pitch, heat: p.heat, steam: p.steam, firing: p.firing } }).collect(),
            gear: self.posts.iter().map(|p| OutpostSnap { flood: p.flood, flood_cd: p.flood_cd, armed: p.armed, clay_cd: p.clay_cd, med_cd: p.med_cd }).collect(),
            squad: self.squad.iter().map(|s| SoldierSnap { id: s.id, infected: s.infected, biter: s.biter, shove: s.shove, syringe: s.syringe, ammo_cd: s.ammo_cd, hold: if s.need > 0.0 { (s.hold / s.need).min(1.0) } else { 0.0 }, burst: sim.index(s.id).is_some_and(|i| sim.players[i].burst), laser: s.laser }).collect(),
            kills: self.kills,
            rotated: self.rotated,
            cured: self.cured,
            turned: self.turned,
        }
    }

    /// How many there should be now.
    pub fn wanted(&self, players: usize) -> usize {
        let n = (tune::get(T::RlStart) + (self.t / 60.0).floor() * tune::get(T::RlGrowth)) * scale(players).cap;
        let most = (tune::get(T::RlCap) * scale(players).cap).round();
        (n.round().clamp(6.0, 35.0)).min(most.max(1.0)) as usize
    }

    pub fn spawn(&mut self, variant: V, at: Vector, rage: bool, of: u32) -> u32 {
        self.next += 1;
        let mut z = Zombie { id: self.next, variant, pos: at, yaw: 0.0, hp: 0.0, state: Z::Prowling, legs: true, of, leg_hurt: 0.0, torso_hits: 0, head_hits: 0, daze: 0.0, bite_cd: 0.0, swipe_cd: 0.0, rage, phase: (self.next % 64) as f32 * 0.7, sees: 0, stuck: 0.0, was: flat(at), thrown: Vector::ZERO };
        z.hp = z.max();
        self.list.push(z);
        self.next
    }

    // ---------- what the squad does to them ----------

    /// Before `EnemySystem::tick`, which would throw these away: it knows nobody by these numbers.
    pub fn hits(&mut self, sim: &mut Sim) {
        for h in std::mem::take(&mut sim.enemy_hits) {
            self.hit(sim, h);
        }
    }

    fn hit(&mut self, sim: &mut Sim, h: Hit) {
        let Some(k) = self.list.iter().position(|z| z.id == h.id) else { return };
        let z = &mut self.list[k];
        let zone = z.zone(h.at, h.dir);
        let dmg = worth(h.weapon, zone, h.dmg);
        z.hp -= dmg;
        let turned = z.variant == V::TurnedTeammate;
        let mut off = false;
        match zone {
            HitZone::Head => {
                z.head_hits += 1;
                off = z.hp <= 0.0;
                if h.weapon == 2 && z.head_hits == 1 && sim.rng.f() < FLINCH_ODDS {
                    z.daze = z.daze.max(FLINCH);
                }
            }
            HitZone::Leg if z.legs => {
                z.leg_hurt += dmg;
                if z.leg_hurt >= z.max() * SHEAR - 1e-3 {
                    (z.legs, off) = (false, true);
                }
            }
            _ => {
                z.torso_hits += 1;
                if h.weapon == 1 && z.torso_hits == 3 && !turned {
                    z.daze = z.daze.max(TUMBLE);
                }
            }
        }
        let dead = z.hp <= 1e-3;
        let push = Vector::new(h.dir.x, 0.0, h.dir.z).normalize_or_zero() * if z.daze > 0.0 { 0.35 } else { 0.08 };
        z.thrown += push;
        let (id, variant) = (z.id, z.variant);
        sim.events.push(GameEvent::Gore { id, variant, zone, p: h.at.into(), dir: h.dir.into(), off, dead });
        // A friend shoots it off somebody.
        if let Some(s) = self.squad.iter_mut().find(|s| s.biter == id && s.id != h.by) {
            s.saved += dmg;
        }
        if dead {
            self.kills += 1;
            self.list.remove(k);
        }
    }

    // ---------- one tick ----------

    /// After `EnemySystem::tick`, with its map of ways. Only while the match runs.
    pub fn tick(&mut self, sim: &mut Sim, nav: &mut Nav, dt: f32) {
        self.t += dt;
        self.muster(sim);
        let players = sim.scaling.players as usize;
        if players == 1 && (self.t / INJECTOR_EVERY).floor() > ((self.t - dt) / INJECTOR_EVERY).floor() {
            crate::solo::grant(sim);
        }
        self.switches(sim);
        self.guns(sim, dt);
        self.claymores(sim);
        self.holds(sim, players, dt);
        self.noise(sim, dt);
        self.ground(sim, dt);
        self.minds(sim, nav, dt);
        self.bites(sim, players, dt);
        self.fever(sim, dt);
        if !self.calm {
            self.reinforce(sim, nav, players, dt);
        }
        for z in &self.list {
            sim.targets.push(z.target());
            sim.threats.push(Threat { pos: z.pos, scare: if self.enraged || z.of != 0 { 0.8 } else { 0.55 }, sees: z.sees });
        }
    }

    /// Everything one press does. `interact.rs` has found out who reaches what.
    fn switches(&mut self, sim: &mut Sim) {
        let uses: Vec<(u32, InteractKind, usize)> = sim.events.iter().filter_map(|e| match e {
            GameEvent::Interact { by, what, key, .. } => Some((*by, *what, key.rsplit('_').next()?.parse().ok()?)),
            _ => None,
        }).filter(|u| u.2 < 5).collect();
        for (by, what, zone) in uses {
            let g = &mut self.posts[zone];
            match what {
                InteractKind::Mg if g.operator == 0 => {
                    let Some(i) = sim.index(by) else { continue };
                    let Some(s) = self.squad.iter_mut().find(|s| s.id == by && s.biter == 0) else { continue };
                    let [side, ahead] = PLAN.outpost.mg;
                    let [x, z] = PLAN.spot(zone, [side, ahead - 0.95]);
                    let p = &mut sim.players[i];
                    (g.operator, s.mg, p.pinned, p.taps) = (by, zone, true, 0);
                    let (yaw, pitch) = (p.m.yaw, p.m.pitch);
                    p.m.vel = Vector::ZERO;
                    p.m.pos = Vector::new(x, sim.data.height_at(x, z) + 0.03, z);
                    (p.m.yaw, p.m.pitch) = (yaw, pitch);
                }
                InteractKind::FloodSwitch if g.flood_cd <= 0.0 => {
                    g.flood = tune::get(T::RlFlood);
                    g.flood_cd = g.flood + tune::get(T::RlFloodRest);
                }
                InteractKind::ClaymoreSwitch if !g.armed && g.clay_cd <= 0.0 => g.armed = true,
                _ => {}
            }
        }
    }

    fn dismount(&mut self, sim: &mut Sim, s: usize) {
        let zone = std::mem::take(&mut self.squad[s].mg);
        if zone != 0 {
            (self.posts[zone].operator, self.posts[zone].firing) = (0, false);
        }
        if let Some(i) = sim.index(self.squad[s].id) {
            sim.players[i].pinned = false;
        }
    }

    fn guns(&mut self, sim: &mut Sim, dt: f32) {
        for g in &mut self.posts {
            for t in [&mut g.flood, &mut g.flood_cd, &mut g.clay_cd, &mut g.med_cd] {
                *t = (*t - dt).max(0.0);
            }
        }
        for s in 0..self.squad.len() {
            let zone = self.squad[s].mg;
            if zone == 0 {
                continue;
            }
            let Some(i) = sim.index(self.squad[s].id) else { continue };
            let p = &mut sim.players[i];
            if !p.alive() || !p.connected || std::mem::take(&mut p.taps) > 0 {
                self.dismount(sim, s);
            }
        }
        for zone in 1..5 {
            let who = self.posts[zone].operator;
            let i = sim.index(who);
            let g = &mut self.posts[zone];
            g.steam = (g.steam - dt).max(0.0);
            g.cd = (g.cd - dt).max(-dt);
            let pull = i.is_some_and(|i| sim.players[i].input.fire) && g.steam <= 0.0;
            g.firing = pull;
            if let Some(i) = i {
                let (out, m) = (PLAN.zones[zone].yaw, &sim.players[i].m);
                g.yaw = wrap(out + wrap(m.yaw - out).clamp(-MG_YAW.to_radians(), MG_YAW.to_radians()));
                g.pitch = m.pitch.clamp(MG_PITCH[0].to_radians(), MG_PITCH[1].to_radians());
            } else if who != 0 {
                g.operator = 0;
            }
            if !pull {
                g.heat = (g.heat - tune::get(T::RlMgCool) * dt).max(0.0);
                continue;
            }
            while self.posts[zone].cd <= 0.0 && self.posts[zone].steam <= 0.0 {
                let g = &mut self.posts[zone];
                g.cd += tune::get(T::RlMgInterval).max(0.02);
                g.heat += tune::get(T::RlMgHeat);
                if g.heat >= 100.0 {
                    (g.heat, g.steam, g.firing) = (100.0, tune::get(T::RlMgSteam), false);
                }
                self.round(sim, zone, who);
            }
        }
    }

    /// One round of a mounted gun. It goes through one body and stops in the next.
    fn round(&mut self, sim: &mut Sim, zone: usize, by: u32) {
        let g = &self.posts[zone];
        let [x, z] = PLAN.spot(zone, PLAN.outpost.mg);
        let shake = |u: f32| (u - 0.5) * 0.024;
        let dir = aim_dir(g.yaw + shake(sim.rng.f()), g.pitch + shake(sim.rng.f()));
        let from = Vector::new(x, sim.data.height_at(x, z) + MG_HIGH, z) + dir * 0.6;
        let step = dir * MG_RANGE;
        let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP));
        let mut end = sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(from, step), 1.0, true).map_or(1.0, |h| h.1);
        let mut bodies: Vec<(f32, u32, bool)> = self.list.iter().filter_map(|z| ray_target(from, step, &z.target()).map(|k| (k, z.id, false))).collect();
        bodies.extend(sim.players.iter().filter(|p| p.pid != by && p.connected && !p.dead).filter_map(|p| ray_target(from, step, &Target { id: p.pid, pos: p.m.pos, radius: CAPSULE_RADIUS, height: p.m.height }).map(|k| (k, p.pid, true))));
        bodies.retain(|b| b.0 < end);
        bodies.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (n, (k, id, friend)) in bodies.into_iter().take(PIERCE).enumerate() {
            let at = from + step * k;
            if n + 1 == PIERCE {
                end = k;
            }
            if friend {
                if let Some(t) = sim.index(id) {
                    combat::damage(sim, t, by, MG, tune::get(T::RlMgTorso), at, dir, 1.0, 0.0);
                }
            } else {
                self.hit(sim, Hit { id, by, weapon: MG, dmg: 0.0, at, dir, knock: 1.0 });
            }
        }
        sim.events.push(GameEvent::MgShot { zone: zone as u8, by, p: from.into(), to: (from + step * end).into() });
        make_noise(sim, NoiseKind::Gunshot, by, from, 60.0);
        self.loud(tune::get(T::RlHeatMg), from);
    }

    fn claymores(&mut self, sim: &mut Sim) {
        for zone in 1..5 {
            if !self.posts[zone].armed {
                continue;
            }
            let [x, z] = PLAN.spot(zone, PLAN.outpost.claymore);
            let at = Vector::new(x, sim.data.height_at(x, z) + 0.3, z);
            let out = aim_dir(PLAN.zones[zone].yaw, 0.0) * -1.0;
            let within = |p: Vector, r: f32| {
                let to = Vector::new(p.x - at.x, 0.0, p.z - at.z);
                let d = to.length();
                (d < r && (d < 0.4 || to.dot(out) / d > 45f32.to_radians().cos())).then_some(d)
            };
            if !self.list.iter().any(|z| within(z.pos, CLAY_NEAR).is_some()) {
                continue;
            }
            (self.posts[zone].armed, self.posts[zone].clay_cd) = (false, tune::get(T::RlClayRest));
            let (reach, dmg) = (tune::get(T::RlClayRange), tune::get(T::RlClayDamage));
            let mut near: Vec<(f32, u32, Vector)> = self.list.iter().filter_map(|z| within(z.pos, reach).map(|d| (d, z.id, z.pos))).collect();
            near.sort_by(|a, b| a.0.total_cmp(&b.0));
            for (_, id, p) in near.into_iter().take(CLAY_MOST) {
                let dir = (p + Vector::Y * 0.6 - at).normalize_or_zero();
                self.hit(sim, Hit { id, by: 0, weapon: 0, dmg, at: p + Vector::Y * 0.9, dir, knock: 8.0 });
            }
            for t in 0..sim.players.len() {
                let p = &sim.players[t];
                if p.connected && !p.dead && within(p.m.pos, reach).is_some() {
                    // Their own mine: the share of friendly fire.
                    let (c, share) = (p.center(), tune::get(T::RlFriendly));
                    combat::damage(sim, t, 0, 0, dmg * share, c, (c - at).normalize_or_zero(), 5.0, 2.0);
                }
            }
            sim.events.push(GameEvent::Claymore { zone: zone as u8, p: at.into(), yaw: wrap(PLAN.zones[zone].yaw + std::f32::consts::PI) });
            make_noise(sim, NoiseKind::Gunshot, 0, at, 70.0);
            self.loud(tune::get(T::RlHeatClay), at);
        }
    }

    /// What is held down: a med station, a crate, a friend's arm. Letting go or looking for something else starts it again.
    fn holds(&mut self, sim: &mut Sim, players: usize, dt: f32) {
        for s in 0..self.squad.len() {
            self.squad[s].ammo_cd = (self.squad[s].ammo_cd - dt).max(0.0);
            let Some(i) = sim.index(self.squad[s].id) else { continue };
            let p = &sim.players[i];
            let me = &self.squad[s];
            let free = p.alive() && p.connected && p.input.revive && !p.pinned && !p.reviving && p.carrying == 0;
            let near = |kind: InteractKind| {
                sim.data.interacts.iter().filter(|t| t.kind == kind).filter_map(|t| {
                    let d = (Vector::from(t.p) - p.eye()).length();
                    (d <= INTERACT_RANGE).then(|| (d, t.key.rsplit('_').next().and_then(|n| n.parse::<usize>().ok()).unwrap_or(0)))
                }).min_by(|a, b| a.0.total_cmp(&b.0)).map(|a| a.1)
            };
            let mut job = None;
            if free {
                let hurt = me.infected > 0.0 || p.hp < MAX_HP;
                job = near(InteractKind::Med).filter(|&z| hurt && self.posts[z].med_cd <= 0.0).map(|z| (1000 + z as u32, scale(players).med));
                let short = |w: usize| p.reserve[w] < tune::get([T::RlRifleReserve, T::RlPistolReserve][w]) as u16 || p.mag[w] < p.cap(w);
                job = job.or_else(|| near(InteractKind::AmmoCrate).filter(|_| me.ammo_cd <= 0.0 && (short(0) || short(1) || p.nades[0] < 3)).map(|z| (2000 + z as u32, tune::get(T::RlAmmoTime))));
                if me.syringe {
                    let friend = self.squad.iter().filter(|o| o.id != me.id && o.infected > 0.0).filter_map(|o| {
                        let q = &sim.players[sim.index(o.id)?];
                        let d = (q.m.pos - p.m.pos).length();
                        (!q.dead && d <= REVIVE_RANGE).then_some((d, o.id))
                    }).min_by(|a, b| a.0.total_cmp(&b.0));
                    job = job.or(friend.map(|f| (f.1, tune::get(T::RlSyringeTime))));
                }
            }
            let me = &mut self.squad[s];
            let Some((what, need)) = job else {
                (me.hold, me.need, me.what) = (0.0, 0.0, 0);
                continue;
            };
            if me.what != what {
                (me.hold, me.what) = (0.0, what);
            }
            me.need = need;
            me.hold += dt;
            if me.hold < need - 1e-4 {
                continue;
            }
            (me.hold, me.need, me.what) = (0.0, 0.0, 0);
            let by = me.id;
            match what {
                1000..2000 => {
                    self.posts[what as usize - 1000].med_cd = tune::get(T::RlMedRest);
                    self.cure(sim, by, by);
                }
                2000.. => {
                    me.ammo_cd = tune::get(T::RlAmmoRest);
                    let p = &mut sim.players[i];
                    p.refill();
                    p.nades[0] = p.nades[0].max(3);
                }
                _ => {
                    me.syringe = false;
                    self.cure(sim, what, by);
                }
            }
        }
    }

    fn cure(&mut self, sim: &mut Sim, target: u32, by: u32) {
        let (Some(s), Some(i)) = (self.squad.iter_mut().find(|s| s.id == target), sim.index(target)) else { return };
        let was = std::mem::take(&mut s.infected) > 0.0;
        let p = &mut sim.players[i];
        p.tainted = false;
        if p.alive() {
            p.hp = (p.hp + tune::get(T::RlCureHp)).min(MAX_HP);
        }
        if was {
            self.cured += 1;
            sim.events.push(GameEvent::Cured { target, by });
        }
    }

    // ---------- noise and ground ----------

    pub fn loud(&mut self, heat: f32, at: Vector) {
        self.heat = (self.heat + heat).min(100.0);
        self.silent = 0.0;
        if heat >= 2.0 {
            self.hottest = at;
        }
    }

    fn noise(&mut self, sim: &mut Sim, dt: f32) {
        self.silent += dt;
        let shots: Vec<(f32, [f32; 3])> = sim.events.iter().filter_map(|e| match e {
            GameEvent::ShotFx { weapon: 1, p, .. } => Some((T::RlHeatRifle, *p)),
            GameEvent::ShotFx { weapon: 2, p, .. } => Some((T::RlHeatPistol, *p)),
            _ => None,
        }).map(|(t, p)| (tune::get(t), p)).collect();
        for (h, p) in shots {
            self.loud(h, p.into());
        }
        // A flare counts once, in the tick it leaves the hand.
        let flares: Vec<Vector> = sim.thrown.iter().filter(|t| t.kind == ThrowKind::Flare && t.fresh).map(|t| t.pos).collect();
        sim.thrown.iter_mut().for_each(|t| t.fresh = false);
        for p in flares {
            self.loud(tune::get(T::RlHeatFlare), p);
        }
        for p in sim.players.iter().filter(|p| huntable(p) && !p.pinned) {
            let v = p.m.vel.x.hypot(p.m.vel.z);
            if v < 0.5 || p.m.crouched() {
                continue;
            }
            if p.running() {
                self.heat = (self.heat + 2.5 * dt).min(100.0);
                self.silent = self.silent.min(0.5);
            } else if self.heat < 15.0 {
                self.heat = (self.heat + 0.2 * dt).min(15.0);
            }
        }
        let cool = if self.silent > 1.0 { tune::get(T::RlHeatCool) } else { tune::get(T::RlHeatCool) / 3.0 };
        self.heat = (self.heat - cool * dt).max(0.0);
        let was = self.enraged;
        self.enraged = self.heat >= if was { tune::get(T::RlHeatOff) + 1e-3 } else { tune::get(T::RlHeatOn) };
        if was != self.enraged {
            sim.events.push(GameEvent::Redline { what: if self.enraged { "enraged" } else { "calm" }, zone: PLAN.zone_at(self.hottest.x, self.hottest.z).unwrap_or(0) as u8, p: self.hottest.into() });
        }
    }

    fn ground(&mut self, sim: &mut Sim, dt: f32) {
        let mut inside = [false; 5];
        for p in sim.players.iter().filter(|p| p.connected && p.alive()) {
            if let Some(z) = PLAN.zone_at(p.m.pos.x, p.m.pos.z) {
                inside[z] = true;
            }
        }
        for z in 0..5 {
            let rate = if !inside[z] { -tune::get(T::RlEase) } else { tune::get(if z == 0 { T::RlPressHub } else { T::RlPressPost }) };
            let c = &mut self.zones[z];
            c.value = (c.value + rate * dt).clamp(0.0, 100.0);
            let was = (c.tremor, c.overrun);
            c.tremor = c.value >= 65.0;
            c.overrun = if was.1 { c.value > 35.0 } else { c.value >= 95.0 };
            let [x, y] = PLAN.zones[z].p;
            let mut say = |what| sim.events.push(GameEvent::Redline { what, zone: z as u8, p: [x, 0.0, y] });
            if c.tremor && !was.0 && !c.overrun {
                say("tremor");
            }
            if c.overrun && !was.1 {
                say("overrun");
            }
            if was.1 && !c.overrun {
                say("clear");
                // The bunker has its doors back, open.
                if z == 0 {
                    for b in sim.breakables.iter_mut().filter(|b| b.kind == BreakableKind::Door && b.hp <= 0.0) {
                        (b.hp, b.on) = (breakables::hit_points(b.kind), true);
                        sim.breakables_changed = true;
                    }
                }
            }
            self.held[z] = if inside[z] { self.held[z] + dt } else { 0.0 };
            if z != 0 && z != self.last_post && self.held[z] >= ROTATE_SEC {
                self.last_post = z;
                self.rotated += 1;
                self.squad.iter_mut().for_each(|s| s.syringe = true);
                sim.events.push(GameEvent::Redline { what: "rotation", zone: z as u8, p: [x, 0.0, y] });
            }
        }
    }

    // ---------- what they do ----------

    fn minds(&mut self, sim: &mut Sim, nav: &mut Nav, dt: f32) {
        let (enraged, heat, hottest, tick) = (self.enraged, self.heat, self.hottest, sim.tick);
        let mut pushed: Vec<u32> = vec![];
        let mut list = std::mem::take(&mut self.list);
        let biting: Vec<(u32, u32)> = self.squad.iter().filter(|s| s.biter != 0).map(|s| (s.biter, s.id)).collect();
        for z in &mut list {
            for t in [&mut z.daze, &mut z.bite_cd, &mut z.swipe_cd] {
                *t = (*t - dt).max(0.0);
            }
            if let Some((_, pid)) = biting.iter().find(|b| b.0 == z.id) {
                z.state = Z::LungeBite;
                if let Some(i) = sim.index(*pid) {
                    let to = sim.players[i].m.pos - z.pos;
                    z.yaw = to.x.atan2(to.z);
                }
                continue;
            }
            let near = sim.players.iter().filter(|p| huntable(p)).map(|p| (gap(p.m.pos, z.pos), p.pid, p.m.pos, p.eye())).min_by(|a, b| a.0.total_cmp(&b.0));
            let Some((d, pid, at, eye)) = near else {
                z.state = if z.legs { Z::Prowling } else { Z::LeglessCrawl };
                continue;
            };
            let level = (at.y - z.pos.y).abs() < 1.6;
            if (tick + z.id as u64).is_multiple_of(5) {
                let reach = if enraged && z.of == 0 { SIGHT_RAGE } else { SIGHT };
                z.sees = if d < SMELL && level || d < reach && sees(sim, z.pos + Vector::Y * z.height() * 0.9, eye) { pid } else { 0 };
            }
            let turned = z.of != 0;
            let hot = heat > HEARD && gap(hottest, z.pos) > 3.0;
            let run = turned || z.rage || z.sees != 0 || hot || d > 45.0;
            let goal = if z.sees != 0 || turned || !hot { at } else { hottest };
            let mut speed = if turned { tune::get(T::RlTurnedSpeed) } else if enraged || z.rage { tune::get(T::RlRageSpeed) } else { tune::get(T::RlSpeed) };
            if !run {
                speed *= 0.45;
            }
            if !z.legs {
                speed = speed.min(if turned { 3.8 } else { tune::get(T::RlCrawlSpeed) });
            }
            z.state = if !z.legs { Z::LeglessCrawl } else if !run { Z::Prowling } else if turned || enraged || z.rage { Z::EnragedSprint } else { Z::SoundConverging };
            if z.daze > 0.0 || (d < 0.95 && level) {
                (z.stuck, z.was) = (0.0, flat(z.pos));
                let to = at - z.pos;
                z.yaw = to.x.atan2(to.z);
                continue;
            }
            let p = flat(z.pos);
            let Some(go) = nav.steer(p, flat(goal), 0) else {
                z.stuck += dt;
                continue;
            };
            // From side to side, where there is room for it.
            let sway = if d > 3.0 && nav.gap(p, RADIUS) > 0.7 { (self.t * WEAVE[1] + z.phase).cos() * WEAVE[0] * WEAVE[1] / tune::get(T::RlSpeed).max(1.0) } else { 0.0 };
            let (dx, dz) = (go[0] - go[1] * sway, go[1] + go[0] * sway);
            z.pos.x += dx * speed * dt;
            z.pos.z += dz * speed * dt;
            let want = dx.atan2(dz);
            z.yaw = wrap(z.yaw + wrap(want - z.yaw) * (dt * 11.0).min(1.0));
            // A shut blast door takes one of them as long as ten.
            if let Some(id) = nav.door([z.pos.x, z.pos.z], RADIUS) && !pushed.contains(&id) {
                pushed.push(id);
            }
        }
        // Not into each other.
        for a in 0..list.len() {
            for b in a + 1..list.len() {
                let (dx, dz) = (list[b].pos.x - list[a].pos.x, list[b].pos.z - list[a].pos.z);
                let d = dx.hypot(dz);
                if d < 0.68 && (list[a].pos.y - list[b].pos.y).abs() < 1.2 {
                    let (nx, nz) = if d > 1e-3 { (dx / d, dz / d) } else { (list[a].phase.sin(), list[a].phase.cos()) };
                    let by = (0.68 - d) * 0.35;
                    (list[a].pos.x, list[a].pos.z) = (list[a].pos.x - nx * by, list[a].pos.z - nz * by);
                    (list[b].pos.x, list[b].pos.z) = (list[b].pos.x + nx * by, list[b].pos.z + nz * by);
                }
            }
        }
        for z in &mut list {
            let t = std::mem::replace(&mut z.thrown, Vector::ZERO).clamp_length_max(0.9);
            let mut p = [z.pos.x + t.x, z.pos.z + t.z];
            // In small steps: a push is never through anything.
            if t != Vector::ZERO {
                p = flat(z.pos);
                for _ in 0..4 {
                    p = [p[0] + t.x * 0.25, p[1] + t.z * 0.25];
                    nav.resolve(&mut p, RADIUS);
                }
            }
            for q in sim.players.iter().filter(|q| huntable(q) && (q.m.pos.y - z.pos.y).abs() < 1.4) {
                let (dx, dz) = (p[0] - q.m.pos.x, p[1] - q.m.pos.z);
                let (d, min) = (dx.hypot(dz), RADIUS + CAPSULE_RADIUS);
                if d < min {
                    let (nx, nz) = if d > 1e-3 { (dx / d, dz / d) } else { (z.phase.sin(), z.phase.cos()) };
                    p = [q.m.pos.x + nx * min, q.m.pos.z + nz * min];
                }
            }
            nav.resolve(&mut p, RADIUS);
            z.pos = Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]);
            // Progress is measured over a second, so that swaying on the spot is none.
            if (tick + z.id as u64).is_multiple_of(TICK_HZ as u64) {
                let moved = (z.pos.x - z.was[0]).hypot(z.pos.z - z.was[1]);
                z.stuck = if moved > 0.5 { 0.0 } else { z.stuck + 1.0 };
                z.was = p;
            }
        }
        self.list = list;
        let all: Vec<u32> = self.bash.keys().copied().collect();
        for id in all.into_iter().filter(|id| !pushed.contains(id)) {
            self.bash.remove(&id);
        }
        for id in pushed {
            let Some(k) = sim.breakables.iter().position(|b| b.id == id && b.collider.is_some()) else { continue };
            let t = self.bash.entry(id).or_insert(0.0);
            *t += dt;
            if *t >= 0.5 {
                *t -= 0.5;
                sim.bashed.insert(id, 1.5);
                sim.hitter = 0;
                let d = &sim.data.breakables[k];
                let at = Vector::new(d.p[0], d.p[1] + 1.2, d.p[2]);
                let blow = breakables::hit_points(sim.breakables[k].kind) * 0.5 / tune::get(T::RlDoor).max(0.5) + 1e-3;
                breakables::damage(sim, k, blow, at, Vector::new(-at.x, 0.0, -at.z).normalize_or_zero() * 6.0);
                make_noise(sim, NoiseKind::Door, 0, at, 18.0);
            }
        }
    }

    fn bites(&mut self, sim: &mut Sim, players: usize, dt: f32) {
        for s in 0..self.squad.len() {
            let me = &mut self.squad[s];
            (me.spared, me.swiped) = ((me.spared - dt).max(0.0), (me.swiped - dt).max(0.0));
            let Some(i) = sim.index(me.id) else { continue };
            if me.biter == 0 {
                continue;
            }
            me.bite_t += dt;
            let taps = std::mem::take(&mut sim.players[i].taps);
            me.shove = (me.shove + taps as f32 / scale(players).taps as f32).min(1.0);
            let off = me.shove >= 1.0 - 1e-3 || me.saved >= SAVE_DMG || !self.list.iter().any(|z| z.id == me.biter);
            let gone = !sim.players[i].alive() || !sim.players[i].connected;
            if off || gone || me.bite_t >= tune::get(T::RlBiteTime) {
                self.release(sim, s, i, off || gone);
            }
        }
        for k in 0..self.list.len() {
            let z = &self.list[k];
            if z.daze > 0.0 || z.state == Z::LungeBite {
                continue;
            }
            let near = (0..sim.players.len()).filter(|&i| huntable(&sim.players[i]) && (sim.players[i].m.pos.y - z.pos.y).abs() < 1.2).map(|i| (gap(sim.players[i].m.pos, z.pos), i)).min_by(|a, b| a.0.total_cmp(&b.0));
            let Some((_, i)) = near.filter(|n| n.0 < REACH) else { continue };
            let pid = sim.players[i].pid;
            let Some(s) = self.squad.iter().position(|s| s.id == pid) else { continue };
            let me = &self.squad[s];
            let (id, variant, at, bite) = (z.id, z.variant, z.pos, z.bite_cd <= 0.0 && me.biter == 0 && me.spared <= 0.0);
            if !bite && (z.swipe_cd > 0.0 || me.swiped > 0.0) || !sees(sim, at + Vector::Y * z.height() * 0.8, sim.players[i].center()) {
                continue;
            }
            let c = sim.players[i].center();
            let dir = Vector::new(c.x - at.x, 0.0, c.z - at.z).normalize_or_zero();
            self.list[k].swipe_cd = SWIPE_EVERY;
            self.squad[s].swiped = SWIPE_GAP;
            if !bite {
                combat::damage(sim, i, 0, 0, tune::get(T::RlSwipe), c, dir, 0.6, 0.0);
                continue;
            }
            self.dismount(sim, s);
            let me = &mut self.squad[s];
            (me.biter, me.bite_t, me.shove, me.saved) = (id, 0.0, 0.0, 0.0);
            me.infected = if me.infected > 0.0 { (me.infected - tune::get(T::RlBiteCut)).max(3.0) } else { tune::get(T::RlMinute) };
            let p = &mut sim.players[i];
            (p.pinned, p.tainted, p.taps, p.reload_t) = (true, true, 0, 0.0);
            self.list[k].state = Z::LungeBite;
            sim.events.push(GameEvent::Bite { target: pid, id, variant, what: "grab" });
            combat::damage(sim, i, 0, 0, tune::get(T::RlBite), c, dir, 0.0, 0.0);
        }
    }

    /// Off: they are rid of it. Else it has had its mouthful.
    fn release(&mut self, sim: &mut Sim, s: usize, i: usize, off: bool) {
        let me = &mut self.squad[s];
        let (id, target) = (std::mem::take(&mut me.biter), me.id);
        (me.spared, me.shove, me.bite_t) = (SPARED, 0.0, 0.0);
        sim.players[i].pinned = false;
        let at = sim.players[i].m.pos;
        let mut variant = V::TrenchCorpse;
        // Whoever stands close is thrown back with it.
        for z in self.list.iter_mut().filter(|z| z.id == id || gap(z.pos, at) < 1.8) {
            if z.id == id {
                (variant, z.bite_cd) = (z.variant, tune::get(T::RlBiteRest));
            }
            let away = Vector::new(z.pos.x - at.x, 0.0, z.pos.z - at.z).normalize_or_zero();
            z.thrown += away * 0.9;
            z.daze = z.daze.max(FLINCH);
        }
        sim.events.push(GameEvent::Bite { target, id, variant, what: if off { "shove" } else { "tear" } });
        if !off {
            let c = sim.players[i].center();
            combat::damage(sim, i, 0, 0, tune::get(T::RlTear), c, Vector::ZERO, 0.0, 0.0);
        }
    }

    /// The minute. Whoever dies with it in them gets up at once.
    fn fever(&mut self, sim: &mut Sim, dt: f32) {
        for s in 0..self.squad.len() {
            let me = &mut self.squad[s];
            if me.infected <= 0.0 {
                continue;
            }
            me.infected = (me.infected - dt).max(0.0);
            let Some(i) = sim.index(me.id) else { continue };
            let dead = sim.players[i].dead;
            if me.infected > 0.0 && !dead {
                continue;
            }
            (me.infected, me.biter) = (0.0, 0);
            self.dismount(sim, s);
            let p = &mut sim.players[i];
            let target = p.pid;
            (p.hp, p.dead, p.downed, p.bleedout, p.revive, p.injector, p.tainted) = (0.0, true, false, 0.0, 0.0, 0, false);
            let at = Vector::new(p.m.pos.x, sim.data.height_at(p.m.pos.x, p.m.pos.z), p.m.pos.z);
            if !dead {
                sim.events.push(GameEvent::PlayerDied { target });
            }
            let id = self.spawn(V::TurnedTeammate, at, true, target);
            self.list.last_mut().unwrap().daze = 1.2;
            self.turned += 1;
            sim.events.push(GameEvent::Turned { target, id });
        }
    }

    // ---------- more of them ----------

    fn reinforce(&mut self, sim: &mut Sim, nav: &Nav, players: usize, dt: f32) {
        let feet: Vec<(Vector, Vector)> = sim.players.iter().filter(|p| huntable(p)).map(|p| (p.m.pos, p.eye())).collect();
        if feet.is_empty() {
            return;
        }
        // Out of the game, or in a corner it does not get out of: gone while nobody looks.
        self.list.retain(|z| {
            let d = feet.iter().map(|f| gap(f.0, z.pos)).fold(f32::MAX, f32::min);
            !(z.of == 0 && (d > LOST || z.stuck >= STUCK && d > 6.0) && z.sees == 0)
        });
        let hot: Vec<usize> = (0..5).filter(|&z| self.zones[z].overrun && feet.iter().any(|f| PLAN.zone_at(f.0.x, f.0.z) == Some(z))).collect();
        self.spawn_t -= dt * if hot.is_empty() { 1.0 } else { tune::get(T::RlRush) };
        if self.spawn_t > 0.0 || self.list.len() >= self.wanted(players) {
            return;
        }
        let pick = |sim: &mut Sim, n: usize| (sim.rng.next_u64() % n as u64) as usize;
        let breach = hot.first().copied();
        for _ in 0..12 {
            let who = match breach {
                Some(z) => feet.iter().position(|f| PLAN.zone_at(f.0.x, f.0.z) == Some(z)).unwrap_or(0),
                None => pick(sim, feet.len()),
            };
            let vent = breach == Some(0) && sim.rng.f() < 0.5;
            let [near, far] = if breach.is_some() { BREACH } else { SPAWN };
            let want = if vent {
                let v = &PLAN.bunker.vents;
                v[pick(sim, v.len())]
            } else {
                let (a, r) = (sim.rng.range(0.0, std::f32::consts::TAU), sim.rng.range(near, far));
                [feet[who].0.x + a.sin() * r, feet[who].0.z + a.cos() * r]
            };
            if sim.data.edge(want[0], want[1]) > sim.data.limit - 1.0 {
                continue;
            }
            let Some([x, z]) = nav.nearest(want, 0) else { continue };
            let at = Vector::new(x, sim.data.height_at(x, z), z);
            let d = feet.iter().map(|f| gap(f.0, at)).fold(f32::MAX, f32::min);
            if d < if vent { 2.2 } else { near - 1.0 } || !vent && d > far + 2.0 {
                continue;
            }
            if breach.is_none() && feet.iter().any(|f| gap(f.0, at) < 60.0 && sees(sim, f.1, at + Vector::Y * 1.4)) {
                continue;
            }
            let odds = if at.y < -2.5 { [1, 6, 2, 1] } else if at.y < -1.0 { [6, 0, 3, 1] } else { [3, 1, 2, 4] };
            let mut roll = pick(sim, 10) as i32;
            let kinds = [V::TrenchCorpse, V::CaveSpelunker, V::BarbedStrangler, V::GasMaskSoldier];
            let variant = kinds.into_iter().zip(odds).find(|(_, n)| { roll -= n; roll < 0 }).map_or(V::TrenchCorpse, |k| k.0);
            self.spawn(variant, at, breach.is_some(), 0);
            self.spawn_t = tune::get(T::RlEvery);
            return;
        }
        self.spawn_t = 0.2;
    }

    // ---------- dev actions ----------

    pub fn dev(&mut self, sim: &mut Sim, i: usize, kind: &str) {
        let (pid, at, yaw) = (sim.players[i].pid, sim.players[i].m.pos, sim.players[i].m.yaw);
        let num = kind.rsplit('_').next().and_then(|n| n.parse::<usize>().ok());
        match kind.split('_').next().unwrap_or("") {
            "calm" => {
                self.calm = !self.calm;
                self.list.clear();
            }
            "full" => {
                for k in self.list.len()..num.unwrap_or(35).min(35) {
                    let a = k as f32 * 2.4;
                    let r = 6.0 + (k % 5) as f32 * 2.0;
                    let p = Vector::new(at.x + a.sin() * r, 0.0, at.z + a.cos() * r);
                    self.spawn([V::TrenchCorpse, V::CaveSpelunker, V::BarbedStrangler, V::GasMaskSoldier][k % 4], Vector::new(p.x, sim.data.height_at(p.x, p.z), p.z), false, 0);
                }
            }
            "ahead" => {
                let p = at + aim_dir(yaw, 0.0) * num.unwrap_or(4) as f32;
                self.spawn(V::TrenchCorpse, p, false, 0);
            }
            "infect" => {
                if let Some(s) = self.squad.iter_mut().find(|s| s.id == pid) {
                    s.infected = num.map_or(60.0, |n| n as f32);
                    sim.players[i].tainted = true;
                }
            }
            "overrun" => self.zones[num.unwrap_or(0).min(4)].value = 96.0,
            "rage" => self.loud(80.0, at),
            "visit" => {
                let z = num.unwrap_or(0).min(4);
                let [x, zz] = PLAN.spot(z, if z == 0 { [2.0, 3.0] } else { [0.0, 5.6] });
                let y = sim.data.height_at(x, zz) + 0.03;
                sim.teleport(i, ([x, y, zz], PLAN.zones[z].yaw));
            }
            "immortal" => sim.truce = !sim.truce,
            _ => {}
        }
    }
}
