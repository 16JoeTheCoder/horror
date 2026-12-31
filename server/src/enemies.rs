//! Monsters: senses, states, attacks, limb health, The Extra, Dead Air and Wrong Camera. Runs once per playing tick after players and bullets, before the snapshot. Bodies are
//! circles on `nav`'s grid at terrain height; nothing here touches the Rapier character controller.
pub mod boss;
pub mod haunt;
mod hoard;
pub mod linger;
pub mod npc;
pub mod predator;
pub mod react;
pub mod widow;

use std::collections::HashMap;

use rapier3d::prelude::*;

use crate::enemies::haunt::archetype;
use crate::tune::{self, G, M, T};
use crate::breakables;
use crate::build;
use crate::combat;
use crate::constants::*;
use crate::design::{DESIGN, EnemyDef};
use crate::extra::{Trails, turn};
use crate::grab::{self, End, Grip};
use crate::nav::{Nav, P2};
use crate::noise::{NoiseEvent, NoiseKind};
use crate::story;
use crate::protocol::{EnemyKind, EnemySnap, EnemyState as S, GameEvent};
use crate::vehicle;
use crate::sim::{PlayerState, Sim};
use crate::world::{G_PLAYER, G_STATIC, WorldData, groups};

/// Senses run this rarely, staggered by monster id.
const SENSE_TICKS: u64 = 6;
/// Seconds a monster still knows where its target went after losing it.
const SCENT: f32 = 4.0;
const GIVE_UP: f32 = 7.0;
const ATTACK_SEC: f32 = 0.35;
const FLEE_SEC: f32 = 3.5;
/// Seconds between two blows on a door.
const BASH_EVERY: f32 = 0.7;
/// Dead Air: how near a monster has to be to the living.
const HIJACK_REACH: f32 = 40.0;
const CORPSE_TICKS: f32 = 0.34;
/// The Lurker keeps this far away until its prey looks elsewhere, the Mimic waits a little farther out.
const LURK_DIST: f32 = 8.5;
const MIMIC_DIST: f32 = 12.0;
const STALK_MAX: f32 = 28.0;
/// Trunks a stalker will hide behind: how far it walks to one, and how near the prey it may stand.
const COVER_WALK: f32 = 7.0;
const COVER_NEAR: f32 = 5.5;
const COVER_FAR: f32 = 18.0;
/// Seconds of being stared at, then of being let go, before it comes.
const STARE: [f32; 2] = [0.6, 0.35];
/// Somebody within this many metres of the ground below wakes what sits above.
const PERCH_REACH: f32 = 2.6;
/// It gets bored, climbs down and hunts like the others.
const PERCH_SEC: f32 = 45.0;
const FALL_SEC: f32 = 0.55;
/// How far it can throw itself sideways while falling.
const POUNCE: f32 = 2.0;

/// What bullets and the pipe can hit. Written here every tick, read by `combat` in the next one.
#[derive(Debug, Clone, Copy)]
pub struct Target {
    pub id: u32,
    pub pos: Vector,
    pub radius: f32,
    pub height: f32,
}

/// Queued by `combat`, applied at the start of the same room tick's `EnemySystem::tick`.
#[derive(Debug, Clone, Copy)]
pub struct Hit {
    pub id: u32,
    pub by: u32,
    pub weapon: u8,
    pub dmg: f32,
    pub at: Vector,
    pub dir: Vector,
    pub knock: f32,
}

/// What `fear` needs to know about a monster.
#[derive(Debug, Clone, Copy)]
pub struct Threat {
    pub pos: Vector,
    pub scare: f32,
    /// Player it can see right now, 0 = nobody.
    pub sees: u32,
}

#[derive(Debug, Clone)]
pub struct Enemy {
    pub id: u32,
    pub kind: EnemyKind,
    def: &'static EnemyDef,
    pub pos: Vector,
    vel: Vector,
    pub yaw: f32,
    pub state: S,
    pub state_t: f32,
    pub hp: f32,
    max_hp: f32,
    limb_hp: Vec<f32>,
    pub limbs: u8,
    /// Player it hunts, or wears while `disguised`.
    pub target: u32,
    pub disguised: bool,
    /// Where it believes the target is.
    lead: Vector,
    scent_t: f32,
    lost_t: f32,
    sees: u32,
    attack_cd: f32,
    shriek_cd: f32,
    voice_cd: f32,
    /// A Mimic has to be heard before it may lunge.
    spoke: bool,
    wander_t: f32,
    flee_from: Vector,
    /// Newest noise already reacted to.
    heard: u64,
    stuck_t: f32,
    sidestep: f32,
    /// Where it stood after the last tick.
    was: P2,
    /// Seconds The Extra has been blocked, and seconds somebody has stood close to it.
    blocked_t: f32,
    close_t: f32,
    /// The trunk it hides behind: where to stand, and 1 or -1 for the side it leans out on, seen from itself.
    cover: Option<(Vector, i8)>,
    cover_t: f32,
    stare_t: f32,
    loose_t: f32,
    perch: Perch,
    grip: Option<Grip>,
    wit: predator::Cunning,
    pub boss: boss::Boss,
    /// Somebody it came for, and nobody else: `npc.rs`. 0 = hunts like the rest.
    quarry: u32,
    /// Whose body it stays near: `linger.rs`.
    pub guard: linger::Guard,
    pub haunt: haunt::Haunt,
    /// CS19. What it remembers of the last gunshots (`react.rs`).
    pub react: react::State,
    /// CS19. The Widowmaker's own mind (`widow.rs`).
    pub widow: widow::Mind,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Perch {
    No,
    Sit,
    Tell(f32),
    /// Seconds, from, to.
    Fall(f32, Vector, Vector),
}

impl Enemy {
    fn set(&mut self, s: S) {
        if self.state != s {
            self.state = s;
            self.state_t = 0.0;
        }
    }
    fn has(&self, limb: &str) -> bool {
        self.def.limbs.iter().position(|l| l == limb).is_some_and(|i| self.limbs & (1 << i) == 0)
    }
    fn lost(&self, prefix: &str) -> usize {
        self.def.limbs.iter().enumerate().filter(|(i, l)| l.starts_with(prefix) && self.limbs & (1 << i) != 0).count()
    }
    fn hunt(&mut self, pid: u32, at: Vector, scent: f32) {
        self.target = pid;
        self.lead = at;
        self.scent_t = self.scent_t.max(scent);
        self.lost_t = 0.0;
    }
    pub fn radius(&self) -> f32 {
        self.def.radius
    }
    pub fn height(&self) -> f32 {
        self.def.height
    }
    pub fn arms_lost(&self) -> bool {
        self.lost("arm") > 1
    }
    pub fn perched(&self) -> bool {
        self.perch != Perch::No
    }
    fn phase(&self) -> u8 {
        match (self.perch, self.cover) {
            _ if self.is_boss() => self.boss_phase(),
            _ if self.haunt.masked => 1,
            _ if self.disguised => if self.wit.torch { 6 } else { 1 },
            (Perch::Fall(..), _) => 5,
            (Perch::Sit | Perch::Tell(_), _) => 4,
            (_, Some((at, side))) if self.state == S::Stalk && dist2(at, self.pos) < 0.45 => if side > 0 { 2 } else { 3 },
            _ => 0,
        }
    }
    pub fn watches(&self, pid: u32) -> bool {
        self.sees == pid
    }
    fn eye(&self) -> Vector {
        self.pos + Vector::Y * (self.def.height * 0.85)
    }
    fn snap(&self) -> EnemySnap {
        EnemySnap {
            id: self.id,
            kind: self.kind,
            p: self.pos.into(),
            yaw: self.yaw,
            state: self.state,
            state_t: if self.boss.mv == boss::Move::None { self.state_t } else { self.boss.t },
            hp: (self.hp / self.max_hp).clamp(0.0, 1.0),
            limbs: self.limbs,
            target: self.target,
            phase: self.phase(),
        }
    }
}

fn flat(v: Vector) -> P2 {
    [v.x, v.z]
}
pub fn dist2(a: Vector, b: Vector) -> f32 {
    (a.x - b.x).hypot(a.z - b.z)
}
fn heading(from: Vector, to: Vector) -> f32 {
    (to.x - from.x).atan2(to.z - from.z)
}
pub fn huntable(p: &PlayerState) -> bool {
    p.connected && p.alive() && (p.locker == 0 || p.shows)
}
/// Is nobody living looking at whoever this is? Dead, shut in a locker or out of view counts.
pub(crate) fn out_of_sight(sim: &Sim, pid: u32) -> bool {
    let Some(p) = sim.players.iter().find(|p| p.pid == pid) else { return true };
    if !huntable(p) {
        return true;
    }
    let body = p.center();
    !sim.players.iter().filter(|q| q.pid != pid && huntable(q)).any(|q| dist2(q.m.pos, p.m.pos) < 45.0 && watched_by(q, body, 0.35) && sees(sim, q.eye(), body))
}
/// Nothing but terrain and scenery blocks a look.
pub(crate) fn sees(sim: &Sim, from: Vector, to: Vector) -> bool {
    let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC));
    sim.phys.query_pipeline_with_filter(f).cast_ray(&Ray::new(from, to - from), 1.0, true).is_none()
}
/// Is `at` inside the view cone of this player?
pub(crate) fn watched_by(p: &PlayerState, at: Vector, cos: f32) -> bool {
    let to = at - p.eye();
    let d = to.length();
    d > 0.01 && combat::aim_dir(p.m.yaw, p.m.pitch).dot(to) / d > cos
}

