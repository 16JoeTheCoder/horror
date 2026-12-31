//! People who were here before you. One to three wait on Pinefall, one on Site 09; they come along if you find them, and each is
//! one of two things: somebody who shuts the doors on you and calls the rest, or somebody who is eaten in front of you. The way
//! they stand and the way they walk are the only tells, and no stage needs them.
use std::collections::VecDeque;

use super::*;
use crate::blame::{self, Stamp};
use crate::tune::{self, T};
use crate::protocol::{Aboard, BreakableKind, InteractKind, MapId, NpcSnap, NpcState as N, TorchFault};

const FIND: f32 = 6.0;
/// Seconds they walk with you before it happens.
const WITH_YOU: [f32; 2] = [35.0, 80.0];
/// Stands there, wrong, for this long first.
const ODD: f32 = 4.0;
const NEAR: f32 = 2.4;
const PACE: f32 = 4.4;
/// How far the doors shut, and the call carries.
const DOORS: f32 = 34.0;
const CALL: f32 = 75.0;
const FLEE: f32 = 7.0;
/// From where the thing comes, how fast, and how long it takes over it.
const FROM: [f32; 2] = [13.0, 26.0];
const RUSH: f32 = 8.5;
const HELD: f32 = 1.7;
const HP: f32 = 60.0;
const SPEAK: [f32; 2] = [16.0, 34.0];

/// CS19. A shot this near makes a survivor duck; a Mimic copies it this late.
const SHOT_NEAR: f32 = 16.0;
const MIMIC_DUCK: f32 = 0.9;
const COWER: f32 = 3.0;
const SHOT_FEAR: f32 = 4.0;
/// A real one keeps this far from a set trap; a Mimic walks in your footprints.
const TRAP_AVOID: f32 = 2.0;
/// A real one backs off from the nearest person when afraid, this far and at most this pace over normal.
const DRIFT: f32 = 7.0;
/// A real one opens a shut door this close when it walks with the squad.
const HOLD_DOOR: f32 = 2.8;
/// A real one calls out once when a host is this near and in sight.
const SEE_HOST: f32 = 20.0;
/// A dying friend is heard.
const DEATH_NOISE: f32 = 24.0;

/// A person answers the same every time. What only looks like one makes it up again, this often.
const FACTS: [&str; 4] = ["fact0", "fact1", "fact2", "fact3"];
const LIE: f32 = 0.6;
/// Caught out this often, it stops pretending within so many seconds.
const CAUGHT: u8 = 2;
const HURRY: f32 = 12.0;
const ANSWER_NOISE: f32 = 11.0;
/// At the end of a gun: how near, and inside which cosine.
const AIMED: f32 = 7.0;
const AIM_CONE: f32 = 0.985;
/// Left standing and out of sight for this long, this far away: one of the two is not where you left it.
const ALONE: f32 = 25.0;
const ALONE_FAR: f32 = 18.0;
/// Whoever is this near to the squad when it leaves comes along.
const ABOARD: f32 = 9.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Twist {
    Betrays,
    Eaten,
}

#[derive(Debug, Clone)]
pub struct Npc {
    pub id: u32,
    char_id: u8,
    name: &'static str,
    pub pos: Vector,
    yaw: f32,
    speed: f32,
    pub state: N,
    t: f32,
    pub twist: Twist,
    /// Already happened, or was prevented.
    done: bool,
    /// Seconds beside you until it happens. Never, for some.
    pub with: f32,
    leader: u32,
    line: f32,
    hp: f32,
    /// What came for them.
    by: u32,
    /// Tells: none of this is on the wire.
    shot_seen: u64,
    duck_in: f32,
    duck_from: N,
    afraid: f32,
    called: bool,
    /// Where the leader's feet have been, so a Mimic steps where they stepped.
    trail: VecDeque<P2>,
    look_t: f32,
    /// What it says when somebody asks, how soon again, and how often it said something else before.
    fact: usize,
    ask_cd: f32,
    answered: bool,
    lies: u8,
    /// Seconds somebody has aimed at it, and seconds it stood alone.
    aimed: f32,
    alone: f32,
}

