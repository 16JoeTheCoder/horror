//! CS19: companions. A companion is a player nobody sits behind: the same body, queue, damage and doors, and an `InputFrame` every
//! tick like everybody. It acts on what `senses::scan` tells it, on its own screen (`goals`), and on nothing else.
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap, HashMap};
use std::f32::consts::{PI, TAU};

use rapier3d::prelude::Vector;

use crate::constants::{DT, STAMINA_MAX, TICK_HZ, WALK_SPEED};
use crate::director::Loot;
use crate::interact::{self, Use};
use crate::locker;
use crate::nav::Nav;
use crate::protocol::{BeaconSnap, BreakableKind, GameEvent, InputFrame, InteractKind};
use crate::senses::{self, Belief, Percept, Seen, Seems};
use crate::sim::Sim;
use crate::tune::{self, T};

pub const NAMES: [&str; 6] = ["Marek", "Jonah", "Tilda", "Ansel", "Ruth", "Petra"];

/// How one of them is built: numbers only, one row for each name. No branch anywhere reads a name.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Temper {
    /// Braver people need more before they run, and fear weighs less on them.
    pub nerve: f32,
    /// Multiplies how long the world can turn before they answer it.
    pub reaction: f32,
    /// The distance they like to keep behind you, 3.3 to 5.3 m.
    pub follow: f32,
    /// How readily they speak and joke.
    pub chat: f32,
    /// How far a noise draws the eye, and how long they stare at it.
    pub curiosity: f32,
    /// How often they look over the shoulder.
    pub behind: f32,
}

impl Default for Temper {
    fn default() -> Self {
        Temper { nerve: 1.0, reaction: 1.0, follow: 4.3, chat: 1.0, curiosity: 1.0, behind: 1.0 }
    }
}

pub const TEMPER: [Temper; 6] = [
    // Marek: brave and slow.
    Temper { nerve: 1.45, reaction: 1.35, follow: 4.8, chat: 0.7, curiosity: 0.8, behind: 0.5 },
    // Jonah: jokes and runs first.
    Temper { nerve: 0.8, reaction: 0.72, follow: 3.4, chat: 1.45, curiosity: 1.3, behind: 0.4 },
    // Tilda: steady, watches behind.
    Temper { nerve: 1.05, reaction: 1.0, follow: 4.2, chat: 0.85, curiosity: 0.9, behind: 1.45 },
    // Ansel: curious.
    Temper { nerve: 0.95, reaction: 1.1, follow: 4.5, chat: 0.65, curiosity: 1.55, behind: 0.75 },
    // Ruth: jumpy and talkative.
    Temper { nerve: 0.68, reaction: 0.85, follow: 4.0, chat: 1.2, curiosity: 0.85, behind: 1.15 },
    // Petra: stays behind you and hardly speaks.
    Temper { nerve: 1.0, reaction: 1.15, follow: 5.3, chat: 0.3, curiosity: 0.55, behind: 0.9 },
];

pub fn temper_for(name: &str, pid: u32) -> &'static Temper {
    let k = NAMES.iter().position(|n| *n == name).unwrap_or(pid as usize % NAMES.len());
    &TEMPER[k]
}

/// They follow at this distance: not in your face, not a stranger across the field.
const FOLLOW_MIN: f32 = 3.35;
const FOLLOW_MAX: f32 = 5.3;
const TOO_CLOSE: f32 = 2.0;
/// A bot stuck this long tries something else.
const STUCK_SEC: f32 = 2.0;
/// Left this far behind, it runs to catch up.
const LEFT_BEHIND: f32 = 45.0;
/// A goal starts to interest them only this long after the squad stopped going for it.
const GOAL_WAIT: f32 = 20.0;
/// How near a human has to be to count as going for the goal.
const GOAL_NEAR: f32 = 8.0;
/// How long the fastest and slowest take to react.
const REACT_MIN: f32 = 0.35;
/// Something seen within this many ticks is still in sight.
const FRESH: u64 = 10;
/// Still counted as "there" between looks: a glance behind or a scan beat must not make them lost.
const RECENT: u64 = 90;
const HIDE_NEAR: f32 = 9.0;
/// Panic: run this long, then lose the nerve this long; and the quiet that must follow one.
const PANIC_RUN: f32 = 3.0;
const PANIC_FALTER: f32 = 1.6;
const PANIC_GAP: f32 = 15.0;
/// Look at where a noise came from for this long, then go back.
const SEARCH_SEC: f32 = 4.0;
/// A closed door this near in the way gets an F.
const DOOR_REACH: f32 = 1.9;
/// Drag a downed friend this far from what is standing over them.
const DRAG_DIST: f32 = 9.0;
/// A threat this close and closing, or a friend in its grip, or a person's shot, puts the gun up.
const GUN_CLOSE: f32 = 6.0;
const SHOT_MEMORY: f32 = 3.0;
/// Two sightings of the same friend farther apart than this in one look: nobody knows which is which.
const DOUBLE_GAP: f32 = 3.0;
/// Shortest time between two noise searches.
const SEARCH_GAP: f32 = 20.0;

/// What one of them is doing: one thing at a time.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Act {
    #[default]
    Follow,
    Wait,
    Fetch,
    Use,
    Revive,
    Hide,
    Panic,
    Search,
}

/// The same friend seen in two places in one look.
#[derive(Debug, Clone, Copy)]
struct Torn {
    fid: u32,
    a: Vector,
    b: Vector,
    tick: u64,
}