pub struct EnemySystem {
    pub ticks: u64,
    pub list: Vec<Enemy>,
    /// Haunters gone up in smoke, on their way round (`haunt.rs`).
    pub away: Vec<Enemy>,
    pub(crate) nav: Nav,
    /// Seconds each dead player has the ear of the squad, or a monster has their voice (negative).
    hijack: HashMap<u32, f32>,
    trails: Trails,
    next_id: u32,
    age: f32,
    /// Seconds until each player may see through a monster again.
    cuts: HashMap<u32, f32>,
    plans: predator::Plans,
    pub npcs: Vec<npc::Npc>,
    settled: bool,
}

impl EnemySystem {
    pub fn new(world: &WorldData) -> Self {
        EnemySystem { ticks: 0, list: vec![], away: vec![], hijack: HashMap::new(), nav: Nav::new(world), trails: Trails::default(), next_id: 1, age: 0.0, cuts: HashMap::new(), plans: HashMap::new(), npcs: vec![], settled: false }
    }

    /// A new stage or match on the same map. Ids keep counting, so clients never confuse two monsters.
    pub fn reset(&mut self) {
        self.list.clear();
        self.away.clear();
        self.hijack.clear();
        self.trails = Trails::default();
        self.age = 0.0;
        self.cuts.clear();
        self.plans.clear();
    }

    /// Another map: other paths, no monsters left over.
    pub fn remap(&mut self, world: &WorldData) {
        self.reset();
        self.nav = Nav::new(world);
        self.npcs.clear();
        self.settled = false;
    }

    pub fn clear(&mut self) {
        self.list.clear();
        self.away.clear();
    }

    pub fn snaps(&self) -> Vec<EnemySnap> {
        self.list.iter().map(Enemy::snap).collect()
    }

    pub fn get(&self, id: u32) -> Option<&Enemy> {
        self.list.iter().find(|e| e.id == id)
    }

    /// Room between this monster's body and the nearest solid; negative = inside one.
    pub fn gap(&self, id: u32) -> f32 {
        self.get(id).map_or(9.0, |e| self.nav.gap(flat(e.pos), e.def.radius))
    }

    /// Puts one monster on the nearest walkable ground. None when the room is full or there is no ground.
    pub fn spawn(&mut self, sim: &Sim, kind: EnemyKind, at: Vector) -> Option<u32> {
        if self.list.len() >= tune::get(T::MobCap) as usize {
            return None;
        }
        let def = &DESIGN.enemies[&kind];
        let [x, z] = self.nav.nearest(flat(at), Nav::size_of(def.radius))?;
        let squad = sim.players.iter().filter(|p| p.person()).count().clamp(1, MAX_PLAYERS);
        let sturdy = tune::mob_share(kind, M::Health) * tune::get(T::MobHealth);
        let hp = if archetype(kind).is_some() { def.hp } else { def.hp * DESIGN.scaling.hp[squad - 1] * sturdy };
        let id = self.next_id;
        self.next_id = self.next_id.wrapping_add(1).max(1);
        let pos = Vector::new(x, sim.data.height_at(x, z), z);
        self.list.push(Enemy {
            id,
            kind,
            def,
            pos,
            vel: Vector::ZERO,
            yaw: id as f32 * 2.4,
            state: S::Idle,
            state_t: 0.0,
            hp,
            max_hp: hp,
            limb_hp: def.limb_hp.iter().map(|h| h * if archetype(kind).is_some() { 1.0 } else { sturdy }).collect(),
            limbs: 0,
            target: 0,
            disguised: false,
            lead: pos,
            scent_t: 0.0,
            lost_t: 0.0,
            sees: 0,
            attack_cd: 0.0,
            shriek_cd: 0.0,
            voice_cd: 1.0,
            spoke: false,
            wander_t: 1.0,
            flee_from: pos,
            heard: sim.tick,
            stuck_t: 0.0,
            sidestep: 0.0,
            was: flat(pos),
            blocked_t: 0.0,
            close_t: 0.0,
            cover: None,
            cover_t: 0.0,
            stare_t: 0.0,
            loose_t: 0.0,
            perch: Perch::No,
            grip: None,
            wit: Default::default(),
            boss: Default::default(),
            quarry: 0,
            guard: Default::default(),
            haunt: haunt::Haunt::of(kind),
            react: react::State { wait_at: pos, ..Default::default() },
            widow: widow::Mind::default(),
        });
        Some(id)
    }

    /// Puts one on a branch near somebody, unseen, and never nearer than the director allows.
    pub fn perch(&mut self, sim: &mut Sim, kind: EnemyKind, prey: Vector) -> Option<u32> {
        let d = &DESIGN.director;
        let free: Vec<Vector> = sim.data.perches.iter().map(|p| Vector::from(*p)).filter(|at| {
            dist2(*at, prey) < d.max_spawn_dist
                && self.list.iter().all(|e| !e.perched() || dist2(e.pos, *at) > 1.0)
                && sim.players.iter().filter(|p| huntable(p)).all(|p| dist2(p.m.pos, *at) > d.min_spawn_dist && !(watched_by(p, *at, 0.5) && sees(sim, p.eye(), *at)))
        }).collect();
        let at = *free.get((sim.rng.next_u64() % free.len().max(1) as u64) as usize)?;
        let id = self.spawn(sim, kind, at)?;
        let e = self.list.last_mut().unwrap();
        (e.pos, e.perch) = (at, Perch::Sit);
        Some(id)
    }

    /// Dev action: the nearest free branch, seen or not.
    pub fn perch_near(&mut self, sim: &Sim, kind: EnemyKind, prey: Vector) -> Option<u32> {
        let free = sim.data.perches.iter().map(|p| Vector::from(*p)).filter(|at| self.list.iter().all(|e| dist2(e.pos, *at) > 1.0));
        let at = free.min_by(|a, b| dist2(*a, prey).total_cmp(&dist2(*b, prey)))?;
        let id = self.spawn(sim, kind, at)?;
        let e = self.list.last_mut().unwrap();
        (e.pos, e.perch) = (at, Perch::Sit);
        Some(id)
    }

    /// Is anything already coming for somebody near here?
    pub fn hunting(&self, at: Vector, r: f32) -> bool {
        self.list.iter().any(|e| !e.disguised && matches!(e.state, S::Chase | S::Windup | S::Attack | S::Smash | S::Stagger) && dist2(e.pos, at) < r)
    }

    /// Sends a monster after a player it has not noticed by itself.
    pub fn hunt(&mut self, sim: &Sim, id: u32, pid: u32, seconds: f32) {
        let Some(p) = sim.players.iter().find(|p| p.pid == pid) else { return };
        if let Some(e) = self.list.iter_mut().find(|e| e.id == id) {
            e.hunt(pid, p.m.pos, seconds);
            e.set(S::Chase);
        }
    }

    /// The Extra puts on one player's skin and starts on their path of a minute ago. Never in a squad
    /// of two or fewer, where it would fool nobody.
    pub fn spawn_extra(&mut self, sim: &Sim, pid: u32) -> Option<u32> {
        if sim.players.iter().filter(|p| p.person()).count() < 3 || self.list.iter().any(|e| e.disguised) {
            return None;
        }
        sim.players.iter().find(|p| p.pid == pid && huntable(p))?;
        let (pos, yaw) = self.trails.replay(pid, sim.tick)?;
        let id = self.spawn(sim, EnemyKind::Mimic, pos)?;
        let e = self.list.last_mut().unwrap();
        (e.pos, e.yaw, e.target, e.disguised) = (pos, yaw, pid, true);
        // Two in three have a light of their own. It bobs a little too evenly.
        e.wit.torch = !id.is_multiple_of(3);
        e.set(S::Stalk);
        Some(id)
    }

