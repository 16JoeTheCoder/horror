//! The Camp Mule: five seats, one wheel, no doors. Rapier's ray-cast vehicle moves it on the server; every client,
//! the driver's too, only sees where it is. Who sits where is written on the players and nowhere else.
use std::collections::HashMap;
use std::f32::consts::{FRAC_PI_2, PI};

use rapier3d::control::{DynamicRayCastVehicleController, WheelTuning};
use rapier3d::prelude::*;

use crate::carry;
use crate::combat;
use crate::constants::*;
use crate::design::DESIGN;
use crate::enemies::Hit;
use crate::noise::NoiseKind;
use crate::protocol::{GameEvent, InteractKind, VehicleSnap};
use crate::sim::{PlayerState, Sim};
use crate::world::{G_PLAYER, G_PROP, G_STATIC, groups};

/// Where feet go, below the seat anchor.
const FEET: f32 = 0.45;
const REVERSE_SPEED: f32 = 4.0;
/// A wreck still limps home: the story needs it.
const LIMP: f32 = 0.4;
/// Slower than this it only pushes.
const RUN_OVER: f32 = 2.5;
const EJECT_MAX: f32 = 14.0;
/// How far a tick may push somebody out of its way.
const SHOVE: f32 = 0.55;
/// On its side or stuck in the air for this long, it is put back on its wheels.
const UPRIGHT_SEC: f32 = 2.5;

pub struct Cart {
    pub id: u32,
    pub body: RigidBodyHandle,
    pub collider: ColliderHandle,
    ctl: DynamicRayCastVehicleController,
    pub hp: f32,
    pub light: bool,
    horn: bool,
    horn_cd: f32,
    steer: f32,
    tipped_t: f32,
    /// Velocity before the physics step, to see what a crash took away.
    before: Vector,
    /// Seconds until the same player or monster can be run over again. Players are pids, monsters are ids with a high bit.
    struck: HashMap<u64, f32>,
}

impl Cart {
    pub fn pose(&self, sim: &Sim) -> Pose {
        *sim.phys.bodies[self.body].position()
    }
}

fn half() -> Vector {
    Vector::from(DESIGN.vehicle.half)
}

pub fn spawn(sim: &mut Sim, at: Vector, yaw: f32) -> u32 {
    let d = &DESIGN.vehicle;
    let h = half();
    let id = sim.next_cart;
    sim.next_cart += 1;
    // Batteries under the floor: the weight sits low, or it would roll in every bend.
    let inertia = Vector::new(h.y * h.y + h.z * h.z, h.x * h.x + h.z * h.z, h.x * h.x + h.y * h.y) * (d.mass / 3.0);
    let lift = d.wheel_radius + d.suspension + 0.15;
    let (body, collider) = sim.phys.insert(
        RigidBodyBuilder::dynamic().translation(at + Vector::Y * lift).rotation(Vector::Y * yaw).linear_damping(0.15).angular_damping(0.8).can_sleep(true).ccd_enabled(true),
        ColliderBuilder::cuboid(h.x, h.y, h.z)
            .mass_properties(MassProperties::new(Vector::new(0.0, -0.3, 0.0), d.mass, inertia))
            .friction(0.35)
            .restitution(0.1)
            .collision_groups(groups(G_PROP, Group::ALL))
            // Bodies walk against it, but nobody stops 600 kg by standing in front of it.
            .solver_groups(groups(G_PROP, !G_PLAYER)),
    );
    let mut ctl = DynamicRayCastVehicleController::new(body);
    ctl.index_up_axis = 1;
    ctl.index_forward_axis = 2;
    let tuning = WheelTuning { suspension_stiffness: 32.0, suspension_compression: 3.2, suspension_damping: 4.2, max_suspension_travel: d.suspension * 0.8, side_friction_stiffness: 1.0, friction_slip: 2.4, max_suspension_force: d.mass * 9.81 * 2.0 };
    for (x, z) in [(1.0, 1.0), (-1.0, 1.0), (1.0, -1.0), (-1.0, -1.0)] {
        ctl.add_wheel(Vector::new(x * d.track * 0.5, -0.15, z * d.wheel_base * 0.5), -Vector::Y, -Vector::X, d.suspension, d.wheel_radius, &tuning);
    }
    sim.carts.push(Cart { id, body, collider, ctl, hp: d.hp, light: false, horn: false, horn_cd: 0.0, steer: 0.0, tipped_t: 0.0, before: Vector::ZERO, struck: HashMap::new() });
    id
}