/// Who, as which character, and where they sit.
const WHO: [(MapId, &str, u8, P2); 2] = [(MapId::Pinefall, "Wade", 2, [-48.5, 60.5]), (MapId::Site09, "Odile", 1, [-36.0, 77.0])];
/// The three other places on Pinefall somebody is still waiting.
const EXTRA: [(&str, u8, P2); 3] = [
    ("Hollis", 3, [98.0, 92.5]),
    ("Prudence", 4, [-66.5, -66.5]),
    ("Bram", 5, [-40.0, 78.0]),
];

impl Npc {
    pub fn snap(&self) -> NpcSnap {
        NpcSnap { id: self.id, char_id: self.char_id, name: self.name, p: self.pos.into(), yaw: self.yaw, state: self.state, speed: self.speed }
    }
    fn set(&mut self, s: N) {
        (self.state, self.t, self.speed) = (s, 0.0, 0.0);
        self.trail.clear();
    }
    /// A body that turned into something else leaves nothing behind.
    pub fn t_shown(&self) -> bool {
        self.t < 900.0
    }
    /// Somebody can ask it something, or tell it to come.
    pub fn talks(&self) -> bool {
        matches!(self.state, N::Follow | N::Stay)
    }
    pub fn there(&self) -> bool {
        self.state != N::Dead
    }
    fn tell(&self, sim: &mut Sim, what: &'static str, key: &'static str, by: u32) {
        sim.events.push(GameEvent::Npc { id: self.id, what, key, by, p: self.pos.into() });
    }
}

impl EnemySystem {
    fn add_npc(&mut self, sim: &mut Sim, id: u32, name: &'static str, char_id: u8, at: P2, twist: Twist, mut with: f32) {
        let Some([x, z]) = self.nav.nearest(at, 0) else { return };
        let pos = Vector::new(x, sim.data.height_at(x, z), z);
        // Some have all the time in the world: a person who only wants to get out, or something that wants to come along.
        let h = (sim.data.seed ^ (char_id as u32).wrapping_mul(0x5851_F42D)).wrapping_mul(0x9E37_79B9);
        if (h >> 13) & 1 == 0 {
            with = f32::INFINITY;
        }
        let fact = (h >> 19) as usize % FACTS.len();
        self.npcs.push(Npc {
            id, char_id, name, pos, yaw: 0.0, speed: 0.0, state: N::Wait, t: 0.0, twist, done: false, with, leader: 0, line: 0.0, hp: HP, by: 0,
            shot_seen: sim.tick, duck_in: 0.0, duck_from: N::Wait, afraid: 0.0, called: false, trail: VecDeque::new(), look_t: 0.0,
            fact, ask_cd: 0.0, answered: false, lies: 0, aimed: 0.0, alone: 0.0,
        });
    }

    /// One to three on Pinefall and one on Site 09, and the seed decides who and what they are.
    pub(super) fn settle(&mut self, sim: &mut Sim) {
        self.settled = true;
        for (map, name, char_id, at) in WHO {
            if map != sim.data.map {
                continue;
            }
            let twist = if sim.data.seed.wrapping_mul(0x9E37_79B9) >> 31 == 0 { Twist::Betrays } else { Twist::Eaten };
            let with = sim.rng.range(WITH_YOU[0], WITH_YOU[1]);
            let id = self.next_id;
            self.next_id = self.next_id.wrapping_add(1).max(1);
            self.add_npc(sim, id, name, char_id, at, twist, with);
            if map == MapId::Pinefall {
                let h = sim.data.seed.wrapping_mul(0x9E37_79B9) ^ 0x51ED_2701;
                let want = 1 + ((h >> 7) % 3) as usize;
                let start = ((h >> 11) % EXTRA.len() as u32) as usize;
                for k in 0..want.saturating_sub(1) {
                    let (name, char_id, at) = EXTRA[(start + k) % EXTRA.len()];
                    let twist = if (h >> (k + 2)) & 1 == 0 { Twist::Betrays } else { Twist::Eaten };
                    // Out of the seed alone, and out of the monsters' numbering: the rest of the match keeps its dice.
                    let with = WITH_YOU[0] + (WITH_YOU[1] - WITH_YOU[0]) * ((h >> (16 + k * 4)) & 0xff) as f32 / 255.0;
                    self.add_npc(sim, 900_000 + k as u32, name, char_id, at, twist, with);
                }
            }
        }
    }