    pub fn tick(&mut self, sim: &mut Sim, dt: f32) {
        self.ticks += 1;
        self.age += dt;
        self.nav.begin_tick();
        if self.nav.tide(sim.water) {
            sim.layout = sim.layout.wrapping_add(1);
        }
        if self.nav.sync(|id| sim.breakables.iter().any(|b| b.id == id && b.collider.is_none())) {
            sim.layout = sim.layout.wrapping_add(1);
        }
        self.nav.rebuild(sim.layout, &sim.structures);
        self.trails.record(sim);
        for h in std::mem::take(&mut sim.enemy_hits) {
            if !self.hit_npc(sim, &h) {
                self.hit(sim, h);
            }
        }
        self.step_npcs(sim, dt);
        self.hoard(sim);
        self.packs(sim, dt);
        self.flares(sim);
        self.repelled(sim);
        self.banishing(sim);
        let mut list = std::mem::take(&mut self.list);
        let mut shrieks = vec![];
        for e in &mut list {
            e.state_t += dt;
            if e.state == S::Dead {
                continue;
            }
            if !e.disguised && !e.perched() && e.kind != EnemyKind::Widowmaker {
                self.react_tick(sim, e, dt);
            }
            if e.disguised {
                self.step_extra(sim, e, dt);
            } else if e.waits() {
                self.step_bait(sim, e);
            } else if e.perched() {
                self.step_perched(sim, e, dt);
            } else if e.quarry != 0 && e.state != S::Dead {
                self.step_feast(sim, e, dt);
            } else if e.is_boss() {
                self.step_boss(sim, e, dt);
            } else if e.kind == EnemyKind::Widowmaker {
                self.step_widow(sim, e, dt);
            } else {
                if (sim.tick + e.id as u64).is_multiple_of(SENSE_TICKS) {
                    sense(sim, e, &mut shrieks);
                }
                self.step(sim, e, dt);
            }
        }
        for (id, at, radius, pid) in shrieks {
            // Whatever hears a Shrieker comes running, except the Lurker, which hates noise.
            for e in list.iter_mut().filter(|e| e.id != id && !e.disguised && !e.perched() && !e.is_haunter() && e.kind != EnemyKind::Lurker && matches!(e.state, S::Idle | S::Stalk)) {
                if dist2(e.pos, at) < radius {
                    let lead = sim.players.iter().find(|p| p.pid == pid).map_or(at, |p| p.m.pos);
                    e.hunt(pid, lead, SCENT);
                    if pid == 0 {
                        e.wander_t = 20.0;
                    }
                    e.set(S::Chase);
                }
            }
        }
        separate(&mut list);
        for e in list.iter_mut().filter(|e| !e.disguised && !e.perched() && e.state != S::Dead) {
            let mut p = flat(e.pos);
            // Players are not pushed: prediction would fight it. The monster goes round, or stops. Leaving one player may
            // mean stepping into the next, or into a trunk, so it is settled a few times. Without room anywhere, somebody
            // having been thrown into it, it takes the place that is least inside anybody, its last one included.
            let deepest = |p: P2| {
                let inside = sim.players.iter().filter(|q| huntable(q) && !q.held() && q.m.pos.y - e.pos.y < e.def.height).map(|q| {
                    let (dx, dz, min) = (p[0] - q.m.pos.x, p[1] - q.m.pos.z, e.def.radius + CAPSULE_RADIUS);
                    let d = dx.hypot(dz);
                    let (nx, nz) = if d > 1e-3 { (dx / d, dz / d) } else { ((e.id as f32).sin(), (e.id as f32).cos()) };
                    (min - d, [q.m.pos.x + nx * min, q.m.pos.z + nz * min])
                });
                let cart = vehicle::inside(sim, p, e.pos.y, e.def.radius);
                inside.chain(cart).max_by(|a, b| a.0.total_cmp(&b.0)).unwrap_or((-1.0, p))
            };
            self.nav.resolve(&mut p, e.def.radius);
            let mut best = (deepest(e.was).0, e.was);
            for _ in 0..6 {
                let (depth, out) = deepest(p);
                if depth < 0.01 {
                    best = (depth, p);
                    break;
                }
                if depth < best.0 {
                    best = (depth, p);
                }
                p = out;
                self.nav.resolve(&mut p, e.def.radius);
            }
            p = best.1;
            // Not over the edge of the music either.
            if let Some(r) = sim.radio.filter(|r| r.on()) {
                let d = |p: P2| (p[0] - r.p.x).hypot(p[1] - r.p.z);
                if d(p) < SAFE_RADIUS && d(e.was) >= SAFE_RADIUS {
                    p = e.was;
                }
            }
            e.pos = Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]);
            e.was = p;
        }
        list.retain(|e| e.state != S::Dead || e.state_t < CORPSE_TICKS);
        self.list = list;
        let list = &self.list;
        grab::sweep(sim, |id, pid| list.iter().any(|e| e.id == id && e.state == S::Grab && e.grip.is_some_and(|g| g.pid == pid)), dt);
        self.shove_props(sim);
        self.publish(sim);
        self.dead_air(sim, dt);
        self.wrong_camera(sim, dt);
    }

    fn publish(&self, sim: &mut Sim) {
        sim.targets.clear();
        sim.threats.clear();
        sim.targets.extend(self.npcs.iter().filter(|n| n.there()).map(|n| Target { id: n.id, pos: n.pos, radius: 0.38, height: 1.75 }));
        for e in self.list.iter().filter(|e| e.state != S::Dead) {
            sim.targets.push(Target { id: e.id, pos: e.pos, radius: e.def.radius, height: e.def.height });
            // Nobody is afraid of a friend, nor of what they have not noticed.
            if !e.disguised && !e.perched() && !e.haunt.masked {
                sim.threats.push(Threat { pos: e.pos, scare: e.def.scare, sees: e.sees });
            }
        }
    }

    // ---------- behaviour ----------

    fn step(&mut self, sim: &mut Sim, e: &mut Enemy, dt: f32) {
        for t in [&mut e.attack_cd, &mut e.shriek_cd, &mut e.voice_cd, &mut e.scent_t, &mut e.wander_t] {
            *t = (*t - dt).max(0.0);
        }
        let prey = sim.players.iter().position(|p| p.pid == e.target && huntable(p));
        if sim.mods & MOD_VOICES != 0 && e.kind != EnemyKind::Mimic && !e.is_boss() && !e.is_haunter() && e.voice_cd <= 0.0 && matches!(e.state, S::Stalk | S::Chase) && prey.is_some_and(|i| dist2(sim.players[i].m.pos, e.pos) < MIMIC_VOICE_RANGE) {
            speak(sim, e);
        }
        if prey.is_none() {
            e.target = 0;
            e.sees = 0;
        }
        if let Some(i) = prey {
            if e.sees == e.target {
                (e.scent_t, e.lost_t) = (SCENT, 0.0);
            } else {
                e.lost_t += dt;
            }
            if e.scent_t > 0.0 && e.kind != EnemyKind::Seamstress {
                e.lead = sim.players[i].m.pos;
            }
        }
        // Metres per second it wants to walk, and where to.
        let mut want: Option<(Vector, f32)> = None;
        let mut face: Option<f32> = None;
        match e.state {
            S::Idle => {
                if e.wander_t <= 0.0 {
                    e.wander_t = sim.rng.range(4.0, 9.0);
                    // Drifts towards the squad without knowing where it is.
                    let near = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| dist2(a.m.pos, e.pos).total_cmp(&dist2(b.m.pos, e.pos)));
                    let a = near.map_or(0.0, |p| heading(e.pos, p.m.pos)) + sim.rng.range(-1.4, 1.4);
                    let d = sim.rng.range(3.0, 9.0);
                    e.lead = e.pos + Vector::new(a.sin() * d, 0.0, a.cos() * d);
                    // They have learnt where people go.
                    if sim.memory.hides >= crate::memory::HIDES && sim.rng.f() < 0.6 {
                        let front = |t: &crate::protocol::InteractInit| Vector::new(t.p[0] + t.yaw.sin(), e.pos.y, t.p[2] + t.yaw.cos()) ;
                        let doors = sim.data.interacts.iter().filter(|t| t.kind == crate::protocol::InteractKind::Locker).map(front);
                        if let Some(at) = doors.filter(|a| (1.2..18.0).contains(&dist2(*a, e.pos))).min_by(|a, b| dist2(*a, e.pos).total_cmp(&dist2(*b, e.pos))) {
                            (e.lead, e.wander_t) = (at, dist2(at, e.pos) / (e.def.stalk_speed * 0.6) + crate::locker::LISTEN + 1.0);
                        }
                    }
                }
                if dist2(e.pos, e.lead) > 1.0 {
                    want = Some((e.lead, e.def.stalk_speed * 0.6));
                }
            }
            S::Stalk => match prey {
                None => e.set(S::Idle),
                Some(i) => {
                    let p = &sim.players[i];
                    let d = dist2(e.pos, p.m.pos);
                    face = Some(heading(e.pos, e.lead));
                    let watched = e.sees == p.pid && watched_by(p, e.eye(), 0.82);
                    let (ring, lunge) = if e.kind == EnemyKind::Lurker { (LURK_DIST, 5.0) } else { (MIMIC_DIST, 6.5) };
                    e.cover_t -= dt;
                    if !watched && e.cover_t <= 0.0 && !e.is_haunter() {
                        // Behind a trunk for a while, then nearer, then behind the next one.
                        e.cover = if e.cover.is_none() && (COVER_NEAR..COVER_FAR + COVER_WALK).contains(&d) { cover(sim, e, p.m.pos) } else { None };
                        e.cover_t = if e.cover.is_some() { sim.rng.range(4.0, 8.0) } else { sim.rng.range(1.0, 2.5) };
                    }
                    let hiding = e.phase() >= 2;
                    if hiding && watched {
                        (e.stare_t, e.loose_t) = (e.stare_t + dt, 0.0);
                    } else {
                        e.loose_t += dt;
                    }
                    let sprung = e.stare_t > STARE[0] && e.loose_t > STARE[1];
                    if !hiding && e.loose_t > STARE[1] {
                        e.stare_t = 0.0;
                    }
                    if e.lost_t > GIVE_UP {
                        e.target = 0;
                        e.set(S::Idle);
                    } else if (e.kind != EnemyKind::Mimic || e.spoke) && (d < 3.0 || (d < lunge && !watched) || sprung || e.state_t > STALK_MAX) {
                        (e.cover, e.stare_t) = (None, 0.0);
                        e.set(S::Chase);
                    } else if (e.kind == EnemyKind::Lurker || hiding) && watched {
                        // Caught in the light: it stands still and stares back.
                    } else if let Some((at, _)) = e.cover {
                        want = (!hiding).then_some((at, e.def.stalk_speed));
                    } else if d > ring || !watched && (e.kind != EnemyKind::Mimic || e.spoke) {
                        want = Some((e.lead, e.def.stalk_speed));
                    }
                    if e.kind == EnemyKind::Mimic && e.voice_cd <= 0.0 && d < MIMIC_VOICE_RANGE {
                        speak(sim, e);
                    }
                }
            },
            S::Chase | S::Smash => match prey {
                None => e.set(S::Idle),
                Some(i) => {
                    let p = &sim.players[i];
                    let d = dist2(e.pos, p.m.pos);
                    let climb = (p.m.pos.y - e.pos.y).clamp(0.0, 1.5);
                    if e.lost_t > GIVE_UP {
                        e.target = 0;
                        e.set(S::Idle);
                    } else if d < e.def.reach + climb && climb < 1.5 {
                        face = Some(heading(e.pos, p.m.pos));
                        if e.attack_cd <= 0.0 && (e.sees == p.pid || sees(sim, e.eye(), p.center())) {
                            e.set(S::Windup);
                        } else if d > e.def.radius + CAPSULE_RADIUS + 0.35 {
                            want = Some((p.m.pos, e.def.stalk_speed));
                        }
                    } else {
                        want = Some((e.lead, e.def.speed));
                    }
                }
            },
            S::Windup => {
                if let Some(i) = prey {
                    face = Some(heading(e.pos, sim.players[i].m.pos));
                }
                if e.state_t >= e.def.windup {
                    e.set(S::Attack);
                    e.attack_cd = e.def.cooldown * tune::get(T::MobRest);
                    if let Some(i) = prey {
                        self.strike(sim, e, i);
                    }
                }
            }
            S::Attack => {
                if e.state_t >= ATTACK_SEC {
                    e.set(S::Chase);
                }
            }
            S::Stagger => {
                if e.state_t >= 0.4 {
                    e.set(if prey.is_some() { S::Chase } else { S::Idle });
                }
            }
            S::Flee => {
                // A Lurker that left at a shot keeps going until it has gone round the back.
                if e.state_t >= FLEE_SEC && e.react.circle <= 0.0 {
                    e.set(if prey.is_some() { S::Stalk } else { S::Idle });
                } else {
                    let away = heading(e.flee_from, e.pos);
                    // The first open direction, straight away first.
                    let open = [0.0f32, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9].into_iter().find_map(|o| {
                        let to = e.pos + Vector::new((away + o).sin() * 4.0, 0.0, (away + o).cos() * 4.0);
                        self.nav.clear_line(flat(e.pos), flat(to), Nav::size_of(e.def.radius)).then_some(to)
                    });
                    want = Some((open.unwrap_or(e.flee_from * -1.0), e.def.speed));
                }
            }
            S::Grab => {
                let mut g = e.grip.take();
                let end = g.as_mut().map_or(Some(End::Saved), |g| grab::hold(sim, e, g, dt));
                match (g, end) {
                    (Some(g), None) if sim.players.iter().any(|p| p.pid == g.pid && p.grabbed_by == e.id && huntable(p)) => {
                        e.grip = Some(g);
                        if g.drag {
                            want = Some((g.to, grab::DRAG_SPEED));
                        }
                    }
                    (g, end) => {
                        e.attack_cd = 1.5;
                        e.set(S::Stagger);
                        if let Some(g) = g
                            && let Some(i) = sim.players.iter().position(|p| p.pid == g.pid && p.grabbed_by == e.id)
                        {
                            grab::release(sim, i, Some(e), g.drag, end.unwrap_or(End::Saved));
                        }
                    }
                }
            }
            S::Recoil => {}
            S::Dead => return,
        }
        if e.is_haunter() {
            self.haunting(sim, e, prey, &mut want, &mut face, dt);
        } else {
            self.wits(sim, e, prey, &mut want, dt);
        }
        Self::kept_out(sim, e, &mut want);
        self.walk(sim, e, want, face, dt);
    }

    /// The swing lands, or its hands close.
    fn strike(&mut self, sim: &mut Sim, e: &mut Enemy, i: usize) {
        let p = &sim.players[i];
        let (to, pid) = (p.center(), p.pid);
        sim.events.push(GameEvent::EnemyAttack { id: e.id, target: pid, p: e.eye().into() });
        let climb = (p.m.pos.y - e.pos.y).clamp(0.0, 1.5);
        // A roll that leaves the swing in time is a dodge.
        if dist2(e.pos, p.m.pos) > e.def.reach * 1.2 + climb || !sees(sim, e.eye(), to) {
            return;
        }
        let squad = sim.players.iter().filter(|p| p.person()).count().clamp(1, MAX_PLAYERS);
        let arms = [1.0, 0.6, 0.35][e.lost("arm").min(2)];
        let dir = combat::aim_dir(heading(e.pos, p.m.pos), 0.0);
        let dmg = e.bite() * DESIGN.scaling.dmg[squad - 1] * arms * sim.mercy;
        if sim.players[i].grabbed_by != 0 {
            return; // that one is taken
        }
        if let Some(drag) = grab::wants(sim, e, i, dmg >= sim.players[i].hp) {
            let to = if drag { self.lair(sim, e) } else { Some(e.pos) };
            if let Some(to) = to {
                e.grip = Some(grab::start(sim, e, i, drag, to));
                e.set(S::Grab);
                return;
            }
        }
        if let Some(archetype) = e.haunt.id.filter(|_| dmg >= sim.players[i].hp) {
            // The last thing they see.
            let seed = sim.rng.next_u64() as u32;
            sim.events.push(GameEvent::ScareCue { target: pid, archetype, non_lethal: false, window: crate::protocol::ScareWindow::QuietDrift, seed });
        }
        combat::damage(sim, i, 0, 0, dmg, to, dir, e.def.knock, e.def.lift);
    }

    /// The needle: everything ordinary lets go and runs.
    fn repelled(&mut self, sim: &mut Sim) {
        let Some((at, reach, sec)) = sim.repel.take() else { return };
        for e in self.list.iter_mut().filter(|e| !matches!(e.state, S::Dead | S::Recoil) && !e.is_boss() && !e.disguised && e.kind != EnemyKind::Widowmaker && dist2(e.pos, at) < reach) {
            if let Some(g) = e.grip.take()
                && let Some(i) = sim.players.iter().position(|p| p.pid == g.pid && p.grabbed_by == e.id)
            {
                grab::release(sim, i, Some(e), g.drag, End::Saved);
            }
            if e.perched() {
                continue;
            }
            (e.flee_from, e.target, e.heard) = (at, 0, sim.tick);
            e.set(S::Flee);
            e.state_t = FLEE_SEC - sec;
        }
    }

    /// While the old radio plays nothing goes near it.
    fn kept_out(sim: &Sim, e: &Enemy, want: &mut Option<(Vector, f32)>) {
        let Some(r) = sim.radio.filter(|r| r.on()) else { return };
        let d = dist2(e.pos, r.p);
        if d < SAFE_RADIUS {
            let out = Vector::new(e.pos.x - r.p.x, 0.0, e.pos.z - r.p.z).normalize_or(Vector::X);
            *want = Some((r.p + out * (SAFE_RADIUS + 3.0), e.def.speed));
        } else if d < SAFE_RADIUS + 0.6 && want.is_some_and(|(to, _)| dist2(to, r.p) < d) {
            *want = None;
        }
    }

    /// Deep in the woods, away from everybody else and clear of the cliff: where a Yoink ends.
    fn lair(&self, sim: &Sim, e: &Enemy) -> Option<Vector> {
        let others: Vec<Vector> = sim.players.iter().filter(|p| huntable(p) && p.pid != e.target).map(|p| p.m.pos).collect();
        let size = Nav::size_of(e.def.radius);
        let spots = (0..24).filter_map(|k| {
            let (a, r) = (k as f32 * 2.399, 34.0 + (k % 3) as f32 * 14.0);
            let [x, z] = self.nav.nearest([e.pos.x + a.sin() * r, e.pos.z + a.cos() * r], size)?;
            let at = Vector::new(x, sim.data.height_at(x, z), z);
            let far = others.iter().map(|o| dist2(*o, at)).fold(99.0, f32::min);
            (dist2(at, e.pos) > 20.0 && !sim.data.indoors_at(x, z) && sim.data.edge(x, z) < sim.data.limit - 3.0).then_some((far, at))
        });
        spots.max_by(|a, b| a.0.total_cmp(&b.0)).map(|s| s.1)
    }

    fn walk(&mut self, sim: &mut Sim, e: &mut Enemy, want: Option<(Vector, f32)>, face: Option<f32>, dt: f32) {
        let legs = e.lost("leg");
        let mut go = Vector::ZERO;
        if let Some((to, speed)) = want {
            let speed = speed * haunt::haste(sim, e.kind) * tune::mob_share(e.kind, M::Speed) * tune::get(T::MobSpeed) * react::speed(e) * [1.0, 0.5, 0.25][legs.min(2)];
            if let Some([x, z]) = self.nav.steer(flat(e.pos), flat(to), Nav::size_of(e.def.radius)) {
                let (s, c) = (e.sidestep * 1.1).sin_cos();
                go = Vector::new(x * c + z * s, 0.0, z * c - x * s) * speed;
            }
        }
        let dv = go - Vector::new(e.vel.x, 0.0, e.vel.z);
        let room = e.def.accel * dt;
        let dl = dv.length();
        e.vel += if dl > room { dv * (room / dl) } else { dv };
        let before = e.pos;
        e.pos += e.vel * dt;
        let mut p = flat(e.pos);
        self.nav.resolve(&mut p, e.def.radius);
        e.pos = Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]);
        let speed = go.length();
        // Nobody opens a door for it.
        let visiting = e.state == S::Stalk && e.kind == EnemyKind::Lurker;
        if (e.state == S::Chase || visiting)
            && speed > 0.0
            && e.attack_cd <= 0.0
            && let Some(id) = self.nav.door(p, e.def.radius)
            && let Some(k) = sim.breakables.iter().position(|b| b.id == id && b.collider.is_some())
        {
            if !e.is_haunter() && self.try_handle(sim, e, id) {
                return;
            }
            if visiting {
                // It only wanted you to know.
                e.flee_from = e.pos + Vector::new(go.x, 0.0, go.z).normalize_or_zero();
                e.set(S::Flee);
                return;
            }
            let dir = Vector::new(go.x, 0.0, go.z).normalize_or_zero();
            sim.hitter = 0;
            // A shut door is worth BASH_SEC, whoever stands behind it and whatever hits it.
            let blow = breakables::hit_points(sim.breakables[k].kind) * BASH_EVERY / tune::get(T::DoorBash) * if e.is_boss() { 3.0 } else { 1.0 };
            sim.bashed.insert(id, 2.0);
            breakables::damage(sim, k, blow, e.pos + dir * e.def.radius + Vector::Y * 1.2, dir * 6.0);
            combat::make_noise(sim, NoiseKind::Door, 0, e.pos, 18.0);
            e.attack_cd = BASH_EVERY;
            e.set(S::Attack);
        }
        // Nor pulls down a wall. The Brute is made for it.
        if e.state == S::Chase
            && speed > 0.0
            && e.attack_cd <= 0.0
            && let Some(id) = self.nav.wall(p, e.def.radius)
        {
            let dir = Vector::new(go.x, 0.0, go.z).normalize_or_zero();
            build::damage(sim, id, e.def.dmg * if e.kind == EnemyKind::Brute || e.is_boss() { 3.0 } else { 1.0 }, dir * 5.0);
            e.attack_cd = e.def.cooldown;
            e.set(S::Attack);
        }
        // Pressed against something: step round it for a moment.
        e.sidestep *= 1.0 - 1.5 * dt;
        if speed > 0.5 && dist2(before, e.pos) < speed * dt * 0.25 {
            e.stuck_t += dt;
            if e.stuck_t > 0.35 {
                e.stuck_t = 0.0;
                e.sidestep = if sim.rng.f() < 0.5 { -1.0 } else { 1.0 };
            }
        } else {
            e.stuck_t = 0.0;
        }
        let look = if speed > 0.3 && e.state != S::Stalk { Some(e.vel.x.atan2(e.vel.z)) } else { face };
        if let Some(y) = look {
            e.yaw = turn(e.yaw, y, 1.0 - (-9.0 * dt).exp());
        }
    }

    /// Sits, lets bark fall, then falls itself. Once the bark falls it is aimed at where they stand now, so moving on saves them.
    fn step_perched(&mut self, sim: &mut Sim, e: &mut Enemy, dt: f32) {
        let prey = sim.players.iter().filter(|p| huntable(p) && e.pos.y > p.m.pos.y + 1.0).min_by(|a, b| dist2(a.m.pos, e.pos).total_cmp(&dist2(b.m.pos, e.pos)));
        let near = prey.map(|p| (p.pid, p.m.pos, dist2(p.m.pos, e.pos)));
        match e.perch {
            Perch::No => {}
            Perch::Sit => {
                let under = near.filter(|n| n.2 < PERCH_REACH);
                if under.is_some() || e.state_t > PERCH_SEC {
                    e.target = under.map_or(0, |n| n.0);
                    e.perch = Perch::Tell(0.0);
                    sim.events.push(GameEvent::PerchDrop { id: e.id, p: e.pos.into() });
                } else if let Some(n) = near {
                    e.yaw = turn(e.yaw, heading(e.pos, n.1), 1.0 - (-2.0 * dt).exp());
                }
            }
            Perch::Tell(t) if t < DESIGN.dread.tell_sec => e.perch = Perch::Tell(t + dt),
            Perch::Tell(_) => {
                let by = near.filter(|n| n.0 == e.target).map_or(Vector::ZERO, |n| Vector::new(n.1.x - e.pos.x, 0.0, n.1.z - e.pos.z));
                self.fall(sim, e, by * (POUNCE / by.length().max(POUNCE)));
            }
            Perch::Fall(t, from, to) => {
                let k = ((t + dt) / FALL_SEC).min(1.0);
                e.pos = from + (to - from) * k;
                e.pos.y = from.y + (to.y - from.y) * k * k;
                e.perch = Perch::Fall(t + dt, from, to);
                if k < 1.0 {
                    return;
                }
                (e.pos, e.perch, e.lead, e.heard) = (to, Perch::No, to, sim.tick);
                let Some(i) = sim.players.iter().position(|p| p.pid == e.target && huntable(p)) else { return e.set(S::Idle) };
                e.hunt(e.target, sim.players[i].m.pos, SCENT);
                if e.state != S::Stagger {
                    e.set(S::Attack);
                    e.attack_cd = e.def.cooldown;
                    self.strike(sim, e, i);
                }
            }
        }
    }

    /// Lets go of the branch, landing up to `by` away from right below it.
    fn fall(&self, sim: &Sim, e: &mut Enemy, by: Vector) {
        let mut p = flat(e.pos + by);
        self.nav.resolve(&mut p, e.def.radius);
        e.perch = Perch::Fall(0.0, e.pos, Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]));
    }

    /// Walks a minute-old path. Any reason to doubt it ends the act.
    fn step_extra(&mut self, sim: &mut Sim, e: &mut Enemy, dt: f32) {
        let worn = sim.players.iter().any(|p| p.pid == e.target && huntable(p));
        let Some((pos, yaw)) = self.trails.replay(e.target, sim.tick).filter(|_| worn) else { return unmask(sim, e) };
        let close = |r: f32| sim.players.iter().any(|p| p.connected && !p.dead && dist2(p.m.pos, pos) < r && (p.m.pos.y - pos.y).abs() < 2.0);
        let crate_in_way = sim.props.iter().any(|h| {
            let c = sim.phys.bodies[*h].translation();
            dist2(c, pos) < e.def.radius + 0.4 && (c.y - pos.y).abs() < 1.0
        });
        e.blocked_t = if close(0.75) || crate_in_way { e.blocked_t + dt } else { 0.0 };
        e.close_t = if close(3.5) { e.close_t + dt } else { (e.close_t - dt * 0.5).max(0.0) };
        if e.blocked_t > 0.25 || e.close_t > 3.0 {
            return unmask(sim, e);
        }
        (e.pos, e.yaw) = (pos, yaw);
    }

    // ---------- damage ----------

    fn hit(&mut self, sim: &mut Sim, mut h: Hit) {
        let Some(e) = self.list.iter_mut().find(|e| e.id == h.id && e.state != S::Dead) else { return };
        if e.disguised {
            unmask(sim, e);
        }
        let off = matches!(e.perch, Perch::Sit | Perch::Tell(_));
        let limb = limb_at(e, h.at);
        let weak = limb.is_some_and(|i| e.def.limbs[i] == "head");
        let boss = e.is_boss();
        let name = limb.map(|i| e.def.limbs[i].as_str());
        // One shot in 0.65 s: against something this big each of them has to count, or the fight is only long.
        if boss && (1..=4).contains(&h.weapon) {
            h.dmg *= tune::gun(h.weapon as usize - 1, G::Boss);
        }
        if weak && !boss {
            h.dmg *= tune::get(T::Headshot);
        }
        let dmg = if boss { e.boss_dmg(name, h.dmg) } else { h.dmg * if weak { e.def.head_mult } else { 1.0 } };
        let weak = if boss { matches!(name, Some("throat" | "core")) && e.bare() } else { weak };
        if e.is_haunter() {
            // Blows on the tree while it has somebody in its hands are what make it let go.
            if e.kind == EnemyKind::Widowmaker
                && let Some(g) = &mut e.grip
            {
                g.hurt += dmg;
            }
            sim.events.push(GameEvent::EnemyHit { id: e.id, by: h.by, weapon: h.weapon, dmg, p: h.at.into(), impulse: [0.0; 3], weak });
            Self::wound(sim, e, &h, weak);
            return;
        }
        let push = Vector::new(h.dir.x, 0.0, h.dir.z).normalize_or_zero() * (h.knock * 70.0 / e.def.mass * if sim.mods & MOD_RUDE != 0 { RUDE } else { 1.0 }).min(14.0);
        e.hp -= dmg;
        sim.events.push(GameEvent::EnemyHit { id: e.id, by: h.by, weapon: h.weapon, dmg, p: h.at.into(), impulse: push.into(), weak });
        if let Some(i) = limb {
            // A boss feels nothing in its throat or core until they are bare.
            e.limb_hp[i] -= if !boss { dmg } else if weak || name.is_some_and(|n| n.starts_with("arm")) { h.dmg } else { 0.0 };
            if e.limb_hp[i] <= 0.0 && e.limbs & (1 << i) == 0 {
                e.limbs |= 1 << i;
                if weak {
                    e.hp = 0.0;
                }
                sim.events.push(GameEvent::EnemySever { id: e.id, limb: e.def.limbs[i].clone(), impulse: (push + Vector::Y * 2.5).into() });
                if boss && !weak {
                    Self::maimed(e);
                }
            }
        }
        if e.hp <= 0.0 {
            e.hp = 0.0;
            e.set(S::Dead);
            sim.events.push(GameEvent::EnemyDied { id: e.id, enemy: e.kind, by: h.by, p: e.pos.into(), impulse: (push * 1.6 + Vector::Y * 2.0).into() });
            return;
        }
        if off {
            // Shot off its branch: it lands on its back, not on somebody.
            (e.target, e.state) = (h.by, S::Stagger);
            e.state_t = -FALL_SEC - 0.5;
            let mut p = flat(e.pos);
            self.nav.resolve(&mut p, e.def.radius);
            e.perch = Perch::Fall(0.0, e.pos, Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]));
            return;
        }
        if e.perched() {
            return;
        }
        if let Some(g) = &mut e.grip {
            // Hands full. Only pain counts now.
            g.hurt += dmg;
            return;
        }
        if boss {
            return;
        }
        e.vel += push;
        if let Some(p) = sim.players.iter().find(|p| p.pid == h.by && huntable(p)) {
            e.hunt(p.pid, p.m.pos, SCENT + 2.0);
            if e.kind == EnemyKind::Lurker {
                e.flee_from = p.m.pos;
                e.set(S::Flee);
                return;
            }
        }
        if dmg >= e.max_hp * 0.2 || push.length() > 3.0 {
            e.set(S::Stagger);
            e.state_t = 0.0;
        } else if matches!(e.state, S::Idle | S::Stalk) && e.target != 0 {
            e.set(S::Chase);
        }
    }

    /// Monsters wade through crates.
    fn shove_props(&self, sim: &mut Sim) {
        for h in &sim.props {
            let b = &mut sim.phys.bodies[*h];
            let c = b.translation();
            for e in self.list.iter().filter(|e| e.state != S::Dead && !e.disguised && !e.perched()) {
                let (d, speed) = (dist2(c, e.pos), e.vel.length());
                if d < e.def.radius + 0.5 && speed > 0.5 && (c.y - e.pos.y).abs() < 1.2 {
                    let dir = Vector::new(c.x - e.pos.x, 0.0, c.z - e.pos.z).normalize_or_zero();
                    let need = speed * 0.7 - b.linvel().dot(dir);
                    if need > 0.0 {
                        b.apply_impulse(dir * (need * b.mass() * (e.def.mass / 80.0).clamp(0.2, 1.0)), true);
                    }
                }
            }
        }
    }

    // ---------- Dead Air and Wrong Camera ----------

    /// The dead have the ear of the squad. Now and then something takes their voice for a while, and then it comes out of the
    /// monster nearest to somebody who can hear it. Whatever stands over the body has it for as long as it stands there.
    fn dead_air(&mut self, sim: &mut Sim, dt: f32) {
        let reach = |e: &Enemy| sim.players.iter().filter(|p| huntable(p)).map(|p| dist2(p.m.pos, e.pos)).fold(f32::MAX, f32::min);
        // A disguised Extra stays silent, or it would give itself away.
        let near: Vec<(u32, f32)> = self.list.iter().filter(|e| !matches!(e.state, S::Dead | S::Recoil) && !e.disguised && !e.haunt.masked).map(|e| (e.id, reach(e))).collect();
        let best = near.iter().copied().min_by(|a, b| a.1.total_cmp(&b.1)).filter(|b| b.1 < HIJACK_REACH);
        for p in &mut sim.players {
            let had = p.haunts;
            if !p.dead || !p.connected {
                p.haunts = 0;
                self.hijack.remove(&p.pid);
            } else {
                let t = self.hijack.entry(p.pid).or_insert_with(|| tune::get(T::AirFirst));
                // Positive: seconds until something wants it. Negative: seconds it still has it.
                if *t > 0.0 {
                    *t -= dt;
                    if *t <= 0.0 {
                        *t = if best.is_some() { -tune::get(T::AirLong) } else { 2.0 };
                    }
                } else {
                    *t += dt;
                    if *t >= 0.0 {
                        *t = tune::get(T::AirGap);
                    }
                }
                let guard = self.list.iter().find(|e| e.guard.pid == p.pid && !matches!(e.state, S::Dead | S::Recoil));
                p.haunts = if let Some(e) = guard { e.id } else if *t >= 0.0 { 0 } else {
                    match (near.iter().find(|n| n.0 == had), best) {
                        (Some(n), Some(b)) if n.1 <= b.1 + 5.0 => n.0,
                        (_, b) => b.map_or(0, |b| b.0),
                    }
                };
            }
            if p.haunts != had && (p.dead || had != 0) {
                sim.events.push(GameEvent::DeadAir { target: p.pid, monster: p.haunts });
            }
        }
    }

    /// Dev and checks: something takes this voice at the next chance.
    pub fn hijack_now(&mut self, pid: u32) {
        self.hijack.insert(pid, -tune::get(T::AirLong));
    }

    /// Now and then a stalked player's bodycam shows what is watching them. Only while they are unhurt
    /// and not shooting, at most once in `FEED_CUT_COOLDOWN`.
    fn wrong_camera(&mut self, sim: &mut Sim, dt: f32) {
        self.cuts.values_mut().for_each(|t| *t -= dt);
        if self.age < 60.0 {
            return;
        }
        for i in 0..sim.players.len() {
            let pid = sim.players[i].pid;
            let source = self.list.iter().find(|e| e.state == S::Stalk && !e.disguised && e.sees == pid && dist2(e.pos, sim.players[i].m.pos) > 4.0);
            let Some(source) = source.map(|e| e.id) else { continue };
            if sim.rng.f() < dt * 0.15 {
                self.cut(sim, i, source);
            }
        }
    }

    fn cut(&mut self, sim: &mut Sim, i: usize, source: u32) -> bool {
        let p = &sim.players[i];
        if !huntable(p) || p.hurt_t > 0.0 || p.input.fire || self.cuts.get(&p.pid).is_some_and(|t| *t > 0.0) {
            return false;
        }
        let target = p.pid;
        self.cuts.insert(target, FEED_CUT_COOLDOWN);
        sim.events.push(GameEvent::FeedCut { target, source, seconds: FEED_CUT_SEC });
        true
    }

    /// Dev action: the next forced cut does not wait for the cooldown.
    pub fn rest_camera(&mut self, pid: u32) {
        self.cuts.remove(&pid);
    }

    /// Cut to the nearest monster now, under the same rules.
    pub fn force_cut(&mut self, sim: &mut Sim, i: usize) -> bool {
        let at = sim.players[i].m.pos;
        let near = self.list.iter().filter(|e| e.state != S::Dead && !e.disguised).min_by(|a, b| dist2(a.pos, at).total_cmp(&dist2(b.pos, at))).map(|e| e.id);
        near.is_some_and(|id| self.cut(sim, i, id))
    }

    // ---------- for the director ----------

    /// Budget points walking around right now.
    pub fn spent(&self) -> f32 {
        self.list.iter().filter(|e| e.state != S::Dead).map(|e| e.def.cost).sum()
    }

    /// Survival: everybody knows where the camp is. The nearest player to each monster, again and again.
    pub fn press(&mut self, sim: &Sim) {
        self.press_but(sim, &[]);
    }
    /// All but these.
    pub fn press_but(&mut self, sim: &Sim, but: &[u32]) {
        for e in self.list.iter_mut().filter(|e| !but.contains(&e.id) && !e.is_haunter() && !e.disguised && !e.perched() && matches!(e.state, S::Idle | S::Stalk | S::Chase)) {
            let near = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| dist2(a.m.pos, e.pos).total_cmp(&dist2(b.m.pos, e.pos)));
            let Some(p) = near else { continue };
            let new = e.target != p.pid;
            e.hunt(p.pid, p.m.pos, SCENT);
            // Stalkers keep their ways once they have found somebody.
            if new || e.state == S::Idle {
                e.set(if matches!(e.kind, EnemyKind::Lurker | EnemyKind::Mimic) && dist2(p.m.pos, e.pos) < STALK_MAX { S::Stalk } else { S::Chase });
            }
        }
    }

    /// Daylight: whatever is left falls apart where it stands.
    pub fn burn(&mut self, sim: &mut Sim) {
        self.hush_haunters(sim);
        for e in self.list.iter_mut().filter(|e| e.state != S::Dead) {
            e.hp = 0.0;
            e.set(S::Dead);
            sim.events.push(GameEvent::EnemyDied { id: e.id, enemy: e.kind, by: 0, p: e.pos.into(), impulse: [0.0, 1.0, 0.0] });
        }
    }

    /// Those that can be killed: no night waits for a haunter to end.
    pub fn alive(&self) -> usize {
        self.list.iter().filter(|e| e.state != S::Dead && !e.is_haunter()).count()
    }

    /// Tells a stalker or scout where somebody is, without making it charge.
    pub fn scent(&mut self, sim: &Sim, id: u32, pid: u32) {
        let Some(p) = sim.players.iter().find(|p| p.pid == pid) else { return };
        if let Some(e) = self.list.iter_mut().find(|e| e.id == id) {
            e.hunt(pid, p.m.pos, 12.0);
            e.set(if matches!(e.kind, EnemyKind::Lurker | EnemyKind::Mimic) { S::Stalk } else { S::Chase });
        }
    }

    /// The Extra steps onto somebody's old path, but only where nobody is looking: the act fails if it
    /// appears out of thin air.
    pub fn sneak_extra(&mut self, sim: &mut Sim) -> bool {
        let who: Vec<u32> = sim.players.iter().filter(|p| huntable(p)).map(|p| p.pid).collect();
        if who.len() < 3 {
            return false;
        }
        let pid = who[(sim.rng.next_u64() % who.len() as u64) as usize];
        let hidden = |at: Vector| sim.players.iter().filter(|p| huntable(p)).all(|p| dist2(p.m.pos, at) > 14.0 && !(watched_by(p, at, 0.5) && sees(sim, p.eye(), at + Vector::Y)));
        self.trails.replay(pid, sim.tick).is_some_and(|(at, _)| hidden(at)) && self.spawn_extra(sim, pid).is_some()
    }

    /// The bell. Shriekers come from everywhere, Lurkers near it run for as long as it hangs in the air, and a Mimic hears
    /// nothing else.
    pub fn bell(&mut self, sim: &mut Sim, at: Vector, by: u32) {
        for e in self.list.iter_mut().filter(|e| e.state != S::Dead && e.grip.is_none()) {
            match e.kind {
                EnemyKind::Shrieker => {
                    e.hunt(by, at, story::BELL_SEC);
                    e.set(S::Chase);
                }
                EnemyKind::Lurker if dist2(e.pos, at) < story::BELL_FEAR => {
                    e.flee_from = at;
                    e.set(S::Flee);
                    e.state_t = FLEE_SEC - story::BELL_SEC;
                }
                EnemyKind::Mimic => e.heard = sim.tick + (story::BELL_SEC * TICK_HZ as f32) as u64,
                _ => {}
            }
        }
    }

    /// Jaws round its leg: it bleeds and goes nowhere for `seconds`.
    pub fn snare(&mut self, sim: &mut Sim, id: u32, dmg: f32, seconds: f32) {
        let Some(e) = self.get(id) else { return };
        let at = e.pos + Vector::Y * 0.15;
        self.hit(sim, Hit { id, by: 0, weapon: 0, dmg, at, dir: Vector::ZERO, knock: 0.0 });
        // A hand full of somebody stays closed.
        if let Some(e) = self.list.iter_mut().find(|e| e.id == id && !matches!(e.state, S::Dead | S::Recoil) && e.grip.is_none() && !e.is_boss()) {
            e.vel = Vector::ZERO;
            e.set(S::Stagger);
            e.state_t = 0.4 - seconds;
        }
    }

    /// Lightning beside them: every monster in reach forgets what it was doing.
    pub fn stun(&mut self, at: Vector, radius: f32) {
        for e in self.list.iter_mut().filter(|e| !matches!(e.state, S::Dead | S::Recoil) && !e.disguised && !e.is_boss() && e.kind != EnemyKind::Widowmaker && dist2(e.pos, at) < radius) {
            e.set(S::Stagger);
            e.state_t = -2.0;
        }
    }

    /// Ground between the director's distances from the prey, never nearer to anyone else, and out of everyone's sight.
    pub fn hidden_spot(&self, sim: &mut Sim, prey: Vector) -> Option<Vector> {
        let d = &DESIGN.director;
        for _ in 0..24 {
            let (a, r) = (sim.rng.range(0.0, std::f32::consts::TAU), sim.rng.range(d.min_spawn_dist + 1.0, d.max_spawn_dist));
            let (x, z) = (prey.x + a.sin() * r, prey.z + a.cos() * r);
            if sim.data.edge(x, z) > sim.data.limit - 1.0 || sim.data.indoors_at(x, z) {
                continue;
            }
            let at = Vector::new(x, sim.data.height_at(x, z) + 1.0, z);
            let near = sim.players.iter().filter(|p| huntable(p)).map(|p| dist2(p.m.pos, at)).fold(f32::MAX, f32::min);
            let seen = || sim.players.iter().any(|p| huntable(p) && watched_by(p, at, 0.5) && sees(sim, p.eye(), at));
            if self.nav.walkable([x, z], 1) && near >= d.min_spawn_dist + 1.0 && !seen() {
                return Some(at);
            }
        }
        None
    }
}