/// Takes one away: another map, or a test.
pub fn remove(sim: &mut Sim, id: u32) {
    if let Some(k) = sim.carts.iter().position(|c| c.id == id) {
        let c = sim.carts.remove(k);
        sim.phys.remove_body(c.body);
        for p in sim.players.iter_mut().filter(|p| p.vehicle == id) {
            (p.vehicle, p.seat) = (0, 0);
        }
    }
}

pub fn rider(sim: &Sim, cart: u32, seat: u8) -> Option<usize> {
    sim.players.iter().position(|p| p.vehicle == cart && p.seat == seat)
}

/// Nearest point of a cart to `eye`, for "am I looking at it".
pub fn nearest_point(sim: &Sim, k: usize, eye: Vector) -> Vector {
    let pose = sim.carts[k].pose(sim);
    let h = half();
    pose.transform_point(pose.inverse_transform_point(eye).clamp(-h, h + Vector::Y * 0.6))
}

fn anchor(pose: &Pose, seat: usize) -> Vector {
    pose.transform_point(Vector::from(DESIGN.vehicle.seats[seat]))
}

/// The free seat closest to somebody. The wheel is for people who can hold it.
pub fn free_seat(sim: &Sim, k: usize, from: Vector, drives: bool) -> Option<u8> {
    let (id, pose) = (sim.carts[k].id, sim.carts[k].pose(sim));
    let d = |s: u8| (anchor(&pose, s as usize) - from).length();
    (0..CART_SEATS as u8).filter(|&s| (s > 0 || drives) && rider(sim, id, s).is_none()).min_by(|&a, &b| d(a).total_cmp(&d(b)))
}

pub fn board(sim: &mut Sim, i: usize, k: usize, seat: u8, key: &str) {
    let id = sim.carts[k].id;
    let p = &mut sim.players[i];
    (p.vehicle, p.seat) = (id, seat);
    p.m.roll_t = 0.0;
    p.m.vel = Vector::ZERO;
    sim.phys.wake_up(sim.carts[k].body, true);
    let by = sim.players[i].pid;
    sim.events.push(GameEvent::Interact { id, by, what: InteractKind::Seat, key: key.into() });
}

/// Off the seat and onto free ground: the near side first. On the roof if there is none.
pub fn leave(sim: &mut Sim, i: usize) {
    let (id, seat) = (sim.players[i].vehicle, sim.players[i].seat as usize);
    (sim.players[i].vehicle, sim.players[i].seat) = (0, 0);
    let Some(k) = sim.carts.iter().position(|c| c.id == id) else { return };
    let pose = sim.carts[k].pose(sim);
    let (h, s) = (half(), DESIGN.vehicle.seats[seat]);
    let yaw = heading(&pose);
    let side = if s[0] < 0.0 { -1.0 } else { 1.0 };
    let spot = [(side, 0.0), (-side, 0.0), (0.0, -1.0), (0.0, 1.0)].into_iter().find_map(|(x, z)| {
        // From the edge of the cart, so that the ray for the free spot does not start inside it.
        let local = Vector::new(if x == 0.0 { s[0] } else { x * (h.x + 0.05) }, 0.1, if z == 0.0 { s[2] } else { z * (h.z + 0.05) });
        let out = if x == 0.0 { if z > 0.0 { 0.0 } else { PI } } else { x * FRAC_PI_2 };
        carry::free_spot(sim, pose.transform_point(local) - Vector::Y * 0.7, yaw + out)
    });
    let at = spot.unwrap_or(pose.translation + Vector::Y * (h.y + 0.2));
    let v = sim.phys.bodies[sim.carts[k].body].linvel();
    let p = &mut sim.players[i];
    (p.m.pos, p.m.vel, p.m.grounded) = (at, Vector::new(v.x, 0.0, v.z), false);
    let by = p.pid;
    sim.events.push(GameEvent::Interact { id, by, what: InteractKind::Seat, key: "out".into() });
}

pub fn heading(pose: &Pose) -> f32 {
    let f = pose.rotation * Vector::Z;
    f.x.atan2(f.z)
}