#[derive(Debug, Default)]
pub struct Mind {
    pub act: Act,
    pub act_t: f32,
    seq: u32,
    yaw: f32,
    pitch: f32,
    yaw_v: f32,
    pitch_v: f32,
    init: bool,
    temper: Temper,
    /// What they last made of each friend, keyed by that friend's public id.
    friends: HashMap<u32, Belief>,
    /// What the eyes said about each friend, carried on the percept (`Seen`), and when.
    friend_seen: HashMap<u32, (Seen, u64)>,
    /// Whether each friend is a person at a keyboard, or another companion.
    friend_person: HashMap<u32, bool>,
    /// Seconds with no friend in sight.
    alone_t: f32,
    /// Things that were not human, last known places, decaying over twelve seconds.
    wrong: Vec<Belief>,
    /// Noises, last known rough places.
    heard: Vec<Belief>,
    /// Seconds a seen thing has still been closing, judged from two percepts of it.
    close_t: f32,
    /// Seconds since a shot was heard; a person shooting puts guns up.
    shot_t: f32,
    /// The same friend in two places in one look, until one of them shows itself.
    torn: Option<Torn>,
    leader: u32,
    last_leader: Option<Vector>,
    /// Reaction delay: the world can change before they do.
    react: f32,
    engaged: bool,
    threat_t: f32,
    talk_cd: f32,
    say: Option<(&'static str, i32)>,
    /// The leading friend's light and crouch, seen, wanted and only later copied: 0.3 to 1.2 s of lag.
    obs_crouch: bool,
    obs_light: bool,
    pose_crouch: bool,
    pose_light: bool,
    crouch_t: f32,
    light_t: f32,
    crouch: bool,
    light: bool,
    /// Looking around: occasional glances behind.
    look_t: f32,
    glance_t: f32,
    /// Idle shifts of weight: a half step, a look at the trees, the torch over the ground.
    idle_t: f32,
    idle_len: f32,
    idle_kind: u8,
    idle_yaw: f32,
    idle_step_sign: f32,
    /// Scanning: two to four chosen directions with pauses, never a full spin.
    scan_wait: f32,
    scan_dir: f32,
    scan_i: u8,
    scan_n: u8,
    scan_base: f32,
    scan_used: bool,
    /// Where the eyes wander while the feet walk: the path, the friend, a noise, by turns.
    gaze_t: f32,
    gaze_mode: u8,
    /// The walk to wherever the feet are headed, in one-metre waypoints, and where it was planned to.
    path: Vec<Vector>,
    path_for: Vector,
    /// Stuck: how long the feet have made no headway, where, and what to walk round after two tries.
    stuck: f32,
    anchor: Vector,
    anchor_ok: bool,
    stuck_n: u8,
    stuck_tick: u64,
    stuck_pos: Vector,
    stuck_block: Option<(Vector, [f32; 2])>,
    /// The tablet in the pocket: a rough squad place when nobody has been in sight for a while.
    map_at: Option<Vector>,
    map_dir: [f32; 2],
    map_age: f32,
    map_cd: f32,
    last_friend_seen: u64,
    /// Noise searches: when the last one started and ended, and the quiet before the next.
    search_cd: f32,
    search_end_tick: u64,
    detour: f32,
    detour_sign: f32,
    /// Pulses of F, G, reload, trigger.
    fire_prev: bool,
    f_cool: f32,
    carry_cool: f32,
    reload_cool: f32,
    /// The goal on their screen, and how long the squad has stopped going for it.
    goal_sig: Vec<(String, Vector)>,
    goal_t: f32,
    goal_idle: f32,
    human_going: bool,
    interested: bool,
    announced: bool,
    /// A downed friend they are going to, lifting them or holding F.
    pub revive_pid: u32,
    down_known: HashMap<u32, bool>,
    drag_goal: Option<Vector>,
    drag_t: f32,
    /// Locker they are heading for.
    hide_id: u32,
    hide_wait: f32,
    /// Where the panic started, and seconds until another panic is allowed.
    panic_from: Vector,
    panic_cd: f32,
    /// Chase until near, stop until close.
    chasing: bool,
    /// Gap over six metres to four metres: jog, unless out of breath.
    jog: bool,
    winded: bool,
    /// Scratch for A*: reused, never freshly allocated for every plan.
    plan_g: Vec<u32>,
    plan_came: Vec<u32>,
    plan_heap: BinaryHeap<Reverse<(u32, u32)>>,
    /// Already called out about the core.
    core_said: bool,
}

impl Mind {
    fn want(&mut self, key: &'static str, priority: i32) {
        let weighted = (priority as f32 * self.temper.chat).round() as i32;
        if self.say.is_none_or(|(_, p)| weighted > p) {
            self.say = Some((key, weighted));
        }
    }
}

#[derive(Debug, Default)]
pub struct Companions {
    pub minds: HashMap<u32, Mind>,
}

impl Companions {
    /// Before `Sim::step`. `seen`: by pid, what each of them can make out; missing = nothing new this tick. `goals`: the beacons on every screen.
    pub fn tick(&mut self, sim: &mut Sim, nav: &mut Nav, seen: &HashMap<u32, Vec<Percept>>, goals: &[BeaconSnap], _stage: &str, dt: f32) {
        for pid in seen.keys() {
            self.minds.entry(*pid).or_default();
        }
        let mut pids: Vec<u32> = self.minds.keys().copied().collect();
        pids.sort_unstable();
        // One of them may take on the goal the squad stopped going for; the other stays with the person.
        let runner = pids.iter().copied().filter(|pid| sim.index(*pid).is_some_and(|i| sim.players[i].alive())).min();
        let mut want: Vec<(u32, &'static str, i32)> = Vec::new();
        for pid in pids {
            let Some(i) = sim.index(pid) else { continue };
            let mut mind = match self.minds.remove(&pid) {
                Some(m) => m,
                None => Mind::default(),
            };
            mind.talk_cd = (mind.talk_cd - dt).max(0.0);
            let frame = think(sim, nav, &mut mind, i, seen.get(&pid), goals, runner == Some(pid), dt);
            if let Some((key, pr)) = mind.say.take() {
                want.push((pid, key, pr));
            }
            sim.players[i].queue.push_back(frame.sanitize());
            self.minds.insert(pid, mind);
        }
        // One line for all of them together, kept for everybody.
        let line = want.iter().copied().filter(|w| self.minds.get(&w.0).is_some_and(|m| m.talk_cd <= 0.0)).max_by_key(|w| w.2);
        if let Some((by, key, _)) = line {
            let cd = tune::get(T::BotTalk);
            for m in self.minds.values_mut() {
                m.talk_cd = cd;
            }
            sim.events.push(GameEvent::Callout { by, key });
        }
    }
}

fn flat_dist(a: Vector, b: Vector) -> f32 {
    (a.x - b.x).hypot(a.z - b.z)
}

fn heading(from: Vector, to: Vector) -> f32 {
    (to.x - from.x).atan2(to.z - from.z)
}

/// Eases the head: an acceleration-limited spring capped at 6 rad/s (9 when frightened), with a little overshoot.
fn ease_head(mind: &mut Mind, want_yaw: f32, want_pitch: f32, dt: f32, scared: bool) {
    let mut d = (want_yaw - mind.yaw).rem_euclid(TAU);
    if d > PI {
        d -= TAU;
    }
    let top = if scared { 9.0 } else { 6.0 };
    let k = 120.0f32;
    let c = 15.5f32;
    let acc = (k * d - c * mind.yaw_v).clamp(-160.0, 160.0);
    mind.yaw_v = (mind.yaw_v + acc * dt).clamp(-top, top);
    mind.yaw = (mind.yaw + mind.yaw_v * dt).rem_euclid(TAU);
    let dp = want_pitch - mind.pitch;
    let pacc = (k * dp - c * mind.pitch_v).clamp(-160.0, 160.0);
    mind.pitch_v = (mind.pitch_v + pacc * dt).clamp(-top, top);
    mind.pitch = (mind.pitch + mind.pitch_v * dt).clamp(-1.3, 1.3);
}

/// Turns toward a point. True when the face points at it already.
fn face(mind: &mut Mind, eye: Vector, at: Vector, dt: f32, scared: bool, f: &mut InputFrame) -> bool {
    let to = at - eye;
    let h = to.x.hypot(to.z);
    if h < 1e-3 && to.y.abs() < 1e-3 {
        return true;
    }
    let want_yaw = to.x.atan2(to.z);
    let want_pitch = if h > 1e-3 { to.y.atan2(h).clamp(-1.25, 1.25) } else { 0.0 };
    ease_head(mind, want_yaw, want_pitch, dt, scared);
    f.yaw = mind.yaw;
    f.pitch = mind.pitch;
    crate::combat::aim_dir(mind.yaw, mind.pitch).dot(to.normalize_or_zero()) > 0.92
}

/// Feet in a world direction, head wherever it is: the input frame is relative to the yaw, so they strafe.
fn set_move(f: &mut InputFrame, yaw: f32, dir: [f32; 2], sprint: bool) {
    let (sy, cy) = yaw.sin_cos();
    let mut fz = dir[0] * sy + dir[1] * cy;
    let mut fx = dir[0] * -cy + dir[1] * sy;
    let len = fx.hypot(fz);
    if len > 1.0 {
        fx /= len;
        fz /= len;
    }
    f.move_x = fx;
    f.move_z = fz;
    f.sprint = sprint;
}

/// Looks at two to four chosen directions, pausing at each. Never a full spin.
fn look_around(sim: &mut Sim, mind: &mut Mind, dt: f32, f: &mut InputFrame) {
    mind.scan_used = true;
    let fresh_company = mind.friends.is_empty();
    if mind.scan_n == 0 {
        mind.scan_n = if fresh_company { 4 } else { 2 + (sim.rng.f() * 2.999) as u8 };
        mind.scan_i = 0;
        mind.scan_base = mind.yaw;
        mind.scan_wait = 0.0;
    }
    if mind.scan_wait <= 0.0 {
        if mind.scan_i >= mind.scan_n {
            mind.scan_base = mind.yaw;
            mind.scan_n = 2 + (sim.rng.f() * 2.999) as u8;
            mind.scan_i = 0;
        }
        let i = mind.scan_i;
        {
            // Ahead, behind, then the sides: chosen directions with a pause at each, never a spin.
            // Four directions a quarter turn apart leave no sector of the dark unlooked at.
            let off = match (mind.scan_n, i) {
                (2, 0) => 0.0,
                (2, _) => PI,
                (3, 0) => 0.0,
                (3, 1) => TAU / 3.0,
                (3, _) => -TAU / 3.0,
                (4, 0) => 0.0,
                (4, 1) => PI * 0.5,
                (4, 2) => -PI * 0.5,
                _ => PI,
            };
            mind.scan_dir = (mind.scan_base + off + sim.rng.range(-0.15, 0.15)).rem_euclid(TAU);
        }
        // Time enough to turn the head there, then a pause to look.
        let mut diff = (mind.scan_dir - mind.yaw).rem_euclid(TAU);
        if diff > PI {
            diff = TAU - diff;
        }
        mind.scan_wait = diff / 5.0 + if fresh_company { if i == 0 { sim.rng.range(0.2, 0.3) } else { sim.rng.range(0.45, 0.65) } } else { sim.rng.range(0.9, 1.6) };
        mind.scan_i += 1;
    }
    mind.scan_wait -= dt;
    ease_head(mind, mind.scan_dir, 0.0, dt, false);
    f.yaw = mind.yaw;
    f.pitch = mind.pitch;
}

/// Stands and watches a friend: looks at them, glances over the shoulder by temperament, and shifts weight when idle.
fn watch_friend(sim: &mut Sim, mind: &mut Mind, pos: Vector, eye: Vector, at: Vector, dt: f32, scared: bool, f: &mut InputFrame) {
    let temper = mind.temper;
    if mind.glance_t > 0.0 {
        let back = heading(pos, at) + PI;
        ease_head(mind, back, 0.0, dt, scared);
        f.yaw = mind.yaw;
        f.pitch = mind.pitch;
        return;
    }
    if mind.idle_len > 0.0 {
        mind.idle_len -= dt;
        match mind.idle_kind {
            0 => {
                // A half step sideways.
                f.move_x = 0.32 * mind.idle_step_sign;
                ease_head(mind, heading(pos, at), 0.0, dt, scared);
            }
            1 | 3 => ease_head(mind, mind.idle_yaw, 0.0, dt, scared),
            2 => {
                // The torch over the ground.
                let h = heading(pos, at);
                ease_head(mind, h, -0.25, dt, scared);
            }
            _ => {}
        }
        f.yaw = mind.yaw;
        f.pitch = mind.pitch;
        if mind.idle_len <= 0.0 {
            mind.idle_t = sim.rng.range(2.5, 4.5);
        }
        return;
    }
    if mind.look_t > 5.0 / temper.behind.max(0.4) && sim.rng.f() < dt * 0.55 * temper.behind {
        mind.glance_t = 0.85;
        mind.look_t = 0.0;
        return;
    }
    if mind.idle_t <= 0.0 {
        mind.idle_t = sim.rng.range(2.6, 4.8);
        let r = sim.rng.f();
        mind.idle_kind = if r < 0.3 {
            0
        } else if r < 0.62 || !mind.light {
            1
        } else if r < 0.82 {
            2
        } else {
            3
        };
        mind.idle_len = sim.rng.range(0.5, 1.3);
        match mind.idle_kind {
            0 => {
                mind.idle_step_sign = if sim.rng.f() < 0.5 { -1.0 } else { 1.0 };
                mind.idle_len = 0.42;
            }
            _ => {
                let h = heading(pos, at);
                let off = sim.rng.range(0.15, 0.35) * if sim.rng.f() < 0.5 { -1.0 } else { 1.0 };
                mind.idle_yaw = (h + off).rem_euclid(TAU);
            }
        }
    }
    face(mind, eye, at, dt, scared, f);
}

/// What the eyes wander to while the feet walk: the path, the friend, or a noise, by turns.
fn travel_gaze(sim: &mut Sim, mind: &mut Mind, pos: Vector, leader_at: Option<Vector>, now: u64) -> Option<Vector> {
    if mind.gaze_t <= 0.0 {
        mind.gaze_t = sim.rng.range(1.3, 3.0);
        let friend = leader_at.filter(|l| flat_dist(pos, *l) < 18.0);
        let noise = mind
            .heard
            .iter()
            .filter(|b| now.saturating_sub(b.tick) <= 25)
            .map(|b| b.at)
            .min_by(|a, b| flat_dist(pos, *a).total_cmp(&flat_dist(pos, *b)))
            .filter(|n| flat_dist(pos, *n) < 22.0);
        let wn = if noise.is_some() { 0.9 * mind.temper.curiosity } else { 0.0 };
        let wf = if friend.is_some() { 1.7 } else { 0.0 };
        let r = sim.rng.f() * (2.2 + wf + wn);
        mind.gaze_mode = if r < 2.2 { 0 } else if r < 2.2 + wf { 1 } else { 2 };
    }
    match mind.gaze_mode {
        1 => leader_at,
        2 => mind
            .heard
            .iter()
            .filter(|b| now.saturating_sub(b.tick) <= 25)
            .map(|b| b.at)
            .min_by(|a, b| flat_dist(pos, *a).total_cmp(&flat_dist(pos, *b))),
        _ => None,
    }
}

/// A closed door between here and where the next step goes.
fn closed_door_ahead(sim: &Sim, pos: Vector, dir: [f32; 2], reach: f32) -> Option<(usize, f32)> {
    let mut best: Option<(usize, f32)> = None;
    for (k, b) in sim.breakables.iter().enumerate() {
        if b.kind != BreakableKind::Door || b.hp <= 0.0 || b.collider.is_none() {
            continue;
        }
        let d = &sim.data.breakables[k];
        let (tx, tz) = (d.p[0] - pos.x, d.p[2] - pos.z);
        let dist = tx.hypot(tz);
        if dist > reach {
            continue;
        }
        let along = if dist > 1e-3 { (tx / dist) * dir[0] + (tz / dist) * dir[1] } else { 1.0 };
        if along > 0.05 || dist < 1.0 {
            if best.is_none_or(|(_, bd)| dist < bd) {
                best = Some((k, dist));
            }
        }
    }
    best
}

/// A doorframe right underfoot: companions do not stand in doorways.
fn in_doorway(sim: &Sim, pos: Vector, reach: f32) -> Option<Vector> {
    sim.breakables
        .iter()
        .enumerate()
        .filter(|(_, b)| b.kind == BreakableKind::Door && b.hp > 0.0)
        .filter_map(|(k, _)| {
            let d = &sim.data.breakables[k];
            let p = Vector::new(d.p[0], d.p[1], d.p[2]);
            (flat_dist(pos, p) < reach).then_some(p)
        })
        .min_by(|a, b| flat_dist(pos, *a).total_cmp(&flat_dist(pos, *b)))
}

/// A clear place a distance away from something, for a downed friend or for a panicking one with nobody in mind.
fn away_point(sim: &Sim, nav: &mut Nav, pos: Vector, from: Vector, dist: f32) -> Option<Vector> {
    let base = pos - from;
    let (bx, bz) = if base.x.hypot(base.z) > 0.05 {
        let n = base.x.hypot(base.z);
        (base.x / n, base.z / n)
    } else {
        (1.0, 0.0)
    };
    let start = bx.atan2(bz);
    for d in [dist, 4.0] {
        for off in [0.0f32, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3, PI] {
            let a = start + off;
            let (x, z) = (pos.x + a.sin() * d, pos.z + a.cos() * d);
            if nav.walkable([x, z], 0) && (flat_dist(pos, Vector::new(x, 0.0, z)) < 1.2 || nav.steer([pos.x, pos.z], [x, z], 0).is_some()) {
                return Some(Vector::new(x, sim.data.height_at(x, z), z));
            }
        }
    }
    None
}

/// A place to stand out of the way of two things at once.
fn away_from_two(sim: &Sim, nav: &mut Nav, pos: Vector, a: Vector, b: Vector, dist: f32) -> Option<Vector> {
    let dir = |from: Vector| {
        let d = pos - from;
        let n = d.x.hypot(d.z);
        if n > 0.05 { [d.x / n, d.z / n] } else { [0.0, 0.0] }
    };
    let (da, db) = (dir(a), dir(b));
    let mut sum = [da[0] + db[0], da[1] + db[1]];
    let n = sum[0].hypot(sum[1]);
    if n < 0.15 {
        let mid = a + (b - a) * 0.5;
        sum = dir(mid);
    } else {
        sum = [sum[0] / n, sum[1] / n];
    }
    let base = sum[0].atan2(sum[1]);
    for off in [0.0f32, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4] {
        let h = base + off;
        for d in [dist, 3.5] {
            let (x, z) = (pos.x + h.sin() * d, pos.z + h.cos() * d);
            if nav.walkable([x, z], 0) && (flat_dist(pos, Vector::new(x, 0.0, z)) < 1.2 || nav.steer([pos.x, pos.z], [x, z], 0).is_some()) {
                return Some(Vector::new(x, sim.data.height_at(x, z), z));
            }
        }
    }
    away_point(sim, nav, pos, a + (b - a) * 0.5, dist)
}

fn nearest_locker(sim: &Sim, nav: &mut Nav, pos: Vector, reach: f32) -> Option<u32> {
    let mut best: Option<(f32, u32)> = None;
    for t in sim.data.interacts.iter().filter(|t| t.kind == InteractKind::Locker) {
        let (s, c) = t.yaw.sin_cos();
        let front = Vector::new(t.p[0] + s * (locker::FRONT + 1.0), t.p[1], t.p[2] + c * (locker::FRONT + 1.0));
        let d = flat_dist(pos, front);
        if d > reach || (d > 1.5 && nav.steer([pos.x, pos.z], [front.x, front.z], 0).is_none()) {
            continue;
        }
        if best.is_none_or(|(bd, _)| d < bd) {
            best = Some((d, t.id));
        }
    }
    best.map(|(_, id)| id)
}

/// What is on the next step's way. None when there is no path: they wait rather than walk into the dark.
#[allow(clippy::too_many_arguments)]
fn go(
    sim: &Sim,
    nav: &mut Nav,
    mind: &mut Mind,
    pos: Vector,
    eye: Vector,
    to: Vector,
    stop: f32,
    sprint: bool,
    gaze: Option<Vector>,
    scared: bool,
    dt: f32,
    f: &mut InputFrame,
) -> bool {
    go_ex(sim, nav, mind, pos, eye, to, stop, sprint, gaze, false, scared, dt, f)
}

#[allow(clippy::too_many_arguments)]
fn go_ex(
    sim: &Sim,
    nav: &mut Nav,
    mind: &mut Mind,
    pos: Vector,
    eye: Vector,
    to: Vector,
    stop: f32,
    sprint: bool,
    gaze: Option<Vector>,
    look_back: bool,
    scared: bool,
    dt: f32,
    f: &mut InputFrame,
) -> bool {
    let d_to = flat_dist(pos, to);
    if d_to <= stop {
        mind.stuck = 0.0;
        mind.anchor_ok = false;
        return false;
    }
    let d;
    if d_to < 9.0 && mind.stuck_block.is_none() {
        // Close by: follow the same one-metre grid the person walks on, or a wider detour loses them at a corner.
        d = nav.steer([pos.x, pos.z], [to.x, to.z], 0).unwrap_or_else(|| {
            let h = heading(pos, to);
            [h.sin(), h.cos()]
        });
    } else {
        if mind.path.is_empty() || flat_dist(mind.path_for, to) > 1.5 {
            let moved_on = flat_dist(mind.path_for, to) > 1.5;
            if moved_on {
                mind.stuck_block = None;
                mind.stuck_n = 0;
            }
            if plan_turn(sim) {
                mind.path = plan_path(sim, nav, pos, to, mind).unwrap_or_default();
                mind.path_for = to;
            } else if moved_on {
                // The other companion is planning this tick: steer on the grid for one tick and plan next.
                mind.path.clear();
            }
        }
        while let Some(&wp) = mind.path.first() {
            if flat_dist(pos, wp) < 0.75 {
                mind.path.remove(0);
            } else {
                break;
            }
        }
        if let Some(&wp) = mind.path.first() {
            let h = heading(pos, wp);
            d = [h.sin(), h.cos()];
        } else {
            // No plan this tick: the grid still points the way; the body slides and the stuck timer turns them aside.
            let h = heading(pos, to);
            d = nav.steer([pos.x, pos.z], [to.x, to.z], 0).unwrap_or([h.sin(), h.cos()]);
        }
    }
    let [dx, dz] = d;
    // Stuck means the feet made no headway at all: a gap that stays open while walking is not stuck.
    if !mind.anchor_ok || flat_dist(pos, mind.anchor) > 1.25 {
        mind.anchor = pos;
        mind.anchor_ok = true;
        mind.stuck = 0.0;
    }
    if mind.detour <= 0.0 {
        mind.stuck += dt;
        if mind.stuck >= STUCK_SEC {
            mind.stuck = 0.0;
            mind.anchor = pos;
            mind.anchor_ok = true;
            let now_t = sim.tick;
            if flat_dist(pos, mind.stuck_pos) < 2.5 && now_t.saturating_sub(mind.stuck_tick) <= 6 * TICK_HZ as u64 {
                mind.stuck_n = mind.stuck_n.saturating_add(1);
            } else {
                mind.stuck_n = 1;
            }
            mind.stuck_pos = pos;
            mind.stuck_tick = now_t;
            mind.path.clear();
            if mind.stuck_n >= 2 {
                // Twice at the same spot: the way ahead is wrong, not the feet. Replan round the cells in front.
                mind.stuck_block = Some((pos, [dx, dz]));
            } else {
                mind.detour = 1.2;
                mind.detour_sign = if mind.detour_sign >= 0.0 { -1.0 } else { 1.0 };
            }
            mind.want("lost", 30);
        }
    }
    let [dx, dz] = if mind.detour > 0.0 {
        // Stuck: a sideways step, the other way next time.
        let turn: f32 = if mind.detour_sign >= 0.0 { 1.3 } else { -1.3 };
        let (s, c) = turn.sin_cos();
        [dx * c + dz * s, dz * c - dx * s]
    } else {
        [dx, dz]
    };
    if !look_back && mind.detour <= 0.0
        && let Some((k, dist)) = closed_door_ahead(sim, pos, [dx, dz], DOOR_REACH)
    {
        // A shut door in the way: go up to it, look at it and press F, as anybody would.
        let d = &sim.data.breakables[k];
        let at = Vector::new(d.p[0], d.p[1] + d.half[1].min(1.1), d.p[2]);
        let ok = face(mind, eye, at, dt, scared, f);
        if ok && dist <= 2.25 && mind.f_cool <= 0.0 {
            f.revive = true;
            mind.f_cool = 0.45;
        }
        return true;
    }
    let look = gaze.filter(|g| {
        if look_back {
            return flat_dist(pos, *g) > 0.4;
        }
        let v = *g - pos;
        let n = v.x.hypot(v.z).max(0.01);
        flat_dist(pos, *g) > 0.4 && (v.x * dx + v.z * dz) / n > 0.25
    });
    if let Some(g) = look {
        // Eyes front-of-shoulder only: the feet still go the way they were going, with a little side-step.
        face(mind, eye, g, dt, scared, f);
    } else {
        ease_head(mind, dx.atan2(dz), 0.0, dt, scared);
        f.yaw = mind.yaw;
        f.pitch = mind.pitch;
    }
    set_move(f, mind.yaw, [dx, dz], sprint);
    true
}

thread_local! {
    /// One A* plan per room per tick: both companions never plan on the same tick.
    static PLAN_GATE: std::cell::Cell<(usize, u64)> = const { std::cell::Cell::new((0, 0)) };
}

fn plan_turn(sim: &Sim) -> bool {
    let key = (sim as *const Sim as usize, sim.tick);
    PLAN_GATE.with(|g| {
        if g.get() == key {
            false
        } else {
            g.set(key);
            true
        }
    })
}

/// A short walk on the grid, in one-metre cell centres. Wide keeps a player's shoulders clear; plain is the fallback.
fn astar(
    sim: &Sim,
    nav: &Nav,
    from: Vector,
    to: Vector,
    wide: bool,
    block: Option<(Vector, [f32; 2])>,
    gscore: &mut Vec<u32>,
    came: &mut Vec<u32>,
    heap: &mut BinaryHeap<Reverse<(u32, u32)>>,
    budget: &mut u32,
) -> Option<(Vec<Vector>, bool)> {
    let size = sim.data.size;
    let n = size as i32;
    let half = size * 0.5;
    let idx = |cx: i32, cz: i32| (cz * n + cx) as usize;
    let centre = |cx: i32, cz: i32| Vector::new(cx as f32 + 0.5 - half, 0.0, cz as f32 + 0.5 - half);
    let base_walk = |cx: i32, cz: i32| {
        cx >= 0 && cz >= 0 && cx < n && cz < n && nav.walkable([cx as f32 + 0.5 - half, cz as f32 + 0.5 - half], 0)
    };
    let cell_of = |p: Vector| (((p.x + half).floor() as i32).clamp(0, n - 1), ((p.z + half).floor() as i32).clamp(0, n - 1));
    let nearest = |p: Vector| -> Option<(i32, i32)> {
        let (cx, cz) = cell_of(p);
        if base_walk(cx, cz) {
            return Some((cx, cz));
        }
        for r in 1i32..=6 {
            let mut best: Option<(i32, (i32, i32))> = None;
            for dz in -r..=r {
                for dx in -r..=r {
                    if dx.abs() != r && dz.abs() != r {
                        continue;
                    }
                    let (x, z) = (cx + dx, cz + dz);
                    if base_walk(x, z) && best.is_none_or(|(bd, _)| dx * dx + dz * dz < bd) {
                        best = Some((dx * dx + dz * dz, (x, z)));
                    }
                }
            }
            if let Some((_, c)) = best {
                return Some(c);
            }
        }
        None
    };
    let (Some(start), Some(goal)) = (nearest(from), nearest(to)) else { return None };
    if start == goal {
        return Some((vec![Vector::new(to.x, sim.data.height_at(to.x, to.z), to.z)], true));
    }
    let ahead = block.map(|(f, d)| Vector::new(f.x + d[0] * 0.9, 0.0, f.z + d[1] * 0.9));
    let walk = |cx: i32, cz: i32| -> bool {
        if !base_walk(cx, cz) {
            return false;
        }
        // Start and goal may stand in a tight cell; the way between them has to fit a body.
        if (cx, cz) == start || (cx, cz) == goal {
            return true;
        }
        let c = centre(cx, cz);
        if wide && nav.gap([c.x, c.z], 0.53) <= 0.0 {
            return false;
        }
        if let Some(a) = ahead
            && (c.x - a.x).hypot(c.z - a.z) < 1.2
        {
            return false;
        }
        true
    };
    let total = (n * n) as usize;
    if gscore.len() != total {
        gscore.resize(total, u32::MAX);
        came.resize(total, u32::MAX);
    }
    gscore.fill(u32::MAX);
    heap.clear();
    // Octile distance to the goal, weighted: companions need a good way round, not the shortest to the metre.
    let h = |cx: i32, cz: i32| -> u32 {
        let (dx, dz) = ((cx - goal.0).abs() as u32, (cz - goal.1).abs() as u32);
        2 * (10 * dx.max(dz) + 4 * dx.min(dz))
    };
    let s = idx(start.0, start.1);
    gscore[s] = 0;
    heap.push(Reverse((h(start.0, start.1), s as u32)));
    let dirs: [(i32, i32, u32); 8] = [(1, 0, 10), (-1, 0, 10), (0, 1, 10), (0, -1, 10), (1, 1, 14), (1, -1, 14), (-1, 1, 14), (-1, -1, 14)];
    let mut reached = false;
    let mut best_node = s;
    let mut best_h = h(start.0, start.1);
    let mut expanded = 0;
    while let Some(Reverse((_, u))) = heap.pop() {
        if *budget == 0 {
            break;
        }
        *budget -= 1;
        let u = u as usize;
        let (cx, cz) = ((u as i32) % n, (u as i32) / n);
        if (cx, cz) == goal {
            best_node = u;
            reached = true;
            break;
        }
        expanded += 1;
        if expanded > 8000 {
            break;
        }
        let hu = h(cx, cz);
        if hu < best_h {
            best_h = hu;
            best_node = u;
        }
        for (dx, dz, cost) in dirs {
            let (nx, nz) = (cx + dx, cz + dz);
            if !walk(nx, nz) {
                continue;
            }
            if dx != 0 && dz != 0 && (!walk(cx + dx, cz) || !walk(cx, cz + dz)) {
                continue;
            }
            let ni = idx(nx, nz);
            let ng = gscore[u].saturating_add(cost);
            if ng < gscore[ni] {
                gscore[ni] = ng;
                came[ni] = u as u32;
                heap.push(Reverse((ng + h(nx, nz), ni as u32)));
            }
        }
    }
    let mut cells = vec![];
    let mut cur = best_node;
    let mut guard = 0;
    while cur != s && cur < total && guard < total {
        cells.push(centre(cur as i32 % n, cur as i32 / n));
        let prev = came[cur];
        if prev == u32::MAX {
            break;
        }
        cur = prev as usize;
        guard += 1;
    }
    cells.reverse();
    if !reached || cells.is_empty() {
        cells.push(Vector::new(to.x, sim.data.height_at(to.x, to.z), to.z));
    }
    Some((cells, reached))
}

/// A walk to somewhere: wide grid first, plain grid if no wide way exists, with cells ahead blocked after two stuck tries.
fn plan_path(sim: &Sim, nav: &Nav, from: Vector, to: Vector, mind: &mut Mind) -> Option<Vec<Vector>> {
    let block = mind.stuck_block;
    let attempts = [(true, block), (false, block), (true, None), (false, None)];
    let mut fallback: Option<Vec<Vector>> = None;
    // All attempts together expand at most this many cells: a full plan is one tick's work, never a stall.
    let mut budget = 9000u32;
    for (k, (wide, blk)) in attempts.into_iter().enumerate() {
        if k >= 2 && block.is_none() {
            continue;
        }
        if let Some((cells, reached)) = astar(sim, nav, from, to, wide, blk, &mut mind.plan_g, &mut mind.plan_came, &mut mind.plan_heap, &mut budget) {
            if reached {
                return Some(cells);
            }
            if fallback.is_none() {
                fallback = Some(cells);
            }
        }
        if budget == 0 {
            break;
        }
    }
    fallback
}

/// The tablet's rough place, and the way the squad was walking between the last two blips.
#[allow(clippy::too_many_arguments)]
fn follow_map(sim: &Sim, nav: &mut Nav, mind: &mut Mind, pos: Vector, eye: Vector, scared: bool, dt: f32, f: &mut InputFrame) -> bool {
    let Some(m) = mind.map_at else { return false };
    let [dx, dz] = mind.map_dir;
    let to_blip = flat_dist(pos, m);
    if to_blip > 6.0 {
        mind.jog = true;
    }
    if to_blip < 4.0 {
        mind.jog = false;
    }
    let has_dir = dx * dx + dz * dz > 0.01;
    // A blip is up to three seconds old: keep walking the way the squad went until the next look at the tablet.
    let carry = if has_dir { (mind.map_age * WALK_SPEED).max(3.5) } else { 0.0 };
    let (x, z) = (m.x + dx * carry, m.z + dz * carry);
    let target = Vector::new(x, sim.data.height_at(x, z), z);
    let md = flat_dist(pos, target);
    if md > 0.2 {
        let sprint = mind.jog && !mind.winded;
        let stop = if has_dir { 0.05 } else { 0.9 };
        return go(sim, nav, mind, pos, eye, target, stop, sprint, None, scared, dt, f);
    }
    false
}

/// Keeps the eyes forward and the feet still while waiting for the tablet or the next sighting.
fn hold_gaze(mind: &mut Mind, dt: f32, scared: bool, f: &mut InputFrame) {
    ease_head(mind, mind.yaw, 0.0, dt, scared);
    f.yaw = mind.yaw;
    f.pitch = mind.pitch;
}

fn stale(mind: &mut Mind, now: u64) {
    let life = (senses::BELIEF_SEC * TICK_HZ as f32) as u64;
    mind.friends.retain(|_, b| now.saturating_sub(b.tick) <= life);
    mind.friend_seen.retain(|_, (_, t)| now.saturating_sub(*t) <= life);
    mind.wrong.retain(|b| now.saturating_sub(b.tick) <= life);
    mind.heard.retain(|b| now.saturating_sub(b.tick) <= life);
    if mind.wrong.len() > 12 {
        mind.wrong.drain(..mind.wrong.len() - 12);
    }
    if mind.heard.len() > 12 {
        mind.heard.drain(..mind.heard.len() - 12);
    }
    if mind.torn.is_some_and(|t| now.saturating_sub(t.tick) > life) {
        mind.torn = None;
    }
}

fn remember(into: &mut Vec<Belief>, p: &Percept, now: u64, merge: f32) {
    if let Some(b) = into.iter_mut().find(|b| b.what == p.what && flat_dist(b.at, p.at) < merge) {
        (b.at, b.sure, b.tick) = (p.at, p.sure, now);
    } else {
        into.push(Belief { what: p.what, at: p.at, sure: p.sure, tick: now });
    }
}

fn nearest_goal(goals: &[BeaconSnap], at: Vector) -> Option<&BeaconSnap> {
    goals.iter().min_by(|a, b| flat_dist(at, Vector::from(a.p)).total_cmp(&flat_dist(at, Vector::from(b.p))))
}

/// The same goals as last tick, compared without building a single String.
fn goals_changed(mind: &Mind, goals: &[BeaconSnap]) -> bool {
    mind.goal_sig.len() != goals.len()
        || mind.goal_sig.iter().zip(goals.iter()).any(|((label, at), g)| label != &g.label || flat_dist(*at, Vector::from(g.p)) > 1.5)
}

fn finish(mind: &mut Mind, mut f: InputFrame) -> InputFrame {
    f.yaw = mind.yaw;
    f.pitch = mind.pitch;
    f.flashlight = mind.light;
    f.crouch = mind.crouch;
    if !mind.scan_used {
        mind.scan_n = 0;
        mind.scan_wait = 0.0;
    }
    f
}

/// A point behind the friend as seen from the threat, for panic. None only when no friend is in mind.
fn behind_friend(sim: &Sim, nav: &mut Nav, pos: Vector, threat: Vector, friend: Vector) -> Vector {
    let d = friend - threat;
    let n = d.x.hypot(d.z);
    let (dx, dz) = if n > 0.05 { (d.x / n, d.z / n) } else { (0.0, 0.0) };
    let mut best: Option<(f32, Vector)> = None;
    for dist in [2.4f32, 1.2, 0.0] {
        let (x, z) = (friend.x + dx * dist, friend.z + dz * dist);
        if nav.walkable([x, z], 0) {
            let y = sim.data.height_at(x, z);
            let at = Vector::new(x, y, z);
            let reachable = flat_dist(pos, at) < 1.0 || nav.steer([pos.x, pos.z], [x, z], 0).is_some();
            if reachable {
                return at;
            }
            if best.is_none_or(|(bd, _)| flat_dist(pos, at) < bd) {
                best = Some((flat_dist(pos, at), at));
            }
        }
    }
    if let Some((_, at)) = best {
        return at;
    }
    friend
}

#[allow(clippy::too_many_arguments)]
fn think(
    sim: &mut Sim,
    nav: &mut Nav,
    mind: &mut Mind,
    i: usize,
    percepts: Option<&Vec<Percept>>,
    goals: &[BeaconSnap],
    goal_runner: bool,
    dt: f32,
) -> InputFrame {
    let now = sim.tick;
    let (pid, pos, own_yaw, name, eye, alive, downed, dead, locker_now, carrying, core_id, grabbed, vehicle, raw_fear, nades, throw_cd, tired) = {
        let p = &sim.players[i];
        (
            p.pid,
            p.m.pos,
            p.m.yaw,
            p.name.clone(),
            p.eye(),
            p.alive(),
            p.downed,
            p.dead,
            p.locker,
            p.carrying != 0,
            p.core,
            p.grabbed_by != 0,
            p.vehicle != 0,
            p.fear.clamp(0.0, 1.0),
            p.nades[0],
            p.throw_cd,
            p.m.tired,
        )
    };
    if !mind.init {
        mind.init = true;
        mind.yaw = own_yaw;
        mind.temper = *temper_for(&name, pid);
        mind.last_friend_seen = now;
    }
    mind.seq = mind.seq.wrapping_add(1);
    let mut f = InputFrame { seq: mind.seq, yaw: mind.yaw, pitch: mind.pitch, weapon_slot: 5, flashlight: mind.light, crouch: mind.crouch, ..Default::default() };
    mind.f_cool = (mind.f_cool - dt).max(0.0);
    mind.carry_cool = (mind.carry_cool - dt).max(0.0);
    mind.reload_cool = (mind.reload_cool - dt).max(0.0);
    mind.act_t += dt;
    mind.look_t += dt;
    mind.glance_t = (mind.glance_t - dt).max(0.0);
    mind.detour = (mind.detour - dt).max(0.0);
    mind.close_t = (mind.close_t - dt).max(0.0);
    mind.shot_t = (mind.shot_t - dt).max(0.0);
    mind.panic_cd = (mind.panic_cd - dt).max(0.0);
    mind.search_cd = (mind.search_cd - dt).max(0.0);
    mind.map_cd = (mind.map_cd - dt).max(0.0);
    mind.map_age += dt;
    mind.gaze_t -= dt;
    mind.idle_t -= dt;
    mind.say = None;
    mind.scan_used = false;
    if dead {
        return finish(mind, f);
    }

    // ---------- what they make out ----------

    let mut startled = false;
    if let Some(list) = percepts {
        let mut groups: BTreeMap<u32, Vec<&Percept>> = BTreeMap::new();
        for p in list {
            match p.what {
                Seems::Friend(fid) if fid == pid => {
                    // Your own face, walking about without you: wrong at once, whatever the distance.
                    let known = mind.wrong.iter().any(|b| now.saturating_sub(b.tick) <= FRESH && flat_dist(b.at, p.at) < 2.5);
                    let wrong = Percept { what: Seems::Wrong, at: p.at, sure: p.sure, seen: None };
                    remember(&mut mind.wrong, &wrong, now, 2.0);
                    if !known {
                        startled = true;
                        mind.want("friend_wrong", 100);
                    }
                }
                Seems::Friend(fid) => groups.entry(fid).or_default().push(p),
                Seems::Wrong => {
                    if let Some(t) = &mind.torn
                        && (flat_dist(p.at, t.a) < 3.0 || flat_dist(p.at, t.b) < 3.0)
                    {
                        // One of the two showed itself.
                        mind.torn = None;
                        startled = true;
                    }
                    let prev = mind.wrong.iter().filter(|b| flat_dist(b.at, p.at) < 4.0).map(|b| flat_dist(pos, b.at)).min_by(|a, b| a.total_cmp(b));
                    let d_new = flat_dist(pos, p.at);
                    if let Some(old) = prev {
                        if d_new + 0.15 < old {
                            mind.close_t = 0.85;
                        } else if d_new > old + 0.15 {
                            mind.close_t = 0.0;
                        }
                    }
                    // A moment ago this was a friend standing right there.
                    let was_friend = mind.friends.values().any(|b| now.saturating_sub(b.tick) <= FRESH && flat_dist(b.at, p.at) < 2.2);
                    if was_friend {
                        mind.friends.retain(|_, b| now.saturating_sub(b.tick) > FRESH || flat_dist(b.at, p.at) >= 2.2);
                        startled = true;
                    }
                    let to = p.at - eye;
                    let flat = to.x.hypot(to.z);
                    let facing = crate::combat::aim_dir(mind.yaw, 0.0);
                    if flat > 0.5 && (facing.x * to.x + facing.z * to.z) < -0.3 * flat {
                        mind.want("behind", 70);
                    }
                    remember(&mut mind.wrong, p, now, 2.0);
                }
                Seems::Stranger => {}
                _ => {
                    remember(&mut mind.heard, p, now, 3.0);
                    if matches!(p.what, Seems::Shot) {
                        mind.shot_t = SHOT_MEMORY;
                    }
                    // Footsteps and clicks are noticed, not announced.
                    if matches!(p.what, Seems::Shot | Seems::Scream | Seems::Voice) {
                        mind.want("heard", 30);
                    }
                }
            }
        }
        for (fid, list) in groups {
            // The same friend in two places more than three metres apart in one look.
            let first = list[0];
            if first.seen.is_some_and(|s| s.person && !s.dead) {
                // A person in sight: the tablet in the pocket is not needed. A companion beside them is not the squad.
                mind.last_friend_seen = now;
            }
            if let Some(far) = list.iter().find(|q| flat_dist(q.at, first.at) > DOUBLE_GAP) {
                if mind.torn.is_none_or(|t| t.fid != fid) {
                    startled = true;
                    mind.want("friend_wrong", 100);
                }
                mind.torn = Some(Torn { fid, a: first.at, b: far.at, tick: now });
                mind.friends.remove(&fid);
                mind.friend_seen.remove(&fid);
                mind.friend_person.remove(&fid);
                continue;
            }
            let p = first;
            if let Some(prev) = mind.friends.get(&fid) {
                if prev.tick < now {
                    let moved = flat_dist(prev.at, p.at);
                    if moved > 0.05
                        && mind.friend_person.get(&fid).copied().unwrap_or(false)
                        && let Some(g) = nearest_goal(goals, p.at)
                    {
                        let gp = Vector::from(g.p);
                        if flat_dist(p.at, gp) + 0.01 < flat_dist(prev.at, gp) {
                            mind.human_going = true;
                        }
                    }
                }
            }
            let seen = p.seen.unwrap_or_default();
            mind.friend_person.insert(fid, seen.person);
            mind.friend_seen.insert(fid, (seen, now));
            mind.friends.insert(fid, Belief { what: p.what, at: p.at, sure: p.sure, tick: now });
        }
    }
    if startled {
        mind.want("friend_wrong", 100);
        mind.react = mind.react.max(sim.rng.range(REACT_MIN, tune::get(T::BotSlow)) * mind.temper.reaction);
    }
    stale(mind, now);
    let lost_for = now.saturating_sub(mind.last_friend_seen) as f32 * DT;
    let torn_now = mind.torn;
    // The tablet: when no living friend has been seen for five seconds, a rough squad place every three seconds.
    if (now.saturating_sub(mind.last_friend_seen)) as f32 * DT >= tune::get(T::BotMap) {
        if mind.map_cd <= 0.0 {
            let prev = mind.map_at;
            let next = senses::squad_blip(sim, pos, pid, (now / (tune::get(T::BotMapEvery) * TICK_HZ as f32) as u64).max(1));
            if let (Some(a), Some(b)) = (prev, next) {
                let (dx, dz) = (b.x - a.x, b.z - a.z);
                let n = dx.hypot(dz);
                // Two blips show which way the squad is walking: keep going that way between them.
                mind.map_dir = if n > 1.5 { [dx / n, dz / n] } else { [0.0, 0.0] };
            } else {
                mind.map_dir = [0.0, 0.0];
            }
            mind.map_at = next;
            mind.map_age = 0.0;
            mind.map_cd = tune::get(T::BotMapEvery);
        }
    } else {
        mind.map_at = None;
        mind.map_dir = [0.0, 0.0];
        mind.map_cd = 0.0;
    }

    // ---------- the goal on their screen ----------

    if goals_changed(mind, goals) {
        mind.goal_sig.clear();
        for g in goals {
            mind.goal_sig.push((g.label.clone(), Vector::from(g.p)));
        }
        mind.goal_t = 0.0;
        mind.goal_idle = 0.0;
        mind.announced = false;
    }
    mind.goal_t += dt;
    let mut friends_now: Vec<(u32, Belief)> = mind.friends.iter().map(|(&k, &v)| (k, v)).collect();
    friends_now.sort_unstable_by_key(|(pid, _)| *pid);
    let seen_now = |mind: &Mind, fid: u32| -> Option<Seen> {
        let &(s, t) = mind.friend_seen.get(&fid)?;
        (now.saturating_sub(t) <= FRESH).then_some(s)
    };
    let seen_any = |mind: &Mind, fid: u32| -> Option<Seen> { mind.friend_seen.get(&fid).map(|(s, _)| *s) };
    let near_goal = friends_now.iter().any(|(fid, b)| {
        now.saturating_sub(b.tick) <= RECENT
            && mind.friend_person.get(fid).copied().unwrap_or(false)
            && seen_any(mind, *fid).map_or(true, |s| !s.dead)
            && mind.goal_sig.iter().any(|(_, g)| flat_dist(b.at, *g) < GOAL_NEAR)
    });
    let going = near_goal || mind.human_going;
    mind.human_going = false;
    let person_sight = friends_now.iter().any(|(fid, b)| {
        now.saturating_sub(b.tick) <= RECENT
            && mind.friend_person.get(fid).copied().unwrap_or(false)
            && seen_any(mind, *fid).map_or(true, |l| !l.dead)
    });
    if mind.goal_sig.is_empty() {
        mind.goal_idle = 0.0;
        mind.interested = false;
    } else if going && person_sight {
        // The squad is going for it: not theirs to take.
        mind.goal_idle = 0.0;
        mind.interested = false;
    } else if person_sight {
        mind.goal_idle += dt;
        if mind.goal_idle >= GOAL_WAIT {
            mind.interested = true;
        }
    }

    // ---------- who is down, who is grabbed, who leads ----------

    if mind.revive_pid != 0 {
        let still = mind.friends.contains_key(&mind.revive_pid)
            && seen_any(mind, mind.revive_pid).is_some_and(|l| !l.dead && (l.down || l.carried || l.grabbed));
        if !still {
            if seen_any(mind, mind.revive_pid).is_some_and(|l| l.dead && !l.carried) {
                mind.want("lost", 45);
            }
            mind.revive_pid = 0;
            mind.drag_goal = None;
            mind.drag_t = 0.0;
        }
    }
    if alive && mind.revive_pid == 0 {
        let mut best: Option<(u32, f32)> = None;
        for (fid, b) in &friends_now {
            if now.saturating_sub(b.tick) > FRESH {
                continue;
            }
            let Some(l) = seen_now(mind, *fid) else { continue };
            let down = l.down && !l.dead && !l.carried && !l.locker;
            let was = mind.down_known.get(fid).copied().unwrap_or(false);
            if down {
                if !was {
                    mind.want("down", 80);
                }
                mind.down_known.insert(*fid, true);
                let d = flat_dist(pos, b.at);
                if best.is_none_or(|(_, bd)| d < bd) {
                    best = Some((*fid, d));
                }
            } else if was {
                mind.down_known.insert(*fid, false);
            }
        }
        if let Some((fid, _)) = best {
            mind.revive_pid = fid;
        }
    }

    // Leader: keep the one already picked, else the nearest human in sight, else any friend. A torn friend is nobody's.
    let mut leader: Option<(u32, Vector)> = None;
    if mind.leader != 0 && mind.friends.contains_key(&mind.leader) && torn_now.is_none_or(|t| t.fid != mind.leader) {
        if seen_now(mind, mind.leader).is_some_and(|l| l.dead) {
            mind.leader = 0;
        } else if let Some(b) = mind.friends.get(&mind.leader) {
            leader = Some((mind.leader, b.at));
        }
    }
    if leader.is_none() {
        // Only a person leads: another companion is company, not the squad.
        let mut best: Option<(bool, f32, u32, Vector)> = None;
        for (fid, b) in &friends_now {
            if torn_now.is_some_and(|t| t.fid == *fid) {
                continue;
            }
            if !mind.friend_person.get(fid).copied().unwrap_or(false) {
                continue;
            }
            let fresh = now.saturating_sub(b.tick) <= FRESH;
            if seen_now(mind, *fid).is_some_and(|l| l.dead) {
                continue;
            }
            let d = flat_dist(pos, b.at);
            if best.is_none_or(|(bf, bd, _, _)| (fresh && !bf) || (fresh == bf && d < bd)) {
                best = Some((fresh, d, *fid, b.at));
            }
        }
        if let Some((_, _, fid, at)) = best {
            mind.leader = fid;
            leader = Some((fid, at));
        }
    }
    if let Some((_, at)) = leader {
        mind.last_leader = Some(at);
    }

    let fresh_friend = friends_now.iter().any(|(fid, b)| {
        now.saturating_sub(b.tick) <= RECENT
            && mind.friend_person.get(fid).copied().unwrap_or(false)
            && seen_any(mind, *fid).map_or(true, |l| !l.dead)
    });
    mind.alone_t = if fresh_friend { 0.0 } else { mind.alone_t + dt };

    // A person close by halves the fear of what is seen.
    let person_near = friends_now.iter().any(|(fid, b)| {
        now.saturating_sub(b.tick) <= RECENT
            && mind.friend_person.get(fid).copied().unwrap_or(false)
            && seen_any(mind, *fid).map_or(true, |l| !l.dead)
            && flat_dist(pos, b.at) < 5.0
    });
    let fear = (raw_fear * if person_near { 0.5 } else { 1.0 } / mind.temper.nerve).clamp(0.0, 1.0);
    let scared = fear > 0.55;

    // What the leading friend is doing: seen now, copied only after 0.3 to 1.2 s.
    if let Some((lp, _)) = leader
        && mind.friends.get(&lp).is_some_and(|b| now.saturating_sub(b.tick) <= RECENT)
        && let Some(l) = seen_any(mind, lp)
    {
        if l.crouch != mind.obs_crouch {
            mind.obs_crouch = l.crouch;
            mind.crouch_t = sim.rng.range(0.3, 1.2);
        }
        if l.light != mind.obs_light {
            mind.obs_light = l.light;
            mind.light_t = sim.rng.range(0.3, 1.2);
        }
    }
    if mind.crouch_t > 0.0 {
        mind.crouch_t = (mind.crouch_t - dt).max(0.0);
        if mind.crouch_t == 0.0 {
            mind.pose_crouch = mind.obs_crouch;
        }
    } else {
        mind.pose_crouch = mind.obs_crouch;
    }
    if mind.light_t > 0.0 {
        mind.light_t = (mind.light_t - dt).max(0.0);
        if mind.light_t == 0.0 {
            mind.pose_light = mind.obs_light;
        }
    } else {
        mind.pose_light = mind.obs_light;
    }

    // Any friend in a grip.
    let mut friend_grabbed: Option<Vector> = None;
    for (fid, b) in &friends_now {
        if now.saturating_sub(b.tick) <= FRESH && seen_now(mind, *fid).is_some_and(|l| l.grabbed && !l.dead) {
            friend_grabbed = Some(b.at);
            break;
        }
    }

    // ---------- what is out there ----------

    let fresh_wrong: Option<Belief> = mind.wrong.iter().filter(|b| now.saturating_sub(b.tick) <= FRESH).min_by(|a, b| flat_dist(pos, a.at).total_cmp(&flat_dist(pos, b.at))).copied();
    let nearest_wrong: Option<Belief> = mind.wrong.iter().min_by(|a, b| flat_dist(pos, a.at).total_cmp(&flat_dist(pos, b.at))).copied();
    let threat_d = fresh_wrong.map_or(f32::MAX, |b| flat_dist(pos, b.at));
    let closing = mind.close_t > 0.0;
    let friend_grip = friend_grabbed.is_some()
        && mind.wrong.iter().any(|w| now.saturating_sub(w.tick) <= 30 * FRESH && flat_dist(friend_grabbed.unwrap(), w.at) < 4.5);
    let gun_up = fresh_wrong.is_some() && ((threat_d < GUN_CLOSE && closing) || friend_grip || mind.shot_t > 0.0);
    if fresh_wrong.is_some() {
        mind.threat_t = 0.0;
        if !mind.engaged {
            mind.engaged = true;
            mind.react = sim.rng.range(REACT_MIN, tune::get(T::BotSlow)) * mind.temper.reaction;
            mind.want("see", 60);
        }
    } else {
        mind.threat_t += dt;
        if mind.threat_t > 0.9 {
            mind.engaged = false;
        }
        if mind.threat_t > 6.0 && mind.threat_t - dt <= 6.0 && mind.act != Act::Panic {
            mind.want("safe", 20);
        }
    }
    if mind.react > 0.0 {
        mind.react = (mind.react - dt).max(0.0);
    }
    let reacting = mind.react > 0.0;

    // ---------- inside a locker ----------

    if locker_now != 0 {
        let danger = fresh_wrong.is_some();
        mind.act = Act::Hide;
        mind.hide_wait += dt;
        mind.crouch = true;
        mind.light = false;
        f.crouch = true;
        f.flashlight = false;
        f.weapon_slot = 5;
        f.hold = danger;
        let out = mind.revive_pid != 0 || (!danger && mind.hide_wait > 1.5) || mind.hide_wait > 20.0;
        if out && mind.f_cool <= 0.0 {
            f.revive = true;
            mind.f_cool = 0.6;
        }
        return finish(mind, f);
    }

    // ---------- cannot act ----------

    if downed || grabbed {
        mind.want("help", 90);
        mind.crouch = true;
        return finish(mind, f);
    }
    if vehicle {
        return finish(mind, f);
    }

    let mut moving = false;
    let mut want_fire = false;

    // ---------- a friend on the ground comes first ----------

    if alive && mind.revive_pid != 0 {
        mind.act = Act::Revive;
        let fid = mind.revive_pid;
        let at = mind.friends.get(&fid).map_or(pos, |b| b.at);
        let danger_at = mind
            .wrong
            .iter()
            .filter(|b| now.saturating_sub(b.tick) <= 30 * FRESH)
            .any(|b| flat_dist(b.at, at) < 7.0);
        f.weapon_slot = 5;
        if carrying {
            // Hauling them out of danger: get clear of the thing, then set them down.
            let dest = match mind.drag_goal {
                Some(g) => g,
                None => {
                    let g = nearest_wrong.and_then(|w| away_point(sim, nav, pos, w.at, DRAG_DIST)).unwrap_or(pos);
                    mind.drag_goal = Some(g);
                    g
                }
            };
            mind.drag_t += dt;
            let far_enough = flat_dist(pos, dest) < 1.4 || !mind.wrong.iter().any(|b| now.saturating_sub(b.tick) <= 30 * FRESH && flat_dist(b.at, pos) < 10.0);
            if far_enough || mind.drag_t > 6.0 {
                if mind.carry_cool <= 0.0 {
                    f.carry = true;
                    mind.carry_cool = 0.8;
                    mind.drag_goal = None;
                    mind.drag_t = 0.0;
                }
            } else {
                moving = go(sim, nav, mind, pos, eye, dest, 0.7, false, None, scared, dt, &mut f);
            }
        } else if danger_at {
            // Someone is standing over them: lift and drag.
            let d = flat_dist(pos, at);
            if d > 1.6 {
                moving = go(sim, nav, mind, pos, eye, at, 1.4, d > 5.0, None, scared, dt, &mut f);
            } else if mind.carry_cool <= 0.0 {
                if core_id != 0 {
                    f.carry = true;
                    mind.carry_cool = 0.8;
                } else if mind.down_known.get(&fid).copied().unwrap_or(true) {
                    f.carry = true;
                    mind.carry_cool = 0.8;
                }
            }
            if mind.drag_goal.is_none()
                && let Some(g) = nearest_wrong.and_then(|w| away_point(sim, nav, pos, w.at, DRAG_DIST))
            {
                mind.drag_goal = Some(g);
            }
        } else {
            // Hold F beside them until they stand up.
            let d = flat_dist(pos, at);
            if d > 1.7 {
                moving = go(sim, nav, mind, pos, eye, at, 1.4, d > 6.0, None, scared, dt, &mut f);
            } else {
                face(mind, eye, at, dt, scared, &mut f);
                f.revive = true;
                if !mind.announced {
                    mind.announced = true;
                    mind.want("here", 15);
                }
            }
            mind.drag_goal = None;
            mind.drag_t = 0.0;
        }
        if !moving {
            mind.stuck = 0.0;
            mind.anchor_ok = false;
        }
        return finish(mind, f);
    }

    // ---------- pick what to do ----------

    if torn_now.is_some() || (fresh_wrong.is_some() && reacting && !matches!(mind.act, Act::Panic | Act::Hide | Act::Revive)) {
        // Stop dead for the reaction time; two of the same face turn the legs at once.
        if mind.act != Act::Search || torn_now.is_some() {
            mind.act = Act::Search;
            mind.act_t = 0.0;
        }
    }
    if !reacting {
        if torn_now.is_some() {
            mind.act = Act::Search;
            mind.want("friend_wrong", 100);
        } else if mind.act == Act::Panic && mind.act_t < PANIC_RUN + PANIC_FALTER {
            // Let the run take its course.
        } else if let Some(w) = fresh_wrong {
            let d = flat_dist(pos, w.at);
            let locker_id = if core_id == 0 && !carrying { nearest_locker(sim, nav, pos, HIDE_NEAR) } else { None };
            if let Some(id) = locker_id.filter(|_| d < 15.0 || fear > 0.45) {
                if mind.act != Act::Hide {
                    mind.act = Act::Hide;
                    mind.act_t = 0.0;
                    mind.hide_id = id;
                }
            } else if mind.panic_cd <= 0.0 && ((d < 5.5 && closing) || (fear > 0.75 && d < 13.0)) && mind.act != Act::Panic {
                mind.act = Act::Panic;
                mind.act_t = 0.0;
                mind.panic_from = w.at;
                mind.panic_cd = mind.panic_cd.max(PANIC_RUN + PANIC_FALTER + PANIC_GAP);
                mind.want("scared", 85);
            } else if mind.act != Act::Search {
                mind.act = Act::Search;
                mind.act_t = 0.0;
            }
        } else if mind.act == Act::Hide {
            let danger = mind.wrong.iter().any(|b| now.saturating_sub(b.tick) <= 20);
            if !danger {
                mind.act = Act::Follow;
                mind.act_t = 0.0;
            }
        } else {
            let leader_fresh = leader.as_ref().is_some_and(|(lp, _)| mind.friends.get(lp).is_some_and(|b| now.saturating_sub(b.tick) <= FRESH));
            let leader_d = leader.as_ref().map_or(f32::MAX, |(_, at)| flat_dist(pos, *at));
            let noise_far = 7.0 + 9.0 * mind.temper.curiosity;
            let last_friend = leader.map(|(_, at)| at).or(mind.last_leader);
            let friend_near = last_friend.is_none_or(|p| flat_dist(pos, p) <= 15.0);
            let loud = mind.search_cd <= 0.0
                && friend_near
                && mind.heard.iter().filter(|b| b.what != Seems::Noise).any(|b| {
                    b.tick > mind.search_end_tick && now.saturating_sub(b.tick) <= 15 && flat_dist(pos, b.at) <= noise_far
                });
            let wants_goal = (goal_runner && mind.interested && !goals.is_empty()) || (core_id != 0 && !goals.is_empty());
            if wants_goal {
                let fetching = core_id == 0 && goals.iter().any(|g| g.label.contains("CORE")) && core_target(sim, goals, pos).is_some();
                if fetching {
                    if mind.act != Act::Fetch {
                        mind.act = Act::Fetch;
                        mind.act_t = 0.0;
                    }
                } else if mind.act != Act::Use {
                    mind.act = Act::Use;
                    mind.act_t = 0.0;
                }
            } else if loud && (!leader_fresh || leader_d > 9.0) {
                if mind.act != Act::Search {
                    mind.act = Act::Search;
                    mind.act_t = 0.0;
                    mind.search_cd = SEARCH_GAP;
                }
            } else if mind.act == Act::Search {
                // Let the search run, unless the squad is right here and it was only a sound.
                if leader_fresh && leader_d < 9.0 && fresh_wrong.is_none() && !loud {
                    mind.act = Act::Follow;
                    mind.act_t = 0.0;
                    mind.search_end_tick = now;
                }
            } else {
                let want = if leader.is_some() || mind.last_leader.is_some() || mind.map_at.is_some() { Act::Follow } else { Act::Wait };
                if mind.act != want {
                    mind.act = want;
                    mind.act_t = 0.0;
                }
            }
        }
    }

    // ---------- do it ----------

    match mind.act {
        Act::Revive => {}
        Act::Follow => {
            mind.crouch = mind.pose_crouch;
            mind.light = mind.pose_light;
            if let Some((lp, lat)) = leader {
                let age = mind.friends.get(&lp).map_or(u64::MAX, |b| now.saturating_sub(b.tick));
                let fresh = age <= FRESH;
                let remembered = age <= RECENT;
                let d = flat_dist(pos, lat);
                let hold = mind.temper.follow.clamp(FOLLOW_MIN, FOLLOW_MAX);
                let gaze_src = travel_gaze(sim, mind, pos, Some(lat), now);
                if d > LEFT_BEHIND {
                    mind.want("lost", 50);
                }
                if remembered {
                    // A glance behind does not stop the feet: while the person was seen a moment ago, keep following
                    // where they were going.
                    if !fresh && d > (hold - 0.1).min(4.9) {
                        mind.chasing = true;
                    }
                    if d > (hold + 0.15).min(5.0) {
                        mind.chasing = true;
                    }
                    if fresh && d < (hold - 0.1).min(4.9) {
                        mind.chasing = false;
                    }
                    // Gap over six metres to under four: jog. Out of breath: walk, and jog again above 35% stamina.
                    if d > 6.0 {
                        mind.jog = true;
                    }
                    if d < 4.0 {
                        mind.jog = false;
                    }
                    if tired >= STAMINA_MAX - 0.5 {
                        mind.winded = true;
                    }
                    if tired <= STAMINA_MAX * 0.65 {
                        mind.winded = false;
                    }
                    if mind.chasing {
                        mind.crouch = false;
                        let sprint = mind.jog && !mind.winded;
                        let at = Vector::new(lat.x, sim.data.height_at(lat.x, lat.z), lat.z);
                        moving = go(sim, nav, mind, pos, eye, at, (hold - 0.2).max(2.8), sprint, gaze_src, scared, dt, &mut f);
                        if !moving {
                            if fresh && d < hold + 0.05 {
                                mind.chasing = false;
                            }
                            // Standing at hold: the head still keeps the friend in view, or a glance would lose them.
                            if d > 5.0 {
                                face(mind, eye, at, dt, scared, &mut f);
                            } else {
                                watch_friend(sim, mind, pos, eye, at, dt, scared, &mut f);
                            }
                        }
                    } else if d > 5.0 {
                        // The squad is still walking: keep up, never stop for a side step.
                        let at = Vector::new(lat.x, sim.data.height_at(lat.x, lat.z), lat.z);
                        moving = go(sim, nav, mind, pos, eye, at, 4.95, false, None, scared, dt, &mut f);
                    } else if d < TOO_CLOSE {
                        // In their face: back off a step, still looking at them.
                        face(mind, eye, lat, dt, scared, &mut f);
                        let away = pos - lat;
                        let n = away.x.hypot(away.z).max(0.05);
                        set_move(&mut f, mind.yaw, [away.x / n, away.z / n], false);
                        moving = true;
                    } else if let Some(door) = in_doorway(sim, pos, 1.35) {
                        // Not in a doorway: step out of the frame first.
                        let away = pos - door;
                        let n = away.x.hypot(away.z).max(0.05);
                        let (x, z) = (pos.x + away.x / n * 1.8, pos.z + away.z / n * 1.8);
                        let dest = Vector::new(x, sim.data.height_at(x, z), z);
                        moving = go(sim, nav, mind, pos, eye, dest, 0.4, false, None, scared, dt, &mut f);
                        if !moving {
                            watch_friend(sim, mind, pos, eye, lat, dt, scared, &mut f);
                        }
                    } else {
                        watch_friend(sim, mind, pos, eye, lat, dt, scared, &mut f);
                    }
                } else if d > 0.8 {
                    // Out of sight properly now: run to where they were last seen and look round it.
                    mind.chasing = true;
                    let at = Vector::new(lat.x, sim.data.height_at(lat.x, lat.z), lat.z);
                    moving = go(sim, nav, mind, pos, eye, at, 0.35, true, gaze_src, scared, dt, &mut f);
                } else {
                    // Reached the place: let go of that sighting, or every step away would pull them back to it.
                    mind.friends.remove(&lp);
                    mind.leader = 0;
                    mind.last_leader = None;
                    if mind.map_at.is_some() {
                        moving = follow_map(sim, nav, mind, pos, eye, scared, dt, &mut f);
                        if !moving {
                            if lost_for >= 8.0 {
                                look_around(sim, mind, dt, &mut f);
                            } else {
                                hold_gaze(mind, dt, scared, &mut f);
                            }
                        }
                    } else if lost_for < 8.0 {
                        hold_gaze(mind, dt, scared, &mut f);
                    } else if let Some(g) = nearest_goal(goals, pos) {
                        let gp = Vector::from(g.p);
                        let gd = flat_dist(pos, gp);
                        if gd > 2.5 {
                            moving = go(sim, nav, mind, pos, eye, gp, 2.4, gd > 10.0, None, scared, dt, &mut f);
                        } else {
                            look_around(sim, mind, dt, &mut f);
                        }
                    } else {
                        look_around(sim, mind, dt, &mut f);
                    }
                }
            } else if let Some(last) = mind.last_leader {
                // Nobody in sight where they were last: look round, then the screen points where the squad went.
                let d = flat_dist(pos, last);
                mind.want("lost", 35);
                mind.crouch = false;
                if d > 0.9 {
                    moving = go(sim, nav, mind, pos, eye, last, 0.8, true, None, scared, dt, &mut f);
                } else {
                    mind.last_leader = None;
                    if mind.map_at.is_some() {
                        moving = follow_map(sim, nav, mind, pos, eye, scared, dt, &mut f);
                        if !moving {
                            if lost_for >= 8.0 {
                                look_around(sim, mind, dt, &mut f);
                            } else {
                                hold_gaze(mind, dt, scared, &mut f);
                            }
                        }
                    } else if lost_for < 8.0 {
                        hold_gaze(mind, dt, scared, &mut f);
                    } else if let Some(g) = nearest_goal(goals, pos) {
                        let gp = Vector::from(g.p);
                        let gd = flat_dist(pos, gp);
                        if gd > 2.5 {
                            moving = go(sim, nav, mind, pos, eye, gp, 2.4, gd > 10.0, None, scared, dt, &mut f);
                        } else {
                            look_around(sim, mind, dt, &mut f);
                        }
                    } else {
                        look_around(sim, mind, dt, &mut f);
                    }
                }
            } else if mind.map_at.is_some() {
                // Nobody in mind at all: the tablet still points at the squad.
                moving = follow_map(sim, nav, mind, pos, eye, scared, dt, &mut f);
                if !moving {
                    if lost_for >= 8.0 {
                        look_around(sim, mind, dt, &mut f);
                    } else {
                        hold_gaze(mind, dt, scared, &mut f);
                    }
                }
            } else {
                mind.act = Act::Wait;
                look_around(sim, mind, dt, &mut f);
            }
        }
        Act::Wait => {
            mind.crouch = mind.pose_crouch && leader.is_some();
            mind.light = mind.pose_light;
            if let Some((_, lat)) = leader {
                watch_friend(sim, mind, pos, eye, lat, dt, scared, &mut f);
            } else {
                look_around(sim, mind, dt, &mut f);
            }
        }
        Act::Fetch => {
            mind.light = mind.pose_light;
            mind.crouch = false;
            if core_id != 0 {
                mind.act = Act::Use;
                mind.announced = false;
            } else if let Some((did, at)) = core_target(sim, goals, pos) {
                if !mind.core_said {
                    mind.core_said = true;
                    mind.want("core", 55);
                }
                let d = flat_dist(pos, at);
                if d > 1.5 {
                    let gz = travel_gaze(sim, mind, pos, leader.map(|(_, p)| p), now);
                    moving = go(sim, nav, mind, pos, eye, at, 1.2, d > 6.0, gz, scared, dt, &mut f);
                } else {
                    let aim = at + Vector::Y * 0.25;
                    let ok = face(mind, eye, aim, dt, scared, &mut f);
                    if ok && mind.f_cool <= 0.0 {
                        let good = matches!(interact::nearest(sim, i), Some(Use::Core(k)) if sim.drops.get(k).is_some_and(|drop| drop.id == did));
                        if good {
                            f.revive = true;
                            mind.f_cool = 0.5;
                        } else {
                            moving = go(sim, nav, mind, pos, eye, aim, 0.8, false, None, scared, dt, &mut f);
                        }
                    }
                }
            } else {
                mind.act = Act::Follow;
                mind.act_t = 0.0;
            }
        }
        Act::Use => {
            mind.light = mind.pose_light;
            mind.crouch = false;
            let goal = if core_id != 0 {
                goals
                    .iter()
                    .filter(|g| g.label.contains("SOCKET"))
                    .min_by(|a, b| flat_dist(pos, Vector::from(a.p)).total_cmp(&flat_dist(pos, Vector::from(b.p))))
            } else {
                goals.iter().min_by(|a, b| flat_dist(pos, Vector::from(a.p)).total_cmp(&flat_dist(pos, Vector::from(b.p))))
            };
            if let Some(g) = goal {
                let gp = Vector::from(g.p);
                let mut aim: Option<Vector> = None;
                let mut want_id = 0u32;
                let mut want_core = false;
                if core_id != 0 {
                    if let Some(t) = sim
                        .data
                        .interacts
                        .iter()
                        .filter(|t| t.kind == InteractKind::FuseSlot && t.key.starts_with("core_") && !sim.used.contains(&t.id))
                        .filter(|t| flat_dist(Vector::from(t.p), gp) < 3.0)
                        .min_by(|a, b| flat_dist(Vector::from(a.p), gp).total_cmp(&flat_dist(Vector::from(b.p), gp)))
                    {
                        aim = Some(Vector::from(t.p));
                        want_id = t.id;
                    }
                } else if let Some(t) = sim
                    .data
                    .interacts
                    .iter()
                    .filter(|t| !sim.used.contains(&t.id))
                    .filter(|t| flat_dist(Vector::from(t.p), gp) < 2.4)
                    .min_by(|a, b| flat_dist(Vector::from(a.p), gp).total_cmp(&flat_dist(Vector::from(b.p), gp)))
                {
                    aim = Some(Vector::from(t.p));
                    want_id = t.id;
                } else if let Some(drop) = sim
                    .drops
                    .iter()
                    .filter(|d| d.what == Loot::Core)
                    .filter(|d| flat_dist(d.pos, gp) < 2.4)
                    .min_by(|a, b| flat_dist(a.pos, gp).total_cmp(&flat_dist(b.pos, gp)))
                {
                    aim = Some(drop.pos + Vector::Y * 0.25);
                    want_id = drop.id;
                    want_core = true;
                }
                if let Some(aim_at) = aim {
                    let d = flat_dist(pos, aim_at);
                    if d > 1.7 {
                        moving = go(sim, nav, mind, pos, eye, aim_at, 1.5, d > 6.0, None, scared, dt, &mut f);
                    } else {
                        let ok = face(mind, eye, aim_at, dt, scared, &mut f);
                        if ok && mind.f_cool <= 0.0 {
                            let good = if want_core {
                                matches!(interact::nearest(sim, i), Some(Use::Core(k)) if sim.drops.get(k).is_some_and(|drop| drop.id == want_id))
                            } else {
                                matches!(interact::nearest(sim, i), Some(Use::Thing(k)) if sim.data.interacts.get(k).is_some_and(|t| t.id == want_id))
                            };
                            if good {
                                f.revive = true;
                                mind.f_cool = 0.5;
                                if !mind.announced {
                                    mind.announced = true;
                                    mind.want("here", 40);
                                }
                            } else {
                                moving = go(sim, nav, mind, pos, eye, aim_at, 0.9, false, None, scared, dt, &mut f);
                            }
                        }
                    }
                } else {
                    // A place to be, not a button to press: the pump house, the landing, the lift.
                    let d = flat_dist(pos, gp);
                    if d > 1.8 {
                        moving = go(sim, nav, mind, pos, eye, gp, 1.6, d > 8.0, None, scared, dt, &mut f);
                    } else {
                        if !mind.announced {
                            mind.announced = true;
                            mind.want("here", 40);
                        }
                        look_around(sim, mind, dt, &mut f);
                    }
                }
            } else if core_id != 0 {
                look_around(sim, mind, dt, &mut f);
                if !mind.core_said {
                    mind.core_said = true;
                    mind.want("core", 55);
                }
            } else {
                mind.act = Act::Follow;
                mind.act_t = 0.0;
            }
        }
        Act::Search => {
            if let Some(t) = torn_now {
                // The same friend in two places: back away from both, keep them both in sight, shoot nothing.
                mind.crouch = true;
                mind.light = false;
                f.weapon_slot = 5;
                mind.want("friend_wrong", 100);
                let nearer = if flat_dist(pos, t.a) <= flat_dist(pos, t.b) { t.a } else { t.b };
                face(mind, eye, nearer, dt, true, &mut f);
                if !reacting {
                    if let Some(dest) = away_from_two(sim, nav, pos, t.a, t.b, 5.5) {
                        moving = go_ex(sim, nav, mind, pos, eye, dest, 0.6, false, Some(nearer), true, true, dt, &mut f);
                    } else {
                        face(mind, eye, nearer, dt, true, &mut f);
                        let away = pos - (t.a + (t.b - t.a) * 0.5);
                        let n = away.x.hypot(away.z).max(0.05);
                        set_move(&mut f, mind.yaw, [away.x / n, away.z / n], false);
                        moving = true;
                    }
                }
            } else if let Some(w) = fresh_wrong {
                // Something wrong is there. Crouch, dark, face it, and back toward the people.
                mind.crouch = true;
                mind.light = false;
                let person_at = friends_now
                    .iter()
                    .filter(|(fid, b)| {
                        now.saturating_sub(b.tick) <= FRESH
                            && mind.friend_person.get(fid).copied().unwrap_or(false)
                            && seen_now(mind, *fid).map_or(true, |l| !l.dead)
                    })
                    .min_by(|a, b| flat_dist(pos, a.1.at).total_cmp(&flat_dist(pos, b.1.at)))
                    .map(|(_, b)| b.at)
                    .or(mind.map_at)
                    .or_else(|| leader.map(|(_, at)| at))
                    .or(mind.last_leader);
                if reacting {
                    // Stop dead for the reaction time.
                    f.weapon_slot = 5;
                    face(mind, eye, w.at, dt, true, &mut f);
                } else if gun_up {
                    // Gun up only when it is close and closing, has a friend, or a person just fired: fight facing it.
                    f.weapon_slot = 1;
                    if friend_grabbed.is_some() && nades > 0 && throw_cd <= 0.0 {
                        let ok = face(mind, eye, w.at, dt, true, &mut f);
                        if ok {
                            f.throw_kind = 1;
                            mind.want("help", 95);
                        }
                    } else {
                        let err = tune::get(T::BotAim).to_radians() * (0.45 + 0.85 * fear);
                        let wob = (sim.tick as f32 * 0.37 + pid as f32 * 1.3).sin();
                        let wob2 = (sim.tick as f32 * 0.23 + pid as f32 * 0.7).cos();
                        let to = w.at - eye;
                        let h = to.x.hypot(to.z).max(0.02);
                        let want_yaw = to.x.atan2(to.z) + wob * err;
                        let want_pitch = (to.y.atan2(h) + wob2 * err).clamp(-1.2, 1.2);
                        ease_head(mind, want_yaw, want_pitch, dt, true);
                        f.yaw = mind.yaw;
                        f.pitch = mind.pitch;
                        if flat_dist(pos, w.at) < 24.0 {
                            want_fire = true;
                        }
                        // Backing toward the people all the same, feet in the input frame's strafe.
                        let mut dir = None;
                        if let Some(pat) = person_at
                            && flat_dist(pos, pat) > 1.7
                        {
                            dir = nav.steer([pos.x, pos.z], [pat.x, pat.z], 0);
                        }
                        if dir.is_none()
                            && let Some(dest) = away_point(sim, nav, pos, w.at, 6.0)
                        {
                            dir = nav.steer([pos.x, pos.z], [dest.x, dest.z], 0);
                        }
                        if let Some([dx, dz]) = dir {
                            set_move(&mut f, mind.yaw, [dx, dz], false);
                            moving = true;
                        }
                        let p = &sim.players[i];
                        if p.mag[p.weapon] == 0 && p.reserve[p.weapon] > 0 && p.reload_t <= 0.0 && mind.reload_cool <= 0.0 {
                            f.reload = true;
                            mind.reload_cool = 3.0;
                            mind.want("reload", 40);
                        } else if p.mag[p.weapon] == 0 && p.reserve[p.weapon] == 0 {
                            f.weapon_slot = 5;
                        }
                    }
                } else {
                    f.weapon_slot = 5;
                    let ok = face(mind, eye, w.at, dt, true, &mut f);
                    if friend_grabbed.is_some() && nades > 0 && throw_cd <= 0.0 {
                        if ok {
                            f.throw_kind = 1;
                            mind.want("help", 95);
                        }
                    } else {
                        // Feet away towards the person, face never off the thing.
                        let dest = person_at.filter(|pat| flat_dist(pos, *pat) > 1.7).or_else(|| away_point(sim, nav, pos, w.at, 6.0));
                        if let Some(dest) = dest {
                            let far_ones = flat_dist(pos, dest) > 8.0;
                            moving = go_ex(sim, nav, mind, pos, eye, dest, 1.5, far_ones, Some(w.at), true, true, dt, &mut f);
                        }
                    }
                }
            } else {
                // Nothing in sight: go and look at where it or the noise was, then let it go.
                mind.light = mind.pose_light;
                f.weapon_slot = 5;
                let leader_off = leader.is_some_and(|(_, lat)| flat_dist(pos, lat) > 9.0);
                if leader_off {
                    mind.act = Act::Follow;
                    mind.act_t = 0.0;
                    mind.search_end_tick = now;
                }
                let spot = mind
                    .heard
                    .iter()
                    .filter(|b| now.saturating_sub(b.tick) <= 45)
                    .min_by(|a, b| flat_dist(pos, a.at).total_cmp(&flat_dist(pos, b.at)))
                    .map(|b| b.at)
                    .or_else(|| nearest_wrong.map(|b| b.at));
                let look_for = SEARCH_SEC * (0.5 + 0.7 * mind.temper.curiosity);
                if mind.act == Act::Search {
                    if let Some(at) = spot {
                        let d = flat_dist(pos, at);
                        if d > 3.0 && mind.act_t < look_for {
                            let gz = travel_gaze(sim, mind, pos, leader.map(|(_, p)| p), now);
                            moving = go(sim, nav, mind, pos, eye, at, 2.5, d > 10.0, gz, scared, dt, &mut f);
                        } else if mind.act_t < look_for {
                            face(mind, eye, at, dt, scared, &mut f);
                        } else {
                            look_around(sim, mind, dt, &mut f);
                        }
                    } else {
                        look_around(sim, mind, dt, &mut f);
                    }
                    if mind.act_t > look_for + 2.5 {
                        mind.act = Act::Follow;
                        mind.act_t = 0.0;
                        mind.search_end_tick = now;
                    }
                }
            }
        }
        Act::Panic => {
            let from = nearest_wrong.map_or(mind.panic_from, |b| b.at);
            let throw_now = friend_grabbed.is_some() && nades > 0 && throw_cd <= 0.0 && mind.act_t < PANIC_RUN;
            if throw_now {
                // Stop, face it, and put a flare on it to get the friend free.
                f.weapon_slot = 5;
                if face(mind, eye, from + Vector::Y * 0.9, dt, true, &mut f) {
                    f.throw_kind = 1;
                    mind.want("help", 95);
                }
            } else if mind.act_t < PANIC_RUN {
                // Panic runs to people: a point behind the nearest friend in mind, as seen from the threat.
                f.weapon_slot = 5;
                let friend = friends_now
                    .iter()
                    .filter(|(_, b)| now.saturating_sub(b.tick) <= RECENT)
                    .min_by(|a, b| flat_dist(pos, a.1.at).total_cmp(&flat_dist(pos, b.1.at)))
                    .map(|(_, b)| b.at)
                    .or(mind.map_at)
                    .or_else(|| {
                        friends_now
                            .iter()
                            .filter(|(_, b)| now.saturating_sub(b.tick) <= (senses::BELIEF_SEC * TICK_HZ as f32) as u64)
                            .min_by(|a, b| flat_dist(pos, a.1.at).total_cmp(&flat_dist(pos, b.1.at)))
                            .map(|(_, b)| b.at)
                    })
                    .or(mind.last_leader);
                let dest = match friend {
                    Some(f) => Some(behind_friend(sim, nav, pos, from, f)),
                    None => away_point(sim, nav, pos, from, 11.0),
                };
                if let Some(dest) = dest {
                    moving = go(sim, nav, mind, pos, eye, dest, 0.8, true, None, true, dt, &mut f);
                } else {
                    let away = pos - from;
                    let n = away.x.hypot(away.z).max(0.05);
                    ease_head(mind, away.x.atan2(away.z), 0.0, dt, true);
                    f.yaw = mind.yaw;
                    f.pitch = mind.pitch;
                    set_move(&mut f, mind.yaw, [away.x / n, away.z / n], true);
                    moving = true;
                }
            } else {
                // The nerve is gone: stop dead, crouch, and whatever is allowed comes up.
                mind.crouch = true;
                mind.light = false;
                let up = nearest_wrong.is_some()
                    && ((fresh_wrong.map_or(f32::MAX, |w| flat_dist(pos, w.at)) < GUN_CLOSE && closing) || friend_grip || mind.shot_t > 0.0);
                if let Some(w) = nearest_wrong {
                    if up {
                        f.weapon_slot = 1;
                        let err = tune::get(T::BotAim).to_radians() * (0.8 + 1.1 * fear);
                        let to = w.at - eye;
                        let h = to.x.hypot(to.z).max(0.02);
                        let wob = (sim.tick as f32 * 0.41 + pid as f32 * 1.7).sin();
                        let wob2 = (sim.tick as f32 * 0.29 + pid as f32 * 0.9).cos();
                        let want_yaw = to.x.atan2(to.z) + wob * err;
                        let want_pitch = (to.y.atan2(h) + wob2 * err).clamp(-1.2, 1.2);
                        ease_head(mind, want_yaw, want_pitch, dt, true);
                        f.yaw = mind.yaw;
                        f.pitch = mind.pitch;
                        if flat_dist(pos, w.at) < 20.0 {
                            want_fire = true;
                        }
                    } else {
                        face(mind, eye, w.at, dt, true, &mut f);
                    }
                } else {
                    face(mind, eye, mind.panic_from, dt, true, &mut f);
                }
                if mind.act_t > PANIC_RUN + PANIC_FALTER {
                    mind.act = Act::Follow;
                    mind.act_t = 0.0;
                    mind.crouch = mind.pose_crouch;
                    mind.panic_cd = mind.panic_cd.max(PANIC_GAP);
                }
            }
        }
        Act::Hide => {
            mind.crouch = true;
            mind.light = false;
            f.weapon_slot = 5;
            let t = sim.data.interacts.iter().find(|t| t.kind == InteractKind::Locker && t.id == mind.hide_id).cloned();
            if let Some(t) = t {
                let (s, c) = t.yaw.sin_cos();
                let front = Vector::new(t.p[0] + s * locker::FRONT, t.p[1], t.p[2] + c * locker::FRONT);
                let (sx, sz) = (t.p[0] + s * (locker::FRONT + 1.0), t.p[2] + c * (locker::FRONT + 1.0));
                let stand = Vector::new(sx, sim.data.height_at(sx, sz), sz);
                let d = flat_dist(pos, front);
                if flat_dist(pos, stand) > 0.7 || d > 1.6 {
                    moving = go(sim, nav, mind, pos, eye, stand, 0.45, d > 5.0, None, scared, dt, &mut f);
                } else {
                    let ok = face(mind, eye, front, dt, scared, &mut f);
                    if ok && mind.f_cool <= 0.0 {
                        let good = matches!(interact::nearest(sim, i), Some(Use::Thing(k)) if sim.data.interacts.get(k).is_some_and(|q| q.id == mind.hide_id));
                        if good {
                            f.revive = true;
                            mind.f_cool = 0.7;
                            mind.hide_wait = 0.0;
                        } else {
                            moving = go(sim, nav, mind, pos, eye, front, 0.9, false, None, scared, dt, &mut f);
                        }
                    }
                }
            } else {
                mind.act = Act::Follow;
                mind.act_t = 0.0;
            }
        }
    }

    let shot = want_fire && !mind.fire_prev && torn_now.is_none();
    f.fire = shot;
    mind.fire_prev = shot;

    // ---------- stuck, or a joke now and then ----------

    if !moving {
        mind.stuck = 0.0;
        mind.anchor_ok = false;
    }
    if mind.act == Act::Follow && fresh_wrong.is_none() && torn_now.is_none() && sim.rng.f() < dt / (28.0 / mind.temper.chat.max(0.3)) && flat_dist(pos, nearest_wrong.map_or(pos, |b| b.at)) > 20.0 {
        mind.want("joke", 5);
    }

    finish(mind, f)
}

/// The core drop the screen is pointing at, if it is still on the ground.
fn core_target(sim: &Sim, goals: &[BeaconSnap], pos: Vector) -> Option<(u32, Vector)> {
    let mut best: Option<(f32, u32, Vector)> = None;
    for g in goals.iter().filter(|g| g.label.contains("CORE")) {
        let gp = Vector::from(g.p);
        for d in sim.drops.iter().filter(|d| d.what == Loot::Core) {
            if flat_dist(d.pos, gp) > 3.5 {
                continue;
            }
            let here = flat_dist(pos, d.pos);
            if best.is_none_or(|(bd, _, _)| here < bd) && d.id != 0 {
                best = Some((here, d.id, d.pos));
            }
        }
    }
    best.map(|(_, id, at)| (id, at))
}
