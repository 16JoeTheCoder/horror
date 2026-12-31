//! People who were here before you. One waits in each chapter, comes along if you find them, and is one of two things:
//! somebody who shuts the doors on you and calls the rest, or somebody who is eaten in front of you. Nothing they do or
//! say tells which, and no stage needs them.
use super::*;
use crate::protocol::{BreakableKind, InteractKind, MapId, NpcSnap, NpcState as N, TorchFault};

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
    with: f32,
    leader: u32,
    line: f32,
    hp: f32,
    /// What came for them.
    by: u32,
}

/// Who, as which character, and where they sit.
const WHO: [(MapId, &str, u8, P2); 2] = [(MapId::Pinefall, "Wade", 2, [-48.5, 60.5]), (MapId::Site09, "Odile", 1, [-36.0, 77.0])];

impl Npc {
    pub fn snap(&self) -> NpcSnap {
        NpcSnap { id: self.id, char_id: self.char_id, name: self.name, p: self.pos.into(), yaw: self.yaw, state: self.state, speed: self.speed }
    }
    fn set(&mut self, s: N) {
        (self.state, self.t, self.speed) = (s, 0.0, 0.0);
    }
    /// A body that turned into something else leaves nothing behind.
    pub fn t_shown(&self) -> bool {
        self.t < 900.0
    }
    pub fn there(&self) -> bool {
        self.state != N::Dead
    }
    fn tell(&self, sim: &mut Sim, what: &'static str, key: &'static str, by: u32) {
        sim.events.push(GameEvent::Npc { id: self.id, what, key, by, p: self.pos.into() });
    }
}

impl EnemySystem {
    /// One per chapter, and the seed decides what they are.
    pub(super) fn settle(&mut self, sim: &mut Sim) {
        self.settled = true;
        for (map, name, char_id, at) in WHO {
            if map != sim.data.map {
                continue;
            }
            let Some([x, z]) = self.nav.nearest(at, 0) else { continue };
            let id = self.next_id;
            self.next_id = self.next_id.wrapping_add(1).max(1);
            let twist = if sim.data.seed.wrapping_mul(0x9E37_79B9) >> 31 == 0 { Twist::Betrays } else { Twist::Eaten };
            let with = sim.rng.range(WITH_YOU[0], WITH_YOU[1]);
            self.npcs.push(Npc { id, char_id, name, pos: Vector::new(x, sim.data.height_at(x, z), z), yaw: 0.0, speed: 0.0, state: N::Wait, t: 0.0, twist, done: false, with, leader: 0, line: 0.0, hp: HP, by: 0 });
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
        // What is left of them lies there for a while.
        all.retain(|n| n.there() || n.t < 90.0);
        self.npcs = all;
    }

    fn step_npc(&mut self, sim: &mut Sim, n: &mut Npc, dt: f32) {
        let near = sim.players.iter().filter(|p| huntable(p)).min_by(|a, b| {
            let d = |p: &PlayerState| dist2(p.m.pos, n.pos) - if p.pid == n.leader { 4.0 } else { 0.0 };
            d(a).total_cmp(&d(b))
        });
        let lead = near.map(|p| (p.pid, p.m.pos));
        match n.state {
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
                let Some((pid, at)) = lead else { return n.speed = 0.0 };
                n.leader = pid;
                let d = dist2(at, n.pos);
                n.with -= if d < 14.0 { dt } else { 0.0 };
                n.line -= dt;
                if n.line <= 0.0 {
                    n.line = sim.rng.range(SPEAK[0], SPEAK[1]);
                    n.tell(sim, "says", if n.with < 15.0 { "close" } else { "walk" }, 0);
                }
                // Nobody has to wait for them, and nobody sees them catch up.
                if d > 38.0 && !self.in_view(sim, n.pos) {
                    let back = sim.players.iter().find(|p| p.pid == pid).map_or(at, |p| at - combat::aim_dir(p.m.yaw, 0.0) * 9.0);
                    if let Some([x, z]) = self.nav.nearest(flat(back), 0) {
                        let to = Vector::new(x, sim.data.height_at(x, z), z);
                        if !self.in_view(sim, to) && (to.y - at.y).abs() < 1.5 {
                            n.pos = to;
                        }
                    }
                }
                self.stroll(sim, n, (d > NEAR).then_some((at, if d > 7.0 { PACE * 1.3 } else { PACE })), dt);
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
                if n.t > 3.0 {
                    n.set(N::Follow);
                }
            }
            N::Dead => {}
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
        let mut p = [n.pos.x + x * pace * dt, n.pos.z + z * pace * dt];
        self.nav.resolve(&mut p, 0.4);
        let at = Vector::new(p[0], sim.data.height_at(p[0], p[1]), p[1]);
        n.speed = dist2(at, n.pos) / dt;
        n.yaw = turn(n.yaw, x.atan2(z), 1.0 - (-8.0 * dt).exp());
        n.pos = at;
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
            n.set(N::Dead);
        } else if n.twist == Twist::Betrays && !n.done {
            // So you knew.
            n.done = true;
            self.betray(sim, &n);
            n.set(N::Flee);
        }
        self.npcs[k] = n;
        true
    }
}