/// How deep a round body at `p` stands in a cart, and the nearest place beside it.
pub fn inside(sim: &Sim, p: [f32; 2], y: f32, r: f32) -> Option<(f32, [f32; 2])> {
    sim.carts.iter().find_map(|c| {
        let pose = c.pose(sim);
        let h = half() + Vector::new(r, 0.0, r);
        let l = pose.inverse_transform_point(Vector::new(p[0], pose.translation.y, p[1]));
        let (dx, dz) = (h.x - l.x.abs(), h.z - l.z.abs());
        if dx <= 0.0 || dz <= 0.0 || y > pose.translation.y + h.y || (pose.rotation * Vector::Y).y < 0.5 {
            return None;
        }
        let out = if dx < dz { Vector::new(h.x.copysign(l.x), l.y, l.z) } else { Vector::new(l.x, l.y, h.z.copysign(l.z)) };
        let w = pose.transform_point(out);
        Some((dx.min(dz), [w.x, w.z]))
    })
}

/// Before the physics step: wheel, pedals, horn, and whoever stands in the way.
pub fn drive(sim: &mut Sim, dt: f32) {
    let d = &DESIGN.vehicle;
    for k in 0..sim.carts.len() {
        let id = sim.carts[k].id;
        // Nobody steers from the grave or from the menu.
        let driver = rider(sim, id, 0).filter(|&i| sim.players[i].alive() && sim.players[i].connected);
        let (gas, wheel, hand, honk) = driver.map_or((0.0, 0.0, false, false), |i| {
            let f = &sim.players[i].input;
            (f.move_z.clamp(-1.0, 1.0), f.move_x.clamp(-1.0, 1.0), f.jump, f.horn)
        });
        let c = &mut sim.carts[k];
        c.struck.retain(|_, t| {
            *t -= dt;
            *t > 0.0
        });
        if let Some(i) = driver {
            c.light = sim.players[i].light;
        }
        let b = &sim.phys.bodies[c.body];
        let (pose, v) = (*b.position(), b.linvel());
        let speed = v.dot(pose.rotation * Vector::Z);
        let health = if c.hp > 0.0 { 1.0 } else { LIMP };
        let top = CART_MAX_SPEED * health;
        // Less lock at speed. The wheel itself needs a moment.
        let lock = d.steer_deg.to_radians() * (1.0 - 0.62 * (speed.abs() / CART_MAX_SPEED).min(1.0));
        c.steer += (-wheel * lock - c.steer).clamp(-2.4 * dt, 2.4 * dt);
        let braking = gas * speed < 0.0 && speed.abs() > 0.6;
        let room = if gas > 0.0 { 1.0 - speed / top } else { 1.0 + speed / REVERSE_SPEED };
        let force = if braking { 0.0 } else { gas * d.engine * health * (room * 3.0).clamp(0.0, 1.0) };
        // The brake is an impulse per wheel and step. Without a driver the parking brake is on.
        let brake = if hand || braking { d.brake } else if driver.is_none() { d.brake * 0.6 } else if gas == 0.0 { d.brake * 0.07 } else { 0.0 } * dt * 0.25;
        for (n, w) in c.ctl.wheels_mut().iter_mut().enumerate() {
            let front = n < 2;
            w.steering = if front { c.steer } else { 0.0 };
            w.engine_force = if front { 0.0 } else { force * 0.5 };
            // The handbrake holds the back wheels only: they lose their grip and it slides.
            w.brake = if hand && front { 0.0 } else { brake };
            w.friction_slip = if hand && !front { 1.1 } else { 2.4 };
        }
        let awake = driver.is_some() || !b.is_sleeping();
        c.before = v;
        c.horn_cd -= dt;
        let blast = honk && c.horn_cd <= 0.0;
        c.horn = honk;
        if blast {
            c.horn_cd = 1.2;
        }
        if awake {
            let skip = c.body;
            let f = QueryFilter::new().groups(groups(G_PLAYER, G_STATIC | G_PROP)).exclude_rigid_body(skip);
            let w = &mut sim.phys;
            let q = w.broad_phase.as_query_pipeline_mut(w.narrow_phase.query_dispatcher(), &mut w.bodies, &mut w.colliders, f);
            c.ctl.update_vehicle(dt, q);
        }
        let by = driver.map_or(0, |i| sim.players[i].pid);
        if blast {
            combat::make_noise(sim, NoiseKind::Horn, by, pose.translation, HORN_NOISE);
            sim.events.push(GameEvent::Horn { id, by });
        } else if driver.is_some() && (sim.tick + id as u64 * 7).is_multiple_of(20) {
            // It whines louder the harder it works.
            combat::make_noise(sim, NoiseKind::Engine, by, pose.translation, 8.0 + 1.6 * speed.abs());
        }
        run_over(sim, k, by, pose, v);
    }
}