/// Eyes and ears. Called every `SENSE_TICKS` for each monster.
fn sense(sim: &mut Sim, e: &mut Enemy, shrieks: &mut Vec<(u32, Vector, f32, u32)>) {
    if e.is_haunter() && EnemySystem::haunt_sense(sim, e) {
        return;
    }
    if e.state == S::Flee {
        e.heard = e.heard.max(sim.tick);
        return;
    }
    let (eye, busy) = (e.eye(), !matches!(e.state, S::Idle | S::Stalk));
    let forward = combat::aim_dir(e.yaw, 0.0);
    // Cheap tests first, then one ray at a time from the nearest player outward.
    let mut seen: Vec<(f32, usize)> = sim
        .players
        .iter()
        .enumerate()
        .filter(|(_, p)| huntable(p))
        .filter_map(|(i, p)| {
            let d = dist2(p.m.pos, e.pos);
            let light = if p.torch.beam > 0.3 { e.def.light_aggro } else { 1.0 };
            let range = e.def.sight * tune::get(T::MobSight) * light * if p.m.crouched() { 0.55 } else { 1.0 };
            let front = forward.dot(p.m.pos - e.pos) > -0.17 * d;
            // Keeps its prey unless somebody else is much closer.
            let score = if p.pid == e.target { d * 0.6 } else { d };
            (d < range.max(3.0) && (front || busy || d < 3.0)).then_some((score, i))
        })
        .collect();
    seen.sort_by(|a, b| a.0.total_cmp(&b.0));
    let spotted = seen.into_iter().map(|(_, i)| i).find(|&i| sees(sim, eye, sim.players[i].center() + Vector::Y * 0.4));
    e.sees = 0;

    let ear = flat(e.pos);
    let loud = |n: &NoiseEvent| 1.0 - (n.pos[0] - ear[0]).hypot(n.pos[2] - ear[1]) / (n.radius * e.def.hearing * tune::get(T::MobHearing)).max(0.01);
    let noise = sim
        .noise
        .recent()
        .filter(|n| n.tick > e.heard && loud(n) > 0.0 && (n.source == 0 && matches!(n.kind, NoiseKind::Gunshot | NoiseKind::Voice) || sim.players.iter().any(|p| p.pid == n.source && huntable(p))))
        .max_by(|a, b| loud(a).total_cmp(&loud(b)))
        .copied();
    e.heard = e.heard.max(sim.tick);

    if let Some(n) = noise {
        let at = Vector::from(n.pos);
        if n.kind == NoiseKind::Gunshot && react::shot(sim, e, &n, shrieks) {
            return;
        }
        if e.kind == EnemyKind::Lurker {
            if !matches!(n.kind, NoiseKind::Melee | NoiseKind::Step) {
                e.target = n.source;
                e.flee_from = at;
                e.set(S::Flee);
                return;
            }
        } else if !busy || e.sees == 0 && spotted.is_none() {
            if n.source == 0 {
                // Something out in the woods, and nobody to blame for it: it goes to the place, with no one to hunt.
                e.hunt(0, at, 0.0);
                e.wander_t = 20.0;
                alert(sim, e, shrieks);
                if e.state == S::Stalk {
                    e.set(S::Idle);
                }
            } else {
                e.hunt(n.source, at, 0.0);
                alert(sim, e, shrieks);
            }
        }
    }
    if let Some(i) = spotted {
        let (pid, at) = (sim.players[i].pid, sim.players[i].m.pos);
        e.hunt(pid, at, SCENT);
        e.sees = pid;
        if !busy {
            alert(sim, e, shrieks);
        }
    }
}