    pub(super) fn step_npcs(&mut self, sim: &mut Sim, dt: f32) {
        if !self.settled {
            self.settle(sim);
        }
        let mut all = std::mem::take(&mut self.npcs);
        for n in &mut all {
            n.t += dt;
            self.step_npc(sim, n, dt);
        }
        sim.asked.clear();
        sim.folk.clear();
        sim.folk.extend(all.iter().filter(|n| n.talks()).map(|n| (n.id, n.pos)));
        // What is left of them lies there for a while.
        all.retain(|n| n.there() || n.t < 90.0);
        self.npcs = all;
    }

    fn step_npc(&mut self, sim: &mut Sim, n: &mut Npc, dt: f32) {
        if n.state == N::Dead {
            n.speed = 0.0;
            return;
        }
        let near = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| {
            let d = |p: &PlayerState| dist2(p.m.pos, n.pos) - if p.pid == n.leader { 4.0 } else { 0.0 };
            d(a).total_cmp(&d(b))
        });
        let lead = near.map(|p| (p.pid, p.m.pos));
        let nearest_person = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| dist2(a.m.pos, n.pos).total_cmp(&dist2(b.m.pos, n.pos))).map(|p| p.m.pos);
        n.afraid = (n.afraid - dt).max(0.0);
        n.look_t += dt;

        // A shot within reach: a real one ducks at once, a Mimic copies the others a beat later.
        let mut shot = false;
        for e in sim.noise.recent() {
            if e.tick <= n.shot_seen {
                continue;
            }
            if e.kind == NoiseKind::Gunshot && e.source != 0 && dist2(n.pos, Vector::from(e.pos)) < SHOT_NEAR {
                shot = true;
            }
        }
        n.shot_seen = n.shot_seen.max(sim.tick);
        if shot && matches!(n.state, N::Wait | N::Follow | N::Stay) {
            n.afraid = SHOT_FEAR;
            n.duck_from = n.state;
            if n.twist == Twist::Eaten {
                n.set(N::Cower);
            } else {
                n.duck_in = MIMIC_DUCK;
            }
        }
        if n.duck_in > 0.0 {
            n.duck_in -= dt;
            if n.duck_in <= 0.0 {
                n.duck_in = 0.0;
                if matches!(n.state, N::Wait | N::Follow | N::Stay) {
                    n.duck_from = n.state;
                    n.set(N::Cower);
                }
            }
        }

        n.ask_cd = (n.ask_cd - dt).max(0.0);
        if let Some(by) = sim.asked.iter().find(|a| a.1 == n.id).map(|a| a.0) {
            self.asked(sim, n, by);
        }
        if n.state == N::Follow {
            let held_up = sim.players.iter().any(|p| {
                let to = n.pos + Vector::Y * 1.2 - p.eye();
                let d = to.length().max(0.01);
                p.person() && huntable(p) && p.input.ads && !p.slung && d < AIMED && combat::aim_dir(p.m.yaw, p.m.pitch).dot(to) / d > AIM_CONE && sees(sim, p.eye(), n.pos + Vector::Y * 1.2)
            });
            n.aimed = if held_up { n.aimed + dt } else { 0.0 };
            if n.aimed >= tune::get(T::SurvivorAim) {
                (n.aimed, n.alone) = (0.0, 0.0);
                n.tell(sim, "says", "stay", 0);
                n.set(N::Stay);
            }
        }

        match n.state {
            N::Stay => {
                n.speed = 0.0;
                let far = nearest_person.is_none_or(|p| dist2(p, n.pos) > ALONE_FAR);
                n.alone = if far && !self.in_view(sim, n.pos) { n.alone + dt } else { 0.0 };
                // A person is still there when you come back.
                if n.twist == Twist::Betrays && n.alone > ALONE {
                    if let Some(id) = self.spawn(sim, EnemyKind::Mimic, n.pos)
                        && let Some((pid, _)) = lead
                    {
                        self.hunt(sim, id, pid, 30.0);
                    }
                    n.t = 999.0;
                    n.state = N::Dead;
                    return;
                }
            }
            N::Wait => {
                if let Some((pid, at)) = lead
                    && dist2(at, n.pos) < FIND
                    && sees(sim, n.pos + Vector::Y * 1.2, at + Vector::Y * 1.2)
                {
                    n.leader = pid;
                    n.line = 6.0;
                    n.yaw = heading(n.pos, at);
                    n.tell(sim, "found", "hello", pid);
                    n.set(N::Follow);
                }
            }
            N::Follow => {
                let Some((pid, at)) = lead else {
                    n.speed = 0.0;
                    return;
                };
                n.leader = pid;
                let d = dist2(at, n.pos);
                n.with -= if d < 14.0 { dt } else { 0.0 };
                n.line -= dt;
                if n.line <= 0.0 {
                    n.line = sim.rng.range(SPEAK[0], SPEAK[1]);
                    n.tell(sim, "says", if n.with < 15.0 { "close" } else { "walk" }, 0);
                }
                // A real one helps: it calls out once when it sees a host, and opens a shut door in the way.
                if n.twist == Twist::Eaten {
                    if !n.called && self.npc_sees_host(sim, n) {
                        n.called = true;
                        n.line = 8.0;
                        n.tell(sim, "says", "close", 0);
                    }
                    self.npc_door(sim, n, pid);
                }
                // A Mimic treads where you trod.
                if n.twist == Twist::Betrays && n.trail.back().is_none_or(|b| (b[0] - at.x).hypot(b[1] - at.z) > 0.4) {
                    n.trail.push_back([at.x, at.z]);
                    if n.trail.len() > 64 {
                        n.trail.pop_front();
                    }
                }
                // Nobody has to wait for them, and nobody sees them catch up.
                if d > 38.0 && !self.in_view(sim, n.pos) {
                    let back = sim.players.iter().find(|p| p.pid == pid).map_or(at, |p| at - combat::aim_dir(p.m.yaw, 0.0) * 9.0);
                    if let Some([x, z]) = self.nav.nearest(flat(back), 0) {
                        let to = Vector::new(x, sim.data.height_at(x, z), z);
                        if !self.in_view(sim, to) && (to.y - at.y).abs() < 1.5 {
                            n.pos = to;
                            n.trail.clear();
                        }
                    }
                }
                let want = if n.twist == Twist::Eaten {
                    if n.afraid > 0.0 && d < DRIFT {
                        let away = Vector::new(n.pos.x - at.x, 0.0, n.pos.z - at.z).normalize_or_zero();
                        let to = n.pos + away * 3.0;
                        Some((to, PACE * 0.85))
                    } else {
                        (d > NEAR).then_some((at, if d > 7.0 { PACE * 1.3 } else { PACE }))
                    }
                } else {
                    while n.trail.front().is_some_and(|p| (p[0] - n.pos.x).hypot(p[1] - n.pos.z) < 0.45) {
                        n.trail.pop_front();
                    }
                    let to = n.trail.front().map_or(at, |p| Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]));
                    (d > NEAR).then_some((to, if d > 7.0 { PACE * 1.3 } else { PACE }))
                };
                self.stroll(sim, n, want, dt);
                if n.with <= 0.0 && !n.done && d < 12.0 {
                    n.done = true;
                    n.tell(sim, "says", "odd", 0);
                    n.set(N::Odd);
                    if n.twist == Twist::Eaten {
                        n.by = self.send_for(sim, n);
                        if n.by == 0 {
                            // Nowhere to come from: another time.
                            (n.done, n.with) = (false, 12.0);
                            n.set(N::Follow);
                        }
                    }
                }
            }
            N::Odd => match n.twist {
                Twist::Betrays if n.t >= ODD => {
                    self.betray(sim, n);
                    n.set(N::Flee);
                }
                // What comes for them is on its way: see `step_feast`. Shot dead before it gets here, it was only a fright.
                Twist::Eaten if self.get(n.by).is_none_or(|e| e.state == S::Dead) => {
                    n.tell(sim, "says", "thanks", 0);
                    n.set(N::Follow);
                }
                _ => {}
            },
            N::Flee => {
                let from = lead.map_or(n.pos, |l| l.1);
                let to = n.pos + (n.pos - from).normalize_or_zero() * 12.0;
                self.stroll(sim, n, Some((to, PACE * 1.5)), dt);
                if n.t > FLEE || (n.t > 2.0 && !self.in_view(sim, n.pos)) {
                    // And what comes back is not a person.
                    if let Some(id) = self.spawn(sim, EnemyKind::Mimic, n.pos)
                        && let Some((pid, _)) = lead
                    {
                        self.hunt(sim, id, pid, 30.0);
                    }
                    n.t = 999.0;
                    n.state = N::Dead;
                }
            }
            N::Held => {
                let Some(e) = self.get(n.by).filter(|e| e.state != S::Dead) else {
                    n.tell(sim, "says", "thanks", 0);
                    return n.set(N::Follow);
                };
                n.pos = e.pos + Vector::new(e.yaw.sin(), 0.0, e.yaw.cos()) * (e.def.radius + 0.4) + Vector::Y * 0.7;
                n.yaw = e.yaw + std::f32::consts::PI;
                if n.t >= HELD {
                    n.pos.y = sim.data.height_at(n.pos.x, n.pos.z);
                    n.tell(sim, "torn", "", n.by);
                    combat::make_noise(sim, NoiseKind::Fall, 0, n.pos, 25.0);
                    n.set(N::Dead);
                }
            }
            // A shot, close by: down, until it is quiet again.
            N::Cower => {
                if n.t > COWER {
                    let back = match n.duck_from {
                        N::Wait | N::Follow | N::Stay => n.duck_from,
                        _ => N::Follow,
                    };
                    n.set(back);
                }
            }
            N::Dead => {}
        }

        // The way they hold themselves: a Mimic is always turned exactly towards the nearest person; a real one breathes,
        // looks around, and is turned a little off.
        match n.state {
            N::Dead | N::Held => {}
            _ if n.twist == Twist::Betrays => {
                if let Some(at) = nearest_person {
                    n.yaw = heading(n.pos, at);
                }
            }
            _ => {
                let base = nearest_person.map_or(n.yaw, |at| heading(n.pos, at));
                let swing = if n.afraid > 0.0 { 0.8 } else if n.speed < 0.5 { 0.45 } else { 0.22 };
                let want = base + swing * (n.look_t * 1.7 + n.id as f32 * 0.7).sin();
                n.yaw = turn(n.yaw, want, 1.0 - (-6.0 * dt).exp());
            }
        }
    }

    /// A real survivor helping: a host in sight is called out once.
    fn npc_sees_host(&self, sim: &Sim, n: &Npc) -> bool {
        let eye = n.pos + Vector::Y * 1.55;
        self.list.iter().any(|e| {
            e.state != S::Dead
                && !e.disguised
                && !e.haunt.masked
                && e.kind != EnemyKind::Widowmaker
                && e.state != S::Recoil
                && dist2(e.pos, n.pos) < SEE_HOST
                && sees(sim, eye, e.pos + Vector::Y * (e.def.height * 0.6))
        })
    }

    /// A real survivor helping: a shut door it stands by is opened for the squad.
    fn npc_door(&mut self, sim: &mut Sim, n: &mut Npc, _leader: u32) {
        for k in 0..sim.breakables.len() {
            let b = &sim.breakables[k];
            if b.kind != BreakableKind::Door || b.on || b.locked || b.hp <= 0.0 {
                continue;
            }
            let d = &sim.data.breakables[k];
            if dist2(Vector::from(d.p), n.pos) > HOLD_DOOR {
                continue;
            }
            if let Some(true) = breakables::swing(sim, k) {
                let id = sim.breakables[k].id;
                sim.events.push(GameEvent::Interact { id, by: 0, what: InteractKind::Door, key: "open".into() });
            }
        }
    }

    /// Would anybody alive see something standing there?
    pub(super) fn in_view(&self, sim: &Sim, at: Vector) -> bool {
        let head = at + Vector::Y * 1.1;
        sim.players.iter().filter(|p| huntable(p)).any(|p| dist2(p.m.pos, at) < 60.0 && (dist2(p.m.pos, at) < 3.0 || watched_by(p, head, 0.35)) && {
            // A lamp post hides nobody: any part of them will do.
            let eye = p.eye();
            let side = Vector::new(eye.z - at.z, 0.0, at.x - eye.x).normalize_or_zero() * 0.4;
            [head, at + Vector::Y * 0.25, at + Vector::Y * 1.7, head + side, head - side].into_iter().any(|to| sees(sim, eye, to))
        })
    }

    fn stroll(&mut self, sim: &Sim, n: &mut Npc, want: Option<(Vector, f32)>, dt: f32) {
        n.speed = 0.0;
        let Some((to, pace)) = want else { return };
        let Some([x, z]) = self.nav.steer(flat(n.pos), flat(to), 0) else { return };
        let (nx, nz) = (n.pos.x, n.pos.z);
        let avoid = n.twist == Twist::Eaten;
        let clear = |dx: f32, dz: f32| -> bool {
            if !avoid {
                return true;
            }
            let (px, pz) = (nx + dx * pace * dt, nz + dz * pace * dt);
            !sim.traps.iter().any(|t| t.set && (t.pos.x - px).hypot(t.pos.z - pz) < TRAP_AVOID)
        };
        let dir: Option<[f32; 2]> = if clear(x, z) {
            Some([x, z])
        } else {
            [0.4f32, -0.4, 0.8, -0.8, 1.2, -1.2].into_iter().find_map(|a| {
                let (s, c) = a.sin_cos();
                let (rx, rz) = (x * c - z * s, x * s + z * c);
                clear(rx, rz).then_some([rx, rz])
            })
        };
        let Some([x, z]) = dir else { return };
        let mut p = [n.pos.x + x * pace * dt, n.pos.z + z * pace * dt];
        self.nav.resolve(&mut p, 0.4);
        let at = Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]);
        n.speed = dist2(at, n.pos) / dt;
        n.yaw = turn(n.yaw, x.atan2(z), 1.0 - (-8.0 * dt).exp());
        n.pos = at;
    }

    /// F. Somebody told to stay comes along again; anybody else is asked the one thing they should know.
    fn asked(&mut self, sim: &mut Sim, n: &mut Npc, by: u32) {
        if n.state == N::Stay {
            n.leader = by;
            n.line = 8.0;
            n.tell(sim, "says", "walk", by);
            return n.set(N::Follow);
        }
        if n.state != N::Follow || n.ask_cd > 0.0 {
            return;
        }
        n.ask_cd = tune::get(T::SurvivorAsk);
        n.line = n.line.max(12.0);
        // The first answer is always a good one: there is nothing yet to hold it against.
        if n.twist == Twist::Betrays && n.answered && sim.rng.f() < LIE {
            n.fact = (n.fact + 1 + (sim.rng.f() * 2.99) as usize) % FACTS.len();
            n.lies += 1;
            if n.lies >= CAUGHT {
                (n.done, n.with) = (false, n.with.min(HURRY));
            }
        }
        n.answered = true;
        n.tell(sim, "says", FACTS[n.fact], by);
        combat::make_noise(sim, NoiseKind::Voice, by, n.pos, ANSWER_NOISE);
    }

    /// Who steps on the boat with them.
    pub fn aboard(&self, sim: &Sim) -> Vec<Aboard> {
        let near = |n: &Npc| sim.players.iter().any(|p| p.person() && p.alive() && dist2(p.m.pos, n.pos) < ABOARD);
        let coming = |n: &Npc| matches!(n.state, N::Follow | N::Cower | N::Odd);
        self.npcs.iter().filter(|n| coming(n) && near(n)).map(|n| Aboard { char_id: n.char_id, name: n.name, real: n.twist == Twist::Eaten }).collect()
    }

    /// What came along on the boat gets off as well. False = nowhere to do that unseen: ask again.
    pub fn disembark(&mut self, sim: &mut Sim) -> bool {
        let Some((pid, at)) = sim.players.iter().find(|p| p.person() && huntable(p)).map(|p| (p.pid, p.m.pos)) else { return false };
        let turn = sim.rng.range(0.0, std::f32::consts::TAU);
        let spot = (0..24).find_map(|k| {
            let (a, r) = (turn + k as f32 * 2.399, 22.0 + (k % 5) as f32 * 4.0);
            let [x, z] = self.nav.nearest([at.x + a.sin() * r, at.z + a.cos() * r], 0)?;
            let to = Vector::new(x, sim.data.height_at(x, z), z);
            (dist2(to, at) > 16.0 && !self.in_view(sim, to) && self.nav.steer([x, z], flat(at), 0).is_some()).then_some(to)
        });
        let Some(id) = spot.and_then(|to| self.spawn(sim, EnemyKind::Mimic, to)) else { return false };
        self.hunt(sim, id, pid, 60.0);
        true
    }

    /// Every door round them falls shut and stays shut, every lamp stutters, and everything within hearing knows.
    fn betray(&mut self, sim: &mut Sim, n: &Npc) {
        n.tell(sim, "turns", "", 0);
        for k in 0..sim.breakables.len() {
            let p = Vector::from(sim.data.breakables[k].p);
            if sim.breakables[k].kind != BreakableKind::Door || sim.breakables[k].hp <= 0.0 || dist2(p, n.pos) > DOORS {
                continue;
            }
            if sim.breakables[k].on {
                // Not on somebody: `swing` refuses, and then this one stays open.
                if breakables::swing(sim, k).is_none() {
                    continue;
                }
                let id = sim.breakables[k].id;
                sim.events.push(GameEvent::Interact { id, by: 0, what: InteractKind::Door, key: "shut".into() });
            }
            sim.breakables[k].locked = true;
        }
        for p in sim.players.iter_mut().filter(|p| huntable(p) && dist2(p.m.pos, n.pos) < 25.0) {
            p.torch.break_for(TorchFault::Flicker, 9.0);
        }
        combat::make_noise(sim, NoiseKind::Horn, n.leader, n.pos, CALL);
    }

    /// Out of the dark, where nobody looks. 0 = there is no such place.
    fn send_for(&mut self, sim: &mut Sim, n: &Npc) -> u32 {
        let spot = (0..32).find_map(|k| {
            let (a, r) = (k as f32 * 2.399, FROM[0] + (FROM[1] - FROM[0]) * (k % 8) as f32 / 7.0);
            let [x, z] = self.nav.nearest([n.pos.x + a.sin() * r, n.pos.z + a.cos() * r], 1)?;
            let at = Vector::new(x, sim.data.height_at(x, z), z);
            (dist2(at, n.pos) > FROM[0] - 2.0 && !self.in_view(sim, at) && self.nav.steer([x, z], flat(n.pos), 1).is_some()).then_some(at)
        });
        let Some(at) = spot else { return 0 };
        if self.list.len() >= MAX_ENEMIES {
            self.list.remove(0);
        }
        let Some(id) = self.spawn(sim, EnemyKind::Brute, at) else { return 0 };
        self.list.last_mut().unwrap().quarry = n.id;
        id
    }

    /// Only one of them matters to it. It runs past everybody else.
    pub(super) fn step_feast(&mut self, sim: &mut Sim, e: &mut Enemy, dt: f32) {
        let Some(k) = self.npcs.iter().position(|n| n.id == e.quarry && matches!(n.state, N::Odd | N::Held)) else {
            e.quarry = 0;
            e.set(S::Idle);
            return;
        };
        let at = self.npcs[k].pos;
        if self.npcs[k].state == N::Held {
            e.set(S::Grab);
            e.vel = Vector::ZERO;
        } else if dist2(at, e.pos) < e.def.radius + 0.9 {
            self.npcs[k].set(N::Held);
        } else {
            e.set(S::Chase);
            self.walk(sim, e, Some((at, RUSH)), None, dt);
        }
    }

    /// Somebody shot them. True = it was one of these.
    pub(super) fn hit_npc(&mut self, sim: &mut Sim, h: &Hit) -> bool {
        let Some(k) = self.npcs.iter().position(|n| n.id == h.id && n.there()) else { return false };
        let mut n = self.npcs[k].clone();
        n.hp -= h.dmg;
        sim.events.push(GameEvent::EnemyHit { id: n.id, by: h.by, weapon: h.weapon, dmg: h.dmg, p: h.at.into(), impulse: h.dir.into(), weak: false });
        if n.hp <= 0.0 {
            n.tell(sim, "torn", "shot", h.by);
            if n.twist == Twist::Eaten {
                // Shooting a real one is on the bill, and the noise it makes is heard.
                blame::note(sim, Stamp::ShotFriend, h.by, n.id, n.pos, 0.0);
                sim.noise.push(NoiseEvent { tick: sim.tick, kind: NoiseKind::Voice, source: 0, pos: (n.pos + Vector::Y * 1.1).into(), radius: DEATH_NOISE });
            }
            n.set(N::Dead);
        } else if n.twist == Twist::Betrays && !n.done {
            // So you knew.
            n.done = true;
            self.betray(sim, &n);
            n.set(N::Flee);
        } else if n.twist == Twist::Eaten {
            n.afraid = SHOT_FEAR;
            blame::note(sim, Stamp::ShotFriend, h.by, n.id, n.pos, 0.0);
        }
        self.npcs[k] = n;
        true
    }
}