fn run_over(sim: &mut Sim, k: usize, by: u32, pose: Pose, v: Vector) {
    let h = half();
    let flat = Vector::new(v.x, 0.0, v.z);
    let speed = flat.length();
    let reach = |at: Vector, r: f32, tall: f32| {
        // Where the cart will be at the end of this tick.
        let l = pose.inverse_transform_point(at - v * DT);
        let low = pose.translation.y - h.y - 0.4;
        l.x.abs() < h.x + r && l.z.abs() < h.z + r && at.y + tall > low && at.y < pose.translation.y + h.y
    };
    for i in 0..sim.players.len() {
        let p = &sim.players[i];
        if p.held() || p.dead || !p.connected || !reach(p.m.pos, CAPSULE_RADIUS, p.m.height) {
            continue;
        }
        let (at, key) = (p.m.pos, p.pid as u64);
        let away = at - pose.translation;
        let head_on = flat.dot(Vector::new(away.x, 0.0, away.z)) > 0.0;
        if speed > RUN_OVER && head_on && !sim.carts[k].struck.contains_key(&key) {
            sim.carts[k].struck.insert(key, 0.8);
            // Off to the side it stands on, or it would be dragged along in front.
            let right = pose.rotation * Vector::X;
            let side = right * away.dot(right).signum() * 0.45;
            combat::damage(sim, i, by, 0, (speed - 2.0) * 7.0, at + Vector::Y, (flat / speed + side).normalize_or_zero(), speed * 0.95 + 1.5, 3.8);
        }
        // Nobody stays inside it.
        if let Some((_, out)) = inside(sim, [at.x, at.z], at.y, CAPSULE_RADIUS + 0.02) {
            // Off the side while it rolls: out through the front it would only catch them again.
            let to = if speed > RUN_OVER {
                let x = (pose.rotation * Vector::X) * pose.inverse_transform_point(at).x.signum() * SHOVE;
                Vector::new(at.x + x.x, at.y + 0.05, at.z + x.z)
            } else {
                Vector::new(out[0], at.y + 0.05, out[1])
            };
            let to = if carry::fits(sim, to) { to } else { Vector::new(at.x, pose.translation.y + h.y + 0.05, at.z) };
            sim.players[i].m.pos = to;
        }
    }
    if speed < RUN_OVER {
        return;
    }
    let mut lost = 0.0f32;
    for n in 0..sim.targets.len() {
        let t = sim.targets[n];
        let key = t.id as u64 | 1 << 40;
        if reach(t.pos, t.radius, t.height) && flat.dot(t.pos - pose.translation) > 0.0 && !sim.carts[k].struck.contains_key(&key) {
            sim.carts[k].struck.insert(key, 0.5);
            sim.enemy_hits.push(Hit { id: t.id, by, weapon: 0, dmg: speed * 11.0, at: t.pos + Vector::Y * (t.height * 0.5), dir: flat / speed, knock: speed });
            // A Brute is a wall with opinions.
            lost = lost.max((t.radius * t.radius * 0.9).min(0.6));
            sim.carts[k].hp = (sim.carts[k].hp - speed * 1.5).max(0.0);
        }
    }
    if lost > 0.0 {
        sim.phys.bodies[sim.carts[k].body].set_linvel(v * (1.0 - lost), true);
        sim.carts[k].before = v * (1.0 - lost);
    }
}