/// Each host's first move once it knows about somebody.
fn alert(sim: &mut Sim, e: &mut Enemy, shrieks: &mut Vec<(u32, Vector, f32, u32)>) {
    match e.kind {
        // The haunters come closer before they come.
        EnemyKind::Lurker | EnemyKind::Mimic | EnemyKind::Confessor | EnemyKind::Spindle | EnemyKind::FrameSkip | EnemyKind::Hollow => {
            if e.state == S::Idle {
                e.set(S::Stalk);
            }
        }
        _ => {
            if e.def.shriek_radius > 0.0 && e.shriek_cd <= 0.0 {
                e.shriek_cd = e.def.shriek_cooldown;
                let p = e.eye();
                sim.events.push(GameEvent::Shriek { id: e.id, p: p.into(), radius: e.def.shriek_radius });
                shrieks.push((e.id, e.pos, e.def.shriek_radius, e.target));
            }
            if matches!(e.state, S::Idle | S::Stalk) {
                e.set(S::Chase);
            }
        }
    }
}

/// Repeats something a teammate of its prey once said. Only the choice travels; the audio is on the clients.
fn speak(sim: &mut Sim, e: &mut Enemy) {
    let c = DESIGN.director.mimic_cooldown;
    e.voice_cd = sim.rng.range(c[0], c[1]);
    e.spoke = true;
    let (prey, all) = (e.target, &sim.players);
    let pick = |want_mic: bool, other: bool| all.iter().filter(|p| p.connected && (!want_mic || p.mic) && (!other || p.pid != prey)).map(|p| p.pid).collect::<Vec<_>>();
    let pool = [pick(true, true), pick(true, false), pick(false, true), pick(false, false)].into_iter().find(|v| !v.is_empty());
    let Some(pool) = pool else { return };
    let r = sim.rng.next_u64();
    let victim_id = pool[(r % pool.len() as u64) as usize];
    sim.events.push(GameEvent::MimicBroadcast { monster_id: e.id, victim_id, clip_seed: (r >> 40) as u32 });
}