/// After the physics step: crashes, the cliff, carts on their side, and everybody back on their seats.
pub fn settle(sim: &mut Sim, dt: f32) {
    for k in 0..sim.carts.len() {
        let (id, handle, before) = (sim.carts[k].id, sim.carts[k].body, sim.carts[k].before);
        let b = &mut sim.phys.bodies[handle];
        let (mut pose, v) = (*b.position(), b.linvel());
        let bad = !(pose.translation.is_finite() && v.is_finite() && pose.rotation.is_finite());
        let up = (pose.rotation * Vector::Y).y;
        let wheels = sim.carts[k].ctl.wheels().iter().filter(|w| w.raycast_info().is_in_contact).count();
        let c = &mut sim.carts[k];
        c.tipped_t = if up < 0.45 || (wheels == 0 && v.length() < 0.6) { c.tipped_t + dt } else { 0.0 };
        let floor = sim.data.height_at(pose.translation.x, pose.translation.z);
        let edge = sim.data.edge(pose.translation.x, pose.translation.z);
        if bad || c.tipped_t > UPRIGHT_SEC || pose.translation.y < floor - 1.0 || edge > sim.data.limit + 2.0 {
            c.tipped_t = 0.0;
            let at = if bad { sim.data.spawns[0].0.into() } else { pose.translation };
            // Back inside the cliff if it climbed it.
            let k = if edge > sim.data.limit - 2.0 { (sim.data.limit - 3.0) / edge.max(1.0) } else { 1.0 };
            let (x, z) = (at.x * k, at.z * k);
            let yaw = if bad { 0.0 } else { heading(&pose) };
            pose = Pose::from_parts(Vector::new(x, sim.data.height_at(x, z) + 1.0, z), Rotation::from_rotation_y(yaw));
            b.set_position(pose, true);
            b.set_linvel(Vector::ZERO, true);
            b.set_angvel(Vector::ZERO, true);
        }
        let hit = Vector::new(before.x - v.x, (before.y - v.y).min(0.0) * 0.5, before.z - v.z);
        let dv = if bad { 0.0 } else { hit.length() };
        if dv > CART_EJECT_DV {
            c.hp = (c.hp - dv * 9.0).max(0.0);
            sim.events.push(GameEvent::VehicleCrash { id, p: pose.translation.into(), dv });
            for seat in 0..CART_SEATS as u8 {
                if let Some(i) = rider(sim, id, seat) {
                    eject(sim, i, id, &pose, before, dv);
                }
            }
        }
    }
    for i in 0..sim.players.len() {
        let p = &sim.players[i];
        if p.vehicle == 0 {
            continue;
        }
        let Some(k) = sim.carts.iter().position(|c| c.id == p.vehicle) else {
            (sim.players[i].vehicle, sim.players[i].seat) = (0, 0);
            continue;
        };
        if p.dead || !p.connected {
            leave(sim, i);
            continue;
        }
        let pose = sim.carts[k].pose(sim);
        let v = sim.phys.bodies[sim.carts[k].body].linvel();
        let p = &mut sim.players[i];
        p.m.pos = anchor(&pose, p.seat as usize) - (pose.rotation * Vector::Y) * FEET;
        // Shown to others as its speed; `step_motion` never uses it while seated.
        (p.m.vel, p.m.grounded, p.m.roll_t) = (v, false, 0.0);
    }
}

fn eject(sim: &mut Sim, i: usize, id: u32, pose: &Pose, before: Vector, dv: f32) {
    let seat = sim.players[i].seat as usize;
    let at = anchor(pose, seat) + Vector::Y * 0.35;
    (sim.players[i].vehicle, sim.players[i].seat) = (0, 0);
    // The cart stopped. They did not.
    let flat = Vector::new(before.x, 0.0, before.z) * 0.8;
    let mut impulse = flat + Vector::Y * (2.5 + dv * 0.2);
    let n = impulse.length();
    if n > EJECT_MAX {
        impulse *= EJECT_MAX / n;
    }
    let free = carry::fits(sim, at);
    let p = &mut sim.players[i];
    p.m.pos = if free { at } else { pose.translation + Vector::Y * (half().y + 0.1) };
    p.m.grounded = false;
    p.m.vel = Vector::ZERO;
    let (target, dir) = (p.pid, flat.normalize_or_zero());
    sim.events.push(GameEvent::Eject { target, vehicle: id, impulse: impulse.into() });
    let flat = Vector::new(impulse.x, 0.0, impulse.z).length();
    combat::damage(sim, i, 0, 0, (dv - 4.0) * 5.0, at, dir, flat, impulse.y);
}

pub fn snaps(sim: &Sim) -> Vec<VehicleSnap> {
    sim.carts
        .iter()
        .map(|c| {
            let b = &sim.phys.bodies[c.body];
            let (p, r, v) = (b.translation(), b.rotation(), b.linvel());
            let mut seats = [0; CART_SEATS];
            for p in sim.players.iter().filter(|p: &&PlayerState| p.vehicle == c.id) {
                seats[p.seat as usize] = p.pid;
            }
            VehicleSnap { id: c.id, p: p.into(), q: [r.x, r.y, r.z, r.w], v: v.into(), steer: c.steer, speed: v.dot(b.position().rotation * Vector::Z), seats, hp: c.hp / DESIGN.vehicle.hp, light: c.light, horn: c.horn }
        })
        .collect()
}