fn unmask(sim: &mut Sim, e: &mut Enemy) {
    e.disguised = false;
    let worn = e.target;
    let near = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| dist2(a.m.pos, e.pos).total_cmp(&dist2(b.m.pos, e.pos))).map(|p| (p.pid, p.m.pos));
    e.target = 0;
    e.set(S::Idle);
    if let Some((pid, at)) = near {
        e.hunt(pid, at, SCENT);
        e.set(S::Chase);
    }
    if sim.players.iter().any(|p| p.pid == worn && p.connected) {
        let clip_seed = (sim.rng.next_u64() >> 40) as u32;
        sim.events.push(GameEvent::MimicBroadcast { monster_id: e.id, victim_id: worn, clip_seed });
    }
}

/// The best trunk between it and its prey: near itself, not too near them. It stands half behind it.
fn cover(sim: &Sim, e: &Enemy, prey: Vector) -> Option<(Vector, i8)> {
    let far = |t: &&crate::protocol::TreeInit| dist2(t.p.into(), prey);
    let tree = sim.data.trees.iter()
        .filter(|t| dist2(t.p.into(), e.pos) < COVER_WALK && (COVER_NEAR..COVER_FAR).contains(&far(t)) && t.r > 0.2)
        .min_by(|a, b| (dist2(a.p.into(), e.pos) + far(a) * 0.4).total_cmp(&(dist2(b.p.into(), e.pos) + far(b) * 0.4)))?;
    let at = Vector::from(tree.p);
    let away = Vector::new(at.x - prey.x, 0.0, at.z - prey.z).normalize_or_zero();
    // Its own left while it looks at them.
    let left = Vector::new(-away.z, 0.0, away.x);
    let side = if (e.pos - at).dot(left) >= 0.0 { 1 } else { -1 };
    // Its middle just beyond the edge of the trunk: half of it shows, and so does the eye it watches with.
    let (out, r) = (tree.r + 0.14, tree.r + e.def.radius + 0.06);
    Some((at + left * (out * side as f32) + away * (r * r - out * out).max(0.0).sqrt(), side))
}

/// Which part a hit landed on: height picks head, arms or legs, the side picks left or right.
fn limb_at(e: &Enemy, at: Vector) -> Option<usize> {
    let up = (at.y - e.pos.y) / e.def.height;
    // Facing +Z, +X is left.
    let side = (at.x - e.pos.x) * e.yaw.cos() - (at.z - e.pos.z) * e.yaw.sin();
    let front = (at.x - e.pos.x) * e.yaw.sin() + (at.z - e.pos.z) * e.yaw.cos();
    if e.is_boss() {
        let name = boss::limb_of(e, up, side, front)?;
        return e.def.limbs.iter().position(|l| *l == name);
    }
    let lr = if side >= 0.0 { "l" } else { "r" };
    let name = if e.kind == EnemyKind::Crawler {
        if front > e.def.radius * 0.35 { "head".into() } else { format!("leg_{lr}") }
    } else if up > 0.84 {
        "head".into()
    } else if up < 0.42 && e.has(&format!("leg_{lr}")) {
        format!("leg_{lr}")
    } else if side.abs() > e.def.radius * 0.5 {
        format!("arm_{lr}")
    } else {
        return None;
    };
    e.def.limbs.iter().position(|l| *l == name)
}

/// Pushes overlapping monsters apart; the heavier one gives way less.
fn separate(list: &mut [Enemy]) {
    for i in 1..list.len() {
        let (head, tail) = list.split_at_mut(i);
        let b = &mut tail[0];
        for a in head.iter_mut().filter(|a| !a.disguised && !a.perched() && a.state != S::Dead) {
            if b.disguised || b.perched() || b.state == S::Dead {
                break;
            }
            let min = a.def.radius + b.def.radius;
            let (dx, dz) = (b.pos.x - a.pos.x, b.pos.z - a.pos.z);
            let d2 = dx * dx + dz * dz;
            if d2 >= min * min {
                continue;
            }
            let d = d2.sqrt();
            // Two on the same spot part along a direction that depends only on their ids.
            let (nx, nz) = if d > 1e-3 { (dx / d, dz / d) } else { ((b.id as f32).sin(), (b.id as f32).cos()) };
            let (push, share) = ((min - d) * 0.6, a.def.mass / (a.def.mass + b.def.mass));
            a.pos -= Vector::new(nx, 0.0, nz) * (push * (1.0 - share));
            b.pos += Vector::new(nx, 0.0, nz) * (push * share);
        }
    }
}
